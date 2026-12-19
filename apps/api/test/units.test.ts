import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config.js';
import { applyMove, checkTurn, coerceTurn } from '../src/services/interview.js';
import { hashPassword, verifyPassword } from '../src/services/password.js';
import { claimJob, enqueue, failJob, recoverStuckJobs } from '../src/services/queue.js';
import { LlmProviderForTest } from './llm-shim.js';
import { harness, type Harness } from './helpers.js';

const st = { total_questions: 4, questions_asked: 2, followups_used: 0 };

describe('interview rules', () => {
  it('accepts a follow-up whose quote is in the answer', () => {
    expect(checkTurn({ move: 'followup', quote: 'handled 40 calls', say: 'Tell me more?' }, st, 'I handled 40 calls a day')).toBeNull();
  });
  it('rejects a follow-up with an invented quote, or past the follow-up limit', () => {
    expect(checkTurn({ move: 'followup', quote: 'saved the company', say: 'x?' }, st, 'I handled calls')).toMatch(/QUOTE/);
    expect(checkTurn({ move: 'followup', quote: 'handled', say: 'x?' }, { ...st, followups_used: 3 }, 'I handled calls')).toMatch(/follow-ups/);
  });
  it('rejects next at the question limit and empty or very long replies', () => {
    expect(checkTurn({ move: 'next', quote: '', say: 'Another?' }, { ...st, questions_asked: 4 }, 'a')).toMatch(/limit/);
    expect(checkTurn({ move: 'next', quote: '', say: '' }, st, 'a')).toBeTruthy();
    expect(checkTurn({ move: 'next', quote: '', say: 'x'.repeat(800) }, st, 'a')).toMatch(/long/);
  });
  it('coerces rule-breaking moves so the interview cannot loop or overrun', () => {
    expect(coerceTurn({ move: 'followup', quote: 'invented', say: 'Why?' }, st, 'real answer').move).toBe('next');
    expect(coerceTurn({ move: 'followup', quote: 'invented', say: 'Why?' }, { ...st, questions_asked: 4 }, 'real answer').move).toBe('wrap');
    expect(coerceTurn({ move: 'next', quote: '', say: 'More?' }, { ...st, questions_asked: 4 }, 'a').move).toBe('wrap');
    expect(coerceTurn({ move: 'next', quote: '', say: '' }, st, 'a').say.length).toBeGreaterThan(5);
  });
  it('counts moves', () => {
    expect(applyMove(st, 'followup')).toEqual({ ...st, followups_used: 1 });
    expect(applyMove({ ...st, followups_used: 2 }, 'next')).toEqual({ ...st, questions_asked: 3, followups_used: 0 });
    expect(applyMove(st, 'wrap')).toEqual(st);
  });
});

describe('passwords', () => {
  it('verifies the right password only, with a different hash each time', async () => {
    const a = await hashPassword('hunter2-hunter2');
    expect(await verifyPassword('hunter2-hunter2', a)).toBe(true);
    expect(await verifyPassword('hunter3-hunter3', a)).toBe(false);
    expect(await verifyPassword('x', 'garbage')).toBe(false);
    expect(a).not.toBe(await hashPassword('hunter2-hunter2'));
  });
});

describe('config', () => {
  const base = { DATABASE_URL: 'postgres://u:p@h/db' };
  it('applies defaults', () => {
    const c = loadConfig({ ...base });
    expect(c.PORT).toBe(3001);
    expect(c.AI_PROVIDER).toBe('fake');
  });
  it('refuses to start with incomplete config', () => {
    expect(() => loadConfig({})).toThrow();
    expect(() => loadConfig({ ...base, AI_PROVIDER: 'anthropic' })).toThrow(/ANTHROPIC_API_KEY/);
    expect(() => loadConfig({ ...base, STORAGE_DRIVER: 's3' })).toThrow(/S3_BUCKET/);
  });
  it('uses secure cookies in production by default', () => {
    expect(loadConfig({ ...base, NODE_ENV: 'production' }).cookieSecure).toBe(true);
    expect(loadConfig({ ...base, NODE_ENV: 'development' }).cookieSecure).toBe(false);
  });
});

