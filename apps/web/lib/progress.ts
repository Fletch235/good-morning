import type { createClient } from "@/lib/supabase/server";
import type { ContentProgress } from "@/types/database";

type ServerSupabase = Awaited<ReturnType<typeof createClient>>;

export type SolvedProgress =
  | { status: "signedOut" }
  | { status: "error" }
  | { status: "loaded"; userId: string; solvedIds: Set<number> };

export async function getSolvedProgress(
  supabase: ServerSupabase,
  userId: string | undefined,
  itemIds: number[],
): Promise<SolvedProgress> {
  if (userId === undefined) return { status: "signedOut" };

  const { data, error } = await supabase
    .from("content_progress")
    .select("content_item_id")
    .eq("user_id", userId)
    .in("content_item_id", itemIds)
    .overrideTypes<Pick<ContentProgress, "content_item_id">[], { merge: false }>();

  if (error) {
    console.error("content_progress: failed to load solved items", error);
    return { status: "error" };
  }
  return {
    status: "loaded",
    userId,
    solvedIds: new Set(data.map((row) => row.content_item_id)),
  };
}
