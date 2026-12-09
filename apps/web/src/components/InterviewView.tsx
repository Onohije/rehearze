"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";
import type { Debrief, InterviewDetail } from "@/lib/types";
import { Shell } from "./Shell";

export function InterviewView() {
  const id = useSearchParams().get("id");
  return <Shell>{() => (id ? <Room id={id} /> : <p>No interview selected. <Link href="/dashboard">Back to dashboard</Link></p>)}</Shell>;
}

function Room({ id }: { id: string }) {
  const [data, setData] = useState<InterviewDetail | null>(null);
  const [error, setError] = useState("");
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);

  // Bumping `tick` makes the effect below fetch again.
  const [tick, setTick] = useState(0);
  const load = useCallback(async () => { setTick((t) => t + 1); }, []);
  useEffect(() => {
    let live = true;
    api<InterviewDetail>(`/interviews/${id}`)
      .then((d) => { if (live) setData(d); })
      .catch((e: Error) => { if (live) setError(e.message); });
    return () => { live = false; };
  }, [id, tick]);

  const finished = data?.interview.status === "finished";
  const debrief = data?.debrief;
  // After the interview ends, the worker writes the debrief. Check every 2 seconds until it is ready.
  useEffect(() => {
    if (!finished || debrief?.status === "ready" || debrief?.status === "failed") return;
    const t = setInterval(() => void load(), 2000);
    return () => clearInterval(t);
  }, [finished, debrief?.status, load]);
  useEffect(() => { endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" }); }, [data?.turns.length]);

  async function send(skip = false) {
    setSending(true); setError("");
    try {
      await api(`/interviews/${id}/answer`, { body: { text: skip ? "" : text, skip } });
      setText("");
      await load();
    } catch (e) { setError((e as Error).message); }
    setSending(false);
  }
  async function endEarly() {
    if (!confirm("End the interview now and get your debrief?")) return;
    setSending(true);
    try { await api(`/interviews/${id}/finish`, { body: {} }); await load(); } catch (e) { setError((e as Error).message); }
    setSending(false);
  }
  async function retry() {
    try { await api(`/interviews/${id}/debrief/retry`, { body: {} }); await load(); } catch (e) { setError((e as Error).message); }
  }

  if (!data) return error ? <p className="error">{error} <Link href="/dashboard">Back</Link></p> : <p className="muted">Loading…</p>;
  const { interview, turns } = data;

  return (
    <>
      <h1>{interview.organisation}{interview.role ? ` · ${interview.role}` : ""}</h1>
      <p className="hint">{interview.round} · question {Math.min(interview.questions_asked, interview.total_questions)} of {interview.total_questions}</p>

      <div className="chat" aria-live="polite">
        {turns.map((t) => (
          <div key={t.idx} className={`bubble ${t.role}`}>
            <span className="who">{t.role === "interviewer" ? "Interviewer" : "You"}</span>
            {t.role === "interviewer" && t.move === "followup" && t.quote && <p className="quote">You said: “{t.quote}”</p>}
            <p>{t.text}</p>
          </div>
        ))}
        {sending && <div className="bubble interviewer"><span className="who">Interviewer</span><p className="muted">Thinking…</p></div>}
        <div ref={endRef} />
      </div>

      {error && <p className="error" role="alert">{error}</p>}

      {!finished && (
        <div className="stack">
          <textarea rows={5} value={text} onChange={(e) => setText(e.target.value)} disabled={sending} placeholder="Type your answer as you would say it…" maxLength={4000} />
          <div className="row">
            <button className="primary" disabled={sending || !text.trim()} onClick={() => send(false)}>Send answer</button>
            <button disabled={sending} onClick={() => send(true)}>Skip this question</button>
            <button className="link" disabled={sending} onClick={endEarly}>End and get debrief</button>
          </div>
        </div>
      )}

      {finished && (
        <section className="card">
          <h2>Debrief</h2>
          {(!debrief || debrief.status === "pending") && <p className="muted">Writing your debrief… this takes a few seconds.</p>}
          {debrief?.status === "failed" && <><p className="error">The debrief could not be written. {debrief.error}</p><button onClick={retry}>Try again</button></>}
          {debrief?.status === "ready" && debrief.content && <DebriefView d={debrief.content} />}
        </section>
      )}
      <p><Link href="/dashboard">← Back to dashboard</Link></p>
    </>
  );
}

function DebriefView({ d }: { d: Debrief }) {
  return (
    <div className="stack">
      <p>{d.summary}</p>
      {d.ratings.length > 0 && (
        <table className="table"><tbody>
          {d.ratings.map((r, i) => <tr key={i}><th>{r.area}</th><td><span className={`pill lvl-${r.level.replace(" ", "-")}`}>{r.level}</span></td><td>{r.note}</td></tr>)}
        </tbody></table>
      )}
      {d.strongest.question && <div><h3>Your strongest answer</h3><p><em>{d.strongest.question}</em></p><p>{d.strongest.why}</p></div>}
      {d.weakest.question && <div><h3>The one to work on</h3><p><em>{d.weakest.question}</em></p><p>{d.weakest.why}</p>{d.weakest.stronger && <p className="example"><strong>A stronger version:</strong> {d.weakest.stronger}</p>}</div>}
      {d.answers.length > 0 && <div><h3>Question by question</h3>
        {d.answers.map((a, i) => (
          <details key={i}><summary>{a.question} <span className={`pill lvl-${a.level.replace(" ", "-")}`}>{a.level}</span></summary>
            {a.worked && <p><strong>What worked:</strong> {a.worked}</p>}
            {a.fix && <p><strong>What to fix:</strong> {a.fix}</p>}
            {a.stronger && <p className="example"><strong>A stronger version:</strong> {a.stronger}</p>}
          </details>
        ))}</div>}
      {d.cv_fixes.length > 0 && <div><h3>CV fixes</h3><ul>{d.cv_fixes.map((f, i) => <li key={i}><em>{f.line}</em><br />{f.fix}</li>)}</ul></div>}
      {d.practise_next.length > 0 && <div><h3>Practise next</h3><ul>{d.practise_next.map((p, i) => <li key={i}>{p}</li>)}</ul></div>}
    </div>
  );
}
