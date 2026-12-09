import Link from "next/link";

export default function Home() {
  return (
    <main className="narrow">
      <p className="brand">Rehearze</p>
      <h1>Practise the interview before the real one.</h1>
      <p className="lead">
        Upload your CV, say where you are applying, and sit a mock interview that listens to what you actually say
        and follows up on it. Then get a clear debrief and fixes for your CV.
      </p>
      <p className="row">
        <Link className="button primary" href="/signup">Get started</Link>
        <Link className="button" href="/login">Sign in</Link>
      </p>
      <ul className="points">
        <li>Follow-up questions based on your own answers, not a fixed script.</li>
        <li>Four interviewer styles, from friendly HR to a strict recruiter.</li>
        <li>No scores while you talk. A full debrief afterwards.</li>
      </ul>
    </main>
  );
}
