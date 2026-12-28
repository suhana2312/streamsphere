# Deployment, Security, Monitoring & Backup Runbook (Assessment 14)

## 1. Local Development Setup
```bash
cp .env.example .env
docker compose up -d postgres redis minio media-python
cd apps/api && npm install && npm run db:migrate && npm run db:seed && npm run dev
# In a second terminal:
cd apps/web && npm install && npm run dev
```

## 2. Production-Like Container Deployment (HTTPS + Isolated DB)
1. Provision TLS certificates into `infra/nginx/certs/fullchain.pem` and `privkey.pem` (e.g., via Let's Encrypt / Certbot).
2. Create `.env.prod` outside source control with 32+ byte random values for `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `PLAYBACK_SIGNING_SECRET`, `WEBHOOK_SIGNING_SECRET`, `INTERNAL_SERVICE_KEY`, and `POSTGRES_PASSWORD`.
   - Note: `apps/api/src/config/env.ts` **refuses to boot in `production`** if any secret starts with `dev-` or `replace-with`.
3. Start the hardened stack:
   ```bash
   docker compose -f docker-compose.yml -f docker-compose.prod.yml --env-file .env.prod up -d --build
   ```
4. Verify:
   - PostgreSQL (`5432`), Redis (`6379`), and FastAPI (`8000`) expose **no host ports** in `docker-compose.prod.yml` and sit on an `internal: true` Docker network.
   - `media-python` processing worker enforces CPU (`2.0`) and memory (`2048M`) resource limits.
   - Nginx terminates TLS 1.2/1.3, redirects HTTP → HTTPS, sets HSTS/nosniff/DENY headers, and rate-limits `/api/v1/auth/`.

## 3. Observability & Health Checks
- Liveness: `GET /healthz`
- Readiness (checks DB, Redis/fallback, storage): `GET /readyz`
- Metrics (Prometheus format): `GET /metrics`
- Structured JSON logs with `requestId` correlation and automatic redaction of passwords, tokens, and signing secrets.

## 4. Backup & Restore Drill
```bash
export DATABASE_URL="postgresql://streamsphere:***@localhost:5432/streamsphere"
./infra/scripts/backup.sh
# Verify restore into staging/recovery DB:
export TARGET_DATABASE_URL="postgresql://streamsphere:***@localhost:5432/streamsphere_restore_test"
./infra/scripts/restore.sh ./backups/streamsphere_<timestamp>.dump
```
