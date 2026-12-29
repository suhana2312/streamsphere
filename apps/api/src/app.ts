import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import swaggerUi from 'swagger-ui-express';
import YAML from 'yamljs';
import { env } from './config/env.js';
import { checkDatabaseHealth } from './db/pool.js';
import { cache } from './integrations/redis.js';
import { checkStorageHealth } from './integrations/storage.js';
import { requestContext } from './middleware/requestContext.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';
import { metrics } from './utils/metrics.js';
import { authRouter } from './modules/auth/auth.routes.js';
import { catalogRouter } from './modules/catalog/catalog.routes.js';
import { assetsRouter } from './modules/assets/assets.routes.js';
import { jobsRouter } from './modules/jobs/jobs.routes.js';
import { playbackRouter } from './modules/playback/playback.routes.js';
import { subscriptionsRouter } from './modules/subscriptions/subscriptions.routes.js';
import { playlistsRouter } from './modules/playlists/playlists.routes.js';
import { watchlistRouter } from './modules/watchlist/watchlist.routes.js';
import { watchHistoryRouter } from './modules/watch-history/watchHistory.routes.js';
import { analyticsRouter } from './modules/analytics/analytics.routes.js';
import { adminRouter } from './modules/admin/admin.routes.js';
import { cdnRouter } from './modules/cdn/cdn.routes.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export function createApp() {
  const app = express();

  if (env.TRUST_PROXY) {
    app.set('trust proxy', 1);
  }

  const helmetFn = ((helmet as unknown as { default?: (...args: any[]) => express.RequestHandler }).default ??
    (helmet as unknown as (...args: any[]) => express.RequestHandler));
  app.use(helmetFn({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
  app.use(
    cors({
      origin: env.CORS_ORIGIN.split(',').map((s) => s.trim()),
      credentials: true,
      allowedHeaders: ['Content-Type', 'Authorization', 'X-Request-Id', 'X-Idempotency-Key'],
    }),
  );

  // Preserve raw JSON body for HMAC webhook verification
  app.use(
    express.json({
      limit: '2mb',
      verify: (req, _res, buf) => {
        (req as { rawBody?: string }).rawBody = buf.toString('utf8');
      },
    }),
  );

  app.use(requestContext);

  // Rate limit auth endpoints strictly
  const rateLimitFn = ((rateLimit as unknown as { default?: (...args: any[]) => express.RequestHandler }).default ??
    (rateLimit as unknown as (...args: any[]) => express.RequestHandler));
  const authLimiter = rateLimitFn({
    windowMs: 60_000,
    max: env.NODE_ENV === 'test' ? 500 : 30,
    standardHeaders: true,
    legacyHeaders: false,
    message: { success: false, error: { code: 'RATE_LIMITED', message: 'Too many authentication requests' } },
  });

  // Preserve root info route for health discoverability
  app.get('/', (_req, res) => {
    res.json({
      service: 'streamsphere-api',
      status: 'ok',
      docs: '/api/v1/docs',
      health: '/healthz',
      ready: '/readyz',
      apiBase: '/api/v1',
    });
  });

  // Liveness & readiness probes
  app.get('/healthz', (_req, res) => {
    res.json({ status: 'ok', service: 'streamsphere-api', timestamp: new Date().toISOString() });
  });

  app.get('/readyz', async (_req, res) => {
    const [db, redis, storage] = await Promise.all([
      checkDatabaseHealth(),
      cache.health(),
      checkStorageHealth(),
    ]);
    const ready = db.ok && storage.ok;
    res.status(ready ? 200 : 503).json({
      status: ready ? 'ready' : 'degraded',
      checks: { db, redis, storage },
    });
  });

  app.get('/metrics', (_req, res) => {
    res.setHeader('Content-Type', 'text/plain; version=0.0.4; charset=utf-8');
    res.send(metrics.toPrometheus());
  });

  // OpenAPI / Swagger UI (Assessment 13)
  const openApiCandidates = [
    path.resolve(__dirname, '../../../docs/api/openapi-express.yaml'),
    path.resolve(__dirname, '../openapi-express.yaml'),
    path.resolve(process.cwd(), 'openapi-express.yaml'),
    path.resolve(process.cwd(), 'docs/api/openapi-express.yaml'),
    path.resolve(process.cwd(), '../../docs/api/openapi-express.yaml'),
  ];
  const openApiPath = openApiCandidates.find((p) => fs.existsSync(p));
  if (openApiPath) {
    const doc = YAML.load(openApiPath);
    app.use('/api/v1/docs', swaggerUi.serve, swaggerUi.setup(doc));
    app.get('/api/v1/openapi.json', (_req, res) => res.json(doc));
  }

  // Versioned REST API v1
  const v1 = express.Router();
  v1.use('/auth', authLimiter, authRouter);
  v1.use('/catalog', catalogRouter);
  v1.use('/assets', assetsRouter);
  v1.use('/jobs', jobsRouter);
  v1.use('/playback', playbackRouter);
  v1.use('/subscriptions', subscriptionsRouter);
  v1.use('/playlists', playlistsRouter);
  v1.use('/watchlist', watchlistRouter);
  v1.use('/watch-history', watchHistoryRouter);
  v1.use('/analytics', analyticsRouter);
  v1.use('/admin', adminRouter);
  v1.use('/cdn', cdnRouter);

  app.use('/api/v1', v1);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}

export default createApp();
