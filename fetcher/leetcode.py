import json, os
import requests
from supabase import create_client
from dotenv import load_dotenv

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

problem = {
    "source": "leetcode_daily",
    "url": "https://leetcode.com" + daily["link"],
    "title": f'{q["questionFrontendId"]}. {q["title"]}',
    "difficulty": q["difficulty"],
    "tags": [t["name"] for t in q["topicTags"]],
    "date": daily["date"],
    "rank": 1,
}

load_dotenv()
client = create_client(os.environ["SUPABASE_URL"], os.environ["SUPABASE_SERVICE_KEY"])
client.table("content_items").upsert(problem, on_conflict="source,date,rank").execute()
print("saved")