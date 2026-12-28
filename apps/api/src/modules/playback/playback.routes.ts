import { Router } from 'express';
import { z } from 'zod';
import { pool, withTransaction } from '../../db/pool.js';
import { requireAuth } from '../../middleware/auth.js';
import { validateBody } from '../../middleware/validate.js';
import { env } from '../../config/env.js';
import { Errors } from '../../utils/errors.js';
import { sendSuccess } from '../../utils/http.js';
import { generateUuid } from '../../utils/crypto.js';
import { signPlaybackToken, verifyPlaybackToken, buildSignedPlaybackUrl } from '../../integrations/cdn.js';
import { recordAudit } from '../../utils/audit.js';
import { metrics } from '../../utils/metrics.js';

export const playbackRouter = Router();

const PLAN_RANK: Record<string, number> = { free: 0, basic: 1, premium: 2 };

const AuthorizeSchema = z.object({
  contentId: z.string().uuid(),
  deviceId: z.string().uuid().optional(),
  deviceKey: z.string().min(3).max(120).optional(),
  deviceName: z.string().min(1).max(120).optional(),
  deviceType: z.enum(['web', 'mobile', 'tv', 'tablet', 'desktop']).default('web'),
});

const HeartbeatSchema = z.object({
  positionSeconds: z.number().int().min(0).max(86400),
  durationSeconds: z.number().int().positive().max(86400),
  token: z.string().min(10).optional(),
});

