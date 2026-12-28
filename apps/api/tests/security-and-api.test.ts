import crypto from 'node:crypto';
import request from 'supertest';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { loadEnv } from '../src/config/env.js';
import { hashPassword, verifyPassword, hmacSha256Hex } from '../src/utils/crypto.js';
import { signPlaybackToken, verifyPlaybackToken } from '../src/integrations/cdn.js';
import { sanitizeStorageKey, createPresignedUpload } from '../src/integrations/storage.js';
import { verifyWebhookSignature } from '../src/integrations/payments.js';
import { signAccessToken } from '../src/middleware/auth.js';

// Mock PostgreSQL pool for isolated API & security unit/integration tests
const mockQuery = vi.fn();
const mockRelease = vi.fn();
const mockClient = {
  query: mockQuery,
  release: mockRelease,
};

vi.mock('../src/db/pool.js', () => ({
  pool: {
    query: (...args: unknown[]) => mockQuery(...args),
    connect: async () => mockClient,
    end: async () => {},
    on: () => {},
  },
  withTransaction: async <T>(fn: (client: typeof mockClient) => Promise<T>) => fn(mockClient),
  checkDatabaseHealth: async () => ({ ok: true, latencyMs: 1 }),
}));

import { createApp } from '../src/app.js';

const app = createApp();

beforeEach(() => {
  mockQuery.mockReset();
});

describe('Security primitives (Assessment 04)', () => {
  it('hashes and verifies passwords with scrypt and random salt', async () => {
    const hash1 = await hashPassword('StrongPass#2026!');
    const hash2 = await hashPassword('StrongPass#2026!');
    expect(hash1).not.toEqual(hash2);
    expect(await verifyPassword('StrongPass#2026!', hash1)).toBe(true);
    expect(await verifyPassword('WrongPass', hash1)).toBe(false);
  });

  it('refuses to start in production with placeholder secrets', () => {
    expect(() =>
      loadEnv({ NODE_ENV: 'production', JWT_ACCESS_SECRET: 'dev-only-access-secret-change-in-production-32b' }),
    ).toThrow(/placeholder secrets/i);
  });

  it('blocks path traversal in storage keys', () => {
    expect(() => sanitizeStorageKey('../../etc/passwd')).toThrow();
    expect(() => sanitizeStorageKey('assets/ok/file;rm.mp4')).toThrow();
    expect(sanitizeStorageKey('assets/orbital/master.mp4')).toBe('assets/orbital/master.mp4');
  });

  it('creates signed presigned upload URLs', () => {
    const upload = createPresignedUpload('assets/demo/master.mp4', 'video/mp4', 300);
    expect(upload.method).toBe('PUT');
    expect(upload.uploadUrl).toContain('sig=');
  });
});

const baseClaims = {
  sessionId: '11111111-1111-4111-8111-111111111111',
  userId: '22222222-2222-4222-8222-222222222222',
  contentId: '33333333-3333-4333-8333-333333333333',
  assetId: '44444444-4444-4444-8444-444444444444',
  deviceId: '55555555-5555-4555-8555-555555555555',
  jti: crypto.randomUUID(),
  maxResolution: '1080p',
  exp: Math.floor(Date.now() / 1000) + 120,
};

