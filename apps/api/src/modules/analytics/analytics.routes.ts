import { Router } from 'express';
import { pool } from '../../db/pool.js';
import { optionalAuth, requireAuth, requireRoles } from '../../middleware/auth.js';
import { fetchRecommendationsFromPython } from '../../integrations/transcoder.js';
import { sendSuccess } from '../../utils/http.js';

export const analyticsRouter = Router();

analyticsRouter.get('/recommendations', optionalAuth, async (req, res, next) => {
  try {
    const user = res.locals.user;
    const limit = Math.min(20, Math.max(1, Number(req.query.limit ?? 6) || 6));

    const catalogRes = await pool.query(
      `SELECT ct.id, ct.slug, ct.title, ct.content_type, ct.release_year, ct.required_plan_code,
              ct.poster_url, ct.backdrop_url, ct.tags, ct.featured, ct.maturity_rating, ct.duration_seconds,
              COALESCE((SELECT array_agg(c.slug) FROM content_categories cc JOIN categories c ON c.id = cc.category_id WHERE cc.content_id = ct.id), '{}') AS category_slugs
       FROM content_titles ct
       WHERE ct.status = 'published'`,
    );

    const historyRows = user
      ? (await pool.query(
          `SELECT content_id, position_seconds, duration_seconds, completed, completion_pct
           FROM viewing_progress WHERE user_id = $1`,
          [user.id],
        )).rows
      : [];

    const ranked = await fetchRecommendationsFromPython(
      user?.id ?? 'anonymous',
      catalogRes.rows,
      historyRows,
      limit,
    );

    const byId = new Map(catalogRes.rows.map((r) => [r.id, r]));
    const enriched = ranked.items
      .map((item) => {
        const title = byId.get(item.content_id);
        return title ? { ...title, recommendationScore: item.score, recommendationReason: item.reason } : null;
      })
      .filter(Boolean);

    sendSuccess(res, enriched, 200, {
      strategy: ranked.strategy,
      degradedFallback: ranked.degradedFallback,
    });
  } catch (err) {
    next(err);
  }
});

analyticsRouter.get('/summary', requireAuth, requireRoles('content_editor', 'media_ops', 'subscription_support'), async (_req, res, next) => {
  try {
    const [titles, assets, jobs, subs, sessions, users, payments, watch] = await Promise.all([
      pool.query("SELECT status, COUNT(*)::int AS count FROM content_titles GROUP BY status"),
      pool.query("SELECT status, COUNT(*)::int AS count FROM media_assets GROUP BY status"),
      pool.query("SELECT status, COUNT(*)::int AS count FROM processing_jobs GROUP BY status"),
      pool.query("SELECT p.code, s.status, COUNT(*)::int AS count FROM subscriptions s JOIN subscription_plans p ON p.id = s.plan_id GROUP BY p.code, s.status"),
      pool.query("SELECT COUNT(*)::int AS active_sessions FROM playback_sessions WHERE status = 'active' AND expires_at > NOW()"),
      pool.query("SELECT COUNT(*)::int AS total_users FROM users"),
      pool.query("SELECT COALESCE(SUM(amount_cents), 0)::int AS total_revenue_cents, COUNT(*)::int AS payment_count FROM payments WHERE status = 'succeeded'"),
      pool.query("SELECT COALESCE(ROUND(SUM(position_seconds) / 60.0, 1), 0)::float AS total_watch_minutes, COALESCE(ROUND(AVG(completion_pct), 1), 0)::float AS avg_completion_pct FROM viewing_progress"),
    ]);

    sendSuccess(res, {
      titlesByStatus: titles.rows,
      assetsByStatus: assets.rows,
      jobsByStatus: jobs.rows,
      subscriptionsByPlanAndStatus: subs.rows,
      activePlaybackSessions: sessions.rows[0]?.active_sessions ?? 0,
      totalUsers: users.rows[0]?.total_users ?? 0,
      totalRevenueCents: payments.rows[0]?.total_revenue_cents ?? 0,
      totalPayments: payments.rows[0]?.payment_count ?? 0,
      totalWatchMinutes: watch.rows[0]?.total_watch_minutes ?? 0,
      averageCompletionPct: watch.rows[0]?.avg_completion_pct ?? 0,
    });
  } catch (err) {
    next(err);
  }
});
