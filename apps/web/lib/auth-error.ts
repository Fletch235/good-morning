function knownTitle(code: string | undefined): string | undefined {
  switch (code) {
    case "otp_expired":
      return "This sign-in link has expired or was already used.";
    case "access_denied":
      return "Sign-in was cancelled.";
    case "flow_state_not_found":
    case "flow_state_expired":
    case "bad_code_verifier":
    case "pkce_code_verifier_not_found":
    case "missing_code":
      return "Open the link in the same browser you requested it from.";
    default:
      return undefined;
  }
}

// Heading for /auth/error. Prefer the specific error_code (otp_expired) over
// the generic error (access_denied is also sent alongside otp_expired).
export function authErrorTitle(errorCode: string | undefined, error: string | undefined): string {
  return knownTitle(errorCode) ?? knownTitle(error) ?? "Something went wrong signing you in.";
}
