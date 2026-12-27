import asyncio
import json
import logging
import os
import re
import time
from typing import Any, Dict, List, Optional
import urllib.request
from app.services.llm_client import get_client, parse_llm_json
from app.modules.vault.rag import hybrid_search
from app.services.ai_guardrails import (
    CHAT_SYSTEM_PROMPT,
    ONBOARDING_SYSTEM_PROMPT,
    check_query_guardrail,
    derive_follow_ups,
    sanitize_agent_actions,
    sanitize_reply_markdown,
)

logger = logging.getLogger("levelup.chat_agent")

_MODEL_COOLDOWN_UNTIL: Dict[str, float] = {}

AGENT_TOOLS = [
    {
        "type": "function",
        "function": {
            "name": "create_task",
            "description": "Stage a new task on the Kanban board",
            "parameters": {
                "type": "object",
                "properties": {
                    "title": {"type": "string"},
                    "priority": {"type": "string", "enum": ["HIGH", "MEDIUM", "LOW"]},
                    "status": {"type": "string", "enum": ["NOT_STARTED", "IN_PROGRESS", "COMPLETED"]},
                    "deadline": {"type": "string", "description": "YYYY-MM-DDTHH:MM:SS or null"},
                    "estimated_minutes": {"type": "integer", "minimum": 5, "maximum": 1440},
                    "notes": {"type": "string"},
                },
                "required": ["title"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "update_task_status",
            "description": "Move task between To Do, In Progress, Completed",
            "parameters": {
                "type": "object",
                "properties": {
                    "task_title": {"type": "string"},
                    "status": {"type": "string", "enum": ["NOT_STARTED", "IN_PROGRESS", "COMPLETED"]},
                },
                "required": ["task_title", "status"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "update_task_priority",
            "description": "Change task priority",
            "parameters": {
                "type": "object",
                "properties": {
                    "task_title": {"type": "string"},
                    "priority": {"type": "string", "enum": ["HIGH", "MEDIUM", "LOW"]},
                },
                "required": ["task_title", "priority"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "delete_task",
            "description": "Delete a task when explicitly asked",
            "parameters": {
                "type": "object",
                "properties": {"task_title": {"type": "string"}},
                "required": ["task_title"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "create_skill",
            "description": "Add a skill to portfolio",
            "parameters": {
                "type": "object",
                "properties": {
                    "title": {"type": "string"},
                    "category_name": {"type": "string"},
                    "priority": {"type": "string", "enum": ["HIGH", "MEDIUM", "LOW"]},
                },
                "required": ["title"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "update_skill_progress",
            "description": "Update numeric skill progress percentage (0-100); only use when % is given",
            "parameters": {
                "type": "object",
                "properties": {
                    "skill_name": {"type": "string"},
                    "progress": {"type": "integer", "minimum": 0, "maximum": 100},
                },
                "required": ["skill_name", "progress"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "update_skill_subskills",
            "description": "Add new subskills or mark subskill checklist items completed on a skill",
            "parameters": {
                "type": "object",
                "properties": {
                    "skill_name": {"type": "string"},
                    "add_items": {"type": "array", "items": {"type": "string"}},
                    "complete_items": {"type": "array", "items": {"type": "string"}},
                },
                "required": ["skill_name"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "create_goal",
            "description": "Create a career goal",
            "parameters": {
                "type": "object",
                "properties": {
                    "title": {"type": "string"},
                    "target_role": {"type": "string"},
                    "deadline": {"type": "string"},
                },
                "required": ["title"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "update_roadmap_phase",
            "description": "Update a phase status in active roadmap",
            "parameters": {
                "type": "object",
                "properties": {
                    "phase_index": {"type": "integer", "minimum": 0},
                    "phase_title": {"type": "string"},
                    "status": {"type": "string", "enum": ["NOT_STARTED", "IN_PROGRESS", "COMPLETED"]},
                },
                "required": ["status"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "create_or_update_vault_note",
            "description": "Save a Markdown note (.md) to Cloud Vault",
            "parameters": {
                "type": "object",
                "properties": {
                    "file_path": {"type": "string", "description": "e.g. Systems/Caching.md"},
                    "content": {"type": "string"},
                },
                "required": ["file_path", "content"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "extract_tasks_from_note",
            "description": "Convert [ ] checkboxes in a Vault note into Kanban tasks",
            "parameters": {
                "type": "object",
                "properties": {"note_path_or_title": {"type": "string"}},
                "required": ["note_path_or_title"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "link_related_notes",
            "description": "Auto-link [[WikiLinks]] across related Vault notes",
            "parameters": {
                "type": "object",
                "properties": {"note_path_or_title": {"type": "string"}},
                "required": ["note_path_or_title"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "read_vault_note",
            "description": "Read full Markdown body of a Vault note (read-only)",
            "parameters": {
                "type": "object",
                "properties": {"file_path_or_title": {"type": "string"}},
                "required": ["file_path_or_title"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "search_vault_notes",
            "description": "Search the user's Vault notes (read-only). Hybrid: keywords + meaning + #tags. Pass a natural question as query, or a tag to filter. Returns notes with matching passages.",
            "parameters": {
                "type": "object",
                "properties": {
                    "query": {"type": "string"},
                    "tag": {"type": "string"},
                },
                "required": [],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "list_tasks",
            "description": "List Kanban tasks with optional status or priority filter (read-only). Use before creating or updating tasks.",
            "parameters": {
                "type": "object",
                "properties": {
                    "status": {"type": "string", "enum": ["TODO", "IN_PROGRESS", "COMPLETED"]},
                    "priority": {"type": "string", "enum": ["HIGH", "MEDIUM", "LOW"]},
                },
                "required": [],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "list_skills",
            "description": "List tracked skills with progress % and status (read-only).",
            "parameters": {
                "type": "object",
                "properties": {
                    "status": {"type": "string", "enum": ["NOT_STARTED", "IN_PROGRESS", "COMPLETED"]},
                },
                "required": [],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "get_learning_profile",
            "description": "Get profile, active career roadmap phases, and career goals (read-only).",
            "parameters": {"type": "object", "properties": {}, "required": []},
        },
    },
    {
        "type": "function",
        "function": {
            "name": "list_vault_notes",
            "description": "Browse Vault folders and note filenames (read-only).",
            "parameters": {
                "type": "object",
                "properties": {"folder": {"type": "string"}},
                "required": [],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "update_task",
            "description": "Reschedule or edit an existing task (deadline, estimated_minutes, priority, status, title, or notes).",
            "parameters": {
                "type": "object",
                "properties": {
                    "task_title": {"type": "string", "description": "Existing task title to match"},
                    "title": {"type": "string"},
                    "deadline": {"type": "string", "description": "New ISO date YYYY-MM-DD or datetime"},
                    "estimated_minutes": {"type": "integer"},
                    "priority": {"type": "string", "enum": ["HIGH", "MEDIUM", "LOW"]},
                    "status": {"type": "string", "enum": ["NOT_STARTED", "IN_PROGRESS", "COMPLETED"]},
                    "notes": {"type": "string"},
                },
                "required": ["task_title"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "append_to_vault_note",
            "description": "Append a Markdown section or notes to an existing Cloud Vault note without overwriting it.",
            "parameters": {
                "type": "object",
                "properties": {
                    "note_path_or_title": {"type": "string", "description": "Existing file_path or note title"},
                    "section_markdown": {"type": "string", "description": "Markdown block to append at the end"},
                },
                "required": ["note_path_or_title", "section_markdown"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "delete_vault_note",
            "description": "Delete a Cloud Vault note by file_path or title when explicitly asked.",
            "parameters": {
                "type": "object",
                "properties": {
                    "note_path_or_title": {"type": "string", "description": "file_path or title of the note to delete"},
                },
                "required": ["note_path_or_title"],
            },
        },
    },
]

READ_ONLY_TOOLS = {
    "read_vault_note",
    "search_vault_notes",
    "list_tasks",
    "list_skills",
    "get_learning_profile",
    "list_vault_notes",
}

# Maps tool call names to the action format the frontend already understands
def _tool_call_to_action(name: str, args: Dict[str, Any]) -> Dict[str, Any]:
    if name == "create_task":
        return {
            "type": "CREATE_TASK",
            "data": {
                "title": args.get("title", ""),
                "priority": args.get("priority", "MEDIUM"),
                "status": args.get("status", "NOT_STARTED"),
                "deadline": args.get("deadline"),
                "estimated_minutes": args.get("estimated_minutes"),
                "notes": args.get("notes", ""),
            },
        }
    if name == "update_task_status":
        return {
            "type": "UPDATE_TASK_STATUS",
            "data": {
                "taskTitle": args.get("task_title", ""),
                "status": args.get("status", "IN_PROGRESS"),
            },
        }
    if name == "update_task_priority":
        return {
            "type": "UPDATE_TASK_PRIORITY",
            "data": {
                "taskTitle": args.get("task_title", ""),
                "priority": args.get("priority", "MEDIUM"),
            },
        }
    if name == "delete_task":
        return {
            "type": "DELETE_TASK",
            "data": {"taskTitle": args.get("task_title", "")},
        }
    if name == "create_skill":
        return {
            "type": "CREATE_SKILL",
            "data": {
                "title": args.get("title", ""),
                "categoryName": args.get("category_name", "General"),
                "priority": args.get("priority", "MEDIUM"),
                "progress": 0,
            },
        }
    if name == "update_skill_progress":
        return {
            "type": "UPDATE_SKILL_PROGRESS",
            "data": {
                "skillName": args.get("skill_name", ""),
                "progress": args.get("progress", 0),
            },
        }
    if name == "update_skill_subskills":
        return {
            "type": "UPDATE_SKILL_SUBSKILLS",
            "data": {
                "skillName": args.get("skill_name", ""),
                "addItems": args.get("add_items") or [],
                "completeItems": args.get("complete_items") or [],
            },
        }
    if name == "create_goal":
        return {
            "type": "CREATE_GOAL",
            "data": {
                "title": args.get("title", ""),
                "targetRole": args.get("target_role") or args.get("title", ""),
                "deadline": args.get("deadline") or "",
            },
        }
    if name == "create_or_update_vault_note":
        raw_path = (args.get("file_path") or "Notes/Untitled.md").strip().lstrip("/")
        if not raw_path.lower().endswith(".md"):
            raw_path += ".md"
        return {
            "type": "UPSERT_VAULT_NOTE",
            "data": {
                "filePath": raw_path,
                "content": args.get("content", ""),
            },
        }
    if name == "update_roadmap_phase":
        return {
            "type": "UPDATE_ROADMAP_PHASE",
            "data": {
                "phaseIndex": args.get("phase_index"),
                "phaseTitle": args.get("phase_title") or "",
                "status": args.get("status", "COMPLETED"),
            },
        }
    if name == "extract_tasks_from_note":
        return {
            "type": "EXTRACT_NOTE_TASKS",
            "data": {"notePathOrTitle": args.get("note_path_or_title", "")},
        }
    if name == "link_related_notes":
        return {
            "type": "LINK_RELATED_NOTES",
            "data": {"notePathOrTitle": args.get("note_path_or_title", "")},
        }
    if name == "update_task":
        return {
            "type": "UPDATE_TASK",
            "data": {
                "taskTitle": args.get("task_title", ""),
                "title": args.get("title"),
                "deadline": args.get("deadline"),
                "estimated_minutes": args.get("estimated_minutes"),
                "priority": args.get("priority"),
                "status": args.get("status"),
                "notes": args.get("notes"),
            },
        }
    if name == "append_to_vault_note":
        return {
            "type": "APPEND_VAULT_NOTE",
            "data": {
                "notePathOrTitle": args.get("note_path_or_title", ""),
                "sectionMarkdown": args.get("section_markdown", ""),
            },
        }
    if name == "delete_vault_note":
        return {
            "type": "DELETE_VAULT_NOTE",
            "data": {"notePathOrTitle": args.get("note_path_or_title", "")},
        }
    return {"type": name.upper(), "data": args}


def _execute_read_tool(
    name: str,
    args: Dict[str, Any],
    uow: Any = None,
    store: Any = None,
    user_id: Optional[str] = None,
) -> Dict[str, Any]:
    """Execute read-only context inspection tools cleanly inside the agent loop."""
    if name not in READ_ONLY_TOOLS:
        return {"error": f"Unknown read tool: {name}"}
    if not uow or not user_id:
        return {"error": "Cloud Vault lookup unavailable in offline mode"}
    if name == "list_tasks":
        try:
            tasks = uow.tasks.list_by_user(user_id)
            st = (args.get("status") or "").strip().upper()
            if st == "NOT_STARTED":
                st = "TODO"
            pr = (args.get("priority") or "").strip().upper()
            if st:
                tasks = [t for t in tasks if t.status.value == st]
            if pr:
                tasks = [t for t in tasks if t.priority.value == pr]
            return {
                "count": len(tasks),
                "tasks": [
                    {
                        "id": t.id,
                        "title": t.title,
                        "status": t.status.value,
                        "priority": t.priority.value,
                        "estimated_minutes": t.estimated_minutes,
                        "deadline": t.deadline.isoformat() if t.deadline else None,
                    }
                    for t in tasks[:25]
                ],
            }
        except Exception as exc:
            return {"error": f"Failed to list tasks: {exc}"}
    if name == "list_skills":
        try:
            skills = uow.skills.list_with_details(user_id)
            st = (args.get("status") or "").strip().upper()
            if st:
                skills = [s for s in skills if s.status.value == st]
            return {
                "count": len(skills),
                "skills": [
                    {
                        "id": s.id,
                        "name": s.skill.name if s.skill else s.skill_id,
                        "status": s.status.value,
                        "progress": s.progress,
                        "priority": s.priority.value,
                    }
                    for s in skills[:30]
                ],
            }
        except Exception as exc:
            return {"error": f"Failed to list skills: {exc}"}
    if name == "get_learning_profile":
        try:
            profile = uow.users.get_profile(user_id)
            roadmap = uow.roadmaps.get_active(user_id)
            goals = uow.goals.list_by_user(user_id)
            return {
                "profile": {
                    "target_role": profile.target_role,
                    "hours_per_week": profile.hours_per_week,
                    "skills": list(profile.skills_json or []),
                } if profile else None,
                "active_roadmap": {
                    "title": roadmap.title,
                    "target_role": roadmap.target_role,
                    "phases": [
                        {"order": p.phase_order, "title": p.title, "status": p.status.value}
                        for p in sorted(roadmap.phases, key=lambda x: x.phase_order)
                    ],
                } if roadmap else None,
                "goals": [{"title": g.title, "status": g.status.value, "target_date": g.target_date} for g in goals],
            }
        except Exception as exc:
            return {"error": f"Failed to load profile: {exc}"}
    if name == "list_vault_notes":
        try:
            folder = (args.get("folder") or "").strip().strip("/").lower()
            notes = uow.vault.list_by_user(user_id)
            if folder:
                notes = [n for n in notes if n.file_path.lower().startswith(f"{folder}/")]
            return {
                "count": len(notes),
                "notes": [
                    {"id": n.id, "title": n.title, "file_path": n.file_path, "tags": list(n.tags_json or [])}
                    for n in notes[:40]
                ],
            }
        except Exception as exc:
            return {"error": f"Failed to list notes: {exc}"}
    if name == "search_vault_notes":
        query = (args.get("query") or "").strip()
        tag = (args.get("tag") or "").strip()
        try:
            matches = (
                hybrid_search(uow.session, user_id, query, tag=tag or None, limit=5)
                if (query or tag)
                else None
            )
            if matches is None:
                return {
                    "count": 5,
                    "notes": [
                        {"id": n.id, "title": n.title, "file_path": n.file_path, "tags": list(n.tags_json or []), "excerpt": (n.content_excerpt or "")[:400]}
                        for n in uow.vault.list_by_user(user_id)[:5]
                    ],
                }
            return {"count": len(matches), "notes": matches}
        except Exception as exc:
            return {"error": f"Failed to search notes: {exc}"}
    query = (args.get("file_path_or_title") or "").strip()
    if not query:
        return {"error": "Missing file_path_or_title"}
    try:
        note = uow.vault.get_by_path(user_id, query.lstrip("/"))
        if not note:
            matches = uow.vault.search(user_id, query, limit=1)
            note = matches[0] if matches else None
        if not note:
            return {"error": f"No note found matching '{query}'"}
        raw = store.get_object(note.s3_key) if store else None
        content = raw.decode("utf-8") if raw is not None else (note.content_excerpt or "")
        return {
            "id": note.id,
            "title": note.title,
            "file_path": note.file_path,
            "content": content[:5000],
        }
    except Exception as exc:
        return {"error": f"Failed to read note: {exc}"}


def _dispatch_tool_calls(
    tool_calls: List[Any],
    llm_messages: List[Dict[str, Any]],
    collected_actions: List[Dict[str, Any]],
    uow: Any = None,
    store: Any = None,
    user_id: Optional[str] = None,
) -> None:
    """Append read tool outputs or queue HITL workspace mutations onto the conversation trace."""
    for tc in tool_calls:
        args = json.loads(tc.function.arguments) if isinstance(tc.function.arguments, str) else tc.function.arguments
        if tc.function.name in READ_ONLY_TOOLS:
            read_res = _execute_read_tool(tc.function.name, args, uow=uow, store=store, user_id=user_id)
            llm_messages.append({
                "role": "tool",
                "tool_call_id": tc.id,
                "content": json.dumps(read_res),
            })
        else:
            action = _tool_call_to_action(tc.function.name, args)
            collected_actions.append(action)
            llm_messages.append({
                "role": "tool",
                "tool_call_id": tc.id,
                "content": json.dumps({"status": "staged_for_user_approval", "action": action["type"], "details": action["data"]}),
            })

def _fetch_github_repo_summary(url: str) -> Optional[str]:
    """Extract owner/repo and fetch public repository metadata."""
    match = re.search(r"github\.com/([^/]+)/([^/]+)", url)
    if not match:
        return None
    owner, repo = match.group(1), match.group(2).replace(".git", "")
    # Validate: only allow github.com API calls (prevent SSRF)
    api_url = f"https://api.github.com/repos/{owner}/{repo}"
    try:
        req = urllib.request.Request(api_url, headers={"User-Agent": "LevelUP-Agent"})
        with urllib.request.urlopen(req, timeout=3) as resp:  # noqa: S310
            data = json.load(resp)  # FIX: decode response before reading fields
            full_name = data.get('full_name', f"{owner}/{repo}")
            desc = data.get('description', 'No description')
            lang = data.get('language', 'N/A')
            topics = ', '.join(data.get('topics', []))
            stars = data.get('stargazers_count', 0)
            return f"GitHub Repo: {full_name}\nDescription: {desc}\nLanguage: {lang}\nTopics: {topics}\nStars: {stars}"
    except Exception:
        return f"GitHub Repository: {owner}/{repo}"



def _smart_fallback_response(query: str, context: Dict[str, Any]) -> Dict[str, Any]:
    q = query.lower()
    tracked_skills = context.get('trackedSkills') or []
    tasks = context.get('tasks') or []
    vault_notes = context.get('vaultNotes') or []
    current_page = context.get('currentPage') or {}
    page_label = current_page.get('label') or current_page.get('name') or ''
    active_roadmap = context.get('activeRoadmap') or {}

    actions = []
    follow_ups = [
        "What should I learn next?",
        "Add a high-priority task for tomorrow",
        "Give me a mock interview question"
    ]

    # 1. Detect Task Creation
    if re.search(r'\b(?:add|create|new|schedule|remind)\b.*\b(?:task|todo|to-do|item)\b', q) or 'add a task' in q or 'create a task' in q:
        title = re.sub(r'^(?:please\s+)?(?:can you\s+)?(?:add|create|new|schedule)\s+(?:a\s+)?(?:(?:high|medium|low)\s+)?(?:priority\s+)?(?:task|todo|to-do)?(?:\s+for\s+me|\s+for|\s+to|\s*:)?\s*', '', query, flags=re.IGNORECASE).strip(' "\':-')
        priority = 'HIGH' if 'high' in q else 'LOW' if 'low' in q else 'MEDIUM'
        status = 'IN_PROGRESS' if any(w in q for w in ['current', 'in progress', 'today', 'now']) else 'NOT_STARTED'

        deadline = None
        if 'tomorrow' in q:
            from datetime import datetime, timedelta
            deadline = (datetime.now() + timedelta(days=1)).strftime('%Y-%m-%dT18:00:00')

        if not title:
            title = "Review learning goals and milestones"

        actions.append({
            'type': 'CREATE_TASK',
            'data': {
                'title': title,
                'priority': priority,
                'status': status,
                'deadline': deadline,
                'notes': f'Created via LevelUP AI Assistant'
            }
        })
        return {
            'reply': f"Staged **{title}** for **{'Current (In Progress)' if status == 'IN_PROGRESS' else 'To Do'}** with **{priority}** priority.",
            'actions': actions,
            'suggestedFollowUps': []
        }

    # 1b. Update task status / priority / delete / create skill / goal / vault note in offline fallback
    if re.search(r'\b(?:delete|remove)\b.*\btask\b', q):
        target = next((t for t in tasks if t.get('title', '').lower() in q), tasks[0] if tasks else None)
        if target:
            return {
                'reply': f"Staged deletion of **{target.get('title')}** for your approval.",
                'actions': [{'type': 'DELETE_TASK', 'data': {'taskTitle': target.get('title')}}],
                'suggestedFollowUps': []
            }

    if re.search(r'\b(?:roadmap|phase)\b', q) and re.search(r'\b(?:update|mark|complete|finish|start|move)\b', q):
        pm = re.search(r'phase\s*(\d+)', q)
        idx = max(0, int(pm.group(1)) - 1) if pm else 0
        st = 'COMPLETED' if any(w in q for w in ('complete', 'done', 'finish')) else 'IN_PROGRESS' if 'progress' in q or 'start' in q else 'NOT_STARTED'
        return {
            'reply': f"Staged roadmap phase #{idx + 1} update to **{st}**.",
            'actions': [{'type': 'UPDATE_ROADMAP_PHASE', 'data': {'phaseIndex': idx, 'phaseTitle': '', 'status': st}}],
            'suggestedFollowUps': []
        }

    if re.search(r'\bsubskill', q):
        target = next((s for s in tracked_skills if (s.get('name') or '').lower() in q), tracked_skills[0] if tracked_skills else None)
        sk_name = target.get('name') if target else 'Skill'
        add_items = []
        complete_items = []
        m_add = re.search(r'add\s+([A-Za-z0-9._+-]+)(?:\s+subskill|\s+under|$)', query, re.IGNORECASE)
        if m_add:
            add_items.append(m_add.group(1).strip())
        m_comp = re.search(r'mark\s+([A-Za-z0-9._+-]+)\s+completed', query, re.IGNORECASE)
        if m_comp:
            complete_items.append(m_comp.group(1).strip())
        return {
            'reply': f"Staged subskill update for **{sk_name}**.",
            'actions': [{'type': 'UPDATE_SKILL_SUBSKILLS', 'data': {'skillName': sk_name, 'addItems': add_items, 'completeItems': complete_items}}],
            'suggestedFollowUps': []
        }

    if re.search(r'\b(?:update|set)\b.*\bskill\b', q):
        pct_match = re.search(r'(\d{1,3})\s*%', q)
        pct = min(100, int(pct_match.group(1))) if pct_match else 50
        target = next((s for s in tracked_skills if (s.get('name') or '').lower() in q), tracked_skills[0] if tracked_skills else None)
        if target:
            return {
                'reply': f"Staged skill progress update for **{target.get('name')}** to **{pct}%**.",
                'actions': [{'type': 'UPDATE_SKILL_PROGRESS', 'data': {'skillName': target.get('name'), 'progress': pct}}],
                'suggestedFollowUps': []
            }

    if re.search(r'\b(?:add|track|create)\b.*\bskill\b', q):
        m = re.search(r'skill\s+([a-z0-9\s._+-]+?)(?:\s+under|\s+with|$)', query, re.IGNORECASE)
        sk_title = m.group(1).strip() if m else 'New Skill'
        return {
            'reply': f"Staged new skill **{sk_title}** for your portfolio.",
            'actions': [{'type': 'CREATE_SKILL', 'data': {'title': sk_title, 'categoryName': 'General', 'priority': 'HIGH' if 'high' in q else 'MEDIUM'}}],
            'suggestedFollowUps': []
        }

    if re.search(r'\b(?:add|create|set)\b.*\bgoal\b', q):
        return {
            'reply': "Staged new career goal for your approval.",
            'actions': [{'type': 'CREATE_GOAL', 'data': {'title': query[:80], 'targetRole': query[:80]}}],
            'suggestedFollowUps': []
        }

    if re.search(r'\b(?:extract|convert)\b.*\b(?:task|tasks|checklist)\b', q):
        pm = re.search(r'([A-Za-z0-9_-]+/[A-Za-z0-9_.-]+\.md)', query)
        target_ref = pm.group(1) if pm else ((vault_notes[0].get('file_path') or vault_notes[0].get('title')) if vault_notes else 'Notes')
        return {
            'reply': f"Staged task extraction from **{target_ref}** for your approval.",
            'actions': [{'type': 'EXTRACT_NOTE_TASKS', 'data': {'notePathOrTitle': target_ref}}],
            'suggestedFollowUps': []
        }

    if re.search(r'\b(?:auto-?link|link|connect)\b.*\b(?:note|notes|wikilink)\b', q):
        pm = re.search(r'([A-Za-z0-9_-]+/[A-Za-z0-9_.-]+\.md)', query)
        target_ref = pm.group(1) if pm else ((vault_notes[0].get('file_path') or vault_notes[0].get('title')) if vault_notes else 'Notes')
        return {
            'reply': f"Staged auto-linking for **{target_ref}** for your approval.",
            'actions': [{'type': 'LINK_RELATED_NOTES', 'data': {'notePathOrTitle': target_ref}}],
            'suggestedFollowUps': []
        }

    if re.search(r'\b(?:write|draft|create|save)\b.*\bnote\b', q):
        pm = re.search(r'([A-Za-z0-9_-]+/[A-Za-z0-9_.-]+\.md)', query)
        fpath = pm.group(1) if pm else 'Notes/Study_Note.md'
        return {
            'reply': f"Staged Vault note **{fpath}** for your approval.",
            'actions': [{'type': 'UPSERT_VAULT_NOTE', 'data': {'filePath': fpath, 'content': f"# {fpath.rsplit('/', 1)[-1].replace('.md', '')}\n\n{query}"}}],
            'suggestedFollowUps': []
        }

    if re.search(r'\b(?:set|change|update)\b.*\bpriority\b', q):
        prio = 'HIGH' if 'high' in q else 'LOW' if 'low' in q else 'MEDIUM'
        target = next((t for t in tasks if t.get('title', '').lower() in q), tasks[0] if tasks else None)
        if target:
            return {
                'reply': f"Staged priority update for **{target.get('title')}** to **{prio}**.",
                'actions': [{'type': 'UPDATE_TASK_PRIORITY', 'data': {'taskTitle': target.get('title'), 'priority': prio}}],
                'suggestedFollowUps': []
            }

    if re.search(r'\b(?:move|mark)\b.*\b(?:in progress|completed|done|to do)\b', q):
        st = 'COMPLETED' if any(w in q for w in ('completed', 'done')) else 'IN_PROGRESS' if 'progress' in q else 'NOT_STARTED'
        target = next((t for t in tasks if t.get('title', '').lower() in q), tasks[0] if tasks else None)
        if target:
            return {
                'reply': f"Staged status move for **{target.get('title')}** to **{st}**.",
                'actions': [{'type': 'UPDATE_TASK_STATUS', 'data': {'taskTitle': target.get('title'), 'status': st}}],
                'suggestedFollowUps': []
            }

    if re.search(r'\b(?:read|open|show|search|find|check|quiz)\b', q) and ('.md' in q or 'note' in q or '#' in q or 'vault' in q):
        if vault_notes:
            note = next(
                (n for n in vault_notes if (n.get('file_path') or '').lower() in q or (n.get('title') or '').lower() in q),
                vault_notes[0],
            )
            return {
                'reply': f"### {note.get('title') or note.get('file_path')}\n`{note.get('file_path')}`\n\n{(note.get('excerpt') or '')[:280]}",
                'actions': [],
                'suggestedFollowUps': []
            }
        return {
            'reply': "No matching notes found in your Cloud Vault.",
            'actions': [],
            'suggestedFollowUps': []
        }

    if q in ('hi', 'hello', 'hey', 'hey there'):
        return {
            'reply': "Hi! Ask me about coding concepts, your Vault notes, roadmap gaps, or tell me to create tasks or notes.",
            'actions': [],
            'suggestedFollowUps': []
        }

    # 2. Contextual Page & Vault Summary
    if any(k in q for k in ('summarize', 'summary', 'this page', 'what am i looking at', 'vault', 'my notes')):
        lines = []
        if page_label:
            lines.append(f"📍 **Current View:** {page_label}")
        if active_roadmap.get('title'):
            lines.append(f"🧭 **Active Roadmap:** {active_roadmap['title']}")
        if tracked_skills:
            top_skills = ", ".join(f"{s.get('name')} ({s.get('progress', 0)}%)" for s in tracked_skills[:4] if s.get('name'))
            if top_skills:
                lines.append(f"📚 **Tracked Skills:** {top_skills}")
        if tasks:
            open_tasks = [t for t in tasks if t.get('status') != 'COMPLETED']
            top_tasks = ", ".join(t.get('title', '') for t in open_tasks[:3] if t.get('title'))
            lines.append(f"✅ **Open Tasks ({len(open_tasks)}):** {top_tasks or 'All caught up!'}")
        if vault_notes:
            lines.append("\n🧠 **Grounded Vault Notes:**")
            for note in vault_notes[:4]:
                excerpt = (note.get('excerpt') or '').replace('\n', ' ').strip()[:110]
                lines.append(f"- **{note.get('title') or note.get('file_path')}** (`{note.get('file_path')}`): {excerpt}")

        summary_body = "\n".join(lines) if lines else "Share your active page context using the toggle above so I can ground answers in your current tab and notes."
        return {
            'reply': f"### Workspace Context Snapshot\n{summary_body}",
            'actions': [],
            'suggestedFollowUps': [
                "Create a study task from these notes",
                "Quiz me on my top note",
                "What should I focus on next?"
            ]
        }

    # 3. General Fallback
    skill_names = [s.get('name') for s in tracked_skills[:3] if s.get('name')]
    skills_context = f" I see you're working on **{', '.join(skill_names)}**." if skill_names else ""
    page_note = f" (Viewing **{page_label}**)" if page_label else ""
    return {
        'reply': f"👋 I'm your **LevelUP AI Side Panel**{page_note}.{skills_context}\n\nI can help you:\n- **Summarize & reason over your active page & Cloud Vault notes**\n- **Analyze architecture diagrams and GitHub repos**\n- **Auto-schedule and organize tasks** on your Kanban board\n- **Practice technical interview questions**\n\nWhat would you like to work on right now?",
        'actions': [],
        'suggestedFollowUps': follow_ups
    }


def _build_llm_messages(
    messages: List[Dict[str, Any]],
    context: Dict[str, Any],
    allow_images: bool = True,
) -> List[Dict[str, Any]]:
    context_str = json.dumps(context, separators=(",", ":"))
    system = f"{CHAT_SYSTEM_PROMPT}\n\n### Context:\n{context_str}"
    llm_messages = [{"role": "system", "content": system}]
    for m in messages[-6:]:
        role = m.get("role", "user")
        content = m.get("content", "")
        if role == "assistant" and isinstance(content, str):
            if len(content) > 700:
                content = content[:700] + "..."
            if re.search(r"\bstaged\b", content, re.I):
                content = f"[Prior tool call was dispatched via API] {content}"
        image = m.get("image")
        if role == "user" and image and allow_images:
            llm_messages.append({
                "role": "user",
                "content": [
                    {"type": "text", "text": content or "Please inspect and analyze this image:"},
                    {"type": "image_url", "image_url": {"url": image}},
                ],
            })
        elif role == "user" and image:
            note = "\n\n[Note: User attached an image, but the active LLM model is text-only. Answer what you can from text and ask them to describe or paste the diagram/code text if needed.]"
            llm_messages.append({"role": "user", "content": (content or "Please help with this diagram.") + note})
        else:
            llm_messages.append({"role": role, "content": content})
    return llm_messages


def _serialize_tool_msg(msg: Any) -> Dict[str, Any]:
    return {
        "role": "assistant",
        "content": getattr(msg, "content", None) or "",
        "tool_calls": [
            {
                "id": tc.id,
                "type": "function",
                "function": {
                    "name": tc.function.name,
                    "arguments": tc.function.arguments if isinstance(tc.function.arguments, str) else json.dumps(tc.function.arguments),
                },
            }
            for tc in (getattr(msg, "tool_calls", None) or [])
        ],
    }


def _extract_inline_action_envelope(raw_content: str, collected_actions: List[Dict[str, Any]]) -> tuple[str, Optional[List[str]]]:
    """Handle fallback text JSON envelopes ({reply, actions} or {action, parameters}) cleanly."""
    parsed = parse_llm_json(raw_content)
    if not isinstance(parsed, dict):
        return raw_content, None
    if "reply" in parsed:
        old_actions = parsed.get("actions", [])
        if isinstance(old_actions, list):
            collected_actions.extend(old_actions)
        return parsed["reply"], parsed.get("suggestedFollowUps")
    if "action" in parsed and isinstance(parsed.get("action"), str):
        params = parsed.get("parameters") or parsed.get("arguments") or parsed.get("args") or {}
        if isinstance(params, dict) and parsed["action"] not in READ_ONLY_TOOLS:
            collected_actions.append(_tool_call_to_action(parsed["action"], params))
            cleaned = re.sub(r"```(?:json)?\s*\{[\s\S]*?\}\s*```", "", raw_content).strip()
            cleaned = re.sub(r"\{[\s\S]*\"action\"[\s\S]*\}", "", cleaned).strip()
            return cleaned or "Staged for your approval.", None
    if "target_role" in parsed and "title" in parsed:
        collected_actions.append(_tool_call_to_action("create_goal", parsed))
        cleaned = re.sub(r"```(?:json)?\s*\{[\s\S]*?\}\s*```", "", raw_content).strip()
        return cleaned or "Staged goal for your approval.", None
    return raw_content, None


def _select_chat_model(client_info: Dict[str, Any], messages: List[Dict[str, Any]]) -> str:
    has_image = any(m.get("image") for m in messages[-10:])
    if has_image and client_info.get("vision_model"):
        return client_info["vision_model"]
    return client_info["model"]


def _format_staged_actions_reply(actions: List[Dict[str, Any]]) -> str:
    """Zero-latency deterministic summary for staged workspace mutations."""
    lines = ["**Staged for your approval:**"]
    for act in actions:
        t = act.get("type")
        d = act.get("data") or {}
        if t == "CREATE_TASK":
            lines.append(f"- Create task **{d.get('title')}** ({d.get('priority', 'MEDIUM')} priority)")
        elif t == "UPDATE_TASK_STATUS":
            lines.append(f"- Move **{d.get('taskTitle')}** -> **{d.get('status')}**")
        elif t == "UPDATE_TASK_PRIORITY":
            lines.append(f"- Set **{d.get('taskTitle')}** priority -> **{d.get('priority')}**")
        elif t == "DELETE_TASK":
            lines.append(f"- Delete task **{d.get('taskTitle')}**")
        elif t == "CREATE_SKILL":
            lines.append(f"- Add skill **{d.get('title')}** ({d.get('categoryName', 'General')})")
        elif t == "UPDATE_SKILL_PROGRESS":
            lines.append(f"- Update **{d.get('skillName')}** -> **{d.get('progress')}%**")
        elif t == "UPDATE_SKILL_SUBSKILLS":
            lines.append(f"- Update subskills for **{d.get('skillName')}**")
        elif t == "CREATE_GOAL":
            lines.append(f"- Add goal **{d.get('title')}**")
        elif t == "UPDATE_ROADMAP_PHASE":
            lines.append(f"- Update roadmap phase **{d.get('phaseTitle') or ('#' + str((d.get('phaseIndex') or 0) + 1))}** -> **{d.get('status')}**")
        elif t == "UPSERT_VAULT_NOTE":
            lines.append(f"- Save Vault note `{d.get('filePath')}`")
        elif t == "EXTRACT_NOTE_TASKS":
            lines.append(f"- Extract tasks from `{d.get('notePathOrTitle')}`")
        elif t == "LINK_RELATED_NOTES":
            lines.append(f"- Auto-link related notes on `{d.get('notePathOrTitle')}`")
    return "\n".join(lines)


async def _create_completion_resilient(
    client_info: Dict[str, Any],
    target_model: str,
    llm_messages: List[Dict[str, Any]],
    allow_tools: bool = True,
    tool_choice: str = "auto",
) -> Any:
    """Call LLM cleanly: skips cooling-down 429 models, uses Groq low reasoning effort, fails over to fast_model."""
    now = time.monotonic()
    candidates = [target_model]
    fast_model = client_info.get("fast_model")
    if fast_model and fast_model not in candidates:
        candidates.append(fast_model)

    ready = [m for m in candidates if _MODEL_COOLDOWN_UNTIL.get(m, 0) <= now]
    models_to_try = ready + [m for m in candidates if m not in ready]

    is_groq = "groq.com" in str(getattr(client_info["client"], "base_url", "")).lower()
    last_exc: Optional[Exception] = None
    for idx, model_name in enumerate(models_to_try):
        kwargs: Dict[str, Any] = {
            "model": model_name,
            "temperature": 0.2,
            "max_completion_tokens": 500,
            "messages": llm_messages,
        }
        if is_groq:
            kwargs["reasoning_effort"] = "low"
        if allow_tools:
            kwargs["tools"] = AGENT_TOOLS
            kwargs["tool_choice"] = tool_choice
        try:
            return await client_info["client"].chat.completions.create(**kwargs)
        except Exception as exc:
            last_exc = exc
            err_msg = str(exc).lower()
            if "reasoning_effort" in err_msg and "reasoning_effort" in kwargs:
                kwargs.pop("reasoning_effort", None)
                return await client_info["client"].chat.completions.create(**kwargs)
            is_tools_unsupported = allow_tools and any(w in err_msg for w in ("tool", "function")) and "400" in err_msg
            if is_tools_unsupported:
                kwargs.pop("tools", None)
                kwargs.pop("tool_choice", None)
                return await client_info["client"].chat.completions.create(**kwargs)
            is_rate_limit = "429" in err_msg or "rate limit" in err_msg or "rate_limit" in err_msg
            if is_rate_limit:
                _MODEL_COOLDOWN_UNTIL[model_name] = time.monotonic() + 5.0
                if idx + 1 < len(models_to_try):
                    logger.warning("Model %s hit 429; failing over to %s", model_name, models_to_try[idx + 1])
                    continue
                raise
            raise
    if last_exc:
        raise last_exc


async def _recover_mimicked_staging(
    client_info: Dict[str, Any],
    target_model: str,
    llm_messages: List[Dict[str, Any]],
    last_user_query: str,
    context: Dict[str, Any],
    cleaned_text: str,
    collected_actions: List[Dict[str, Any]],
    uow: Any = None,
    store: Any = None,
    user_id: Optional[str] = None,
) -> None:
    """If the LLM mimics prior 'Staged...' text without calling a tool, force a tool pass or extract deterministically."""
    if collected_actions or not re.search(r"\bstaged\b", cleaned_text or "", re.I):
        return
    try:
        forced = await _create_completion_resilient(
            client_info, target_model, llm_messages, allow_tools=True, tool_choice="required"
        )
        f_msg = forced.choices[0].message
        if hasattr(f_msg, "tool_calls") and f_msg.tool_calls:
            _dispatch_tool_calls(f_msg.tool_calls, list(llm_messages), collected_actions, uow=uow, store=store, user_id=user_id)
    except Exception:
        pass
    if not collected_actions:
        fb = _smart_fallback_response(last_user_query, context)
        collected_actions.extend(fb.get("actions") or [])


async def process_chat_message(
    messages: List[Dict[str, Any]],
    context: Optional[Dict[str, Any]] = None,
    uow: Any = None,
    store: Any = None,
    user_id: Optional[str] = None,
) -> Dict[str, Any]:
    context = context or {}
    last_user_query = ""

    for m in reversed(messages):
        if m.get("role") == "user":
            raw = m.get("content", "")
            last_user_query = raw if isinstance(raw, str) else ""
            break

    blocked_reply = check_query_guardrail(last_user_query)
    if blocked_reply:
        return {
            "reply": blocked_reply,
            "actions": [],
            "suggestedFollowUps": derive_follow_ups(context, []),
        }

    client_info = get_client()

    # GitHub URL enrichment
    if "github.com/" in last_user_query:
        github_info = await asyncio.to_thread(_fetch_github_repo_summary, last_user_query)
        if github_info:
            context["githubInspection"] = github_info

    if client_info is None:
        return _smart_fallback_response(last_user_query, context)

    has_image = any(m.get("image") for m in messages[-10:])
    allow_images = not has_image or bool(client_info.get("vision_model"))
    target_model = _select_chat_model(client_info, messages)
    llm_messages = _build_llm_messages(messages, context, allow_images=allow_images)
    collected_actions: List[Dict[str, Any]] = []

    try:
        # Agent loop — up to 4 tool iterations + 1 guaranteed final response turn
        msg = None
        for _iteration in range(5):
            allow_tools = _iteration < 4
            response = await _create_completion_resilient(client_info, target_model, llm_messages, allow_tools=allow_tools)
            msg = response.choices[0].message

            if allow_tools and hasattr(msg, "tool_calls") and msg.tool_calls:
                llm_messages.append(_serialize_tool_msg(msg))
                has_read = any(tc.function.name in READ_ONLY_TOOLS for tc in msg.tool_calls)
                _dispatch_tool_calls(msg.tool_calls, llm_messages, collected_actions, uow=uow, store=store, user_id=user_id)
                if has_read:
                    continue
                safe_actions = sanitize_agent_actions(last_user_query, collected_actions)
                if safe_actions:
                    return {
                        "reply": (msg.content or "").strip() or _format_staged_actions_reply(safe_actions),
                        "actions": safe_actions,
                        "suggestedFollowUps": derive_follow_ups(context, safe_actions),
                    }
                continue

            content = (msg.content or "").strip()
            cleaned_text, _fups = _extract_inline_action_envelope(content, collected_actions)
            await _recover_mimicked_staging(
                client_info, target_model, llm_messages, last_user_query, context, cleaned_text, collected_actions,
                uow=uow, store=store, user_id=user_id,
            )
            safe_actions = sanitize_agent_actions(last_user_query, collected_actions)
            return {
                "reply": sanitize_reply_markdown(cleaned_text) or ("Staged requested workspace changes for your approval." if safe_actions else "Done."),
                "actions": safe_actions,
                "suggestedFollowUps": _fups or derive_follow_ups(context, safe_actions),
            }

    except Exception as e:
        logger.error("Chat agent error: %s", e)

    return _smart_fallback_response(last_user_query, context)


async def auto_organize_tasks(
    tasks: List[Dict[str, Any]],
    hours_budget: int = 12,
    context: Optional[Dict[str, Any]] = None
) -> Dict[str, Any]:
    """Analyzes user's Kanban task board and reorganizes it into an optimal sprint schedule."""
    client_info = get_client()
    context = context or {}

    prompt = f"""You are the LevelUP AI Task & Kanban Auto-Scheduler.
Analyze the following list of user tasks across their Kanban board:
Tasks:
{json.dumps(tasks, indent=2)}

Learner Weekly Study Budget: {hours_budget} hours/week.

Your goal is to optimize their Kanban board:
1. Select 2 to 4 high-leverage tasks to move to 'IN_PROGRESS' (Today's / Current sprint) without exceeding daily capacity (~2-4 hours).
2. Ensure realistic priorities (HIGH, MEDIUM, LOW) based on deadlines and cognitive complexity.
3. Keep completed tasks in 'COMPLETED'.
4. Return a clear pedagogical rationale explaining why this schedule prevents burnout and maximizes learning velocity.

You MUST reply with a valid JSON object matching this schema:
{{
  "rationale": "Clear 2-sentence explanation of why these tasks were scheduled for today...",
  "moves": [
    {{
      "taskId": "id of task",
      "taskTitle": "task title",
      "targetStatus": "IN_PROGRESS" | "NOT_STARTED" | "COMPLETED",
      "priority": "HIGH" | "MEDIUM" | "LOW",
      "estimatedHours": number,
      "reason": "Short reason for this status/priority"
    }}
  ],
  "todaySprintHours": number,
  "suggestedNewTasks": [
    {{
      "title": "Optional new complementary task",
      "priority": "HIGH" | "MEDIUM",
      "estimatedHours": number
    }}
  ]
}}
"""

    if client_info is not None:
        try:
            response = await client_info['client'].chat.completions.create(
                model=client_info['model'],
                temperature=0.2,
                messages=[
                    {'role': 'system', 'content': 'You are a master productivity and learning scheduler. Always output valid JSON.'},
                    {'role': 'user', 'content': prompt}
                ]
            )
            content = response.choices[0].message.content or ''
            parsed = parse_llm_json(content)
            if isinstance(parsed, dict) and "moves" in parsed:
                return parsed
        except Exception as e:
            logger.error("Auto-schedule LLM error: %s", e)

    # Smart Fallback — respect hours_budget when scheduling focus tasks
    moves = []
    budgeted_hours = 0
    for idx, t in enumerate(tasks):
        t_id = t.get('id') or f"t_{idx}"
        status = t.get('status', 'NOT_STARTED')
        if status == 'COMPLETED':
            continue
        task_hours = 2  # estimated per task
        # Only promote to IN_PROGRESS while there is remaining budget
        if budgeted_hours + task_hours <= max(hours_budget, 0):
            moves.append({
                "taskId": t_id,
                "taskTitle": t.get('title', 'Task'),
                "targetStatus": "IN_PROGRESS",
                "priority": "HIGH",
                "estimatedHours": task_hours,
                "reason": "Top priority focus for today's learning sprint"
            })
            budgeted_hours += task_hours
        else:
            moves.append({
                "taskId": t_id,
                "taskTitle": t.get('title', 'Task'),
                "targetStatus": "NOT_STARTED",
                "priority": "MEDIUM",
                "estimatedHours": task_hours,
                "reason": "Queued in backlog for upcoming sessions"
            })

    return {
        "rationale": f"Re-balanced your Kanban board based on your {hours_budget}h weekly budget. Scheduled {budgeted_hours}h of focus tasks for today's active sprint.",
        "moves": moves,
        "todaySprintHours": budgeted_hours,
        "suggestedNewTasks": []
    }


async def stream_chat_response(
    messages: List[Dict[str, Any]],
    context: Optional[Dict[str, Any]] = None,
    uow: Any = None,
    store: Any = None,
    user_id: Optional[str] = None,
):
    """Async generator yielding SSE events for streaming chat responses."""
    context = context or {}
    last_user_query = ""

    for m in reversed(messages):
        if m.get("role") == "user":
            raw = m.get("content", "")
            last_user_query = raw if isinstance(raw, str) else ""
            break

    def _sse(data: Dict[str, Any]) -> str:
        return f"data: {json.dumps(data)}\n\n"

    blocked_reply = check_query_guardrail(last_user_query)
    if blocked_reply:
        yield _sse({"type": "token", "content": blocked_reply})
        yield _sse({"type": "done", "actions": [], "suggestedFollowUps": derive_follow_ups(context, [])})
        return

    client_info = get_client()

    if "github.com/" in last_user_query:
        github_info = await asyncio.to_thread(_fetch_github_repo_summary, last_user_query)
        if github_info:
            context["githubInspection"] = github_info

    if client_info is None:
        fallback = _smart_fallback_response(last_user_query, context)
        yield _sse({"type": "token", "content": fallback["reply"]})
        yield _sse({"type": "done", "actions": fallback["actions"], "suggestedFollowUps": fallback["suggestedFollowUps"]})
        return

    has_image = any(m.get("image") for m in messages[-10:])
    allow_images = not has_image or bool(client_info.get("vision_model"))
    target_model = _select_chat_model(client_info, messages)
    llm_messages = _build_llm_messages(messages, context, allow_images=allow_images)
    collected_actions: List[Dict[str, Any]] = []

    try:
        # Agent loop — up to 4 tool iterations + 1 guaranteed final text turn
        for _iteration in range(5):
            allow_tools = _iteration < 4
            response = await _create_completion_resilient(client_info, target_model, llm_messages, allow_tools=allow_tools)
            msg = response.choices[0].message

            if allow_tools and hasattr(msg, "tool_calls") and msg.tool_calls:
                llm_messages.append(_serialize_tool_msg(msg))
                has_read = any(tc.function.name in READ_ONLY_TOOLS for tc in msg.tool_calls)
                _dispatch_tool_calls(msg.tool_calls, llm_messages, collected_actions, uow=uow, store=store, user_id=user_id)
                if has_read:
                    continue
                safe_actions = sanitize_agent_actions(last_user_query, collected_actions)
                if safe_actions:
                    for act in safe_actions:
                        yield _sse({"type": "tool_call", "action": act})
                    fast_reply = sanitize_reply_markdown(msg.content or "") or _format_staged_actions_reply(safe_actions)
                    yield _sse({"type": "token", "content": fast_reply})
                    yield _sse({"type": "done", "actions": safe_actions, "suggestedFollowUps": []})
                    return
                continue

            raw_content = (msg.content or "").strip()
            cleaned_text, follow_ups = _extract_inline_action_envelope(raw_content, collected_actions)
            await _recover_mimicked_staging(
                client_info, target_model, llm_messages, last_user_query, context, cleaned_text, collected_actions,
                uow=uow, store=store, user_id=user_id,
            )
            safe_actions = sanitize_agent_actions(last_user_query, collected_actions)

            for act in safe_actions:
                yield _sse({"type": "tool_call", "action": act})

            default_reply = _format_staged_actions_reply(safe_actions) if safe_actions else "Done."
            clean_reply = sanitize_reply_markdown(cleaned_text) or default_reply
            tokens = re.findall(r"\S+\s*", clean_reply)
            chunk_size = 8
            for idx in range(0, len(tokens), chunk_size):
                piece = "".join(tokens[idx : idx + chunk_size])
                if piece:
                    yield _sse({"type": "token", "content": piece})
                    await asyncio.sleep(0.004)

            yield _sse({
                "type": "done",
                "actions": safe_actions,
                "suggestedFollowUps": follow_ups or derive_follow_ups(context, safe_actions),
            })
            return

    except Exception as e:
        logger.error("Stream chat error: %s", e)
        fallback = _smart_fallback_response(last_user_query, context)
        yield _sse({"type": "token", "content": fallback["reply"]})
        yield _sse({"type": "done", "actions": fallback["actions"], "suggestedFollowUps": fallback["suggestedFollowUps"]})


async def run_onboarding_agent(profile: Dict[str, Any]) -> Dict[str, Any]:
    client_info = get_client()
    if client_info is None:
        return _onboarding_fallback(profile)

    skills_str = profile.get("skills", "")
    if isinstance(skills_str, list):
        skills_str = ", ".join(skills_str)
    interests = profile.get("interests", "")
    if isinstance(interests, list):
        interests = ", ".join(interests)

    user_msg = json.dumps({
        "name": profile.get("name", ""),
        "education": profile.get("education", ""),
        "skills": skills_str,
        "interests": interests,
        "goals": profile.get("goals", ""),
        "experience": profile.get("experience", ""),
    })

    llm_messages = [
        {"role": "system", "content": ONBOARDING_SYSTEM_PROMPT},
        {"role": "user", "content": user_msg},
    ]
    collected_actions: List[Dict[str, Any]] = []

    try:
        for _iteration in range(5):
            try:
                response = await client_info["client"].chat.completions.create(
                    model=client_info["model"],
                    temperature=0.3,
                    messages=llm_messages,
                    tools=AGENT_TOOLS,
                    tool_choice="auto",
                )
            except Exception:
                response = await client_info["client"].chat.completions.create(
                    model=client_info["model"],
                    temperature=0.3,
                    messages=llm_messages,
                )

            choice = response.choices[0]
            msg = choice.message

            if hasattr(msg, "tool_calls") and msg.tool_calls:
                llm_messages.append(msg)
                for tc in msg.tool_calls:
                    args = json.loads(tc.function.arguments) if isinstance(tc.function.arguments, str) else tc.function.arguments
                    action = _tool_call_to_action(tc.function.name, args)
                    collected_actions.append(action)
                    llm_messages.append({
                        "role": "tool",
                        "tool_call_id": tc.id,
                        "content": json.dumps({"status": "queued", "action": action["type"], "details": action["data"]}),
                    })
                continue

            content = msg.content or ""
            parsed = parse_llm_json(content)
            reply = parsed.get("reply", content) if isinstance(parsed, dict) else content

            return {
                "reply": reply.strip() or "Welcome to LevelUP! I've set up your workspace.",
                "actions": collected_actions,
            }

    except Exception as e:
        logger.error("Onboarding agent error: %s", e)

    return _onboarding_fallback(profile)


def _onboarding_fallback(profile: Dict[str, Any]) -> Dict[str, Any]:
    skills_raw = profile.get("skills", "")
    if isinstance(skills_raw, str):
        skill_list = [s.strip() for s in skills_raw.split(",") if s.strip()]
    else:
        skill_list = list(skills_raw) if skills_raw else []

    goal = profile.get("goals", "Software Engineer")
    actions = []

    for i, skill_name in enumerate(skill_list[:5]):
        actions.append({
            "type": "CREATE_SKILL",
            "data": {
                "title": skill_name,
                "categoryName": "From Profile",
                "priority": "HIGH" if i < 2 else "MEDIUM",
                "progress": 0,
            },
        })
        actions.append({
            "type": "CREATE_TASK",
            "data": {
                "title": f"Start learning {skill_name}: complete a beginner tutorial",
                "priority": "HIGH" if i < 2 else "MEDIUM",
                "status": "NOT_STARTED",
                "deadline": None,
                "notes": f"First step toward mastering {skill_name} for your {goal} goal.",
            },
        })

    return {
        "reply": f"Welcome to LevelUP! I've added {len(skill_list[:5])} skills from your profile and created a learning task for each. Head to your Dashboard to get started!",
        "actions": actions,
    }

