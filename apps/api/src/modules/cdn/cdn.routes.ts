import { Router } from 'express';
import { verifyPlaybackToken } from '../../integrations/cdn.js';
import { pool } from '../../db/pool.js';
import { Errors } from '../../utils/errors.js';
import { sendSuccess } from '../../utils/http.js';

export const cdnRouter = Router();

// Sandbox CDN gate: validates signed playback token, revocation blacklist, active session,
// and LIVE subscription + entitlement status server-side (blocks expired/canceled replays!).
cdnRouter.get('/stream/*', async (req, res, next) => {
  try {
    const token = typeof req.query.token === 'string' ? req.query.token : '';
    const storageKey = (req.params as Record<string, string>)[0] ?? '';

    const verified = verifyPlaybackToken(token);
    if (!verified.valid || !verified.claims) {
      throw Errors.unauthorized(`CDN_TOKEN_${verified.reason ?? 'INVALID'}`, 'Signed CDN URL is invalid or expired');
    }

    const rev = await pool.query('SELECT jti FROM revoked_playback_jtis WHERE jti = $1', [verified.claims.jti]);
    if (rev.rowCount && rev.rowCount > 0) {
      throw Errors.unauthorized('CDN_TOKEN_REVOKED', 'Signed CDN URL was revoked');
    }

    const sessRes = await pool.query<{ status: string; expires_at: string; token_jti: string }>(
      'SELECT status, expires_at, token_jti FROM playback_sessions WHERE id = $1 AND user_id = $2',
      [verified.claims.sessionId, verified.claims.userId],
    );
    const sess = sessRes.rows[0];
    if (!sess || sess.status !== 'active' || sess.token_jti !== verified.claims.jti || new Date(sess.expires_at).getTime() <= Date.now()) {
      throw Errors.forbidden('CDN_SESSION_INACTIVE', 'Playback session is no longer active');
    }

    const ent = await pool.query(
      `SELECT e.id FROM entitlements e
       LEFT JOIN subscriptions s ON s.id = e.subscription_id
       WHERE e.user_id = $1
         AND e.revoked_at IS NULL
         AND e.valid_from <= NOW()
         AND e.valid_until > NOW()
         AND (s.id IS NULL OR s.status IN ('trialing', 'active'))
       LIMIT 1`,
      [verified.claims.userId],
    );
    if (ent.rowCount === 0) {
      await pool.query(
        "INSERT INTO revoked_playback_jtis (jti, reason, expires_at) VALUES ($1, 'cdn_subscription_expired', NOW() + INTERVAL '1 hour') ON CONFLICT DO NOTHING",
        [verified.claims.jti],
      );
      await pool.query(
        "UPDATE playback_sessions SET status = 'revoked', ended_at = NOW(), end_reason = 'cdn_subscription_expired' WHERE id = $1",
        [verified.claims.sessionId],
      );
      throw Errors.forbidden('CDN_ENTITLEMENT_EXPIRED', 'Playback blocked: subscription expired or canceled');
    }

    sendSuccess(res, {
      streamAuthorized: true,
      storageKey,
      sessionId: verified.claims.sessionId,
      maxResolution: verified.claims.maxResolution,
      note: 'Sandbox CDN manifest gate — stream, session, JTI, and live entitlement verified server-side',
    });
  } catch (err) {
    next(err);
  }
});
