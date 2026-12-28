import { env } from '../config/env.js';
import { hmacSha256Hex } from '../utils/crypto.js';
import { logger } from '../utils/logger.js';

export interface MediaPipelineRequest {
  jobId: string;
  assetId: string;
  storageKey: string;
  mimeType: string;
  fileSizeBytes: number;
  idempotencyKey: string;
  profiles?: string[];
  callbackUrl?: string;
}

export interface MediaPipelineResponse {
  accepted: boolean;
  jobId: string;
  status: string;
  engine: string;
  metadata?: Record<string, unknown>;
  thumbnails?: Array<{ storage_key: string; width: number; height: number; timestamp_seconds: number }>;
  renditions?: Array<{ profile: string; storage_key: string; format: string; bitrate_kbps: number; width: number; height: number; file_size_bytes: number }>;
  degradedFallback?: boolean;
}

async function fetchWithTimeoutAndRetry(
  url: string,
  options: RequestInit,
  timeoutMs: number,
  maxRetries: number,
): Promise<Response> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(url, { ...options, signal: controller.signal });
      clearTimeout(timer);
      if (response.status >= 500 && attempt < maxRetries) {
        const backoffMs = 150 * 2 ** attempt + Math.floor(Math.random() * 50);
        await new Promise((r) => setTimeout(r, backoffMs));
        continue;
      }
      return response;
    } catch (err) {
      clearTimeout(timer);
      lastError = err;
      if (attempt < maxRetries) {
        const backoffMs = 150 * 2 ** attempt + Math.floor(Math.random() * 50);
        await new Promise((r) => setTimeout(r, backoffMs));
      }
    }
  }
  throw lastError instanceof Error ? lastError : new Error('Upstream request failed');
}

export async function dispatchMediaJob(req: MediaPipelineRequest): Promise<MediaPipelineResponse> {
  const body = JSON.stringify({
    job_id: req.jobId,
    asset_id: req.assetId,
    storage_key: req.storageKey,
    mime_type: req.mimeType,
    file_size_bytes: req.fileSizeBytes,
    idempotency_key: req.idempotencyKey,
    profiles: req.profiles ?? ['480p', '720p', '1080p', 'hls_master'],
    callback_url: req.callbackUrl,
  });
  const timestamp = Math.floor(Date.now() / 1000).toString();
  const signature = hmacSha256Hex(`${timestamp}.${body}`, env.WEBHOOK_SIGNING_SECRET);

  try {
    const res = await fetchWithTimeoutAndRetry(
      `${env.MEDIA_SERVICE_URL.replace(/\/$/, '')}/api/v1/media/jobs`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Internal-Service-Key': env.INTERNAL_SERVICE_KEY,
          'X-Idempotency-Key': req.idempotencyKey,
          'X-Webhook-Timestamp': timestamp,
          'X-Webhook-Signature': signature,
        },
        body,
      },
      env.MEDIA_SERVICE_TIMEOUT_MS,
      env.MEDIA_SERVICE_MAX_RETRIES,
    );

    if (!res.ok) {
      throw new Error(`Media service returned HTTP ${res.status}`);
    }
    return (await res.json()) as MediaPipelineResponse;
  } catch (err) {
    logger.warn(
      { jobId: req.jobId, err: err instanceof Error ? err.message : String(err) },
      'FastAPI media service unreachable — queuing job for retry',
    );
    return {
      accepted: false,
      jobId: req.jobId,
      status: 'queued',
      engine: 'deferred_retry',
      degradedFallback: true,
    };
  }
}

export async function fetchRecommendationsFromPython(
  userId: string,
  catalogItems: Array<Record<string, unknown>>,
  watchHistory: Array<Record<string, unknown>>,
  limit = 6,
): Promise<{
  items: Array<{ content_id: string; score: number; reason: string }>;
  strategy: string;
  degradedFallback: boolean;
}> {
  try {
    const res = await fetchWithTimeoutAndRetry(
      `${env.MEDIA_SERVICE_URL.replace(/\/$/, '')}/api/v1/recommendations`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Internal-Service-Key': env.INTERNAL_SERVICE_KEY,
        },
        body: JSON.stringify({
          user_id: userId,
          catalog: catalogItems,
          watch_history: watchHistory,
          limit,
        }),
      },
      Math.min(env.MEDIA_SERVICE_TIMEOUT_MS, 2500),
      1,
    );
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = (await res.json()) as {
      items: Array<{ content_id: string; score: number; reason: string }>;
      strategy: string;
    };
    return { ...data, degradedFallback: false };
  } catch (err) {
    logger.warn(
      { userId, err: err instanceof Error ? err.message : String(err) },
      'Recommendations service degraded — using deterministic popularity fallback',
    );
    const fallback = catalogItems.slice(0, limit).map((item, idx) => ({
      content_id: String(item.id),
      score: Number((1 - idx * 0.08).toFixed(3)),
      reason: 'popular_fallback',
    }));
    return { items: fallback, strategy: 'api_fallback_popular', degradedFallback: true };
  }
}
