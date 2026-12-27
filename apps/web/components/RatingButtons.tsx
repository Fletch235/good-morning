"use client";

import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import type { GradeType } from "ts-fsrs";
import { markDoneOrReviewIfDue } from "@/lib/review-actions";

const RATINGS: GradeType[] = ["Again", "Hard", "Good", "Easy"];

export default function RatingButtons({ leetcodeSlug }: { leetcodeSlug: string }) {
  const router = useRouter();
  const labelId = useId();
  const [status, setStatus] = useState<"idle" | "saving" | "awaitingRefresh">("idle");
  const [error, setError] = useState<string | null>(null);

  async function handleRate(rating: GradeType) {
    setStatus("saving");
    setError(null);
    try {
      await markDoneOrReviewIfDue(leetcodeSlug, rating);
    } catch (saveError) {
      console.error("Could not save rating:", saveError);
      setStatus("idle");
      setError("Couldn't save. Try again.");
      return;
    }
    setStatus("awaitingRefresh");
    router.refresh();
  }

  return (
    <div className="card-action">
      <div className="ratings" role="group" aria-labelledby={labelId}>
        <span id={labelId} className="muted small">
          How did it go?
        </span>
        {RATINGS.map((rating) => (
          <button
            key={rating}
            type="button"
            className="button"
            disabled={status !== "idle"}
            onClick={() => void handleRate(rating)}
          >
            {rating}
          </button>
        ))}
      </div>
      {error ? <p className="error small">{error}</p> : null}
    </div>
  );
}
