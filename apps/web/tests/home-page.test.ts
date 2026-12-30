import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { createClient } = vi.hoisted(() => ({ createClient: vi.fn() }));

vi.mock("@/lib/supabase/server", () => ({ createClient }));
// The Mark done button calls useRouter(), which needs a mounted Next.js app.
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

import HomePage from "@/app/page";
import type { ContentCard } from "@/lib/content";
import { scheduleReview } from "@/lib/review";

const TODAY = "2026-12-23";
const URL_STORED = "https://leetcode.com/problems/total-appeal-of-a-string/";
const ROW: ContentCard = {
  id: 1,
  source: "leetcode_daily",
  url: URL_STORED,
  discussion_url: null,
  title: "2262. Total Appeal of A String",
  difficulty: "Hard",
  tags: ["Hash Table", "String"],
  answer: null,
  date: TODAY,
};

const STORIES: ContentCard[] = [1, 2, 3].map((rank) => ({
  id: 10 + rank,
  source: "hackernews",
  url: `https://example.com/story-${rank}`,
  discussion_url: `https://news.ycombinator.com/item?id=10${rank}`,
  title: `Story ${rank}`,
  difficulty: null,
  tags: null,
  answer: null,
  date: TODAY,
}));

const READING: ContentCard = {
  id: 20,
  source: "system_design",
  url: "https://github.com/donnemartin/system-design-primer#cap-theorem",
  discussion_url: null,
  title: "CAP theorem",
  difficulty: null,
  tags: null,
  answer: null,
  date: TODAY,
};

const FLASHCARD: ContentCard = {
  id: 21,
  source: "flashcard",
  url: "https://good-morning.example",
  discussion_url: null,
  title: "What does ARP do?",
  difficulty: null,
  tags: ["Networking"],
  answer: "It maps an IP address to a MAC address.",
  date: TODAY,
};

// Renders the page against a real Supabase client whose network is stubbed to
// return `rows`, so the queries the page sends can be checked too.
async function renderHome(rows: ContentCard[]) {
  const requests: URL[] = [];
  const fetchStub = async (input: RequestInfo | URL) => {
    const url = new URL(input instanceof Request ? input.url : input);
    requests.push(url);
    const limit = url.searchParams.get("limit");
    return Response.json(limit === null ? rows : rows.slice(0, Number(limit)));
  };
  createClient.mockResolvedValue(
    createSupabaseClient("https://db.test", "anon-key", { global: { fetch: fetchStub } }),
  );
  // React escapes apostrophes; undo that so assertions read like the page does.
  const html = renderToStaticMarkup(await HomePage()).replaceAll("&#x27;", "'");
  return { html, requests };
}

const EMAIL = "dev@example.com";

async function renderSignedIn({
  profile = { timezone: "America/Los_Angeles", email_digest: false },
  neetcodeProgress = Response.json([]),
  dueReviews = Response.json([]),
  contentProgress = Response.json([]),
  dailySolves = Response.json([]),
  neetcodeSolves = Response.json([]),
  contentItems = [ROW],
}: {
  profile?: { timezone: string; email_digest: boolean };
  neetcodeProgress?: Response;
  dueReviews?: Response;
  contentProgress?: Response;
  dailySolves?: Response;
  neetcodeSolves?: Response;
  contentItems?: ContentCard[];
} = {}) {
  const answers: Record<string, (query: URLSearchParams) => Response> = {
    "/rest/v1/content_items": (query) =>
      Response.json(contentItems.slice(0, Number(query.get("limit") ?? contentItems.length))),
    "/rest/v1/profiles": () => Response.json([profile]),
    "/rest/v1/neetcode_progress": (query) => {
      const select = query.get("select");
      if (select?.includes("review_times")) return neetcodeSolves;
      return select?.includes("review_card") ? dueReviews : neetcodeProgress;
    },
    "/rest/v1/content_progress": (query) =>
      query.get("select") === "solved_at" ? dailySolves : contentProgress,
  };
  const client = createSupabaseClient("https://db.test", "anon-key", {
    global: {
      fetch: async (input: RequestInfo | URL) => {
        const { pathname, searchParams } = new URL(input instanceof Request ? input.url : input);
        const answer = answers[pathname];
        if (answer === undefined) throw new Error(`unexpected request to ${pathname}`);
        return answer(searchParams);
      },
    },
  });
  vi.spyOn(client.auth, "getUser").mockResolvedValue({
    data: {
      user: {
        id: "aaaaaaaa-0000-4000-8000-00000000000a",
        email: EMAIL,
        app_metadata: {},
        user_metadata: {},
        aud: "authenticated",
        created_at: "2026-12-01T00:00:00Z",
      },
    },
    error: null,
  });
  createClient.mockResolvedValue(client);
  return renderToStaticMarkup(await HomePage()).replaceAll("&#x27;", "'");
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(`${TODAY}T12:00:00Z`));
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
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

  it.each([
    ["with today's problem", [ROW]],
    ["with no content", []],
  ])("links to the archive %s", async (_, rows) => {
    const { html } = await renderHome(rows);
    expect(html).toContain('<a href="/archive">Browse previous days</a>');
  });

  it("shows the latest earlier problem with a note when today's is missing", async () => {
    const { html } = await renderHome([{ ...ROW, date: "2026-12-22" }]);
    expect(html).toContain("Showing 2026-12-22.");
    expect(html).toContain("Solve on LeetCode");
  });
});

