import pytest


@pytest.fixture(autouse=True)
def _offline_embeddings_for_tests(monkeypatch):
    """Keep all unit/integration tests deterministic and offline even when .env sets EMBEDDING_MODEL."""
    from app.adapters.embeddings.provider import get_embedder

    monkeypatch.setenv("EMBEDDING_MODEL", "")
    get_embedder.cache_clear()
    yield
    get_embedder.cache_clear()
