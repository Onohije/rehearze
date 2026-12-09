import type { AiProvider, CvAnalysis, Debrief, DebriefInput, Result, TurnInput, TurnLine, TurnResult } from './types.js';

// A scripted interviewer that needs no API key and costs nothing.
// It is used in tests and in the CI pipeline, and for running the app locally.
// It still follows the real rules: it quotes the candidate and stops after 2 follow-ups.
const NO_USAGE = { tokensIn: 0, tokensOut: 0 };
const SKIPPED = '(I skip this question.)';

function questionBank(i: TurnInput): string[] {
  const where = i.role ? `${i.role} at ${i.organisation}` : i.organisation;
  const q = [
    `Why do you want to work as ${where}?`,
    'Tell me about a time you made a mistake. What happened and what did you do about it?',
    'Describe a time you dealt with a difficult person, such as a customer or a teammate.',
    'Tell me about a time you had to meet a tight deadline.',
    'What would you do if you suspected a colleague of breaking a rule? Walk me through it.',
    'What is the one thing on your CV you are proudest of, and why?',
    'Where do you see yourself in five years?',
    'Is there anything that is not on your CV that we should know?',
  ];
  if (i.focus.includes('salary')) q.push('What are your salary expectations?');
  return q;
}

function lastAnswer(turns: TurnLine[]): string {
  return [...turns].reverse().find((t) => t.role === 'candidate')?.text ?? '';
}

export class FakeProvider implements AiProvider {
  name = 'fake';

  async interviewTurn(i: TurnInput): Promise<Result<TurnResult>> {
    if (i.turns.length === 0) {
      return { usage: NO_USAGE, result: { move: 'next', quote: '', say: 'Hello, and thanks for making time today. To start, please tell me about yourself.' } };
    }
    const answer = lastAnswer(i.turns).trim();
    const words = answer.split(/\s+/).filter(Boolean);
    const hasNumber = /\d/.test(answer);
    const skipped = answer === SKIPPED;

    if (!skipped && i.followupsUsed < 2 && (words.length < 20 || (!hasNumber && words.length < 80))) {
      const quote = words.slice(0, 10).join(' ');
      const say = i.followupsUsed === 0
        ? `You said "${quote}". Can you give me a specific example, with a number or a result?`
        : 'What was your own part in that, exactly?';
      return { usage: NO_USAGE, result: { move: 'followup', quote, say } };
    }
    if (i.questionsAsked >= i.total) {
      return { usage: NO_USAGE, result: { move: 'wrap', quote: '', say: 'Thank you, that is all my questions. You will hear from us soon.' } };
    }
    const bank = questionBank(i);
    return { usage: NO_USAGE, result: { move: 'next', quote: '', say: bank[(i.questionsAsked - 1) % bank.length] } };
  }

  async debrief(i: DebriefInput): Promise<Result<Debrief>> {
    // Group the transcript into one block per main question.
    const groups: { question: string; answers: string[] }[] = [];
    for (const t of i.turns) {
      if (t.role === 'interviewer' && (groups.length === 0 || !/^You said|^What was your own part/.test(t.text))) {
        groups.push({ question: t.text, answers: [] });
      } else if (t.role === 'candidate' && groups.length) {
        groups[groups.length - 1].answers.push(t.text);
      }
    }
    const answers = groups.filter((g) => g.answers.length).map((g) => {
      const all = g.answers.join(' ');
      const skipped = all.includes(SKIPPED);
      const specific = /\d/.test(all) && all.split(/\s+/).length >= 25;
      return {
        question: g.question,
        level: skipped ? ('Needs work' as const) : specific ? ('Strong' as const) : ('Okay' as const),
        worked: skipped ? 'You skipped this one.' : specific ? 'You gave detail and a number.' : 'You answered the question.',
        fix: specific ? '' : 'Add a number or a concrete result.',
        stronger: specific ? '' : 'Start with the situation, then what you did, then the result: [your real number].',
      };
    });
    const weakest = answers.find((a) => a.level === 'Needs work') ?? answers.find((a) => a.level === 'Okay') ?? answers[0];
    const strongest = answers.find((a) => a.level === 'Strong') ?? answers[0];
    return {
      usage: NO_USAGE,
      result: {
        summary: `You answered ${answers.length} question(s) for ${i.organisation}. This is a sample debrief from the built-in test interviewer.`,
        ratings: [
          { area: 'Specific', level: 'Okay', note: 'Sample rating.' },
          { area: 'Structured', level: 'Okay', note: 'Sample rating.' },
          { area: 'Relevant to the role', level: 'Okay', note: 'Sample rating.' },
          { area: 'Handling follow-ups', level: 'Okay', note: 'Sample rating.' },
        ],
        strongest: { question: strongest?.question ?? '', why: strongest?.worked ?? '' },
        weakest: { question: weakest?.question ?? '', why: weakest?.fix ?? '', stronger: weakest?.stronger ?? '' },
        answers,
        cv_fixes: [],
        practise_next: ['Give a number in every example.'],
      },
    };
  }

  async analyseCv(i: { cv: string }): Promise<Result<CvAnalysis>> {
    const lines = i.cv.split('\n').map((l) => l.replace(/^[-*•\s]+/, '').trim()).filter((l) => l.length > 35);
    const vague = lines.filter((l) => !/\d/.test(l)).slice(0, 4);
    const strong = lines.filter((l) => /\d/.test(l)).slice(0, 2);
    return {
      usage: NO_USAGE,
      result: {
        summary: `This CV has ${lines.length} substantial lines. This is a sample analysis from the built-in test interviewer.`,
        probes: [
          ...vague.map((line) => ({ line, kind: 'vague' as const, why: 'No number or result. Expect to be asked for one.' })),
          ...strong.map((line) => ({ line, kind: 'strong' as const, why: 'Has a number. Be ready to explain it.' })),
        ],
        fixes: vague.slice(0, 2).map((line) => ({ line, fix: 'Add a measurable result: [your real number].' })),
      },
    };
  }
}