describe("Hacker News card", () => {
  it("lists the stories in one card after the problem, with story and discussion links", async () => {
    const { html } = await renderHome([...STORIES, ROW]);
    expect(html.match(/Hacker News/g)).toHaveLength(1);
    const card = html.slice(html.indexOf("Hacker News"));
    expect(html.indexOf(URL_STORED)).toBeLessThan(html.indexOf("Hacker News"));
    const links = [...card.matchAll(/<a href="([^"]*)"[^>]*>(Story \d|Discussion)<\/a>/g)];
    expect(links.map(([, href, text]) => [text, href])).toEqual([
      ["Story 1", "https://example.com/story-1"],
      ["Discussion", "https://news.ycombinator.com/item?id=101"],
      ["Story 2", "https://example.com/story-2"],
      ["Discussion", "https://news.ycombinator.com/item?id=102"],
      ["Story 3", "https://example.com/story-3"],
      ["Discussion", "https://news.ycombinator.com/item?id=103"],
    ]);
    expect(html).not.toContain("isn't in yet");
  });

  it("is hidden when the day has no stories", async () => {
    const { html } = await renderHome([ROW]);
    expect(html).toContain(ROW.title);
    expect(html).not.toContain("Hacker News");
  });
});

describe("Papers We Love card", () => {
  const PAPER: ContentCard = {
    id: 20,
    source: "papers_we_love",
    url: "https://example.com/paper.pdf",
    discussion_url: null,
    title: "Out of the Tar Pit",
    difficulty: null,
    tags: null,
    answer: null,
    date: TODAY,
  };

  it("links the paper between the problem and the stories", async () => {
    const { html } = await renderHome([...STORIES, ROW, PAPER]);
    const positions = [URL_STORED, "Papers We Love", PAPER.url, "Hacker News"].map((text) =>
      html.indexOf(text),
    );
    expect(positions).not.toContain(-1);
    expect(positions).toEqual([...positions].sort((a, b) => a - b));
    const link = html.match(/<a [^>]*href="https:\/\/example\.com\/paper\.pdf"[^>]*>.*?<\/a>/)?.[0];
    expect(link).toContain(PAPER.title);
  });

  it("has no solved control of its own", async () => {
    const html = await renderSignedIn({ contentItems: [ROW, PAPER] });
    expect(html).toContain(PAPER.title);
    expect(html.match(/Mark solved<\/button>/g)).toHaveLength(1);
  });
});

describe("Lobsters card", () => {
  const lobsters: ContentCard[] = [1, 2, 3].map((rank) => ({
    id: 20 + rank,
    source: "lobsters",
    url: `https://example.com/lobsters-${rank}`,
    discussion_url: `https://lobste.rs/s/${rank}`,
    title: `Lobsters story ${rank}`,
    difficulty: null,
    tags: null,
    answer: null,
    date: TODAY,
  }));

  it("lists its stories in one card after Hacker News, with story and discussion links", async () => {
    const { html } = await renderHome([...STORIES, ROW, ...lobsters]);
    expect(html.match(/>Lobsters</g)).toHaveLength(1);
    const start = html.indexOf(">Lobsters<");
    expect(html.indexOf("https://example.com/story-3")).toBeLessThan(start);
    const card = html.slice(start);
    const links = [...card.matchAll(/<a href="([^"]*)"[^>]*>(Lobsters story \d|Discussion)<\/a>/g)];
    expect(links.map(([, href, text]) => [text, href])).toEqual([
      ["Lobsters story 1", "https://example.com/lobsters-1"],
      ["Discussion", "https://lobste.rs/s/1"],
      ["Lobsters story 2", "https://example.com/lobsters-2"],
      ["Discussion", "https://lobste.rs/s/2"],
      ["Lobsters story 3", "https://example.com/lobsters-3"],
      ["Discussion", "https://lobste.rs/s/3"],
    ]);
  });

  it("is hidden when the day has no Lobsters stories", async () => {
    const { html } = await renderHome([...STORIES, ROW]);
    expect(html).toContain("Hacker News");
    expect(html).not.toContain("Lobsters");
  });
});

