import { Router } from 'express';
import { z } from 'zod';
import { pool, withTransaction } from '../../db/pool.js';
import { validateBody } from '../../middleware/validate.js';
import { requireAuth, signAccessToken, type UserRole } from '../../middleware/auth.js';
import { hashPassword, verifyPassword, randomToken, sha256Hex, generateUuid } from '../../utils/crypto.js';
import { Errors } from '../../utils/errors.js';
import { sendSuccess } from '../../utils/http.js';
import { recordAudit } from '../../utils/audit.js';
import { sendSandboxEmail } from '../../integrations/email.js';
import { env } from '../../config/env.js';

export const authRouter = Router();

const RegisterSchema = z.object({
  email: z.string().email().max(200),
  password: z.string().min(10).max(128),
  displayName: z.string().min(2).max(100),
  deviceKey: z.string().min(3).max(120).optional(),
  deviceName: z.string().min(1).max(120).optional(),
  deviceType: z.enum(['web', 'mobile', 'tv', 'tablet', 'desktop']).optional(),
});

const LoginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
  deviceKey: z.string().min(3).max(120).optional(),
  deviceName: z.string().min(1).max(120).optional(),
  deviceType: z.enum(['web', 'mobile', 'tv', 'tablet', 'desktop']).optional(),
});

const RefreshSchema = z.object({
  refreshToken: z.string().min(20),
});

async function issueTokenPair(
  client: { query: typeof pool.query },
  user: { id: string; email: string; role: UserRole; displayName: string },
  familyId?: string,
  deviceLabel?: string,
): Promise<{ accessToken: string; refreshToken: string; expiresIn: number; refreshTokenId: string }> {
  const accessToken = signAccessToken(user);
  const rawRefresh = randomToken(32);
  const tokenHash = sha256Hex(rawRefresh);
  const expiresAt = new Date(Date.now() + env.JWT_REFRESH_TTL_SECONDS * 1000);
  const fid = familyId ?? generateUuid();

  const res = await client.query<{ id: string }>(
    `INSERT INTO refresh_tokens (user_id, family_id, token_hash, device_label, expires_at)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING id`,
    [user.id, fid, tokenHash, deviceLabel ?? 'web', expiresAt.toISOString()],
  );
  return {
    accessToken,
    refreshToken: rawRefresh,
    expiresIn: env.JWT_ACCESS_TTL_SECONDS,
    refreshTokenId: res.rows[0].id,
  };
}

