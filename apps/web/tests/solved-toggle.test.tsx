// @vitest-environment happy-dom
import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { createClient } = vi.hoisted(() => ({ createClient: vi.fn() }));

vi.mock("@/lib/supabase/client", () => ({ createClient }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

import SolvedToggle from "@/components/SolvedToggle";

const USER_ID = "aaaaaaaa-0000-4000-8000-00000000000a";

let container: HTMLElement;
let root: Root;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  container = document.createElement("div");
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function renderAndClick(initialSolved: boolean, respond: () => Response) {
  const requests: { url: URL; method: string | undefined; body: unknown }[] = [];
  createClient.mockReturnValue(
    createSupabaseClient("https://db.test", "anon-key", {
      global: {
        fetch: async (input: RequestInfo | URL, init?: RequestInit) => {
          requests.push({
            url: new URL(input instanceof Request ? input.url : input),
            method: init?.method,
            body: init?.body,
          });
          return respond();
        },
      },
    }),
  );
  await act(async () =>
    root.render(<SolvedToggle userId={USER_ID} itemId={7} initialSolved={initialSolved} />),
  );
  await act(async () => container.querySelector("button")?.click());
  return requests;
}

const saved = () => new Response(null, { status: 204 });
const refused = () => Response.json({ code: "42501", message: "permission denied" }, { status: 403 });

describe("solved toggle", () => {
  it("marks the item solved and offers an undo", async () => {
    const requests = await renderAndClick(false, saved);
    expect(container.textContent).toContain("Solved.");
    expect(container.querySelector("button")?.textContent).toBe("Undo");
    expect(requests).toHaveLength(1);
    expect(requests[0]?.method).toBe("POST");
    expect(requests[0]?.url.pathname).toBe("/rest/v1/content_progress");
    expect(JSON.parse(String(requests[0]?.body))).toEqual({
      user_id: USER_ID,
      content_item_id: 7,
    });
  });

  it("undoes a solve by deleting only that user's row for that item", async () => {
    const requests = await renderAndClick(true, saved);
    expect(container.textContent).not.toContain("Solved.");
    expect(container.querySelector("button")?.textContent).toBe("Mark solved");
    expect(requests).toHaveLength(1);
    expect(requests[0]?.method).toBe("DELETE");
    expect(requests[0]?.url.pathname).toBe("/rest/v1/content_progress");
    expect(requests[0]?.url.searchParams.get("user_id")).toBe(`eq.${USER_ID}`);
    expect(requests[0]?.url.searchParams.get("content_item_id")).toBe("eq.7");
  });

  it("goes back to unsolved with an error when marking fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    await renderAndClick(false, refused);
    expect(container.textContent).not.toContain("Solved.");
    expect(container.querySelector("button")?.textContent).toBe("Mark solved");
    expect(container.textContent).toContain("Couldn't save. Try again.");
  });

  it("goes back to solved with an error when undoing fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    await renderAndClick(true, refused);
    expect(container.textContent).toContain("Solved.");
    expect(container.querySelector("button")?.textContent).toBe("Undo");
    expect(container.textContent).toContain("Couldn't save. Try again.");
  });
});
