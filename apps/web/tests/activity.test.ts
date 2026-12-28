import { describe, expect, it } from "vitest";
import { summarizeSolves } from "@/lib/activity";

const LA = "America/Los_Angeles";

function summarize(solvedAt: string[], timezone: string | null, now: string) {
  const activity = summarizeSolves(
    solvedAt.map((time) => new Date(time)),
    timezone,
    new Date(now),
  );
  if (activity.status !== "loaded") throw new Error(`expected loaded, got ${activity.status}`);
  return activity;
}

describe("summarizeSolves", () => {
  it("reports a user with no solves as new", () => {
    expect(summarizeSolves([], "UTC", new Date("2026-12-23T12:00:00Z"))).toEqual({ status: "new" });
  });

  it("counts consecutive days, and several solves on one day once", () => {
    const { streak } = summarize(
      [
        "2026-12-23T09:00:00Z",
        "2026-12-23T08:00:00Z",
        "2026-12-22T09:00:00Z",
        "2026-12-21T09:00:00Z",
        "2026-12-19T09:00:00Z",
      ],
      "UTC",
      "2026-12-23T12:00:00Z",
    );
    expect(streak).toBe(3);
  });

  it("keeps the streak while today has no solve yet", () => {
    const solves = ["2026-12-22T09:00:00Z", "2026-12-21T09:00:00Z"];
    expect(summarize(solves, "UTC", "2026-12-23T23:59:00Z").streak).toBe(2);
  });

  it("breaks the streak once a full day is missed", () => {
    const solves = ["2026-12-22T09:00:00Z", "2026-12-21T09:00:00Z"];
    expect(summarize(solves, "UTC", "2026-12-24T00:00:00Z").streak).toBe(0);
  });

  it("counts a streak longer than the 30 days shown", () => {
    const solves = Array.from({ length: 40 }, (_, i) =>
      new Date(Date.UTC(2026, 11, 23 - i, 9)).toISOString(),
    );
    const { streak, days } = summarize(solves, "UTC", "2026-12-23T12:00:00Z");
    expect(streak).toBe(40);
    expect(days).toHaveLength(30);
  });

  it("lists the last 30 days oldest first, marking the solved ones", () => {
    const { days } = summarize(
      ["2026-12-22T09:00:00Z", "2026-11-24T09:00:00Z", "2026-11-23T09:00:00Z"],
      "UTC",
      "2026-12-23T12:00:00Z",
    );
    expect(days).toHaveLength(30);
    expect(days[0]).toEqual({ date: "2026-11-24", solved: true });
    expect(days[29]).toEqual({ date: "2026-12-23", solved: false });
    expect(days.filter((day) => day.solved).map((day) => day.date)).toEqual([
      "2026-11-24",
      "2026-12-22",
    ]);
  });

  it("assigns solves to days in the user's time zone, or UTC when it is unknown", () => {
    const solves = ["2026-12-21T20:00:00Z", "2026-12-23T07:30:00Z"];
    const now = "2026-12-23T18:00:00Z";
    expect(summarize(solves, LA, now).streak).toBe(2);
    expect(summarize(solves, "UTC", now).streak).toBe(1);
    expect(summarize(solves, null, now).streak).toBe(1);
  });

  it("includes the 23-hour day when clocks go forward", () => {
    const { streak, days } = summarize(
      ["2027-03-13T12:00:00-08:00", "2027-03-14T12:00:00-07:00", "2027-03-15T00:10:00-07:00"],
      LA,
      "2027-03-15T00:30:00-07:00",
    );
    expect(streak).toBe(3);
    expect(days.slice(-3)).toEqual([
      { date: "2027-03-13", solved: true },
      { date: "2027-03-14", solved: true },
      { date: "2027-03-15", solved: true },
    ]);
  });

  it("counts the 25-hour day once when clocks go back", () => {
    const { streak, days } = summarize(
      ["2026-10-30T12:00:00-07:00", "2026-10-31T12:00:00-07:00", "2026-11-01T00:10:00-07:00"],
      LA,
      "2026-11-01T23:30:00-08:00",
    );
    expect(streak).toBe(3);
    expect(new Set(days.map((day) => day.date)).size).toBe(30);
    expect(days.slice(-3)).toEqual([
      { date: "2026-10-30", solved: true },
      { date: "2026-10-31", solved: true },
      { date: "2026-11-01", solved: true },
    ]);
  });
});
