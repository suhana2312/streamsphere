# Service & Data-Flow Diagrams

## 1. Authorized Playback & Replay Defense Flow

```mermaid
sequenceDiagram
  participant Client as Next.js Player
  participant API as Express API
  participant DB as PostgreSQL
  participant CDN as Sandbox CDN Gate

  Client->>API: POST /playback/authorize (JWT, contentId, deviceKey)
  API->>DB: BEGIN; SELECT users FOR UPDATE
  API->>DB: Check active entitlement & plan tier rank
  API->>DB: Expire stale sessions & count active streams on other devices
  alt Over concurrent device limit
    API-->>Client: 429 CONCURRENT_DEVICE_LIMIT
  else Subscription expired / insufficient tier
    API-->>Client: 403 SUBSCRIPTION_EXPIRED / PLAN_UPGRADE_REQUIRED
  else Authorized
    API->>DB: INSERT playback_sessions (new jti); COMMIT
    API-->>Client: 201 Signed HMAC Playback Token (120s TTL)
  end
  Client->>CDN: GET /cdn/stream/... ?token=...
  CDN->>DB: Check revoked_playback_jtis + live entitlement
  CDN-->>Client: 200 Stream Authorized (or 403 if canceled/expired)
```

## 2. Media Upload & Idempotent Processing Flow

```mermaid
sequenceDiagram
  participant Staff as Studio/Ops UI
  participant API as Express API
  participant DB as PostgreSQL
  participant Py as FastAPI Processor

  Staff->>API: POST /assets/uploads/initiate (idempotencyKey, MIME, size)
  API->>DB: Insert pending_upload asset (unique idempotency key)
  API-->>Staff: 201 Presigned PUT URL
  Staff->>API: POST /assets/{id}/complete
  API->>DB: Mark processing + insert queued processing_job (unique key)
  API->>Py: POST /api/v1/media/jobs (X-Internal-Service-Key, timeout+retry)
  Py-->>API: 200 Metadata, Pillow Thumbnail, Renditions (idempotent)
  API->>DB: Persist renditions, mark job succeeded & asset ready
```
