import { Router } from 'express';
import { z } from 'zod';
import { pool, withTransaction } from '../../db/pool.js';
import { optionalAuth, requireAuth, requireRoles } from '../../middleware/auth.js';
import { validateBody } from '../../middleware/validate.js';
import { Errors } from '../../utils/errors.js';
import { sendSuccess, parsePagination, buildPaginationMeta } from '../../utils/http.js';
import { recordAudit } from '../../utils/audit.js';
import { cache } from '../../integrations/redis.js';

export const catalogRouter = Router();

const CreateTitleSchema = z.object({
  slug: z.string().min(2).max(120).regex(/^[a-z0-9-]+$/),
  title: z.string().min(1).max(200),
  synopsis: z.string().min(10).max(4000),
  contentType: z.enum(['movie', 'series', 'episode', 'documentary', 'short']).default('movie'),
  releaseYear: z.number().int().min(1900).max(2100),
  durationSeconds: z.number().int().positive().max(86400),
  maturityRating: z.enum(['G', 'PG', 'PG-13', 'R', 'TV-MA']).default('PG-13'),
  language: z.string().min(2).max(10).default('en'),
  requiredPlanCode: z.enum(['free', 'basic', 'premium']).default('free'),
  featured: z.boolean().default(false),
  castMembers: z.array(z.string().max(100)).max(30).default([]),
  tags: z.array(z.string().max(50)).max(30).default([]),
  categorySlugs: z.array(z.string().max(80)).max(10).default([]),
  posterUrl: z.string().url().optional(),
  backdropUrl: z.string().url().optional(),
  changeSummary: z.string().max(300).optional(),
});

const UpdateTitleSchema = CreateTitleSchema.partial().extend({
  status: z.enum(['draft', 'in_review', 'published', 'archived']).optional(),
});

catalogRouter.get('/categories', async (_req, res, next) => {
  try {
    const cached = await cache.get('catalog:categories');
    if (cached) {
      sendSuccess(res, JSON.parse(cached), 200, { cached: true });
      return;
    }
    const result = await pool.query(
      'SELECT id, slug, name, description, sort_order FROM categories ORDER BY sort_order ASC, name ASC',
    );
    await cache.set('catalog:categories', JSON.stringify(result.rows), 120);
    sendSuccess(res, result.rows);
  } catch (err) {
    next(err);
  }
});

catalogRouter.get('/languages', async (_req, res, next) => {
  try {
    const result = await pool.query<{ language: string }>(
      "SELECT DISTINCT language FROM content_titles WHERE status = 'published' ORDER BY language ASC",
    );
    sendSuccess(res, result.rows.map((r) => r.language));
  } catch (err) {
    next(err);
  }
});

