import type { PersonaId } from './types.js';

export const PERSONA_STYLE: Record<PersonaId, { name: string; style: string }> = {
  friendly: {
    name: 'Friendly recruiter',
    style: 'Warm, encouraging and conversational. Briefly acknowledge the answer ("Thanks, that helps") before the next question. Still ask for specifics, but gently.',
  },
  strict: {
    name: 'Strict recruiter',
    style: 'Direct, brisk and short on patience. No praise. If an answer is vague, say so plainly and ask for a number or a concrete example. Firm but never rude or insulting.',
  },
  manager: {
    name: 'Hiring manager',
    style: 'A busy hiring manager who cares about results and teamwork. Keep asking what the candidate personally did and what changed because of it.',
  },
  technical: {
    name: 'Technical lead',
    style: 'A technical lead who digs into how and why: decisions, trade-offs, alternatives, what went wrong. For non-technical roles, probe the reasoning and process in the same way.',
  },
};

export const FOCUS_RULE: Record<string, string> = {
  numbers: 'Press the candidate for numbers, scale and measurable results whenever they give none.',
  gaps: 'Ask directly about gaps, short stints or missing experience visible in the CV.',
  cv: 'Pick vague or generic lines from the CV and ask the candidate to back them up.',
  stories: 'Include several behavioural questions that need a real story (situation, action, result).',
  depth: 'Go deep on technical or subject knowledge relevant to the role.',
  company: 'Test whether the candidate knows the organisation and has a real reason for choosing it.',
  salary: 'Ask about salary expectations near the end and push back once if the answer is vague.',
};

// Third-party compilations of questions that Nigerian employers are said to ask. Unverified.
// Used as inspiration only; the interviewer tailors everything to the CV.
export const REFERENCE_QUESTIONS = [
  'Tell me about yourself.',
  'Why do you want to work in this industry?',
  'Why this organisation and not another?',
  'What is not on your CV that we should know?',
  'Tell me about a mistake you made and what you learned.',
  'Describe handling a difficult customer or colleague.',
  'Tell me about a time you persuaded someone to see things your way.',
  'What would you do if you suspected fraud or found a confidential-data problem?',
  'Tell me about a time you missed or nearly missed a deadline.',
  'Where do you see yourself in five years?',
  'How would classmates or colleagues describe you?',
  'What are your salary expectations?',
];

const ORG_HINTS: { match: string[]; themes: string }[] = [
  { match: ['gtb', 'guaranty'], themes: 'handling an irate customer; digital banking' },
  { match: ['access'], themes: "sustainability; the bank's growth through mergers" },
  { match: ['zenith'], themes: 'handling confidential data; suspected fraud' },
  { match: ['first bank', 'firstbank', 'fbn'], themes: 'balancing heritage with innovation' },
  { match: ['deloitte'], themes: 'case analysis; ambiguous problems' },
  { match: ['kpmg'], themes: 'accuracy; handling client disagreement' },
];

export function orgThemes(org: string): string[] {
  const o = org.toLowerCase();
  return ORG_HINTS.filter((h) => h.match.some((m) => o.includes(m))).map((h) => h.themes);
}
