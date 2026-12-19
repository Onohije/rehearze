"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { api } from "@/lib/api";
import { Brand } from "./Brand";

export function AuthForm({ mode }: { mode: "login" | "signup" }) {
  const router = useRouter();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true); setError("");
    try {
      await api(`/auth/${mode}`, { body: { email: f.get("email"), password: f.get("password"), name: f.get("name") ?? undefined } });
      router.replace("/dashboard");
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }
  return (
    <div className="wrap" style={{ maxWidth: 480 }}>
      <Brand />
      <form onSubmit={submit} className="stack">
        <h1 style={{ fontSize: 30 }}>{mode === "login" ? "Welcome back" : "Create your account"}</h1>
        {mode === "signup" && <div className="field"><label htmlFor="name">Your name</label><input id="name" type="text" name="name" required maxLength={80} autoComplete="name" /></div>}
        <div className="field"><label htmlFor="email">Email</label><input id="email" type="text" inputMode="email" name="email" required autoComplete="email" /></div>
        <div className="field">
          <label htmlFor="pw">Password</label>
          <input id="pw" type="password" name="password" required minLength={mode === "signup" ? 10 : 1}
            autoComplete={mode === "login" ? "current-password" : "new-password"} />
          {mode === "signup" && <span className="hint">At least 10 characters.</span>}
          {mode === "login" && <span className="hint"><Link href="/forgot">Forgot your password?</Link></span>}
        </div>
        {error && <p className="error" role="alert">{error}</p>}
        <button className="btn primary" style={{ minHeight: 56, fontSize: 17 }} disabled={busy}>{busy ? "Please wait…" : mode === "login" ? "Sign in" : "Create account"}</button>
        <p className="hint">
          {mode === "login" ? <>New here? <Link href="/signup">Create an account</Link></> : <>Already have an account? <Link href="/login">Sign in</Link></>}
        </p>
      </form>
    </div>
  );
}
