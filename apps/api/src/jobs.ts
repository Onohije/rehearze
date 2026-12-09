import type { Ctx } from './services/ai-runner.js';
import { callAi } from './services/ai-runner.js';
import { NonRetryable } from './errors.js';
import { extractCvText } from './services/extract.js';
import { enqueue, type Job } from './services/queue.js';
import type { Storage } from './services/storage.js';
import type { TurnLine } from './ai/types.js';

export type JobCtx = Ctx & { storage: Storage };

export async function runJob(ctx: JobCtx, job: Job): Promise<void> {
  switch (job.type) {
    case 'extract_cv': return extractCv(ctx, String(job.payload.cvId));
    case 'analyse_cv': return analyseCv(ctx, String(job.payload.cvId));
    case 'debrief': return debrief(ctx, String(job.payload.interviewId));
    default: throw new NonRetryable(`unknown job type: ${job.type}`);
  }
}

async function extractCv(ctx: JobCtx, cvId: string) {
  const cv = (await ctx.db.query<{ storage_key: string | null; mime: string | null }>('SELECT storage_key, mime FROM cvs WHERE id = $1', [cvId])).rows[0];
  if (!cv) return; // deleted while queued: nothing to do
  if (!cv.storage_key || !cv.mime) throw new NonRetryable('cv has no stored file');
  try {
    const text = await extractCvText(await ctx.storage.get(cv.storage_key), cv.mime);
    await ctx.db.query(`UPDATE cvs SET text = $2, status = 'ready', error = NULL WHERE id = $1`, [cvId, text]);
  } catch (err) {
    // A file we cannot read will not become readable on retry, so mark it failed straight away with a message the user can act on.
    await ctx.db.query(`UPDATE cvs SET status = 'failed', error = $2 WHERE id = $1`, [cvId, (err as Error).message.slice(0, 300)]);
    throw new NonRetryable((err as Error).message);
  }
  await enqueue(ctx.db, 'analyse_cv', { cvId });
}

async function analyseCv(ctx: JobCtx, cvId: string) {
  const cv = (await ctx.db.query<{ user_id: string; text: string | null }>('SELECT user_id, text FROM cvs WHERE id = $1', [cvId])).rows[0];
  if (!cv || !cv.text) return;
  const analysis = await callAi(ctx, cv.user_id, 'cv', (ai) => ai.analyseCv({ cv: cv.text! }));
  await ctx.db.query('UPDATE cvs SET analysis = $2 WHERE id = $1', [cvId, JSON.stringify(analysis)]);
}

async function debrief(ctx: JobCtx, interviewId: string) {
  const row = (await ctx.db.query<{
    user_id: string; cv_text: string; organisation: string; role: string; round: string; persona: 'friendly' | 'strict' | 'manager' | 'technical';
    focus: string[]; notes: string; job_description: string; total_questions: number;
  }>('SELECT * FROM interviews WHERE id = $1', [interviewId])).rows[0];
  if (!row) return;
  const turns = (await ctx.db.query<TurnLine>('SELECT role, text FROM turns WHERE interview_id = $1 ORDER BY idx', [interviewId])).rows;
  // The user already finished the interview, so the daily cap must not take their debrief away.
  const content = await callAi(ctx, row.user_id, 'debrief', (ai) => ai.debrief({
    cv: row.cv_text, organisation: row.organisation, role: row.role, round: row.round, persona: row.persona,
    focus: row.focus, notes: row.notes, jobDescription: row.job_description, total: row.total_questions, turns,
  }), false);
  await ctx.db.query(`UPDATE debriefs SET status = 'ready', content = $2, error = NULL, updated_at = now() WHERE interview_id = $1`, [interviewId, JSON.stringify(content)]);
}

// Called by the worker when a job has failed for good, so the user sees "failed" instead of "pending" forever.
export async function onJobDead(ctx: JobCtx, job: Job, message: string): Promise<void> {
  if (job.type === 'debrief') {
    await ctx.db.query(`UPDATE debriefs SET status = 'failed', error = $2, updated_at = now() WHERE interview_id = $1`, [String(job.payload.interviewId), message.slice(0, 300)]);
  }
}