describe("behavioral question card", () => {
  const QUESTION: ContentCard = {
    id: 20,
    source: "behavioral",
    url: "https://example.com/star-guide",
    discussion_url: null,
    title: "Tell me about a deadline.",
    difficulty: null,
    tags: null,
    answer: null,
    date: TODAY,
  };

  it("shows signed-out visitors the question and guide link, after the problem", async () => {
    const { html } = await renderHome([QUESTION, FLASHCARD, ...STORIES, ROW, READING]);
    const positions = [
      URL_STORED,
      "System design",
      "Behavioral question",
      QUESTION.title,
      "CS fundamentals flashcard",
      "Hacker News",
    ].map((text) => html.indexOf(text));
    expect(positions).not.toContain(-1);
    expect(positions).toEqual([...positions].sort((a, b) => a - b));
    const link = html.match(/<a [^>]*>How to answer with STAR<\/a>/)?.[0];
    expect(link).toContain(`href="${QUESTION.url}"`);
    expect(html.match(/Sign in to track your progress/g)).toHaveLength(1);
  });
});

describe("System design card", () => {
  it("links the topic to its primer section, between the problem and Hacker News", async () => {
    const { html } = await renderHome([...STORIES, READING, ROW]);
    const link = html.match(/<a [^>]*>CAP theorem<\/a>/)?.[0];
    expect(link).toContain(`href="${READING.url}"`);
    expect(html).not.toContain("system_design");
    const order = ["Solve on LeetCode", "System design", "CAP theorem", "Hacker News"];
    const positions = order.map((text) => html.indexOf(text));
    expect(positions).not.toContain(-1);
    expect(positions).toEqual(positions.toSorted((a, b) => a - b));
  });
});

describe("flashcard", () => {
  it("comes after the LeetCode daily and the reading, before Hacker News", async () => {
    const { html } = await renderHome([FLASHCARD, ...STORIES, ROW, READING]);
    const order = [...html.matchAll(/LeetCode daily<\/div>|System design|CS fundamentals flashcard|Hacker News/g)];
    expect(order.map(([label]) => label)).toEqual([
      "LeetCode daily</div>",
      "System design",
      "CS fundamentals flashcard",
      "Hacker News",
    ]);
  });

  it("shows signed-out visitors the question and keeps the answer in a closed <details>", async () => {
    const { html } = await renderHome([FLASHCARD, ROW]);
    const details = html.match(/<details[^>]*>.*?<\/details>/s)?.[0] ?? "";
    expect(details).toMatch(/^<details(?![^>]*\bopen\b)[^>]*><summary>Show answer<\/summary>/);
    expect(details).toContain(FLASHCARD.answer);
    const alwaysVisible = html.replace(details, "");
    expect(alwaysVisible).toContain("What does ARP do?");
    expect(alwaysVisible).toContain("Networking");
    expect(alwaysVisible).not.toContain(FLASHCARD.answer);
  });

  it("asks the database for the answer", async () => {
    const { requests } = await renderHome([FLASHCARD, ROW]);
    const selects = requests.map((url) => url.searchParams.get("select")?.split(","));
    expect(selects).toContainEqual(expect.arrayContaining(["title", "answer"]));
  });

  it("is hidden when the day has no flashcard", async () => {
    const { html } = await renderHome([ROW]);
    expect(html).toContain(ROW.title);
    expect(html).not.toContain("CS fundamentals flashcard");
    expect(html).not.toContain("Show answer");
  });
});

