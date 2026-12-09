import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { requireUser, type Deps } from '../app.js';
import { HttpError, notFound } from '../errors.js';
import { FOCUS_IDS, PERSONAS, ROUNDS, type Setup, type TurnLine } from '../ai/types.js';
import { withTx } from '../db.js';
import { enqueue } from '../services/queue.js';
import { applyMove, nextTurn, type InterviewState } from '../services/interview.js';

const SKIPPED = '(I skip this question.)';
const Start = z.object({
  cvId: z.string().uuid(),
  organisation: z.string().trim().min(1).max(120),
  role: z.string().trim().max(120).default(''),
  round: z.enum(ROUNDS),
  persona: z.enum(PERSONAS),
  total: z.number().int().min(3).max(12).default(6),
  focus: z.array(z.enum(FOCUS_IDS)).max(7).default([]),
  notes: z.string().trim().max(1000).default(''),
  jobDescription: z.string().trim().max(6000).default(''),
});
const Answer = z.object({ text: z.string().trim().max(4000), skip: z.boolean().default(false) });
const Id = z.object({ id: z.string().uuid() });

interface Row {
  id: string; cv_text: string; organisation: string; role: string; round: string; persona: Setup['persona'];
  total_questions: number; focus: string[]; notes: string; job_description: string;
  status: 'in_progress' | 'finished'; questions_asked: number; followups_used: number; created_at: string; finished_at: string | null;
}
const setupOf = (r: Row): Setup => ({
  cv: r.cv_text, organisation: r.organisation, role: r.role, round: r.round, persona: r.persona,
  focus: r.focus, notes: r.notes, jobDescription: r.job_description, total: r.total_questions,
});

