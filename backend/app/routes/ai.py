from fastapi import APIRouter, Depends, Request
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field
from slowapi import Limiter
from slowapi.util import get_remote_address
from typing import Any, Dict, List, Optional

from sqlalchemy import select
from app.adapters.storage.blob_store import BlobStore, get_blob_store
from app.core.database import UnitOfWork, get_uow
from app.domain.models import GapAnalysis

from app.services.ai_service import (
    generate_subskills,
    time_estimate,
)
from app.services.chat_agent import process_chat_message, auto_organize_tasks, stream_chat_response, run_onboarding_agent
from app.utils.auth import get_optional_firebase_token

limiter = Limiter(key_func=get_remote_address)
router = APIRouter(prefix='/ai', tags=['AI'])


class GenerateSubskillsRequest(BaseModel):
    skillName: Optional[str] = ''
    courseLink: Optional[str] = ''


class TimeEstimateRequest(BaseModel):
    skillName: str
    difficulty: Optional[str] = 'MEDIUM'


class ChatRequest(BaseModel):
    messages: List[Dict[str, Any]] = Field(default_factory=list)
    context: Optional[Dict[str, Any]] = Field(default_factory=dict)


class AutoOrganizeTasksRequest(BaseModel):
    tasks: List[Dict[str, Any]] = Field(default_factory=list)
    hoursBudget: Optional[int] = 12
    context: Optional[Dict[str, Any]] = Field(default_factory=dict)


@router.post('/generate-subskills')
async def route_generate_subskills(body: GenerateSubskillsRequest, user_id: Optional[str] = Depends(get_optional_firebase_token)):
    result = await generate_subskills(body.dict())
    return {**result, 'userId': user_id or 'guest_user'}


@router.post('/time-estimate')
async def route_time_estimate(body: TimeEstimateRequest, user_id: Optional[str] = Depends(get_optional_firebase_token)):
    result = await time_estimate(body.dict())
    return {**result, 'userId': user_id or 'guest_user'}


def _enrich_chat_context(
    uow: UnitOfWork,
    user_id: Optional[str],
    messages: List[Dict[str, Any]],
    raw_context: Optional[Dict[str, Any]],
    store: Optional[BlobStore] = None,
) -> Dict[str, Any]:
    """Ground chat context with relevant Cloud Vault notes when page context is shared."""
    ctx = dict(raw_context or {})
    if ctx.get('includePageContext', True) is False:
        ctx.pop('vaultNotes', None)
        ctx.pop('currentPage', None)
        return ctx

    if user_id:
        if not ctx.get('trackedSkills'):
            try:
                user_skills = uow.skills.list_with_details(user_id)
                if user_skills:
                    ctx['trackedSkills'] = [
                        {
                            'id': us.id,
                            'name': us.skill.name if us.skill else us.id,
                            'progress': us.progress,
                            'status': us.status.value if hasattr(us.status, 'value') else str(us.status),
                        }
                        for us in user_skills[:12]
                    ]
            except Exception:
                pass
        if not ctx.get('tasks'):
            try:
                db_tasks = uow.tasks.list_by_user(user_id)
                if db_tasks:
                    ctx['tasks'] = [
                        {
                            'id': t.id,
                            'title': t.title,
                            'priority': t.priority.value if hasattr(t.priority, 'value') else str(t.priority),
                            'status': t.status.value if hasattr(t.status, 'value') else str(t.status),
                        }
                        for t in db_tasks[:15]
                    ]
            except Exception:
                pass

        if not ctx.get('activeRoadmap'):
            try:
                rm = uow.roadmaps.get_active(user_id)
                if rm:
                    phases = sorted(rm.phases or [], key=lambda p: p.phase_index)
                    ctx['activeRoadmap'] = {
                        'id': rm.id,
                        'title': rm.title,
                        'phases': [
                            {'index': p.phase_index, 'title': p.title, 'status': p.status.value if hasattr(p.status, 'value') else str(p.status)}
                            for p in phases[:8]
                        ],
                    }
            except Exception:
                pass
        if not ctx.get('goals'):
            try:
                db_goals = uow.goals.list_by_user(user_id)
                if db_goals:
                    ctx['goals'] = [
                        {'title': g.title, 'targetRole': g.target_role, 'deadline': g.deadline}
                        for g in db_goals[:4]
                    ]
            except Exception:
                pass
        if not ctx.get('latestGapAnalysis'):
            try:
                ga = uow.session.execute(
                    select(GapAnalysis)
                    .where(GapAnalysis.user_id == user_id)
                    .order_by(GapAnalysis.created_at.desc())
                    .limit(1)
                ).scalar_one_or_none()
                if ga:
                    payload = ga.result_payload or {}
                    ctx['latestGapAnalysis'] = {
                        'targetRole': ga.target_role,
                        'matchPct': ga.match_percentage,
                        'readiness': ga.job_readiness_score,
                        'missingSkills': (payload.get('missing_skills') or [])[:8],
                    }
            except Exception:
                pass

    if user_id:
        last_query = ''
        for msg in reversed(messages):
            if msg.get('role') == 'user' and isinstance(msg.get('content'), str):
                last_query = msg['content'].strip()
                break
        try:
            matched = uow.vault.search(user_id, last_query, limit=5) if last_query else []
            recent = uow.vault.list_by_user(user_id)[:4]
            merged: List[Any] = []
            seen_ids = set()
            for n in [*matched, *recent]:
                if n.id in seen_ids:
                    continue
                seen_ids.add(n.id)
                merged.append(n)
                if len(merged) >= 6:
                    break
            if merged:
                notes_ctx = []
                for n in merged:
                    raw = store.get_object(n.s3_key) if store else None
                    body = raw.decode('utf-8') if raw is not None else (n.content_excerpt or '')
                    notes_ctx.append({
                        'id': n.id,
                        'title': n.title,
                        'file_path': n.file_path,
                        'excerpt': body[:280],
                    })
                ctx['vaultNotes'] = notes_ctx
        except Exception:
            pass
    return ctx


