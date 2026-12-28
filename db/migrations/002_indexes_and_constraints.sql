-- 002_indexes_and_constraints.sql
-- Query-driven indexes and partial uniqueness constraints to prevent N+1 lookups
-- and race-condition duplicates on active subscriptions & primary thumbnails.

-- Enforce at most one active/trialing/past_due subscription per user
CREATE UNIQUE INDEX IF NOT EXISTS ux_subscriptions_one_current_per_user
  ON subscriptions (user_id)
  WHERE status IN ('trialing', 'active', 'past_due');

-- Enforce at most one primary thumbnail per asset
CREATE UNIQUE INDEX IF NOT EXISTS ux_thumbnails_one_primary_per_asset
  ON thumbnails (asset_id)
  WHERE is_primary = TRUE;

-- Catalog search & filtering
CREATE INDEX IF NOT EXISTS idx_content_titles_status_featured
  ON content_titles (status, featured, published_at DESC);

CREATE INDEX IF NOT EXISTS idx_content_titles_type_year
  ON content_titles (content_type, release_year DESC);

CREATE INDEX IF NOT EXISTS idx_content_titles_tags_gin
  ON content_titles USING GIN (tags);

CREATE INDEX IF NOT EXISTS idx_content_titles_search_trgm
  ON content_titles USING GIN (to_tsvector('english', title || ' ' || synopsis));

CREATE INDEX IF NOT EXISTS idx_content_categories_category
  ON content_categories (category_id, content_id);

-- Media assets & jobs
CREATE INDEX IF NOT EXISTS idx_media_assets_content_status
  ON media_assets (content_id, status);

CREATE INDEX IF NOT EXISTS idx_processing_jobs_status_retry
  ON processing_jobs (status, next_retry_at)
  WHERE status IN ('queued', 'failed');

CREATE INDEX IF NOT EXISTS idx_processing_jobs_asset
  ON processing_jobs (asset_id, created_at DESC);

-- Auth & device lookups
CREATE INDEX IF NOT EXISTS idx_refresh_tokens_user_family
  ON refresh_tokens (user_id, family_id)
  WHERE revoked_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_devices_user_active
  ON devices (user_id)
  WHERE revoked_at IS NULL;

-- Subscriptions & entitlements fast checks
CREATE INDEX IF NOT EXISTS idx_entitlements_user_valid
  ON entitlements (user_id, valid_until DESC)
  WHERE revoked_at IS NULL;

-- Playback concurrency checks (critical hot path)
CREATE INDEX IF NOT EXISTS idx_playback_sessions_user_active
  ON playback_sessions (user_id, expires_at DESC)
  WHERE status = 'active';

-- Viewing history & continue watching
CREATE INDEX IF NOT EXISTS idx_viewing_progress_user_updated
  ON viewing_progress (user_id, updated_at DESC);

-- Playlists
CREATE INDEX IF NOT EXISTS idx_playlists_user
  ON playlists (user_id, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_playlist_items_playlist_pos
  ON playlist_items (playlist_id, position ASC);