catalogRouter.get('/', optionalAuth, async (req, res, next) => {
  try {
    const user = res.locals.user;
    const isStaff = user && ['content_editor', 'media_ops', 'admin'].includes(user.role);
    const { page, limit, offset } = parsePagination(req.query as Record<string, unknown>);
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const category = typeof req.query.category === 'string' ? req.query.category.trim() : '';
    const contentType = typeof req.query.type === 'string' ? req.query.type.trim() : '';
    const plan = typeof req.query.plan === 'string' ? req.query.plan.trim() : '';
    const language = typeof req.query.language === 'string' ? req.query.language.trim().toLowerCase() : '';
    const sort = typeof req.query.sort === 'string' ? req.query.sort.trim() : 'newest';
    const statusFilter = typeof req.query.status === 'string' ? req.query.status.trim() : '';
    const featured = req.query.featured === 'true';

    const params: unknown[] = [];
    const conditions: string[] = [];

    if (!isStaff) {
      conditions.push("ct.status = 'published'");
    } else if (statusFilter && ['draft', 'in_review', 'published', 'archived'].includes(statusFilter)) {
      params.push(statusFilter);
      conditions.push(`ct.status = $${params.length}`);
    }

    if (q) {
      params.push(`%${q}%`);
      const likeIdx = params.length;
      params.push(q.toLowerCase());
      const tagIdx = params.length;
      conditions.push(`(ct.title ILIKE $${likeIdx} OR ct.synopsis ILIKE $${likeIdx} OR $${tagIdx}::text = ANY(ct.tags))`);
    }
    if (contentType && ['movie', 'series', 'episode', 'documentary', 'short'].includes(contentType)) {
      params.push(contentType);
      conditions.push(`ct.content_type = $${params.length}`);
    }
    if (plan && ['free', 'basic', 'premium'].includes(plan)) {
      params.push(plan);
      conditions.push(`ct.required_plan_code = $${params.length}`);
    }
    if (language && /^[a-z]{2,10}(-[a-z0-9]{2,10})?$/.test(language)) {
      params.push(language);
      conditions.push(`LOWER(ct.language) = $${params.length}`);
    }
    if (featured) {
      conditions.push('ct.featured = TRUE');
    }
    if (category) {
      params.push(category);
      conditions.push(`EXISTS (
        SELECT 1 FROM content_categories cc
        JOIN categories c ON c.id = cc.category_id
        WHERE cc.content_id = ct.id AND c.slug = $${params.length}
      )`);
    }

    const orderBy =
      sort === 'title'
        ? 'ct.title ASC'
        : sort === 'oldest'
          ? 'ct.release_year ASC, ct.title ASC'
          : sort === 'duration'
            ? 'ct.duration_seconds DESC'
            : 'ct.featured DESC, ct.published_at DESC NULLS LAST, ct.created_at DESC';

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const countRes = await pool.query<{ total: string }>(
      `SELECT COUNT(*)::text AS total FROM content_titles ct ${whereClause}`,
      params,
    );
    const total = Number(countRes.rows[0]?.total ?? 0);

    params.push(limit, offset);
    const listRes = await pool.query(
      `SELECT ct.id, ct.slug, ct.title, ct.synopsis, ct.content_type, ct.release_year,
              ct.duration_seconds, ct.maturity_rating, ct.language, ct.required_plan_code,
              ct.status, ct.featured, ct.cast_members, ct.tags, ct.poster_url, ct.backdrop_url,
              ct.published_at, ct.metadata_version, ct.updated_at,
              COALESCE(
                (SELECT json_agg(json_build_object('slug', c.slug, 'name', c.name))
                 FROM content_categories cc JOIN categories c ON c.id = cc.category_id
                 WHERE cc.content_id = ct.id), '[]'::json
              ) AS categories
       FROM content_titles ct
       ${whereClause}
       ORDER BY ${orderBy}
       LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params,
    );

    sendSuccess(res, listRes.rows, 200, { pagination: buildPaginationMeta(page, limit, total) });
  } catch (err) {
    next(err);
  }
});

catalogRouter.get('/:idOrSlug', optionalAuth, async (req, res, next) => {
  try {
    const user = res.locals.user;
    const isStaff = user && ['content_editor', 'media_ops', 'admin'].includes(user.role);
    const { idOrSlug } = req.params;
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(idOrSlug);

    const resTitle = await pool.query(
      `SELECT ct.*,
              COALESCE(
                (SELECT json_agg(json_build_object('id', c.id, 'slug', c.slug, 'name', c.name))
                 FROM content_categories cc JOIN categories c ON c.id = cc.category_id
                 WHERE cc.content_id = ct.id), '[]'::json
              ) AS categories,
              COALESCE(
                (SELECT json_agg(json_build_object(
                  'id', ma.id, 'status', ma.status, 'mime_type', ma.mime_type,
                  'duration_seconds', ma.duration_seconds, 'width', ma.width, 'height', ma.height,
                  'renditions', COALESCE((SELECT json_agg(json_build_object(
                    'profile', ar.profile, 'format', ar.format, 'bitrate_kbps', ar.bitrate_kbps,
                    'width', ar.width, 'height', ar.height, 'status', ar.status
                  )) FROM asset_renditions ar WHERE ar.asset_id = ma.id), '[]'::json)
                )) FROM media_assets ma WHERE ma.content_id = ct.id AND ma.status <> 'deleted'), '[]'::json
              ) AS assets
       FROM content_titles ct
       WHERE ${isUuid ? 'ct.id = $1' : 'ct.slug = $1'}
       LIMIT 1`,
      [idOrSlug],
    );

    const title = resTitle.rows[0];
    if (!title || (!isStaff && title.status !== 'published')) {
      throw Errors.notFound('TITLE_NOT_FOUND', 'Content title not found');
    }

    let watchProgress = null;
    if (user) {
      const wp = await pool.query(
        'SELECT position_seconds, duration_seconds, completed, completion_pct, updated_at FROM viewing_progress WHERE user_id = $1 AND content_id = $2',
        [user.id, title.id],
      );
      watchProgress = wp.rows[0] ?? null;
    }

    sendSuccess(res, { ...title, watchProgress });
  } catch (err) {
    next(err);
  }
});

catalogRouter.post(
  '/',
  requireAuth,
  requireRoles('content_editor'),
  validateBody(CreateTitleSchema),
  async (req, res, next) => {
    try {
      const user = res.locals.user!;
      const body = req.body;

      const created = await withTransaction(async (client) => {
        const insertRes = await client.query(
          `INSERT INTO content_titles (
             slug, title, synopsis, content_type, release_year, duration_seconds,
             maturity_rating, language, required_plan_code, featured, cast_members, tags,
             poster_url, backdrop_url, status, metadata_version, created_by, updated_by
           ) VALUES (
             $1, $2, $3, $4, $5, $6,
             $7, $8, $9, $10, $11, $12,
             $13, $14, 'draft', 1, $15, $15
           ) RETURNING *`,
          [
            body.slug, body.title, body.synopsis, body.contentType, body.releaseYear,
            body.durationSeconds, body.maturityRating, body.language, body.requiredPlanCode,
            body.featured, body.castMembers, body.tags, body.posterUrl ?? null,
            body.backdropUrl ?? null, user.id,
          ],
        );
        const title = insertRes.rows[0];

        if (body.categorySlugs.length > 0) {
          await client.query(
            `INSERT INTO content_categories (content_id, category_id)
             SELECT $1, id FROM categories WHERE slug = ANY($2::text[])
             ON CONFLICT DO NOTHING`,
            [title.id, body.categorySlugs],
          );
        }

        await client.query(
          `INSERT INTO content_metadata_versions (content_id, version_number, snapshot, change_summary, changed_by)
           VALUES ($1, 1, $2::jsonb, $3, $4)`,
          [title.id, JSON.stringify(title), body.changeSummary ?? 'Initial metadata creation', user.id],
        );

        await recordAudit(client, {
          actorUserId: user.id,
          actorRole: user.role,
          action: 'catalog.create',
          resourceType: 'content_title',
          resourceId: title.id,
          requestId: res.locals.requestId,
          outcome: 'succeeded',
        });

        return title;
      });

      await cache.del('catalog:categories');
      sendSuccess(res, created, 201);
    } catch (err) {
      next(err);
    }
  },
);

catalogRouter.patch(
  '/:id',
  requireAuth,
  requireRoles('content_editor'),
  validateBody(UpdateTitleSchema),
  async (req, res, next) => {
    try {
      const user = res.locals.user!;
      const { id } = req.params;
      const body = req.body;

      const updated = await withTransaction(async (client) => {
        const existingRes = await client.query('SELECT * FROM content_titles WHERE id = $1 FOR UPDATE', [id]);
        if (existingRes.rowCount === 0) {
          throw Errors.notFound('TITLE_NOT_FOUND', 'Content title not found');
        }
        const existing = existingRes.rows[0];
        const nextVersion = Number(existing.metadata_version) + 1;
        const nextStatus = body.status ?? existing.status;
        const publishedAt =
          nextStatus === 'published' && !existing.published_at ? new Date().toISOString() : existing.published_at;

        const resUp = await client.query(
          `UPDATE content_titles SET
             title = COALESCE($2, title),
             synopsis = COALESCE($3, synopsis),
             content_type = COALESCE($4, content_type),
             release_year = COALESCE($5, release_year),
             duration_seconds = COALESCE($6, duration_seconds),
             maturity_rating = COALESCE($7, maturity_rating),
             language = COALESCE($8, language),
             required_plan_code = COALESCE($9, required_plan_code),
             featured = COALESCE($10, featured),
             cast_members = COALESCE($11, cast_members),
             tags = COALESCE($12, tags),
             poster_url = COALESCE($13, poster_url),
             backdrop_url = COALESCE($14, backdrop_url),
             status = $15,
             published_at = $16,
             metadata_version = $17,
             updated_by = $18
           WHERE id = $1
           RETURNING *`,
          [
            id, body.title ?? null, body.synopsis ?? null, body.contentType ?? null,
            body.releaseYear ?? null, body.durationSeconds ?? null, body.maturityRating ?? null,
            body.language ?? null, body.requiredPlanCode ?? null, body.featured ?? null,
            body.castMembers ?? null, body.tags ?? null, body.posterUrl ?? null,
            body.backdropUrl ?? null, nextStatus, publishedAt, nextVersion, user.id,
          ],
        );

        await client.query(
          `INSERT INTO content_metadata_versions (content_id, version_number, snapshot, change_summary, changed_by)
           VALUES ($1, $2, $3::jsonb, $4, $5)`,
          [id, nextVersion, JSON.stringify(resUp.rows[0]), body.changeSummary ?? `Updated to v${nextVersion}`, user.id],
        );

        await recordAudit(client, {
          actorUserId: user.id,
          actorRole: user.role,
          action: 'catalog.update',
          resourceType: 'content_title',
          resourceId: id,
          requestId: res.locals.requestId,
          outcome: 'succeeded',
          details: { version: nextVersion, status: nextStatus },
        });

        return resUp.rows[0];
      });

      sendSuccess(res, updated);
    } catch (err) {
      next(err);
    }
  },
);

catalogRouter.post('/:id/publish', requireAuth, requireRoles('content_editor'), async (req, res, next) => {
  try {
    const user = res.locals.user!;
    const { id } = req.params;
    const published = await withTransaction(async (client) => {
      const readyAsset = await client.query(
        "SELECT id FROM media_assets WHERE content_id = $1 AND status = 'ready' LIMIT 1",
        [id],
      );
      if (readyAsset.rowCount === 0) {
        throw Errors.conflict('ASSET_NOT_READY', 'Cannot publish title without at least one ready media asset');
      }
      const resUp = await client.query(
        `UPDATE content_titles SET status = 'published', published_at = COALESCE(published_at, NOW()), updated_by = $2
         WHERE id = $1 RETURNING *`,
        [id, user.id],
      );
      if (resUp.rowCount === 0) throw Errors.notFound('TITLE_NOT_FOUND', 'Content title not found');
      await recordAudit(client, {
        actorUserId: user.id,
        actorRole: user.role,
        action: 'catalog.publish',
        resourceType: 'content_title',
        resourceId: id,
        requestId: res.locals.requestId,
        outcome: 'succeeded',
      });
      return resUp.rows[0];
    });
    sendSuccess(res, published);
  } catch (err) {
    next(err);
  }
});

catalogRouter.get('/:id/versions', requireAuth, requireRoles('content_editor', 'media_ops'), async (req, res, next) => {
  try {
    const versions = await pool.query(
      `SELECT id, version_number, schema_version, change_summary, changed_by, created_at, snapshot
       FROM content_metadata_versions WHERE content_id = $1 ORDER BY version_number DESC`,
      [req.params.id],
    );
    sendSuccess(res, versions.rows);
  } catch (err) {
    next(err);
  }
});

catalogRouter.delete('/:id', requireAuth, requireRoles('content_editor'), async (req, res, next) => {
  try {
    const user = res.locals.user!;
    const archived = await pool.query(
      "UPDATE content_titles SET status = 'archived', updated_by = $2 WHERE id = $1 RETURNING id, slug, status",
      [req.params.id, user.id],
    );
    if (archived.rowCount === 0) throw Errors.notFound('TITLE_NOT_FOUND', 'Content title not found');
    await recordAudit(pool, {
      actorUserId: user.id,
      actorRole: user.role,
      action: 'catalog.archive',
      resourceType: 'content_title',
      resourceId: req.params.id,
      requestId: res.locals.requestId,
      outcome: 'succeeded',
    });
    sendSuccess(res, archived.rows[0]);
  } catch (err) {
    next(err);
  }
});
