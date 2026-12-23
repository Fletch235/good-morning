import type { Metadata } from "next";
import Link from "next/link";
import { authErrorTitle } from "@/lib/auth-error";

export const metadata: Metadata = { title: "Sign-in problem · Good Morning" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export default async function AuthErrorPage({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const errorCode = first(params["error_code"]);
  const error = first(params["error"]);
  const description = first(params["error_description"]);
  const title = authErrorTitle(errorCode, error);

  return (
    <>
      <h1>{title}</h1>
      {/* React escapes this text, so a crafted URL can't inject HTML. */}
      {description ? <p className="muted">{description}</p> : null}
      <p>
        <Link href="/login" className="button button-primary">
          Try again
        </Link>
      </p>
    </>
  );
}
