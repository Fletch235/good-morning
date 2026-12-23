import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "Unsubscribe · Good Morning" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

// Landing page for the "Unsubscribe" link in the morning email. It asks for a
// click instead of unsubscribing on load, because email security scanners open
// (GET) every link in a message. Mail clients that show their own one-click
// unsubscribe use the List-Unsubscribe-Post header, which POSTs to
// /api/unsubscribe directly.
export default async function UnsubscribePage({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const status = first(params["status"]);
  const token = first(params["token"]);

  if (status === "done") {
    return (
      <>
        <h1>You&apos;re unsubscribed.</h1>
        <p>You won&apos;t get the morning email any more.</p>
        <p className="muted">
          Changed your mind? Sign in and tick &quot;Email me each morning&quot; in the header
          menu.
        </p>
        <p>
          <Link href="/" className="button">
            Open good-morning
          </Link>
        </p>
      </>
    );
  }

  if (status === "invalid" || !token) {
    return (
      <>
        <h1>This unsubscribe link is invalid or expired.</h1>
        <p className="muted">
          Sign in and untick &quot;Email me each morning&quot; in the header menu instead.
        </p>
        <p>
          <Link href="/login" className="button">
            Sign in
          </Link>
        </p>
      </>
    );
  }

  return (
    <>
      <h1>Unsubscribe from the morning email?</h1>
      <p>You&apos;ll stop getting the daily &quot;Good morning&quot; email. No sign-in needed.</p>
      <form method="post" action={`/api/unsubscribe?token=${encodeURIComponent(token)}`}>
        <button type="submit" className="button button-primary">
          Unsubscribe from morning emails
        </button>
      </form>
    </>
  );
}
