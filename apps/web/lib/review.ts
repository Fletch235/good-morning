import { createEmptyCard, fsrs, Rating, type GradeType } from "ts-fsrs";
import {
  localDate,
  NEETCODE_150,
  selectTimezone,
  type NeetCodeProblem,
  type ServerSupabase,
} from "@/lib/neetcode";
import type { StoredCard } from "@/types/database";

const MAX_REVIEWS_SHOWN = 3;
export const DAY_MS = 24 * 60 * 60 * 1000;

const dayScheduler = fsrs({ enable_short_term: false });

export type DueReviews = { status: "error" } | { status: "loaded"; problems: NeetCodeProblem[] };

type ReviewRow = { leetcode_slug: string; review_card: StoredCard };

function localDaysBetween(start: Date, end: Date, timezone: string | null): number {
  return (Date.parse(localDate(timezone, end)) - Date.parse(localDate(timezone, start))) / DAY_MS;
}

function withUtcDaysMatchingLocalDays(card: StoredCard, timezone: string | null, now: Date) {
  const elapsedDays = localDaysBetween(new Date(card.last_review), now, timezone);
  return { ...card, last_review: new Date(now.getTime() - elapsedDays * DAY_MS) };
}

export function scheduleReview(
  card: StoredCard | null,
  rating: GradeType,
  timezone: string | null,
  now: Date,
): StoredCard {
  const current = card ? withUtcDaysMatchingLocalDays(card, timezone, now) : createEmptyCard(now);
  const { card: next } = dayScheduler.next(current, now, Rating[rating]);
  return { ...next, due: next.due.toISOString(), last_review: now.toISOString() };
}

export function isDue(card: StoredCard, timezone: string | null, now: Date): boolean {
  const today = localDate(timezone, now);
  return (
    localDate(timezone, new Date(card.due)) <= today &&
    // On a 25-hour day, a card rated just after midnight is due the same date.
    localDate(timezone, new Date(card.last_review)) < today
  );
}

export function selectDue(
  rows: ReviewRow[],
  timezone: string | null,
  now: Date,
): NeetCodeProblem[] {
  return rows
    .filter((row) => isDue(row.review_card, timezone, now))
    .sort((a, b) => Date.parse(a.review_card.due) - Date.parse(b.review_card.due))
    .flatMap((row) => NEETCODE_150.find((p) => p.leetcode_slug === row.leetcode_slug) ?? [])
    .slice(0, MAX_REVIEWS_SHOWN);
}

export async function getDueReviews(
  supabase: ServerSupabase,
  userId: string,
): Promise<DueReviews> {
  const [profile, reviews] = await Promise.all([
    selectTimezone(supabase, userId),
    supabase
      .from("neetcode_progress")
      .select("leetcode_slug, review_card")
      .eq("user_id", userId)
      .not("review_card", "is", null)
      .overrideTypes<ReviewRow[], { merge: false }>(),
  ]);

  const error = profile.error ?? reviews.error;
  if (error) {
    console.error("neetcode_progress: failed to load due reviews", error);
    return { status: "error" };
  }
  return {
    status: "loaded",
    problems: selectDue(reviews.data ?? [], profile.data?.timezone ?? null, new Date()),
  };
}
