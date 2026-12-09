import { Suspense } from "react";
import { InterviewView } from "@/components/InterviewView";
export const metadata = { title: "Interview · Rehearze" };
export default function Page() {
  return <Suspense fallback={<p className="page muted">Loading…</p>}><InterviewView /></Suspense>;
}
