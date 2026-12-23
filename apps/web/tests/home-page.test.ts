import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { createClient } = vi.hoisted(() => ({ createClient: vi.fn() }));

vi.mock("@/lib/supabase/server", () => ({ createClient }));

import HomePage from "@/app/page";

const TODAY = "2026-12-23";
const URL_STORED = "https://leetcode.com/problems/total-appeal-of-a-string/";
const ROW = {
  id: 1,
  source: "leetcode_daily",
  url: URL_STORED,
  title: "2262. Total Appeal of A String",
  difficulty: "Hard",
  tags: ["Hash Table", "String"],
  date: TODAY,
};

// Renders the page against a real Supabase client whose network is stubbed to
// return `rows`, so the queries the page sends can be checked too.
async function renderHome(rows: (typeof ROW)[]) {
  const requests: URL[] = [];
  const fetchStub = async (input: RequestInfo | URL) => {
    requests.push(new URL(input instanceof Request ? input.url : input));
    return Response.json(rows);
  };
  createClient.mockResolvedValue(
    createSupabaseClient("https://db.test", "anon-key", { global: { fetch: fetchStub } }),
  );
  // React escapes apostrophes; undo that so assertions read like the page does.
  const html = renderToStaticMarkup(await HomePage()).replaceAll("&#x27;", "'");
  return { html, requests };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(`${TODAY}T12:00:00Z`));
});

afterEach(() => {
  vi.useRealTimers();
});

describe("home page", () => {
  it("shows today's problem with a button to the stored url", async () => {
    const { html } = await renderHome([ROW]);
    expect(html).toContain("2262. Total Appeal of A String");
    expect(html).toContain('<span class="badge badge-hard">Hard</span>');
    expect(html).toContain("Hash Table, String");
    const button = html.match(/<a [^>]*>Solve on LeetCode<\/a>/)?.[0];
    expect(button).toContain(`href="${URL_STORED}"`);
    expect(html).not.toContain("isn't in yet");
  });

  it("picks the newest leetcode_daily date up to today (UTC)", async () => {
    const { requests } = await renderHome([ROW]);
    const query = requests[0]?.searchParams;
    if (query === undefined) throw new Error("expected a content_items request");
    expect(query.get("source")).toBe("eq.leetcode_daily");
    expect(query.getAll("date")).toContain(`lte.${TODAY}`);
    expect(query.get("order")).toBe("date.desc");
    expect(query.get("limit")).toBe("1");
  });

  it("shows a friendly message when there is no problem yet", async () => {
    const { html } = await renderHome([]);
    expect(html).toContain("Today's problem isn't in yet, check back soon");
    expect(html).not.toContain("Solve on LeetCode");
  });

  it("shows the latest earlier problem with a note when today's is missing", async () => {
    const { html } = await renderHome([{ ...ROW, date: "2026-12-22" }]);
    expect(html).toContain("Showing 2026-12-22.");
    expect(html).toContain("Solve on LeetCode");
  });
});
