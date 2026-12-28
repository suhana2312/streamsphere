# Git Media Workflow & Branch Protection Guide (Assessment 10)

## Branching Strategy
- `main` — Protected production-ready branch (requires 1+ approving review, green CI, up-to-date branch, signed/linear history preferred).
- `develop` — Integration branch for upcoming minor release.
- `feat/<scope>-<description>`, `fix/<issue>`, `chore/<task>` — Short-lived feature branches.

## Versioning Policy
- **Application**: Semantic Versioning (`MAJOR.MINOR.PATCH`) tracked in `CHANGELOG.md`.
- **Database Schema**: Forward-only numbered SQL migrations (`db/migrations/001..004.sql`) with SHA-256 checksum enforcement in `schema_migrations`. Never edit an applied migration.
- **Content Metadata**: Every `PATCH /api/v1/catalog/:id` atomically increments `metadata_version` and records an immutable JSONB snapshot in `content_metadata_versions` (`schema_version: "1.0.0"`).

## Media Security PR Review Gate
Changes touching `/db/migrations/`, `/apps/api/src/modules/playback/`, `/apps/api/src/modules/auth/`, or `/infra/` automatically request review from `@security-reviewers` via `.github/CODEOWNERS` and must pass the PR template security checklist.
