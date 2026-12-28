import { localDate, selectTimezone, type ServerSupabase } from "@/lib/neetcode";
import { DAY_MS } from "@/lib/review";
import type { ContentProgress, NeetCodeProgress } from "@/types/database";

const DAYS_SHOWN = 30;

export type ActivityDay = { date: string; solved: boolean };

export type Activity =
  | { status: "error" }
  | { status: "new" }
  | { status: "loaded"; streak: number; days: ActivityDay[] };

function calendarDaysBefore(calendarDate: string, count: number): string {
  return new Date(Date.parse(calendarDate) - count * DAY_MS).toISOString().slice(0, 10);
}

export function summarizeSolves(solvedAt: Date[], timezone: string | null, now: Date): Activity {
  const solvedDates = new Set(solvedAt.map((time) => localDate(timezone, time)));
  if (solvedDates.size === 0) return { status: "new" };

  const today = localDate(timezone, now);
  const lastCountedDay = solvedDates.has(today) ? today : calendarDaysBefore(today, 1);
  let streak = 0;
  while (solvedDates.has(calendarDaysBefore(lastCountedDay, streak))) streak += 1;

  const days = Array.from({ length: DAYS_SHOWN }, (_, index) => {
    const date = calendarDaysBefore(today, DAYS_SHOWN - 1 - index);
    return { date, solved: solvedDates.has(date) };
  });
  return { status: "loaded", streak, days };
}

export async function getActivity(supabase: ServerSupabase, userId: string): Promise<Activity> {
  const [profile, daily, neetcode] = await Promise.all([
    selectTimezone(supabase, userId),
    // Newest first, so the API's row limit can only drop the oldest solves.
    supabase
      .from("content_progress")
      .select("solved_at")
      .eq("user_id", userId)
      .order("solved_at", { ascending: false })
      .overrideTypes<Pick<ContentProgress, "solved_at">[], { merge: false }>(),
    supabase
      .from("neetcode_progress")
      .select("done_at, review_times")
      .eq("user_id", userId)
      .overrideTypes<Pick<NeetCodeProgress, "done_at" | "review_times">[], { merge: false }>(),
  ]);

  const error = profile.error ?? daily.error ?? neetcode.error;
  if (error) {
    console.error("activity: failed to load solve history", error);
    return { status: "error" };
  }
  const solvedAt = [
    ...(daily.data ?? []).map((row) => row.solved_at),
    ...(neetcode.data ?? []).flatMap((row) => [row.done_at, ...row.review_times]),
  ].map((time) => new Date(time));
  return summarizeSolves(solvedAt, profile.data?.timezone ?? null, new Date());
}
