import datetime
import json
import os
from pathlib import Path

GUIDE_URL = "https://capd.mit.edu/resources/the-star-method-for-behavioral-interviews/"
QUESTIONS_PATH = Path(__file__).parent / "data" / "behavioral_questions.json"


def question_for(date, questions):
    return questions[date.toordinal() % len(questions)]


def to_row(question, date):
    return {
        "source": "behavioral",
        "title": question,
        "url": GUIDE_URL,
        "date": date.isoformat(),
    }


def main():
    from dotenv import load_dotenv
    from supabase import create_client

    today = datetime.datetime.now(datetime.UTC).date()
    questions = json.loads(QUESTIONS_PATH.read_text(encoding="utf-8"))
    row = to_row(question_for(today, questions), today)

    load_dotenv()
    client = create_client(os.environ["SUPABASE_URL"], os.environ["SUPABASE_SERVICE_KEY"])
    client.table("content_items").upsert(
        row, on_conflict="source,date,rank", ignore_duplicates=True
    ).execute()
    print("saved")


if __name__ == "__main__":
    main()
