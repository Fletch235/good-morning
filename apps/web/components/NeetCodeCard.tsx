import MarkDoneButton from "@/components/MarkDoneButton";
import ProblemCard from "@/components/ProblemCard";
import { NEETCODE_150, type NeetCodeToday } from "@/lib/neetcode";

export default function NeetCodeCard({ today }: { today: NeetCodeToday }) {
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
    <ProblemCard problem={problem} progress={progress}>
      {today.status === "doneToday" ? (
        <span className="muted small">Done for today.</span>
      ) : (
        <MarkDoneButton key={problem.leetcode_slug} leetcodeSlug={problem.leetcode_slug} />
      )}
    </ProblemCard>
  );
}
