import Link from "next/link";
import ActivityStreak from "@/components/ActivityStreak";
import BehavioralCard from "@/components/BehavioralCard";
import EmailDigestToggle from "@/components/EmailDigestToggle";
import FlashcardCard from "@/components/FlashcardCard";
import NeetCodeCard from "@/components/NeetCodeCard";
import ProblemTitle from "@/components/ProblemTitle";
import ReviewToday from "@/components/ReviewToday";
import SolvedToggle from "@/components/SolvedToggle";
import StoryCard from "@/components/StoryCard";
import { getActivity } from "@/lib/activity";
import {
  getLatestAvailableItemsUpToToday,
  isHttpsUrl,
  SOURCE_LABELS,
  todayUtc,
  type ContentCard,
} from "@/lib/content";
import { getNeetCodeToday } from "@/lib/neetcode";
import { getSolvedProgress, type SolvedProgress } from "@/lib/progress";
import { getDueReviews } from "@/lib/review";
import { createClient } from "@/lib/supabase/server";
import type { Profile } from "@/types/database";

const STORY_SOURCES = ["hackernews", "lobsters"];

// This page is rendered per request (the Supabase server client reads
// cookies()). Keep it that way: a static build would serve a stale daily item.
export default async function HomePage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  // Reads with the anon key under RLS (public SELECT policy on content_items).
  const { date, items, error } = await getLatestAvailableItemsUpToToday(supabase);
  const progress = await getSolvedProgress(
    supabase,
    user?.id,
    items.map((item) => item.id),
  );
  const behavioral = items.find((item) => item.source === "behavioral");
  const flashcard = items.find((item) => item.source === "flashcard");
  const problems = items.filter((item) => item.source === "leetcode_daily");
  const reading = items.filter(
    (item) => !["leetcode_daily", "behavioral", "flashcard", ...STORY_SOURCES].includes(item.source),
  );
  const [activity, neetCodeToday, reviews, offerEmail] = user
    ? await Promise.all([
        getActivity(supabase, user.id),
        getNeetCodeToday(supabase, user.id),
        getDueReviews(supabase, user.id),
        hasEmailOff(supabase, user.id),
      ])
    : [null, null, null, false];

  return (
    <>
      <h1>Good Morning</h1>
      {user ? (
        <>
          <p>Your daily dose of practice for becoming a better software engineer.</p>
          {offerEmail ? <EmailDigestToggle userId={user.id} initial={false} /> : null}
        </>
      ) : (
        <SignUpPitch />
      )}

      {activity ? <ActivityStreak activity={activity} /> : null}

      {error ? (
        <p className="error">Couldn&apos;t load today&apos;s content. Try again later.</p>
      ) : items.length === 0 || date === null ? (
        <p className="muted">Today&apos;s problem isn&apos;t in yet, check back soon.</p>
      ) : (
        <section>
          <h2>Today</h2>
          {date !== todayUtc() ? (
            <p className="muted small">Today&apos;s set isn&apos;t in yet. Showing {date}.</p>
          ) : null}
          <ul className="cards">
            {[...problems, ...reading].map((item) => (
              <ContentCardItem key={item.id} item={item} progress={progress} />
            ))}
            {behavioral ? <BehavioralCard item={behavioral} /> : null}
            {flashcard ? <FlashcardCard card={flashcard} /> : null}
            {STORY_SOURCES.map((source) => (
              <StoryCard
                key={source}
                source={source}
                stories={items.filter((item) => item.source === source)}
              />
            ))}
          </ul>
        </section>
      )}

      <p>
        <Link href="/archive">Browse previous days</Link>
      </p>

      {reviews ? <ReviewToday reviews={reviews} /> : null}

      <section>
        <h2>NeetCode 150</h2>
        {neetCodeToday ? (
          <NeetCodeCard today={neetCodeToday} />
        ) : (
          <p className="muted">
            Work through the NeetCode 150, one new problem a day. <Link href="/login">Sign in</Link>{" "}
            to start.
          </p>
        )}
      </section>
    </>
  );
}

async function hasEmailOff(
  supabase: Awaited<ReturnType<typeof createClient>>,
  userId: string,
): Promise<boolean> {
  const { data, error } = await supabase
    .from("profiles")
    .select("email_digest")
    .eq("id", userId)
    .maybeSingle<Pick<Profile, "email_digest">>();
  if (error) console.error("Could not load email preference:", error.message);
  return data?.email_digest === false;
}

function SignUpPitch() {
  return (
    <>
      <p>Daily practice for developers preparing for software engineering interviews.</p>
      <p>With a free account:</p>
      <ul>
        <li>Mark the LeetCode daily as solved</li>
        <li>Get one new NeetCode 150 problem a day</li>
        <li>Rate your NeetCode solves and review them before you forget</li>
        <li>Get the LeetCode daily by email</li>
      </ul>
      <Link href="/login" className="button button-primary">
        Sign up free
      </Link>
    </>
  );
}

function ContentCardItem({ item, progress }: { item: ContentCard; progress: SolvedProgress }) {
  const tags = item.tags ?? [];
  const canLink = isHttpsUrl(item.url);
  return (
    <li className="card">
      <div className="muted small">{SOURCE_LABELS[item.source] ?? item.source}</div>
      <div className="card-title">
        <ProblemTitle url={item.url} title={item.title} difficulty={item.difficulty} />
      </div>
      {tags.length > 0 ? <div className="muted small">{tags.join(", ")}</div> : null}
      {item.source === "leetcode_daily" && canLink ? (
        <div className="card-action">
          <a
            className="button button-primary"
            href={item.url}
            target="_blank"
            rel="noopener noreferrer"
          >
            Solve on LeetCode
          </a>{" "}
          <SolvedControl itemId={item.id} progress={progress} />
        </div>
      ) : null}
    </li>
  );
}

function SolvedControl({ itemId, progress }: { itemId: number; progress: SolvedProgress }) {
  switch (progress.status) {
    case "signedOut":
      return <Link href="/login">Sign in to track your progress</Link>;
    case "error":
      return <p className="error small">Couldn&apos;t load your progress. Try again later.</p>;
    case "loaded":
      return (
        <SolvedToggle
          userId={progress.userId}
          itemId={itemId}
          initialSolved={progress.solvedIds.has(itemId)}
        />
      );
  }
}
