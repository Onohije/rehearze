"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { Shell } from "./Shell";

export function AccountView() {
  return <Shell>{(u) => <Inner email={u.email} />}</Shell>;
}

function Inner({ email }: { email: string }) {
  const router = useRouter();
  const [usage, setUsage] = useState<{ used: number; limit: number } | null>(null);
  const [error, setError] = useState("");
  useEffect(() => { api<{ used: number; limit: number }>("/usage").then(setUsage).catch(() => undefined); }, []);

  async function remove(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!confirm("Delete your account and everything in it? This cannot be undone.")) return;
    try {
      await api("/account", { method: "DELETE", body: { password: new FormData(e.currentTarget).get("password") } });
      router.replace("/");
    } catch (err) { setError((err as Error).message); }
  }
  return (
    <main className="stack">
      <h1 style={{ fontSize: 32, lineHeight: 1.1 }}>Account</h1>
      <section className="card">
        <p>Signed in as <b>{email}</b></p>
        {usage && <p>Practice used today: <b>{usage.used}</b> of {usage.limit}. This resets at midnight UTC.</p>}
      </section>
      <section className="card">
        <h3>Your data</h3>
        <p>Download everything we hold about you (CVs, interviews, debriefs) as one JSON file.</p>
        <a className="btn" href="/api/account/export" download>Download my data</a>
      </section>
      <section className="card">
        <h3>Delete account</h3>
        <p>This removes your CVs, uploaded files, interviews and debriefs for good.</p>
        <form onSubmit={remove} className="stack" style={{ gap: 12 }}>
          <div className="field"><label htmlFor="dpw">Confirm your password</label><input id="dpw" type="password" name="password" required autoComplete="current-password" /></div>
          {error && <p className="error" role="alert">{error}</p>}
          <button className="btn danger" style={{ alignSelf: "flex-start" }}>Delete my account</button>
        </form>
      </section>
    </main>
  );
}
