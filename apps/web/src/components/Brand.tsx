import Link from "next/link";
import type { ReactNode } from "react";

export function Logo() {
  return (
    <span className="logo" aria-hidden="true">
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z" /></svg>
    </span>
  );
}

export function Brand({ href = "/", nav }: { href?: string; nav?: ReactNode }) {
  return (
    <div className="brand">
      <Link href={href} className="left"><Logo /><b>Rehearze</b></Link>
      {nav && <nav>{nav}</nav>}
    </div>
  );
}
