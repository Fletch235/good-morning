import { describe, expect, it } from "vitest";
import { deriveTodayFromProgress, NEETCODE_150, parseProblem } from "@/lib/neetcode";

const LA = "America/Los_Angeles";

const at = (iso: string) => new Date(iso);
const done = (leetcode_slug: string, done_at: string) => ({ leetcode_slug, done_at });

describe("NeetCode 150 list", () => {
  it("has exactly 150 entries", () => {
    expect(NEETCODE_150).toHaveLength(150);
  });

  it("has unique slugs", () => {
    expect(new Set(NEETCODE_150.map((p) => p.neetcode_slug)).size).toBe(150);
    expect(new Set(NEETCODE_150.map((p) => p.leetcode_slug)).size).toBe(150);
  });

  it.each(NEETCODE_150)("has every field filled for $leetcode_slug", (problem) => {
    expect(problem).toEqual({
      neetcode_slug: expect.stringMatching(/^[a-z0-9-]+$/),
      leetcode_slug: expect.stringMatching(/^[a-z0-9-]+$/),
      title: expect.stringMatching(/\S/),
      difficulty: expect.stringMatching(/^(Easy|Medium|Hard)$/),
      category: expect.stringMatching(/\S/),
    });
  });
});

describe("parseProblem", () => {
  it("rejects a misspelled difficulty, naming the problem and the value", () => {
    const row = {
      neetcode_slug: "two-integer-sum",
      leetcode_slug: "two-sum",
      title: "Two Sum",
      difficulty: "Meduim",
      category: "Arrays & Hashing",
    };
    expect(() => parseProblem(row)).toThrow(/two-sum.*Meduim/);
  });
});

describe("deriveTodayFromProgress", () => {
  it("gives a new user problem 1", () => {
    expect(deriveTodayFromProgress([], LA, at("2026-12-25T10:00:00-08:00"))).toMatchObject({
      status: "open",
      problem: { leetcode_slug: "contains-duplicate" },
      doneCount: 0,
    });
  });

  it("offers an unfinished problem again the next day", () => {
    const progress = [done("contains-duplicate", "2026-12-24T10:00:00-08:00")];
    for (const now of ["2026-12-25T10:00:00-08:00", "2026-12-26T10:00:00-08:00"]) {
      expect(deriveTodayFromProgress(progress, LA, at(now))).toMatchObject({
        status: "open",
        problem: { leetcode_slug: "valid-anagram" },
        doneCount: 1,
      });
    }
  });

  it("keeps a finished problem until local midnight, not UTC midnight", () => {
    const progress = [done("contains-duplicate", "2026-12-25T10:00:00-08:00")];

    expect(deriveTodayFromProgress(progress, LA, at("2026-12-25T23:59:00-08:00"))).toMatchObject({
      status: "doneToday",
      problem: { leetcode_slug: "contains-duplicate" },
      doneCount: 1,
    });
    expect(deriveTodayFromProgress(progress, LA, at("2026-12-26T00:00:00-08:00"))).toMatchObject({
      status: "open",
      problem: { leetcode_slug: "valid-anagram" },
      doneCount: 1,
    });
  });

  it("uses the real local day once a missing time zone is filled in", () => {
    const progress = [done("contains-duplicate", "2026-12-25T19:00:00-08:00")];
    const statusAt = (timezone: string | null, now: string) =>
      deriveTodayFromProgress(progress, timezone, at(now)).status;

    expect(statusAt(null, "2026-12-25T19:01:00-08:00")).toBe("doneToday");
    expect(statusAt(LA, "2026-12-25T19:02:00-08:00")).toBe("doneToday");
    expect(statusAt(LA, "2026-12-26T10:00:00-08:00")).toBe("open");
  });

  it("gives the first problem not done, even if later ones are", () => {
    const progress = [
      done("contains-duplicate", "2026-12-20T10:00:00-08:00"),
      done("two-sum", "2026-12-21T10:00:00-08:00"),
    ];
    expect(
      deriveTodayFromProgress(progress, LA, at("2026-12-25T10:00:00-08:00")),
    ).toMatchObject({
      status: "open",
      problem: { leetcode_slug: "valid-anagram" },
      doneCount: 2,
    });
  });

  it.each([null, "Not/AZone"])("uses the UTC day when the time zone is %s", (timezone) => {
    const progress = [done("contains-duplicate", "2026-12-25T18:00:00Z")];
    const statusAt = (now: string) => deriveTodayFromProgress(progress, timezone, at(now)).status;

    expect(statusAt("2026-12-25T23:59:00Z")).toBe("doneToday");
    expect(statusAt("2026-12-26T00:00:00Z")).toBe("open");
  });

  it("has no problem left once all 150 are done", () => {
    const progress = NEETCODE_150.map((p) => done(p.leetcode_slug, "2026-12-20T10:00:00-08:00"));
    expect(deriveTodayFromProgress(progress, LA, at("2026-12-25T10:00:00-08:00"))).toEqual({
      status: "finished",
      doneCount: 150,
    });
  });
});
