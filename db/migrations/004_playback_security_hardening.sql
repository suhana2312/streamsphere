-- 004_playback_security_hardening.sql
-- Hardens against token replay and expired-subscription playback link reuse
-- (Assessment 04, Assessment 07, Domain-Specific Capstone Challenge).

CREATE TABLE IF NOT EXISTS revoked_playback_jtis (
  jti             TEXT PRIMARY KEY,
  reason          TEXT NOT NULL,
  expires_at      TIMESTAMPTZ NOT NULL,
  revoked_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_revoked_jtis_expires
  ON revoked_playback_jtis (expires_at);

-- Track monotonic progress watermark to prevent accidental out-of-order regressions
-- while allowing explicit user seeks.
ALTER TABLE viewing_progress
  ADD COLUMN IF NOT EXISTS completion_pct NUMERIC(5,2)
    GENERATED ALWAYS AS (
      LEAST(100.00, ROUND((position_seconds::numeric / NULLIF(duration_seconds, 0)) * 100.0, 2))
    ) STORED;

-- Enforce updated_at trigger for core mutable tables
CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DO $$ BEGIN
  CREATE TRIGGER trg_users_updated_at BEFORE UPDATE ON users
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TRIGGER trg_content_titles_updated_at BEFORE UPDATE ON content_titles
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TRIGGER trg_media_assets_updated_at BEFORE UPDATE ON media_assets
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TRIGGER trg_processing_jobs_updated_at BEFORE UPDATE ON processing_jobs
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TRIGGER trg_subscriptions_updated_at BEFORE UPDATE ON subscriptions
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TRIGGER trg_playlists_updated_at BEFORE UPDATE ON playlists
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
