import datetime
import os

from hackernews import STORY_COUNT, fetch_json

FEED = "https://lobste.rs/hottest.json"


def to_rows(stories, hackernews_urls, date):
    rows = []
    for story in stories:
        discussion_url = story["comments_url"]
        url = story["url"]
        link = url if url and url.startswith("https://") else discussion_url
        if link in hackernews_urls:
            continue
        rows.append(
            {
                "source": "lobsters",
                "url": link,
                "discussion_url": discussion_url,
                "title": story["title"],
                "date": date,
                "rank": len(rows) + 1,
            }
        )
        if len(rows) == STORY_COUNT:
            break
    return rows


def main():
    from dotenv import load_dotenv
    from supabase import create_client

    today = datetime.datetime.now(datetime.UTC).date().isoformat()

    load_dotenv()
    client = create_client(os.environ["SUPABASE_URL"], os.environ["SUPABASE_SERVICE_KEY"])
    hackernews = (
        client.table("content_items")
        .select("url")
        .eq("source", "hackernews")
        .eq("date", today)
        .execute()
        .data
    )
    rows = to_rows(fetch_json(FEED), {item["url"] for item in hackernews}, today)
    client.table("content_items").upsert(
        rows, on_conflict="source,date,rank", ignore_duplicates=True
    ).execute()
    print("saved")


if __name__ == "__main__":
    main()
