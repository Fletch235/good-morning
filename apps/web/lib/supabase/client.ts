import { createBrowserClient } from "@supabase/ssr";
import { supabaseEnv } from "@/lib/env";

// Supabase client for Client Components ("use client"). It stores the session
// in cookies so the server (and proxy.ts) can read the same session.
export function createClient() {
  const { url, anonKey } = supabaseEnv();
  return createBrowserClient(url, anonKey);
}
