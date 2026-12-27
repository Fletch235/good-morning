import ProblemCard from "@/components/ProblemCard";
import RatingButtons from "@/components/RatingButtons";
import type { DueReviews } from "@/lib/review";

export default function ReviewToday({ reviews }: { reviews: DueReviews }) {
  if (reviews.status === "loaded" && reviews.problems.length === 0) return null;

  return (
    <section>
      <h2>Review today</h2>
      {reviews.status === "error" ? (
        <p className="error">Couldn&apos;t load your reviews. Try again later.</p>
      ) : (
        <ul className="cards">
          {reviews.problems.map((problem) => (
            <li key={problem.leetcode_slug}>
              <ProblemCard problem={problem}>
                <RatingButtons leetcodeSlug={problem.leetcode_slug} />
              </ProblemCard>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
