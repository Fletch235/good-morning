import { describe, expect, it } from "vitest";
import { authErrorTitle } from "@/lib/auth-error";

const SAME_BROWSER = "Open the link in the same browser you requested it from.";
const GENERIC = "Something went wrong signing you in.";

describe("authErrorTitle", () => {
  it("prefers error_code over error", () => {
    expect(authErrorTitle("otp_expired", "access_denied")).toBe(
      "This sign-in link has expired or was already used.",
    );
  });

  it("uses error when there is no error_code", () => {
    expect(authErrorTitle(undefined, "access_denied")).toBe("Sign-in was cancelled.");
  });

  it.each(["missing_code", "flow_state_not_found", "bad_code_verifier"])(
    "maps %s to the same-browser title",
    (code) => {
      expect(authErrorTitle(code, undefined)).toBe(SAME_BROWSER);
    },
  );

  it("falls back to error when error_code is unknown", () => {
    expect(authErrorTitle("something_new", "access_denied")).toBe("Sign-in was cancelled.");
  });

  it("falls back to a generic title for unknown codes", () => {
    expect(authErrorTitle("something_new", "also_new")).toBe(GENERIC);
  });

  it("falls back to a generic title when nothing is given", () => {
    expect(authErrorTitle(undefined, undefined)).toBe(GENERIC);
  });
});
