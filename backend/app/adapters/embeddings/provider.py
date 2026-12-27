"""Embedding adapters (Strategy pattern, same idea as BlobStore / LLMProvider).

* ``OpenAICompatibleEmbedder`` – real semantic vectors from any OpenAI-compatible
  endpoint (OpenAI, NVIDIA NIM, ...). Enabled by setting ``EMBEDDING_MODEL``.
* ``HashingEmbedder`` – deterministic, offline bag-of-words hashing vectors.
  Used in tests, local dev without an API key, and as an automatic fallback.

All methods are synchronous; async callers wrap them in ``asyncio.to_thread``.
"""
from __future__ import annotations

import hashlib
import logging
import math
import os
import re
from abc import ABC, abstractmethod
from functools import lru_cache

logger = logging.getLogger("levelup.embeddings")

_WORD_RE = re.compile(r"[a-z0-9_]+")


class Embedder(ABC):
    #: Stored with every vector so we never compare vectors from different models.
    model_tag: str = "unknown"

    @abstractmethod
    def embed(self, texts: list[str]) -> list[list[float]]:
        """Return one L2-normalised vector per input text."""


def _normalise(vec: list[float]) -> list[float]:
    norm = math.sqrt(sum(v * v for v in vec)) or 1.0
    return [v / norm for v in vec]


class HashingEmbedder(Embedder):
    """Feature hashing of unigrams + bigrams into a fixed-size vector."""

    DIM = 256
    model_tag = "hash-256"

    def embed(self, texts: list[str]) -> list[list[float]]:
        return [self._one(t) for t in texts]

    def _one(self, text: str) -> list[float]:
        words = _WORD_RE.findall((text or "").lower())
        grams = words + [f"{a}_{b}" for a, b in zip(words, words[1:])]
        vec = [0.0] * self.DIM
        for g in grams:
            h = int.from_bytes(hashlib.blake2b(g.encode(), digest_size=8).digest(), "big")
            vec[h % self.DIM] += 1.0 if (h >> 63) & 1 else -1.0
        return _normalise(vec)


class OpenAICompatibleEmbedder(Embedder):
    BATCH = 32

    def __init__(self, api_key: str, base_url: str, model: str):
        from openai import OpenAI

        self._client = OpenAI(api_key=api_key, base_url=base_url, timeout=8.0, max_retries=0)
        self._model = model
        self.model_tag = model
        # NVIDIA NIM retrieval models require an extra ``input_type`` field.
        self._is_nim = "nvidia.com" in base_url

    def embed(self, texts: list[str], *, is_query: bool = False) -> list[list[float]]:
        out: list[list[float]] = []
        for i in range(0, len(texts), self.BATCH):
            batch = [t[:6000] for t in texts[i : i + self.BATCH]]
            kwargs = {}
            if self._is_nim:
                kwargs["extra_body"] = {"input_type": "query" if is_query else "passage", "truncate": "END"}
            resp = self._client.embeddings.create(model=self._model, input=batch, **kwargs)
            out.extend(_normalise(list(d.embedding)) for d in resp.data)
        return out


class ResilientEmbedder(Embedder):
    """Tries the remote model first; falls back to hashing if the call fails.

    The ``model_tag`` of the vectors actually produced is returned by
    ``embed_tagged`` so callers can store the right tag next to each vector.
    """

    def __init__(self, primary: Embedder, fallback: Embedder):
        self.primary = primary
        self.fallback = fallback
        self.model_tag = primary.model_tag

    def embed(self, texts: list[str]) -> list[list[float]]:
        return self.embed_tagged(texts)[1]

    def embed_tagged(self, texts: list[str], *, is_query: bool = False) -> tuple[str, list[list[float]]]:
        try:
            if isinstance(self.primary, OpenAICompatibleEmbedder):
                return self.primary.model_tag, self.primary.embed(texts, is_query=is_query)
            return self.primary.model_tag, self.primary.embed(texts)
        except Exception as exc:  # network, quota, bad model name ...
            logger.warning("Embedding model failed (%s); using offline hashing fallback", exc)
            return self.fallback.model_tag, self.fallback.embed(texts)


@lru_cache(maxsize=1)
def get_embedder() -> ResilientEmbedder:
    model = os.getenv("EMBEDDING_MODEL", "").strip()
    api_key = os.getenv("EMBEDDING_API_KEY") or os.getenv("OPENAI_API_KEY") or ""
    base_url = os.getenv("EMBEDDING_BASE_URL") or os.getenv("OPENAI_BASE_URL") or "https://api.openai.com/v1"
    hashing = HashingEmbedder()
    if model and api_key and api_key not in ("your-api-key-here", "mock-openai-key"):
        try:
            return ResilientEmbedder(OpenAICompatibleEmbedder(api_key, base_url, model), hashing)
        except Exception as exc:
            logger.warning("Could not build embedding client: %s", exc)
    return ResilientEmbedder(hashing, hashing)
