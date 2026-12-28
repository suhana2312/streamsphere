import pg from 'pg';
import { env } from '../config/env.js';
import { logger } from '../utils/logger.js';

const { Pool } = pg;

function normalizeConnectionString(raw: string): string {
  // Silence pg v9 sslmode alias deprecation warning while preserving full TLS verification
  if (raw.includes('sslmode=require') && !raw.includes('uselibpqcompat')) {
    return raw.replace('sslmode=require', 'sslmode=verify-full');
  }
  return raw;
}

const connectionString = normalizeConnectionString(env.DATABASE_URL);

export const pool = new Pool({
  connectionString,
  max: process.env.VERCEL ? 5 : env.PG_POOL_MAX,
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 8_000,
  statement_timeout: env.PG_STATEMENT_TIMEOUT_MS,
  ssl: connectionString.includes('sslmode=') || connectionString.includes('neon.tech')
    ? { rejectUnauthorized: true }
    : undefined,
});

pool.on('error', (err) => {
  logger.error({ err: err.message }, 'Unexpected PostgreSQL pool error');
});

export interface Queryable {
  query<R extends pg.QueryResultRow = any>(
    text: string,
    values?: unknown[],
  ): Promise<pg.QueryResult<R>>;
}

export async function withTransaction<T>(fn: (client: pg.PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

export async function checkDatabaseHealth(): Promise<{ ok: boolean; latencyMs: number; error?: string }> {
  const start = Date.now();
  try {
    await pool.query('SELECT 1');
    return { ok: true, latencyMs: Date.now() - start };
  } catch (err) {
    return {
      ok: false,
      latencyMs: Date.now() - start,
      error: err instanceof Error ? err.message : 'Database connection error',
    };
  }
}
