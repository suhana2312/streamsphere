# StreamSphere — 15 Mandatory Assessments Traceability Matrix

| # | Assessment | Primary Implementation | Tests & Evidence |
| --- | --- | --- | --- |
| 01 | Streaming frontend | `apps/web/src/app/**`, `apps/web/src/components/**` | `apps/web/tests/TitleCard.test.tsx`, `apps/web/tests/e2e/streamsphere.spec.ts` |
| 02 | Streaming backend APIs | `apps/api/src/modules/**`, `apps/api/src/app.ts` | `apps/api/tests/security-and-api.test.ts` |
| 03 | Media database | `db/migrations/001..004.sql`, `db/seed/seed.sql`, `apps/api/src/db/**` | [database-er.md](../database-er.md) |
| 04 | Streaming security | `apps/api/src/middleware/auth.ts`, `apps/api/src/integrations/cdn.ts`, `apps/api/src/modules/playback/` | `apps/api/tests/security-and-api.test.ts` |
| 05 | Python media processing | `services/media-python/app/media_processor.py` | [python-pytest-results.txt](../evidence/python-pytest-results.txt), [python-benchmarks.json](../evidence/python-benchmarks.json) |
| 06 | FastAPI recommendations | `services/media-python/app/recommender.py` | [python-pytest-results.txt](../evidence/python-pytest-results.txt), [python-benchmarks.json](../evidence/python-benchmarks.json) |
| 07 | Playback session engine | `apps/api/src/modules/playback/playback.routes.ts` | Concurrency `429` & token replay tests in `security-and-api.test.ts` |
| 08 | Media integrations | `apps/api/src/integrations/{storage,cdn,transcoder,payments,email,redis}.ts` | Documented sandbox adapters + webhook replay tests |
| 09 | Docker media infrastructure | `docker-compose.yml`, `docker-compose.prod.yml`, service `Dockerfile`s | [deployment-runbook.md](../deployment-runbook.md) |
| 10 | Git media workflow | `.github/CODEOWNERS`, `.github/pull_request_template.md`, `CHANGELOG.md`, `content_metadata_versions` | [git-workflow.md](../git-workflow.md) |
| 11 | Streaming CI/CD | `.github/workflows/ci-cd.yml` | Lint, API/UI/Python tests, secret scan, Docker build, staging deploy |
| 12 | Streaming testing | `apps/api/tests/`, `apps/web/tests/`, `services/media-python/tests/` | Expired sub, token replay, concurrent devices, failed upload, dup job, permissions |
| 13 | Streaming API documentation | `docs/api/openapi-express.yaml`, `docs/api/openapi-fastapi.json`, `docs/api/streamsphere.postman_collection.json` | Live Swagger UI at `/api/v1/docs` |
| 14 | Streaming deployment | `docker-compose.prod.yml`, `infra/nginx/nginx.conf`, `infra/scripts/backup.sh`, `restore.sh` | [deployment-runbook.md](../deployment-runbook.md) |
| 15 | Streaming incident simulation | `apps/api/src/modules/jobs/`, `subscriptions/support/`, `docs/incident-playbooks.md` | [incident-playbooks.md](../incident-playbooks.md) |

## Explicit Sandbox / Mock Disclosures
- **Payments**: `PAYMENT_PROVIDER=sandbox` simulates checkout intents & HMAC-signed webhooks (no real funds processed).
- **Email**: `EMAIL_PROVIDER=sandbox` writes transactional emails to PostgreSQL `email_outbox`.
- **CDN**: `/api/v1/cdn/stream/*` validates signed tokens, JTI revocations, and live entitlements server-side; browser demo player loads a public sample MP4 stream (`BigBuckBunny.mp4`).
- **FFmpeg**: Automatically used when `ffmpeg`/`ffprobe` binaries are installed (included inside `services/media-python/Dockerfile`); otherwise returns explicitly labeled `"engine": "synthetic_sandbox"` metadata alongside real Pillow-generated JPEG thumbnails.