authRouter.post('/register', validateBody(RegisterSchema), async (req, res, next) => {
  try {
    const { email, password, displayName, deviceKey, deviceName, deviceType } = req.body;
    const normalizedEmail = email.toLowerCase();
    const passwordHash = await hashPassword(password);

    const result = await withTransaction(async (client) => {
      const exists = await client.query('SELECT id FROM users WHERE LOWER(email) = $1', [normalizedEmail]);
      if (exists.rowCount && exists.rowCount > 0) {
        throw Errors.conflict('EMAIL_IN_USE', 'An account with this email already exists');
      }

      const userRes = await client.query<{
        id: string;
        email: string;
        display_name: string;
        role: UserRole;
      }>(
        `INSERT INTO users (email, password_hash, display_name, role)
         VALUES ($1, $2, $3, 'viewer')
         RETURNING id, email, display_name, role`,
        [normalizedEmail, passwordHash, displayName],
      );
      const user = userRes.rows[0];

      // Assign Free Explorer plan & entitlement atomically
      const freePlan = await client.query<{
        id: string;
        tier_rank: number;
        max_resolution: string;
        max_concurrent_streams: number;
      }>("SELECT id, tier_rank, max_resolution, max_concurrent_streams FROM subscription_plans WHERE code = 'free' LIMIT 1");
      if (freePlan.rows[0]) {
        const plan = freePlan.rows[0];
        const now = new Date();
        const yearLater = new Date(now.getTime() + 365 * 86400_000);
        const subRes = await client.query<{ id: string }>(
          `INSERT INTO subscriptions (user_id, plan_id, status, current_period_start, current_period_end)
           VALUES ($1, $2, 'active', $3, $4)
           RETURNING id`,
          [user.id, plan.id, now.toISOString(), yearLater.toISOString()],
        );
        await client.query(
          `INSERT INTO entitlements (
             user_id, subscription_id, entitlement_key, tier_rank,
             max_resolution, max_concurrent_streams, valid_from, valid_until, source
           ) VALUES ($1, $2, 'plan:free', $3, $4, $5, $6, $7, 'registration')`,
          [user.id, subRes.rows[0].id, plan.tier_rank, plan.max_resolution, plan.max_concurrent_streams, now.toISOString(), yearLater.toISOString()],
        );
      }

      const dKey = deviceKey ?? 'web-primary';
      const deviceRes = await client.query<{ id: string }>(
        `INSERT INTO devices (user_id, device_key, device_name, device_type, user_agent)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING id`,
        [user.id, dKey, deviceName ?? 'Web Browser', deviceType ?? 'web', req.header('user-agent') ?? null],
      );

      const tokens = await issueTokenPair(
        client,
        { id: user.id, email: user.email, role: user.role, displayName: user.display_name },
        undefined,
        deviceName ?? 'Web Browser',
      );

      await sendSandboxEmail(client, {
        recipient: user.email,
        subject: 'Welcome to StreamSphere',
        templateName: 'welcome',
        templateData: { displayName: user.display_name },
      });

      await recordAudit(client, {
        actorUserId: user.id,
        actorRole: user.role,
        action: 'auth.register',
        resourceType: 'user',
        resourceId: user.id,
        requestId: res.locals.requestId,
        ipAddress: req.ip,
        outcome: 'succeeded',
      });

      return { user: { id: user.id, email: user.email, displayName: user.display_name, role: user.role }, deviceId: deviceRes.rows[0].id, tokens };
    });

    sendSuccess(res, result, 201);
  } catch (err) {
    next(err);
  }
});

authRouter.post('/login', validateBody(LoginSchema), async (req, res, next) => {
  try {
    const { email, password, deviceKey, deviceName, deviceType } = req.body;
    const normalizedEmail = email.toLowerCase();

    const userRes = await pool.query<{
      id: string;
      email: string;
      password_hash: string;
      display_name: string;
      role: UserRole;
      is_active: boolean;
    }>(
      'SELECT id, email, password_hash, display_name, role, is_active FROM users WHERE LOWER(email) = $1 LIMIT 1',
      [normalizedEmail],
    );

    const user = userRes.rows[0];
    if (!user || !user.is_active || !(await verifyPassword(password, user.password_hash))) {
      await recordAudit(pool, {
        action: 'auth.login',
        resourceType: 'user',
        requestId: res.locals.requestId,
        ipAddress: req.ip,
        outcome: 'denied',
        details: { reason: 'invalid_credentials' },
      });
      throw Errors.unauthorized('INVALID_CREDENTIALS', 'Invalid email or password');
    }

    const result = await withTransaction(async (client) => {
      const dKey = deviceKey ?? 'web-primary';
      const deviceRes = await client.query<{ id: string }>(
        `INSERT INTO devices (user_id, device_key, device_name, device_type, user_agent, last_seen_at, revoked_at)
         VALUES ($1, $2, $3, $4, $5, NOW(), NULL)
         ON CONFLICT (user_id, device_key) DO UPDATE SET
           last_seen_at = NOW(),
           revoked_at = NULL,
           user_agent = COALESCE(EXCLUDED.user_agent, devices.user_agent)
         RETURNING id`,
        [user.id, dKey, deviceName ?? 'Web Browser', deviceType ?? 'web', req.header('user-agent') ?? null],
      );

      const tokens = await issueTokenPair(
        client,
        { id: user.id, email: user.email, role: user.role, displayName: user.display_name },
        undefined,
        deviceName ?? 'Web Browser',
      );

      await recordAudit(client, {
        actorUserId: user.id,
        actorRole: user.role,
        action: 'auth.login',
        resourceType: 'user',
        resourceId: user.id,
        requestId: res.locals.requestId,
        ipAddress: req.ip,
        outcome: 'succeeded',
      });

      return {
        user: { id: user.id, email: user.email, displayName: user.display_name, role: user.role },
        deviceId: deviceRes.rows[0].id,
        tokens,
      };
    });

    sendSuccess(res, result);
  } catch (err) {
    next(err);
  }
});

