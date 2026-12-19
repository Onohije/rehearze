import type { FastifyInstance, FastifyReply } from 'fastify';
import { z } from 'zod';
import { SESSION_COOKIE, requireUser, type Deps } from '../app.js';
import { withTx } from '../db.js';
import { HttpError } from '../errors.js';
import { hashPassword, hashToken, newSessionToken, verifyPassword } from '../services/password.js';

const email = z.string().trim().toLowerCase().email().max(254);
const SignUp = z.object({ email, password: z.string().min(10).max(200), name: z.string().trim().min(1).max(80) });
const Forgot = z.object({ email });
const Reset = z.object({ token: z.string().min(20).max(200), password: z.string().min(10).max(200) });
const Login = z.object({ email, password: z.string().min(1).max(200) });

export async function authRoutes(api: FastifyInstance, { config, db, metrics, mailer }: Deps) {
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

  // Step 1: ask for a reset link. The answer is always the same, whether or not the email has an
  // account, so this endpoint cannot be used to find out who is registered.
  api.post('/auth/forgot', authLimit, async (req) => {
    const { email: addr } = Forgot.parse(req.body);
    const { rows } = await db.query<{ id: string; name: string }>('SELECT id, name FROM users WHERE lower(email) = $1', [addr]);
    if (rows[0]) {
      const { token, hash } = newSessionToken();
      await withTx(db, async (c) => {
        await c.query('DELETE FROM password_resets WHERE user_id = $1 AND used_at IS NULL', [rows[0].id]); // only the newest link works
        await c.query(`INSERT INTO password_resets (user_id, token_hash, expires_at) VALUES ($1, $2, now() + ($3 || ' minutes')::interval)`,
          [rows[0].id, hash, String(config.RESET_TTL_MINUTES)]);
      });
      const link = `${config.APP_ORIGIN}/reset?token=${token}`;
      await mailer.send({
        to: addr,
        subject: 'Reset your Rehearze password',
        text: `Hi ${rows[0].name},\n\nUse this link to choose a new password. It works once and expires in ${config.RESET_TTL_MINUTES} minutes:\n\n${link}\n\nIf you did not ask for this, ignore this email. Your password has not changed.`,
      });
    }
    return { ok: true, message: 'If that email has an account, a reset link is on its way.' };
  });

  // Step 2: use the link. The token is single-use and expires. A successful reset also signs the
  // user out everywhere, because whoever knew the old password may still hold a session.
  api.post('/auth/reset', authLimit, async (req) => {
    const body = Reset.parse(req.body);
    const passwordHash = await hashPassword(body.password);
    const ok = await withTx(db, async (c) => {
      const { rows } = await c.query<{ id: string; user_id: string }>(
        `UPDATE password_resets SET used_at = now()
         WHERE token_hash = $1 AND used_at IS NULL AND expires_at > now() RETURNING id, user_id`, [hashToken(body.token)]);
      if (!rows[0]) return false;
      await c.query('UPDATE users SET password_hash = $1 WHERE id = $2', [passwordHash, rows[0].user_id]);
      await c.query('DELETE FROM sessions WHERE user_id = $1', [rows[0].user_id]);
      return true;
    });
    if (!ok) throw new HttpError(400, 'invalid_reset_token', 'This reset link is invalid or has expired. Please request a new one.');
    return { ok: true };
  });

  api.post('/auth/logout', async (req, reply) => {
    const token = req.cookies[SESSION_COOKIE];
    if (token) await db.query('DELETE FROM sessions WHERE token_hash = $1', [hashToken(token)]);
    reply.clearCookie(SESSION_COOKIE, { path: '/' });
    return { ok: true };
  });

  api.get('/auth/me', async (req) => ({ user: requireUser(req) }));
}
