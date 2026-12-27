import problems from "@/data/neetcode150.json";
import type { createClient } from "@/lib/supabase/server";
import type { NeetCodeProgress, Profile } from "@/types/database";

export type ServerSupabase = Awaited<ReturnType<typeof createClient>>;

const DIFFICULTIES = ["Easy", "Medium", "Hard"] as const;

export type NeetCodeProblem = {
  neetcode_slug: string;
  leetcode_slug: string;
  title: string;
  difficulty: (typeof DIFFICULTIES)[number];
  category: string;
};

export function parseProblem(row: (typeof problems)[number]): NeetCodeProblem {
  const difficulty = DIFFICULTIES.find((d) => d === row.difficulty);
  if (!difficulty) {
    throw new Error(
      `neetcode150.json: ${row.leetcode_slug} has unknown difficulty "${row.difficulty}"`,
    );
  }
  return { ...row, difficulty };
}

export const NEETCODE_150 = problems.map(parseProblem);

type Progress = Pick<NeetCodeProgress, "leetcode_slug" | "done_at">;

export type NeetCodeToday =
  | { status: "error" }
  | { status: "finished"; doneCount: number }
  | { status: "open" | "doneToday"; problem: NeetCodeProblem; doneCount: number };

export function localDate(timezone: string | null, now: Date): string {
  const format = (timeZone: string) =>
    new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(now);
  try {
    return format(timezone ?? "UTC");
  } catch (error) {
    if (error instanceof RangeError) return format("UTC");
    throw error;
  }
}

export function deriveTodayFromProgress(
  progress: Progress[],
  timezone: string | null,
  now: Date,
): NeetCodeToday {
  const doneAt = new Map(progress.map((row) => [row.leetcode_slug, new Date(row.done_at)]));
  const doneCount = NEETCODE_150.filter((p) => doneAt.has(p.leetcode_slug)).length;

  const today = localDate(timezone, now);
  const finishedToday = NEETCODE_150.findLast((p) => {
    const time = doneAt.get(p.leetcode_slug);
    return time !== undefined && localDate(timezone, time) === today;
  });
  if (finishedToday) return { status: "doneToday", problem: finishedToday, doneCount };

  const firstUnfinished = NEETCODE_150.find((p) => !doneAt.has(p.leetcode_slug));
  if (firstUnfinished) return { status: "open", problem: firstUnfinished, doneCount };

  return { status: "finished", doneCount };
}

export function selectTimezone(supabase: ServerSupabase, userId: string) {
  return supabase
    .from("profiles")
    .select("timezone")
    .eq("id", userId)
    .maybeSingle<Pick<Profile, "timezone">>();
}

export async function getNeetCodeToday(
  supabase: ServerSupabase,
  userId: string,
): Promise<NeetCodeToday> {
  const [profile, progress] = await Promise.all([
    selectTimezone(supabase, userId),
    supabase
      .from("neetcode_progress")
      .select("leetcode_slug, done_at")
      .eq("user_id", userId)
      .overrideTypes<Progress[], { merge: false }>(),
  ]);

  const error = profile.error ?? progress.error;
  if (error) {
    console.error("neetcode_progress: failed to load today's problem", error);
    return { status: "error" };
  }
  return deriveTodayFromProgress(
    progress.data ?? [],
    profile.data?.timezone ?? null,
    new Date(),
  );
}
