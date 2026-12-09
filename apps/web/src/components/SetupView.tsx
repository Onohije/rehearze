"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { FOCUS, PERSONAS, ROUNDS, type Cv } from "@/lib/types";
import { Shell } from "./Shell";

export function SetupView() {
  return <Shell title="New mock interview">{() => <Form />}</Shell>;
}

function Form() {
  const router = useRouter();
  const [cvs, setCvs] = useState<Cv[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [focus, setFocus] = useState<string[]>(["numbers"]);
  useEffect(() => { api<{ cvs: Cv[] }>("/cvs").then((r) => setCvs(r.cvs.filter((c) => c.status === "ready"))).catch((e) => setError(e.message)); }, []);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true); setError("");
    try {
      const r = await api<{ id: string }>("/interviews", { body: {
        cvId: f.get("cvId"), organisation: f.get("organisation"), role: f.get("role") ?? "", round: f.get("round"),
        persona: f.get("persona"), total: Number(f.get("total")), focus, notes: f.get("notes") ?? "", jobDescription: f.get("jobDescription") ?? "",
      } });
      router.push(`/interview?id=${r.id}`);
    } catch (err) { setError((err as Error).message); setBusy(false); }
  }

  return (
    <form onSubmit={submit} className="stack card">
      <label>Which CV?
        <select name="cvId" required defaultValue="">
          <option value="" disabled>Choose…</option>
          {cvs.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
      </label>
      <label>Organisation<input name="organisation" required maxLength={120} placeholder="e.g. GTBank, Deloitte, a startup" /></label>
      <label>Role<input name="role" maxLength={120} placeholder="e.g. Customer service officer" /></label>
      <div className="grid2">
        <label>Round<select name="round" defaultValue={ROUNDS[0]}>{ROUNDS.map((r) => <option key={r}>{r}</option>)}</select></label>
        <label>Number of main questions
          <select name="total" defaultValue="6">{[4, 5, 6, 8, 10].map((n) => <option key={n}>{n}</option>)}</select>
        </label>
      </div>
      <fieldset>
        <legend>Interviewer</legend>
        {PERSONAS.map((p, i) => (
          <label key={p.id} className="check"><input type="radio" name="persona" value={p.id} defaultChecked={i === 0} /> <span><strong>{p.label}</strong><br /><span className="hint">{p.note}</span></span></label>
        ))}
      </fieldset>
      <fieldset>
        <legend>Focus (optional)</legend>
        {FOCUS.map((o) => (
          <label key={o.id} className="check">
            <input type="checkbox" checked={focus.includes(o.id)} onChange={(e) => setFocus(e.target.checked ? [...focus, o.id] : focus.filter((x) => x !== o.id))} /> {o.label}
          </label>
        ))}
      </fieldset>
      <label>Job description <span className="hint">(optional, paste it for sharper questions)</span><textarea name="jobDescription" rows={5} maxLength={6000} /></label>
      <label>Anything else the interviewer should know? <span className="hint">(optional)</span><textarea name="notes" rows={2} maxLength={1000} /></label>
      {error && <p className="error" role="alert">{error}</p>}
      <button className="primary" disabled={busy}>{busy ? "Starting…" : "Start interview"}</button>
    </form>
  );
}