authRouter.post('/refresh', validateBody(RefreshSchema), async (req, res, next) => {
  try {
    const tokenHash = sha256Hex(req.body.refreshToken);

    const rotated = await withTransaction(async (client) => {
      const rtRes = await client.query<{
        id: string;
        user_id: string;
        family_id: string;
        expires_at: string;
        revoked_at: string | null;
        email: string;
        display_name: string;
        role: UserRole;
        is_active: boolean;
      }>(
        `SELECT rt.id, rt.user_id, rt.family_id, rt.expires_at, rt.revoked_at,
                u.email, u.display_name, u.role, u.is_active
         FROM refresh_tokens rt
         JOIN users u ON u.id = rt.user_id
         WHERE rt.token_hash = $1
         FOR UPDATE`,
        [tokenHash],
      );

      const rt = rtRes.rows[0];
      if (!rt || !rt.is_active) {
        throw Errors.unauthorized('INVALID_REFRESH_TOKEN', 'Refresh token is invalid');
      }

      // Reuse detection: if an already-revoked token is replayed, revoke entire token family!
      if (rt.revoked_at) {
        await client.query(
          'UPDATE refresh_tokens SET revoked_at = NOW() WHERE family_id = $1 AND revoked_at IS NULL',
          [rt.family_id],
        );
        await recordAudit(client, {
          actorUserId: rt.user_id,
          actorRole: rt.role,
          action: 'auth.refresh_reuse_detected',
          resourceType: 'refresh_token_family',
          resourceId: rt.family_id,
          requestId: res.locals.requestId,
          ipAddress: req.ip,
          outcome: 'denied',
        });
        throw Errors.unauthorized('TOKEN_REUSE_DETECTED', 'Refresh token was already used; session family revoked');
      }

      if (new Date(rt.expires_at).getTime() <= Date.now()) {
        throw Errors.unauthorized('REFRESH_TOKEN_EXPIRED', 'Refresh token has expired');
      }

      const nextTokens = await issueTokenPair(
        client,
        { id: rt.user_id, email: rt.email, role: rt.role, displayName: rt.display_name },
        rt.family_id,
      );

      await client.query(
        'UPDATE refresh_tokens SET revoked_at = NOW(), replaced_by_id = $2 WHERE id = $1',
        [rt.id, nextTokens.refreshTokenId],
      );

      return {
        user: { id: rt.user_id, email: rt.email, displayName: rt.display_name, role: rt.role },
        tokens: nextTokens,
      };
    });

    sendSuccess(res, rotated);
  } catch (err) {
    next(err);
  }
});

authRouter.post('/logout', requireAuth, async (req, res, next) => {
  try {
    const user = res.locals.user!;
    const refreshToken = typeof req.body?.refreshToken === 'string' ? req.body.refreshToken : undefined;
    if (refreshToken) {
      await pool.query(
        'UPDATE refresh_tokens SET revoked_at = NOW() WHERE token_hash = $1 AND user_id = $2',
        [sha256Hex(refreshToken), user.id],
      );
    } else {
      await pool.query(
        'UPDATE refresh_tokens SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL',
        [user.id],
      );
    }
    await recordAudit(pool, {
      actorUserId: user.id,
      actorRole: user.role,
      action: 'auth.logout',
      resourceType: 'user',
      resourceId: user.id,
      requestId: res.locals.requestId,
      outcome: 'succeeded',
    });
    sendSuccess(res, { loggedOut: true });
  } catch (err) {
    next(err);
  }
});

