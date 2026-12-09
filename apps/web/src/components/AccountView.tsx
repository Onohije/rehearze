"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { Shell } from "./Shell";

export function AccountView() {
  return <Shell title="Account">{(u) => <Inner email={u.email} />}</Shell>;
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
    <>
      <section className="card">
        <p>Signed in as <strong>{email}</strong></p>
        {usage && <p>Practice used today: <strong>{usage.used}</strong> of {usage.limit}. This resets at midnight UTC.</p>}
      </section>
      <section className="card">
        <h2>Your data</h2>
        <p>Download everything we hold about you (CVs, interviews, debriefs) as one JSON file.</p>
        <a className="button" href="/api/account/export" download>Download my data</a>
      </section>
      <section className="card danger">
        <h2>Delete account</h2>
        <p>This removes your CVs, uploaded files, interviews and debriefs for good.</p>
        <form onSubmit={remove} className="stack">
          <label>Confirm your password<input type="password" name="password" required autoComplete="current-password" /></label>
          {error && <p className="error" role="alert">{error}</p>}
          <button className="danger-btn">Delete my account</button>
        </form>
      </section>
    </>
  );
}
