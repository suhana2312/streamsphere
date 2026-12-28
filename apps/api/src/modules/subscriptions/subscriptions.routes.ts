import { Router } from 'express';
import { z } from 'zod';
import { pool, withTransaction } from '../../db/pool.js';
import { requireAuth, requireRoles } from '../../middleware/auth.js';
import { validateBody } from '../../middleware/validate.js';
import { Errors } from '../../utils/errors.js';
import { sendSuccess } from '../../utils/http.js';
import { recordAudit } from '../../utils/audit.js';
import { createSandboxSubscriptionCheckout, verifyWebhookSignature } from '../../integrations/payments.js';
import { sendSandboxEmail } from '../../integrations/email.js';

export const subscriptionsRouter = Router();

const CheckoutSchema = z.object({
  planCode: z.enum(['free', 'basic', 'premium']),
});

subscriptionsRouter.get('/plans', async (_req, res, next) => {
  try {
    const result = await pool.query(
      `SELECT id, code, name, description, monthly_price_cents, currency,
              max_concurrent_streams, max_resolution, tier_rank
       FROM subscription_plans WHERE is_active = TRUE ORDER BY tier_rank ASC`,
    );
    sendSuccess(res, result.rows);
  } catch (err) {
    next(err);
  }
});

subscriptionsRouter.get('/me', requireAuth, async (_req, res, next) => {
  try {
    const user = res.locals.user!;
    const subRes = await pool.query(
      `SELECT s.*, p.code AS plan_code, p.name AS plan_name, p.monthly_price_cents,
              p.max_concurrent_streams, p.max_resolution, p.tier_rank
       FROM subscriptions s
       JOIN subscription_plans p ON p.id = s.plan_id
       WHERE s.user_id = $1
       ORDER BY s.created_at DESC LIMIT 5`,
      [user.id],
    );
    const entRes = await pool.query(
      `SELECT id, entitlement_key, tier_rank, max_resolution, max_concurrent_streams,
              valid_from, valid_until, revoked_at, source
       FROM entitlements
       WHERE user_id = $1 AND revoked_at IS NULL
       ORDER BY valid_until DESC`,
      [user.id],
    );
    sendSuccess(res, {
      currentSubscription: subRes.rows[0] ?? null,
      history: subRes.rows,
      entitlements: entRes.rows,
    });
  } catch (err) {
    next(err);
  }
});

