import datetime
import json
import os
from pathlib import Path

from reading import entry_for_date

FLASHCARDS = Path(__file__).parent / "data" / "flashcards.json"


def load_cards():
    return json.loads(FLASHCARDS.read_text(encoding="utf-8"))


def to_row(card, date, site_url):
    return {
        "source": "flashcard",
        "url": site_url,
        "title": card["question"],
        "answer": card["answer"],
        "tags": [card["topic"]],
        "date": date.isoformat(),
        "rank": 1,
    }


def main():
    from dotenv import load_dotenv
    from supabase import create_client

    load_dotenv()
    today = datetime.datetime.now(datetime.UTC).date()
    row = to_row(entry_for_date(load_cards(), today), today, os.environ["SITE_URL"].rstrip("/"))

    client = create_client(os.environ["SUPABASE_URL"], os.environ["SUPABASE_SERVICE_KEY"])
    client.table("content_items").upsert(
        row, on_conflict="source,date,rank", ignore_duplicates=True
    ).execute()
    print("saved")


if __name__ == "__main__":
    main()
