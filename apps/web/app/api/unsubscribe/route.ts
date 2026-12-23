import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";

// POST only: the confirm button on /unsubscribe, and mail clients' one-click
// unsubscribe (RFC 8058 List-Unsubscribe-Post, set by fetcher/send_digest.py).
// A GET would let email scanners that prefetch links unsubscribe people.
//
// The token is checked inside Postgres by unsubscribe_email_digest (an HMAC
// over the user id), so this works signed out with just the anon key.
export async function POST(request: NextRequest) {
  const token = request.nextUrl.searchParams.get("token") ?? "";

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("unsubscribe_email_digest", { token });
  if (error) {
    // Never log the token: it is a working unsubscribe credential.
    console.error("unsubscribe_email_digest failed:", error.message);
  }

  const status = !error && data === true ? "done" : "invalid";
  // 303 tells the browser to follow the redirect with a GET.
  return NextResponse.redirect(new URL(`/unsubscribe?status=${status}`, request.url), {
    status: 303,
  });
}
