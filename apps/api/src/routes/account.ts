import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { SESSION_COOKIE, requireUser, type Deps } from '../app.js';
import { HttpError } from '../errors.js';
import { usedToday } from '../services/ai-runner.js';
import { verifyPassword } from '../services/password.js';

export async function accountRoutes(api: FastifyInstance, { db, storage, config }: Deps) {
  api.get('/usage', async (req) => {
    const u = requireUser(req);
    const used = await usedToday(db, u.id);
    return { used, limit: config.AI_DAILY_LIMIT };
  });

  // Data portability: everything we hold about the user, as one JSON file.
  api.get('/account/export', async (req, reply) => {
    const u = requireUser(req);
    const [cvs, interviews, turns, debriefs] = await Promise.all([
      db.query('SELECT id, name, source, status, text, analysis, created_at FROM cvs WHERE user_id = $1', [u.id]),
      db.query('SELECT id, organisation, role, round, persona, total_questions, focus, notes, status, created_at, finished_at FROM interviews WHERE user_id = $1', [u.id]),
      db.query('SELECT t.interview_id, t.idx, t.role, t.text, t.move, t.quote FROM turns t JOIN interviews i ON i.id = t.interview_id WHERE i.user_id = $1 ORDER BY t.interview_id, t.idx', [u.id]),
      db.query('SELECT d.interview_id, d.status, d.content FROM debriefs d JOIN interviews i ON i.id = d.interview_id WHERE i.user_id = $1', [u.id]),
    ]);
    reply.header('content-disposition', 'attachment; filename="rehearze-export.json"');
    return { exportedAt: new Date().toISOString(), user: u, cvs: cvs.rows, interviews: interviews.rows, turns: turns.rows, debriefs: debriefs.rows };
  });

  // Deletes the account and everything under it. Asks for the password again, because this cannot be undone.
  api.delete('/account', async (req, reply) => {
    const u = requireUser(req);
    const { password } = z.object({ password: z.string().min(1).max(200) }).parse(req.body);
    const row = (await db.query<{ password_hash: string }>('SELECT password_hash FROM users WHERE id = $1', [u.id])).rows[0];
    if (!row || !(await verifyPassword(password, row.password_hash))) throw new HttpError(403, 'wrong_password', 'Password is incorrect.');
    const keys = (await db.query<{ storage_key: string }>('SELECT storage_key FROM cvs WHERE user_id = $1 AND storage_key IS NOT NULL', [u.id])).rows;
    await db.query('DELETE FROM users WHERE id = $1', [u.id]); // cascades to sessions, cvs, interviews, turns, debriefs, ai_usage
    for (const k of keys) await storage.delete(k.storage_key).catch((err) => api.log.warn({ err }, 'could not delete stored file'));
    reply.clearCookie(SESSION_COOKIE, { path: '/' });
    return { ok: true };
  });
}
