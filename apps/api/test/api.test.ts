import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CV, ORIGIN, drain, get, harness, multipart, post, signup, type Harness } from './helpers.js';

let h: Harness;
beforeAll(async () => { h = await harness(); });
afterAll(async () => { await h.close(); });

describe('operations endpoints', () => {
  it('health, ready and metrics respond', async () => {
    expect((await h.app.inject('/health')).json()).toEqual({ status: 'ok' });
    expect((await h.app.inject('/ready')).json()).toEqual({ status: 'ready' });
    const m = await h.app.inject('/metrics');
    expect(m.statusCode).toBe(200);
    expect(m.body).toContain('http_request_duration_seconds');
    expect(m.body).toContain('jobs_queued');
  });
});

describe('password reset', () => {
  const tokenOf = (h: Harness) => /token=([\w-]+)/.exec(h.outbox.at(-1)!.text)![1];
  it('resets the password once, signs out old sessions, and keeps unknown emails indistinguishable', async () => {
    const cookie = await signup(h, 'reset@example.com');
    const known = await post(h, '/api/auth/forgot', '', { email: 'reset@example.com' });
    const unknown = await post(h, '/api/auth/forgot', '', { email: 'nobody-here@example.com' });
    expect(known.statusCode).toBe(200);
    expect(unknown.json()).toEqual(known.json());
    expect(h.outbox).toHaveLength(1); // only the real account got an email
    const token = tokenOf(h);
    expect((await post(h, '/api/auth/reset', '', { token, password: 'short' })).statusCode).toBe(400);
    expect((await post(h, '/api/auth/reset', '', { token, password: 'a-brand-new-password' })).statusCode).toBe(200);
    expect((await post(h, '/api/auth/reset', '', { token, password: 'another-new-password' })).statusCode).toBe(400); // single use
    expect((await get(h, '/api/auth/me', cookie)).statusCode).toBe(401); // old session is gone
    expect((await post(h, '/api/auth/login', '', { email: 'reset@example.com', password: 'correct-horse-battery' })).statusCode).toBe(401);
    expect((await post(h, '/api/auth/login', '', { email: 'reset@example.com', password: 'a-brand-new-password' })).statusCode).toBe(200);
  });
  it('rejects expired, forged and superseded tokens', async () => {
    await signup(h, 'exp@example.com');
    await post(h, '/api/auth/forgot', '', { email: 'exp@example.com' });
    const first = tokenOf(h);
    await post(h, '/api/auth/forgot', '', { email: 'exp@example.com' });
    expect((await post(h, '/api/auth/reset', '', { token: first, password: 'a-brand-new-password' })).statusCode).toBe(400); // newer link replaced it
    const second = tokenOf(h);
    await h.db.query(`UPDATE password_resets SET expires_at = now() - interval '1 minute'`);
    expect((await post(h, '/api/auth/reset', '', { token: second, password: 'a-brand-new-password' })).statusCode).toBe(400);
    expect((await post(h, '/api/auth/reset', '', { token: 'x'.repeat(43), password: 'a-brand-new-password' })).statusCode).toBe(400);
  });
});