authRouter.get('/me', requireAuth, async (_req, res, next) => {
  try {
    const user = res.locals.user!;
    const devices = await pool.query(
      `SELECT id, device_key, device_name, device_type, last_seen_at, revoked_at, created_at
       FROM devices WHERE user_id = $1 ORDER BY last_seen_at DESC`,
      [user.id],
    );
    const sub = await pool.query(
      `SELECT s.id, s.status, s.current_period_start, s.current_period_end, s.cancel_at_period_end,
              p.code AS plan_code, p.name AS plan_name, p.max_concurrent_streams, p.max_resolution, p.tier_rank
       FROM subscriptions s
       JOIN subscription_plans p ON p.id = s.plan_id
       WHERE s.user_id = $1
       ORDER BY s.created_at DESC LIMIT 1`,
      [user.id],
    );
    sendSuccess(res, {
      user,
      subscription: sub.rows[0] ?? null,
      devices: devices.rows,
    });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/devices/:deviceId/revoke', requireAuth, async (req, res, next) => {
  try {
    const user = res.locals.user!;
    const { deviceId } = req.params;
    const result = await withTransaction(async (client) => {
      const updated = await client.query(
        'UPDATE devices SET revoked_at = NOW() WHERE id = $1 AND user_id = $2 RETURNING id',
        [deviceId, user.id],
      );
      if (updated.rowCount === 0) {
        throw Errors.notFound('DEVICE_NOT_FOUND', 'Device not found for this account');
      }
      // Also revoke any active playback sessions on that device
      await client.query(
        `UPDATE playback_sessions SET status = 'revoked', ended_at = NOW(), end_reason = 'device_revoked'
         WHERE device_id = $1 AND user_id = $2 AND status = 'active'`,
        [deviceId, user.id],
      );
      return updated.rows[0];
    });
    sendSuccess(res, { revoked: true, deviceId: result.id });
  } catch (err) {
    next(err);
  }
});

const UpdateProfileSchema = z.object({
  displayName: z.string().min(2).max(100),
});

authRouter.patch('/me', requireAuth, validateBody(UpdateProfileSchema), async (req, res, next) => {
  try {
    const user = res.locals.user!;
    const updated = await pool.query<{ id: string; email: string; display_name: string; role: UserRole }>(
      'UPDATE users SET display_name = $2 WHERE id = $1 RETURNING id, email, display_name, role',
      [user.id, req.body.displayName.trim()],
    );
    const row = updated.rows[0];
    await recordAudit(pool, {
      actorUserId: user.id,
      actorRole: user.role,
      action: 'auth.profile_updated',
      resourceType: 'user',
      resourceId: user.id,
      requestId: res.locals.requestId,
      outcome: 'succeeded',
    });
    sendSuccess(res, {
      id: row.id,
      email: row.email,
      displayName: row.display_name,
      role: row.role,
    });
  } catch (err) {
    next(err);
  }
});

const ChangePasswordSchema = z.object({
  currentPassword: z.string().min(1),
  newPassword: z.string().min(10).max(128),
});

authRouter.post('/change-password', requireAuth, validateBody(ChangePasswordSchema), async (req, res, next) => {
  try {
    const user = res.locals.user!;
    const { currentPassword, newPassword } = req.body;
    const row = (await pool.query<{ password_hash: string }>('SELECT password_hash FROM users WHERE id = $1', [user.id])).rows[0];
    if (!row || !(await verifyPassword(currentPassword, row.password_hash))) {
      throw Errors.unauthorized('INVALID_CURRENT_PASSWORD', 'Current password is incorrect');
    }
    const newHash = await hashPassword(newPassword);
    await withTransaction(async (client) => {
      await client.query('UPDATE users SET password_hash = $2 WHERE id = $1', [user.id, newHash]);
      // Revoke all active refresh tokens upon password change
      await client.query('UPDATE refresh_tokens SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL', [user.id]);
      await recordAudit(client, {
        actorUserId: user.id,
        actorRole: user.role,
        action: 'auth.password_changed',
        resourceType: 'user',
        resourceId: user.id,
        requestId: res.locals.requestId,
        outcome: 'succeeded',
      });
    });
    sendSuccess(res, { changed: true });
  } catch (err) {
    next(err);
  }
});

authRouter.get('/devices', requireAuth, async (_req, res, next) => {
  try {
    const user = res.locals.user!;
    const devices = await pool.query(
      `SELECT id, device_key, device_name, device_type, last_seen_at, revoked_at, created_at
       FROM devices WHERE user_id = $1 ORDER BY last_seen_at DESC`,
      [user.id],
    );
    sendSuccess(res, devices.rows);
  } catch (err) {
    next(err);
  }
});
