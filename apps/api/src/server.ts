import http from 'node:http';
import { createApp } from './app.js';
import { env } from './config/env.js';
import { pool } from './db/pool.js';
import { cache } from './integrations/redis.js';
import { ensureLocalStorageRoot } from './integrations/storage.js';
import { logger } from './utils/logger.js';

async function bootstrap() {
  ensureLocalStorageRoot();
  await cache.connect();

  const app = createApp();
  const server = http.createServer(app);

  server.listen(env.API_PORT, env.API_HOST, () => {
    logger.info(
      { port: env.API_PORT, host: env.API_HOST, env: env.NODE_ENV, storageDriver: env.STORAGE_DRIVER },
      'StreamSphere Express API listening',
    );
  });

  const shutdown = (signal: string) => {
    logger.info({ signal }, 'Graceful shutdown initiated');
    server.close(async () => {
      await Promise.allSettled([cache.close(), pool.end()]);
      logger.info({}, 'HTTP server, Redis, and PostgreSQL pool closed cleanly');
      process.exit(0);
    });
    setTimeout(() => {
      logger.error({}, 'Force-exiting after shutdown timeout');
      process.exit(1);
    }, 10_000).unref();
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

bootstrap().catch((err) => {
  logger.error({ err: err instanceof Error ? err.message : String(err) }, 'Fatal startup error');
  process.exit(1);
});
