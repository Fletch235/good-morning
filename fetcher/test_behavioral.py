import datetime
import json
import unittest

from behavioral import GUIDE_URL, QUESTIONS_PATH, question_for, to_row

QUESTIONS = json.loads(QUESTIONS_PATH.read_text(encoding="utf-8"))


class QuestionListTest(unittest.TestCase):
    def test_has_at_least_60_distinct_questions(self):
        self.assertGreaterEqual(len({q.strip().casefold() for q in QUESTIONS if q.strip()}), 60)


class QuestionForTest(unittest.TestCase):
    def test_same_date_gives_the_same_question(self):
        day = datetime.date(2026, 12, 29)

        self.assertEqual(question_for(day, QUESTIONS), question_for(day, QUESTIONS))

    def test_no_question_repeats_until_the_whole_list_has_been_shown(self):
        start = datetime.date(2026, 12, 1)
        days = [start + datetime.timedelta(days=n) for n in range(len(QUESTIONS))]

        self.assertCountEqual([question_for(day, QUESTIONS) for day in days], QUESTIONS)


class ToRowTest(unittest.TestCase):
    def test_row_links_the_question_to_an_https_guide(self):
        row = to_row("Tell me about a deadline.", datetime.date(2026, 12, 29))

        self.assertEqual(
            row,
            {
                "source": "behavioral",
                "title": "Tell me about a deadline.",
                "url": GUIDE_URL,
                "date": "2026-12-29",
            },
        )
        self.assertTrue(row["url"].startswith("https://"))


if __name__ == "__main__":
    unittest.main()
