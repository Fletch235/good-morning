import { AuthSessionMissingError, createClient as createSupabaseClient } from "@supabase/supabase-js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { createClient } = vi.hoisted(() => ({ createClient: vi.fn() }));

vi.mock("@/lib/supabase/server", () => ({ createClient }));

import { scheduleReview } from "@/lib/review";
import { markDoneOrReviewIfDue } from "@/lib/review-actions";
import type { StoredCard } from "@/types/database";

const USER_ID = "aaaaaaaa-0000-4000-8000-00000000000a";
const LA = "America/Los_Angeles";
const PROGRESS_PATH = "/rest/v1/neetcode_progress";

type Write = { method: string; url: URL; body: unknown };

const refused = () => Response.json({ code: "42501", message: "permission denied" }, { status: 403 });

function stubSupabase({
  rows = [],
  timezone = "UTC",
  signedIn = true,
  read = () => Response.json(rows),
  write = () => new Response(null, { status: 204 }),
}: {
  rows?: { review_card: StoredCard | null }[];
  timezone?: string;
  signedIn?: boolean;
  read?: () => Response;
  write?: () => Response;
}) {
  const writes: Write[] = [];
  const client = createSupabaseClient("https://db.test", "anon-key", {
    global: {
      fetch: async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = new URL(input instanceof Request ? input.url : input);
        const method = init?.method ?? "GET";
        if (url.pathname === "/rest/v1/profiles") return Response.json([{ timezone }]);
        if (url.pathname !== PROGRESS_PATH) throw new Error(`unexpected request to ${url}`);
        if (method === "GET") return read();
        writes.push({ method, url, body: JSON.parse(String(init?.body)) });
        return write();
      },
    },
  });
  const user = {
    id: USER_ID,
    app_metadata: {},
    user_metadata: {},
    aud: "authenticated",
    created_at: "2026-12-01T00:00:00Z",
  };
  vi.spyOn(client.auth, "getUser").mockResolvedValue(
    signedIn
      ? { data: { user }, error: null }
      : { data: { user: null }, error: new AuthSessionMissingError() },
  );
  createClient.mockResolvedValue(client);
  return writes;
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-26T18:00:00Z"));
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("markDoneOrReviewIfDue", () => {
  it("marks a new problem done and schedules it in one insert", async () => {
    const writes = stubSupabase({});
    await markDoneOrReviewIfDue("two-sum", "Good");
    expect(writes).toHaveLength(1);
    expect(writes[0]?.method).toBe("POST");
    expect(writes[0]?.body).toEqual({
      user_id: USER_ID,
      leetcode_slug: "two-sum",
      review_card: expect.objectContaining({
        due: "2026-12-29T18:00:00.000Z",
        last_review: "2026-12-26T18:00:00.000Z",
      }),
    });
  });

  it("moves a due review to a later date without touching anything else", async () => {
    const card = scheduleReview(null, "Good", "UTC", new Date("2026-12-23T18:00:00Z"));
    const writes = stubSupabase({ rows: [{ review_card: card }] });
    await markDoneOrReviewIfDue("two-sum", "Good");
    expect(writes).toHaveLength(1);
    expect(writes[0]?.method).toBe("PATCH");
    expect(writes[0]?.url.searchParams.get("user_id")).toBe(`eq.${USER_ID}`);
    expect(writes[0]?.url.searchParams.get("leetcode_slug")).toBe("eq.two-sum");
    expect(writes[0]?.body).toEqual({
      review_card: expect.objectContaining({ due: "2027-01-09T18:00:00.000Z" }),
    });
  });

  it("counts the days since the last review in the user's time zone", async () => {
    const card = scheduleReview(null, "Good", LA, new Date("2026-12-23T18:00:00-08:00"));
    const writes = stubSupabase({ rows: [{ review_card: card }], timezone: LA });
    await markDoneOrReviewIfDue("two-sum", "Good");
    expect(writes[0]?.body).toEqual({
      review_card: expect.objectContaining({ due: "2027-01-09T18:00:00.000Z" }),
    });
  });

  it("ignores a second rating on the same day", async () => {
    const card = scheduleReview(null, "Again", "UTC", new Date("2026-12-26T17:59:00Z"));
    const writes = stubSupabase({ rows: [{ review_card: card }] });
    await markDoneOrReviewIfDue("two-sum", "Easy");
    expect(writes).toEqual([]);
  });

  it("leaves a problem marked done before ratings existed unscheduled", async () => {
    const writes = stubSupabase({ rows: [{ review_card: null }] });
    await markDoneOrReviewIfDue("two-sum", "Good");
    expect(writes).toEqual([]);
  });

  it("rejects without writing when nobody is signed in", async () => {
    const writes = stubSupabase({ signedIn: false });
    await expect(markDoneOrReviewIfDue("two-sum", "Good")).rejects.toThrow();
    expect(writes).toEqual([]);
  });

  it("rejects without writing when progress can't be read", async () => {
    const writes = stubSupabase({ read: refused });
    await expect(markDoneOrReviewIfDue("two-sum", "Good")).rejects.toThrow();
    expect(writes).toEqual([]);
  });

  it("rejects when marking done isn't saved", async () => {
    stubSupabase({ write: refused });
    await expect(markDoneOrReviewIfDue("two-sum", "Good")).rejects.toThrow();
  });

  it("rejects when a review isn't saved", async () => {
    const card = scheduleReview(null, "Good", "UTC", new Date("2026-12-23T18:00:00Z"));
    stubSupabase({ rows: [{ review_card: card }], write: refused });
    await expect(markDoneOrReviewIfDue("two-sum", "Good")).rejects.toThrow();
  });
});
