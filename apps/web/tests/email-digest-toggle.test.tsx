// @vitest-environment happy-dom
import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";

const { createClient } = vi.hoisted(() => ({ createClient: vi.fn() }));

vi.mock("@/lib/supabase/client", () => ({ createClient }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

import EmailDigestToggle from "@/components/EmailDigestToggle";

const USER_ID = "aaaaaaaa-0000-4000-8000-00000000000a";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("email digest toggle", () => {
  it("saves email_digest on the user's own profile when ticked", async () => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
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
            return new Response(null, { status: 204 });
          },
        },
      }),
    );
    const container = document.createElement("div");
    const root = createRoot(container);

    await act(async () => root.render(<EmailDigestToggle userId={USER_ID} initial={false} />));
    await act(async () => container.querySelector("input")?.click());

    expect(requests).toHaveLength(1);
    expect(requests[0]?.method).toBe("PATCH");
    expect(requests[0]?.url.pathname).toBe("/rest/v1/profiles");
    expect(requests[0]?.url.searchParams.get("id")).toBe(`eq.${USER_ID}`);
    expect(JSON.parse(String(requests[0]?.body))).toEqual({ email_digest: true });
    expect(container.querySelector("input")?.checked).toBe(true);
    await act(async () => root.unmount());
  });

  it("follows the saved value when it changes elsewhere", async () => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const container = document.createElement("div");
    const root = createRoot(container);

    await act(async () => root.render(<EmailDigestToggle userId={USER_ID} initial={false} />));
    await act(async () => root.render(<EmailDigestToggle userId={USER_ID} initial={true} />));

    expect(container.querySelector("input")?.checked).toBe(true);
    await act(async () => root.unmount());
  });
});
