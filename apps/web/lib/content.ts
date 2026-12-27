import type { createClient } from "@/lib/supabase/server";
import type { ContentItem } from "@/types/database";

type ServerSupabase = Awaited<ReturnType<typeof createClient>>;

// What the home page renders for one item.
export type ContentCard = Pick<
  ContentItem,
  "id" | "source" | "url" | "discussion_url" | "title" | "difficulty" | "tags" | "date"
>;

export type LatestItems = {
  date: string | null; // YYYY-MM-DD of the items shown, null if there are none
  items: ContentCard[];
  error: boolean;
};

// Friendly names for content_items.source. Unknown sources show the raw name.
export const SOURCE_LABELS: Record<string, string> = {
  leetcode_daily: "LeetCode daily",
  hackernews: "Hacker News",
};

// "Today" is the UTC date, because that's when LeetCode's daily rolls over.
export function todayUtc(now: Date = new Date()): string {
  return now.toISOString().slice(0, 10);
}

export function isHttpsUrl(url: string): boolean {
  return url.startsWith("https://");
}

// Finds the newest leetcode_daily date that is <= today (UTC), then loads every
// item for that date, whatever its source.
//
// Why not just `date = today`? The scheduled fetch (.github/workflows/daily.yml)
// usually lands around 05:00 UTC, hours after LeetCode's 00:00 UTC rollover, so
// a strict filter would leave the page empty for part of every day. Showing the
// latest available day instead keeps something useful on screen; the page says
// when that day isn't today.
//
// Never throws: Supabase errors are logged on the server and reported as
// `error: true` so the page can show a message instead of crashing.
export async function getLatestItems(supabase: ServerSupabase): Promise<LatestItems> {
  const { data: latest, error: latestError } = await supabase
    .from("content_items")
    .select("date")
    .eq("source", "leetcode_daily")
    .not("date", "is", null)
    .lte("date", todayUtc())
    .order("date", { ascending: false })
    .limit(1)
    .maybeSingle<Pick<ContentItem, "date">>();

  if (latestError) {
    console.error("content_items: failed to find the latest date", latestError);
    return { date: null, items: [], error: true };
  }
  if (!latest?.date) {
    return { date: null, items: [], error: false };
  }

  const { data: items, error: itemsError } = await supabase
    .from("content_items")
    .select("id, source, url, discussion_url, title, difficulty, tags, date")
    .eq("date", latest.date)
    .order("source")
    .order("rank")
    .overrideTypes<ContentCard[], { merge: false }>();

  if (itemsError) {
    console.error("content_items: failed to load items", itemsError);
    return { date: null, items: [], error: true };
  }

  return { date: latest.date, items: items ?? [], error: false };
}

export const ARCHIVE_PAGE_SIZE = 30;

export type ArchivePage = {
  items: Pick<ContentItem, "id" | "url" | "title" | "difficulty" | "date">[];
  hasOlder: boolean;
  error: boolean;
};

export async function getArchivePage(
  supabase: ServerSupabase,
  page: number,
): Promise<ArchivePage> {
  const from = (page - 1) * ARCHIVE_PAGE_SIZE;
  const { data, error } = await supabase
    .from("content_items")
    .select("id, url, title, difficulty, date")
    .eq("source", "leetcode_daily")
    .not("date", "is", null)
    .lte("date", todayUtc())
    .order("date", { ascending: false })
    // Inclusive, so this asks for one row more than a page: if it comes back,
    // there is an older page.
    .range(from, from + ARCHIVE_PAGE_SIZE)
    .overrideTypes<ArchivePage["items"], { merge: false }>();

  if (error) {
    console.error("content_items: failed to load the archive", error);
    return { items: [], hasOlder: false, error: true };
  }

  return {
    items: data.slice(0, ARCHIVE_PAGE_SIZE),
    hasOlder: data.length > ARCHIVE_PAGE_SIZE,
    error: false,
  };
}
