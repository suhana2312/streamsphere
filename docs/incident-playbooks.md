# Incident Simulation Playbooks & Capstone Root-Cause Analyses (Assessment 15)

Each incident below maps to an automated verification test or reproduction procedure in StreamSphere.

## Incident 1 — Failed Transcoding Job & Dead-Letter Recovery
- **Symptoms**: Asset stays in `processing` or transitions to `failed`; `jobsByStatus.dead_letter` increments.
- **Investigation**: Query `GET /api/v1/jobs?status=dead_letter` and inspect structured logs filtered by `requestId` / `jobId`.
- **Root Cause Example**: Corrupted source file, unsupported codec, or worker timeout returning `TRANSCODE_WORKER_ERROR`.
- **Remediation**: Fix upstream asset or restore worker capacity, then trigger `POST /api/v1/jobs/:jobId/retry` (`media_ops` role). Duplicate retries remain safe via `idempotency_key`.
- **Prevention**: Strict MIME/size validation before enqueue, bounded exponential retries, DLQ transition after `max_attempts`, and automated tests in `test_media_service.py` + `security-and-incidents.test.ts`.

## Incident 2 — Playback Interruption / Token Replay After Subscription Expiry (Capstone Challenge)
- **Symptoms**: Expired user attempts to replay a cached `/cdn/stream/*?token=...` URL or keep streaming past cancellation.
- **Investigation**: Check `audit_logs` for `playback.authorize` (`denied`) and query `revoked_playback_jtis`.
- **Root Cause & Control**: Short TTL alone is insufficient within the 120s window. StreamSphere re-checks live entitlements on `/authorize`, `/heartbeat`, `/verify-token`, and `/cdn/stream/*`, and immediately inserts the active `token_jti` into `revoked_playback_jtis` upon cancellation or expiry.
- **Prevention**: Covered by regression tests verifying tampered, expired, revoked, and canceled-subscription tokens are rejected server-side (`401`/`403`).

## Incident 3 — Entitlement Mismatch Between Billing & Access
- **Symptoms**: User paid for Premium 4K but receives `PLAN_UPGRADE_REQUIRED`.
- **Investigation**: Call `GET /api/v1/subscriptions/support/users/:userId` (`subscription_support` role). Inspect `mismatchDetected` flag comparing `subscriptions.tier_rank` vs active `entitlements.tier_rank`.
- **Root Cause Example**: Out-of-order/duplicated webhook event or partial manual DB edit.
- **Remediation**: Reconcile entitlements atomically inside a PostgreSQL transaction using `webhook_events` ledger for auditability.

## Incident 4 — High CDN / API Latency & Downstream Timeout
- **Symptoms**: Slow `/analytics/recommendations` or p95 spike in `metrics`.
- **Investigation**: Inspect `GET /metrics` route average durations and `requestId` correlation logs.
- **Mitigation**: `transcoder.ts` enforces strict `AbortController` timeouts (2.5–4s) and bounded retries with jitter, then falls back cleanly to `api_fallback_popular` so browsing stays responsive instead of cascading failures.

## Incident 5 — Media Storage Outage
- **Symptoms**: `/readyz` returns `503` with `checks.storage.ok = false`.
- **Investigation**: Verify MinIO/S3 endpoint reachability or local storage directory permissions.
- **Remediation**: Fail closed on uploads with `503`/`400` without leaking filesystem paths, restore storage mount/bucket, confirm `/readyz` returns `200`, and retry deferred jobs safely.