export async function interviewRoutes(api: FastifyInstance, ctx: Deps) {
  const { db, metrics } = ctx;

  async function load(userId: string, id: string): Promise<Row> {
    const { rows } = await db.query<Row>('SELECT * FROM interviews WHERE id = $1 AND user_id = $2', [id, userId]);
    if (!rows[0]) throw notFound('Interview not found');
    return rows[0];
  }
  const loadTurns = async (id: string) =>
    (await db.query<TurnLine & { idx: number; move: string | null; quote: string }>('SELECT idx, role, text, move, quote FROM turns WHERE interview_id = $1 ORDER BY idx', [id])).rows;

  api.get('/interviews', async (req) => {
    const u = requireUser(req);
    const { rows } = await db.query(
      `SELECT i.id, i.organisation, i.role, i.round, i.persona, i.status, i.questions_asked, i.total_questions, i.created_at, i.finished_at, d.status AS debrief_status
       FROM interviews i LEFT JOIN debriefs d ON d.interview_id = i.id WHERE i.user_id = $1 ORDER BY i.created_at DESC LIMIT 100`, [u.id]);
    return { interviews: rows };
  });

  api.get('/interviews/:id', async (req) => {
    const u = requireUser(req);
    const { id } = Id.parse(req.params);
    const row = await load(u.id, id);
    const turns = await loadTurns(id);
    const d = (await db.query('SELECT status, content, error FROM debriefs WHERE interview_id = $1', [id])).rows[0] ?? null;
    const { cv_text: _cv, job_description: _jd, ...safe } = row; void _cv; void _jd;
    return { interview: { ...safe, hasJobDescription: Boolean(row.job_description) }, turns, debrief: d };
  });

  api.post('/interviews', async (req, reply) => {
    const u = requireUser(req);
    const body = Start.parse(req.body);
    const cv = (await db.query<{ text: string | null; status: string }>('SELECT text, status FROM cvs WHERE id = $1 AND user_id = $2', [body.cvId, u.id])).rows[0];
    if (!cv) throw notFound('CV not found');
    if (cv.status !== 'ready' || !cv.text) throw new HttpError(409, 'cv_not_ready', 'Your CV is still being processed, or could not be read.');

    const setup: Setup = { cv: cv.text, organisation: body.organisation, role: body.role, round: body.round, persona: body.persona, focus: body.focus, notes: body.notes, jobDescription: body.jobDescription, total: body.total };
    const st: InterviewState = { total_questions: body.total, questions_asked: 0, followups_used: 0 };
    // Ask the AI first: if it fails or the cap is hit, no half-made interview is left behind.
    const first = await nextTurn(ctx, u.id, setup, st, [], '');
    const opening = first.move === 'next' ? first : { ...first, move: 'next' as const, quote: '' };
    const after = applyMove(st, 'next');

    const id = await withTx(db, async (c) => {
      const r = await c.query<{ id: string }>(
        `INSERT INTO interviews (user_id, cv_id, cv_text, organisation, role, round, persona, total_questions, focus, notes, job_description, questions_asked)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING id`,
        [u.id, body.cvId, cv.text, body.organisation, body.role, body.round, body.persona, body.total, JSON.stringify(body.focus), body.notes, body.jobDescription, after.questions_asked]);
      await c.query(`INSERT INTO turns (interview_id, idx, role, text, move) VALUES ($1, 0, 'interviewer', $2, 'next')`, [r.rows[0].id, opening.say]);
      return r.rows[0].id;
    });
    metrics.interviews.inc();
    return reply.status(201).send({ id });
  });

  api.post('/interviews/:id/answer', async (req) => {
    const u = requireUser(req);
    const { id } = Id.parse(req.params);
    const body = Answer.parse(req.body);
    const row = await load(u.id, id);
    if (row.status !== 'in_progress') throw new HttpError(409, 'finished', 'This interview has finished.');
    const text = body.skip ? SKIPPED : body.text;
    if (!text) throw new HttpError(400, 'empty_answer', 'Type an answer, or skip the question.');

    const turns = await loadTurns(id);
    const last = turns[turns.length - 1];
    if (!last || last.role !== 'interviewer') throw new HttpError(409, 'out_of_turn', 'Wait for the next question.');
    const candidate: TurnLine = { role: 'candidate', text };
    const st: InterviewState = { total_questions: row.total_questions, questions_asked: row.questions_asked, followups_used: row.followups_used };

    const reply = await nextTurn(ctx, u.id, setupOf(row), st, [...turns, candidate], text);
    const after = applyMove(st, reply.move);

    try {
      await withTx(db, async (c) => {
        // The UNIQUE (interview_id, idx) constraint makes a double-submitted answer fail instead of being stored twice.
        await c.query(`INSERT INTO turns (interview_id, idx, role, text) VALUES ($1, $2, 'candidate', $3)`, [id, last.idx + 1, text]);
        await c.query(`INSERT INTO turns (interview_id, idx, role, text, move, quote) VALUES ($1, $2, 'interviewer', $3, $4, $5)`, [id, last.idx + 2, reply.say, reply.move, reply.quote]);
        await c.query(
          `UPDATE interviews SET questions_asked = $2, followups_used = $3, status = $4, finished_at = CASE WHEN $4 = 'finished' THEN now() END WHERE id = $1`,
          [id, after.questions_asked, after.followups_used, reply.move === 'wrap' ? 'finished' : 'in_progress']);
        if (reply.move === 'wrap') {
          await c.query(`INSERT INTO debriefs (interview_id) VALUES ($1) ON CONFLICT DO NOTHING`, [id]);
          await enqueue(c, 'debrief', { interviewId: id });
        }
      });
    } catch (err) {
      if ((err as { code?: string }).code === '23505') throw new HttpError(409, 'out_of_turn', 'That answer was already received.');
      throw err;
    }
    return { move: reply.move, say: reply.say, quote: reply.quote, finished: reply.move === 'wrap' };
  });

  // The candidate ends early. We still give a debrief of what was said.
  api.post('/interviews/:id/finish', async (req) => {
    const u = requireUser(req);
    const { id } = Id.parse(req.params);
    const row = await load(u.id, id);
    if (row.status === 'finished') return { ok: true };
    const answered = (await db.query<{ n: string }>(`SELECT count(*)::text AS n FROM turns WHERE interview_id = $1 AND role = 'candidate'`, [id])).rows[0].n;
    if (Number(answered) === 0) throw new HttpError(409, 'nothing_to_review', 'Answer at least one question first.');
    await withTx(db, async (c) => {
      await c.query(`UPDATE interviews SET status = 'finished', finished_at = now() WHERE id = $1`, [id]);
      await c.query(`INSERT INTO debriefs (interview_id) VALUES ($1) ON CONFLICT DO NOTHING`, [id]);
      await enqueue(c, 'debrief', { interviewId: id });
    });
    return { ok: true };
  });

  api.post('/interviews/:id/debrief/retry', async (req) => {
    const u = requireUser(req);
    const { id } = Id.parse(req.params);
    const row = await load(u.id, id);
    if (row.status !== 'finished') throw new HttpError(409, 'not_finished', 'Finish the interview first.');
    const d = (await db.query<{ status: string }>('SELECT status FROM debriefs WHERE interview_id = $1', [id])).rows[0];
    if (d && d.status !== 'failed') throw new HttpError(409, 'not_failed', 'The debrief has not failed.');
    await withTx(db, async (c) => {
      await c.query(`INSERT INTO debriefs (interview_id) VALUES ($1) ON CONFLICT (interview_id) DO UPDATE SET status = 'pending', error = NULL, updated_at = now()`, [id]);
      await enqueue(c, 'debrief', { interviewId: id });
    });
    return { ok: true };
  });

  api.delete('/interviews/:id', async (req) => {
    const u = requireUser(req);
    const { id } = Id.parse(req.params);
    const r = await db.query('DELETE FROM interviews WHERE id = $1 AND user_id = $2', [id, u.id]);
    if (!r.rowCount) throw notFound('Interview not found');
    return { ok: true };
  });
}
