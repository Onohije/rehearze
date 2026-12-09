import type { Config } from '../config.js';
import type { Db } from '../db.js';
import { LimitError } from '../errors.js';
import type { Metrics } from '../metrics.js';
import type { AiProvider, Result } from '../ai/types.js';

export interface Ctx { config: Config; db: Db; ai: AiProvider; metrics: Metrics }

export async function usedToday(db: Db, userId: string): Promise<number> {
  const r = await db.query<{ n: string }>(
    `SELECT count(*)::text AS n FROM ai_usage WHERE user_id = $1 AND created_at >= date_trunc('day', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'`,
    [userId],
  );
  return Number(r.rows[0].n);
}

// Every AI call goes through here, so the daily cap, the usage log and the metrics are never skipped.
// A debrief for an interview the user already finished is exempt from the cap (enforceCap: false).
export async function callAi<T>(ctx: Ctx, userId: string, kind: string, fn: (ai: AiProvider) => Promise<Result<T>>, enforceCap = true): Promise<T> {
  if (enforceCap && (await usedToday(ctx.db, userId)) >= ctx.config.AI_DAILY_LIMIT) throw new LimitError();
  const provider = ctx.ai.name;
  try {
    const { result, usage } = await fn(ctx.ai);
    await ctx.db.query('INSERT INTO ai_usage (user_id, kind, tokens_in, tokens_out) VALUES ($1, $2, $3, $4)', [userId, kind, usage.tokensIn, usage.tokensOut]);
    ctx.metrics.aiRequests.inc({ provider, kind, outcome: 'ok' });
    ctx.metrics.aiTokens.inc({ provider, direction: 'in' }, usage.tokensIn);
    ctx.metrics.aiTokens.inc({ provider, direction: 'out' }, usage.tokensOut);
    return result;
  } catch (err) {
    ctx.metrics.aiRequests.inc({ provider, kind, outcome: 'error' });
    throw err;
  }
}
