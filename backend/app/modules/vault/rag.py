"""Hybrid RAG retrieval over the Cloud Vault.

Three signals are fused with Reciprocal Rank Fusion (RRF):
  1. BM25 keyword score over note chunks   (exact terms, names, code identifiers)
  2. Cosine similarity of chunk embeddings (meaning, paraphrases)
  3. Existing title/tag/path scorer        (``VaultRepository.search``; works for
     notes that are not embedded yet and for #tag queries)

``#tag`` / ``tag=`` act as a hard metadata filter, so a query like
"#redis what is eviction" first narrows to tagged notes, then ranks within them.

Everything here is synchronous; async callers use ``asyncio.to_thread``.
"""
from __future__ import annotations

import math
import re
from collections import Counter
from typing import Optional

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.adapters.embeddings.provider import ResilientEmbedder, get_embedder
from app.domain.chunker import chunk_markdown
from app.domain.models import NoteChunk, VaultNote
from app.repositories.vault_repo import VaultRepository

_TOKEN_RE = re.compile(r"[a-z0-9_]+")
_TAG_RE = re.compile(r"#([a-zA-Z0-9_-]+)")
_STOP = frozenset(
    "a an and are about do does explain for how i in is it me my note notes of on or tell the to we what when "
    "where which who why with say said".split()
)
RRF_K = 60


def _tokens(text: str) -> list[str]:
    return [t for t in _TOKEN_RE.findall((text or "").lower()) if t not in _STOP and len(t) > 1]


def reindex_note(session: Session, note: VaultNote, raw_content: str, embedder: Optional[ResilientEmbedder] = None) -> int:
    """Replace all chunks of ``note`` with fresh ones. Never raises into the caller's save path."""
    embedder = embedder or get_embedder()
    session.query(NoteChunk).filter(NoteChunk.note_id == note.id).delete(synchronize_session=False)
    chunks = chunk_markdown(raw_content, note.title)
    if not chunks:
        return 0
    # Title + heading give each chunk context when it is embedded on its own.
    inputs = [f"{note.title} — {c.heading}\n{c.text}" for c in chunks]
    model_tag, vectors = embedder.embed_tagged(inputs)
    for c, vec in zip(chunks, vectors):
        session.add(
            NoteChunk(
                user_id=note.user_id,
                note_id=note.id,
                chunk_index=c.index,
                heading=c.heading[:200],
                text=c.text,
                embedding=vec,
                embed_model=model_tag,
            )
        )
    return len(chunks)


def _bm25(query_terms: list[str], docs: list[list[str]], k1: float = 1.5, b: float = 0.75) -> list[float]:
    n = len(docs)
    if not n or not query_terms:
        return [0.0] * n
    avgdl = (sum(len(d) for d in docs) / n) or 1.0
    df: Counter[str] = Counter()
    for d in docs:
        df.update(set(d))
    scores = []
    for d in docs:
        tf = Counter(d)
        s = 0.0
        for term in set(query_terms):
            if term not in tf:
                continue
            idf = math.log(1 + (n - df[term] + 0.5) / (df[term] + 0.5))
            s += idf * tf[term] * (k1 + 1) / (tf[term] + k1 * (1 - b + b * len(d) / avgdl))
        scores.append(s)
    return scores


def _ranked(scores: list[float]) -> list[int]:
    """Indices of positive scores, best first."""
    return [i for i, s in sorted(enumerate(scores), key=lambda p: -p[1]) if s > 0]


def hybrid_search(
    session: Session,
    user_id: str,
    query: str,
    *,
    tag: Optional[str] = None,
    limit: int = 5,
    embedder: Optional[ResilientEmbedder] = None,
) -> list[dict]:
    """Return up to ``limit`` notes, each with its best matching passages."""
    embedder = embedder or get_embedder()
    raw = (query or "").strip()
    tags = {t.lower() for t in _TAG_RE.findall(raw)}
    if tag and tag.strip():
        tags.add(tag.strip().lstrip("#").lower())
    text_query = _TAG_RE.sub(" ", raw).strip()

    repo = VaultRepository(session)
    notes = {n.id: n for n in repo.list_by_user(user_id)}
    if tags:
        notes = {
            nid: n
            for nid, n in notes.items()
            if tags.issubset({str(t).strip().lstrip("#").lower() for t in (n.tags_json or [])})
        }
    if not notes:
        return []

    chunks = list(
        session.execute(select(NoteChunk).where(NoteChunk.user_id == user_id, NoteChunk.note_id.in_(list(notes)))).scalars()
    )

    note_rrf: Counter[str] = Counter()
    best_chunks: dict[str, list[tuple[float, NoteChunk]]] = {}

    if text_query and chunks:
        terms = _tokens(text_query)
        kw_rank = _ranked(_bm25(terms, [_tokens(f"{c.heading} {c.text}") for c in chunks]))

        model_tag, qvecs = embedder.embed_tagged([text_query], is_query=True)
        qv = qvecs[0]
        vec_scores = [
            sum(a * b for a, b in zip(qv, c.embedding)) if c.embedding and c.embed_model == model_tag else 0.0
            for c in chunks
        ]
        vec_rank = _ranked(vec_scores)[:50]

        chunk_rrf: Counter[int] = Counter()
        for rank, idx in enumerate(kw_rank[:50]):
            chunk_rrf[idx] += 1 / (RRF_K + rank + 1)
        for rank, idx in enumerate(vec_rank):
            chunk_rrf[idx] += 1 / (RRF_K + rank + 1)
        for idx, score in chunk_rrf.items():
            c = chunks[idx]
            best_chunks.setdefault(c.note_id, []).append((score, c))
        for nid, lst in best_chunks.items():
            note_rrf[nid] += max(s for s, _ in lst)

    # Third signal: title / tag / path / link scorer (also the only signal for un-embedded notes).
    legacy_query = raw if not tags else (text_query or " ".join(f"#{t}" for t in tags))
    legacy = [n for n in repo.search(user_id, legacy_query, limit=20, tag=None) if n.id in notes]
    for rank, n in enumerate(legacy):
        note_rrf[n.id] += 1 / (RRF_K + rank + 1)
    if tags and not text_query:  # pure tag browse
        for n in notes.values():
            note_rrf.setdefault(n.id, 0.0001)

    results = []
    for nid, score in note_rrf.most_common(limit):
        n = notes[nid]
        passages = [
            {"heading": c.heading, "text": c.text[:700]}
            for _, c in sorted(best_chunks.get(nid, []), key=lambda p: -p[0])[:2]
        ]
        results.append(
            {
                "id": n.id,
                "title": n.title,
                "file_path": n.file_path,
                "source_url": n.source_url,
                "tags": list(n.tags_json or []),
                "excerpt": (n.content_excerpt or "")[:400],
                "passages": passages,
                "score": round(score, 5),
            }
        )
    return results
