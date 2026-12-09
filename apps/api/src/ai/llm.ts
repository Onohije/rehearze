import Anthropic from '@anthropic-ai/sdk';
import type { ZodType } from 'zod';
import { CvAnalysisSchema, DebriefSchema } from './types.js';
import type { AiProvider, CvAnalysis, Debrief, DebriefInput, Move, Result, TurnInput, TurnResult, Usage } from './types.js';
import { cvPrompt, debriefPrompt, interviewerPrompt } from './prompts.js';

export interface Completion { text: string; usage: Usage }
export type Complete = (prompt: string, maxTokens: number) => Promise<Completion>;

export function parseTurn(text: string): TurnResult | null {
  const move = /MOVE:\s*(followup|next|wrap)/i.exec(text);
  const say = /SAY:\s*([\s\S]*)$/i.exec(text);
  if (!move || !say || !say[1].trim()) return null;
  const q = /QUOTE:\s*(.*)/i.exec(text);
  let quote = q ? q[1].trim().replace(/^["'“]|["'”]$/g, '') : '';
  if (/^none$/i.test(quote)) quote = '';
  return { move: move[1].toLowerCase() as Move, quote, say: say[1].trim() };
}

export function parseJson<T>(text: string, schema: ZodType<T>): T | null {
  const a = text.indexOf('{');
  const b = text.lastIndexOf('}');
  if (a < 0 || b <= a) return null;
  try {
    const r = schema.safeParse(JSON.parse(text.slice(a, b + 1)));
    return r.success ? r.data : null;
  } catch {
    return null;
  }
}

function add(a: Usage, b: Usage): Usage {
  return { tokensIn: a.tokensIn + b.tokensIn, tokensOut: a.tokensOut + b.tokensOut };
}

// The real interviewer. It builds a prompt, asks the model, and checks the reply is in the right shape,
// retrying once if not. It does not hold any state: every call is given the whole interview so far.
export class LlmProvider implements AiProvider {
  constructor(public name: string, private complete: Complete) {}

  async interviewTurn(i: TurnInput): Promise<Result<TurnResult>> {
    let usage: Usage = { tokensIn: 0, tokensOut: 0 };
    for (let attempt = 0; attempt < 2; attempt++) {
      const c = await this.complete(
        attempt === 0 ? interviewerPrompt(i) : interviewerPrompt({ ...i, hint: 'Your last reply did not follow the format. Use the three lines exactly.' }),
        400,
      );
      usage = add(usage, c.usage);
      const turn = parseTurn(c.text);
      if (turn) return { result: turn, usage };
    }
    throw new Error('The interviewer replied in a format that could not be read.');
  }

  async debrief(i: DebriefInput): Promise<Result<Debrief>> {
    return this.json(debriefPrompt(i), DebriefSchema, 4000);
  }

  async analyseCv(i: { cv: string; organisation?: string; role?: string }): Promise<Result<CvAnalysis>> {
    return this.json(cvPrompt(i), CvAnalysisSchema, 2000);
  }

  private async json<T>(prompt: string, schema: ZodType<T>, maxTokens: number): Promise<Result<T>> {
    let usage: Usage = { tokensIn: 0, tokensOut: 0 };
    for (let attempt = 0; attempt < 2; attempt++) {
      const c = await this.complete(attempt === 0 ? prompt : `${prompt}\n\nYour last reply was not valid JSON. Reply with only the JSON object.`, maxTokens);
      usage = add(usage, c.usage);
      const value = parseJson(c.text, schema);
      if (value) return { result: value, usage };
    }
    throw new Error('The model replied with JSON that could not be read.');
  }
}

export function anthropicProvider(apiKey: string, model: string): LlmProvider {
  const client = new Anthropic({ apiKey, timeout: 60_000, maxRetries: 2 });
  return new LlmProvider('anthropic', async (prompt, maxTokens) => {
    const res = await client.messages.create({ model, max_tokens: maxTokens, messages: [{ role: 'user', content: prompt }] });
    const text = res.content.map((b) => (b.type === 'text' ? b.text : '')).join('');
    return { text, usage: { tokensIn: res.usage.input_tokens, tokensOut: res.usage.output_tokens } };
  });
}
