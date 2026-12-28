import fs from 'node:fs';
import path from 'node:path';
import { env } from '../config/env.js';
import { Errors } from '../utils/errors.js';
import { hmacSha256Hex } from '../utils/crypto.js';

export interface PresignedUploadResult {
  storageKey: string;
  uploadUrl: string;
  method: 'PUT';
  expiresAt: string;
  driver: 'local' | 's3';
  headers: Record<string, string>;
}

export function sanitizeStorageKey(key: string): string {
  const normalized = key.replace(/\\/g, '/').replace(/^\/+/, '');
  if (!normalized || normalized.includes('..') || /[^a-zA-Z0-9._\-\/]/.test(normalized)) {
    throw Errors.badRequest('INVALID_STORAGE_KEY', 'Storage key contains invalid path characters');
  }
  return normalized;
}

export function createPresignedUpload(
  storageKeyRaw: string,
  mimeType: string,
  ttlSeconds = 900,
): PresignedUploadResult {
  const storageKey = sanitizeStorageKey(storageKeyRaw);
  const expiresEpoch = Math.floor(Date.now() / 1000) + ttlSeconds;
  const sig = hmacSha256Hex(`PUT:${storageKey}:${mimeType}:${expiresEpoch}`, env.PLAYBACK_SIGNING_SECRET);

  if (env.STORAGE_DRIVER === 's3' && env.S3_ENDPOINT) {
    const base = env.S3_ENDPOINT.replace(/\/$/, '');
    return {
      storageKey,
      uploadUrl: `${base}/${env.S3_BUCKET}/${storageKey}?X-Expires=${expiresEpoch}&X-Signature=${sig}`,
      method: 'PUT',
      expiresAt: new Date(expiresEpoch * 1000).toISOString(),
      driver: 's3',
      headers: { 'Content-Type': mimeType },
    };
  }

  return {
    storageKey,
    uploadUrl: `${env.CDN_BASE_URL.replace(/\/$/, '')}/upload/${encodeURIComponent(storageKey)}?exp=${expiresEpoch}&sig=${sig}`,
    method: 'PUT',
    expiresAt: new Date(expiresEpoch * 1000).toISOString(),
    driver: 'local',
    headers: { 'Content-Type': mimeType },
  };
}

export function resolveSafeLocalPath(storageKeyRaw: string): string {
  const storageKey = sanitizeStorageKey(storageKeyRaw);
  const root = path.resolve(env.STORAGE_LOCAL_ROOT);
  const resolved = path.resolve(root, storageKey);
  if (!resolved.startsWith(root + path.sep)) {
    throw Errors.badRequest('PATH_TRAVERSAL_BLOCKED', 'Resolved storage path escapes root directory');
  }
  return resolved;
}

export function ensureLocalStorageRoot(): void {
  if (env.STORAGE_DRIVER === 'local') {
    fs.mkdirSync(path.resolve(env.STORAGE_LOCAL_ROOT), { recursive: true });
  }
}

export async function checkStorageHealth(): Promise<{ ok: boolean; driver: string; detail?: string }> {
  if (env.STORAGE_DRIVER === 's3') {
    return {
      ok: Boolean(env.S3_ENDPOINT && env.S3_BUCKET),
      driver: 's3',
      detail: env.S3_ENDPOINT ? `Configured bucket ${env.S3_BUCKET}` : 'Missing S3_ENDPOINT',
    };
  }
  try {
    ensureLocalStorageRoot();
    fs.accessSync(path.resolve(env.STORAGE_LOCAL_ROOT), fs.constants.R_OK | fs.constants.W_OK);
    return { ok: true, driver: 'local' };
  } catch (err) {
    return { ok: false, driver: 'local', detail: err instanceof Error ? err.message : 'Storage inaccessible' };
  }
}