describe('Signed playback token & webhook replay defense (Assessments 04, 07, 12, Capstone)', () => {

  it('accepts valid signed token, rejects tampered and expired tokens', () => {
    const validToken = signPlaybackToken(baseClaims);
    expect(verifyPlaybackToken(validToken).valid).toBe(true);

    const tampered = `${validToken.slice(0, -4)}ffff`;
    expect(verifyPlaybackToken(tampered).reason).toBe('INVALID_SIGNATURE');

    const expiredToken = signPlaybackToken({ ...baseClaims, exp: Math.floor(Date.now() / 1000) - 10 });
    expect(verifyPlaybackToken(expiredToken).reason).toBe('EXPIRED');
  });

  it('verifies webhook HMAC signature and blocks stale replay timestamps', () => {
    const body = JSON.stringify({ event_id: 'evt_123', event_type: 'subscription.expired' });
    const nowTs = Math.floor(Date.now() / 1000).toString();
    const sig = hmacSha256Hex(`${nowTs}.${body}`, 'dev-only-webhook-secret-change-in-prod-32b');
    expect(verifyWebhookSignature(body, nowTs, sig).ok).toBe(true);

    const staleTs = (Math.floor(Date.now() / 1000) - 999).toString();
    const staleSig = hmacSha256Hex(`${staleTs}.${body}`, 'dev-only-webhook-secret-change-in-prod-32b');
    expect(verifyWebhookSignature(body, staleTs, staleSig).reason).toBe('STALE_TIMESTAMP_REPLAY_GUARD');
  });

  it('blocks playback token replay when JTI is revoked', async () => {
    const token = signPlaybackToken(baseClaims);
    mockQuery.mockResolvedValueOnce({ rows: [{ jti: baseClaims.jti, reason: 'subscription_canceled' }], rowCount: 1 });

    const res = await request(app).post('/api/v1/playback/verify-token').send({ token });
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('TOKEN_REVOKED');
  });

  it('blocks expired subscription even when token signature & TTL are still valid', async () => {
    const token = signPlaybackToken(baseClaims);
    mockQuery
      .mockResolvedValueOnce({ rows: [], rowCount: 0 }) // not in revoked_playback_jtis
      .mockResolvedValueOnce({
        rows: [{ status: 'active', expires_at: new Date(Date.now() + 60_000).toISOString(), token_jti: baseClaims.jti }],
        rowCount: 1,
      })
      .mockResolvedValueOnce({ rows: [], rowCount: 0 }) // no active entitlement!
      .mockResolvedValue({ rows: [], rowCount: 1 });

    const res = await request(app).post('/api/v1/playback/verify-token').send({ token });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('SUBSCRIPTION_EXPIRED_REPLAY_BLOCKED');
  });
});

