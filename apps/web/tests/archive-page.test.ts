import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { createClient } = vi.hoisted(() => ({ createClient: vi.fn() }));

vi.mock("@/lib/supabase/server", () => ({ createClient }));

import ArchivePage from "@/app/archive/page";

const TODAY = "2026-12-23";

function dailies(count: number) {
  return Array.from({ length: count }, (_, i) => ({
    id: i + 1,
    url: `https://leetcode.com/problems/problem-${i + 1}/`,
    title: `Problem ${i + 1}`,
    difficulty: "Medium",
    date: new Date(Date.parse(TODAY) - i * 86_400_000).toISOString().slice(0, 10),
  }));
}

async function renderArchive(response: Response, page?: string | string[]) {
  const requests: URL[] = [];
  const fetchStub = async (input: RequestInfo | URL) => {
    requests.push(new URL(input instanceof Request ? input.url : input));
    return response;
  };
  createClient.mockResolvedValue(
    createSupabaseClient("https://db.test", "anon-key", { global: { fetch: fetchStub } }),
  );
  const element = await ArchivePage({ searchParams: Promise.resolve({ page }) });
  const html = renderToStaticMarkup(element).replaceAll("&#x27;", "'");
  const query = requests[0]?.searchParams;
  if (query === undefined) throw new Error("expected a content_items request");
  return { html, query };
}

const itemCount = (html: string) => html.match(/<li /g)?.length ?? 0;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(`${TODAY}T12:00:00Z`));
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("archive page", () => {
  it("lists each day's date, title, difficulty and link, newest first", async () => {
    const { html, query } = await renderArchive(Response.json(dailies(2)));

    expect(html).toMatch(/2026-12-23.*Problem 1.*2026-12-22.*Problem 2/);
    expect(html).toContain('href="https://leetcode.com/problems/problem-1/"');
    expect(html).toContain('<span class="badge badge-medium">Medium</span>');
    expect(query.get("source")).toBe("eq.leetcode_daily");
    expect(query.getAll("date")).toEqual(["not.is.null", `lte.${TODAY}`]);
    expect(query.get("order")).toBe("date.desc");
    expect(query.get("offset")).toBe("0");
    expect(query.get("limit")).toBe("31");
  });

  it("shows 30 days and links to older ones when there are more", async () => {
    const { html } = await renderArchive(Response.json(dailies(31)));

    expect(itemCount(html)).toBe(30);
    expect(html).not.toContain("Problem 31");
    expect(html).toContain('<a href="/archive?page=2">Older problems</a>');
  });

  it("has no older link when exactly 30 days are left", async () => {
    const { html } = await renderArchive(Response.json(dailies(30)));

    expect(itemCount(html)).toBe(30);
    expect(html).not.toContain("Older problems");
  });

  it("starts the second page after the first 30 days", async () => {
    const { html, query } = await renderArchive(Response.json(dailies(31)), "2");

    expect(query.get("offset")).toBe("30");
    expect(query.get("limit")).toBe("31");
    expect(html).toContain('<a href="/archive?page=3">Older problems</a>');
  });

  it.each(["abc", "0", ["2", "3"]])("treats page=%j as the first page", async (page) => {
    const { query } = await renderArchive(Response.json(dailies(1)), page);

    expect(query.get("offset")).toBe("0");
  });

  it("says when the archive is empty", async () => {
    const { html } = await renderArchive(Response.json([]));

    expect(html).toContain("No past problems yet. Check back soon.");
  });

  it("doesn't call the archive empty on a page past the end", async () => {
    const { html } = await renderArchive(Response.json([]), "5");

    expect(html).toContain("There are no problems this far back.");
    expect(html).toContain('href="/archive"');
    expect(html).not.toContain("No past problems yet");
  });

  it("says when the archive fails to load", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { html } = await renderArchive(
      Response.json({ code: "PGRST000", message: "database unavailable" }, { status: 500 }),
    );

    expect(html).toContain("Couldn't load the archive. Try again later.");
    expect(html).not.toContain("No past problems yet");
  });
});
