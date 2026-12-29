# StreamSphere — Video Content, Playback Entitlements & Subscription Platform

> **Project 14 | Media & Entertainment / OTT Streaming**  
> Complete full-stack implementation covering all **15 mandatory hands-on assessments** with server-side playback security, idempotent media processing, FastAPI recommendations, PostgreSQL schema/migrations, Next.js App Router frontend, Docker/Nginx HTTPS infrastructure, GitHub Actions CI/CD, OpenAPI/Postman docs, and incident playbooks.

## Live Deployment

- **Web App (Next.js 15):** https://streamsphere-web-delta.vercel.app
- **Core REST API (Express):** https://streamsphere-api-sigma.vercel.app/api/v1
- **API Swagger UI:** https://streamsphere-api-sigma.vercel.app/api/v1/docs/
- **API Health / Readiness:** https://streamsphere-api-sigma.vercel.app/healthz · https://streamsphere-api-sigma.vercel.app/readyz
- **Media & Recommendations Service (FastAPI):** https://streamsphere-media-seven.vercel.app
- **FastAPI Swagger UI:** https://streamsphere-media-seven.vercel.app/docs
- **GitHub Repository:** https://github.com/suhana2312/streamsphere
- **Audit Report:** [docs/AUDIT_REPORT.md](docs/AUDIT_REPORT.md)

## Repository Structure

```text
streamsphere/
├── apps/
│   ├── api/                 # Node.js + Express + TypeScript REST API v1
│   └── web/                 # Next.js 15 App Router + React 19 + Tailwind + TanStack Query
├── services/
│   └── media-python/        # Python 3 + FastAPI + Pydantic + Pillow media & recommendations service
├── db/
│   ├── migrations/          # Versioned forward-only PostgreSQL migrations (001–004)
│   └── seed/                # Synthetic OTT catalog & plans seed SQL
├── infra/
│   ├── nginx/               # HTTPS TLS 1.3 reverse proxy config
│   └── scripts/             # PostgreSQL backup.sh & restore.sh drill scripts
├── docs/
│   ├── api/                 # OpenAPI 3.1 (Express + FastAPI) & Postman v2.1 collection
│   ├── assessments/         # 15-assessment traceability matrix
│   ├── evidence/            # Captured pytest outputs & benchmark reports
│   ├── architecture.md      # Mermaid architecture diagram, data ownership & ADRs
│   ├── database-er.md       # Mermaid ER diagram & indexing strategy
│   ├── data-flow.md         # Sequence diagrams (playback auth & media pipeline)
│   ├── git-workflow.md      # Branch protection, SemVer & review gates
│   ├── deployment-runbook.md # Local, staging, production HTTPS & backup/restore
│   └── incident-playbooks.md # All 5 incident simulations & Capstone root cause analysis
├── .github/
│   ├── workflows/ci-cd.yml  # Automated API/UI/Python tests, security scan & Docker builds
│   ├── CODEOWNERS
│   └── pull_request_template.md
├── docker-compose.yml       # Local stack (PostgreSQL, Redis, MinIO, FastAPI, Express, Next.js)
├── docker-compose.prod.yml  # Hardened prod override (Nginx TLS, private DB, worker limits)
├── CHANGELOG.md
├── SECURITY.md
└── .env.example             # Safe placeholder configuration (zero committed secrets)
```

## Quick Start

### Prerequisites
- Node.js 20+ (verified on Node 24)
- Python 3.12+ (verified on Python 3.14)
- PostgreSQL 15+ (or Docker Compose)
- Redis 7+ (optional locally — graceful memory fallback for dev/tests)
- Docker & Docker Compose (for containerized stack)

### 1. Configure Environment
```bash
cp .env.example .env
```

### 2. Run Python FastAPI Media & Recommendations Service
```bash
cd services/media-python
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000
```

### 3. Start Database, Migrate & Seed
```bash
docker compose up -d postgres redis minio
cd apps/api
npm install
npm run db:migrate
npm run db:seed
npm run dev
```

### 4. Start Next.js Frontend
```bash
cd apps/web
npm install
npm run dev
```
Open `http://localhost:3000` (API Swagger UI: `http://localhost:4000/api/v1/docs`).

### Synthetic Sandbox Demo Accounts
All seeded accounts use the password defined by `SEED_DEMO_PASSWORD` (default local sandbox value: `StreamSphere#2026!`):
- `viewer@streamsphere.example` (`viewer` — Active Basic HD)
- `free@streamsphere.example` (`viewer` — Free Explorer)
- `expired@streamsphere.example` (`viewer` — Expired Premium for replay testing)
- `editor@streamsphere.example` (`content_editor`)
- `ops@streamsphere.example` (`media_ops`)
- `support@streamsphere.example` (`subscription_support`)
- `admin@streamsphere.example` (`admin`)

## Automated Tests & Benchmarks
```bash
# Python FastAPI media processor, recommendations & analytics
cd services/media-python && PYTHONPATH=. pytest tests -v
python benchmarks/run_benchmarks.py

# Express API security, RBAC, token replay, concurrency & webhook tests
cd apps/api && npm test

# Next.js component unit tests & Playwright E2E
cd apps/web && npm test
cd apps/web && npm run test:e2e
```

## Documentation Quick Links
- [15-Assessment Traceability Matrix](docs/assessments/README.md)
- [Architecture & ADRs](docs/architecture.md)
- [Database ER Diagram](docs/database-er.md)
- [Service Data-Flow Diagrams](docs/data-flow.md)
- [Deployment & Backup Runbook](docs/deployment-runbook.md)
- [Incident Simulation Playbooks](docs/incident-playbooks.md)
- [Git Workflow & Branch Protection](docs/git-workflow.md)
- [OpenAPI (Express)](docs/api/openapi-express.yaml) | [OpenAPI (FastAPI)](docs/api/openapi-fastapi.json) | [Postman Collection](docs/api/streamsphere.postman_collection.json)

## Explicit Mocks & Known Limitations
- Payment checkout (`PAYMENT_PROVIDER=sandbox`) and email notifications (`EMAIL_PROVIDER=sandbox`) are simulated sandboxes using synthetic data.
- Browser video playback uses a public sample MP4 stream after passing server-side entitlement authorization and HMAC signed token issuance.
- Local runs without `ffmpeg`/`ffprobe` binaries generate real Pillow JPEG thumbnails and deterministic metadata explicitly labeled `"engine": "synthetic_sandbox"`. The Docker container (`services/media-python/Dockerfile`) installs full `ffmpeg`.

## Maintainer
- **Suhana Krishna** ([@suhana2312](https://github.com/suhana2312))
