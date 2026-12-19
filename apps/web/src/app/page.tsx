import Link from "next/link";
import { Brand } from "@/components/Brand";

export default function Home() {
  return (
    <div className="wrap">
      <Brand nav={<><Link href="/login">Sign in</Link></>} />
      <main className="stack hero">
        <div className="stack" style={{ gap: 8 }}>
          <h1>Practise the interview before the real one</h1>
          <p className="sub">Add your CV, say who you are interviewing with, and get questioned about what you actually wrote. The interviewer listens to each answer and follows up on it.</p>
        </div>
        <div className="row">
          <Link className="btn primary" href="/signup">Get started</Link>
          <Link className="btn" href="/login">Sign in</Link>
        </div>
        <ul className="points">
          <li>Follow-up questions based on your own answers, not a fixed script.</li>
          <li>Four interviewer styles, from a friendly recruiter to a strict one.</li>
          <li>No scores while you talk. A full debrief and CV fixes afterwards.</li>
        </ul>
      </main>
    </div>
  );
}
