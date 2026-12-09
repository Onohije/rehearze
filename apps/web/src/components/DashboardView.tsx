"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { api, upload } from "@/lib/api";
import type { Cv, InterviewSummary } from "@/lib/types";
import { Shell } from "./Shell";

const ACCEPT = ".pdf,.docx,.txt,.md,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain,text/markdown";

export function DashboardView() {
  return <Shell title="Dashboard">{(u) => <Inner name={u.name} />}</Shell>;
}

function Inner({ name }: { name: string }) {
  const [cvs, setCvs] = useState<Cv[] | null>(null);
  const [interviews, setInterviews] = useState<InterviewSummary[] | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [paste, setPaste] = useState("");
  const [showPaste, setShowPaste] = useState(false);

  // Bumping `tick` makes the effect below fetch again.
  const [tick, setTick] = useState(0);
  const refresh = useCallback(async () => { setTick((t) => t + 1); }, []);
  useEffect(() => {
    let live = true;
    Promise.all([api<{ cvs: Cv[] }>("/cvs"), api<{ interviews: InterviewSummary[] }>("/interviews")])
      .then(([c, i]) => { if (live) { setCvs(c.cvs); setInterviews(i.interviews); } })
      .catch((e: Error) => { if (live) setError(e.message); });
    return () => { live = false; };
  }, [tick]);

  // While a CV is still being read by the worker, check again every 2 seconds.
  const waiting = cvs?.some((c) => c.status === "pending") || interviews?.some((i) => i.status === "finished" && i.debrief_status === "pending");
  useEffect(() => {
    if (!waiting) return;
    const t = setInterval(() => void refresh(), 2000);
    return () => clearInterval(t);
  }, [waiting, refresh]);

  async function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setBusy(true); setError("");
    try { await upload("/cvs", file); await refresh(); } catch (err) { setError((err as Error).message); }
    setBusy(false);
  }
  async function savePaste() {
    setBusy(true); setError("");
    try { await api("/cvs", { body: { text: paste } }); setPaste(""); setShowPaste(false); await refresh(); } catch (err) { setError((err as Error).message); }
    setBusy(false);
  }
  async function removeCv(id: string) {
    if (!confirm("Delete this CV? Interviews you already did keep their own copy.")) return;
    await api(`/cvs/${id}`, { method: "DELETE" }).catch((e) => setError(e.message));
    await refresh();
  }
  async function removeInterview(id: string) {
    if (!confirm("Delete this interview and its debrief?")) return;
    await api(`/interviews/${id}`, { method: "DELETE" }).catch((e) => setError(e.message));
    await refresh();
  }

  const ready = cvs?.filter((c) => c.status === "ready") ?? [];
  return (
    <>
      <p className="lead">Hello, {name}.</p>
      {error && <p className="error" role="alert">{error}</p>}

      <section className="card">
        <h2>Your CVs</h2>
        <div className="row">
          <label className="button primary">
            {busy ? "Working…" : "Upload a CV"}
            <input type="file" accept={ACCEPT} onChange={onFile} hidden disabled={busy} />
          </label>
          <button onClick={() => setShowPaste(!showPaste)}>{showPaste ? "Cancel" : "Paste text instead"}</button>
        </div>
        <p className="hint">PDF, Word (.docx) or text, up to 5 MB. Scanned images of a CV cannot be read: paste the text instead.</p>
        {showPaste && (
          <div className="stack">
            <textarea rows={8} value={paste} onChange={(e) => setPaste(e.target.value)} placeholder="Paste your CV text here" />
            <button className="primary" disabled={busy || paste.trim().length < 50} onClick={savePaste}>Save CV</button>
          </div>
        )}
        {cvs === null ? <p className="muted">Loading…</p> : cvs.length === 0 ? <p className="muted">No CV yet.</p> : (
          <ul className="list">
            {cvs.map((c) => (
              <li key={c.id}>
                <div className="between">
                  <strong>{c.name}</strong>
                  <span>
                    <span className={`pill ${c.status}`}>{c.status === "pending" ? "Reading…" : c.status === "ready" ? "Ready" : "Could not read"}</span>{" "}
                    <button className="link" onClick={() => removeCv(c.id)}>Delete</button>
                  </span>
                </div>
                {c.status === "failed" && <p className="error">{c.error}</p>}
                {c.analysis?.summary && <details><summary>What an interviewer will notice</summary>
                  <p>{c.analysis.summary}</p>
                  {c.analysis.probes.length > 0 && <ul>{c.analysis.probes.map((p, i) => <li key={i}><em>{p.line}</em>: {p.why}</li>)}</ul>}
                  {c.analysis.fixes.length > 0 && <><h3>Suggested fixes</h3><ul>{c.analysis.fixes.map((f, i) => <li key={i}><em>{f.line}</em><br />{f.fix}</li>)}</ul></>}
                </details>}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="card">
        <div className="between"><h2>Interviews</h2>
          {ready.length > 0 ? <Link className="button primary" href="/setup">Start a mock interview</Link> : <span className="hint">Add a CV to start</span>}
        </div>
        {interviews === null ? <p className="muted">Loading…</p> : interviews.length === 0 ? <p className="muted">None yet.</p> : (
          <ul className="list">
            {interviews.map((i) => (
              <li key={i.id} className="between">
                <span>
                  <Link href={`/interview?id=${i.id}`}><strong>{i.organisation}</strong>{i.role ? ` · ${i.role}` : ""}</Link><br />
                  <span className="hint">{i.round} · {new Date(i.created_at).toLocaleDateString()} · {i.status === "in_progress" ? `in progress (${i.questions_asked}/${i.total_questions})` : i.debrief_status === "ready" ? "debrief ready" : i.debrief_status === "failed" ? "debrief failed" : "writing debrief…"}</span>
                </span>
                <button className="link" onClick={() => removeInterview(i.id)}>Delete</button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