subscriptionsRouter.post('/checkout', requireAuth, validateBody(CheckoutSchema), async (req, res, next) => {
  try {
    const user = res.locals.user!;
    const { planCode } = req.body;

    const result = await withTransaction(async (client) => {
      const planRes = await client.query<{
        id: string;
        code: string;
        name: string;
        monthly_price_cents: number;
        currency: string;
        tier_rank: number;
        max_resolution: string;
        max_concurrent_streams: number;
      }>('SELECT * FROM subscription_plans WHERE code = $1 AND is_active = TRUE LIMIT 1', [planCode]);
      const plan = planRes.rows[0];
      if (!plan) throw Errors.notFound('PLAN_NOT_FOUND', 'Subscription plan not found');

      const checkout = createSandboxSubscriptionCheckout(
        user.id,
        plan.code,
        plan.monthly_price_cents,
        plan.currency,
      );

      // End any previous active subscription & revoke superseded entitlements atomically
      await client.query(
        `UPDATE subscriptions SET status = 'canceled', canceled_at = NOW(), version = version + 1
         WHERE user_id = $1 AND status IN ('trialing', 'active', 'past_due')`,
        [user.id],
      );
      await client.query(
        'UPDATE entitlements SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL',
        [user.id],
      );

      const start = new Date();
      const end = new Date(start.getTime() + 30 * 86400_000);
      const subRes = await client.query(
        `INSERT INTO subscriptions (
           user_id, plan_id, status, current_period_start, current_period_end, external_sub_id
         ) VALUES ($1, $2, 'active', $3, $4, $5)
         RETURNING *`,
        [user.id, plan.id, start.toISOString(), end.toISOString(), checkout.externalSubId],
      );
      const sub = subRes.rows[0];

      const entRes = await client.query(
        `INSERT INTO entitlements (
           user_id, subscription_id, entitlement_key, tier_rank,
           max_resolution, max_concurrent_streams, valid_from, valid_until, source
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'sandbox_checkout')
         RETURNING *`,
        [
          user.id, sub.id, `plan:${plan.code}`, plan.tier_rank,
          plan.max_resolution, plan.max_concurrent_streams, start.toISOString(), end.toISOString(),
        ],
      );

      await client.query(
        `INSERT INTO payments (
           user_id, subscription_id, plan_code, provider, external_checkout_id,
           amount_cents, currency, status, description, metadata
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, 'succeeded', $8, $9::jsonb)`,
        [
          user.id, sub.id, plan.code, checkout.provider, checkout.checkoutId,
          plan.monthly_price_cents, plan.currency,
          `${plan.name} Monthly Subscription (Sandbox)`,
          JSON.stringify({ externalSubId: checkout.externalSubId }),
        ],
      );

      await sendSandboxEmail(client, {
        recipient: user.email,
        subject: `StreamSphere subscription updated to ${plan.name}`,
        templateName: 'subscription_updated',
        templateData: { planName: plan.name, amountCents: plan.monthly_price_cents },
      });

      await recordAudit(client, {
        actorUserId: user.id,
        actorRole: user.role,
        action: 'subscription.checkout_sandbox',
        resourceType: 'subscription',
        resourceId: sub.id,
        requestId: res.locals.requestId,
        outcome: 'succeeded',
        details: { planCode: plan.code, checkoutId: checkout.checkoutId },
      });

      return {
        subscription: sub,
        entitlement: entRes.rows[0],
        payment: {
          provider: checkout.provider,
          checkoutId: checkout.checkoutId,
          status: checkout.status,
          amountCents: checkout.amountCents,
          currency: checkout.currency,
          note: 'Sandbox payment simulated — no real funds charged',
        },
      };
    });

    sendSuccess(res, result, 201);
  } catch (err) {
    next(err);
  }
});

subscriptionsRouter.post('/cancel', requireAuth, async (req, res, next) => {
  try {
    const user = res.locals.user!;
    const canceled = await withTransaction(async (client) => {
      const subRes = await client.query<{ id: string }>(
        `UPDATE subscriptions SET status = 'canceled', cancel_at_period_end = TRUE, canceled_at = NOW(), version = version + 1
         WHERE user_id = $1 AND status IN ('trialing', 'active', 'past_due')
         RETURNING id`,
        [user.id],
      );
      if (subRes.rowCount === 0) {
        throw Errors.notFound('NO_ACTIVE_SUBSCRIPTION', 'No active subscription found to cancel');
      }
      await client.query(
        'UPDATE entitlements SET revoked_at = NOW() WHERE subscription_id = $1 AND revoked_at IS NULL',
        [subRes.rows[0].id],
      );
      // Immediately revoke active playback tokens/sessions on cancellation
      const activeSessions = await client.query<{ token_jti: string }>(
        `UPDATE playback_sessions SET status = 'revoked', ended_at = NOW(), end_reason = 'subscription_canceled'
         WHERE user_id = $1 AND status = 'active'
         RETURNING token_jti`,
        [user.id],
      );
      for (const s of activeSessions.rows) {
        await client.query(
          "INSERT INTO revoked_playback_jtis (jti, reason, expires_at) VALUES ($1, 'subscription_canceled', NOW() + INTERVAL '1 hour') ON CONFLICT DO NOTHING",
          [s.token_jti],
        );
      }
      await recordAudit(client, {
        actorUserId: user.id,
        actorRole: user.role,
        action: 'subscription.cancel',
        resourceType: 'subscription',
        resourceId: subRes.rows[0].id,
        requestId: res.locals.requestId,
        outcome: 'succeeded',
      });
      return subRes.rows[0];
    });
    sendSuccess(res, { canceled: true, subscriptionId: canceled.id });
  } catch (err) {
    next(err);
  }
});

