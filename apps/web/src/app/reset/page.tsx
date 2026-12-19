import { Suspense } from "react";
import { ResetForm } from "@/components/ResetForm";
export const metadata = { title: "New password · Rehearze" };
export default function Page() {
  return <Suspense fallback={<p className="page muted">Loading…</p>}><ResetForm /></Suspense>;
}
