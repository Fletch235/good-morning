import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { createClient, exchangeCodeForSession, verifyOtp } = vi.hoisted(() => ({
  createClient: vi.fn(),
  exchangeCodeForSession: vi.fn(),
  verifyOtp: vi.fn(),
}));

vi.mock("@/lib/supabase/server", () => ({ createClient }));

import { GET } from "@/app/auth/callback/route";

const ORIGIN = "https://app.test";

async function callback(query: string) {
  const res = await GET(new NextRequest(`${ORIGIN}/auth/callback${query}`));
  const location = res.headers.get("location");
  if (location === null) throw new Error(`expected a redirect, got status ${res.status}`);
  return { res, location: new URL(location) };
}

beforeEach(() => {
  vi.resetAllMocks();
  exchangeCodeForSession.mockResolvedValue({ data: {}, error: null });
  verifyOtp.mockResolvedValue({ data: {}, error: null });
  createClient.mockResolvedValue({ auth: { exchangeCodeForSession, verifyOtp } });
});

describe("GET /auth/callback", () => {
  describe("error params from Supabase", () => {
    it("prefers error_code over error and passes everything through", async () => {
      const { location } = await callback(
        "?error_code=otp_expired&error=access_denied&error_description=Link+expired",
      );
      expect(location.origin).toBe(ORIGIN);
      expect(location.pathname).toBe("/auth/error");
      expect(location.searchParams.get("error_code")).toBe("otp_expired");
      expect(location.searchParams.get("error")).toBe("access_denied");
      expect(location.searchParams.get("error_description")).toBe("Link expired");
      expect(createClient).not.toHaveBeenCalled();
    });

    it("falls back to error when there is no error_code", async () => {
      const { location } = await callback("?error=access_denied");
      expect(location.pathname).toBe("/auth/error");
      expect(location.searchParams.get("error_code")).toBe("access_denied");
      expect(location.searchParams.get("error")).toBe("access_denied");
      expect(location.searchParams.has("error_description")).toBe(false);
      expect(createClient).not.toHaveBeenCalled();
    });
  });

  describe("successful sign-in", () => {
    it("exchanges a PKCE code for a session", async () => {
      const { location } = await callback("?code=abc");
      expect(exchangeCodeForSession).toHaveBeenCalledWith("abc");
      expect(verifyOtp).not.toHaveBeenCalled();
      expect(location.href).toBe(`${ORIGIN}/`);
    });

    it("verifies a token_hash with a valid email OTP type", async () => {
      const { location } = await callback("?token_hash=th&type=magiclink");
      expect(verifyOtp).toHaveBeenCalledWith({ token_hash: "th", type: "magiclink" });
      expect(exchangeCodeForSession).not.toHaveBeenCalled();
      expect(location.href).toBe(`${ORIGIN}/`);
    });

    it("always lands on the origin root, ignoring redirect params", async () => {
      const { location } = await callback(
        "?code=abc&next=https://evil.test&redirect_to=https://evil.test/steal",
      );
      expect(location.href).toBe(`${ORIGIN}/`);
    });
  });

  describe("missing or unusable params", () => {
    it.each([
      ["token_hash with an unknown type", "?token_hash=th&type=bogus"],
      ["token_hash with no type", "?token_hash=th"],
      ["no params at all", ""],
    ])("redirects to missing_code for %s", async (_label, query) => {
      const { location } = await callback(query);
      expect(location.pathname).toBe("/auth/error");
      expect(location.searchParams.get("error_code")).toBe("missing_code");
      expect(verifyOtp).not.toHaveBeenCalled();
      expect(exchangeCodeForSession).not.toHaveBeenCalled();
    });
  });

  describe("Supabase returns an error", () => {
    it("uses the error's code and message", async () => {
      exchangeCodeForSession.mockResolvedValue({
        data: {},
        error: { code: "flow_state_expired", message: "expired" },
      });
      const { location } = await callback("?code=abc");
      expect(location.pathname).toBe("/auth/error");
      expect(location.searchParams.get("error_code")).toBe("flow_state_expired");
      expect(location.searchParams.get("error_description")).toBe("expired");
    });

    it("falls back to auth_failed when the error has no code", async () => {
      verifyOtp.mockResolvedValue({ data: {}, error: { message: "Token has expired" } });
      const { location } = await callback("?token_hash=th&type=email");
      expect(location.pathname).toBe("/auth/error");
      expect(location.searchParams.get("error_code")).toBe("auth_failed");
      expect(location.searchParams.get("error_description")).toBe("Token has expired");
    });
  });

  describe("unexpected failures", () => {
    it("redirects to auth_failed instead of a 500 when createClient rejects", async () => {
      createClient.mockRejectedValue(new Error("unreachable"));
      const { res, location } = await callback("?code=abc");
      expect(res.status).toBeGreaterThanOrEqual(300);
      expect(res.status).toBeLessThan(400);
      expect(location.pathname).toBe("/auth/error");
      expect(location.searchParams.get("error_code")).toBe("auth_failed");
      expect(location.searchParams.get("error_description")).toBe("unreachable");
    });

    it("redirects to auth_failed when the Supabase call throws", async () => {
      exchangeCodeForSession.mockRejectedValue(new Error("fetch failed"));
      const { location } = await callback("?code=abc");
      expect(location.pathname).toBe("/auth/error");
      expect(location.searchParams.get("error_code")).toBe("auth_failed");
      expect(location.searchParams.get("error_description")).toBe("fetch failed");
    });
  });
});
