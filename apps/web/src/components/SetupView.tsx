"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { FOCUS, LENGTHS, ORGS, PERSONAS, ROUNDS, type Cv } from "@/lib/types";
import { Shell } from "./Shell";

export function SetupView() {
  return <Shell>{() => <Form />}</Shell>;
}

function Form() {
  const router = useRouter();
  const [cvs, setCvs] = useState<Cv[] | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [persona, setPersona] = useState<string>("friendly");
  const [focus, setFocus] = useState<string[]>(["numbers"]);
  useEffect(() => {
    api<{ cvs: Cv[] }>("/cvs").then((r) => setCvs(r.cvs.filter((c) => c.status === "ready"))).catch((e) => setError(e.message));
  }, []);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true); setError("");
    try {
      const r = await api<{ id: string }>("/interviews", { body: {
        cvId: f.get("cvId"), organisation: f.get("organisation"), role: f.get("role") ?? "", round: f.get("round"),
        persona, total: Number(f.get("total")), focus, notes: f.get("notes") ?? "", jobDescription: f.get("jobDescription") ?? "",
      } });
      router.push(`/interview?id=${r.id}`);
    } catch (err) { setError((err as Error).message); setBusy(false); }
  }

  return (
    <form onSubmit={submit} className="stack">
      <div className="stack" style={{ gap: 8 }}>
        <h1 style={{ fontSize: 34, lineHeight: 1.1 }}>Set up your interview</h1>
        <p className="sub">Choose a CV, say who you are interviewing with, and pick your interviewer.</p>
      </div>

      <div className="field">
        <label htmlFor="cvId">Your CV</label>
        <select id="cvId" name="cvId" required defaultValue="">
          <option value="" disabled>{cvs === null ? "Loading…" : cvs.length ? "Choose a CV…" : "No CV ready yet"}</option>
          {cvs?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <span className="hint">Need to add or fix one? <Link href="/dashboard">Manage your CVs</Link>.</span>
      </div>

      <div className="row">
        <div className="field">
          <label htmlFor="org">Organisation</label>
          <input id="org" type="text" name="organisation" list="orgs" required maxLength={120} placeholder="For example: Access Bank" autoComplete="off" />
          <datalist id="orgs">{ORGS.map((o) => <option key={o} value={o} />)}</datalist>
        </div>
        <div className="field">
          <label htmlFor="role">Role</label>
          <input id="role" type="text" name="role" maxLength={120} placeholder="For example: Graduate Trainee" autoComplete="off" />
        </div>
      </div>

      <div className="field">
        <label htmlFor="jd">Job description (optional)</label>
        <textarea id="jd" name="jobDescription" rows={4} maxLength={6000} placeholder="Paste the job advert if you have it. The questions will lean on it." />
      </div>

      <div className="row">
        <div className="field">
          <label htmlFor="round">Round</label>
          <select id="round" name="round" defaultValue={ROUNDS[0]}>{ROUNDS.map((r) => <option key={r}>{r}</option>)}</select>
        </div>
        <div className="field">
          <label htmlFor="len">Length</label>
          <select id="len" name="total" defaultValue="8">{LENGTHS.map((l) => <option key={l.n} value={l.n}>{l.label}</option>)}</select>
        </div>
      </div>

      <div className="field">
        <span className="label" id="p-label">Your interviewer</span>
        <div className="personas" role="group" aria-labelledby="p-label">
          {PERSONAS.map((p) => (
            <button key={p.id} type="button" className="persona" aria-pressed={persona === p.id} onClick={() => setPersona(p.id)}>
              <span className="badge">{p.initial}</span>
              <span><span className="n">{p.name}</span><br /><span className="d">{p.desc}</span><br /><span className="s">{p.sample}</span></span>
            </button>
          ))}
        </div>
        <span className="hint">Every interviewer listens to your answers and asks follow-ups, as a real one would.</span>
      </div>

      <div className="field">
        <span className="label" id="f-label">What should they focus on?</span>
        <div className="chips" role="group" aria-labelledby="f-label">
          {FOCUS.map((o) => {
            const on = focus.includes(o.id);
            return <button key={o.id} type="button" className="chip" aria-pressed={on} onClick={() => setFocus(on ? focus.filter((x) => x !== o.id) : [...focus, o.id])}>{on ? "✓ " : ""}{o.label}</button>;
          })}
        </div>
      </div>

      <div className="field">
        <label htmlFor="notes">Anything else? (optional)</label>
        <textarea id="notes" name="notes" rows={3} maxLength={500} placeholder="For example: I get nervous when asked about salary. Press me on that." />
      </div>

      {error && <p className="notice" role="alert">{error}</p>}
      <div className="field" style={{ gap: 10 }}>
        <button className="btn primary" style={{ minHeight: 56, fontSize: 17 }} disabled={busy || !cvs?.length}>{busy ? "Starting…" : "Start interview"}</button>
        <span className="fine">Your CV is sent to an AI model to run the interview. You can delete your data any time from Account.</span>
      </div>
    </form>
  );
}
