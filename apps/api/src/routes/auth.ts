import type { FastifyInstance, FastifyReply } from 'fastify';
import { z } from 'zod';
import { SESSION_COOKIE, requireUser, type Deps } from '../app.js';
import { HttpError } from '../errors.js';
import { hashPassword, hashToken, newSessionToken, verifyPassword } from '../services/password.js';

const email = z.string().trim().toLowerCase().email().max(254);
const SignUp = z.object({ email, password: z.string().min(10).max(200), name: z.string().trim().min(1).max(80) });
const Login = z.object({ email, password: z.string().min(1).max(200) });

export async function authRoutes(api: FastifyInstance, { config, db, metrics }: Deps) {
  async function startSession(reply: FastifyReply, userId: string, ua: string | undefined) {
    const { token, hash } = newSessionToken();
    await db.query(
      `INSERT INTO sessions (user_id, token_hash, expires_at, user_agent) VALUES ($1, $2, now() + ($3 || ' days')::interval, $4)`,
      [userId, hash, String(config.SESSION_TTL_DAYS), (ua ?? '').slice(0, 300)],
    );
    reply.setCookie(SESSION_COOKIE, token, {
      httpOnly: true, // JavaScript on the page cannot read it, which limits the damage of an XSS bug
      sameSite: 'lax',
      secure: config.cookieSecure,
      path: '/',
      maxAge: config.SESSION_TTL_DAYS * 86400,
    });
  }
  const authLimit = { config: { rateLimit: { max: config.RATE_LIMIT_AUTH_PER_MIN, timeWindow: '1 minute' } } };

  api.post('/auth/signup', authLimit, async (req, reply) => {
    const body = SignUp.parse(req.body);
    const passwordHash = await hashPassword(body.password);
    try {
      const { rows } = await db.query<{ id: string }>(
        'INSERT INTO users (email, name, password_hash) VALUES ($1, $2, $3) RETURNING id', [body.email, body.name, passwordHash]);
      metrics.signups.inc();
      await startSession(reply, rows[0].id, req.headers['user-agent']);
      return reply.status(201).send({ user: { id: rows[0].id, email: body.email, name: body.name } });
    } catch (err) {
      if ((err as { code?: string }).code === '23505') throw new HttpError(409, 'email_taken', 'An account with this email already exists.');
      throw err;
    }
  });

  api.post('/auth/login', authLimit, async (req, reply) => {
    const body = Login.parse(req.body);
    const { rows } = await db.query<{ id: string; name: string; password_hash: string }>(
      'SELECT id, name, password_hash FROM users WHERE lower(email) = $1', [body.email]);
    // Same message for "no such user" and "wrong password", so the API does not reveal which emails exist.
    const ok = rows[0] ? await verifyPassword(body.password, rows[0].password_hash) : (await hashPassword(body.password), false);
    if (!ok) throw new HttpError(401, 'invalid_credentials', 'Email or password is incorrect.');
    await startSession(reply, rows[0].id, req.headers['user-agent']);
    return { user: { id: rows[0].id, email: body.email, name: rows[0].name } };
  });

  api.post('/auth/logout', async (req, reply) => {
    const token = req.cookies[SESSION_COOKIE];
    if (token) await db.query('DELETE FROM sessions WHERE token_hash = $1', [hashToken(token)]);
    reply.clearCookie(SESSION_COOKIE, { path: '/' });
    return { ok: true };
  });

  api.get('/auth/me', async (req) => ({ user: requireUser(req) }));
}
