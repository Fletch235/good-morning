"use server";

import type { GradeType } from "ts-fsrs";
import { selectTimezone } from "@/lib/neetcode";
import { isDue, scheduleReview } from "@/lib/review";
import { createClient } from "@/lib/supabase/server";
import type { NeetCodeProgress } from "@/types/database";

export async function markDoneOrReviewIfDue(
  leetcodeSlug: string,
  rating: GradeType,
): Promise<void> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) throw new Error("markDoneOrReviewIfDue: not signed in");

  const [profile, progress] = await Promise.all([
    selectTimezone(supabase, user.id),
    supabase
      .from("neetcode_progress")
      .select("review_card")
      .eq("user_id", user.id)
      .eq("leetcode_slug", leetcodeSlug)
      .maybeSingle<Pick<NeetCodeProgress, "review_card">>(),
  ]);
  const loadError = profile.error ?? progress.error;
  if (loadError) {
    throw new Error("markDoneOrReviewIfDue: failed to load progress", { cause: loadError });
  }

  const timezone = profile.data?.timezone ?? null;
  const now = new Date();
  if (progress.data === null) {
    const { error } = await supabase.from("neetcode_progress").upsert(
      {
        user_id: user.id,
        leetcode_slug: leetcodeSlug,
        review_card: scheduleReview(null, rating, timezone, now),
      },
      { onConflict: "user_id,leetcode_slug", ignoreDuplicates: true },
    );
    if (error) throw new Error("markDoneOrReviewIfDue: failed to mark done", { cause: error });
    return;
  }

  const card = progress.data.review_card;
  if (card === null || !isDue(card, timezone, now)) return;

  const { error } = await supabase
    .from("neetcode_progress")
    .update({ review_card: scheduleReview(card, rating, timezone, now) })
    .eq("user_id", user.id)
    .eq("leetcode_slug", leetcodeSlug);
  if (error) throw new Error("markDoneOrReviewIfDue: failed to save review", { cause: error });
}
