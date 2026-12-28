"use client";
import type { SessionProblem } from "@/lib/session-problem";

/** The message for a 401/403 answer of an API route, with a real link to sign in again or to choose an organisation. */
export default function SessionNotice({ problem, className = "" }: { problem: SessionProblem; className?: string }) {
  return (
    <div role="alert" className={`text-sm text-redink ${className}`}>
      {problem.message} <a className="underline font-semibold" href={problem.href}>{problem.linkLabel}</a>
    </div>
  );
}