// Core security + concurrency path (Assessments 04, 07, Capstone Challenge)
playbackRouter.post('/authorize', requireAuth, validateBody(AuthorizeSchema), async (req, res, next) => {
  try {
    const user = res.locals.user!;
    const { contentId, deviceId, deviceKey, deviceName, deviceType } = req.body;

    const authorized = await withTransaction(async (client) => {
      // Lock the user row to serialize concurrent playback session requests per account
      await client.query('SELECT id FROM users WHERE id = $1 FOR UPDATE', [user.id]);

      const titleRes = await client.query<{
        id: string;
        slug: string;
        title: string;
        status: string;
        required_plan_code: string;
        duration_seconds: number;
      }>(
        'SELECT id, slug, title, status, required_plan_code, duration_seconds FROM content_titles WHERE id = $1',
        [contentId],
      );
      const title = titleRes.rows[0];
      if (!title || (title.status !== 'published' && user.role === 'viewer')) {
        throw Errors.notFound('TITLE_NOT_FOUND', 'Content title is unavailable');
      }

      // Check active subscription & non-revoked entitlement server-side (never trust client!)
      const entRes = await client.query<{
        id: string;
        tier_rank: number;
        max_resolution: string;
        max_concurrent_streams: number;
        valid_until: string;
        sub_status: string | null;
      }>(
        `SELECT e.id, e.tier_rank, e.max_resolution, e.max_concurrent_streams, e.valid_until,
                s.status AS sub_status
         FROM entitlements e
         LEFT JOIN subscriptions s ON s.id = e.subscription_id
         WHERE e.user_id = $1
           AND e.revoked_at IS NULL
           AND e.valid_from <= NOW()
           AND e.valid_until > NOW()
           AND (s.id IS NULL OR s.status IN ('trialing', 'active'))
         ORDER BY e.tier_rank DESC, e.valid_until DESC
         LIMIT 1`,
        [user.id],
      );

      const ent = entRes.rows[0];
      if (!ent) {
        metrics.inc('streamsphere_playback_denied_entitlement_total');
        await recordAudit(client, {
          actorUserId: user.id,
          actorRole: user.role,
          action: 'playback.authorize',
          resourceType: 'content_title',
          resourceId: contentId,
          requestId: res.locals.requestId,
          ipAddress: req.ip,
          outcome: 'denied',
          details: { reason: 'no_active_entitlement' },
        });
        throw Errors.forbidden(
          'SUBSCRIPTION_EXPIRED_OR_INACTIVE',
          'Your subscription is expired or inactive. Renew your plan to stream protected content.',
        );
      }

      const requiredRank = PLAN_RANK[title.required_plan_code] ?? 0;
      if (ent.tier_rank < requiredRank) {
        metrics.inc('streamsphere_playback_denied_tier_total');
        throw Errors.forbidden(
          'PLAN_UPGRADE_REQUIRED',
          `This title requires the ${title.required_plan_code} plan or higher.`,
          { requiredPlan: title.required_plan_code, currentMaxResolution: ent.max_resolution },
        );
      }

      // Resolve or register device & verify it isn't revoked
      let resolvedDeviceId = deviceId;
      if (resolvedDeviceId) {
        const dRes = await client.query(
          'SELECT id, revoked_at FROM devices WHERE id = $1 AND user_id = $2',
          [resolvedDeviceId, user.id],
        );
        if (!dRes.rows[0]) throw Errors.notFound('DEVICE_NOT_FOUND', 'Device not registered on this account');
        if (dRes.rows[0].revoked_at) {
          throw Errors.forbidden('DEVICE_REVOKED', 'This device has been revoked by the account owner');
        }
      } else {
        const dKey = deviceKey ?? 'web-primary';
        const dUp = await client.query<{ id: string; revoked_at: string | null }>(
          `INSERT INTO devices (user_id, device_key, device_name, device_type, user_agent, last_seen_at)
           VALUES ($1, $2, $3, $4, $5, NOW())
           ON CONFLICT (user_id, device_key) DO UPDATE SET last_seen_at = NOW()
           RETURNING id, revoked_at`,
          [user.id, dKey, deviceName ?? 'Web Browser', deviceType, req.header('user-agent') ?? null],
        );
        if (dUp.rows[0].revoked_at) {
          throw Errors.forbidden('DEVICE_REVOKED', 'This device has been revoked');
        }
        resolvedDeviceId = dUp.rows[0].id;
      }

      // Expire stale playback sessions before counting concurrency
      await client.query(
        `UPDATE playback_sessions
         SET status = 'expired', ended_at = NOW(), end_reason = 'idle_timeout'
         WHERE user_id = $1 AND status = 'active' AND expires_at <= NOW()`,
        [user.id],
      );

      // Count active sessions on OTHER devices
      const activeRes = await client.query<{ cnt: string }>(
        `SELECT COUNT(*)::text AS cnt FROM playback_sessions
         WHERE user_id = $1 AND status = 'active' AND expires_at > NOW() AND device_id <> $2`,
        [user.id, resolvedDeviceId],
      );
      const otherActiveStreams = Number(activeRes.rows[0]?.cnt ?? 0);

      if (otherActiveStreams >= ent.max_concurrent_streams) {
        metrics.inc('streamsphere_playback_denied_concurrency_total');
        await recordAudit(client, {
          actorUserId: user.id,
          actorRole: user.role,
          action: 'playback.authorize',
          resourceType: 'content_title',
          resourceId: contentId,
          requestId: res.locals.requestId,
          outcome: 'denied',
          details: { reason: 'concurrent_device_limit', activeStreams: otherActiveStreams, maxAllowed: ent.max_concurrent_streams },
        });
        throw Errors.tooManyRequests(
          'CONCURRENT_DEVICE_LIMIT',
          `Concurrent stream limit reached (${ent.max_concurrent_streams}). Stop playback on another device to continue.`,
          { activeStreams: otherActiveStreams, maxConcurrentStreams: ent.max_concurrent_streams },
        );
      }

      // End any previous active session on this same device
      await client.query(
        `UPDATE playback_sessions
         SET status = 'ended', ended_at = NOW(), end_reason = 'replaced_by_new_session'
         WHERE user_id = $1 AND device_id = $2 AND status = 'active'`,
        [user.id, resolvedDeviceId],
      );

      const assetRes = await client.query<{ id: string; storage_key: string }>(
        `SELECT id, storage_key FROM media_assets
         WHERE content_id = $1 AND status = 'ready'
         ORDER BY created_at DESC LIMIT 1`,
        [contentId],
      );
      const asset = assetRes.rows[0];
      if (!asset) {
        throw Errors.conflict('ASSET_NOT_READY', 'No playable media asset is ready for this title');
      }

      const jti = generateUuid();
      const nowSec = Math.floor(Date.now() / 1000);
      const tokenExpSec = nowSec + env.PLAYBACK_TOKEN_TTL_SECONDS;
      const sessionExpiresAt = new Date(Date.now() + env.PLAYBACK_SESSION_IDLE_TTL_SECONDS * 1000);

      const sessionRes = await client.query<{ id: string }>(
        `INSERT INTO playback_sessions (
           user_id, content_id, asset_id, device_id, token_jti, status, max_resolution, expires_at
         ) VALUES ($1, $2, $3, $4, $5, 'active', $6, $7)
         RETURNING id`,
        [user.id, contentId, asset.id, resolvedDeviceId, jti, ent.max_resolution, sessionExpiresAt.toISOString()],
      );
      const sessionId = sessionRes.rows[0].id;

      const signedToken = signPlaybackToken({
        sessionId,
        userId: user.id,
        contentId,
        assetId: asset.id,
        deviceId: resolvedDeviceId,
        jti,
        maxResolution: ent.max_resolution,
        exp: tokenExpSec,
      });

      const wpRes = await client.query<{ position_seconds: number }>(
        'SELECT position_seconds FROM viewing_progress WHERE user_id = $1 AND content_id = $2',
        [user.id, contentId],
      );

      metrics.inc('streamsphere_playback_authorized_total');
      await recordAudit(client, {
        actorUserId: user.id,
        actorRole: user.role,
        action: 'playback.authorize',
        resourceType: 'playback_session',
        resourceId: sessionId,
        requestId: res.locals.requestId,
        outcome: 'allowed',
        details: { contentId, maxResolution: ent.max_resolution, deviceId: resolvedDeviceId },
      });

      return {
        sessionId,
        deviceId: resolvedDeviceId,
        contentId,
        assetId: asset.id,
        title: title.title,
        maxResolution: ent.max_resolution,
        playbackToken: signedToken,
        streamUrl: buildSignedPlaybackUrl(signedToken, asset.storage_key),
        // Sandbox demo playable video stream for browser testing
        sandboxMediaUrl: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/BigBuckBunny.mp4',
        tokenExpiresAt: new Date(tokenExpSec * 1000).toISOString(),
        sessionExpiresAt: sessionExpiresAt.toISOString(),
        resumePositionSeconds: wpRes.rows[0]?.position_seconds ?? 0,
      };
    });

    sendSuccess(res, authorized, 201);
  } catch (err) {
    next(err);
  }
});