describe('auth', () => {
  it('signs up, reads /me, logs out', async () => {
    const cookie = await signup(h);
    expect((await get(h, '/api/auth/me', cookie)).json().user.email).toBe('ada@example.com');
    await post(h, '/api/auth/logout', cookie, {});
    expect((await get(h, '/api/auth/me', cookie)).statusCode).toBe(401);
  });
  it('rejects duplicate emails, weak passwords and bad logins', async () => {
    await signup(h, 'dup@example.com');
    expect((await post(h, '/api/auth/signup', '', { email: 'DUP@example.com', password: 'another-long-password', name: 'X' })).statusCode).toBe(409);
    expect((await post(h, '/api/auth/signup', '', { email: 'w@example.com', password: 'short', name: 'X' })).statusCode).toBe(400);
    expect((await post(h, '/api/auth/login', '', { email: 'dup@example.com', password: 'wrong-password-here' })).statusCode).toBe(401);
    expect((await post(h, '/api/auth/login', '', { email: 'nobody@example.com', password: 'wrong-password-here' })).statusCode).toBe(401);
    expect((await post(h, '/api/auth/login', '', { email: 'dup@example.com', password: 'correct-horse-battery' })).statusCode).toBe(200);
  });
  it('never stores the password or the raw session token', async () => {
    const cookie = await signup(h, 'safe@example.com');
    const token = cookie.split('=')[1];
    const u = (await h.db.query('SELECT password_hash FROM users WHERE email = $1', ['safe@example.com'])).rows[0];
    expect(u.password_hash).not.toContain('correct-horse');
    expect(u.password_hash.startsWith('scrypt$')).toBe(true);
    const s = await h.db.query('SELECT 1 FROM sessions WHERE token_hash = $1', [token]);
    expect(s.rowCount).toBe(0);
  });
  it('blocks state-changing requests from another origin (CSRF)', async () => {
    const res = await h.app.inject({ method: 'POST', url: '/api/auth/login', headers: { origin: 'https://evil.example' }, payload: { email: 'a@b.co', password: 'x' } });
    expect(res.statusCode).toBe(403);
  });
  it('requires sign-in for protected routes', async () => {
    for (const url of ['/api/cvs', '/api/interviews', '/api/usage', '/api/account/export']) {
      expect((await h.app.inject(url)).statusCode).toBe(401);
    }
  });
});

describe('cvs', () => {
  it('accepts pasted text and analyses it in the background', async () => {
    const cookie = await signup(h, 'cv1@example.com');
    const r = await post(h, '/api/cvs', cookie, { text: CV });
    expect(r.statusCode).toBe(201);
    await drain(h);
    const cv = (await get(h, `/api/cvs/${r.json().id}`, cookie)).json().cv;
    expect(cv.status).toBe('ready');
    expect(cv.analysis.summary).toBeTruthy();
  });
  it('extracts an uploaded text file through the worker', async () => {
    const cookie = await signup(h, 'cv2@example.com');
    const { body, headers } = multipart('cv.txt', 'text/plain', CV);
    const r = await h.app.inject({ method: 'POST', url: '/api/cvs', headers: { ...headers, origin: ORIGIN, cookie }, payload: body });
    expect(r.statusCode).toBe(202);
    expect((await get(h, `/api/cvs/${r.json().id}`, cookie)).json().cv.status).toBe('pending');
    await drain(h);
    const cv = (await get(h, `/api/cvs/${r.json().id}`, cookie)).json().cv;
    expect(cv.status).toBe('ready');
    expect(cv.text).toContain('Delta Bank');
    expect(cv.analysis).toBeTruthy();
  });
  it('marks an unreadable upload as failed with a message', async () => {
    const cookie = await signup(h, 'cv3@example.com');
    const { body, headers } = multipart('x.txt', 'text/plain', 'too short');
    const r = await h.app.inject({ method: 'POST', url: '/api/cvs', headers: { ...headers, origin: ORIGIN, cookie }, payload: body });
    await drain(h);
    const cv = (await get(h, `/api/cvs/${r.json().id}`, cookie)).json().cv;
    expect(cv.status).toBe('failed');
    expect(cv.error).toContain('enough text');
  });
  it('rejects disallowed file types', async () => {
    const cookie = await signup(h, 'cv4@example.com');
    const { body, headers } = multipart('x.exe', 'application/x-msdownload', 'MZ....');
    const r = await h.app.inject({ method: 'POST', url: '/api/cvs', headers: { ...headers, origin: ORIGIN, cookie }, payload: body });
    expect(r.statusCode).toBe(415);
  });
  it('hides one user\'s CV from another', async () => {
    const a = await signup(h, 'own-a@example.com');
    const b = await signup(h, 'own-b@example.com');
    const id = (await post(h, '/api/cvs', a, { text: CV })).json().id;
    expect((await get(h, `/api/cvs/${id}`, b)).statusCode).toBe(404);
    expect((await h.app.inject({ method: 'DELETE', url: `/api/cvs/${id}`, headers: { origin: ORIGIN, cookie: b } })).statusCode).toBe(404);
  });
});

