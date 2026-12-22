import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "Sign-in problem · Good Morning" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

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

export default async function AuthErrorPage({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const errorCode = first(params["error_code"]);
  const error = first(params["error"]);
  const description = first(params["error_description"]);

  // Prefer the specific error_code (otp_expired) over the generic error
  // (access_denied is also sent alongside otp_expired).
  const title =
    knownTitle(errorCode) ?? knownTitle(error) ?? "Something went wrong signing you in.";

  return (
    <>
      <h1>{title}</h1>
      {/* React escapes this text, so a crafted URL can't inject HTML. */}
      {description ? <p className="muted">{description}</p> : null}
      <p>
        <Link href="/login" className="button button-primary">
          Try again
        </Link>
      </p>
    </>
  );
}
