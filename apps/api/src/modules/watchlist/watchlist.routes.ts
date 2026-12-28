import { Router } from 'express';
import { pool } from '../../db/pool.js';
import { requireAuth } from '../../middleware/auth.js';
import { Errors } from '../../utils/errors.js';
import { sendSuccess } from '../../utils/http.js';

export const watchlistRouter = Router();

watchlistRouter.get('/', requireAuth, async (_req, res, next) => {
  try {
    const user = res.locals.user!;
    const rows = await pool.query(
      `SELECT ct.id, ct.slug, ct.title, ct.synopsis, ct.content_type, ct.release_year,
              ct.duration_seconds, ct.maturity_rating, ct.language, ct.required_plan_code,
              ct.status, ct.featured, ct.poster_url, ct.backdrop_url, w.added_at
       FROM watchlist_items w
       JOIN content_titles ct ON ct.id = w.content_id
       WHERE w.user_id = $1 AND ct.status = 'published'
       ORDER BY w.added_at DESC`,
      [user.id],
    );
    sendSuccess(res, rows.rows);
  } catch (err) {
    next(err);
  }
});

watchlistRouter.post('/:contentId', requireAuth, async (req, res, next) => {
  try {
    const user = res.locals.user!;
    const { contentId } = req.params;
    const exists = await pool.query("SELECT id FROM content_titles WHERE id = $1 AND status = 'published'", [contentId]);
    if (exists.rowCount === 0) throw Errors.notFound('TITLE_NOT_FOUND', 'Content title not found');
    await pool.query(
      `INSERT INTO watchlist_items (user_id, content_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
      [user.id, contentId],
    );
    sendSuccess(res, { saved: true, contentId }, 201);
  } catch (err) {
    next(err);
  }
});

watchlistRouter.delete('/:contentId', requireAuth, async (req, res, next) => {
  try {
    const user = res.locals.user!;
    await pool.query('DELETE FROM watchlist_items WHERE user_id = $1 AND content_id = $2', [user.id, req.params.contentId]);
    sendSuccess(res, { removed: true, contentId: req.params.contentId });
  } catch (err) {
    next(err);
  }
});
