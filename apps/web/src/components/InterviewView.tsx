"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";
import { lvClass, lvLabel, personaName, type Debrief, type InterviewDetail } from "@/lib/types";
import { Composer } from "./Composer";
import { Shell } from "./Shell";

export function InterviewView() {
  const id = useSearchParams().get("id");
  return <Shell>{() => (id ? <Room id={id} /> : <p className="notice">No interview selected. <Link href="/dashboard">Back to home</Link></p>)}</Shell>;
}

function Dots() { return <span className="dots" aria-hidden="true"><span /><span /><span /></span>; }

function Room({ id }: { id: string }) {
  const [data, setData] = useState<InterviewDetail | null>(null);
  const [error, setError] = useState("");
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [copyMsg, setCopyMsg] = useState("");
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
  useEffect(() => { endRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" }); }, [data?.turns.length, sending]);

  async function send(skip = false) {
    if (sending || (!skip && !text.trim())) return;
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

  if (!data) return error ? <p className="notice">{error} <Link href="/dashboard">Back</Link></p> : <p className="hint">Loading…</p>;
  const { interview, turns } = data;
  const persona = personaName(interview.persona);
  const answered = Math.max(interview.questions_asked - (finished ? 0 : 1), 0);
  const pct = finished ? 100 : Math.round((answered / interview.total_questions) * 100);
  const lastInterviewer = [...turns].reverse().find((t) => t.role === "interviewer")?.idx;

  if (finished) {
    return (
      <main className="stack">
        <div className="stack" style={{ gap: 6 }}>
          <h1 style={{ fontSize: 32, lineHeight: 1.1 }}>Your debrief</h1>
          <p className="sub">{interview.role ? `${interview.role} · ` : ""}{interview.organisation} · {interview.round} · {persona}</p>
        </div>
        <div className="stack">
          {(!debrief || debrief.status === "pending") && <div className="thinking"><Dots /> Reading your interview and writing the debrief…</div>}
          {debrief?.status === "failed" && <div className="notice">{debrief.error || "Could not write the debrief."} <button type="button" className="link" onClick={retry}>Try again</button></div>}
          {debrief?.status === "ready" && debrief.content && <DebriefView d={debrief.content} />}
        </div>
        {error && <p className="notice" role="alert">{error}</p>}
        <div className="row">
          <Link className="btn primary" href="/setup">Practise again</Link>
          {debrief?.status === "ready" && debrief.content && (
            <button type="button" className="btn" onClick={() => {
              navigator.clipboard.writeText(debriefText(debrief.content!)).then(() => setCopyMsg("Copied."), () => setCopyMsg("Copy was blocked. Select the text on the page and copy it yourself."));
            }}>Copy debrief as text</button>
          )}
          <Link className="btn" href="/dashboard">Home</Link>
        </div>
        <span className="fine" aria-live="polite">{copyMsg}</span>
      </main>
    );
  }

  return (
    <main>
      <div className="roombar">
        <div className="top">
          <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
            <span className="tag">{persona}</span>
            <span className="tag soft">{interview.round} · {interview.organisation}</span>
          </div>
          <button type="button" className="btn small danger" disabled={sending} onClick={endEarly}>End interview</button>
        </div>
        <div style={{ fontSize: 14, fontWeight: 600 }}>Question {Math.max(Math.min(interview.questions_asked, interview.total_questions), 1)} of {interview.total_questions}</div>
        <div className="progress" role="img" aria-label={`${answered} of ${interview.total_questions} questions answered`}><i style={{ width: `${pct}%` }} /></div>
      </div>

      <div className="log" aria-live="polite">
        {turns.map((t) => t.role === "interviewer" ? (
          <div key={t.idx} className={`msg i${t.idx === lastInterviewer ? " current" : ""}`}>
            <div className="who">{persona}{t.move === "followup" && <span className="tag fu">Follow-up</span>}</div>
            {t.move === "followup" && t.quote && <div className="quote"><b>You said:</b> “{t.quote}”</div>}
            <div className="say">{t.text}</div>
          </div>
        ) : (
          <div key={t.idx} className="msg c"><div className="who">You</div><div className="say">{t.text}</div></div>
        ))}
        {sending && <div className="thinking"><Dots /> Interviewer is listening and thinking…</div>}
        {error && <div className="notice">{error}</div>}
        <div ref={endRef} />
      </div>

      <Composer text={text} setText={setText} sending={sending} onSend={() => send(false)} onSkip={() => send(true)}
        question={turns.find((t) => t.idx === lastInterviewer)?.text ?? ""} questionKey={lastInterviewer ?? -1} />
    </main>
  );
}

function Card({ children }: { children: React.ReactNode }) { return <section className="card">{children}</section>; }
const Better = ({ text }: { text: string }) => <div className="better"><b>A stronger version</b>{text}</div>;

function DebriefView({ d }: { d: Debrief }) {
  return (
    <>
      {d.summary && <Card><h3>In short</h3><p>{d.summary}</p></Card>}
      {d.ratings.length > 0 && (
        <Card><h3>How you did</h3>
          <div className="ratings">
            {d.ratings.map((r, i) => (
              <div className="rate" key={i}><b>{r.area}</b><span className={`lv ${lvClass(r.level)}`}>{lvLabel(r.level)}</span><span style={{ color: "var(--ink2)", fontSize: 14 }}>{r.note}</span></div>
            ))}
          </div>
        </Card>
      )}
      {d.strongest.question && <Card><h3>Your strongest answer</h3><p><b>{d.strongest.question}</b></p><p style={{ color: "var(--ink2)" }}>{d.strongest.why}</p></Card>}
      {d.weakest.question && <Card><h3>Work on this one first</h3><p><b>{d.weakest.question}</b></p><p style={{ color: "var(--ink2)" }}>{d.weakest.why}</p>{d.weakest.stronger && <Better text={d.weakest.stronger} />}</Card>}
      {d.answers.length > 0 && (
        <Card><h3>Answer by answer</h3>
          {d.answers.map((a, i) => (
            <div key={i} className="stack" style={{ gap: 8, paddingTop: 12, borderTop: "1px solid var(--line)" }}>
              <div style={{ display: "flex", gap: 10, alignItems: "flex-start", justifyContent: "space-between" }}><b>{a.question}</b><span className={`lv ${lvClass(a.level)}`} style={{ flex: "none" }}>{lvLabel(a.level)}</span></div>
              {a.worked && <p style={{ color: "var(--ink2)" }}><b>What worked:</b> {a.worked}</p>}
              {a.fix && <p style={{ color: "var(--ink2)" }}><b>What to fix:</b> {a.fix}</p>}
              {a.stronger && <Better text={a.stronger} />}
            </div>
          ))}
        </Card>
      )}
      {d.cv_fixes.length > 0 && <Card><h3>Changes to make on your CV</h3>{d.cv_fixes.map((f, i) => <div key={i} style={{ paddingTop: 8 }}><p className="fine" style={{ fontStyle: "italic" }}>“{f.line}”</p><p>{f.fix}</p></div>)}</Card>}
      {d.practise_next.length > 0 && <Card><h3>Practise next</h3><ul style={{ margin: 0, paddingLeft: 20, display: "flex", flexDirection: "column", gap: 6 }}>{d.practise_next.map((p, i) => <li key={i}>{p}</li>)}</ul></Card>}
      <p className="fine">This debrief was written by an AI from your transcript. Check any suggested wording against what is true for you before using it.</p>
    </>
  );
}

function debriefText(d: Debrief): string {
  const L: string[] = ["REHEARZE DEBRIEF"];
  if (d.summary) L.push("\n" + d.summary);
  d.ratings.forEach((r) => L.push(`- ${r.area}: ${lvLabel(r.level)}. ${r.note}`));
  if (d.strongest.question) L.push(`\nStrongest: ${d.strongest.question}\n${d.strongest.why}`);
  if (d.weakest.question) L.push(`\nWork on first: ${d.weakest.question}\n${d.weakest.why}${d.weakest.stronger ? "\nStronger version: " + d.weakest.stronger : ""}`);
  d.answers.forEach((a) => L.push(`\nQ: ${a.question} [${lvLabel(a.level)}]\nWorked: ${a.worked}\nFix: ${a.fix}${a.stronger ? "\nStronger: " + a.stronger : ""}`));
  d.cv_fixes.forEach((f) => L.push(`\nCV: "${f.line}"\n${f.fix}`));
  if (d.practise_next.length) L.push("\nPractise next:\n" + d.practise_next.map((p) => "- " + p).join("\n"));
  return L.join("\n");
}
