"use client";

import { useState } from "react";
import RatingButtons from "@/components/RatingButtons";

export default function MarkDoneButton({ leetcodeSlug }: { leetcodeSlug: string }) {
  const [rating, setRating] = useState(false);

  if (rating) return <RatingButtons leetcodeSlug={leetcodeSlug} />;
  return (
    <button type="button" className="button" onClick={() => setRating(true)}>
      Mark done
    </button>
  );
}
