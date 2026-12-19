"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { api, upload } from "@/lib/api";
import { personaName, type Cv, type InterviewSummary } from "@/lib/types";
import { Shell } from "./Shell";

const ACCEPT = ".pdf,.docx,.txt,.md,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain,text/markdown";

export function DashboardView() {
  return <Shell>{(u) => <Inner name={u.name} />}</Shell>;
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
    <main className="stack">
      <div className="stack" style={{ gap: 8 }}>
        <h1 style={{ fontSize: 34, lineHeight: 1.1 }}>Hello, {name}</h1>
        <p className="sub">Add your CV, then practise. The interviewer will question you about what you actually wrote.</p>
      </div>
      {error && <p className="notice" role="alert">{error}</p>}

      <section className="stack" style={{ gap: 12 }}>
        <h2 style={{ fontSize: 22 }}>Your CVs</h2>
        <div className="row" style={{ gap: 10 }}>
          <label className="btn primary" style={{ flex: "0 0 auto" }}>
            {busy ? "Working…" : "Upload a CV"}
            <input type="file" accept={ACCEPT} onChange={onFile} hidden disabled={busy} />
          </label>
          <button type="button" className="btn" style={{ flex: "0 0 auto" }} onClick={() => setShowPaste(!showPaste)}>{showPaste ? "Cancel" : "Paste text instead"}</button>
        </div>
        <span className="hint">PDF, Word (.docx) or text, up to 5 MB. A scanned image of a CV cannot be read: paste the text instead.</span>
        {showPaste && (
          <div className="field">
            <label htmlFor="paste">Your CV (paste the text)</label>
            <textarea id="paste" rows={9} value={paste} onChange={(e) => setPaste(e.target.value)} placeholder="Paste the text of your CV here. Include your education, work or internship experience, projects and skills." />
            <span className="hint">{paste.length} characters. Aim for at least 300.</span>
            <button type="button" className="btn primary" disabled={busy || paste.trim().length < 50} onClick={savePaste}>Save CV</button>
          </div>
        )}
        {cvs === null ? <p className="hint">Loading…</p> : cvs.length === 0 ? <p className="hint">No CV yet.</p> : (
          <div className="cvs">
            {cvs.map((c) => (
              <div className="cvitem" key={c.id}>
                <div className="top">
                  <b>{c.name}</b>
                  <span style={{ display: "flex", gap: 12, alignItems: "center" }}>
                    <span className={`pill ${c.status}`}>{c.status === "pending" ? "Reading…" : c.status === "ready" ? "Ready" : "Could not read"}</span>
                    <button type="button" className="link" onClick={() => removeCv(c.id)}>Delete</button>
                  </span>
                </div>
                {c.status === "failed" && <p className="error">{c.error}</p>}
                {c.analysis?.summary && (
                  <details>
                    <summary>What an interviewer will notice</summary>
                    <div className="stack" style={{ gap: 8, marginTop: 8 }}>
                      <p>{c.analysis.summary}</p>
                      {c.analysis.probes.length > 0 && <ul className="points">{c.analysis.probes.map((p, i) => <li key={i}><i>{p.line}</i>: {p.why}</li>)}</ul>}
                      {c.analysis.fixes.length > 0 && <div className="stack" style={{ gap: 6 }}><b>Suggested fixes</b>{c.analysis.fixes.map((f, i) => <div key={i}><p className="fine"><i>“{f.line}”</i></p><p>{f.fix}</p></div>)}</div>}
                    </div>
                  </details>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="stack" style={{ gap: 12 }}>
        {ready.length > 0
          ? <Link className="btn primary" href="/setup" style={{ minHeight: 56, fontSize: 17 }}>Start a mock interview</Link>
          : <p className="hint">Add a CV to start a mock interview.</p>}
      </section>

      <section className="stack" style={{ gap: 10 }}>
        <h2 style={{ fontSize: 22 }}>Past practice</h2>
        {interviews === null ? <p className="hint">Loading…</p> : interviews.length === 0 ? <p className="hint">Nothing yet.</p> : (
          <div className="past">
            {interviews.map((i) => (
              <div className="item" key={i.id}>
                <Link href={`/interview?id=${i.id}`}>
                  <b>{i.role || "Interview"} · {i.organisation}</b>
                  <small>{i.round} · {personaName(i.persona)} · {new Date(i.created_at).toLocaleDateString()} · {i.status === "in_progress" ? `in progress (${i.questions_asked}/${i.total_questions})` : i.debrief_status === "ready" ? "debrief ready" : i.debrief_status === "failed" ? "debrief failed" : "writing debrief…"}</small>
                </Link>
                <button type="button" className="link" onClick={() => removeInterview(i.id)}>Delete</button>
              </div>
            ))}
          </div>
        )}
      </section>
    </main>
  );
}
