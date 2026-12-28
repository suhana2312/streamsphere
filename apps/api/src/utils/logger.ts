import { env } from '../config/env.js';

type LogLevel = 'debug' | 'info' | 'warn' | 'error';

const LEVELS: Record<LogLevel, number> = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
};

const REDACTED_KEYS = new Set([
  'password',
  'passwordhash',
  'password_hash',
  'token',
  'accesstoken',
  'refreshtoken',
  'authorization',
  'secret',
  'signature',
  'x-internal-service-key',
  'x-signature',
]);

function sanitize(value: unknown, depth = 0): unknown {
  if (depth > 4) return '[TRUNCATED]';
  if (value === null || value === undefined) return value;
  if (Array.isArray(value)) return value.map((item) => sanitize(item, depth + 1));
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (REDACTED_KEYS.has(k.toLowerCase())) {
        out[k] = '[REDACTED]';
      } else {
        out[k] = sanitize(v, depth + 1);
      }
    }
    return out;
  }
  return value;
}

function writeLog(level: LogLevel, meta: Record<string, unknown>, message: string): void {
  if (LEVELS[level] < LEVELS[env.LOG_LEVEL]) return;
  const entry = {
    timestamp: new Date().toISOString(),
    level,
    service: 'streamsphere-api',
    message,
    ...(sanitize(meta) as Record<string, unknown>),
  };
  const line = JSON.stringify(entry);
  if (level === 'error') {
    process.stderr.write(`${line}\n`);
  } else {
    process.stdout.write(`${line}\n`);
  }
}

export const logger = {
  debug: (meta: Record<string, unknown>, message: string) => writeLog('debug', meta, message),
  info: (meta: Record<string, unknown>, message: string) => writeLog('info', meta, message),
  warn: (meta: Record<string, unknown>, message: string) => writeLog('warn', meta, message),
  error: (meta: Record<string, unknown>, message: string) => writeLog('error', meta, message),
};