// Verify playback token server-side on CDN/stream validation (blocks expired sub & replayed JTIs!)
playbackRouter.post('/verify-token', async (req, res, next) => {
  try {
    const token = typeof req.body?.token === 'string' ? req.body.token : '';
    const verified = verifyPlaybackToken(token);
    if (!verified.valid || !verified.claims) {
      metrics.inc('streamsphere_token_verification_failed_total');
      throw Errors.unauthorized(`PLAYBACK_TOKEN_${verified.reason ?? 'INVALID'}`, 'Playback token is invalid or expired');
    }
    const claims = verified.claims;

    // 1. Check revocation blacklist
    const rev = await pool.query('SELECT jti, reason FROM revoked_playback_jtis WHERE jti = $1 LIMIT 1', [claims.jti]);
    if (rev.rows[0]) {
      throw Errors.unauthorized('TOKEN_REVOKED', 'Playback token has been revoked and cannot be replayed');
    }

    // 2. Verify session is still active & belongs to token JTI
    const sessRes = await pool.query<{ status: string; expires_at: string; token_jti: string }>(
      'SELECT status, expires_at, token_jti FROM playback_sessions WHERE id = $1 AND user_id = $2',
      [claims.sessionId, claims.userId],
    );
    const sess = sessRes.rows[0];
    if (!sess || sess.status !== 'active' || sess.token_jti !== claims.jti || new Date(sess.expires_at).getTime() <= Date.now()) {
      throw Errors.forbidden('PLAYBACK_SESSION_INACTIVE', 'Playback session is no longer active');
    }

    // 3. CRITICAL CAPSTONE RULE: re-check live subscription entitlement server-side!
    const entRes = await pool.query(
      `SELECT e.id FROM entitlements e
       LEFT JOIN subscriptions s ON s.id = e.subscription_id
       WHERE e.user_id = $1 AND e.revoked_at IS NULL AND e.valid_until > NOW()
         AND (s.id IS NULL OR s.status IN ('trialing', 'active'))
       LIMIT 1`,
      [claims.userId],
    );
    if (entRes.rowCount === 0) {
      await pool.query(
        "INSERT INTO revoked_playback_jtis (jti, reason, expires_at) VALUES ($1, 'subscription_expired', NOW() + INTERVAL '1 hour') ON CONFLICT DO NOTHING",
        [claims.jti],
      );
      await pool.query(
        "UPDATE playback_sessions SET status = 'revoked', ended_at = NOW(), end_reason = 'subscription_expired' WHERE id = $1",
        [claims.sessionId],
      );
      throw Errors.forbidden('SUBSCRIPTION_EXPIRED_REPLAY_BLOCKED', 'Subscription expired; old playback link blocked');
    }

    sendSuccess(res, { valid: true, sessionId: claims.sessionId, maxResolution: claims.maxResolution });
  } catch (err) {
    next(err);
  }
});

