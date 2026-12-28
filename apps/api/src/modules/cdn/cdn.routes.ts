import { Router } from 'express';
import { verifyPlaybackToken } from '../../integrations/cdn.js';
import { pool } from '../../db/pool.js';
import { Errors } from '../../utils/errors.js';
import { sendSuccess } from '../../utils/http.js';

export const cdnRouter = Router();

// Sandbox CDN gate: validates signed playback token, revocation blacklist, and live subscription entitlement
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

    const ent = await pool.query(
      `SELECT id FROM entitlements WHERE user_id = $1 AND revoked_at IS NULL AND valid_until > NOW() LIMIT 1`,
      [verified.claims.userId],
    );
    if (ent.rowCount === 0) {
      throw Errors.forbidden('CDN_ENTITLEMENT_EXPIRED', 'Playback blocked: subscription expired');
    }

    sendSuccess(res, {
      streamAuthorized: true,
      storageKey,
      sessionId: verified.claims.sessionId,
      maxResolution: verified.claims.maxResolution,
      note: 'Sandbox CDN manifest gate — stream verified server-side',
    });
  } catch (err) {
    next(err);
  }
});
