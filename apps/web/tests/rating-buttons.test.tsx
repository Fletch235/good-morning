// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { markDoneOrReviewIfDue, refresh } = vi.hoisted(() => ({
  markDoneOrReviewIfDue: vi.fn(),
  refresh: vi.fn(),
}));

vi.mock("@/lib/review-actions", () => ({ markDoneOrReviewIfDue }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));

import MarkDoneButton from "@/components/MarkDoneButton";

let container: HTMLElement;
let root: Root;

const buttons = () => [...container.querySelectorAll("button")];

async function click(label: string) {
  const button = buttons().find((b) => b.textContent === label);
  if (button === undefined) throw new Error(`no ${label} button`);
  await act(async () => button.click());
}

beforeEach(async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  markDoneOrReviewIfDue.mockReset();
  refresh.mockReset();
  container = document.createElement("div");
  root = createRoot(container);
  await act(async () => root.render(<MarkDoneButton leetcodeSlug="two-sum" />));
});

afterEach(async () => {
  await act(async () => root.unmount());
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("marking a problem done", () => {
  it("asks for one of four ratings before saving anything", async () => {
    await click("Mark done");
    expect(buttons().map((b) => b.textContent)).toEqual(["Again", "Hard", "Good", "Easy"]);
    expect(markDoneOrReviewIfDue).not.toHaveBeenCalled();
  });

  it("saves the chosen rating once and refreshes the page", async () => {
    markDoneOrReviewIfDue.mockResolvedValue(undefined);
    await click("Mark done");
    await click("Good");
    expect(markDoneOrReviewIfDue.mock.calls).toEqual([["two-sum", "Good"]]);
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(buttons().every((b) => b.disabled)).toBe(true);
  });

  it("shows an error and lets the user try again when saving fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    markDoneOrReviewIfDue.mockRejectedValue(new Error("offline"));
    await click("Mark done");
    await click("Good");
    expect(container.textContent).toContain("Couldn't save. Try again.");
    expect(buttons().some((b) => b.disabled)).toBe(false);
    expect(refresh).not.toHaveBeenCalled();
  });
});
