# LevelUP — Unified Mastery, AWS Architecture, Scalability & Obsidian StudyVault Plan

> [!IMPORTANT]
> **Goal:** Master **100% of your LevelUP codebase and live AWS production deployment (`https://levelup.prajeeth.tech`)** from the database bottom-up, build a permanent **Obsidian Revision Vault (`StudyVault/`)** as we go, practice **maximum SDE interview POV questions** at the end of every module, and then move into **Stage 2 Scalability (`Redis`, `SQS`, `DynamoDB`, `Lambda`)**.
> *(Note: All removed payment/billing/quota subsystems have been stripped from this plan so everything matches your clean, current codebase.)*

---

## 🧠 How Every Single Module Will Be Taught (Our 5-Step Formula)

For each module (`1 → 6` in Stage 1, then `7 → 9` in Stage 2), we follow this exact repeatable structure:
1. **How It Works With Actual Code in Your App:** Concrete walkthrough of the key functions, classes, and execution flow in your files (no fluff, focused on the lines that matter).
2. **HLD & LLD + Design Patterns Used:** Architectural boundaries, Mermaid class/sequence/ER diagrams, and exact software engineering patterns (`UnitOfWork`, `Repository`, `Strategy`, `Factory`, `Singleton`, `Observer/EventBus`).
3. **Local Laptop vs. Live AWS Production (`https://levelup.prajeeth.tech`):** Exact side-by-side comparison of how the same code behaves on `localhost` vs. your AWS VPC/CloudFront/EC2/RDS/S3/SSM setup.
4. **Maximum SDE Interview POV Questions & Live Check:** Comprehensive list of interview traps, trade-offs, failure modes, and *"Why X over Y?"* answers—followed by **2–3 live SDE interview questions** for you to answer before unlocking the next module.
5. **Obsidian Revision Note Saved Automatically (`StudyVault/`):** Every module produces clean, interlinked Obsidian `.md` notes (`[[WikiLinks]]`, YAML frontmatter, `#tags`, diagrams, and collapsible `> [!question]-` active-recall interview flashcards) inside [StudyVault/](file:///c:/WORKS/VsCode/LevelUp/StudyVault).

---

## 🏗️ Stage 1: Master Your Existing Project Bottom-Up (Modules 1 → 6)

```mermaid
flowchart BT
    M1["Module 1: Database & 3NF Schema\n(SQLite locally vs Private RDS PostgreSQL)"] --> M2["Module 2: Repositories & Unit of Work\n(BaseRepository, selectinload, Atomic ACID Commits)"]
    M2 --> M3["Module 3: Adapters & Security\n(BlobStore Strategy, Keyless IAM S3, LLM Singleton, Firebase JWT)"]
    M3 --> M4["Module 4: Domain Use Cases, Events & Graph\n(AdoptRoadmap, SyncVault SHA-256, EventBus, GraphBuilder)"]
    M4 --> M5["Module 5: AI Agents, Gap Analyzer & MCP\n(5-Turn Tool Loop, Guardrails, SSE, NLP Matcher, /mcp + OAuth 2.1)"]
    M5 --> M6["Module 6: Frontend SPA & AWS Edge\n(React Code-Splitting, Hybrid State, CloudFront -> S3 OAC + EC2 :8000)"]
```

| Module | Exact App Files Covered | HLD / LLD & Design Patterns | Local Laptop vs. Live AWS (`levelup.prajeeth.tech`) | Obsidian Note Output |
| :--- | :--- | :--- | :--- | :--- |
| **Module 1: Database & 3NF Schema (Bottom)** | [domain/models.py](file:///c:/WORKS/VsCode/LevelUp/backend/app/domain/models.py), [core/database.py](file:///c:/WORKS/VsCode/LevelUp/backend/app/core/database.py), [domain/enums.py](file:///c:/WORKS/VsCode/LevelUp/backend/app/domain/enums.py), [alembic/](file:///c:/WORKS/VsCode/LevelUp/backend/alembic) | **3NF Normalization** (16 tables), Partial Unique Index (`uq_one_active_roadmap_per_user`), Composite B-Tree Index (`ix_tasks_user_status_deadline`), Check/Unique Constraints, Cascade Rules, SQLite FK Pragma, Idempotent `_ensure_schema_columns`, SQL vs Blob Hybrid Split | **Local:** `backend/levelup.db` (`SQLite` file + `PRAGMA foreign_keys=ON`) <br/> **AWS:** `levelup-postgres` (`Amazon RDS PostgreSQL db.t4g.micro`, Private Subnet `:5432`, locked to `LevelUp-RDS-SG`) | `StudyVault/01-Database-3NF/` |
| **Module 2: Repositories & Unit of Work** | [repositories/base.py](file:///c:/WORKS/VsCode/LevelUp/backend/app/repositories/base.py), [learning_repos.py](file:///c:/WORKS/VsCode/LevelUp/backend/app/repositories/learning_repos.py), [vault_repo.py](file:///c:/WORKS/VsCode/LevelUp/backend/app/repositories/vault_repo.py), `UnitOfWork` in [database.py](file:///c:/WORKS/VsCode/LevelUp/backend/app/core/database.py) | **Generic Repository Pattern** (`BaseRepository[T]`), **Unit of Work** (shared `Session`, `flush` vs `commit`, automatic `__aexit__` rollback), **Eager Loading** (`selectinload` solving $N+1$ queries), **FastAPI Dependency Injection** (`Depends(get_uow)`) | **Local & AWS:** 100% identical SQLAlchemy 2.0 Python code—only `DATABASE_URL` switches from `sqlite:///./levelup.db` to `postgresql+psycopg2://...?sslmode=require` | `StudyVault/02-Repositories-UoW/` |
| **Module 3: Cloud/AI Adapters & Security** | [adapters/storage/blob_store.py](file:///c:/WORKS/VsCode/LevelUp/backend/app/adapters/storage/blob_store.py), [adapters/llm/provider.py](file:///c:/WORKS/VsCode/LevelUp/backend/app/adapters/llm/provider.py), [services/llm_client.py](file:///c:/WORKS/VsCode/LevelUp/backend/app/services/llm_client.py), [core/security.py](file:///c:/WORKS/VsCode/LevelUp/backend/app/core/security.py), [core/config.py](file:///c:/WORKS/VsCode/LevelUp/backend/app/core/config.py) | **Strategy / Ports & Adapters** (`BlobStore` ABC → `LocalBlobStore`, `MemoryBlobStore`, `S3BlobStore` + path traversal guard), **Singleton** (`@lru_cache` `AsyncOpenAI` pool + backoff retries), **Stateless JWT AuthN**, **RBAC & IDOR AuthZ**, **Keyless IAM Auth** | **Local:** `.vault_blobs/` disk + `.env` + double-locked `BYPASS_AUTH=true` <br/> **AWS:** S3 `levelup-vault-535002892953-aps1` via EC2 Instance Profile (`IMDSv2 LevelUpEC2Role`, zero hardcoded AWS keys!) + AWS SSM `SecureString` + Firebase RSA JWT (`BYPASS_AUTH=false`) | `StudyVault/03-Adapters-Security/` |
| **Module 4: Domain Use Cases, Events & Graph** | [roadmaps/use_cases.py](file:///c:/WORKS/VsCode/LevelUp/backend/app/modules/roadmaps/use_cases.py), [vault/use_cases.py](file:///c:/WORKS/VsCode/LevelUp/backend/app/modules/vault/use_cases.py), [domain/markdown_parser.py](file:///c:/WORKS/VsCode/LevelUp/backend/app/domain/markdown_parser.py), [graph/builder.py](file:///c:/WORKS/VsCode/LevelUp/backend/app/modules/graph/builder.py), [core/events.py](file:///c:/WORKS/VsCode/LevelUp/backend/app/core/events.py), [tasks/router.py](file:///c:/WORKS/VsCode/LevelUp/backend/app/modules/tasks/router.py) | **Factory** (`RoadmapFactory`), **Use-Case Interactors** (`AdoptRoadmapUseCase` 7-table atomic write, `SyncVaultUseCase` SHA-256 content-hash diffing & `[[WikiLink]]` resolution), **Observer / Event Bus** (`DomainEventBus`, `TaskCompletedEvent`), **Pure Functional Projection** (`GraphBuilder`) | Raw `.md` notes & uploaded diagram images stored in **S3**, relational metadata/study-folder bindings/`NoteLink` edges indexed in **Private RDS**, unified 5-node-type graph projected on demand | `StudyVault/04-UseCases-Events-Graph/` |
| **Module 5: AI Agents, Gap Analyzer & Embedded MCP** | [services/chat_agent.py](file:///c:/WORKS/VsCode/LevelUp/backend/app/services/chat_agent.py), [services/ai_guardrails.py](file:///c:/WORKS/VsCode/LevelUp/backend/app/services/ai_guardrails.py), [routes/ai.py](file:///c:/WORKS/VsCode/LevelUp/backend/app/routes/ai.py), [routes/gap_analyzer.py](file:///c:/WORKS/VsCode/LevelUp/backend/app/routes/gap_analyzer.py), [analyzer/matcher.py](file:///c:/WORKS/VsCode/LevelUp/backend/app/services/analyzer/matcher.py), [modules/mcp/server.py](file:///c:/WORKS/VsCode/LevelUp/backend/app/modules/mcp/server.py), [modules/mcp/oauth.py](file:///c:/WORKS/VsCode/LevelUp/backend/app/modules/mcp/oauth.py) | **5-Turn Tool-Calling Agent Loop** (Read-in-loop vs HITL Staged Mutations), **3-Layer Guardrails** (injection pre-filter, SSRF guard, post-LLM regex intent sanitizer), **Hybrid SSE Streaming**, **Deterministic NLP + HTL Velocity Math**, **Stateless HTTP MCP** (8 tools, `ContextVar` isolation, SHA-256 keys + OAuth 2.1 PKCE) | **Local:** `http://localhost:8000/ai/chat/stream` & `/mcp` <br/> **AWS:** `https://levelup.prajeeth.tech/mcp` & SSE through CloudFront (`X-Accel-Buffering: no`, `AllViewerExceptHostHeader`, `CloudFront-Forwarded-Proto`) | `StudyVault/05-AI-Analyzer-MCP/` |
| **Module 6: Frontend SPA & AWS Edge Architecture** | [main.py](file:///c:/WORKS/VsCode/LevelUp/backend/app/main.py), [App.jsx](file:///c:/WORKS/VsCode/LevelUp/frontend/src/App.jsx), [store/useAppStore.ts](file:///c:/WORKS/VsCode/LevelUp/frontend/src/store/useAppStore.ts), [services/v1Api.js](file:///c:/WORKS/VsCode/LevelUp/frontend/src/services/v1Api.js), [services/httpClient.js](file:///c:/WORKS/VsCode/LevelUp/frontend/src/services/httpClient.js), Contexts, Kanban & Voice UI | **Route-Level Code Splitting** (`React.lazy` + `Suspense`), **Hybrid State** (Zustand `persist` + Contexts + React Query), **Same-Origin Edge Routing** (`getApiBaseUrl()` returns `""` in prod!), **CloudFront OAC** (private S3 SPA bucket), **SPA Fallback** (`403/404 -> /index.html`), **Security Group Chaining** | **Local:** Vite `:3000` → CORS → Uvicorn `:8000` <br/> **AWS:** `https://levelup.prajeeth.tech` → CloudFront (`E17CTPN386UUJH`) routes `/` to private S3 (OAC) and `/api/*`, `/ai/*`, `/mcp` to EC2 (`i-05b0947d7141e3c7b:8000`) locked via CloudFront Prefix List (`pl-9aa247f3` → `LevelUp-Backend-SG` → `LevelUp-RDS-SG`) | `StudyVault/06-Frontend-AWS-Edge/` |

---

## 🚀 Stage 2: System Design & Production Scalability Upgrades (Modules 7 → 9)

Once Modules 1–6 are mastered, we design and implement how LevelUP scales from 1 EC2 + RDS instance to **100k+ concurrent users**:

| Module | Target Architecture Upgrade | Key System Design & Interview Concepts | Obsidian Note Output |
| :--- | :--- | :--- | :--- |
| **Module 7: Distributed Caching & Rate Limiting (`Redis` / `ElastiCache`)** | **Cache-Aside** for `/api/v1/u/{username}` & `/api/v1/graph` + **Redis-backed `SlowAPI`** | Cache Hit/Miss flow, TTL vs explicit write invalidation, Cache Stampede / Thundering Herd prevention, why in-memory rate limiting breaks across multiple Gunicorn/EC2 workers | `StudyVault/07-Scale-Redis-Caching/` |
| **Module 8: Async Background Queues (`Amazon SQS` + Worker + DLQ)** | Offload Resume PDF/NLP Gap Analysis, LLM Roadmap Generation & Bulk Vault Sync | `202 Accepted` + Job Status Polling/SSE, SQS Visibility Timeout, **At-Least-Once Delivery & Idempotent Consumers**, Exponential Backoff, **Dead-Letter Queue (DLQ)** poison-pill handling | `StudyVault/08-Scale-SQS-Async-Workers/` |
| **Module 9: High-Write Telemetry & Event Compute (`DynamoDB` + `Lambda` + `AsyncSession`)** | Offload high-write `ActivityLog`/chat traces to DynamoDB + S3-triggered Asset Lambda + `asyncpg`/PgBouncer | Separating OLTP 3NF relational state (RDS) from high-ingestion append-only event streams (DynamoDB partition keys `(user_id, timestamp)`), S3 Event Notifications → Lambda image validation/compression, Connection Pooling | `StudyVault/09-Scale-DynamoDB-Lambda/` |

---

## 📂 Dedicated Obsidian Vault Structure (`c:\WORKS\VsCode\LevelUp\StudyVault\`)

You can open `c:\WORKS\VsCode\LevelUp\StudyVault` directly in **Obsidian** (`Open folder as vault`) at any time:

```text
StudyVault/
├── 00-Dashboard/
│   ├── 00-LevelUP-Master-MOC.md         # Map of Content linking every concept & Q&A bank
│   └── 01-Architecture-Cheat-Sheet.md   # 5-minute pre-interview rapid revision sheet (built progressively)
├── 01-Database-3NF/
│   ├── Concept-3NF-Schema-and-Indexes.md
│   └── Interview-QA-Database-3NF.md     # Maximum SDE Interview POV Questions (collapsible active-recall cards)
├── 02-Repositories-UoW/
├── 03-Adapters-Security/
├── 04-UseCases-Events-Graph/
├── 05-AI-Analyzer-MCP/
├── 06-Frontend-AWS-Edge/
├── 07-Scale-Redis-Caching/
├── 08-Scale-SQS-Async-Workers/
└── 09-Scale-DynamoDB-Lambda/
```

---

### Ready to Begin Stage 1 · Module 1 (Database & 3NF Schema)?
Confirm if this `plans.md` structure looks good to you, and we will immediately start **Module 1: Database & 3NF Schema** (Code walkthrough + HLD/LLD + Local SQLite vs AWS Private RDS + Maximum SDE Interview POV Q&A + generating `StudyVault/01-Database-3NF/` notes)!
