import Image from "next/image";
import Link from "next/link";
import EmailDigestToggle from "@/components/EmailDigestToggle";
import ProfileTimezoneSync from "@/components/ProfileTimezoneSync";
import { createClient } from "@/lib/supabase/server";
import type { Profile } from "@/types/database";

// Server Component: runs on the server for every request, so it can read the
// session from cookies and render the right state without a loading flash.
export default async function Header() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return (
      <header className="header">
        <Link href="/" className="site-title">
          Good Morning
        </Link>
        <Link href="/login" className="button">
          Sign in
        </Link>
      </header>
    );
  }

  // RLS means this can only ever return the signed-in user's own row.
  const { data: profile } = await supabase
    .from("profiles")
    .select("id, timezone, email_digest")
    .eq("id", user.id)
    .maybeSingle<Pick<Profile, "id" | "timezone" | "email_digest">>();

  const email = user.email ?? "";
  const avatarUrl: unknown = user.user_metadata["avatar_url"];

  return (
    <header className="header">
      <Link href="/" className="site-title">
        Good Morning
      </Link>
      <details className="user-menu">
        <summary>
          {typeof avatarUrl === "string" && avatarUrl.startsWith("https://lh3.googleusercontent.com/") ? (
            <Image src={avatarUrl} alt="" width={32} height={32} className="avatar" />
          ) : (
            <span className="avatar avatar-initial" aria-hidden="true">
              {(email[0] ?? "?").toUpperCase()}
            </span>
          )}
          <span>{email}</span>
        </summary>
        <div className="user-menu-panel">
          {profile ? <EmailDigestToggle userId={user.id} initial={profile.email_digest} /> : null}
          {/* A plain form POST: works without JavaScript, and a POST can't be
              triggered by someone embedding <img src="/auth/signout">. */}
          <form action="/auth/signout" method="post">
            <button type="submit" className="button">
              Sign out
            </button>
          </form>
        </div>
      </details>
      {profile && profile.timezone === null ? <ProfileTimezoneSync userId={user.id} /> : null}
    </header>
  );
}
