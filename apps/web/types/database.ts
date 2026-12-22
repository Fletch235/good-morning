// Hand-written row type for public.profiles
// (see supabase/migrations/20261221000000_create_profiles.sql).
export type Profile = {
  id: string; // = auth.users.id
  display_name: string | null;
  timezone: string | null; // IANA name, e.g. "America/New_York"
  created_at: string;
};