playbackRouter.post(
  '/sessions/:sessionId/heartbeat',
  requireAuth,
  validateBody(HeartbeatSchema),
  async (req, res, next) => {
    try {
      const user = res.locals.user!;
      const { sessionId } = req.params;
      const { positionSeconds, durationSeconds } = req.body;

      const result = await withTransaction(async (client) => {
        const sessRes = await client.query<{
          id: string;
          user_id: string;
          content_id: string;
          asset_id: string;
          device_id: string;
          status: string;
          expires_at: string;
          token_jti: string;
          max_resolution: string;
        }>(
          'SELECT * FROM playback_sessions WHERE id = $1 FOR UPDATE',
          [sessionId],
        );
        const sess = sessRes.rows[0];
        if (!sess || sess.user_id !== user.id) {
          throw Errors.notFound('SESSION_NOT_FOUND', 'Playback session not found');
        }
        if (sess.status !== 'active' || new Date(sess.expires_at).getTime() <= Date.now()) {
          throw Errors.forbidden('SESSION_EXPIRED', 'Playback session has expired or been revoked');
        }

        // Re-check live entitlement AND subscription status on heartbeat to cut off expired/canceled subs immediately
        const entRes = await client.query(
          `SELECT e.id FROM entitlements e
           LEFT JOIN subscriptions s ON s.id = e.subscription_id
           WHERE e.user_id = $1
             AND e.revoked_at IS NULL
             AND e.valid_from <= NOW()
             AND e.valid_until > NOW()
             AND (s.id IS NULL OR s.status IN ('trialing', 'active'))
           LIMIT 1`,
          [user.id],
        );
        if (entRes.rowCount === 0) {
          await client.query(
            "INSERT INTO revoked_playback_jtis (jti, reason, expires_at) VALUES ($1, 'entitlement_expired_heartbeat', NOW() + INTERVAL '1 hour') ON CONFLICT DO NOTHING",
            [sess.token_jti],
          );
          await client.query(
            "UPDATE playback_sessions SET status = 'revoked', ended_at = NOW(), end_reason = 'entitlement_expired' WHERE id = $1",
            [sessionId],
          );
          throw Errors.forbidden('SUBSCRIPTION_EXPIRED', 'Subscription expired or inactive during playback');
        }

        const nextExpiry = new Date(Date.now() + env.PLAYBACK_SESSION_IDLE_TTL_SECONDS * 1000);
        await client.query(
          'UPDATE playback_sessions SET last_heartbeat_at = NOW(), expires_at = $2 WHERE id = $1',
          [sessionId, nextExpiry.toISOString()],
        );

        const clampedPos = Math.min(positionSeconds, durationSeconds);
        const completed = clampedPos >= Math.floor(durationSeconds * 0.9);
        const wpRes = await client.query(
          `INSERT INTO viewing_progress (user_id, content_id, position_seconds, duration_seconds, completed, last_device_id, updated_at)
           VALUES ($1, $2, $3, $4, $5, $6, NOW())
           ON CONFLICT (user_id, content_id) DO UPDATE SET
             position_seconds = EXCLUDED.position_seconds,
             duration_seconds = EXCLUDED.duration_seconds,
             completed = viewing_progress.completed OR EXCLUDED.completed,
             last_device_id = EXCLUDED.last_device_id,
             updated_at = NOW()
           RETURNING position_seconds, duration_seconds, completed, completion_pct, updated_at`,
          [user.id, sess.content_id, clampedPos, durationSeconds, completed, sess.device_id],
        );

        // Rotate short-lived playback token cleanly on heartbeat
        const expSec = Math.floor(Date.now() / 1000) + env.PLAYBACK_TOKEN_TTL_SECONDS;
        const refreshedToken = signPlaybackToken({
          sessionId: sess.id,
          userId: user.id,
          contentId: sess.content_id,
          assetId: sess.asset_id,
          deviceId: sess.device_id,
          jti: sess.token_jti,
          maxResolution: sess.max_resolution,
          exp: expSec,
        });

        return {
          sessionId: sess.id,
          sessionExpiresAt: nextExpiry.toISOString(),
          refreshedToken,
          tokenExpiresAt: new Date(expSec * 1000).toISOString(),
          progress: wpRes.rows[0],
        };
      });

      sendSuccess(res, result);
    } catch (err) {
      next(err);
    }
  },
);

