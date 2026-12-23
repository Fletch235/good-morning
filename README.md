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

For Vercel, `pnpm deploy:vercel` (§8) uploads these two variables for you.
To do it by hand instead, add the same two variables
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

`pnpm deploy:vercel` (§8) prints the values below for your production URL, and
sets them itself when `SUPABASE_ACCESS_TOKEN` is set. To set them by hand, go to
Supabase → Authentication → URL Configuration:

- **Site URL**: the production URL, `https://web-three-eosin-82.vercel.app`.
- **Redirect URLs**: add `http://localhost:3000/**` and
  `https://web-three-eosin-82.vercel.app/**`. Supabase only redirects back to
  URLs on this list. Optionally add
  `https://*-fletchstugmailcoms-projects.vercel.app/**` so sign-in also works
  on preview deployments. Those sit behind Vercel's login, so only team members
  can open them.

The site is hosted on Vercel as project `good-morning` (team
`fletchstugmailcoms-projects`). `https://web-three-eosin-82.vercel.app` is its
public production alias: `good-morning.vercel.app` belongs to someone else.
Site URL matters even locally: the optional §5 email template builds links
from `{{ .SiteURL }}`, and Supabase falls back to Site URL when a redirect
isn't on the allow-list.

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
Vercel: the env vars must be set before the first deploy. `pnpm deploy:vercel`
(§8) sets them before it deploys.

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

## 8. Deploy to Vercel

`pnpm deploy:vercel` takes the site from nothing to a live Vercel deployment,
and you can run it again at any time. It never prompts.

**Before the first run**

- A Vercel login on this machine: `npx vercel@69.7.0 login` once. In CI, set
  `VERCEL_TOKEN` instead (from https://vercel.com/account/tokens) and
  `VERCEL_TEAM_ID` if the project belongs to a team.
- The Vercel GitHub app has access to `Fletch235/good-morning`
  (https://github.com/apps/vercel).
- `apps/web/.env.local` is filled in (§1). The two values can come from the
  environment instead.

**Run it**

```sh
pnpm deploy:vercel --dry-run   # show what would change, change nothing
pnpm deploy:vercel             # apply
```

What it does:

1. Reads `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` from the
   environment or `apps/web/.env.local`. If either is missing, is still the
   `.env.example` placeholder, or the "anon" key is really a `service_role` /
   `sb_secret_` key, it stops before touching Vercel and says which value to
   copy from Supabase → Project Settings → API.
2. Checks everything on Vercel read-only first. Any problem stops it before
   any change.
3. Creates the Vercel project `good-morning`, or reuses it if it exists, with
   Root Directory `apps/web`, framework Next.js, Node 26.x and Git repo
   `Fletch235/good-morning` (production branch `main`). It only patches
   settings that differ.
4. Sets the two variables for Production and Preview. It updates values that
   changed and leaves matching ones alone. **Only these two variables are ever
   sent**: every write is checked against that list, so the `service_role`
   key can never be uploaded.
5. Deploys `main` from GitHub (not your working tree) to production and waits
   until it is READY. It skips this when production is already READY at
   `main`'s latest commit and no Production value changed (Preview-only
   changes apply to the next preview build without a production rebuild).
6. Smoke-tests `/`, `/login` and `/auth/error` on the production URL. All three
   must return 200.
7. Prints the production URL and the Supabase Site URL and Redirect URLs to
   set (§3). With `SUPABASE_ACCESS_TOKEN` set (from
   https://supabase.com/dashboard/account/tokens) it sets them itself. It keeps
   your existing redirect entries.

A second run with nothing changed makes no changes, still runs the smoke test,
and ends with `No changes made.`

**Options**

| Setting | Effect |
| --- | --- |
| `--dry-run` | Print the plan (key names and targets only) and stop. |
| `--replace-unreadable` | Overwrite variables marked *Sensitive* on Vercel, whose values can't be read back to compare. |
| `VERCEL_PROJECT` | Use a different project name than `good-morning`. |
| `VERCEL_TOKEN` | Use this token instead of the CLI login. |
| `VERCEL_TEAM_ID` | Team scope. Without it the script uses the CLI's current team. |
| `SUPABASE_ACCESS_TOKEN` | Let the script set Supabase Site URL / Redirect URLs. |

**When it stops on purpose**

- *Another project is already linked to the repo.* If there's no project named
  `good-morning` but another one (say `web`) already deploys
  `Fletch235/good-morning`, the script won't create a second project that
  would deploy every push twice. Re-run with `VERCEL_PROJECT=web`, or rename
  that project to `good-morning` in Vercel → Settings → General.
- *Integration-managed variables differ.* The Supabase Marketplace integration
  can add its own variables to a Vercel project, including
  `SUPABASE_SERVICE_ROLE_KEY` and Postgres credentials. The script never edits
  or deletes those. It lists them by name as a warning, and stops if the
  integration's `NEXT_PUBLIC_SUPABASE_*` values differ from yours. The app
  doesn't need the integration's secret variables. To get rid of them, remove
  the integration's access to the project in Vercel → Integrations → Supabase
  → Manage.
- *Smoke test gets a 3xx.* Vercel Deployment Protection (SSO) is in front of
  that domain. The script uses a production domain that isn't protected (a
  custom domain or the project's public `.vercel.app` alias). If none answers
  200, check Vercel → Settings → Deployment Protection.

The script lives in `scripts/deploy.mjs`, with its logic in `scripts/deploy/`.
Its tests run against a fake Vercel API: `pnpm test:scripts`.
