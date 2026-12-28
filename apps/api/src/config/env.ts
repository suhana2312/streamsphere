import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config();

const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'staging', 'production']).default('development'),
  LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error']).default('info'),
  API_PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  API_HOST: z.string().default('0.0.0.0'),
  CORS_ORIGIN: z.string().default('http://localhost:3000'),
  TRUST_PROXY: z
    .string()
    .optional()
    .transform((v) => v === 'true'),

  DATABASE_URL: z
    .string()
    .min(1)
    .default('postgresql://streamsphere:streamsphere@localhost:5432/streamsphere'),
  PG_POOL_MAX: z.coerce.number().int().min(1).max(100).default(15),
  PG_STATEMENT_TIMEOUT_MS: z.coerce.number().int().min(500).max(60000).default(5000),

  REDIS_URL: z.string().default('redis://localhost:6379'),
  REDIS_ENABLED: z
    .string()
    .optional()
    .transform((v) => v !== 'false'),

  JWT_ACCESS_SECRET: z.string().min(16).default('dev-only-access-secret-change-in-production-32b'),
  JWT_ACCESS_TTL_SECONDS: z.coerce.number().int().min(60).max(86400).default(900),
  JWT_REFRESH_SECRET: z.string().min(16).default('dev-only-refresh-secret-change-in-production-32b'),
  JWT_REFRESH_TTL_SECONDS: z.coerce.number().int().min(300).max(2592000).default(604800),

  PLAYBACK_SIGNING_SECRET: z.string().min(16).default('dev-only-playback-hmac-secret-change-me-32b'),
  PLAYBACK_TOKEN_TTL_SECONDS: z.coerce.number().int().min(10).max(3600).default(120),
  PLAYBACK_SESSION_IDLE_TTL_SECONDS: z.coerce.number().int().min(30).max(3600).default(300),

  WEBHOOK_SIGNING_SECRET: z.string().min(16).default('dev-only-webhook-secret-change-in-prod-32b'),
  PAYMENT_WEBHOOK_TOLERANCE_SECONDS: z.coerce.number().int().min(30).max(900).default(300),
  INTERNAL_SERVICE_KEY: z.string().min(12).default('dev-internal-service-key-change-me'),

  MEDIA_SERVICE_URL: z.string().url().default('http://localhost:8000'),
  MEDIA_SERVICE_TIMEOUT_MS: z.coerce.number().int().min(200).max(30000).default(4000),
  MEDIA_SERVICE_MAX_RETRIES: z.coerce.number().int().min(0).max(5).default(2),

  STORAGE_DRIVER: z.enum(['local', 's3']).default('local'),
  STORAGE_LOCAL_ROOT: z.string().default(process.env.VERCEL ? '/tmp/storage' : './storage'),
  CDN_BASE_URL: z.string().default('http://localhost:4000/api/v1/cdn'),

  S3_ENDPOINT: z.string().optional(),
  S3_BUCKET: z.string().default('streamsphere-media'),
  S3_REGION: z.string().default('us-east-1'),
  S3_ACCESS_KEY: z.string().optional(),
  S3_SECRET_KEY: z.string().optional(),

  PAYMENT_PROVIDER: z.enum(['sandbox', 'stripe_mock']).default('sandbox'),
  EMAIL_PROVIDER: z.enum(['sandbox', 'smtp_mock']).default('sandbox'),
  EMAIL_FROM: z.string().email().default('noreply@streamsphere.example'),

  MAX_UPLOAD_BYTES: z.coerce.number().int().positive().default(524_288_000),
  ALLOWED_VIDEO_MIME_TYPES: z
    .string()
    .default('video/mp4,video/webm,video/quicktime,application/x-mpegURL'),
});

export type AppEnv = z.infer<typeof EnvSchema>;

export function loadEnv(overrides: Record<string, string | undefined> = {}): AppEnv {
  const parsed = EnvSchema.safeParse({ ...process.env, ...overrides });
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new Error(`Invalid environment configuration: ${issues}`);
  }
  const env = parsed.data;
  if (env.NODE_ENV === 'production') {
    const weakSecrets = [
      ['JWT_ACCESS_SECRET', env.JWT_ACCESS_SECRET],
      ['JWT_REFRESH_SECRET', env.JWT_REFRESH_SECRET],
      ['PLAYBACK_SIGNING_SECRET', env.PLAYBACK_SIGNING_SECRET],
      ['WEBHOOK_SIGNING_SECRET', env.WEBHOOK_SIGNING_SECRET],
      ['INTERNAL_SERVICE_KEY', env.INTERNAL_SERVICE_KEY],
    ].filter(([, val]) => val.startsWith('dev-') || val.startsWith('replace-with'));
    if (weakSecrets.length > 0) {
      throw new Error(
        `Refusing to start in production with placeholder secrets: ${weakSecrets.map(([k]) => k).join(', ')}`,
      );
    }
  }
  return env;
}

export const env = loadEnv();
