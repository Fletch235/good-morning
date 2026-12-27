import type { ReactNode } from "react";
import type { NeetCodeProblem } from "@/lib/neetcode";

export default function ProblemCard({
  problem,
  progress,
  children,
}: {
  problem: NeetCodeProblem;
  progress?: string;
  children: ReactNode;
}) {
  return (
    <div className="card">
      <div className="muted small">{problem.category}</div>
      <div className="card-title">
        {problem.title}{" "}
        <span className={`badge badge-${problem.difficulty.toLowerCase()}`}>
          {problem.difficulty}
        </span>
      </div>
      {progress ? <div className="muted small">{progress}</div> : null}
      <div className="card-action">
        <a
          className="button button-primary"
          href={`https://neetcode.io/problems/${problem.neetcode_slug}/question`}
          target="_blank"
          rel="noopener noreferrer"
        >
          Solve on NeetCode
        </a>{" "}
        {children}
      </div>
    </div>
  );
}
