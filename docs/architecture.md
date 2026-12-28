# StreamSphere Architecture & Engineering Decisions

## 1. High-Level Architecture

```mermaid
flowchart LR
  User["Browser / Client"] -->|HTTPS TLS 1.3| Nginx["Nginx Reverse Proxy"]
  Nginx --> Web["Next.js 15 App Router<br/>(apps/web :3000)"]
  Nginx -->|/api/v1/*| API["Express.js Core API<br/>(apps/api :4000)"]
  API -->|SQL + Transactions| PG[("PostgreSQL 16<br/>System of Record")]
  API -->|Cache / Rate Limits| Redis[("Redis 7")]
  API -->|X-Internal-Service-Key<br/>Timeouts + Retries| Py["FastAPI Media &<br/>Recommendations Service<br/>(services/media-python :8000)"]
  API -->|Presigned URLs| Storage[("MinIO / S3 /<br/>Local Sandbox Storage")]
  Py -->|FFprobe / Pillow| Storage
```

## 2. Service Boundaries & Data Ownership Matrix

| Service | Owns (System of Record) | Never Directly Mutates |
| --- | --- | --- |
| **Next.js (`apps/web`)** | UI presentation state, TanStack Query cache | Business rules, entitlements, payment state |
| **Express API (`apps/api`)** | Users, refresh tokens, devices, catalog, metadata versions, assets, jobs, subscriptions, entitlements, playback sessions, playlists, watch history, audit logs | Thumbnail raster files (delegated to FastAPI) |
| **FastAPI (`services/media-python`)** | Media validation/extraction, Pillow/FFmpeg thumbnail generation, transcoding mock/engine orchestration, hybrid recommendation ranking, viewing analytics aggregation | Authoritative user, subscription, or payment tables |
| **PostgreSQL** | Durable relational source of truth | — |
| **Redis** | Ephemeral response caching (`catalog:categories`) with graceful memory fallback | Authoritative billing or entitlement state |

## 3. Architecture Decision Records (ADRs)

### ADR-001: Pure Versioned SQL Migrations + `pg` Pool over ORM
- **Decision**: Use explicit `pg` parameterized queries and SHA-256-verified pure SQL migration files (`db/migrations/001`–`004`).
- **Why**: OTT playback concurrency requires exact control over `SELECT ... FOR UPDATE` row locks, partial unique indexes (`ux_subscriptions_one_current_per_user`), generated columns (`completion_pct`), GIN full-text search indexes, and deterministic rollback-safe transactions without ORM query-generation surprises or N+1 risks.

### ADR-002: Short-Lived HMAC Signed Playback Tokens + Revocation Blacklist
- **Decision**: Issue 120-second HMAC-SHA256 tokens bound to `(sessionId, userId, contentId, assetId, deviceId, jti, maxResolution, exp)` and re-check live entitlements on **every** `/authorize`, `/heartbeat`, `/verify-token`, and `/cdn/stream/*` call.
- **Why**: Satisfies the Domain-Specific Capstone Challenge — expired subscribers cannot replay previously issued links even within the token TTL window.

### ADR-003: Concurrency Control via User Row Locking
- **Decision**: Lock the owning `users` row (`SELECT id FROM users WHERE id = $1 FOR UPDATE`) inside a PostgreSQL transaction during `/playback/authorize` before expiring stale sessions and counting active streams on other devices.
- **Why**: Prevents TOCTOU race conditions when two devices click Play simultaneously on an account limited to 1 or 2 concurrent streams.

### ADR-004: Explicit Synthetic Sandbox Integrations
- Clearly documented mocks/sandboxes: payment checkout (`PAYMENT_PROVIDER=sandbox`), email outbox (`EMAIL_PROVIDER=sandbox`), CDN gate (`/api/v1/cdn/stream/*`), and FFmpeg fallback (`engine: "synthetic_sandbox"` when `ffmpeg` is absent locally; full `ffmpeg` is installed in the Docker image).
