import { Router } from 'express';
import { z } from 'zod';
import { pool, withTransaction } from '../../db/pool.js';
import { requireAuth, requireRoles } from '../../middleware/auth.js';
import { validateBody } from '../../middleware/validate.js';
import { verifyWebhookSignature } from '../../integrations/payments.js';
import { dispatchMediaJob } from '../../integrations/transcoder.js';
import { Errors } from '../../utils/errors.js';
import { sendSuccess } from '../../utils/http.js';
import { recordAudit } from '../../utils/audit.js';
import { metrics } from '../../utils/metrics.js';

export const jobsRouter = Router();

const CreateJobSchema = z.object({
  assetId: z.string().uuid(),
  jobType: z.enum(['validate', 'metadata_extract', 'thumbnail', 'transcode', 'full_pipeline']).default('full_pipeline'),
  idempotencyKey: z.string().min(6).max(140),
  profiles: z.array(z.enum(['480p', '720p', '1080p', '4k', 'hls_master'])).optional(),
});

jobsRouter.get('/', requireAuth, requireRoles('media_ops', 'content_editor'), async (req, res, next) => {
  try {
    const status = typeof req.query.status === 'string' ? req.query.status : undefined;
    const params: unknown[] = [];
    let where = '';
    if (status && ['queued', 'running', 'succeeded', 'failed', 'dead_letter', 'canceled'].includes(status)) {
      params.push(status);
      where = `WHERE pj.status = $1`;
    }
    const result = await pool.query(
      `SELECT pj.*, ma.original_filename, ma.storage_key, ct.title AS content_title
       FROM processing_jobs pj
       JOIN media_assets ma ON ma.id = pj.asset_id
       JOIN content_titles ct ON ct.id = ma.content_id
       ${where}
       ORDER BY pj.created_at DESC
       LIMIT 100`,
      params,
    );
    sendSuccess(res, result.rows);
  } catch (err) {
    next(err);
  }
});

jobsRouter.get('/:jobId', requireAuth, requireRoles('media_ops', 'content_editor'), async (req, res, next) => {
  try {
    const result = await pool.query(
      `SELECT pj.*, ma.original_filename, ma.storage_key, ct.title AS content_title
       FROM processing_jobs pj
       JOIN media_assets ma ON ma.id = pj.asset_id
       JOIN content_titles ct ON ct.id = ma.content_id
       WHERE pj.id = $1 LIMIT 1`,
      [req.params.jobId],
    );
    if (!result.rows[0]) throw Errors.notFound('JOB_NOT_FOUND', 'Processing job not found');
    sendSuccess(res, result.rows[0]);
  } catch (err) {
    next(err);
  }
});

jobsRouter.post(
  '/',
  requireAuth,
  requireRoles('media_ops', 'content_editor'),
  validateBody(CreateJobSchema),
  async (req, res, next) => {
    try {
      const user = res.locals.user!;
      const { assetId, jobType, idempotencyKey, profiles } = req.body;

      // Idempotent job creation: duplicate requests return existing job without re-enqueueing
      const existing = await pool.query(
        'SELECT * FROM processing_jobs WHERE idempotency_key = $1 LIMIT 1',
        [idempotencyKey],
      );
      if (existing.rows[0]) {
        metrics.inc('streamsphere_job_idempotent_replays_total');
        sendSuccess(res, { job: existing.rows[0], idempotentReplay: true }, 200);
        return;
      }

      const assetRes = await pool.query('SELECT * FROM media_assets WHERE id = $1', [assetId]);
      const asset = assetRes.rows[0];
      if (!asset) throw Errors.notFound('ASSET_NOT_FOUND', 'Media asset not found');

      const insertRes = await pool.query(
        `INSERT INTO processing_jobs (asset_id, job_type, status, idempotency_key, payload, created_by)
         VALUES ($1, $2, 'queued', $3, $4::jsonb, $5)
         ON CONFLICT (idempotency_key) DO NOTHING
         RETURNING *`,
        [assetId, jobType, idempotencyKey, JSON.stringify({ profiles: profiles ?? ['480p', '720p', '1080p', 'hls_master'] }), user.id],
      );

      if (insertRes.rowCount === 0) {
        const retryRead = await pool.query('SELECT * FROM processing_jobs WHERE idempotency_key = $1', [idempotencyKey]);
        sendSuccess(res, { job: retryRead.rows[0], idempotentReplay: true }, 200);
        return;
      }

      const job = insertRes.rows[0];
      const dispatch = await dispatchMediaJob({
        jobId: job.id,
        assetId: asset.id,
        storageKey: asset.storage_key,
        mimeType: asset.mime_type,
        fileSizeBytes: Number(asset.file_size_bytes),
        idempotencyKey,
        profiles,
      });

      await recordAudit(pool, {
        actorUserId: user.id,
        actorRole: user.role,
        action: 'job.created',
        resourceType: 'processing_job',
        resourceId: job.id,
        requestId: res.locals.requestId,
        outcome: 'succeeded',
        details: { jobType, idempotencyKey, accepted: dispatch.accepted },
      });

      sendSuccess(res, { job, dispatch, idempotentReplay: false }, 201);
    } catch (err) {
      next(err);
    }
  },
);

