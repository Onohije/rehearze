"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { api, ApiError } from "./api";
import type { User } from "./types";

// Loads the signed-in user. If nobody is signed in, sends the browser to /login.
export function useUser(): User | null {
  const router = useRouter();
  const [user, setUser] = useState<User | null>(null);
  useEffect(() => {
    api<{ user: User }>("/auth/me")
      .then((r) => setUser(r.user))
      .catch((e) => { if (e instanceof ApiError && e.status === 401) router.replace("/login"); });
  }, [router]);
  return user;
}
