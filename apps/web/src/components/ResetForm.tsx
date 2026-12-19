"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { api } from "@/lib/api";
import { Brand } from "./Brand";

export function ResetForm() {
  const router = useRouter();
  const token = useSearchParams().get("token") ?? "";
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    if (f.get("password") !== f.get("confirm")) { setError("The two passwords do not match."); return; }
    setBusy(true); setError("");
    try {
      await api("/auth/reset", { body: { token, password: f.get("password") } });
      setDone(true);
      setTimeout(() => router.replace("/login"), 2500);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }
  if (!token) {
    return (
      <div className="wrap" style={{ maxWidth: 480 }}><Brand />
        <div className="stack"><h1 style={{ fontSize: 30 }}>Link not valid</h1>
          <p>This reset link is incomplete. <Link href="/forgot">Request a new one</Link>.</p></div>
      </div>
    );
  }
  return (
    <div className="wrap" style={{ maxWidth: 480 }}>
      <Brand />
      {done ? (
        <div className="stack">
          <h1 style={{ fontSize: 30 }}>Password changed</h1>
          <p>You have been signed out everywhere. Taking you to sign in…</p>
          <p className="hint"><Link href="/login">Sign in now</Link></p>
        </div>
      ) : (
        <form onSubmit={submit} className="stack">
          <h1 style={{ fontSize: 30 }}>Choose a new password</h1>
          <div className="field">
            <label htmlFor="pw">New password</label>
            <input id="pw" type="password" name="password" required minLength={10} autoComplete="new-password" />
            <span className="hint">At least 10 characters.</span>
          </div>
          <div className="field"><label htmlFor="confirm">Confirm new password</label><input id="confirm" type="password" name="confirm" required minLength={10} autoComplete="new-password" /></div>
          {error && <p className="error" role="alert">{error} {error.includes("expired") && <Link href="/forgot">Request a new link</Link>}</p>}
          <button className="btn primary" style={{ minHeight: 56, fontSize: 17 }} disabled={busy}>{busy ? "Please wait…" : "Change password"}</button>
        </form>
      )}
    </div>
  );
}