describe('API contracts, RBAC, concurrency & error paths (Assessments 02, 07, 12, 15)', () => {
  it('exposes /healthz, /readyz, /metrics, and X-Request-Id header', async () => {
    const h = await request(app).get('/healthz');
    expect(h.status).toBe(200);
    expect(h.headers['x-request-id']).toBeTruthy();

    const r = await request(app).get('/readyz');
    expect(r.status).toBe(200);
    expect(r.body.status).toBe('ready');

    const m = await request(app).get('/metrics');
    expect(m.status).toBe(200);
    expect(m.text).toContain('streamsphere_uptime_seconds');
  });

  it('enforces RBAC on protected content editor & admin routes', async () => {
    const viewerToken = signAccessToken({
      id: '22222222-2222-4222-8222-222222222222',
      email: 'viewer@streamsphere.example',
      role: 'viewer',
      displayName: 'Alex Viewer',
    });

    const unauth = await request(app).get('/api/v1/admin/audit-logs');
    expect(unauth.status).toBe(401);

    const forbidden = await request(app)
      .get('/api/v1/admin/audit-logs')
      .set('Authorization', `Bearer ${viewerToken}`);
    expect(forbidden.status).toBe(403);
    expect(forbidden.body.error.code).toBe('INSUFFICIENT_ROLE');
  });

  it('rejects concurrent device overflow with 429 CONCURRENT_DEVICE_LIMIT', async () => {
    const viewerToken = signAccessToken({
      id: '22222222-2222-4222-8222-222222222222',
      email: 'viewer@streamsphere.example',
      role: 'viewer',
      displayName: 'Alex Viewer',
    });

    mockQuery
      .mockResolvedValueOnce({ rows: [{ id: '22222222-2222-4222-8222-222222222222' }], rowCount: 1 }) // FOR UPDATE
      .mockResolvedValueOnce({
        rows: [{ id: '33333333-3333-4333-8333-333333333333', slug: 'orbital', title: 'Orbital', status: 'published', required_plan_code: 'basic', duration_seconds: 3600 }],
        rowCount: 1,
      })
      .mockResolvedValueOnce({
        rows: [{ id: 'ent-1', tier_rank: 1, max_resolution: '1080p', max_concurrent_streams: 2, valid_until: new Date(Date.now() + 86400_000).toISOString(), sub_status: 'active' }],
        rowCount: 1,
      })
      .mockResolvedValueOnce({ rows: [{ id: 'dev-3', revoked_at: null }], rowCount: 1 }) // upsert device
      .mockResolvedValueOnce({ rows: [], rowCount: 0 }) // expire stale
      .mockResolvedValueOnce({ rows: [{ cnt: '2' }], rowCount: 1 }) // 2 active streams already!
      .mockResolvedValue({ rows: [], rowCount: 0 });

    const res = await request(app)
      .post('/api/v1/playback/authorize')
      .set('Authorization', `Bearer ${viewerToken}`)
      .send({ contentId: '33333333-3333-4333-8333-333333333333', deviceKey: 'device-3' });

    expect(res.status).toBe(429);
    expect(res.body.error.code).toBe('CONCURRENT_DEVICE_LIMIT');
  });

  it('rejects duplicate invalid MIME uploads cleanly', async () => {
    const editorToken = signAccessToken({
      id: '99999999-9999-4999-8999-999999999999',
      email: 'editor@streamsphere.example',
      role: 'content_editor',
      displayName: 'Morgan Editor',
    });

    const res = await request(app)
      .post('/api/v1/assets/uploads/initiate')
      .set('Authorization', `Bearer ${editorToken}`)
      .send({
        contentId: '33333333-3333-4333-8333-333333333333',
        originalFilename: 'malware.exe',
        mimeType: 'application/x-msdownload',
        fileSizeBytes: 5000,
        idempotencyKey: 'upload-test-001',
      });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('UNSUPPORTED_MIME_TYPE');
  });

  it('returns idempotent replay when submitting a duplicate processing job key', async () => {
    const opsToken = signAccessToken({
      id: '88888888-8888-4888-8888-888888888888',
      email: 'ops@streamsphere.example',
      role: 'media_ops',
      displayName: 'Sam Ops',
    });

    mockQuery.mockResolvedValueOnce({
      rows: [{ id: 'job-existing', idempotency_key: 'idem-job-123', status: 'succeeded' }],
      rowCount: 1,
    });

    const res = await request(app)
      .post('/api/v1/jobs')
      .set('Authorization', `Bearer ${opsToken}`)
      .send({
        assetId: '44444444-4444-4444-8444-444444444444',
        jobType: 'full_pipeline',
        idempotencyKey: 'idem-job-123',
      });

    expect(res.status).toBe(200);
    expect(res.body.data.idempotentReplay).toBe(true);
  });

  it('rejects unsigned webhooks safely without leaking internals', async () => {
    const res = await request(app)
      .post('/api/v1/subscriptions/webhook')
      .send({ event_id: 'evt_unsigned', event_type: 'subscription.expired', user_id: baseUserId() });
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('INVALID_WEBHOOK_SIGNATURE');
    expect(res.body.stack).toBeUndefined();
  });

  it('blocks CDN stream replay when session is inactive or subscription expired', async () => {
    const token = signPlaybackToken(baseClaims);
    mockQuery
      .mockResolvedValueOnce({ rows: [], rowCount: 0 }) // not in revoked_playback_jtis
      .mockResolvedValueOnce({
        rows: [{ status: 'active', expires_at: new Date(Date.now() + 60_000).toISOString(), token_jti: baseClaims.jti }],
        rowCount: 1,
      })
      .mockResolvedValueOnce({ rows: [], rowCount: 0 }) // subscription expired / mismatch!
      .mockResolvedValue({ rows: [], rowCount: 1 });

    const res = await request(app).get(`/api/v1/cdn/stream/assets/orbital/master.mp4?token=${encodeURIComponent(token)}`);
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('CDN_ENTITLEMENT_EXPIRED');
  });

  it('cuts off active playback session mid-stream on heartbeat when subscription expires', async () => {
    const viewerToken = signAccessToken({
      id: baseClaims.userId,
      email: 'viewer@streamsphere.example',
      role: 'viewer',
      displayName: 'Alex Viewer',
    });

    mockQuery
      .mockResolvedValueOnce({
        rows: [{
          id: baseClaims.sessionId,
          user_id: baseClaims.userId,
          content_id: baseClaims.contentId,
          asset_id: baseClaims.assetId,
          device_id: baseClaims.deviceId,
          status: 'active',
          expires_at: new Date(Date.now() + 60_000).toISOString(),
          token_jti: baseClaims.jti,
          max_resolution: '1080p',
        }],
        rowCount: 1,
      })
      .mockResolvedValueOnce({ rows: [], rowCount: 0 }) // live subscription JOIN fails!
      .mockResolvedValue({ rows: [], rowCount: 1 });

    const res = await request(app)
      .post(`/api/v1/playback/sessions/${baseClaims.sessionId}/heartbeat`)
      .set('Authorization', `Bearer ${viewerToken}`)
      .send({ positionSeconds: 180, durationSeconds: 3600 });

    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('SUBSCRIPTION_EXPIRED');
  });

  it('blocks viewers from support reconciliation endpoint (RBAC)', async () => {
    const viewerToken = signAccessToken({
      id: baseClaims.userId,
      email: 'viewer@streamsphere.example',
      role: 'viewer',
      displayName: 'Alex Viewer',
    });

    const res = await request(app)
      .post(`/api/v1/subscriptions/support/users/${baseClaims.userId}/reconcile`)
      .set('Authorization', `Bearer ${viewerToken}`);
    expect(res.status).toBe(403);
  });

  it('passes exact lowercase tag parameter on catalog search (no wildcard tag bug)', async () => {
    mockQuery
      .mockResolvedValueOnce({ rows: [{ total: '0' }], rowCount: 1 })
      .mockResolvedValueOnce({ rows: [], rowCount: 0 });

    const res = await request(app).get('/api/v1/catalog?q=Space&language=en&sort=title');
    expect(res.status).toBe(200);
    const paramsPassed = mockQuery.mock.calls[0][1] as unknown[];
    expect(paramsPassed).toContain('%Space%');
    expect(paramsPassed).toContain('space');
    expect(paramsPassed).toContain('en');
  });

  it('returns payment ledger and watchlist for authenticated users', async () => {
    const viewerToken = signAccessToken({
      id: baseClaims.userId,
      email: 'viewer@streamsphere.example',
      role: 'viewer',
      displayName: 'Alex Viewer',
    });

    mockQuery.mockResolvedValueOnce({
      rows: [{ id: 'pay-1', plan_code: 'basic', amount_cents: 999, currency: 'USD', status: 'succeeded' }],
      rowCount: 1,
    });
    const payRes = await request(app)
      .get('/api/v1/subscriptions/payments')
      .set('Authorization', `Bearer ${viewerToken}`);
    expect(payRes.status).toBe(200);
    expect(payRes.body.data[0].amount_cents).toBe(999);

    mockQuery.mockResolvedValueOnce({
      rows: [{ id: baseClaims.contentId, slug: 'orbital-horizon', title: 'Orbital Horizon' }],
      rowCount: 1,
    });
    const wlRes = await request(app)
      .get('/api/v1/watchlist')
      .set('Authorization', `Bearer ${viewerToken}`);
    expect(wlRes.status).toBe(200);
    expect(wlRes.body.data[0].slug).toBe('orbital-horizon');
  });
});

function baseUserId() {
  return '22222222-2222-4222-8222-222222222222';
}
