import { Router } from 'express';
import { z } from 'zod';
import { pool, withTransaction } from '../../db/pool.js';
import { requireAuth, requireRoles } from '../../middleware/auth.js';
import { validateBody } from '../../middleware/validate.js';
import { env } from '../../config/env.js';
import { Errors } from '../../utils/errors.js';
import { sendSuccess } from '../../utils/http.js';
import { generateUuid } from '../../utils/crypto.js';
import { createPresignedUpload } from '../../integrations/storage.js';
import { dispatchMediaJob } from '../../integrations/transcoder.js';
import { recordAudit } from '../../utils/audit.js';

export const assetsRouter = Router();

const allowedMimeSet = new Set(
  env.ALLOWED_VIDEO_MIME_TYPES.split(',').map((s) => s.trim().toLowerCase()),
);

const InitUploadSchema = z.object({
  contentId: z.string().uuid(),
  originalFilename: z.string().min(1).max(255),
  mimeType: z.string().min(3).max(120),
  fileSizeBytes: z.number().int().positive(),
  checksumSha256: z.string().regex(/^[a-fA-F0-9]{64}$/).optional(),
  idempotencyKey: z.string().min(6).max(120),
});

const CompleteUploadSchema = z.object({
  checksumSha256: z.string().regex(/^[a-fA-F0-9]{64}$/).optional(),
  durationSeconds: z.number().int().positive().max(86400).optional(),
  simulateFailure: z.boolean().optional(),
});

assetsRouter.get('/', requireAuth, requireRoles('content_editor', 'media_ops'), async (_req, res, next) => {
  try {
    const result = await pool.query(
      `SELECT ma.*, ct.title AS content_title, ct.slug AS content_slug
       FROM media_assets ma
       JOIN content_titles ct ON ct.id = ma.content_id
       ORDER BY ma.created_at DESC
       LIMIT 100`,
    );
    sendSuccess(res, result.rows);
  } catch (err) {
    next(err);
  }
});

assetsRouter.get('/uploads', requireAuth, requireRoles('content_editor', 'media_ops'), async (_req, res, next) => {
  try {
    const result = await pool.query(
      `SELECT u.*, ct.title AS content_title
       FROM uploads u
       JOIN media_assets ma ON ma.id = u.asset_id
       JOIN content_titles ct ON ct.id = ma.content_id
       ORDER BY u.created_at DESC
       LIMIT 100`,
    );
    sendSuccess(res, result.rows);
  } catch (err) {
    next(err);
  }
});

assetsRouter.get('/:assetId/thumbnails', requireAuth, async (req, res, next) => {
  try {
    const result = await pool.query(
      'SELECT * FROM thumbnails WHERE asset_id = $1 ORDER BY is_primary DESC, created_at DESC',
      [req.params.assetId],
    );
    sendSuccess(res, result.rows);
  } catch (err) {
    next(err);
  }
});

assetsRouter.post('/:assetId/thumbnails', requireAuth, requireRoles('content_editor', 'media_ops'), async (req, res, next) => {
  try {
    const { assetId } = req.params;
    const assetRes = await pool.query(
      `SELECT ma.*, ct.title AS content_title FROM media_assets ma
       JOIN content_titles ct ON ct.id = ma.content_id
       WHERE ma.id = $1`,
      [assetId],
    );
    const asset = assetRes.rows[0];
    if (!asset) throw Errors.notFound('ASSET_NOT_FOUND', 'Media asset not found');
    const dispatch = await dispatchMediaJob({
      jobId: generateUuid(),
      assetId: asset.id,
      storageKey: asset.storage_key,
      mimeType: asset.mime_type,
      fileSizeBytes: Number(asset.file_size_bytes),
      idempotencyKey: `thumb-${asset.id}-${Math.floor(Date.now() / 1000)}`,
      profiles: ['480p'],
    });
    sendSuccess(res, { assetId, dispatch }, 201);
  } catch (err) {
    next(err);
  }
});

assetsRouter.post(
  '/uploads/initiate',
  requireAuth,
  requireRoles('content_editor', 'media_ops'),
  validateBody(InitUploadSchema),
  async (req, res, next) => {
    try {
      const user = res.locals.user!;
      const { contentId, originalFilename, mimeType, fileSizeBytes, checksumSha256, idempotencyKey } = req.body;

      if (!allowedMimeSet.has(mimeType.toLowerCase())) {
        throw Errors.badRequest(
          'UNSUPPORTED_MIME_TYPE',
          `MIME type ${mimeType} is not permitted. Allowed: ${[...allowedMimeSet].join(', ')}`,
        );
      }
      if (fileSizeBytes > env.MAX_UPLOAD_BYTES) {
        throw Errors.badRequest(
          'FILE_TOO_LARGE',
          `File exceeds maximum upload limit of ${env.MAX_UPLOAD_BYTES} bytes`,
        );
      }
      if (originalFilename.includes('..') || /[\/\\]/.test(originalFilename)) {
        throw Errors.badRequest('INVALID_FILENAME', 'Filename must not contain path separators or traversal sequences');
      }

      const existing = await pool.query(
        'SELECT * FROM media_assets WHERE upload_idempotency_key = $1 LIMIT 1',
        [idempotencyKey],
      );
      if (existing.rows[0]) {
        const asset = existing.rows[0];
        const upload = createPresignedUpload(asset.storage_key, asset.mime_type);
        sendSuccess(res, { asset, upload, idempotentReplay: true }, 200);
        return;
      }

      const titleCheck = await pool.query('SELECT id, slug FROM content_titles WHERE id = $1', [contentId]);
      if (titleCheck.rowCount === 0) {
        throw Errors.notFound('TITLE_NOT_FOUND', 'Target content title does not exist');
      }

      const ext = originalFilename.split('.').pop()?.replace(/[^a-zA-Z0-9]/g, '').toLowerCase() || 'mp4';
      const storageKey = `assets/${titleCheck.rows[0].slug}/${generateUuid()}.${ext}`;

      const insertRes = await pool.query(
        `INSERT INTO media_assets (
           content_id, storage_key, original_filename, mime_type, file_size_bytes,
           checksum_sha256, status, uploaded_by, upload_idempotency_key
         ) VALUES ($1, $2, $3, $4, $5, $6, 'pending_upload', $7, $8)
         RETURNING *`,
        [contentId, storageKey, originalFilename, mimeType, fileSizeBytes, checksumSha256 ?? null, user.id, idempotencyKey],
      );

      const asset = insertRes.rows[0];
      const upload = createPresignedUpload(storageKey, mimeType);

      await pool.query(
        `INSERT INTO uploads (
           asset_id, user_id, storage_key, original_filename, mime_type,
           expected_size_bytes, presigned_expires_at, status, idempotency_key
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, 'initiated', $8)
         ON CONFLICT (idempotency_key) DO NOTHING`,
        [asset.id, user.id, storageKey, originalFilename, mimeType, fileSizeBytes, upload.expiresAt, idempotencyKey],
      );

      await recordAudit(pool, {
        actorUserId: user.id,
        actorRole: user.role,
        action: 'asset.upload_initiated',
        resourceType: 'media_asset',
        resourceId: asset.id,
        requestId: res.locals.requestId,
        outcome: 'succeeded',
      });

      sendSuccess(res, { asset, upload }, 201);
    } catch (err) {
      next(err);
    }
  },
);

