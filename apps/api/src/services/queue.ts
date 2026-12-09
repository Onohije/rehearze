import type pg from 'pg';

type Q = pg.Pool | pg.PoolClient;
export type JobType = 'extract_cv' | 'analyse_cv' | 'debrief';
export interface Job { id: string; type: JobType; payload: Record<string, unknown>; attempts: number; max_attempts: number }

export async function enqueue(db: Q, type: JobType, payload: Record<string, unknown>, maxAttempts = 3): Promise<void> {
  await db.query('INSERT INTO jobs (type, payload, max_attempts) VALUES ($1, $2, $3)', [type, JSON.stringify(payload), maxAttempts]);
}

// Takes the oldest due job. FOR UPDATE SKIP LOCKED means that if two workers ask at the same moment,
// each gets a different job and neither waits for the other.
export async function claimJob(db: Q): Promise<Job | null> {
  const { rows } = await db.query<Job>(
    `UPDATE jobs SET status = 'running', locked_at = now(), attempts = attempts + 1, updated_at = now()
     WHERE id = (
       SELECT id FROM jobs WHERE status = 'queued' AND run_at <= now()
       ORDER BY id FOR UPDATE SKIP LOCKED LIMIT 1
     )
     RETURNING id, type, payload, attempts, max_attempts`,
  );
  return rows[0] ?? null;
}

export async function completeJob(db: Q, id: string): Promise<void> {
  await db.query(`UPDATE jobs SET status = 'done', locked_at = NULL, updated_at = now() WHERE id = $1`, [id]);
}

// Returns true if the job has now failed for good, false if it will be retried.
export async function failJob(db: Q, job: Job, error: string, retryable: boolean): Promise<boolean> {
  const final = !retryable || job.attempts >= job.max_attempts;
  if (final) {
    await db.query(`UPDATE jobs SET status = 'failed', locked_at = NULL, last_error = $2, updated_at = now() WHERE id = $1`, [job.id, error.slice(0, 500)]);
  } else {
    const delaySeconds = 5 * 2 ** (job.attempts - 1); // 5s, then 10s, then 20s...
    await db.query(
      `UPDATE jobs SET status = 'queued', locked_at = NULL, last_error = $2, run_at = now() + ($3 || ' seconds')::interval, updated_at = now() WHERE id = $1`,
      [job.id, error.slice(0, 500), String(delaySeconds)],
    );
  }
  return final;
}

// If a worker crashed mid-job, the job stays 'running' forever. Put such jobs back in the queue.
export async function recoverStuckJobs(db: Q, olderThanSeconds = 300): Promise<number> {
  const r = await db.query(
    `UPDATE jobs SET status = 'queued', locked_at = NULL, updated_at = now()
     WHERE status = 'running' AND locked_at < now() - ($1 || ' seconds')::interval`,
    [String(olderThanSeconds)],
  );
  return r.rowCount ?? 0;
}

export async function queuedCount(db: Q): Promise<number> {
  const r = await db.query<{ n: string }>(`SELECT count(*)::text AS n FROM jobs WHERE status = 'queued'`);
  return Number(r.rows[0].n);
}
