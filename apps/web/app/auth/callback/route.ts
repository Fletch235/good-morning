import type { EmailOtpType } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";

const EMAIL_OTP_TYPES: readonly EmailOtpType[] = [
  "email",
  "magiclink",
  "signup",
  "invite",
  "recovery",
  "email_change",
];

function isEmailOtpType(value: string): value is EmailOtpType {
  return (EMAIL_OTP_TYPES as readonly string[]).includes(value);
}

// Where magic links and Google OAuth send the browser back to. Supabase puts
// one of these in the query string:
//   ?code=...                    PKCE flow (default for @supabase/ssr)
//   ?token_hash=...&type=email   custom email template (works across browsers)
//   ?error=...&error_code=...    something went wrong (e.g. Google cancelled)
// On success we always go to "/" - we never read a redirect target from the
// URL, so this route can't be abused as an open redirect.
export async function GET(request: NextRequest) {
  const { searchParams, origin } = new URL(request.url);

  const toError = (errorCode: string, description?: string, error?: string) => {
    const query = new URLSearchParams({ error_code: errorCode });
    if (error) query.set("error", error);
    if (description) query.set("error_description", description);
    return NextResponse.redirect(`${origin}/auth/error?${query.toString()}`);
  };

  const error = searchParams.get("error");
  const errorCode = searchParams.get("error_code");
  if (error || errorCode) {
    return toError(
      errorCode ?? error ?? "auth_failed",
      searchParams.get("error_description") ?? undefined,
      error ?? undefined,
    );
  }

  const code = searchParams.get("code");
  const tokenHash = searchParams.get("token_hash");
  const type = searchParams.get("type");

  try {
    const supabase = await createClient();
    let result;
    if (code) {
      result = await supabase.auth.exchangeCodeForSession(code);
    } else if (tokenHash && type && isEmailOtpType(type)) {
      result = await supabase.auth.verifyOtp({ token_hash: tokenHash, type });
    } else {
      return toError("missing_code", "The sign-in link is missing its code.");
    }

    if (result.error) {
      return toError(result.error.code ?? "auth_failed", result.error.message);
    }
  } catch (caught) {
    // e.g. Supabase unreachable - still show the error page, never a 500.
    const message = caught instanceof Error ? caught.message : undefined;
    return toError("auth_failed", message);
  }

  return NextResponse.redirect(`${origin}/`);
}
