import Link from "next/link";
import HackerNewsCard from "@/components/HackerNewsCard";
import NeetCodeCard from "@/components/NeetCodeCard";
import ReviewToday from "@/components/ReviewToday";
import SolvedToggle from "@/components/SolvedToggle";
import { getLatestItems, SOURCE_LABELS, todayUtc, type ContentCard } from "@/lib/content";
import { getNeetCodeToday } from "@/lib/neetcode";
import { getSolvedProgress, type SolvedProgress } from "@/lib/progress";
import { getDueReviews } from "@/lib/review";
import { createClient } from "@/lib/supabase/server";

// This page is rendered per request (the Supabase server client reads
// cookies()). Keep it that way: a static build would serve a stale daily item.
export default async function HomePage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  // Reads with the anon key under RLS (public SELECT policy on content_items).
  const { date, items, error } = await getLatestItems(supabase);
  const progress = await getSolvedProgress(
    supabase,
    user?.id,
    items.map((item) => item.id),
  );
  const stories = items.filter((item) => item.source === "hackernews");
  const otherItems = items.filter((item) => item.source !== "hackernews");
  const [neetCodeToday, reviews] = user
    ? await Promise.all([getNeetCodeToday(supabase, user.id), getDueReviews(supabase, user.id)])
    : [null, null];

  return (
    <>
      <h1>Good Morning</h1>
      <p>Your daily dose of practice for becoming a better software engineer.</p>
      {user?.email ? <p className="muted">Signed in as {user.email}</p> : null}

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
            {otherItems.map((item) => (
              <ContentCardItem key={item.id} item={item} progress={progress} />
            ))}
            {stories.length > 0 ? <HackerNewsCard stories={stories} /> : null}
          </ul>
        </section>
      )}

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

function ContentCardItem({ item, progress }: { item: ContentCard; progress: SolvedProgress }) {
  const tags = item.tags ?? [];
  // Only link to https URLs: a defensive check on what's stored.
  const canLink = item.url.startsWith("https://");
  return (
    <li className="card">
      <div className="muted small">{SOURCE_LABELS[item.source] ?? item.source}</div>
      <div className="card-title">
        {canLink ? (
          <a href={item.url} target="_blank" rel="noopener noreferrer">
            {item.title}
          </a>
        ) : (
          item.title
        )}{" "}
        {item.difficulty ? (
          <span className={`badge badge-${item.difficulty.toLowerCase()}`}>{item.difficulty}</span>
        ) : null}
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
