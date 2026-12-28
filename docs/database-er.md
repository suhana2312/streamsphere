# StreamSphere Database ER Diagram & Indexing Strategy

```mermaid
erDiagram
  users ||--o{ refresh_tokens : rotates
  users ||--o{ devices : registers
  users ||--o{ subscriptions : holds
  subscription_plans ||--o{ subscriptions : defines
  subscriptions ||--o{ entitlements : grants
  users ||--o{ playback_sessions : streams
  devices ||--o{ playback_sessions : hosts
  content_titles ||--o{ media_assets : has
  media_assets ||--o{ asset_renditions : produces
  media_assets ||--o{ thumbnails : generates
  media_assets ||--o{ processing_jobs : triggers
  content_titles ||--o{ content_metadata_versions : versions
  content_titles }o--o{ categories : categorized_by
  users ||--o{ viewing_progress : tracks
  content_titles ||--o{ viewing_progress : measured_for
  users ||--o{ playlists : owns
  playlists ||--o{ playlist_items : contains
  content_titles ||--o{ playlist_items : listed_in
  users ||--o{ audit_logs : audited_as
```

## Key Integrity Constraints & Partial Indexes
- `ux_subscriptions_one_current_per_user`: At most one `trialing`, `active`, or `past_due` subscription per user.
- `ux_thumbnails_one_primary_per_asset`: At most one primary thumbnail per media asset.
- `processing_jobs.idempotency_key UNIQUE`: Duplicate processing jobs safely replay instead of duplicating work.
- `webhook_events (provider, event_id) UNIQUE`: Guarantees idempotent webhook handling.
- `revoked_playback_jtis.jti PRIMARY KEY`: Blocks replay of revoked/ended playback tokens.
- `idx_playback_sessions_user_active`: Hot-path index for concurrent stream enforcement.
