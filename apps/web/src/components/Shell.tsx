"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { ReactNode } from "react";
import { api } from "@/lib/api";
import { useUser } from "@/lib/use-user";

// Page frame for signed-in pages: header with navigation, and waits for the session check.
export function Shell({ children, title }: { children: (user: { id: string; name: string; email: string }) => ReactNode; title?: string }) {
  const user = useUser();
  const router = useRouter();
  async function logout() {
    await api("/auth/logout", { method: "POST", body: {} }).catch(() => undefined);
    router.replace("/login");
  }
  return (
    <>
      <header className="bar">
        <Link href="/dashboard" className="brand">Rehearze</Link>
        <nav>
          <Link href="/dashboard">Dashboard</Link>
          <Link href="/account">Account</Link>
          <button className="link" onClick={logout}>Sign out</button>
        </nav>
      </header>
      <main className="page">
        {title && <h1>{title}</h1>}
        {user ? children(user) : <p className="muted">Loading…</p>}
      </main>
    </>
  );
}