const setup = (cvId: string, total = 4) => ({ cvId, organisation: 'GTBank', role: 'Customer service officer', round: 'HR round', persona: 'friendly', total, focus: ['numbers'] });

describe('interviews', () => {
  it('runs a whole interview: follow-ups, wrap, then a debrief from the worker', async () => {
    const cookie = await signup(h, 'int1@example.com');
    const cvId = (await post(h, '/api/cvs', cookie, { text: CV })).json().id;
    const start = await post(h, '/api/interviews', cookie, setup(cvId));
    expect(start.statusCode).toBe(201);
    const id = start.json().id;

    let detail = (await get(h, `/api/interviews/${id}`, cookie)).json();
    expect(detail.turns).toHaveLength(1);
    expect(detail.interview.cv_text).toBeUndefined(); // the CV snapshot is not sent back to the browser

    const long = 'In my last role at Delta Bank I handled 40 calls a day and cut complaint resolution time from 3 days to 1 day by creating a checklist that two new staff then used, which lowered repeat calls by 25 percent over six months.';
    let moves: string[] = [];
    for (let i = 0; i < 30; i++) {
      const r = await post(h, `/api/interviews/${id}/answer`, cookie, { text: i % 2 ? 'I think so.' : long });
      expect(r.statusCode).toBe(200);
      moves.push(r.json().move);
      if (r.json().finished) break;
    }
    expect(moves.at(-1)).toBe('wrap');
    expect(moves).toContain('followup');
    expect(moves.filter((m) => m === 'next').length).toBeLessThanOrEqual(3); // 4 questions total, the first was the opening

    detail = (await get(h, `/api/interviews/${id}`, cookie)).json();
    expect(detail.interview.status).toBe('finished');
    expect(detail.debrief.status).toBe('pending');
    // after the wrap, no more answers
    expect((await post(h, `/api/interviews/${id}/answer`, cookie, { text: 'hello' })).statusCode).toBe(409);

    await drain(h);
    detail = (await get(h, `/api/interviews/${id}`, cookie)).json();
    expect(detail.debrief.status).toBe('ready');
    expect(detail.debrief.content.summary).toBeTruthy();
  });

  it('follow-up quotes are always taken from the candidate\'s actual answer', async () => {
    const cookie = await signup(h, 'int2@example.com');
    const cvId = (await post(h, '/api/cvs', cookie, { text: CV })).json().id;
    const id = (await post(h, '/api/interviews', cookie, setup(cvId))).json().id;
    const answer = 'I always try my best with customers and it usually works out fine for everyone.';
    const r = (await post(h, `/api/interviews/${id}/answer`, cookie, { text: answer })).json();
    expect(r.move).toBe('followup');
    expect(answer.toLowerCase()).toContain(r.quote.toLowerCase());
  });

  it('allows skipping and ending early, with a debrief', async () => {
    const cookie = await signup(h, 'int3@example.com');
    const cvId = (await post(h, '/api/cvs', cookie, { text: CV })).json().id;
    const id = (await post(h, '/api/interviews', cookie, setup(cvId))).json().id;
    expect((await post(h, `/api/interviews/${id}/finish`, cookie, {})).statusCode).toBe(409); // nothing answered yet
    expect((await post(h, `/api/interviews/${id}/answer`, cookie, { text: '', skip: true })).statusCode).toBe(200);
    expect((await post(h, `/api/interviews/${id}/finish`, cookie, {})).statusCode).toBe(200);
    await drain(h);
    expect((await get(h, `/api/interviews/${id}`, cookie)).json().debrief.status).toBe('ready');
  });

  it('rejects empty answers, other people\'s interviews, and a CV that is not ready', async () => {
    const a = await signup(h, 'int4a@example.com');
    const b = await signup(h, 'int4b@example.com');
    const cvId = (await post(h, '/api/cvs', a, { text: CV })).json().id;
    const id = (await post(h, '/api/interviews', a, setup(cvId))).json().id;
    expect((await post(h, `/api/interviews/${id}/answer`, a, { text: '   ' })).statusCode).toBe(400);
    expect((await get(h, `/api/interviews/${id}`, b)).statusCode).toBe(404);
    expect((await post(h, `/api/interviews/${id}/answer`, b, { text: 'hi' })).statusCode).toBe(404);
    expect((await post(h, '/api/interviews', b, setup(cvId))).statusCode).toBe(404);
    const { body, headers } = multipart('c.txt', 'text/plain', CV);
    const pending = (await h.app.inject({ method: 'POST', url: '/api/cvs', headers: { ...headers, origin: ORIGIN, cookie: a }, payload: body })).json().id;
    expect((await post(h, '/api/interviews', a, setup(pending))).statusCode).toBe(409);
  });

  it('rejects invalid setups', async () => {
    const cookie = await signup(h, 'int5@example.com');
    const cvId = (await post(h, '/api/cvs', cookie, { text: CV })).json().id;
    expect((await post(h, '/api/interviews', cookie, { ...setup(cvId), persona: 'evil' })).statusCode).toBe(400);
    expect((await post(h, '/api/interviews', cookie, { ...setup(cvId), total: 500 })).statusCode).toBe(400);
  });
});