@router.post('/chat')
@limiter.limit("60/minute")
async def route_chat(
    request: Request,
    body: ChatRequest,
    user_id: Optional[str] = Depends(get_optional_firebase_token),
    uow: UnitOfWork = Depends(get_uow),
    store: BlobStore = Depends(get_blob_store),
):
    enriched = _enrich_chat_context(uow, user_id, body.messages, body.context, store=store)
    result = await process_chat_message(body.messages, enriched, uow=uow, store=store, user_id=user_id)
    return {**result, 'userId': user_id or 'guest_user'}


@router.post('/chat/stream')
@limiter.limit("60/minute")
async def route_chat_stream(
    request: Request,
    body: ChatRequest,
    user_id: Optional[str] = Depends(get_optional_firebase_token),
    uow: UnitOfWork = Depends(get_uow),
    store: BlobStore = Depends(get_blob_store),
):
    enriched = _enrich_chat_context(uow, user_id, body.messages, body.context, store=store)
    return StreamingResponse(
        stream_chat_response(body.messages, enriched, uow=uow, store=store, user_id=user_id),
        media_type='text/event-stream',
        headers={'Cache-Control': 'no-cache', 'X-Accel-Buffering': 'no'},
    )


@router.post('/auto-organize-tasks')
@limiter.limit("10/minute")
async def route_auto_organize_tasks(request: Request, body: AutoOrganizeTasksRequest, user_id: Optional[str] = Depends(get_optional_firebase_token)):
    result = await auto_organize_tasks(body.tasks, body.hoursBudget, body.context)
    return {**result, 'userId': user_id or 'guest_user'}


class OnboardingRequest(BaseModel):
    name: Optional[str] = ''
    education: Optional[str] = ''
    skills: Optional[str] = ''
    interests: Optional[str] = ''
    goals: Optional[str] = ''
    experience: Optional[str] = ''


@router.post('/onboard')
@limiter.limit("5/minute")
async def route_onboard(request: Request, body: OnboardingRequest, user_id: Optional[str] = Depends(get_optional_firebase_token)):
    result = await run_onboarding_agent(body.dict())
    return {**result, 'userId': user_id or 'guest_user'}

