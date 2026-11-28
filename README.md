# LegacyLens

LegacyLens is a repository-intelligence platform built as a three-service monorepo (`api`, `worker`, `web`) backed by PostgreSQL (`pgvector`) and Redis.

It transforms Git history and static complexity into interactive architectural diagnostics:

- **Hotspot Detection**: Combines normalized code churn, `lizard` cyclomatic complexity, and exponential recency decay to spotlight high-risk maintenance files in a D3 squarified treemap.
- **Co-Change Coupling**: Identifies hidden temporal dependencies (`support`, `confidence`, and `has_import_link`) across commits touching at most 30 files, visualized as an interactive D3 force-directed graph.
- **Bus Factor & Ownership**: Computes per-file and per-module bus factor (`>= 50%` and `>= 80%` knowledge concentration thresholds) plus ranked reviewer recommendations.
- **Semantic History Q&A**: Embeds commit messages with `sentence-transformers/all-MiniLM-L6-v2` (384 dimensions) into `pgvector` for semantic retrieval and cited natural-language Q&A.

---

## Monorepo Architecture

```text
.
├── api/                 # Spring Boot 3.4 (Java 21), Flyway migrations, REST API, JUnit 5 tests
├── worker/              # Python 3.11, Redis consumer, PyDriller, lizard, sentence-transformers, unit tests
├── web/                 # Containerized React + Vite + D3 service (monorepo web container)
├── src/                 # Root Vite + React + D3 client (AI Studio / local Node preview)
├── server.ts            # Express + Vite dev/preview server implementing /api/* for standalone web preview
└── docker-compose.yml   # Postgres (pgvector:pg16), Redis 7, worker, api, web
```

---

## Quick Start (Full Stack via Docker Compose)

### Prerequisites
- Docker & Docker Compose v2+
- Optional: `GEMINI_API_KEY` in `.env` for LLM synthesis on `POST /api/repos/{id}/ask` (falls back to extractive commit synthesis if omitted)

### Launch All Services

```bash
docker compose up --build
```

Services will be available at:
- **Web UI**: http://localhost:3000
- **Spring Boot API**: http://localhost:8080
- **Worker Embedding Service**: http://localhost:8001
- **PostgreSQL (`pgvector`)**: `localhost:5432` (`legacylens` / `legacylens`)
- **Redis**: `localhost:6379`

---

## Standalone Local Development & Tests

### 1. Python Worker Tests
```bash
cd worker
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
python3 -m unittest discover -s tests -v
```
*(The pure analyzer unit tests in `worker/tests/` also run with standard library `python3 -m unittest discover -s worker/tests -v` without heavy ML/git dependencies.)*

### 2. Spring Boot API Tests
```bash
cd api
./mvnw test   # or: mvn test
```
Flyway migrations (`api/src/main/resources/db/migration/V1__init_schema.sql` and `V2__indexes_and_constraints.sql`) execute automatically when the API boots against PostgreSQL.

### 3. Web Frontend & Standalone Preview
```bash
npm install
npm run dev
```
Runs the React + Vite + D3 application with the local Express API server on `http://localhost:3000`.

Run TypeScript analyzer unit tests:
```bash
npx --yes tsx --test src/lib/analyzers.test.ts
```

---

## REST API Reference

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `POST` | `/api/repos` | Submit `{ "url": "https://github.com/org/repo.git" }`, create repository + job, and enqueue to Redis |
| `GET` | `/api/repos/{id}` | Repository status and summary KPIs |
| `GET` | `/api/repos/{id}/hotspots?limit=50` | Ranked files by hotspot score with LOC, complexity, churn, and top owner |
| `GET` | `/api/repos/{id}/bus-factor?by=module` | Bus factor breakdown grouped by `module` or `file` |
| `GET` | `/api/repos/{id}/coupling?minConfidence=0.6` | Co-change coupling pairs filtered by minimum confidence |
| `GET` | `/api/repos/{id}/files/{fileId}` | Detailed file metrics, recent commit history, ownership shares, and coupled files |
| `POST` | `/api/repos/{id}/reviewers` | Body `{ "files": ["src/auth/jwt.ts"] }` -> ranked reviewer recommendations |
| `POST` | `/api/repos/{id}/ask` | Body `{ "question": "..." }` -> synthesized answer with cited commits |
| `GET` | `/api/repos/{id}/export` | Download full repository analysis summary, hotspots, bus factor, and coupling pairs as JSON |
| `GET` | `/api/jobs/{id}` | Background analysis job status and progress percentage |
