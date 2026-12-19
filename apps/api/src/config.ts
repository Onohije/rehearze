import { z } from 'zod';

// All settings come from environment variables, never from files in Git.
// If a required one is missing, the app refuses to start and says which.
const boolish = z.enum(['true', 'false']).transform((v) => v === 'true');

const schema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().positive().default(3001),
    LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
    TRUST_PROXY: boolish.default(false),

    DATABASE_URL: z.string().min(1),
    DB_POOL_MAX: z.coerce.number().int().positive().default(10),

    // Where the browser app lives. Used to reject cross-site state-changing requests.
    APP_ORIGIN: z.string().default('http://localhost:3000'),
    COOKIE_SECURE: boolish.optional(),
    SESSION_TTL_DAYS: z.coerce.number().int().positive().default(14),

    STORAGE_DRIVER: z.enum(['fs', 's3']).default('fs'),
    STORAGE_FS_DIR: z.string().default('./data/uploads'),
    S3_BUCKET: z.string().optional(),
    S3_REGION: z.string().default('us-east-1'),
    S3_ENDPOINT: z.string().optional(),
    S3_ACCESS_KEY_ID: z.string().optional(),
    S3_SECRET_ACCESS_KEY: z.string().optional(),
    S3_FORCE_PATH_STYLE: boolish.default(true),
    MAX_UPLOAD_MB: z.coerce.number().positive().default(5),

    MAIL_DRIVER: z.enum(['log', 'smtp']).default('log'),
    MAIL_FROM: z.string().default('Rehearze <no-reply@rehearze.local>'),
    SMTP_HOST: z.string().optional(),
    SMTP_PORT: z.coerce.number().int().positive().default(587),
    SMTP_SECURE: boolish.default(false), // true = TLS from the first byte (port 465); false = plain, or STARTTLS if the server offers it
    SMTP_USER: z.string().optional(),
    SMTP_PASS: z.string().optional(),
    RESET_TTL_MINUTES: z.coerce.number().int().positive().default(30),

    AI_PROVIDER: z.enum(['fake', 'anthropic']).default('fake'),
    ANTHROPIC_API_KEY: z.string().optional(),
    ANTHROPIC_MODEL: z.string().default('claude-sonnet-5-5'),
    AI_DAILY_LIMIT: z.coerce.number().int().positive().default(80),

    RATE_LIMIT_PER_MIN: z.coerce.number().int().positive().default(300),
    RATE_LIMIT_AUTH_PER_MIN: z.coerce.number().int().positive().default(10),
    // If set, /metrics requires "Authorization: Bearer <token>". Leave unset only when /metrics is not reachable from outside.
    METRICS_TOKEN: z.string().optional(),

    WORKER_POLL_MS: z.coerce.number().int().positive().default(1000),
    WORKER_METRICS_PORT: z.coerce.number().int().positive().default(9100),
  })
  .superRefine((v, ctx) => {
    if (v.AI_PROVIDER === 'anthropic' && !v.ANTHROPIC_API_KEY) {
      ctx.addIssue({ code: 'custom', path: ['ANTHROPIC_API_KEY'], message: 'required when AI_PROVIDER=anthropic' });
    }
    if (v.MAIL_DRIVER === 'smtp' && !v.SMTP_HOST) {
      ctx.addIssue({ code: 'custom', path: ['SMTP_HOST'], message: 'required when MAIL_DRIVER=smtp' });
    }
    if (v.STORAGE_DRIVER === 's3' && !v.S3_BUCKET) {
      ctx.addIssue({ code: 'custom', path: ['S3_BUCKET'], message: 'required when STORAGE_DRIVER=s3' });
    }
  });

export type Config = z.infer<typeof schema> & { cookieSecure: boolean };

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const parsed = schema.safeParse(env);
  if (!parsed.success) {
    const lines = parsed.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`);
    throw new Error(`Invalid configuration:\n${lines.join('\n')}`);
  }
  const c = parsed.data;
  return { ...c, cookieSecure: c.COOKIE_SECURE ?? c.NODE_ENV === 'production' };
}
