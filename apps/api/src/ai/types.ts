import { z } from 'zod';

export const PERSONAS = ['friendly', 'strict', 'manager', 'technical'] as const;
export type PersonaId = (typeof PERSONAS)[number];
export const FOCUS_IDS = ['numbers', 'gaps', 'cv', 'stories', 'depth', 'company', 'salary'] as const;
export const ROUNDS = ['HR round', 'Technical round', 'Panel interview'] as const;

export type Move = 'followup' | 'next' | 'wrap';
export interface TurnLine { role: 'interviewer' | 'candidate'; text: string }

export interface Setup {
  cv: string;
  organisation: string;
  role: string;
  round: string;
  persona: PersonaId;
  focus: string[];
  notes: string;
  jobDescription: string;
  total: number;
}
export interface TurnInput extends Setup {
  questionsAsked: number;
  followupsUsed: number;
  turns: TurnLine[];
  hint?: string; // set on a retry, to tell the model what it got wrong
}
export interface DebriefInput extends Setup { turns: TurnLine[] }
export interface Usage { tokensIn: number; tokensOut: number }
export interface Result<T> { result: T; usage: Usage }
export interface TurnResult { move: Move; quote: string; say: string }

const level = z.enum(['Strong', 'Okay', 'Needs work']).catch('Okay');
const text = z.string().catch('');
export const DebriefSchema = z.object({
  summary: text,
  ratings: z.array(z.object({ area: text, level, note: text })).catch([]),
  strongest: z.object({ question: text, why: text }).catch({ question: '', why: '' }),
  weakest: z.object({ question: text, why: text, stronger: text }).catch({ question: '', why: '', stronger: '' }),
  answers: z.array(z.object({ question: text, level, worked: text, fix: text, stronger: text })).catch([]),
  cv_fixes: z.array(z.object({ line: text, fix: text })).catch([]),
  practise_next: z.array(z.string()).catch([]),
});
export type Debrief = z.infer<typeof DebriefSchema>;

export const CvAnalysisSchema = z.object({
  summary: text,
  probes: z.array(z.object({
    line: text,
    kind: z.enum(['vague', 'strong', 'gap']).catch('vague'),
    why: text,
  })).catch([]),
  fixes: z.array(z.object({ line: text, fix: text })).catch([]),
});
export type CvAnalysis = z.infer<typeof CvAnalysisSchema>;

export interface AiProvider {
  name: string;
  interviewTurn(input: TurnInput): Promise<Result<TurnResult>>;
  debrief(input: DebriefInput): Promise<Result<Debrief>>;
  analyseCv(input: { cv: string; organisation?: string; role?: string }): Promise<Result<CvAnalysis>>;
}
