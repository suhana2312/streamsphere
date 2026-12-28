-- 005_payments_uploads_watchlist.sql
-- Completes relational schema coverage for Assessment 03 & Audit Part 4:
-- adds dedicated `uploads`, `payments`, and `watchlist_items` tables with
-- strict foreign keys, check constraints, unique idempotency keys, and indexes.

-- ---------------------------------------------------------------------------
-- Uploads lifecycle ledger (linked to media_assets)
-- ---------------------------------------------------------------------------
DO $$ BEGIN
  CREATE TYPE upload_status AS ENUM ('initiated', 'uploaded', 'verified', 'failed', 'expired');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS uploads (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  asset_id            UUID NOT NULL REFERENCES media_assets(id) ON DELETE CASCADE,
  user_id             UUID REFERENCES users(id) ON DELETE SET NULL,
  storage_key         TEXT NOT NULL,
  original_filename   TEXT NOT NULL,
  mime_type           TEXT NOT NULL,
  expected_size_bytes BIGINT NOT NULL CHECK (expected_size_bytes > 0),
  actual_size_bytes   BIGINT CHECK (actual_size_bytes IS NULL OR actual_size_bytes >= 0),
  checksum_sha256     TEXT,
  presigned_expires_at TIMESTAMPTZ NOT NULL,
  status              upload_status NOT NULL DEFAULT 'initiated',
  error_message       TEXT,
  idempotency_key     TEXT NOT NULL UNIQUE,
  completed_at        TIMESTAMPTZ,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_uploads_asset_status ON uploads (asset_id, status);
CREATE INDEX IF NOT EXISTS idx_uploads_created ON uploads (created_at DESC);

-- ---------------------------------------------------------------------------
-- Payments ledger (sandbox transactions linked to users & subscriptions)
-- ---------------------------------------------------------------------------
DO $$ BEGIN
  CREATE TYPE payment_status AS ENUM ('pending', 'succeeded', 'failed', 'refunded');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS payments (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id             UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  subscription_id     UUID REFERENCES subscriptions(id) ON DELETE SET NULL,
  plan_code           TEXT NOT NULL REFERENCES subscription_plans(code),
  provider            TEXT NOT NULL DEFAULT 'sandbox',
  external_checkout_id TEXT NOT NULL UNIQUE,
  amount_cents        INTEGER NOT NULL CHECK (amount_cents >= 0),
  currency            CHAR(3) NOT NULL DEFAULT 'USD',
  status              payment_status NOT NULL DEFAULT 'succeeded',
  description         TEXT NOT NULL DEFAULT '',
  metadata            JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_payments_user_created ON payments (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_payments_status ON payments (status, created_at DESC);

-- ---------------------------------------------------------------------------
-- Watchlist (dedicated one-click My List per user)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS watchlist_items (
  user_id             UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  content_id          UUID NOT NULL REFERENCES content_titles(id) ON DELETE CASCADE,
  added_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, content_id)
);

CREATE INDEX IF NOT EXISTS idx_watchlist_user_added ON watchlist_items (user_id, added_at DESC);

-- Prevent duplicate playlist names per user when seeding / creating
CREATE UNIQUE INDEX IF NOT EXISTS ux_playlists_user_name_lower
  ON playlists (user_id, LOWER(name));

DO $$ BEGIN
  CREATE TRIGGER trg_uploads_updated_at BEFORE UPDATE ON uploads
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
