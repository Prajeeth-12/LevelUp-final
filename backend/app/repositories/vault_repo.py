import re
from typing import Optional

from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.domain.models import NoteLink, VaultNote
from app.repositories.base import BaseRepository

_STOP_WORDS = frozenset({
    "a", "an", "and", "are", "about", "do", "does", "explain", "for", "how",
    "in", "is", "me", "my", "note", "notes", "of", "on", "or", "tell", "the",
    "to", "we", "what", "when", "where", "which", "who", "why", "with",
})


class VaultRepository(BaseRepository[VaultNote]):
    def __init__(self, session: Session):
        super().__init__(session, VaultNote)

    def list_by_user(self, user_id: str) -> list[VaultNote]:
        stmt = (
            select(VaultNote)
            .options(selectinload(VaultNote.outgoing_links))
            .where(VaultNote.user_id == user_id)
            .order_by(VaultNote.file_path)
        )
        return list(self.session.execute(stmt).scalars().all())

    def get_by_path(self, user_id: str, file_path: str) -> Optional[VaultNote]:
        stmt = (
            select(VaultNote)
            .options(selectinload(VaultNote.outgoing_links))
            .where(VaultNote.user_id == user_id, VaultNote.file_path == file_path)
        )
        return self.session.execute(stmt).scalar_one_or_none()

    def list_links_by_user(self, user_id: str) -> list[NoteLink]:
        stmt = select(NoteLink).where(NoteLink.user_id == user_id)
        return list(self.session.execute(stmt).scalars().all())

    def list_backlinks(self, user_id: str, note_id: str) -> list[VaultNote]:
        stmt = (
            select(VaultNote)
            .join(NoteLink, NoteLink.source_note_id == VaultNote.id)
            .where(NoteLink.user_id == user_id, NoteLink.target_note_id == note_id)
            .order_by(VaultNote.title)
        )
        return list(self.session.execute(stmt).scalars().all())

    def search(
        self,
        user_id: str,
        query_text: str,
        limit: int = 8,
        tag: Optional[str] = None,
    ) -> list[VaultNote]:
        raw = (query_text or "").strip()
        inline_tags = {t.lower() for t in re.findall(r"#([a-zA-Z0-9_-]+)", raw)}
        if tag and tag.strip():
            inline_tags.add(tag.strip().lstrip("#").lower())

        cleaned = re.sub(r"#[a-zA-Z0-9_-]+", " ", raw)
        words = [w.lower() for w in re.findall(r"[a-zA-Z0-9_.-]+", cleaned)]
        keywords = [w for w in words if len(w) > 1 and w not in _STOP_WORDS] or words
        phrase = " ".join(words)

        notes = self.list_by_user(user_id)
        scored: list[tuple[float, VaultNote]] = []
        for note in notes:
            note_tags = {str(t).strip().lstrip("#").lower() for t in (note.tags_json or [])}
            if inline_tags and not inline_tags.issubset(note_tags):
                continue

            title_l = (note.title or "").lower()
            path_l = (note.file_path or "").lower()
            excerpt_l = (note.content_excerpt or "").lower()
            link_l = " ".join((lk.target_title or "").lower() for lk in (note.outgoing_links or []))

            if not keywords:
                if inline_tags:
                    scored.append((5.0, note))
                continue

            score = 0.0
            if phrase and phrase in title_l:
                score += 10.0
            elif phrase and phrase in excerpt_l:
                score += 5.0

            for kw in keywords:
                if kw in title_l:
                    score += 4.0
                if kw in note_tags:
                    score += 3.5
                if kw in path_l:
                    score += 2.5
                if kw in excerpt_l:
                    score += 1.5
                if kw in link_l:
                    score += 1.5

            if score > 0:
                scored.append((score, note))

        scored.sort(key=lambda item: (-item[0], (item[1].title or "").lower()))
        return [note for _, note in scored[:limit]]