assetsRouter.post(
  '/:assetId/complete',
  requireAuth,
  requireRoles('content_editor', 'media_ops'),
  validateBody(CompleteUploadSchema),
  async (req, res, next) => {
    try {
      const user = res.locals.user!;
      const { assetId } = req.params;
      const { checksumSha256, durationSeconds, simulateFailure } = req.body;

      if (simulateFailure) {
        await pool.query(
          "UPDATE media_assets SET status = 'failed' WHERE id = $1 AND status IN ('pending_upload', 'uploaded')",
          [assetId],
        );
        await pool.query(
          "UPDATE uploads SET status = 'failed', error_message = 'Upload checksum verification failed (simulated)' WHERE asset_id = $1",
          [assetId],
        );
        throw Errors.badRequest('UPLOAD_INTEGRITY_FAILED', 'Upload checksum verification failed (simulated failure)');
      }

      const outcome = await withTransaction(async (client) => {
        const assetRes = await client.query('SELECT * FROM media_assets WHERE id = $1 FOR UPDATE', [assetId]);
        const asset = assetRes.rows[0];
        if (!asset) throw Errors.notFound('ASSET_NOT_FOUND', 'Media asset not found');

        const updatedRes = await client.query(
          `UPDATE media_assets SET
             status = 'processing',
             checksum_sha256 = COALESCE($2, checksum_sha256),
             duration_seconds = COALESCE($3, duration_seconds)
           WHERE id = $1
           RETURNING *`,
          [assetId, checksumSha256 ?? null, durationSeconds ?? null],
        );
        await client.query(
          `UPDATE uploads SET status = 'verified', checksum_sha256 = COALESCE($2, checksum_sha256), completed_at = NOW()
           WHERE asset_id = $1`,
          [assetId, checksumSha256 ?? null],
        );

        const idempotencyKey = `job-full-${assetId}`;
        const jobRes = await client.query(
          `INSERT INTO processing_jobs (asset_id, job_type, status, idempotency_key, payload, created_by)
           VALUES ($1, 'full_pipeline', 'queued', $2, $3::jsonb, $4)
           ON CONFLICT (idempotency_key) DO UPDATE SET updated_at = NOW()
           RETURNING *`,
          [
            assetId,
            idempotencyKey,
            JSON.stringify({ storageKey: asset.storage_key, mimeType: asset.mime_type, profiles: ['480p', '720p', '1080p', 'hls_master'] }),
            user.id,
          ],
        );

        return { asset: updatedRes.rows[0], job: jobRes.rows[0] };
      });

      const dispatch = await dispatchMediaJob({
        jobId: outcome.job.id,
        assetId: outcome.asset.id,
        storageKey: outcome.asset.storage_key,
        mimeType: outcome.asset.mime_type,
        fileSizeBytes: Number(outcome.asset.file_size_bytes),
        idempotencyKey: outcome.job.idempotency_key,
      });

      if (dispatch.accepted && dispatch.status === 'succeeded') {
        await withTransaction(async (client) => {
          await client.query(
            `UPDATE processing_jobs SET status = 'succeeded', result = $2::jsonb, completed_at = NOW(), attempts = attempts + 1
             WHERE id = $1`,
            [outcome.job.id, JSON.stringify(dispatch)],
          );
          await client.query("UPDATE media_assets SET status = 'ready' WHERE id = $1", [outcome.asset.id]);
          if (dispatch.renditions) {
            for (const r of dispatch.renditions) {
              await client.query(
                `INSERT INTO asset_renditions (asset_id, profile, storage_key, format, bitrate_kbps, width, height, file_size_bytes, status)
                 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'ready')
                 ON CONFLICT (asset_id, profile) DO NOTHING`,
                [outcome.asset.id, r.profile, r.storage_key, r.format, r.bitrate_kbps, r.width, r.height, r.file_size_bytes],
              );
            }
          }
        });
      }

      sendSuccess(res, { asset: outcome.asset, job: outcome.job, dispatch });
    } catch (err) {
      next(err);
    }
  },
);
