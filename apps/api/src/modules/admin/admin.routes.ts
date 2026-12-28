import { Router } from 'express';
import { pool } from '../../db/pool.js';
import { requireAuth, requireRoles } from '../../middleware/auth.js';
import { sendSuccess } from '../../utils/http.js';
import { metrics } from '../../utils/metrics.js';

export const adminRouter = Router();

adminRouter.get('/audit-logs', requireAuth, requireRoles('media_ops', 'subscription_support'), async (req, res, next) => {
  try {
    const limit = Math.min(200, Math.max(1, Number(req.query.limit ?? 50) || 50));
    const rows = await pool.query(
      `SELECT al.*, u.email AS actor_email
       FROM audit_logs al
       LEFT JOIN users u ON u.id = al.actor_user_id
       ORDER BY al.created_at DESC
       LIMIT $1`,
      [limit],
    );
    sendSuccess(res, rows.rows);
  } catch (err) {
    next(err);
  }
});

adminRouter.get('/email-outbox', requireAuth, requireRoles('subscription_support'), async (_req, res, next) => {
  try {
    const rows = await pool.query('SELECT * FROM email_outbox ORDER BY created_at DESC LIMIT 50');
    sendSuccess(res, rows.rows);
  } catch (err) {
    next(err);
  }
});

adminRouter.get('/metrics-json', requireAuth, requireRoles('media_ops'), async (_req, res) => {
  sendSuccess(res, metrics.snapshot());
});
