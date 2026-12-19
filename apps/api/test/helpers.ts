import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { loadConfig, type Config } from '../src/config.js';
import { createDb, type Db } from '../src/db.js';
import { migrate } from '../src/migrate.js';
import { createMetrics } from '../src/metrics.js';
import { FakeProvider } from '../src/ai/fake.js';
import type { Mail } from '../src/services/mail.js';
import { FsStorage } from '../src/services/storage.js';
import { claimJob, completeJob, failJob } from '../src/services/queue.js';
import { NonRetryable } from '../src/errors.js';
import { onJobDead, runJob, type JobCtx } from '../src/jobs.js';

export const ORIGIN = 'http://localhost:3000';
const URL = process.env.TEST_DATABASE_URL ?? 'postgres://rehearze:rehearze@localhost:5432/rehearze';

export interface Harness { outbox: Mail[]; app: FastifyInstance; db: Db; config: Config; ctx: JobCtx; close(): Promise<void> }

export async function harness(env: Record<string, string> = {}): Promise<Harness> {
  const config = loadConfig({
    NODE_ENV: 'test', DATABASE_URL: URL, APP_ORIGIN: ORIGIN, AI_PROVIDER: 'fake', STORAGE_DRIVER: 'fs',
    STORAGE_FS_DIR: mkdtempSync(join(tmpdir(), 'rz-')), RATE_LIMIT_PER_MIN: '100000', RATE_LIMIT_AUTH_PER_MIN: '100000', ...env,
  });
  const db = createDb(config.DATABASE_URL, 5);
  await migrate(db, () => {});
  await db.query('TRUNCATE users, jobs CASCADE');
  const storage = new FsStorage(config.STORAGE_FS_DIR);
  const metrics = createMetrics('test-' + Math.random().toString(36).slice(2));
  const ai = new FakeProvider();
  const outbox: Mail[] = [];
  const mailer = { send: async (m: Mail) => { outbox.push(m); } };
  const app = await buildApp({ config, db, ai, storage, metrics, mailer });
  const ctx: JobCtx = { config, db, ai, metrics, storage };
  return { outbox, app, db, config, ctx, close: async () => { await app.close(); await db.end(); } };
}

// Runs queued jobs until none are left, the way the worker would.
export async function drain(h: Harness): Promise<void> {
  for (let i = 0; i < 50; i++) {
    const job = await claimJob(h.db);
    if (!job) return;
    try { await runJob(h.ctx, job); await completeJob(h.db, job.id); }
    catch (err) {
      const dead = await failJob(h.db, job, (err as Error).message, !(err instanceof NonRetryable));
      if (dead) await onJobDead(h.ctx, job, (err as Error).message);
    }
  }
}

export interface Client { cookie: string }
export async function signup(h: Harness, email = 'ada@example.com', password = 'correct-horse-battery'): Promise<string> {
  const res = await h.app.inject({ method: 'POST', url: '/api/auth/signup', headers: { origin: ORIGIN }, payload: { email, password, name: 'Ada' } });
  if (res.statusCode !== 201) throw new Error('signup failed: ' + res.body);
  const c = res.cookies.find((x) => x.name === 'rz_session')!;
  return `rz_session=${c.value}`;
}

export const post = (h: Harness, url: string, cookie: string, payload: unknown) =>
  h.app.inject({ method: 'POST', url, headers: { origin: ORIGIN, cookie }, payload: payload as object });
export const get = (h: Harness, url: string, cookie: string) => h.app.inject({ method: 'GET', url, headers: { cookie } });

export const CV = 'Ada Obi. Customer service officer at Delta Bank for three years. Handled 40 customer calls a day, resolved complaints, trained two new staff. BSc Accounting, University of Lagos. Skills: Excel, reporting, customer care.';

export function multipart(filename: string, type: string, content: Buffer | string) {
  const boundary = '----rz' + Math.random().toString(16).slice(2);
  const body = Buffer.concat([
    Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${filename}"\r\nContent-Type: ${type}\r\n\r\n`),
    Buffer.isBuffer(content) ? content : Buffer.from(content),
    Buffer.from(`\r\n--${boundary}--\r\n`),
  ]);
  return { body, headers: { 'content-type': `multipart/form-data; boundary=${boundary}` } };
}
