export interface User { id: string; email: string; name: string }
export interface CvAnalysis {
  summary: string;
  probes: { line: string; kind: "vague" | "strong" | "gap"; why: string }[];
  fixes: { line: string; fix: string }[];
}
export interface Cv {
  id: string; name: string; source: "upload" | "paste"; status: "pending" | "ready" | "failed";
  error: string | null; analysis: CvAnalysis | null; created_at: string;
}
export interface InterviewSummary {
  id: string; organisation: string; role: string; round: string; persona: string;
  status: "in_progress" | "finished"; questions_asked: number; total_questions: number;
  created_at: string; debrief_status: "pending" | "ready" | "failed" | null;
}
export interface Turn { idx: number; role: "interviewer" | "candidate"; text: string; move: string | null; quote: string }
export type Level = "Strong" | "Okay" | "Needs work";
export interface Debrief {
  summary: string;
  ratings: { area: string; level: Level; note: string }[];
  strongest: { question: string; why: string };
  weakest: { question: string; why: string; stronger: string };
  answers: { question: string; level: Level; worked: string; fix: string; stronger: string }[];
  cv_fixes: { line: string; fix: string }[];
  practise_next: string[];
}
export interface InterviewDetail {
  interview: InterviewSummary & { total_questions: number };
  turns: Turn[];
  debrief: { status: "pending" | "ready" | "failed"; content: Debrief | null; error: string | null } | null;
}
export const PERSONAS = [
  { id: "friendly", name: "Friendly recruiter", initial: "F", desc: "Warm and encouraging. Good for a first try.", sample: "\u201CTake your time. Tell me more about that.\u201D" },
  { id: "strict", name: "Strict recruiter", initial: "S", desc: "Direct and short on patience. Pushes for specifics.", sample: "\u201CThat is not specific enough. Give me a number.\u201D" },
  { id: "manager", name: "Hiring manager", initial: "H", desc: "Cares about results and how you work with people.", sample: "\u201CWhat was your part in that, exactly?\u201D" },
  { id: "technical", name: "Technical lead", initial: "T", desc: "Digs into how things work and why you chose them.", sample: "\u201CWhy that approach? What else did you consider?\u201D" },
] as const;
export const ROUNDS = ["HR round", "Technical round", "Panel interview"] as const;
export const LENGTHS = [
  { n: 5, label: "Short: 5 questions" },
  { n: 8, label: "Standard: 8 questions" },
  { n: 12, label: "Long: 12 questions" },
] as const;
export const ORGS = ["Access Bank", "GTBank", "Zenith Bank", "First Bank of Nigeria", "UBA", "Fidelity Bank", "Sterling Bank", "Ecobank", "Stanbic IBTC", "MTN Nigeria", "Deloitte", "KPMG"];
export const FOCUS = [
  { id: "numbers", label: "Press me on numbers" },
  { id: "gaps", label: "Ask about my gaps" },
  { id: "cv", label: "Dig into weak CV lines" },
  { id: "stories", label: "Behavioural stories" },
  { id: "depth", label: "Technical depth" },
  { id: "company", label: "Why this company" },
  { id: "salary", label: "Salary questions" },
] as const;
export const personaName = (id: string) => PERSONAS.find((p) => p.id === id)?.name ?? id;
export const lvClass = (l: string) => (/strong/i.test(l) ? "Strong" : /okay/i.test(l) ? "Okay" : "Needs");
export const lvLabel = (l: string) => (/strong/i.test(l) ? "Strong" : /okay/i.test(l) ? "Okay" : "Needs work");
