This is a project that aggregates information that I want to learn more about daily. Daily medicine for an aspiring SWE is the goal...


# todo:
- LeetCode Daily Problem
- LeetCode Spaced Repetition List (one NeetCode 150 problem a day, brought back
  for spaced review, done, see §2)
- System Design Primer (one topic a day, done, see §2)
- Engineering Blog Post
- Behavioral Question Practice (one question a day, done, see §2)
- CS Fundamentals Flashcard Section (one card a day, done, see §2)
- Geeks for Geeks company interview writeup and engineering blog from that company
- HackerNews (top three stories a day, done, see §2)
- Lobsters (top three stories a day, done, see §2)
- Paper from Papers We Love (one paper a day, done, see §2)
- Morning email (at 7am in each user's time zone, done, see §9)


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

The schema lives in `supabase/migrations`. To change it, add a new
`supabase/migrations/<timestamp>_<name>.sql` with a timestamp later than every
file already there.

1. On the pull request, the `database` job in CI fails if an existing migration
   file is edited, renamed or deleted. It then applies every migration to an
   empty Postgres, checks that each `on_conflict` in `fetcher/*.py` matches a
   unique index, and runs every file in `supabase/tests`.
2. When the change reaches `main`, the `migrate` job runs `supabase db push`
   against the hosted database. Supabase records each applied file in
   `supabase_migrations.schema_migrations`, so a file runs once.
3. Then the `schema` job runs `pnpm check:schema`. It runs after every push to
   `main`, even if the `database` or `migrate` job failed. It uses only the
   Supabase URL and anon key, and names any missing table or column.

Don't edit a file that has been applied, because it won't run again. Don't paste
migrations into SQL Editor, because Supabase won't record them.

If a migration fails, the `migrate` job fails. The last `Applying migration ...`
line in its log names the file, and that file's changes are rolled back. Files
before it stay applied. Fix the file and merge, or re-run the job if the cause
was temporary.

A fix changes the failed file, so the pull request's `database` job fails and
names it. That is expected only for a file that was never applied. Check that no
other file is named, then merge anyway. The job's later steps are skipped on the
pull request, but they run on the push to `main` before `migrate`.

Vercel builds `main` on merge, but moves the production domain to the new
deployment only after that commit's `database` and `migrate` jobs pass. If either
fails, the previous deployment stays live. Re-running the failed job until it
passes releases the new one.

This is set in Vercel, not in this repo: Project → Settings → Build and
Deployment → Deployment Checks has two GitHub checks, `database` and `migrate`,
named after the CI jobs. Keep both. When `database` fails, GitHub skips
`migrate`, and a skipped check may count as passed. Force Promote on a Vercel
deployment bypasses the checks.

Set these in GitHub. `SUPABASE_DB_URL` is for the `migrate` job. The `schema`
job uses the anon key variable and the fetcher's `SUPABASE_URL` secret.

```sh
gh secret set SUPABASE_DB_URL                     # paste the URI when prompted
gh variable set NEXT_PUBLIC_SUPABASE_ANON_KEY --body "<anon key from §1>"
```

`SUPABASE_DB_URL` is the URI from Supabase → Connect → Session pooler, with the
database password filled in. The direct connection needs IPv6, which GitHub's
runners don't have.

`supabase/ci/stubs.sql` creates and documents the Supabase pieces that the
`database` job needs. Never run that file on the hosted database. The job also
fails if `anon` or `authenticated` can execute a `SECURITY DEFINER` function in
`public` or `private` that is not listed in
`supabase/ci/security_definer_grants.sql`.

**Check the hosted database.** Run `pnpm check:schema` from an up-to-date `main`.
It needs only the two §1 values, and names any table or column from
`supabase/migrations` that is missing. It does not check grants, RLS policies or
functions. `pnpm deploy:vercel` (§8) runs the same check. A migration that adds a
table or column must also add it to `SCHEMA` in `scripts/deploy/schema.mjs`.

The NeetCode 150 list is `apps/web/data/neetcode150.json`, in neetcode.io's
order. A signed-in user's problem for the day is the first one they haven't
marked done. A problem marked done stays on the card until midnight in
`profiles.timezone` (UTC while that is null), then the next one appears.
`apps/web/lib/neetcode.ts` works this out on each page load.

`apps/web/data/neetcode-sitemap-slugs.json` holds the sorted
`/problems/<slug>/question` slugs from https://neetcode.io/sitemap.xml, taken on
2026-12-27. `apps/web/tests/neetcode-links.test.ts` fails if a `neetcode_slug`
is not in it. For a slug newer than the snapshot, regenerate the file from the
sitemap and update this date. The test does not check which problems are in the
150 or their order.

Marking a problem done asks for a rating: Again, Hard, Good or Easy.
`apps/web/lib/review.ts` uses ts-fsrs to turn it into the next due date, at least
a day away. From that date in the user's time zone the problem is listed under
"Review today", oldest first and three at a time, until it is rated again.
Problems marked done before ratings existed have no schedule and don't come back.

"Your streak" counts days in a row with at least one solve: a daily item marked
solved, a NeetCode problem marked done, or a review with any rating. Days follow
`profiles.timezone` (UTC while that is null). A day without a solve breaks the
streak only once it is over. `apps/web/lib/activity.ts` works this out on each
page load.

`fetcher/hackernews.py` saves the top three Hacker News stories at the first run
of each UTC day, leaving out job posts. Later runs keep the stories already saved
for that day. A story without an https link points to its Hacker News discussion.

`fetcher/lobsters.py` does the same with the top three of the Lobsters "hottest"
feed, and a story without an https link points to its Lobsters discussion. It
skips a story whose link exactly matches a Hacker News story already saved for
that day, and takes the next one. If no Hacker News stories are saved yet, the
two lists can overlap.

The home page shows one System Design Primer topic a day in a "System design"
card, between the LeetCode daily and Hacker News. `fetcher/reading.py` picks it by
UTC date from `fetcher/data/system-design-primer.json`, one entry a day in list
order, and starts again after the last. The first run of the day saves the topic
and later runs keep it. Adding or removing entries shifts which topic later days
get.

The list links to sections of
[The System Design Primer](https://github.com/donnemartin/system-design-primer)
by Donne Martin, licensed under
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). It copies none of the
section text. `fetcher/data/system-design-primer-anchors.json` holds the README's
heading anchors as GitHub rendered them on 2026-12-29, and
`fetcher/test_reading.py` fails if a link's anchor is not in it. For a newer
section, regenerate the file and update this date. The anchors are the `id` values
that start with `user-content-`, without that prefix, in the output of:

```sh
gh api -H "Accept: application/vnd.github.html" repos/donnemartin/system-design-primer/readme
```

`fetcher/flashcard.py` saves one question and answer from
`fetcher/data/flashcards.json` per UTC day. The date picks the card, so every card
is shown once before any repeats. Later runs keep the card already saved for that
day. Adding, removing or reordering cards changes which card later days get.

`fetcher/behavioral.py` saves one behavioral interview question per UTC day from
`fetcher/data/behavioral_questions.json`, with a link to a guide on the STAR
method. It goes through the list in order, so none repeats within 60 days while
the list is unchanged. Adding or removing questions shifts the rotation and can
repeat a recent one. A day's saved question is not replaced.

`fetcher/papers.py` saves one paper per UTC day from a curated list of papers
that [Papers We Love](https://github.com/papers-we-love/papers-we-love) links
to. To change the rotation, edit `PAPERS` in that file.

The home page shows the items for the latest day up to today (UTC) that has a
LeetCode daily. The fetch runs hourly, so just after LeetCode's 00:00 UTC
rollover you'll see yesterday's set with a short note until the next run saves
the new one. GitHub can start scheduled runs hours late. `/archive` lists past
daily problems, newest first, 30 per page, and is open to everyone.

The browser's time zone (`Intl.DateTimeFormat().resolvedOptions().timeZone`)
is saved to `profiles.timezone` by the web app the first time you're signed in.
A database trigger can't see the browser.

## 3. Supabase auth URLs

`pnpm deploy:vercel` (§8) prints the values below for your production URL, and
sets them itself when `SUPABASE_ACCESS_TOKEN` is set. To set them by hand, go to
Supabase → Authentication → URL Configuration:

- **Site URL**: the production URL, `https://morning.fletcherstuart.com`.
- **Redirect URLs**: add `http://localhost:3000/**` and
  `https://morning.fletcherstuart.com/**`. Supabase only redirects back to
  URLs on this list. Optionally add
  `https://*-fletchstugmailcoms-projects.vercel.app/**` so sign-in also works
  on preview deployments. Those sit behind Vercel's login, so only team members
  can open them.

The site is hosted on Vercel as project `good-morning` (team
`fletchstugmailcoms-projects`), and production is
`https://morning.fletcherstuart.com`. The older alias
`https://web-three-eosin-82.vercel.app` still serves it. Keep
`https://web-three-eosin-82.vercel.app/**` on the redirect list only if sign-in
should work from that address too. Site URL matters even locally: the optional
§5 email template builds links from `{{ .SiteURL }}`, and Supabase falls back to
Site URL when a redirect isn't on the allow-list.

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
pnpm lint       # eslint
pnpm build      # production build
```

typescript-eslint does not support TypeScript 7 yet, so `apps/web` installs two
versions. `typescript` is an alias for TypeScript 6, which ESLint and other tools
that import it use. `@typescript/native` is TypeScript 7, which provides `tsc`.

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
2. Checks that the hosted database has every table and column that
   `supabase/migrations` creates. It is read-only and uses only the anon key. If
   anything is missing or can't be checked, it stops before touching Vercel and
   names it. It does not check grants or RLS (the `supabase/tests` files do).
3. Checks everything on Vercel read-only first. Any problem stops it before
   any change.
4. Creates the Vercel project `good-morning`, or reuses it if it exists, with
   Root Directory `apps/web`, framework Next.js, Node 26.x and Git repo
   `Fletch235/good-morning` (production branch `main`). It only patches
   settings that differ. It does not add the Deployment Checks (§2), so add
   them by hand to a new project.
5. Sets the two variables for Production and Preview. It updates values that
   changed and leaves matching ones alone. **Only these two variables are ever
   sent**: every write is checked against that list, so the `service_role`
   key can never be uploaded.
6. Deploys `main` from GitHub (not your working tree) to production and waits
   until the deployment is on the production domain, which includes waiting for
   the Deployment Checks (§2). If a check fails, it exits with an error that
   names the check, and the previous version stays live. It skips deploying when
   `main`'s latest commit has already been moved to the production domain and no
   Production value changed (Preview-only changes apply to the next preview
   build without a production rebuild). If a deployment of that commit is still
   building or held by the checks, it waits for that one instead of starting
   another.
7. Smoke-tests `/`, `/login` and `/auth/error` on the production URL, only after
   the deployment is on the production domain. All three must return 200.
8. Prints the production URL and the Supabase Site URL and Redirect URLs to
   set (§3). With `SUPABASE_ACCESS_TOKEN` set (from
   https://supabase.com/dashboard/account/tokens) it sets them itself. It keeps
   your existing redirect entries.
9. Reads Supabase's `/auth/v1/settings` and exits with an error if Google
   sign-in is not enabled (§4) or the settings can't be read. The deployment is
   already live at that point.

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

## 9. Morning email

Signed-in users can tick **Email me each morning** in the header menu, or on
the home page while the email is off. Every hour, `.github/workflows/daily.yml`
fetches the LeetCode daily, Hacker News and Lobsters, picks the System Design
Primer topic, saves the behavioral question, the day's flashcard and paper, and
then its `Send morning email` step runs `fetcher/send_digest.py`. Each user is
emailed by the first run at or after 07:00 in `profiles.timezone` (UTC when that
is null or invalid). The email has today's problem (title, difficulty, link), the
paper, the system design topic with its link, the behavioral question (linked to
the STAR guide), the flashcard question, then the Hacker News and Lobsters
stories with their discussion links, an "Open good-morning" link and an
unsubscribe link. The flashcard question links to the site, and the email leaves
out the answer.

After the shared set, each user gets their own practice, chosen by the home
page's rules:

- **Review today** lists up to three due reviews, oldest first. It is left out
  when nothing is due.
- **NeetCode 150** shows how many of the 150 are done and links to the first
  unfinished problem. If the user already finished one on their local date, it
  shows that one with "Done for today." instead. Once all 150 are done, only the
  count is left.

`fetcher/send_digest.py` repeats the rules in `apps/web/lib/neetcode.ts` and
`apps/web/lib/review.ts`, and its tests repeat their test cases. Change both
sides together.

**Setup**

1. Create a [Resend](https://resend.com) account and verify a sending domain
   (Resend → Domains). Until then Resend only delivers mail from
   `onboarding@resend.dev` to the Resend account owner's own address.
2. Create an API key with sending access (Resend → API Keys) and add it plus
   two non-secret settings to GitHub:

   ```sh
   gh secret set RESEND_API_KEY                      # paste the key when prompted
   gh variable set SITE_URL --body "https://<your-app>.vercel.app"
   gh variable set DIGEST_FROM --body "Good Morning <morning@yourdomain.com>"
   ```

The key lives only in GitHub secrets. Vercel needs nothing new: the
unsubscribe token is checked inside Postgres, so the site still only has the
two `NEXT_PUBLIC_*` variables from §1.

**How it behaves**

- Each user gets one email per local day. After each send, the run's start time
  is saved in `profiles.email_digest_sent_at`, so running the workflow again by
  hand is safe: it emails only users who are due and haven't had today's email.
  A send that finishes after the user's midnight counts for the day the run
  started.
- GitHub can start scheduled runs late or skip them, so the email can arrive
  after 07:00. The next run that does start sends it, up to midnight in the
  user's time zone.
- Someone who opts in after 07:00 gets that day's email at the next run.
- Only today's (UTC) `content_items` rows are used. If there is no LeetCode row
  among them, the step sends nothing and prints `No content for <date> (UTC) from
  leetcode_daily in content_items`. It passes until 06:00 UTC and fails after
  that, when the problem is more than six hours overdue.
- If LeetCode can't be reached, the fetch step logs the error, saves nothing and
  passes. The next hourly run tries again.
- If the Hacker News or Lobsters fetch fails, the other still runs. The run shows
  up red but the email still goes out, without that site's stories unless an
  earlier run that day saved them. The same goes for the system design topic and
  the flashcard if their steps fail.
- A failed paper fetch also shows the run red and the email still goes out,
  without the paper unless an earlier run that day saved it.
- The log shows only `Digest for <date>: sent N, failed M` and HTTP status
  codes, plus a short reason when progress couldn't be loaded or a review card
  couldn't be read. It never shows addresses. Any failed send
  makes the step fail, and the next run retries it.
- If a user's NeetCode progress can't be loaded, that user counts as a failed
  send: they get no email until a later run can load it. Other users still get
  theirs.
- A review card that can't be read is left out of that user's email. The rest of
  the email is sent and the step passes.
- Unsubscribe works without signing in. Each email links to
  `/unsubscribe?token=<user id>.<HMAC>`; the page asks for one click (email
  scanners open every link, so loading the page doesn't unsubscribe), which
  POSTs to `/api/unsubscribe`. The email also carries `List-Unsubscribe` and
  `List-Unsubscribe-Post` headers (RFC 8058), so Gmail and Apple Mail show
  their own one-click unsubscribe. Tokens don't expire; changing the
  `email_digest_unsubscribe` row in `private.secrets` invalidates all of them.

**Local test**

```sh
python -m venv fetcher/.venv
fetcher/.venv/Scripts/python -m pip install -r fetcher/requirements.txt   # bin/ on macOS/Linux
fetcher/.venv/Scripts/python -m unittest discover -s fetcher -v
```

A real run (`python fetcher/send_digest.py`) reads `SUPABASE_URL`,
`SUPABASE_SERVICE_KEY`, `RESEND_API_KEY`, `SITE_URL` and `DIGEST_FROM` from the
environment or the root `.env`. It emails the opted-in users who are due and
records each send.
