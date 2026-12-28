import datetime
import os

import requests

API = "https://hacker-news.firebaseio.com/v0"
STORY_COUNT = 3


def top_stories(get_json):
    stories = []
    for item_id in get_json(f"{API}/topstories.json"):
        item = get_json(f"{API}/item/{item_id}.json")
        if item["type"] == "story":
            stories.append(item)
        if len(stories) == STORY_COUNT:
            break
    return stories


def to_row(story, rank, date):
    discussion_url = f"https://news.ycombinator.com/item?id={story['id']}"
    # Ask HN and similar posts have no url.
    url = story.get("url", "")
    return {
        "source": "hackernews",
        "url": url if url.startswith("https://") else discussion_url,
        "discussion_url": discussion_url,
        "title": story["title"],
        "date": date,
        "rank": rank,
    }


def fetch_json(url):
    response = requests.get(url, timeout=10)
    response.raise_for_status()
    return response.json()


def main():
    from dotenv import load_dotenv
    from supabase import create_client

    today = datetime.datetime.now(datetime.UTC).date().isoformat()
    rows = [to_row(story, rank, today) for rank, story in enumerate(top_stories(fetch_json), 1)]

    load_dotenv()
    client = create_client(os.environ["SUPABASE_URL"], os.environ["SUPABASE_SERVICE_KEY"])
    client.table("content_items").upsert(
        rows, on_conflict="source,date,rank", ignore_duplicates=True
    ).execute()
    print("saved")


if __name__ == "__main__":
    main()
