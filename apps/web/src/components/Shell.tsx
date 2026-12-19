"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { ReactNode } from "react";
import { api } from "@/lib/api";
import { useUser } from "@/lib/use-user";
import { Brand } from "./Brand";

// Frame for signed-in pages: brand + navigation, and waits for the session check.
export function Shell({ children }: { children: (user: { id: string; name: string; email: string }) => ReactNode }) {
  const user = useUser();
  const router = useRouter();
  async function logout() {
    await api("/auth/logout", { method: "POST", body: {} }).catch(() => undefined);
    router.replace("/login");
  }
  return (
    <div className="wrap">
      <Brand
        href="/dashboard"
        nav={<>
          <Link href="/dashboard">Home</Link>
          <Link href="/account">Account</Link>
          <button className="link" onClick={logout}>Sign out</button>
        </>}
      />
      {user ? children(user) : <p className="hint">Loading…</p>}
    </div>
  );
}
