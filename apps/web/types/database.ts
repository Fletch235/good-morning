import type { Card } from "ts-fsrs";

// Hand-written row type for public.profiles
// (see supabase/migrations/20261221000000_create_profiles.sql).
export type Profile = {
  id: string; // = auth.users.id
  display_name: string | null;
  timezone: string | null; // IANA name, e.g. "America/New_York"
  // "Email me each morning" opt-in
  // (see supabase/migrations/20261223000000_email_digest.sql).
  email_digest: boolean;
  email_digest_sent_at: string | null;
  created_at: string;
};

// Hand-written row type for public.content_items
// (see supabase/migrations/20261222000000_content_items_public_read.sql).
export type ContentItem = {
  id: number;
  source: string; // e.g. "leetcode_daily"
  url: string;
  discussion_url: string | null;
  title: string;
  answer: string | null;
  difficulty: string | null; // "Easy" | "Medium" | "Hard" for LeetCode
  tags: string[] | null;
  date: string | null; // YYYY-MM-DD, LeetCode's UTC day
  rank: number;
  fetched_at: string | null;
};

export type StoredCard = Omit<Card, "due" | "last_review"> & {
  due: string;
  last_review: string;
};

type DoneBeforeRatings = null;

export type NeetCodeProgress = {
  user_id: string;
  leetcode_slug: string;
  done_at: string;
  review_card: StoredCard | DoneBeforeRatings;
  review_times: string[];
};

export type ContentProgress = {
  user_id: string;
  content_item_id: number;
  solved_at: string;
};
