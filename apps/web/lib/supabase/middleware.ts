import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { supabaseEnv } from "@/lib/env";

// Runs before every matched request (see proxy.ts). Its only job is to keep
// the auth session fresh: getUser() refreshes an expired access token and the
// new cookies are written to both the request (so Server Components see them)
// and the response (so the browser stores them). Every page stays public, so
// nobody is redirected here.
export async function updateSession(request: NextRequest) {
  const { url, anonKey } = supabaseEnv();
  let response = NextResponse.next({ request });

  const supabase = createServerClient(url, anonKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet, headers) {
        for (const { name, value } of cookiesToSet) {
          request.cookies.set(name, value);
        }
        response = NextResponse.next({ request });
        for (const { name, value, options } of cookiesToSet) {
          response.cookies.set(name, value, options);
        }
        // Cache-Control etc. so a CDN never serves one user's cookies to another.
        for (const [key, value] of Object.entries(headers)) {
          response.headers.set(key, value);
        }
      },
    },
  });

  // Don't put code between createServerClient and getUser(): getUser() is what
  // triggers the refresh. Unlike getSession(), it verifies the token with
  // Supabase instead of trusting the cookie.
  await supabase.auth.getUser();

  return response;
}
