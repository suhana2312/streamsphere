import { Router } from 'express';
import { z } from 'zod';
import { pool, withTransaction } from '../../db/pool.js';
import { requireAuth } from '../../middleware/auth.js';
import { validateBody } from '../../middleware/validate.js';
import { Errors } from '../../utils/errors.js';
import { sendSuccess } from '../../utils/http.js';

export const playlistsRouter = Router();

const CreatePlaylistSchema = z.object({
  name: z.string().min(1).max(120),
  description: z.string().max(500).default(''),
  isPublic: z.boolean().default(false),
});

const AddItemSchema = z.object({
  contentId: z.string().uuid(),
});

playlistsRouter.get('/', requireAuth, async (_req, res, next) => {
  try {
    const user = res.locals.user!;
    const rows = await pool.query(
      `SELECT p.*,
              COALESCE(
                (SELECT json_agg(json_build_object(
                  'content_id', ct.id, 'slug', ct.slug, 'title', ct.title,
                  'poster_url', ct.poster_url, 'duration_seconds', ct.duration_seconds,
                  'required_plan_code', ct.required_plan_code, 'position', pi.position
                ) ORDER BY pi.position ASC)
                 FROM playlist_items pi JOIN content_titles ct ON ct.id = pi.content_id
                 WHERE pi.playlist_id = p.id), '[]'::json
              ) AS items
       FROM playlists p
       WHERE p.user_id = $1
       ORDER BY p.updated_at DESC`,
      [user.id],
    );
    sendSuccess(res, rows.rows);
  } catch (err) {
    next(err);
  }
});

playlistsRouter.post('/', requireAuth, validateBody(CreatePlaylistSchema), async (req, res, next) => {
  try {
    const user = res.locals.user!;
    const { name, description, isPublic } = req.body;
    const inserted = await pool.query(
      `INSERT INTO playlists (user_id, name, description, is_public)
       VALUES ($1, $2, $3, $4) RETURNING *`,
      [user.id, name, description, isPublic],
    );
    sendSuccess(res, { ...inserted.rows[0], items: [] }, 201);
  } catch (err) {
    next(err);
  }
});

playlistsRouter.patch('/:id', requireAuth, validateBody(CreatePlaylistSchema.partial()), async (req, res, next) => {
  try {
    const user = res.locals.user!;
    const updated = await pool.query(
      `UPDATE playlists SET
         name = COALESCE($3, name),
         description = COALESCE($4, description),
         is_public = COALESCE($5, is_public)
       WHERE id = $1 AND user_id = $2
       RETURNING *`,
      [req.params.id, user.id, req.body.name ?? null, req.body.description ?? null, req.body.isPublic ?? null],
    );
    if (updated.rowCount === 0) throw Errors.notFound('PLAYLIST_NOT_FOUND', 'Playlist not found or access denied');
    sendSuccess(res, updated.rows[0]);
  } catch (err) {
    next(err);
  }
});

playlistsRouter.delete('/:id', requireAuth, async (req, res, next) => {
  try {
    const user = res.locals.user!;
    const deleted = await pool.query('DELETE FROM playlists WHERE id = $1 AND user_id = $2 RETURNING id', [req.params.id, user.id]);
    if (deleted.rowCount === 0) throw Errors.notFound('PLAYLIST_NOT_FOUND', 'Playlist not found or access denied');
    sendSuccess(res, { deleted: true, id: req.params.id });
  } catch (err) {
    next(err);
  }
});

playlistsRouter.post('/:id/items', requireAuth, validateBody(AddItemSchema), async (req, res, next) => {
  try {
    const user = res.locals.user!;
    const playlistId = req.params.id;
    const { contentId } = req.body;

    const item = await withTransaction(async (client) => {
      const own = await client.query('SELECT id FROM playlists WHERE id = $1 AND user_id = $2 FOR UPDATE', [playlistId, user.id]);
      if (own.rowCount === 0) throw Errors.notFound('PLAYLIST_NOT_FOUND', 'Playlist not found or access denied');

      const maxPos = await client.query<{ next_pos: number }>(
        'SELECT COALESCE(MAX(position), -1) + 1 AS next_pos FROM playlist_items WHERE playlist_id = $1',
        [playlistId],
      );
      const resItem = await client.query(
        `INSERT INTO playlist_items (playlist_id, content_id, position)
         VALUES ($1, $2, $3)
         ON CONFLICT (playlist_id, content_id) DO UPDATE SET added_at = NOW()
         RETURNING *`,
        [playlistId, contentId, maxPos.rows[0].next_pos],
      );
      await client.query('UPDATE playlists SET updated_at = NOW() WHERE id = $1', [playlistId]);
      return resItem.rows[0];
    });
    sendSuccess(res, item, 201);
  } catch (err) {
    next(err);
  }
});

playlistsRouter.delete('/:id/items/:contentId', requireAuth, async (req, res, next) => {
  try {
    const user = res.locals.user!;
    const own = await pool.query('SELECT id FROM playlists WHERE id = $1 AND user_id = $2', [req.params.id, user.id]);
    if (own.rowCount === 0) throw Errors.notFound('PLAYLIST_NOT_FOUND', 'Playlist not found or access denied');
    await pool.query('DELETE FROM playlist_items WHERE playlist_id = $1 AND content_id = $2', [req.params.id, req.params.contentId]);
    sendSuccess(res, { removed: true });
  } catch (err) {
    next(err);
  }
});

const ReorderSchema = z.object({
  contentIds: z.array(z.string().uuid()).min(1).max(200),
});

playlistsRouter.post('/:id/reorder', requireAuth, validateBody(ReorderSchema), async (req, res, next) => {
  try {
    const user = res.locals.user!;
    const playlistId = req.params.id;
    const { contentIds } = req.body as { contentIds: string[] };

    await withTransaction(async (client) => {
      const own = await client.query('SELECT id FROM playlists WHERE id = $1 AND user_id = $2 FOR UPDATE', [playlistId, user.id]);
      if (own.rowCount === 0) throw Errors.notFound('PLAYLIST_NOT_FOUND', 'Playlist not found or access denied');
      for (let i = 0; i < contentIds.length; i++) {
        await client.query(
          'UPDATE playlist_items SET position = $3 WHERE playlist_id = $1 AND content_id = $2',
          [playlistId, contentIds[i], i],
        );
      }
      await client.query('UPDATE playlists SET updated_at = NOW() WHERE id = $1', [playlistId]);
    });

    sendSuccess(res, { reordered: true, playlistId });
  } catch (err) {
    next(err);
  }
});
