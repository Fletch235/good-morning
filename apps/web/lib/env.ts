// Next.js inlines NEXT_PUBLIC_* variables at build time, but only when they are
// referenced literally (process.env.NEXT_PUBLIC_X), so don't loop over names.
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

export function supabaseEnv(): { url: string; anonKey: string } {
  if (!url || !anonKey) {
    throw new Error(
      "Missing NEXT_PUBLIC_SUPABASE_URL or NEXT_PUBLIC_SUPABASE_ANON_KEY. " +
        "Copy apps/web/.env.example to apps/web/.env.local and fill them in.",
    );
  }
  return { url, anonKey };
}
