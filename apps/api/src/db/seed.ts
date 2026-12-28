import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pool, withTransaction } from './pool.js';
import { hashPassword } from '../utils/crypto.js';
import { logger } from '../utils/logger.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const seedSqlPath = path.resolve(__dirname, '../../../../db/seed/seed.sql');

const DEMO_USERS = [
  { email: 'viewer@streamsphere.example', displayName: 'Alex Viewer', role: 'viewer', planCode: 'basic', subStatus: 'active' },
  { email: 'free@streamsphere.example', displayName: 'Jordan Free', role: 'viewer', planCode: 'free', subStatus: 'active' },
  { email: 'expired@streamsphere.example', displayName: 'Casey Expired', role: 'viewer', planCode: 'premium', subStatus: 'expired' },
  { email: 'editor@streamsphere.example', displayName: 'Morgan Editor', role: 'content_editor', planCode: 'premium', subStatus: 'active' },
  { email: 'ops@streamsphere.example', displayName: 'Sam MediaOps', role: 'media_ops', planCode: 'premium', subStatus: 'active' },
  { email: 'support@streamsphere.example', displayName: 'Taylor Support', role: 'subscription_support', planCode: 'basic', subStatus: 'active' },
  { email: 'admin@streamsphere.example', displayName: 'Riley Admin', role: 'admin', planCode: 'premium', subStatus: 'active' },
] as const;

