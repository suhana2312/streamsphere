# Changelog

All notable changes to StreamSphere are documented in this file.
Format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and Semantic Versioning.

## [1.0.0] - 2026-12-28
### Added
- **Database (v1.0.0)**: Versioned PostgreSQL migrations (`001`–`004`) covering users, RBAC roles, refresh token families, devices, plans, subscriptions, entitlements, catalog, metadata versions, media assets, renditions, thumbnails, processing jobs, playback sessions, viewing progress, playlists, webhook idempotency, email outbox, audit logs, and revoked playback JTIs.
- **Core Express API**: Modular REST v1 endpoints with JWT + refresh token reuse detection, RBAC, resource-level authorization, transactional concurrent stream limiting (`FOR UPDATE`), HMAC-SHA256 signed playback URLs, webhook verification, structured JSON logs, Prometheus `/metrics`, `/healthz`, `/readyz`, and Swagger UI.
- **Python FastAPI Service**: Media validation, metadata extraction (`ffprobe` + documented `synthetic_sandbox` fallback), Pillow JPEG thumbnail generation, idempotent job orchestration, hybrid recommendation engine with cold-start fallback, viewing analytics, and benchmarks.
- **Next.js Frontend**: Dark cinematic OTT UI covering home discovery, catalog search/filter/pagination, title details, playback player with heartbeat progress sync, playlists, account/subscriptions/devices, and RBAC-guarded studio & ops console.
- **DevOps & Security**: Multi-stage Dockerfiles, local & prod-like Compose with Nginx TLS reverse proxy and worker resource limits, backup/restore scripts, GitHub Actions CI/CD, OpenAPI 3.1 specs, Postman collection, architecture/ER/data-flow diagrams, and incident playbooks.