// Idempotent, HMAC-verified payment provider webhook
subscriptionsRouter.post('/webhook', async (req, res, next) => {
  try {
    const rawBody = (req as { rawBody?: string }).rawBody ?? JSON.stringify(req.body);
    const check = verifyWebhookSignature(
      rawBody,
      req.header('x-webhook-timestamp'),
      req.header('x-webhook-signature'),
    );
    if (!check.ok) {
      throw Errors.unauthorized('INVALID_WEBHOOK_SIGNATURE', `Payment webhook rejected: ${check.reason}`);
    }

    const eventSchema = z.object({
      event_id: z.string().min(4),
      event_type: z.enum(['subscription.activated', 'subscription.expired', 'subscription.payment_failed']),
      user_id: z.string().uuid(),
      plan_code: z.enum(['free', 'basic', 'premium']).optional(),
      external_sub_id: z.string().optional(),
    });
    const ev = eventSchema.parse(req.body);

    const outcome = await withTransaction(async (client) => {
      const dedup = await client.query(
        `INSERT INTO webhook_events (provider, event_id, event_type, payload)
         VALUES ('payment-sandbox', $1, $2, $3::jsonb)
         ON CONFLICT (provider, event_id) DO NOTHING
         RETURNING id`,
        [ev.event_id, ev.event_type, JSON.stringify(ev)],
      );
      if (dedup.rowCount === 0) return { duplicate: true };

      if (ev.event_type === 'subscription.expired') {
        await client.query(
          `UPDATE subscriptions SET status = 'expired', version = version + 1
           WHERE user_id = $1 AND status IN ('trialing', 'active', 'past_due')`,
          [ev.user_id],
        );
        await client.query(
          'UPDATE entitlements SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL',
          [ev.user_id],
        );
        await client.query(
          `UPDATE playback_sessions SET status = 'revoked', ended_at = NOW(), end_reason = 'webhook_expired'
           WHERE user_id = $1 AND status = 'active'`,
          [ev.user_id],
        );
      } else if (ev.event_type === 'subscription.payment_failed') {
        await client.query(
          `UPDATE subscriptions SET status = 'past_due', version = version + 1
           WHERE user_id = $1 AND status = 'active'`,
          [ev.user_id],
        );
      }
      return { duplicate: false, eventType: ev.event_type };
    });

    sendSuccess(res, outcome);
  } catch (err) {
    next(err);
  }
});

subscriptionsRouter.get('/payments', requireAuth, async (_req, res, next) => {
  try {
    const user = res.locals.user!;
    const rows = await pool.query(
      `SELECT id, plan_code, provider, external_checkout_id, amount_cents, currency, status, description, created_at
       FROM payments WHERE user_id = $1 ORDER BY created_at DESC LIMIT 30`,
      [user.id],
    );
    sendSuccess(res, rows.rows);
  } catch (err) {
    next(err);
  }
});

// Support: search users by email or display name (Assessment 15)
subscriptionsRouter.get('/support/users', requireAuth, requireRoles('subscription_support'), async (req, res, next) => {
  try {
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const params: unknown[] = [];
    let where = '';
    if (q) {
      params.push(`%${q}%`);
      where = `WHERE LOWER(u.email) ILIKE LOWER($1) OR LOWER(u.display_name) ILIKE LOWER($1)`;
    }
    const rows = await pool.query(
      `SELECT u.id, u.email, u.display_name, u.role, u.created_at,
              s.status AS subscription_status, p.code AS plan_code, p.tier_rank AS sub_tier_rank,
              (SELECT e.tier_rank FROM entitlements e
               WHERE e.user_id = u.id AND e.revoked_at IS NULL AND e.valid_until > NOW()
               ORDER BY e.tier_rank DESC LIMIT 1) AS ent_tier_rank
       FROM users u
       LEFT JOIN LATERAL (
         SELECT status, plan_id FROM subscriptions WHERE user_id = u.id ORDER BY created_at DESC LIMIT 1
       ) s ON TRUE
       LEFT JOIN subscription_plans p ON p.id = s.plan_id
       ${where}
       ORDER BY u.created_at DESC
       LIMIT 30`,
      params,
    );
    const enriched = rows.rows.map((r) => {
      const subActive = r.subscription_status === 'active' || r.subscription_status === 'trialing';
      const hasEnt = r.ent_tier_rank !== null && r.ent_tier_rank !== undefined;
      const mismatchDetected = (subActive && !hasEnt) || (!subActive && hasEnt) || (subActive && hasEnt && Number(r.sub_tier_rank) !== Number(r.ent_tier_rank));
      return { ...r, mismatchDetected };
    });
    sendSuccess(res, enriched);
  } catch (err) {
    next(err);
  }
});