export async function runSeed(): Promise<void> {
  const seedSql = fs.readFileSync(seedSqlPath, 'utf8');
  await pool.query(seedSql);

  const demoPassword = process.env.SEED_DEMO_PASSWORD || 'StreamSphere#2026!';
  const passwordHash = await hashPassword(demoPassword);

  await withTransaction(async (client) => {
    const planRows = await client.query<{
      id: string;
      code: string;
      tier_rank: number;
      max_resolution: string;
      max_concurrent_streams: number;
    }>('SELECT id, code, tier_rank, max_resolution, max_concurrent_streams FROM subscription_plans');
    const plansByCode = new Map(planRows.rows.map((p) => [p.code, p]));

    for (const u of DEMO_USERS) {
      const userRes = await client.query<{ id: string }>(
        `INSERT INTO users (email, password_hash, display_name, role)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT ((LOWER(email))) DO UPDATE SET display_name = EXCLUDED.display_name, role = EXCLUDED.role
         RETURNING id`,
        [u.email, passwordHash, u.displayName, u.role],
      );
      const userId = userRes.rows[0].id;
      const plan = plansByCode.get(u.planCode);
      if (!plan) continue;

      const existingSub = await client.query(
        'SELECT id FROM subscriptions WHERE user_id = $1 LIMIT 1',
        [userId],
      );
      if (existingSub.rowCount === 0) {
        const start = u.subStatus === 'expired'
          ? new Date(Date.now() - 40 * 86400_000)
          : new Date(Date.now() - 5 * 86400_000);
        const end = u.subStatus === 'expired'
          ? new Date(Date.now() - 10 * 86400_000)
          : new Date(Date.now() + 25 * 86400_000);

        const subRes = await client.query<{ id: string }>(
          `INSERT INTO subscriptions (user_id, plan_id, status, current_period_start, current_period_end, external_sub_id)
           VALUES ($1, $2, $3, $4, $5, $6)
           RETURNING id`,
          [userId, plan.id, u.subStatus, start.toISOString(), end.toISOString(), `sub_seed_${u.role}_${u.planCode}`],
        );
        await client.query(
          `INSERT INTO entitlements (
            user_id, subscription_id, entitlement_key, tier_rank,
            max_resolution, max_concurrent_streams, valid_from, valid_until, source
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'seed')`,
          [
            userId,
            subRes.rows[0].id,
            `plan:${plan.code}`,
            plan.tier_rank,
            plan.max_resolution,
            plan.max_concurrent_streams,
            start.toISOString(),
            end.toISOString(),
          ],
        );
      }

      // Seed default media device
      await client.query(
        `INSERT INTO devices (user_id, device_key, device_name, device_type)
         VALUES ($1, $2, $3, 'web')
         ON CONFLICT (user_id, device_key) DO NOTHING`,
        [userId, `web-default-${u.role}`, 'Primary Web Browser'],
      );
    }

    // Seed ready media assets + renditions + thumbnails for every published title
    const titles = await client.query<{ id: string; slug: string; duration_seconds: number; poster_url: string }>(
      'SELECT id, slug, duration_seconds, poster_url FROM content_titles',
    );
    for (const t of titles.rows) {
      const storageKey = `assets/${t.slug}/master.mp4`;
      const assetRes = await client.query<{ id: string }>(
        `INSERT INTO media_assets (
           content_id, storage_key, original_filename, mime_type, file_size_bytes,
           checksum_sha256, duration_seconds, width, height, codec_video, codec_audio, status,
           upload_idempotency_key
         ) VALUES ($1, $2, $3, 'video/mp4', 124518400, $4, $5, 1920, 1080, 'h264', 'aac', 'ready', $6)
         ON CONFLICT (storage_key) DO UPDATE SET status = 'ready'
         RETURNING id`,
        [
          t.id,
          storageKey,
          `${t.slug}.mp4`,
          'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
          t.duration_seconds,
          `seed-upload-${t.slug}`,
        ],
      );
      const assetId = assetRes.rows[0].id;

      const profiles = [
        { profile: '480p', format: 'mp4', bitrate: 1200, width: 854, height: 480, bytes: 32_000_000 },
        { profile: '720p', format: 'mp4', bitrate: 2800, width: 1280, height: 720, bytes: 72_000_000 },
        { profile: '1080p', format: 'mp4', bitrate: 5500, width: 1920, height: 1080, bytes: 145_000_000 },
        { profile: 'hls_master', format: 'hls', bitrate: 6000, width: 1920, height: 1080, bytes: 158_000_000 },
      ];
      for (const p of profiles) {
        await client.query(
          `INSERT INTO asset_renditions (asset_id, profile, storage_key, format, bitrate_kbps, width, height, file_size_bytes, status)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'ready')
           ON CONFLICT (asset_id, profile) DO NOTHING`,
          [assetId, p.profile, `renditions/${t.slug}/${p.profile}.${p.format === 'hls' ? 'm3u8' : 'mp4'}`, p.format, p.bitrate, p.width, p.height, p.bytes],
        );
      }

      if (t.poster_url) {
        await client.query(
          `INSERT INTO thumbnails (asset_id, storage_key, url, width, height, timestamp_seconds, is_primary)
           VALUES ($1, $2, $3, 640, 360, 12.5, TRUE)
           ON CONFLICT (storage_key) DO NOTHING`,
          [assetId, `thumbnails/${t.slug}/primary.jpg`, t.poster_url],
        );
      }
    }

    // Seed sample playlist & watch progress for viewer@streamsphere.example
    const viewerRes = await client.query<{ id: string }>(
      "SELECT id FROM users WHERE LOWER(email) = 'viewer@streamsphere.example'",
    );
    if (viewerRes.rowCount && viewerRes.rows[0]) {
      const viewerId = viewerRes.rows[0].id;
      const plRes = await client.query<{ id: string }>(
        `INSERT INTO playlists (user_id, name, description, is_public)
         VALUES ($1, 'Weekend Sci-Fi Queue', 'Curated picks for late-night viewing.', FALSE)
         ON CONFLICT (user_id, (LOWER(name))) DO UPDATE SET description = EXCLUDED.description
         RETURNING id`,
        [viewerId],
      );
      if (plRes.rowCount && plRes.rows[0]) {
        const scifiTitles = await client.query<{ id: string }>(
          "SELECT id FROM content_titles WHERE slug IN ('orbital-horizon', 'arctic-signal', 'zero-trust-streaming')",
        );
        for (let i = 0; i < scifiTitles.rows.length; i++) {
          await client.query(
            `INSERT INTO playlist_items (playlist_id, content_id, position)
             VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`,
            [plRes.rows[0].id, scifiTitles.rows[i].id, i],
          );
          await client.query(
            `INSERT INTO watchlist_items (user_id, content_id)
             VALUES ($1, $2) ON CONFLICT DO NOTHING`,
            [viewerId, scifiTitles.rows[i].id],
          );
        }
      }

      // Seed realistic sandbox payment history for viewer
      const viewerSub = await client.query<{ id: string }>(
        'SELECT id FROM subscriptions WHERE user_id = $1 ORDER BY created_at DESC LIMIT 1',
        [viewerId],
      );
      await client.query(
        `INSERT INTO payments (
           user_id, subscription_id, plan_code, provider, external_checkout_id,
           amount_cents, currency, status, description
         ) VALUES ($1, $2, 'basic', 'sandbox', 'chk_seed_viewer_basic_01', 999, 'USD', 'succeeded', 'Basic HD Monthly Subscription (Sandbox)')
         ON CONFLICT (external_checkout_id) DO NOTHING`,
        [viewerId, viewerSub.rows[0]?.id ?? null],
      );

      // Seed sample processing jobs (succeeded + failed + dead_letter) for Ops Console demo
      const sampleAssets = await client.query<{ id: string; storage_key: string; original_filename: string; mime_type: string; file_size_bytes: string }>(
        'SELECT id, storage_key, original_filename, mime_type, file_size_bytes FROM media_assets ORDER BY created_at ASC LIMIT 3',
      );
      const jobFixtures = [
        { key: 'seed-job-succeeded-01', status: 'succeeded', attempts: 1, errCode: null, errMsg: null },
        { key: 'seed-job-failed-02', status: 'failed', attempts: 1, errCode: 'TRANSCODE_TIMEOUT', errMsg: 'FFmpeg worker exceeded soft timeout on 1080p pass (retryable)' },
        { key: 'seed-job-dlq-03', status: 'dead_letter', attempts: 3, errCode: 'CORRUPT_MOOV_ATOM', errMsg: 'Source container missing moov atom after 3 retries — manual review required' },
      ];
      for (let i = 0; i < Math.min(sampleAssets.rows.length, jobFixtures.length); i++) {
        const a = sampleAssets.rows[i];
        const f = jobFixtures[i];
        await client.query(
          `INSERT INTO uploads (
             asset_id, user_id, storage_key, original_filename, mime_type,
             expected_size_bytes, actual_size_bytes, presigned_expires_at, status, idempotency_key, completed_at
           ) VALUES ($1, $2, $3, $4, $5, $6, $6, NOW() + INTERVAL '1 day', 'verified', $7, NOW())
           ON CONFLICT (idempotency_key) DO NOTHING`,
          [a.id, viewerId, a.storage_key, a.original_filename, a.mime_type, a.file_size_bytes, `seed-upl-${i}`],
        );
        await client.query(
          `INSERT INTO processing_jobs (
             asset_id, job_type, status, idempotency_key, attempts, max_attempts, error_code, error_message,
             completed_at
           ) VALUES ($1, 'full_pipeline', $2::job_status, $3, $4, 3, $5, $6, CASE WHEN $2 IN ('succeeded','dead_letter') THEN NOW() ELSE NULL END)
           ON CONFLICT (idempotency_key) DO NOTHING`,
          [a.id, f.status, f.key, f.attempts, f.errCode, f.errMsg],
        );
      }

      const progressTitle = await client.query<{ id: string; duration_seconds: number }>(
        "SELECT id, duration_seconds FROM content_titles WHERE slug = 'glass-meridian' LIMIT 1",
      );
      if (progressTitle.rows[0]) {
        await client.query(
          `INSERT INTO viewing_progress (user_id, content_id, position_seconds, duration_seconds, completed)
           VALUES ($1, $2, 1140, $3, FALSE)
           ON CONFLICT (user_id, content_id) DO NOTHING`,
          [viewerId, progressTitle.rows[0].id, progressTitle.rows[0].duration_seconds],
        );
      }
    }
  });

  logger.info({}, 'Seed completed successfully (synthetic demo data)');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runSeed()
    .then(() => pool.end())
    .catch((err) => {
      logger.error({ err: err.message }, 'Seed failed');
      pool.end().finally(() => process.exit(1));
    });
}
