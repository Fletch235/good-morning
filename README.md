This is a project that aggregates information that I want to learn more about daily. Daily medicine for an aspiring SWE is the goal...


# todo:
- LeetCode Daily Problem
- LeetCode Spaced Repetition List
- System Design Primer
- Engineering Blog Post
- Behavioral Question Practice
- CS Fundamentals Flashcard Section
- Geeks for Geeks company interview writeup and engineering blog from that company
- HackerNews
- Lobsters
- Paper from Papers We Love


# Web app setup (Next.js + Supabase Auth)

The site lives in `apps/web` (Next.js App Router, a pnpm workspace package).
Sign-in uses Supabase Auth with an email magic link or Google. The session is
kept in cookies via `@supabase/ssr`, so both server and browser code can see
who is signed in.

How a sign-in works: `/login` asks Supabase to email a link or start Google
OAuth. Both come back to `/auth/callback?code=...`, which swaps the one-time
code for a session cookie and redirects to `/`. `proxy.ts` refreshes the
session on every request. Problems end up on `/auth/error` with a readable
message and a "Try again" link.

## 1. Environment variables

```sh
cp apps/web/.env.example apps/web/.env.local
```

Fill in `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` from
Supabase → Project Settings → API. Use the **anon / publishable** key. These
values are sent to the browser, so never paste the `service_role` key here
(it bypasses Row Level Security). Don't copy anything else from the root
`.env` either: that file is for the Python fetcher only. It has no anon key,
so copy the anon key from Supabase → Project Settings → API.

Once a Vercel project exists, add the same two variables
(`NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY`, anon key only)
under Vercel → Project → Settings → Environment Variables for Production and
Preview, then redeploy. `NEXT_PUBLIC_*` values are baked in at build time, so
an existing deployment won't pick them up until it is rebuilt.

## 2. Database

1. Open Supabase → SQL Editor, paste
   `supabase/migrations/20261221000000_create_profiles.sql` and run it. It
   creates `public.profiles`, turns on RLS (users can read and update only their
   own row) and adds a trigger that creates the row when someone signs up.
   It is safe to run again.
2. Paste `supabase/tests/profiles_rls.sql` and run it. It creates two
   throwaway users inside a transaction, checks that each can see and update
   only their own profile, then rolls everything back. It should finish with
   `PASS: profiles RLS behaves as expected` and no error.
   - Success: the run completes without an error and the PASS notice shows
     up in the SQL Editor's output / notices area.
   - Any failed check aborts with an exception whose message starts with
     `FAIL`, naming what went wrong.
   - A NOT NULL or constraint error on the `insert into auth.users` line
     means the test's fake-user insert needs updating for the current
     Supabase auth schema. It does not mean RLS is wrong.
3. Paste `supabase/migrations/20261222000000_content_items_public_read.sql`
   and run it. It makes `public.content_items` (the fetcher's daily content)
   readable by anyone, including signed-out visitors, so the home page can show
   it. Writes still need the `service_role` key the fetcher uses: anon and
   signed-in users only get SELECT.
4. Paste `supabase/tests/content_items_rls.sql` and run it. It checks that
   anon and signed-in users can read but not insert, update or delete, and that
   `service_role` can still write, then rolls everything back. It should finish
   with `PASS: content_items RLS behaves as expected` and no error.

The home page shows the items for the latest day up to today (UTC). The
scheduled fetch runs a few hours after LeetCode's 00:00 UTC rollover, so early
in the UTC day you'll see yesterday's set with a short note until the new one
arrives.

The browser's time zone (`Intl.DateTimeFormat().resolvedOptions().timeZone`)
is saved to `profiles.timezone` by the web app the first time you're signed in.
A database trigger can't see the browser.

## 3. Supabase auth URLs

Supabase → Authentication → URL Configuration:

- **Site URL**: the production URL (e.g. `https://<your-app>.vercel.app`).
- **Redirect URLs**: add `http://localhost:3000/**` and
  `https://<your-app>.vercel.app/**`. Supabase only redirects back to URLs on
  this list.

Until there is a Vercel deployment, set Site URL to `http://localhost:3000`
and put just `http://localhost:3000/**` in Redirect URLs. Once deployed,
switch Site URL to the production URL and add
`https://<your-app>.vercel.app/**`. Site URL matters even locally: the
optional §5 email template builds links from `{{ .SiteURL }}`, and Supabase
falls back to Site URL when a redirect isn't on the allow-list.

## 4. Google sign-in

1. Google Cloud Console → APIs & Services → Credentials → Create credentials →
   OAuth client ID → *Web application*.
2. Authorized redirect URI: `https://<project-ref>.supabase.co/auth/v1/callback`.
   Google sends the user to Supabase, and Supabase then sends them to the app.
3. Paste the client ID and secret into Supabase → Authentication → Providers →
   Google, and enable it.

## 5. Magic links across devices (optional)

By default a magic link only works in the browser that requested it (PKCE
keeps a secret in that browser's cookies). To make links work anywhere, change
Supabase → Authentication → Email Templates → Magic Link so the link is:

```
{{ .SiteURL }}/auth/callback?token_hash={{ .TokenHash }}&type=email
```

`/auth/callback` supports both forms.

Note: Supabase's built-in email sender is rate-limited on the free tier (only a
few emails per hour). If "Email me a link" shows a rate-limit error, wait or set
up custom SMTP.

## 6. Run it

```sh
pnpm install
pnpm dev        # http://localhost:3000
pnpm typecheck  # tsc --noEmit
pnpm build      # production build
```

`pnpm build` needs the §1 variables too (they are inlined at build time).
Without them it fails while prerendering `/` with "Missing
NEXT_PUBLIC_SUPABASE_URL or NEXT_PUBLIC_SUPABASE_ANON_KEY". The same goes for
Vercel: set the env vars before the first deploy.

## 7. Check it works

With `pnpm dev` running and §1–§4 done, go through these in a browser. Space
out magic-link attempts: the free-tier email limit from §5 is only a few
emails per hour.

1. **Magic link.** On `/login`, enter your email and click "Email me a link".
   Open the link in the *same* browser (PKCE, unless §5 is set up). You
   should land on `/` with your email in the header, next to a circle with
   its first letter.
2. **Google.** Sign out (header menu → Sign out). On `/login`, click
   "Continue with Google" and finish consent. You should land on `/` with
   your Google avatar and email in the header.
3. **Profiles row.** In Supabase → SQL Editor run:

   ```sql
   select id, display_name, timezone, created_at from public.profiles;
   ```

   There should be one row per user who signed in, with `timezone` set to
   the browser's zone (e.g. `America/New_York`).
   `components/ProfileTimezoneSync.tsx` writes it after the first signed-in
   page load. If it is still null, reload `/` once while signed in.
4. **Expired link.** Request a magic link, use it once, sign out, then click
   the same link again (or wait until it expires). You should land on
   `/auth/error` with "This sign-in link has expired or was already used."
   and a "Try again" button. Supabase reports this either as a `?error=`
   query (handled in `app/auth/callback/route.ts`) or as a `#error=`
   fragment (handled in `components/AuthHashErrorRedirect.tsx`). Both end up
   on the same page.
5. **Cancelled Google consent.** Click "Continue with Google", then Cancel or
   Back on Google's consent / account screen. You should land on
   `/auth/error` with "Sign-in was cancelled." and a "Try again" button.
