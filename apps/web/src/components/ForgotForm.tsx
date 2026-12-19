"use client";
import Link from "next/link";
import { useState } from "react";
import { api } from "@/lib/api";
import { Brand } from "./Brand";

export function ForgotForm() {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true); setError("");
    try {
      await api("/auth/forgot", { body: { email: f.get("email") } });
      setSent(true);
    } catch (err) {
      setError((err as Error).message);
    }
    setBusy(false);
  }
  return (
    <div className="wrap" style={{ maxWidth: 480 }}>
      <Brand />
      {sent ? (
        <div className="stack">
          <h1 style={{ fontSize: 30 }}>Check your email</h1>
          <p>If that email has an account, a reset link is on its way. The link works once and expires in 30 minutes.</p>
          <p className="hint"><Link href="/login">Back to sign in</Link></p>
        </div>
      ) : (
        <form onSubmit={submit} className="stack">
          <h1 style={{ fontSize: 30 }}>Reset your password</h1>
          <p className="hint">Enter your email and we will send you a link to choose a new password.</p>
          <div className="field"><label htmlFor="email">Email</label><input id="email" type="text" inputMode="email" name="email" required autoComplete="email" /></div>
          {error && <p className="error" role="alert">{error}</p>}
          <button className="btn primary" style={{ minHeight: 56, fontSize: 17 }} disabled={busy}>{busy ? "Please wait…" : "Send reset link"}</button>
          <p className="hint"><Link href="/login">Back to sign in</Link></p>
        </form>
      )}
    </div>
  );
}
