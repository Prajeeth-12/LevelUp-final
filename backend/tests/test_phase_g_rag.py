import pytest
from httpx import ASGITransport, AsyncClient


@pytest.fixture
async def rag_client(tmp_path, monkeypatch):
    from app.adapters.storage.blob_store import MemoryBlobStore, get_blob_store
    from app.core import database, security
    from app.core.database import UnitOfWork, create_engine_and_sessionmaker, init_db
    from app.main import app

    engine, session_factory = create_engine_and_sessionmaker(f"sqlite:///{tmp_path}/rag.db")
    await init_db(engine)
    store = MemoryBlobStore()

    async def _override_uow():
        async with UnitOfWork(session_factory) as uow:
            yield uow

    monkeypatch.setattr(security.settings, "ENV", "development")
    monkeypatch.setattr(security.settings, "BYPASS_AUTH", True)
    monkeypatch.setenv("EMBEDDING_MODEL", "")
    from app.adapters.embeddings.provider import get_embedder
    get_embedder.cache_clear()
    app.dependency_overrides[database.get_uow] = _override_uow
    app.dependency_overrides[get_blob_store] = lambda: store
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        yield client, session_factory, store
    app.dependency_overrides.clear()
    engine.dispose()


def test_chunker_splits_by_heading_and_size():
    from app.domain.chunker import MAX_CHARS, chunk_markdown

    md = "---\ntags: [x]\n---\n# Title\nintro\n## Eviction\n" + ("LRU removes old keys. " * 120) + "\n## Short\nhello"
    chunks = chunk_markdown(md, "Title")
    assert len(chunks) >= 3
    assert any(c.heading == "Eviction" for c in chunks)
    assert all(len(c.text) <= MAX_CHARS * 1.6 for c in chunks)
    assert "tags:" not in " ".join(c.text for c in chunks)


def test_hashing_embedder_is_deterministic_and_normalised():
    from app.adapters.embeddings.provider import HashingEmbedder

    e = HashingEmbedder()
    a, b = e.embed(["redis lru eviction", "redis lru eviction"])
    assert a == b
    assert abs(sum(v * v for v in a) - 1.0) < 1e-6


@pytest.mark.asyncio
async def test_save_indexes_chunks_and_semantic_search_finds_deep_content(rag_client):
    client, session_factory, _ = rag_client
    # The searched phrase lives far below the 600-char excerpt the old search used.
    long_intro = "Intro paragraph about general caching. " * 40
    content = (
        "---\ntags: [caching]\n---\n# Distributed Caching\n" + long_intro +
        "\n## Consistent Hashing\nVirtual nodes spread keys evenly so adding a shard moves few keys.\n"
    )
    r = await client.put("/api/v1/vault/notes", json={"file_path": "Systems/caching.md", "content": content})
    assert r.status_code == 200
    await client.put("/api/v1/vault/notes", json={"file_path": "DSA/trie.md", "content": "# Trie\nPrefix tree for autocomplete.\n#dsa"})

    from app.domain.models import NoteChunk
    with session_factory() as s:
        assert s.query(NoteChunk).count() >= 3

    res = (await client.get("/api/v1/vault/semantic-search", params={"q": "virtual nodes shard"})).json()
    assert res and res[0]["file_path"] == "Systems/caching.md"
    assert any("Virtual nodes" in p["text"] for p in res[0]["passages"])

    tagged = (await client.get("/api/v1/vault/semantic-search", params={"q": "#dsa prefix"})).json()
    assert [n["file_path"] for n in tagged] == ["DSA/trie.md"]


@pytest.mark.asyncio
async def test_resave_replaces_chunks_and_delete_cascades(rag_client):
    client, session_factory, _ = rag_client
    r = await client.put("/api/v1/vault/notes", json={"file_path": "a.md", "content": "# A\nalpha beta"})
    note_id = r.json()["id"]
    await client.put("/api/v1/vault/notes", json={"file_path": "a.md", "content": "# A\ngamma delta\n## More\nepsilon"})

    from app.domain.models import NoteChunk
    with session_factory() as s:
        texts = [c.text for c in s.query(NoteChunk).all()]
    assert not any("alpha" in t for t in texts) and any("gamma" in t for t in texts)

    assert (await client.delete(f"/api/v1/vault/notes/{note_id}")).status_code == 200
    with session_factory() as s:
        assert s.query(NoteChunk).count() == 0


@pytest.mark.asyncio
async def test_reindex_backfills_existing_notes(rag_client):
    client, session_factory, _ = rag_client
    await client.put("/api/v1/vault/notes", json={"file_path": "b.md", "content": "# B\nbackfill me"})
    from app.domain.models import NoteChunk
    with session_factory() as s:
        s.query(NoteChunk).delete()
        s.commit()
    out = (await client.post("/api/v1/vault/reindex")).json()
    assert out["notes_indexed"] == 1 and out["chunks"] >= 1
