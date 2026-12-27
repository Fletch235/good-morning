import type { Metadata } from "next";
import Link from "next/link";
import ProblemTitle from "@/components/ProblemTitle";
import { getArchivePage, type ArchivePage as Archive } from "@/lib/content";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Archive · Good Morning" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

function pageNumber(value: string | string[] | undefined): number {
  return typeof value === "string" && /^[1-9]\d{0,4}$/.test(value) ? Number(value) : 1;
}

export default async function ArchivePage({ searchParams }: { searchParams: SearchParams }) {
  const page = pageNumber((await searchParams)["page"]);
  const archive = await getArchivePage(await createClient(), page);

  return (
    <>
      <h1>Archive</h1>
      <ArchiveList archive={archive} page={page} />
    </>
  );
}

function ArchiveList({ archive, page }: { archive: Archive; page: number }) {
  const { items, hasOlder, error } = archive;

  if (error) {
    return <p className="error">Couldn&apos;t load the archive. Try again later.</p>;
  }
  if (items.length === 0) {
    return page === 1 ? (
      <p className="muted">No past problems yet. Check back soon.</p>
    ) : (
      <p className="muted">
        There are no problems this far back. <Link href="/archive">Back to the newest</Link>
      </p>
    );
  }
  return (
    <>
      <ul className="cards">
        {items.map((item) => (
          <li key={item.id} className="card">
            <div className="muted small">{item.date}</div>
            <div className="card-title">
              <ProblemTitle url={item.url} title={item.title} difficulty={item.difficulty} />
            </div>
          </li>
        ))}
      </ul>
      {hasOlder ? (
        <p>
          <Link href={`/archive?page=${page + 1}`}>Older problems</Link>
        </p>
      ) : null}
    </>
  );
}
