import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../../db/pool.js';
import { requireAuth } from '../../middleware/auth.js';
import { validateBody } from '../../middleware/validate.js';
import { sendSuccess } from '../../utils/http.js';

export const watchHistoryRouter = Router();

const UpsertProgressSchema = z.object({
  contentId: z.string().uuid(),
  positionSeconds: z.number().int().min(0).max(86400),
  durationSeconds: z.number().int().positive().max(86400),
});

watchHistoryRouter.get('/', requireAuth, async (_req, res, next) => {
  try {
    const user = res.locals.user!;
    const rows = await pool.query(
      `SELECT vp.content_id, vp.position_seconds, vp.duration_seconds, vp.completed,
              vp.completion_pct, vp.updated_at,
              ct.slug, ct.title, ct.poster_url, ct.backdrop_url, ct.content_type,
              ct.required_plan_code, ct.release_year, ct.maturity_rating
       FROM viewing_progress vp
       JOIN content_titles ct ON ct.id = vp.content_id
       WHERE vp.user_id = $1
       ORDER BY vp.updated_at DESC
       LIMIT 50`,
      [user.id],
    );
    sendSuccess(res, rows.rows);
  } catch (err) {
    next(err);
  }
});

watchHistoryRouter.put('/', requireAuth, validateBody(UpsertProgressSchema), async (req, res, next) => {
  try {
    const user = res.locals.user!;
    const { contentId, positionSeconds, durationSeconds } = req.body;
    const clampedPos = Math.min(positionSeconds, durationSeconds);
    const completed = clampedPos >= Math.floor(durationSeconds * 0.9);
    const up = await pool.query(
      `INSERT INTO viewing_progress (user_id, content_id, position_seconds, duration_seconds, completed, updated_at)
       VALUES ($1, $2, $3, $4, $5, NOW())
       ON CONFLICT (user_id, content_id) DO UPDATE SET
         position_seconds = EXCLUDED.position_seconds,
         duration_seconds = EXCLUDED.duration_seconds,
         completed = viewing_progress.completed OR EXCLUDED.completed,
         updated_at = NOW()
       RETURNING content_id, position_seconds, duration_seconds, completed, completion_pct, updated_at`,
      [user.id, contentId, clampedPos, durationSeconds, completed],
    );
    sendSuccess(res, up.rows[0]);
  } catch (err) {
    next(err);
  }
});
