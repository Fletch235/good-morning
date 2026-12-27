import MarkDoneButton from "@/components/MarkDoneButton";
import { NEETCODE_150, type NeetCodeToday } from "@/lib/neetcode";

export default function NeetCodeCard({
  userId,
  today,
}: {
  userId: string;
  today: NeetCodeToday;
}) {
  if (today.status === "error") {
    return <p className="error">Couldn&apos;t load your NeetCode problem. Try again later.</p>;
  }

  const progress = `${today.doneCount} of ${NEETCODE_150.length} done`;

  if (today.status === "finished") {
    return (
      <div className="card">
        <div className="card-title">You finished the NeetCode 150.</div>
        <div className="muted small">{progress}</div>
      </div>
    );
  }

  const { problem } = today;
  return (
    <div className="card">
      <div className="muted small">{problem.category}</div>
      <div className="card-title">
        {problem.title}{" "}
        <span className={`badge badge-${problem.difficulty.toLowerCase()}`}>
          {problem.difficulty}
        </span>
      </div>
      <div className="muted small">{progress}</div>
      <div className="card-action">
        <a
          className="button button-primary"
          href={`https://neetcode.io/problems/${problem.neetcode_slug}/question`}
          target="_blank"
          rel="noopener noreferrer"
        >
          Solve on NeetCode
        </a>{" "}
        {today.status === "doneToday" ? (
          <span className="muted small">Done for today.</span>
        ) : (
          <MarkDoneButton
            key={problem.leetcode_slug}
            userId={userId}
            leetcodeSlug={problem.leetcode_slug}
          />
        )}
      </div>
    </div>
  );
}