describe("solved state on the LeetCode card", () => {
  it("shows a signed-in user a Mark solved button", async () => {
    const html = await renderSignedIn();
    expect(html).toContain("Mark solved</button>");
    expect(html).not.toContain("Undo</button>");
  });

  it("shows a stored solve with an undo button", async () => {
    const html = await renderSignedIn({
      contentProgress: Response.json([{ content_item_id: ROW.id }]),
    });
    expect(html).toContain("Solved.");
    expect(html).toContain("Undo</button>");
    expect(html).not.toContain("Mark solved</button>");
  });

  it("still renders the card when the progress table doesn't exist", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const html = await renderSignedIn({
      contentProgress: Response.json(
        { code: "PGRST205", message: "table not found" },
        { status: 404 },
      ),
    });
    expect(html).toContain(ROW.title);
    expect(html).toContain("Solve on LeetCode");
    expect(html).toContain("Contains Duplicate");
    expect(html).toContain("Couldn't load your progress. Try again later.");
    expect(html).not.toContain("Mark solved");
  });

  it("shows signed-out visitors a sign-in link and no button", async () => {
    const { html, requests } = await renderHome([ROW]);
    expect(html).toContain('<a href="/login">Sign in to track your progress</a>');
    expect(html).not.toContain("Mark solved");
    expect(requests.some((url) => url.pathname.endsWith("/content_progress"))).toBe(false);
  });
});

describe("NeetCode 150 section", () => {
  it("shows a new user problem 1 with a link to neetcode.io", async () => {
    const html = await renderSignedIn();
    expect(html).toContain("Arrays &amp; Hashing");
    expect(html).toContain('Contains Duplicate <span class="badge badge-easy">Easy</span>');
    const link = html.match(/<a [^>]*>Solve on NeetCode<\/a>/)?.[0];
    expect(link).toContain('href="https://neetcode.io/problems/duplicate-integer/question"');
    expect(html).toContain("Mark done</button>");
    expect(html).toContain("0 of 150 done");
  });

  it("keeps showing the problem after it is marked done today", async () => {
    const html = await renderSignedIn({
      neetcodeProgress: Response.json([
        { leetcode_slug: "contains-duplicate", done_at: `${TODAY}T11:00:00Z` },
      ]),
    });
    expect(html).toContain("Contains Duplicate");
    expect(html).toContain("Done for today.");
    expect(html).not.toContain("Mark done</button>");
    expect(html).toContain("1 of 150 done");
  });

  it("shows an error line without hiding the LeetCode card when progress fails to load", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const html = await renderSignedIn({
      neetcodeProgress: Response.json(
        { code: "PGRST205", message: "table not found" },
        { status: 404 },
      ),
    });
    expect(html).toContain("Couldn't load your NeetCode problem");
    expect(html).toContain("Solve on LeetCode");
  });

  it("shows signed-out visitors one line and a sign-in link", async () => {
    const { html, requests } = await renderHome([ROW]);
    expect(html).toContain("Work through the NeetCode 150, one new problem a day.");
    expect(html).toMatch(/<a href="\/login">Sign in<\/a>/);
    expect(html).not.toContain("of 150 done");
    expect(requests.some((url) => url.pathname.endsWith("/neetcode_progress"))).toBe(false);
  });
});

describe("Review today section", () => {
  const review = (leetcode_slug: string, ratedAt: string) => ({
    leetcode_slug,
    review_card: scheduleReview(null, "Again", "UTC", new Date(ratedAt)),
  });

  it("lists the three oldest due problems, oldest first, with rating buttons", async () => {
    const html = await renderSignedIn({
      dueReviews: Response.json([
        review("valid-anagram", "2026-12-21T12:00:00Z"),
        review("two-sum", "2026-12-19T12:00:00Z"),
        review("group-anagrams", "2026-12-20T12:00:00Z"),
        review("contains-duplicate", "2026-12-18T12:00:00Z"),
      ]),
    });
    const section = html.match(/<h2>Review today<\/h2>.*?<\/section>/s)?.[0] ?? "";
    const titles = [...section.matchAll(/<div class="card-title">(.*?) <span/g)].map((m) => m[1]);
    expect(titles).toEqual(["Contains Duplicate", "Two Sum", "Group Anagrams"]);
    expect(section.match(/Good<\/button>/g)).toHaveLength(3);
  });

  it("is hidden when nothing is due yet", async () => {
    const html = await renderSignedIn({
      dueReviews: Response.json([review("two-sum", `${TODAY}T11:00:00Z`)]),
    });
    expect(html).toContain("NeetCode 150");
    expect(html).not.toContain("Review today");
  });

  it("is hidden for signed-out visitors", async () => {
    const { html } = await renderHome([ROW]);
    expect(html).not.toContain("Review today");
  });

  it("shows an error line without hiding the other cards when reviews fail to load", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const html = await renderSignedIn({
      dueReviews: Response.json(
        { code: "42703", message: "column neetcode_progress.review_card does not exist" },
        { status: 400 },
      ),
    });
    expect(html).toContain("Couldn't load your reviews. Try again later.");
    expect(html).toContain("Mark done</button>");
    expect(html).toContain("Solve on LeetCode");
  });
});

