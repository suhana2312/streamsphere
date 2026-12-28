-- 003_metadata_version_and_audit.sql
-- Versioned metadata snapshots (Assessment 10) and immutable security/operations audit log.

CREATE TABLE IF NOT EXISTS content_metadata_versions (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  content_id      UUID NOT NULL REFERENCES content_titles(id) ON DELETE CASCADE,
  version_number  INTEGER NOT NULL,
  schema_version  TEXT NOT NULL DEFAULT '1.0.0',
  snapshot        JSONB NOT NULL,
  change_summary  TEXT NOT NULL DEFAULT '',
  changed_by      UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (content_id, version_number)
);

CREATE INDEX IF NOT EXISTS idx_metadata_versions_content
  ON content_metadata_versions (content_id, version_number DESC);

CREATE TABLE IF NOT EXISTS audit_logs (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_user_id   UUID REFERENCES users(id) ON DELETE SET NULL,
  actor_role      TEXT,
  action          TEXT NOT NULL,
  resource_type   TEXT NOT NULL,
  resource_id     TEXT,
  request_id      TEXT,
  ip_address      TEXT,
  outcome         TEXT NOT NULL CHECK (outcome IN ('allowed', 'denied', 'succeeded', 'failed')),
  details         JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_created
  ON audit_logs (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_audit_logs_action_resource
  ON audit_logs (action, resource_type, created_at DESC);

-- Schema migrations tracker (populated by migration runner)
CREATE TABLE IF NOT EXISTS schema_migrations (
  filename        TEXT PRIMARY KEY,
  checksum_sha256 TEXT NOT NULL,
  applied_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
