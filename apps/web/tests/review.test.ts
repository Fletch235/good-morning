import { describe, expect, it } from "vitest";
import { NEETCODE_150 } from "@/lib/neetcode";
import { isDue, scheduleReview, selectDue } from "@/lib/review";
import type { StoredCard } from "@/types/database";

const LA = "America/Los_Angeles";

const at = (iso: string) => new Date(iso);

const cardDue = (due: string) =>
  scheduleReview(null, "Again", "UTC", new Date(at(due).getTime() - 24 * 60 * 60 * 1000));

const row = (leetcode_slug: string, due: string) => ({ leetcode_slug, review_card: cardDue(due) });

const slugs = (rows: ReturnType<typeof row>[], timezone: string | null, now: string) =>
  selectDue(rows, timezone, at(now)).map((problem) => problem.leetcode_slug);

describe("scheduleReview", () => {
  it.each([
    ["Again", "2026-12-27T18:00:00.000Z"],
    ["Hard", "2026-12-28T18:00:00.000Z"],
    ["Good", "2026-12-29T18:00:00.000Z"],
    ["Easy", "2027-01-03T18:00:00.000Z"],
  ] as const)("schedules a first %s for %s", (rating, due) => {
    const card = scheduleReview(null, rating, "UTC", at("2026-12-26T18:00:00Z"));
    expect(card.due).toBe(due);
    expect(card.last_review).toBe("2026-12-26T18:00:00.000Z");
  });

  it("builds on earlier ratings after the card is stored as JSON", () => {
    const ratings = [
      ["Good", "2026-12-29T18:00:00.000Z"],
      ["Good", "2027-01-12T18:00:00.000Z"],
      ["Again", "2027-01-14T18:00:00.000Z"],
      ["Good", "2027-01-19T18:00:00.000Z"],
    ] as const;
    let card: StoredCard | null = null;
    let now = "2026-12-26T18:00:00.000Z";
    for (const [rating, due] of ratings) {
      const next: StoredCard = scheduleReview(card, rating, "UTC", at(now));
      expect(next.due).toBe(due);
      card = JSON.parse(JSON.stringify(next)) as StoredCard;
      now = due;
    }
  });
});

describe("scheduleReview across time zones", () => {
  it.each([
    ["UTC", "Z"],
    [LA, "-08:00"],
    ["Asia/Tokyo", "+09:00"],
  ])("gives the same intervals for the same local review times in %s", (timezone, offset) => {
    const mondayEvening = at(`2027-01-04T17:00:00${offset}`);
    const tuesdayMorning = at(`2027-01-05T07:00:00${offset}`);
    const fridayMorning = at(`2027-01-08T07:00:00${offset}`);

    const first = scheduleReview(null, "Again", timezone, mondayEvening);
    expect(at(first.due)).toEqual(at(`2027-01-05T17:00:00${offset}`));

    const second = scheduleReview(first, "Good", timezone, tuesdayMorning);
    expect(second.stability).toBeGreaterThan(first.stability);
    expect(at(second.due)).toEqual(at(`2027-01-08T07:00:00${offset}`));

    const third = scheduleReview(second, "Good", timezone, fridayMorning);
    expect(at(third.due)).toEqual(at(`2027-01-16T07:00:00${offset}`));
  });
});

describe("selectDue", () => {
  it("lists a problem from local midnight on its due date, before the due time", () => {
    const rows = [row("two-sum", "2026-12-26T18:00:00-08:00")];
    expect(slugs(rows, LA, "2026-12-26T00:00:00-08:00")).toEqual(["two-sum"]);
  });

  it("leaves out a problem due tomorrow, even once the UTC date has rolled over", () => {
    const rows = [row("two-sum", "2026-12-26T18:00:00-08:00")];
    expect(slugs(rows, LA, "2026-12-25T23:59:00-08:00")).toEqual([]);
  });

  it("lists the three oldest of four due problems, oldest first", () => {
    const rows = [
      row("two-sum", "2026-12-24T10:00:00Z"),
      row("valid-anagram", "2026-12-26T10:00:00Z"),
      row("group-anagrams", "2026-12-20T10:00:00Z"),
      row("contains-duplicate", "2026-12-25T10:00:00Z"),
    ];
    expect(slugs(rows, "UTC", "2026-12-26T12:00:00Z")).toEqual([
      "group-anagrams",
      "two-sum",
      "contains-duplicate",
    ]);
  });

  it("returns the problem's details from the NeetCode 150 list", () => {
    const [problem] = selectDue(
      [row("two-sum", "2026-12-26T10:00:00Z")],
      "UTC",
      at("2026-12-26T12:00:00Z"),
    );
    expect(problem).toEqual(NEETCODE_150.find((p) => p.leetcode_slug === "two-sum"));
  });

  it.each([null, "Not/AZone"])("uses the UTC day when the time zone is %s", (timezone) => {
    const rows = [row("two-sum", "2026-12-26T18:00:00Z")];
    expect(slugs(rows, timezone, "2026-12-25T23:59:00Z")).toEqual([]);
    expect(slugs(rows, timezone, "2026-12-26T00:00:00Z")).toEqual(["two-sum"]);
  });
});

describe("isDue", () => {
  it("doesn't bring a problem back on the 25-hour day it was rated", () => {
    const card = scheduleReview(null, "Again", LA, at("2026-11-01T00:10:00-07:00"));
    expect(at(card.due)).toEqual(at("2026-11-01T23:10:00-08:00"));
    expect(isDue(card, LA, at("2026-11-01T23:30:00-08:00"))).toBe(false);
    expect(isDue(card, LA, at("2026-11-02T00:00:00-08:00"))).toBe(true);
  });
});
