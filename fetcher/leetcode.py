import os
import traceback

import requests
from dotenv import load_dotenv
from supabase import create_client

URL = "https://leetcode.com/graphql/"

QUERY = """
query questionOfToday {
  activeDailyCodingChallengeQuestion {
    date
    link
    question {
      questionFrontendId
      title
      titleSlug
      difficulty
      topicTags { name }
    }
  }
}
"""


def fetch_daily():
    response = requests.post(
        URL,
        json={"query": QUERY},
        headers={"Referer": "https://leetcode.com"},
        timeout=10,
    )
    response.raise_for_status()
    data = response.json()
    if data.get("errors"):
        raise RuntimeError(f"LeetCode GraphQL error: {data['errors']}")

    daily = data["data"]["activeDailyCodingChallengeQuestion"]
    q = daily["question"]

    return {
        "source": "leetcode_daily",
        "url": "https://leetcode.com" + daily["link"],
        "title": f'{q["questionFrontendId"]}. {q["title"]}',
        "difficulty": q["difficulty"],
        "tags": [t["name"] for t in q["topicTags"]],
        "date": daily["date"],
        "rank": 1,
    }


def try_fetch_daily():
    try:
        return fetch_daily()
    except Exception:
        traceback.print_exc()
        print("LeetCode fetch failed; nothing saved. The next hourly run will retry.")
        return None


def main():
    load_dotenv()
    client = create_client(os.environ["SUPABASE_URL"], os.environ["SUPABASE_SERVICE_KEY"])

    problem = try_fetch_daily()
    if problem is None:
        return

    client.table("content_items").upsert(problem, on_conflict="source,date,rank").execute()
    print("saved")


if __name__ == "__main__":
    main()