describe('LLM reply parsing and retry', () => {
  it('parses the line format and retries once on a malformed reply', async () => {
    const replies = ['garbage with no format', 'MOVE: next\nQUOTE:\nSAY: Tell me about a time you led a team.'];
    const p = LlmProviderForTest(async () => ({ text: replies.shift()!, usage: { tokensIn: 10, tokensOut: 5 } }));
    const out = await p.interviewTurn({ cv: 'c', organisation: 'o', role: 'r', round: 'HR round', persona: 'friendly', focus: [], notes: '', jobDescription: '', total: 4, questionsAsked: 1, followupsUsed: 0, turns: [{ role: 'interviewer', text: 'Hi' }, { role: 'candidate', text: 'Hello' }] });
    expect(out.result.say).toContain('led a team');
    expect(out.usage.tokensIn).toBe(20); // both attempts are counted
  });
});

describe('job queue', () => {
  let h: Harness;
  beforeAll(async () => { h = await harness(); });
  afterAll(async () => { await h.close(); });

  it('hands each job to exactly one of several workers claiming at once', async () => {
    for (let i = 0; i < 20; i++) await enqueue(h.db, 'analyse_cv', { n: i });
    const claims = await Promise.all(Array.from({ length: 30 }, () => claimJob(h.db)));
    const ids = claims.filter(Boolean).map((j) => j!.id);
    expect(ids).toHaveLength(20);
    expect(new Set(ids).size).toBe(20);
  });
  it('retries with backoff, then fails for good after max attempts', async () => {
    await h.db.query('TRUNCATE jobs');
    await enqueue(h.db, 'analyse_cv', {}, 2);
    let job = (await claimJob(h.db))!;
    expect(await failJob(h.db, job, 'boom', true)).toBe(false);
    expect(await claimJob(h.db)).toBeNull(); // not due yet: backoff
    await h.db.query(`UPDATE jobs SET run_at = now()`);
    job = (await claimJob(h.db))!;
    expect(job.attempts).toBe(2);
    expect(await failJob(h.db, job, 'boom again', true)).toBe(true);
    expect((await h.db.query('SELECT status, last_error FROM jobs')).rows[0]).toEqual({ status: 'failed', last_error: 'boom again' });
  });
  it('puts jobs abandoned by a crashed worker back in the queue', async () => {
    await h.db.query('TRUNCATE jobs');
    await enqueue(h.db, 'analyse_cv', {});
    await claimJob(h.db);
    await h.db.query(`UPDATE jobs SET locked_at = now() - interval '10 minutes'`);
    expect(await recoverStuckJobs(h.db, 300)).toBe(1);
    expect(await claimJob(h.db)).not.toBeNull();
  });
});

describe('SMTP mailer', () => {
  it('delivers a message to a real SMTP server', async () => {
    const { SMTPServer } = await import('smtp-server');
    const received: string[] = [];
    const server = new SMTPServer({
      authOptional: true, disabledCommands: ['STARTTLS'],
      onData(stream, _s, cb) { let d = ''; stream.on('data', (c) => (d += c)); stream.on('end', () => { received.push(d); cb(); }); },
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    const port = (server.server.address() as { port: number }).port;
    const { loadConfig } = await import('../src/config.js');
    const { createMailer } = await import('../src/services/mail.js');
    const config = loadConfig({ NODE_ENV: 'test', DATABASE_URL: 'x', MAIL_DRIVER: 'smtp', SMTP_HOST: '127.0.0.1', SMTP_PORT: String(port), MAIL_FROM: 'Rehearze <no-reply@example.com>' });
    await createMailer(config).send({ to: 'ada@example.com', subject: 'Hello there', text: 'link: http://x/reset?token=abc' });
    await new Promise<void>((r) => server.close(() => r()));
    expect(received).toHaveLength(1);
    expect(received[0]).toContain('Subject: Hello there');
    expect(received[0]).toContain('To: ada@example.com');
    expect(received[0]).toContain('http://x/reset?token=abc');
  });
  it('refuses to start with MAIL_DRIVER=smtp and no host', async () => {
    const { loadConfig } = await import('../src/config.js');
    expect(() => loadConfig({ NODE_ENV: 'test', DATABASE_URL: 'x', MAIL_DRIVER: 'smtp' })).toThrow(/SMTP_HOST/);
  });
});