describe("streak section", () => {
  const dayLabels = (html: string) =>
    [...html.matchAll(/<li class="activity-day[^>]*>.*?<\/li>/g)].map(
      ([cell]) => cell.match(/<span class="visually-hidden">(.*?)<\/span>/)?.[1],
    );

  it("prompts a new user to solve their first problem, with no count or row", async () => {
    const html = await renderSignedIn();
    expect(html).toContain("Solve your first problem to start a streak.");
    expect(html).not.toContain("day streak");
    expect(dayLabels(html)).toEqual([]);
  });

  it("counts daily solves, NeetCode problems and reviews, above today's cards", async () => {
    const html = await renderSignedIn({
      dailySolves: Response.json([{ solved_at: "2026-12-23T11:00:00Z" }]),
      neetcodeSolves: Response.json([
        { done_at: "2026-12-21T20:00:00Z", review_times: ["2026-12-22T20:00:00Z"] },
      ]),
    });
    expect(html).toContain("3 day streak");
    const labels = dayLabels(html);
    expect(labels).toHaveLength(30);
    expect(labels[0]).toBe("November 24: no solve");
    expect(labels.slice(-4)).toEqual([
      "December 20: no solve",
      "December 21: solved",
      "December 22: solved",
      "December 23: solved",
    ]);
    expect(html.indexOf("<h2>Your streak</h2>")).toBeLessThan(html.indexOf("<h2>Today</h2>"));
  });

  it("asks a user whose streak ended to start a new one, and keeps the row", async () => {
    const html = await renderSignedIn({
      dailySolves: Response.json([{ solved_at: "2026-12-20T20:00:00Z" }]),
    });
    expect(html).toContain("Solve a problem today to start a new streak.");
    expect(html).not.toContain("Solve your first problem");
    expect(html).not.toContain("0 day streak");
    expect(dayLabels(html)).toContain("December 20: solved");
  });

  it("shows an error line without hiding the cards when the history fails to load", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const html = await renderSignedIn({
      dueReviews: Response.json([
        {
          leetcode_slug: "two-sum",
          review_card: scheduleReview(null, "Again", "UTC", new Date("2026-12-19T12:00:00Z")),
        },
      ]),
      neetcodeSolves: Response.json(
        { code: "42703", message: "column neetcode_progress.review_times does not exist" },
        { status: 400 },
      ),
    });
    expect(html).toContain("Couldn't load your streak. Try again later.");
    expect(html).not.toContain("Solve your first problem");
    expect(html).toContain("Solve on LeetCode");
    expect(html).toContain("<h2>Review today</h2>");
    expect(html).toContain("Mark done</button>");
  });

  it("is hidden for signed-out visitors", async () => {
    const { html } = await renderHome([ROW]);
    expect(html).not.toContain("Your streak");
  });
});

describe("sign-up pitch and email prompt", () => {
  const SIGN_UP = '<a class="button button-primary" href="/login">Sign up free</a>';

  it("tells signed-out visitors who it is for and offers sign-up above today's card", async () => {
    const { html } = await renderHome([ROW]);
    expect(html).toContain("developers preparing for software engineering interviews");
    expect(html).toContain(SIGN_UP);
    expect(html.indexOf(SIGN_UP)).toBeLessThan(html.indexOf("<h2>Today</h2>"));
    expect(html).not.toContain("Email me each morning");
  });

  it("offers the morning email to a signed-in user who has it off", async () => {
    const html = await renderSignedIn();
    expect(html).toContain('<input type="checkbox"/>Email me each morning');
    expect(html).not.toContain("Sign up free");
    expect(html).not.toContain("software engineering interviews");
  });

  it("drops the prompt once the email is on", async () => {
    const html = await renderSignedIn({
      profile: { timezone: "America/Los_Angeles", email_digest: true },
    });
    expect(html).not.toContain("Email me each morning");
  });

  it("leaves the signed-in user's address to the header", async () => {
    const html = await renderSignedIn();
    expect(html).not.toContain(EMAIL);
    expect(html).not.toContain("Signed in as");
  });
});
