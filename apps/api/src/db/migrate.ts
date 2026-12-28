import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pool, withTransaction } from './pool.js';
import { logger } from '../utils/logger.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const migrationsDir = path.resolve(__dirname, '../../../../db/migrations');

export async function runMigrations(): Promise<string[]> {
  if (!fs.existsSync(migrationsDir)) {
    throw new Error(`Migrations directory not found: ${migrationsDir}`);
  }

  await pool.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      filename TEXT PRIMARY KEY,
      checksum_sha256 TEXT NOT NULL,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  const files = fs
    .readdirSync(migrationsDir)
    .filter((f) => f.endsWith('.sql'))
    .sort();

  const appliedRows = await pool.query<{ filename: string; checksum_sha256: string }>(
    'SELECT filename, checksum_sha256 FROM schema_migrations',
  );
  const appliedMap = new Map(appliedRows.rows.map((r) => [r.filename, r.checksum_sha256]));

  const newlyApplied: string[] = [];

  for (const filename of files) {
    const sql = fs.readFileSync(path.join(migrationsDir, filename), 'utf8');
    const checksum = crypto.createHash('sha256').update(sql).digest('hex');

    if (appliedMap.has(filename)) {
      if (appliedMap.get(filename) !== checksum) {
        throw new Error(`Migration checksum mismatch for ${filename}. Do not edit applied migrations.`);
      }
      logger.info({ filename }, 'Migration already applied, skipping');
      continue;
    }

    await withTransaction(async (client) => {
      await client.query(sql);
      await client.query(
        'INSERT INTO schema_migrations (filename, checksum_sha256) VALUES ($1, $2)',
        [filename, checksum],
      );
    });

    newlyApplied.push(filename);
    logger.info({ filename }, 'Applied migration');
  }

  return newlyApplied;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runMigrations()
    .then((applied) => {
      logger.info({ count: applied.length, applied }, 'Migration run complete');
      return pool.end();
    })
    .catch((err) => {
      logger.error({ err: err.message }, 'Migration run failed');
      pool.end().finally(() => process.exit(1));
    });
}