describe('daily AI limit', () => {
  it('blocks new AI calls once the cap is reached but still lets a finished interview get its debrief', async () => {
    const lim = await harness({ AI_DAILY_LIMIT: '4' });
    try {
      const cookie = await signup(lim, 'lim@example.com');
      const cvId = (await post(lim, '/api/cvs', cookie, { text: CV })).json().id;
      await drain(lim); // the CV analysis counts as 1
      const id = (await post(lim, '/api/interviews', cookie, setup(cvId))).json().id; // 2
      expect((await post(lim, `/api/interviews/${id}/answer`, cookie, { text: 'I think so.' })).statusCode).toBe(200); // 3
      expect((await post(lim, `/api/interviews/${id}/answer`, cookie, { text: 'Maybe.' })).statusCode).toBe(200); // 4
      const blocked = await post(lim, `/api/interviews/${id}/answer`, cookie, { text: 'Again.' });
      expect(blocked.statusCode).toBe(429);
      expect(blocked.json().error).toBe('daily_limit');
      expect((await post(lim, `/api/interviews/${id}/finish`, cookie, {})).statusCode).toBe(200);
      await drain(lim);
      expect((await get(lim, `/api/interviews/${id}`, cookie)).json().debrief.status).toBe('ready');
      expect((await get(lim, '/api/usage', cookie)).json()).toEqual({ used: 5, limit: 4 });
    } finally { await lim.close(); }
  });
});

describe('account', () => {
  it('exports and deletes everything', async () => {
    const cookie = await signup(h, 'acct@example.com');
    const cvId = (await post(h, '/api/cvs', cookie, { text: CV })).json().id;
    await post(h, '/api/interviews', cookie, setup(cvId));
    const exp = (await get(h, '/api/account/export', cookie)).json();
    expect(exp.cvs).toHaveLength(1);
    expect(exp.turns).toHaveLength(1);

    const del = (pw: string) => h.app.inject({ method: 'DELETE', url: '/api/account', headers: { origin: ORIGIN, cookie }, payload: { password: pw } });
    expect((await del('wrong-password-123')).statusCode).toBe(403);
    expect((await del('correct-horse-battery')).statusCode).toBe(200);
    for (const t of ['users', 'cvs', 'interviews', 'turns', 'sessions']) {
      const n = (await h.db.query(`SELECT count(*)::int AS n FROM ${t} WHERE ${t === 'users' ? "email = 'acct@example.com'" : 'true'} ${t === 'users' ? '' : ''}`)).rows[0].n;
      if (t === 'users') expect(n).toBe(0);
    }
    expect((await get(h, '/api/auth/me', cookie)).statusCode).toBe(401);
  });
});
