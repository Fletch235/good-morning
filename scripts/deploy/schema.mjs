export const SCHEMA = {
  profiles: ["id", "display_name", "timezone", "created_at", "email_digest", "email_digest_sent_at"],
  content_items: ["id", "source", "url", "title", "difficulty", "tags", "date", "fetched_at", "rank", "discussion_url", "answer"],
  neetcode_progress: ["user_id", "leetcode_slug", "done_at", "review_card", "review_times"],
  content_progress: ["user_id", "content_item_id", "solved_at"],
};

/**
 * One request per column, because Postgres names only the first missing one.
 * @returns {Promise<string | null>} what's missing or couldn't be checked
 */
export async function schemaProblem({ fetch, supabaseUrl, anonKey }) {
  async function probe(table, column) {
    const url = new URL(`/rest/v1/${table}`, supabaseUrl);
    url.search = new URLSearchParams({ select: column, limit: "0" });
    const res = await fetch(url, { headers: { apikey: anonKey } });
    if (res.ok) return null;
    const code = (await res.json().catch(() => null))?.code;
    // Permission denied: the anon key can't read the table, but the column exists.
    if (code === "42501") return null;
    if (code === "PGRST205") return `table ${table}`;
    if (code === "42703" || code === "42809") return `column ${table}.${column}`;
    throw new Error(`HTTP ${res.status}`);
  }

  let missing;
  try {
    const probes = Object.entries(SCHEMA).flatMap(([table, columns]) => columns.map((c) => probe(table, c)));
    missing = [...new Set((await Promise.all(probes)).filter(Boolean))];
  } catch (err) {
    return (
      `Couldn't verify the database schema: reading Supabase /rest/v1 failed (${err.message}). ` +
      "Check NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY and re-run."
    );
  }
  if (!missing.length) return null;
  return (
    `The database is missing: ${missing.join(", ")}. ` +
    "The migrate job in the latest CI run on main applies supabase/migrations (README §2). Check its log, then re-run this."
  );
}
