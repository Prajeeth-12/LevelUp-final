"""Split a markdown note into heading-aware chunks for retrieval (RAG)."""
from __future__ import annotations

import re
from dataclasses import dataclass

_FRONTMATTER_RE = re.compile(r"\A---\s*\n.*?\n---\s*\n", re.DOTALL)
_HEADING_RE = re.compile(r"^(#{1,6})\s+(.*)$")

MAX_CHARS = 900
OVERLAP_CHARS = 120


@dataclass(frozen=True)
class Chunk:
    index: int
    heading: str
    text: str


def _split_long(text: str) -> list[str]:
    if len(text) <= MAX_CHARS:
        return [text]
    parts, buf = [], ""
    for para in re.split(r"\n\s*\n", text):
        if buf and len(buf) + len(para) + 2 > MAX_CHARS:
            parts.append(buf.strip())
            buf = buf[-OVERLAP_CHARS:] + "\n\n" + para
        else:
            buf = f"{buf}\n\n{para}" if buf else para
        while len(buf) > MAX_CHARS * 1.5:  # one giant paragraph / code block
            parts.append(buf[:MAX_CHARS].strip())
            buf = buf[MAX_CHARS - OVERLAP_CHARS :]
    if buf.strip():
        parts.append(buf.strip())
    return parts


def chunk_markdown(content: str, title: str = "") -> list[Chunk]:
    body = _FRONTMATTER_RE.sub("", content or "", count=1)
    sections: list[tuple[str, list[str]]] = [(title, [])]
    for line in body.splitlines():
        m = _HEADING_RE.match(line)
        if m:
            sections.append((m.group(2).strip(), []))
        else:
            sections[-1][1].append(line)

    chunks: list[Chunk] = []
    for heading, lines in sections:
        text = "\n".join(lines).strip()
        if not text:
            continue
        for piece in _split_long(text):
            chunks.append(Chunk(index=len(chunks), heading=heading or title, text=piece))
    return chunks