jobsRouter.post('/:jobId/retry', requireAuth, requireRoles('media_ops'), async (req, res, next) => {
  try {
    const user = res.locals.user!;
    const { jobId } = req.params;

    const job = await withTransaction(async (client) => {
      const resJob = await client.query('SELECT * FROM processing_jobs WHERE id = $1 FOR UPDATE', [jobId]);
      const current = resJob.rows[0];
      if (!current) throw Errors.notFound('JOB_NOT_FOUND', 'Processing job not found');
      if (!['failed', 'dead_letter'].includes(current.status)) {
        throw Errors.conflict('INVALID_JOB_STATE', `Only failed or dead_letter jobs can be retried (current: ${current.status})`);
      }
      const nextAttempts = Number(current.attempts) + 1;
      const up = await client.query(
        `UPDATE processing_jobs SET status = 'queued', error_code = NULL, error_message = NULL,
                next_retry_at = NULL, attempts = $2
         WHERE id = $1 RETURNING *`,
        [jobId, nextAttempts],
      );
      await recordAudit(client, {
        actorUserId: user.id,
        actorRole: user.role,
        action: 'job.manual_retry',
        resourceType: 'processing_job',
        resourceId: jobId,
        requestId: res.locals.requestId,
        outcome: 'succeeded',
        details: { attempts: nextAttempts },
      });
      return up.rows[0];
    });

    sendSuccess(res, { job });
  } catch (err) {
    next(err);
  }
});

// Internal webhook callback from Python worker (HMAC signature + replay window + idempotency)
jobsRouter.post('/webhook/callback', async (req, res, next) => {
  try {
    const rawBody = (req as { rawBody?: string }).rawBody ?? JSON.stringify(req.body);
    const sigCheck = verifyWebhookSignature(
      rawBody,
      req.header('x-webhook-timestamp'),
      req.header('x-webhook-signature'),
    );
    if (!sigCheck.ok) {
      throw Errors.unauthorized('INVALID_WEBHOOK_SIGNATURE', `Webhook rejected: ${sigCheck.reason}`);
    }

    const schema = z.object({
      event_id: z.string().min(4),
      job_id: z.string().uuid(),
      status: z.enum(['running', 'succeeded', 'failed']),
      error_code: z.string().optional(),
      error_message: z.string().optional(),
      result: z.record(z.unknown()).optional(),
    });
    const parsed = schema.parse(req.body);

    const outcome = await withTransaction(async (client) => {
      const dedup = await client.query(
        `INSERT INTO webhook_events (provider, event_id, event_type, payload)
         VALUES ('media-python', $1, $2, $3::jsonb)
         ON CONFLICT (provider, event_id) DO NOTHING
         RETURNING id`,
        [parsed.event_id, `job.${parsed.status}`, JSON.stringify(parsed)],
      );
      if (dedup.rowCount === 0) {
        return { duplicate: true };
      }

      const jobRes = await client.query('SELECT * FROM processing_jobs WHERE id = $1 FOR UPDATE', [parsed.job_id]);
      const job = jobRes.rows[0];
      if (!job) throw Errors.notFound('JOB_NOT_FOUND', 'Processing job not found');

      let nextStatus: string = parsed.status;
      if (parsed.status === 'failed' && Number(job.attempts) + 1 >= Number(job.max_attempts)) {
        nextStatus = 'dead_letter';
      }

      await client.query(
        `UPDATE processing_jobs SET
           status = $2,
           error_code = $3,
           error_message = $4,
           result = COALESCE($5::jsonb, result),
           attempts = CASE WHEN $2 IN ('failed', 'dead_letter', 'succeeded') THEN attempts + 1 ELSE attempts END,
           completed_at = CASE WHEN $2 IN ('succeeded', 'dead_letter') THEN NOW() ELSE completed_at END
         WHERE id = $1`,
        [parsed.job_id, nextStatus, parsed.error_code ?? null, parsed.error_message ?? null, parsed.result ? JSON.stringify(parsed.result) : null],
      );

      if (nextStatus === 'succeeded') {
        await client.query("UPDATE media_assets SET status = 'ready' WHERE id = $1", [job.asset_id]);
      } else if (nextStatus === 'dead_letter') {
        await client.query("UPDATE media_assets SET status = 'failed' WHERE id = $1", [job.asset_id]);
      }

      return { duplicate: false, nextStatus };
    });

    sendSuccess(res, outcome);
  } catch (err) {
    next(err);
  }
});
