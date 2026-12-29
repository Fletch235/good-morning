import datetime
import json
import os
from pathlib import Path

SYSTEM_DESIGN_TOPICS = Path(__file__).parent / "data" / "system-design-primer.json"


def entry_for_date(entries, date):
    return entries[date.toordinal() % len(entries)]


def to_row(entry, date):
    return {
        "source": "system_design",
        "url": entry["url"],
        "title": entry["title"],
        "date": date.isoformat(),
        "rank": 1,
    }


def main():
    from dotenv import load_dotenv
    from supabase import create_client

    today = datetime.datetime.now(datetime.UTC).date()
    topics = json.loads(SYSTEM_DESIGN_TOPICS.read_text(encoding="utf-8"))
    row = to_row(entry_for_date(topics, today), today)

    load_dotenv()
    client = create_client(os.environ["SUPABASE_URL"], os.environ["SUPABASE_SERVICE_KEY"])
    client.table("content_items").upsert(
        row, on_conflict="source,date,rank", ignore_duplicates=True
    ).execute()
    print("saved")


if __name__ == "__main__":
    main()
