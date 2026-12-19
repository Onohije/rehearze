import { randomUUID } from 'node:crypto';
import Fastify, { type FastifyInstance, type FastifyRequest } from 'fastify';
import cookie from '@fastify/cookie';
import helmet from '@fastify/helmet';
import multipart from '@fastify/multipart';
import rateLimit from '@fastify/rate-limit';
import type { Config } from './config.js';
import type { Db } from './db.js';
import { HttpError } from './errors.js';
import type { Metrics } from './metrics.js';
import type { AiProvider } from './ai/types.js';
import type { Storage } from './services/storage.js';
import type { Mailer } from './services/mail.js';
import { hashToken } from './services/password.js';
import { queuedCount } from './services/queue.js';
import { authRoutes } from './routes/auth.js';
import { cvRoutes } from './routes/cvs.js';
import { interviewRoutes } from './routes/interviews.js';
import { accountRoutes } from './routes/account.js';

export interface Deps { config: Config; db: Db; ai: AiProvider; storage: Storage; metrics: Metrics; mailer: Mailer }
export interface AuthUser { id: string; email: string; name: string }

declare module 'fastify' {
  interface FastifyRequest { user: AuthUser | null; sessionId: string | null }
}

export const SESSION_COOKIE = 'rz_session';

export async function buildApp(deps: Deps): Promise<FastifyInstance> {
  const { config, db, metrics } = deps;
  const app = Fastify({
    trustProxy: config.TRUST_PROXY,
    genReqId: (req) => (req.headers['x-request-id'] as string | undefined)?.slice(0, 64) || randomUUID(),
    bodyLimit: 1024 * 1024,
    logger: config.NODE_ENV === 'test' ? false : {
      level: config.LOG_LEVEL,
      // Never write secrets or personal text to logs.
      redact: { paths: ['req.headers.cookie', 'req.headers.authorization', 'res.headers["set-cookie"]'], censor: '[redacted]' },
    },
  });

  await app.register(helmet, { contentSecurityPolicy: false }); // this is a JSON API; the web app sets its own CSP
  await app.register(cookie);
  await app.register(multipart, { limits: { fileSize: config.MAX_UPLOAD_MB * 1024 * 1024, files: 1 } });
  await app.register(rateLimit, {
    global: true,
    max: config.RATE_LIMIT_PER_MIN,
    timeWindow: '1 minute',
    allowList: (req) => req.url === '/health' || req.url === '/ready' || req.url === '/metrics',
  });

  app.decorateRequest('user', null);
  app.decorateRequest('sessionId', null);

  // --- Metrics: time every request, labelled by route pattern (not raw URL, to keep label count small).
  app.addHook('onRequest', async (req, reply) => { reply.header('x-request-id', req.id); });
  app.addHook('onResponse', async (req, reply) => {
    const route = req.routeOptions?.url ?? 'unmatched';
    metrics.httpDuration.observe({ method: req.method, route, status: String(reply.statusCode) }, reply.elapsedTime / 1000);
  });

  // --- CSRF defence: cookies are sent automatically by browsers, so for any request that changes data
  // we insist the Origin header is our own web app. Browsers always send Origin on cross-site POSTs.
  const allowedOrigin = new URL(config.APP_ORIGIN).origin;
  app.addHook('preHandler', async (req) => {
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return;
    const origin = req.headers.origin;
    if (origin && origin !== allowedOrigin) throw new HttpError(403, 'bad_origin', 'Request blocked.');
    if (!origin && config.NODE_ENV === 'production' && req.cookies[SESSION_COOKIE]) throw new HttpError(403, 'bad_origin', 'Request blocked.');
  });

  // --- Session lookup: the cookie holds a random token; we store only its hash.
  app.addHook('preHandler', async (req: FastifyRequest) => {
    const token = req.cookies[SESSION_COOKIE];
    if (!token) return;
    const { rows } = await db.query<{ sid: string; id: string; email: string; name: string }>(
      `SELECT s.id AS sid, u.id, u.email, u.name FROM sessions s JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = $1 AND s.expires_at > now()`,
      [hashToken(token)],
    );
    if (rows[0]) { req.user = { id: rows[0].id, email: rows[0].email, name: rows[0].name }; req.sessionId = rows[0].sid; }
  });

  app.setErrorHandler((err: Error & { statusCode?: number; code?: string; validation?: unknown }, req, reply) => {
    if (err instanceof HttpError) return reply.status(err.status).send({ error: err.code, message: err.message });
    if (err.name === 'ZodError') return reply.status(400).send({ error: 'invalid_input', message: 'Some fields are missing or invalid.' });
    if (err.code === 'FST_REQ_FILE_TOO_LARGE') return reply.status(413).send({ error: 'too_large', message: `File is larger than ${config.MAX_UPLOAD_MB} MB.` });
    if (err.statusCode && err.statusCode < 500) return reply.status(err.statusCode).send({ error: err.code ?? 'bad_request', message: err.message });
    req.log.error({ err }, 'unhandled error');
    return reply.status(500).send({ error: 'server_error', message: 'Something went wrong. Please try again.' });
  });
  app.setNotFoundHandler((_req, reply) => reply.status(404).send({ error: 'not_found', message: 'Not found' }));

  // --- Operational endpoints (no auth). /health: process is up. /ready: dependencies are reachable.
  app.get('/health', async () => ({ status: 'ok' }));
  app.get('/ready', async (_req, reply) => {
    try {
      await db.query('SELECT 1');
      await deps.storage.ping();
      return { status: 'ready' };
    } catch (err) {
      app.log.error({ err }, 'readiness check failed');
      return reply.status(503).send({ status: 'not_ready' });
    }
  });
  app.get('/metrics', async (req, reply) => {
    if (config.METRICS_TOKEN && req.headers.authorization !== `Bearer ${config.METRICS_TOKEN}`) {
      return reply.status(401).send({ error: 'unauthorized', message: 'Unauthorized' });
    }
    metrics.jobsQueued.set(await queuedCount(db));
    return reply.header('content-type', metrics.registry.contentType).send(await metrics.registry.metrics());
  });

  await app.register(async (api) => {
    await authRoutes(api, deps);
    await cvRoutes(api, deps);
    await interviewRoutes(api, deps);
    await accountRoutes(api, deps);
  }, { prefix: '/api' });

  return app;
}

export function requireUser(req: FastifyRequest): AuthUser {
  if (!req.user) throw new HttpError(401, 'unauthenticated', 'Please sign in.');
  return req.user;
}
