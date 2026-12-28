-- 001_initial_schema.sql
-- StreamSphere core relational schema (PostgreSQL 15+)
-- System of record for identity, catalog, media assets, jobs, subscriptions,
-- entitlements, devices, playback sessions, viewing progress, playlists, and audit logs.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ---------------------------------------------------------------------------
-- Enumerated domain types (explicit state machines)
-- ---------------------------------------------------------------------------
DO $$ BEGIN
  CREATE TYPE user_role AS ENUM (
    'viewer',
    'content_editor',
    'media_ops',
    'subscription_support',
    'admin'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE content_type AS ENUM ('movie', 'series', 'episode', 'documentary', 'short');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE content_status AS ENUM ('draft', 'in_review', 'published', 'archived');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE asset_status AS ENUM ('pending_upload', 'uploaded', 'processing', 'ready', 'failed', 'deleted');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE job_status AS ENUM ('queued', 'running', 'succeeded', 'failed', 'dead_letter', 'canceled');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE subscription_status AS ENUM ('trialing', 'active', 'past_due', 'canceled', 'expired');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE playback_session_status AS ENUM ('active', 'expired', 'revoked', 'ended');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ---------------------------------------------------------------------------
-- Identity & RBAC
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS users (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email           TEXT NOT NULL,
  password_hash   TEXT NOT NULL,
  display_name    TEXT NOT NULL CHECK (char_length(display_name) BETWEEN 2 AND 100),
  role            user_role NOT NULL DEFAULT 'viewer',
  is_active       BOOLEAN NOT NULL DEFAULT TRUE,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS ux_users_email_lower ON users (LOWER(email));

CREATE TABLE IF NOT EXISTS refresh_tokens (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  family_id       UUID NOT NULL,
  token_hash      TEXT NOT NULL UNIQUE,
  device_label    TEXT,
  expires_at      TIMESTAMPTZ NOT NULL,
  revoked_at      TIMESTAMPTZ,
  replaced_by_id  UUID REFERENCES refresh_tokens(id) ON DELETE SET NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS devices (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  device_key      TEXT NOT NULL,
  device_name     TEXT NOT NULL CHECK (char_length(device_name) BETWEEN 1 AND 120),
  device_type     TEXT NOT NULL CHECK (device_type IN ('web', 'mobile', 'tv', 'tablet', 'desktop')),
  user_agent      TEXT,
  last_seen_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  revoked_at      TIMESTAMPTZ,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, device_key)
);

-- ---------------------------------------------------------------------------
-- Subscriptions & Entitlements
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS subscription_plans (
  id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code                  TEXT NOT NULL UNIQUE CHECK (code IN ('free', 'basic', 'premium')),
  name                  TEXT NOT NULL,
  description           TEXT NOT NULL,
  monthly_price_cents   INTEGER NOT NULL CHECK (monthly_price_cents >= 0),
  currency              CHAR(3) NOT NULL DEFAULT 'USD',
  max_concurrent_streams INTEGER NOT NULL CHECK (max_concurrent_streams BETWEEN 1 AND 10),
  max_resolution        TEXT NOT NULL CHECK (max_resolution IN ('480p', '720p', '1080p', '4k')),
  tier_rank             INTEGER NOT NULL CHECK (tier_rank >= 0),
  is_active             BOOLEAN NOT NULL DEFAULT TRUE,
  created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS subscriptions (
  id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id               UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  plan_id               UUID NOT NULL REFERENCES subscription_plans(id),
  status                subscription_status NOT NULL,
  current_period_start  TIMESTAMPTZ NOT NULL,
  current_period_end    TIMESTAMPTZ NOT NULL,
  cancel_at_period_end  BOOLEAN NOT NULL DEFAULT FALSE,
  canceled_at           TIMESTAMPTZ,
  external_customer_id  TEXT,
  external_sub_id       TEXT,
  version               INTEGER NOT NULL DEFAULT 1,
  created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (current_period_end > current_period_start)
);

CREATE TABLE IF NOT EXISTS entitlements (
  id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id               UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  subscription_id       UUID REFERENCES subscriptions(id) ON DELETE SET NULL,
  entitlement_key       TEXT NOT NULL,
  tier_rank             INTEGER NOT NULL CHECK (tier_rank >= 0),
  max_resolution        TEXT NOT NULL CHECK (max_resolution IN ('480p', '720p', '1080p', '4k')),
  max_concurrent_streams INTEGER NOT NULL CHECK (max_concurrent_streams BETWEEN 1 AND 10),
  valid_from            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  valid_until           TIMESTAMPTZ NOT NULL,
  revoked_at            TIMESTAMPTZ,
  source                TEXT NOT NULL DEFAULT 'subscription',
  created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (valid_until > valid_from)
);

-- ---------------------------------------------------------------------------
-- Catalog & Metadata
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS categories (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug            TEXT NOT NULL UNIQUE,
  name            TEXT NOT NULL,
  description     TEXT NOT NULL DEFAULT '',
  sort_order      INTEGER NOT NULL DEFAULT 0,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS content_titles (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug                TEXT NOT NULL UNIQUE,
  title               TEXT NOT NULL CHECK (char_length(title) BETWEEN 1 AND 200),
  synopsis            TEXT NOT NULL,
  content_type        content_type NOT NULL DEFAULT 'movie',
  release_year        INTEGER NOT NULL CHECK (release_year BETWEEN 1900 AND 2100),
  duration_seconds    INTEGER NOT NULL CHECK (duration_seconds > 0),
  maturity_rating     TEXT NOT NULL CHECK (maturity_rating IN ('G', 'PG', 'PG-13', 'R', 'TV-MA')),
  language            TEXT NOT NULL DEFAULT 'en',
  required_plan_code  TEXT NOT NULL DEFAULT 'free' REFERENCES subscription_plans(code),
  status              content_status NOT NULL DEFAULT 'draft',
  featured            BOOLEAN NOT NULL DEFAULT FALSE,
  cast_members        TEXT[] NOT NULL DEFAULT '{}',
  tags                TEXT[] NOT NULL DEFAULT '{}',
  poster_url          TEXT,
  backdrop_url        TEXT,
  trailer_url         TEXT,
  published_at        TIMESTAMPTZ,
  metadata_version    INTEGER NOT NULL DEFAULT 1,
  created_by          UUID REFERENCES users(id) ON DELETE SET NULL,
  updated_by          UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS content_categories (
  content_id      UUID NOT NULL REFERENCES content_titles(id) ON DELETE CASCADE,
  category_id     UUID NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
  PRIMARY KEY (content_id, category_id)
);

-- ---------------------------------------------------------------------------
-- Media Assets, Renditions & Thumbnails
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS media_assets (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  content_id        UUID NOT NULL REFERENCES content_titles(id) ON DELETE CASCADE,
  storage_key       TEXT NOT NULL UNIQUE,
  original_filename TEXT NOT NULL,
  mime_type         TEXT NOT NULL,
  file_size_bytes   BIGINT NOT NULL CHECK (file_size_bytes >= 0),
  checksum_sha256   TEXT,
  duration_seconds  INTEGER CHECK (duration_seconds IS NULL OR duration_seconds >= 0),
  width             INTEGER CHECK (width IS NULL OR width > 0),
  height            INTEGER CHECK (height IS NULL OR height > 0),
  codec_video       TEXT,
  codec_audio       TEXT,
  status            asset_status NOT NULL DEFAULT 'pending_upload',
  uploaded_by       UUID REFERENCES users(id) ON DELETE SET NULL,
  upload_idempotency_key TEXT UNIQUE,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS asset_renditions (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  asset_id          UUID NOT NULL REFERENCES media_assets(id) ON DELETE CASCADE,
  profile           TEXT NOT NULL CHECK (profile IN ('480p', '720p', '1080p', '4k', 'hls_master')),
  storage_key       TEXT NOT NULL UNIQUE,
  format            TEXT NOT NULL CHECK (format IN ('mp4', 'webm', 'hls')),
  bitrate_kbps      INTEGER NOT NULL CHECK (bitrate_kbps > 0),
  width             INTEGER NOT NULL CHECK (width > 0),
  height            INTEGER NOT NULL CHECK (height > 0),
  file_size_bytes   BIGINT NOT NULL DEFAULT 0 CHECK (file_size_bytes >= 0),
  status            TEXT NOT NULL DEFAULT 'ready' CHECK (status IN ('pending', 'ready', 'failed')),
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (asset_id, profile)
);

CREATE TABLE IF NOT EXISTS thumbnails (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  asset_id          UUID NOT NULL REFERENCES media_assets(id) ON DELETE CASCADE,
  storage_key       TEXT NOT NULL UNIQUE,
  url               TEXT NOT NULL,
  width             INTEGER NOT NULL CHECK (width > 0),
  height            INTEGER NOT NULL CHECK (height > 0),
  timestamp_seconds NUMERIC(10,2) NOT NULL DEFAULT 0 CHECK (timestamp_seconds >= 0),
  is_primary        BOOLEAN NOT NULL DEFAULT FALSE,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ---------------------------------------------------------------------------
-- Processing / Transcoding Jobs
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS processing_jobs (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  asset_id          UUID NOT NULL REFERENCES media_assets(id) ON DELETE CASCADE,
  job_type          TEXT NOT NULL CHECK (job_type IN ('validate', 'metadata_extract', 'thumbnail', 'transcode', 'full_pipeline')),
  status            job_status NOT NULL DEFAULT 'queued',
  idempotency_key   TEXT NOT NULL UNIQUE,
  payload           JSONB NOT NULL DEFAULT '{}'::jsonb,
  result            JSONB,
  error_code        TEXT,
  error_message     TEXT,
  attempts          INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  max_attempts      INTEGER NOT NULL DEFAULT 3 CHECK (max_attempts BETWEEN 1 AND 10),
  next_retry_at     TIMESTAMPTZ,
  started_at        TIMESTAMPTZ,
  completed_at      TIMESTAMPTZ,
  created_by        UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ---------------------------------------------------------------------------
-- Playback Sessions & Viewing Progress
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS playback_sessions (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id           UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  content_id        UUID NOT NULL REFERENCES content_titles(id) ON DELETE CASCADE,
  asset_id          UUID NOT NULL REFERENCES media_assets(id) ON DELETE CASCADE,
  device_id         UUID NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
  token_jti         TEXT NOT NULL UNIQUE,
  status            playback_session_status NOT NULL DEFAULT 'active',
  max_resolution    TEXT NOT NULL CHECK (max_resolution IN ('480p', '720p', '1080p', '4k')),
  started_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_heartbeat_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at        TIMESTAMPTZ NOT NULL,
  ended_at          TIMESTAMPTZ,
  end_reason        TEXT
);

CREATE TABLE IF NOT EXISTS viewing_progress (
  user_id           UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  content_id        UUID NOT NULL REFERENCES content_titles(id) ON DELETE CASCADE,
  position_seconds  INTEGER NOT NULL DEFAULT 0 CHECK (position_seconds >= 0),
  duration_seconds  INTEGER NOT NULL CHECK (duration_seconds > 0),
  completed         BOOLEAN NOT NULL DEFAULT FALSE,
  last_device_id    UUID REFERENCES devices(id) ON DELETE SET NULL,
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, content_id),
  CHECK (position_seconds <= duration_seconds + 30)
);

-- ---------------------------------------------------------------------------
-- Playlists
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS playlists (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name            TEXT NOT NULL CHECK (char_length(name) BETWEEN 1 AND 120),
  description     TEXT NOT NULL DEFAULT '',
  is_public       BOOLEAN NOT NULL DEFAULT FALSE,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS playlist_items (
  playlist_id     UUID NOT NULL REFERENCES playlists(id) ON DELETE CASCADE,
  content_id      UUID NOT NULL REFERENCES content_titles(id) ON DELETE CASCADE,
  position        INTEGER NOT NULL DEFAULT 0 CHECK (position >= 0),
  added_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (playlist_id, content_id)
);

-- ---------------------------------------------------------------------------
-- Webhook Idempotency & Email Outbox
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS webhook_events (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  provider        TEXT NOT NULL,
  event_id        TEXT NOT NULL,
  event_type      TEXT NOT NULL,
  payload         JSONB NOT NULL,
  processed_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (provider, event_id)
);

CREATE TABLE IF NOT EXISTS email_outbox (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  recipient       TEXT NOT NULL,
  subject         TEXT NOT NULL,
  template_name   TEXT NOT NULL,
  template_data   JSONB NOT NULL DEFAULT '{}'::jsonb,
  status          TEXT NOT NULL DEFAULT 'sent' CHECK (status IN ('queued', 'sent', 'failed')),
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
