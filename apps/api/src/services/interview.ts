import type { Ctx } from './ai-runner.js';
import { callAi } from './ai-runner.js';
import type { Move, Setup, TurnLine, TurnResult } from '../ai/types.js';

export const MAX_FOLLOWUPS_PER_QUESTION = 3;

export interface InterviewState {
  total_questions: number;
  questions_asked: number;
  followups_used: number;
}

export function norm(s: string): string {
  return s.toLowerCase().replace(/\s+/g, ' ').trim();
}

// Rules the model's reply must satisfy. Returns a hint describing the first broken rule, or null if fine.
export function checkTurn(t: TurnResult, st: InterviewState, lastAnswer: string): string | null {
  if (!t.say.trim()) return 'Your reply was empty. Reply in the required format.';
  if (t.say.length > 700) return 'Your reply was too long. Ask ONE short question.';
  if (t.move === 'followup') {
    if (st.followups_used >= MAX_FOLLOWUPS_PER_QUESTION) return 'You have used all follow-ups for this question. Move on.';
    if (!t.quote.trim() || !norm(lastAnswer).includes(norm(t.quote))) {
      return 'For a follow-up, QUOTE must be copied exactly from the candidate\'s latest answer.';
    }
  }
  if (t.move === 'next' && st.questions_asked >= st.total_questions) return 'The interview has reached its question limit. Wrap up.';
  return null;
}

// If the model still breaks the rules after one retry, we correct the move ourselves
// so that the interview can never run past its limits or loop forever.
export function coerceTurn(t: TurnResult, st: InterviewState, lastAnswer: string): TurnResult {
  let move: Move = t.move;
  if (move === 'followup' && (st.followups_used >= MAX_FOLLOWUPS_PER_QUESTION || !norm(lastAnswer).includes(norm(t.quote)) || !t.quote.trim())) {
    move = st.questions_asked >= st.total_questions ? 'wrap' : 'next';
  }
  if (move === 'next' && st.questions_asked >= st.total_questions) move = 'wrap';
  let say = t.say.trim().slice(0, 700);
  if (!say) say = move === 'wrap' ? 'Thank you, that is all my questions. Well done.' : 'Let us move on. Tell me about a time you handled a difficult situation at work.';
  return { move, quote: move === 'followup' ? t.quote : '', say };
}

export async function nextTurn(
  ctx: Ctx, userId: string, setup: Setup, st: InterviewState, turns: TurnLine[], lastAnswer: string,
): Promise<TurnResult> {
  const input = { ...setup, questionsAsked: st.questions_asked, followupsUsed: st.followups_used, turns };
  const first = await callAi(ctx, userId, 'turn', (ai) => ai.interviewTurn(input));
  const problem = checkTurn(first, st, lastAnswer);
  if (!problem) return first;
  ctx.config.NODE_ENV !== 'test' && ctx.metrics.aiRequests.inc({ provider: ctx.ai.name, kind: 'turn', outcome: 'rule_retry' });
  const second = await callAi(ctx, userId, 'turn', (ai) => ai.interviewTurn({ ...input, hint: problem }));
  return checkTurn(second, st, lastAnswer) ? coerceTurn(second, st, lastAnswer) : second;
}

// Applies the interviewer's move to the counters.
export function applyMove(st: InterviewState, move: Move): InterviewState {
  if (move === 'followup') return { ...st, followups_used: st.followups_used + 1 };
  if (move === 'next') return { ...st, questions_asked: st.questions_asked + 1, followups_used: 0 };
  return st;
}