// Support endpoint to inspect & reconcile entitlement mismatches (Assessment 15)
subscriptionsRouter.get('/support/users/:userId', requireAuth, requireRoles('subscription_support'), async (req, res, next) => {
  try {
    const { userId } = req.params;
    const subs = await pool.query(
      `SELECT s.*, p.code AS plan_code, p.tier_rank, p.max_resolution, p.max_concurrent_streams
       FROM subscriptions s JOIN subscription_plans p ON p.id = s.plan_id
       WHERE s.user_id = $1 ORDER BY s.created_at DESC`,
      [userId],
    );
    const ents = await pool.query(
      'SELECT * FROM entitlements WHERE user_id = $1 ORDER BY created_at DESC',
      [userId],
    );
    const activeSub = subs.rows.find((s) => s.status === 'active' || s.status === 'trialing');
    const activeEnt = ents.rows.find((e) => !e.revoked_at && new Date(e.valid_until).getTime() > Date.now());
    const mismatchDetected = Boolean(
      (activeSub && !activeEnt) || (!activeSub && activeEnt) || (activeSub && activeEnt && activeSub.tier_rank !== activeEnt.tier_rank),
    );
    sendSuccess(res, { subscriptions: subs.rows, entitlements: ents.rows, mismatchDetected });
  } catch (err) {
    next(err);
  }
});

subscriptionsRouter.post('/support/users/:userId/reconcile', requireAuth, requireRoles('subscription_support'), async (req, res, next) => {
  try {
    const actor = res.locals.user!;
    const { userId } = req.params;

    const result = await withTransaction(async (client) => {
      const activeSubRes = await client.query<{
        id: string;
        plan_code: string;
        tier_rank: number;
        max_resolution: string;
        max_concurrent_streams: number;
        current_period_start: string;
        current_period_end: string;
      }>(
        `SELECT s.id, p.code AS plan_code, p.tier_rank, p.max_resolution, p.max_concurrent_streams,
                s.current_period_start, s.current_period_end
         FROM subscriptions s
         JOIN subscription_plans p ON p.id = s.plan_id
         WHERE s.user_id = $1 AND s.status IN ('trialing', 'active') AND s.current_period_end > NOW()
         ORDER BY s.created_at DESC LIMIT 1`,
        [userId],
      );

      // Revoke stale/mismatched entitlements
      await client.query('UPDATE entitlements SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL', [userId]);

      let restored = null;
      if (activeSubRes.rows[0]) {
        const s = activeSubRes.rows[0];
        const entIns = await client.query(
          `INSERT INTO entitlements (
             user_id, subscription_id, entitlement_key, tier_rank,
             max_resolution, max_concurrent_streams, valid_from, valid_until, source
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'support_reconcile')
           RETURNING *`,
          [userId, s.id, `plan:${s.plan_code}`, s.tier_rank, s.max_resolution, s.max_concurrent_streams, s.current_period_start, s.current_period_end],
        );
        restored = entIns.rows[0];
      } else {
        // No valid subscription: kill active sessions and blacklist JTIs
        const sess = await client.query<{ token_jti: string }>(
          `UPDATE playback_sessions SET status = 'revoked', ended_at = NOW(), end_reason = 'support_reconcile_expired'
           WHERE user_id = $1 AND status = 'active' RETURNING token_jti`,
          [userId],
        );
        for (const r of sess.rows) {
          await client.query(
            "INSERT INTO revoked_playback_jtis (jti, reason, expires_at) VALUES ($1, 'support_reconcile_expired', NOW() + INTERVAL '1 hour') ON CONFLICT DO NOTHING",
            [r.token_jti],
          );
        }
      }

      await recordAudit(client, {
        actorUserId: actor.id,
        actorRole: actor.role,
        action: 'subscription.entitlement_reconciled',
        resourceType: 'user',
        resourceId: userId,
        requestId: res.locals.requestId,
        outcome: 'succeeded',
        details: { restoredEntitlement: Boolean(restored) },
      });

      return { reconciled: true, restoredEntitlement: restored };
    });

    sendSuccess(res, result);
  } catch (err) {
    next(err);
  }
});
