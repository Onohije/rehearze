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
  { id: "friendly", label: "Friendly HR", note: "Warm and encouraging, but still probes." },
  { id: "strict", label: "Strict recruiter", note: "Direct, short, wants evidence." },
  { id: "manager", label: "Hiring manager", note: "Practical, asks how you would do the job." },
  { id: "technical", label: "Technical interviewer", note: "Goes into depth on how things work." },
] as const;
export const ROUNDS = ["HR round", "Technical round", "Panel interview"] as const;
export const FOCUS = [
  { id: "numbers", label: "Push me for numbers and results" },
  { id: "gaps", label: "Ask about gaps or weak spots in my CV" },
  { id: "cv", label: "Stay close to what is written on my CV" },
  { id: "stories", label: "Ask for specific stories (STAR)" },
  { id: "depth", label: "Go deeper on my technical answers" },
  { id: "company", label: "Test what I know about the company" },
  { id: "salary", label: "Include a salary question" },
] as const;