playbackRouter.post('/sessions/:sessionId/end', requireAuth, async (req, res, next) => {
  try {
    const user = res.locals.user!;
    const { sessionId } = req.params;
    const ended = await withTransaction(async (client) => {
      const resEnd = await client.query<{ id: string; token_jti: string }>(
        `UPDATE playback_sessions SET status = 'ended', ended_at = NOW(), end_reason = 'user_stopped'
         WHERE id = $1 AND user_id = $2 AND status = 'active'
         RETURNING id, token_jti`,
        [sessionId, user.id],
      );
      if (resEnd.rows[0]) {
        await client.query(
          "INSERT INTO revoked_playback_jtis (jti, reason, expires_at) VALUES ($1, 'session_ended', NOW() + INTERVAL '1 hour') ON CONFLICT DO NOTHING",
          [resEnd.rows[0].token_jti],
        );
      }
      return resEnd.rows[0] ?? null;
    });
    sendSuccess(res, { ended: Boolean(ended), sessionId });
  } catch (err) {
    next(err);
  }
});

playbackRouter.get('/sessions', requireAuth, async (_req, res, next) => {
  try {
    const user = res.locals.user!;
    const rows = await pool.query(
      `SELECT ps.id, ps.content_id, ps.status, ps.max_resolution, ps.started_at, ps.last_heartbeat_at,
              ps.expires_at, ps.ended_at, ps.end_reason, ct.title AS content_title, d.device_name
       FROM playback_sessions ps
       JOIN content_titles ct ON ct.id = ps.content_id
       JOIN devices d ON d.id = ps.device_id
       WHERE ps.user_id = $1
       ORDER BY ps.started_at DESC
       LIMIT 30`,
      [user.id],
    );
    sendSuccess(res, rows.rows);
  } catch (err) {
    next(err);
  }
});
