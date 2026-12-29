import collections
import datetime
import unittest

from flashcard import load_cards, to_row
from reading import entry_for_date

TOPICS = {"Operating systems", "Networking", "Databases", "Data structures"}


class CardListTest(unittest.TestCase):
    def test_has_at_least_60_complete_cards_across_the_four_topics(self):
        cards = load_cards()

        self.assertGreaterEqual(len(cards), 60)
        self.assertEqual({card["topic"] for card in cards}, TOPICS)
        for card in cards:
            with self.subTest(card["question"]):
                self.assertTrue(card["question"].strip())
                self.assertTrue(card["answer"].strip())

    def test_no_question_is_repeated(self):
        counts = collections.Counter(card["question"] for card in load_cards())
        self.assertEqual([question for question, count in counts.items() if count > 1], [])


class DailyChoiceTest(unittest.TestCase):
    def test_shows_every_card_once_before_starting_again(self):
        cards = load_cards()
        new_years_eve = datetime.date(2026, 12, 31)

        shown = [
            entry_for_date(cards, new_years_eve + datetime.timedelta(days=day))["question"]
            for day in range(len(cards) + 1)
        ]

        self.assertCountEqual(shown[:-1], [card["question"] for card in cards])
        self.assertEqual(shown[-1], shown[0])


class ToRowTest(unittest.TestCase):
    def test_row_has_the_question_as_title_and_links_to_the_site(self):
        card = {"topic": "Networking", "question": "What is a port?", "answer": "A number."}

        self.assertEqual(
            to_row(card, datetime.date(2026, 12, 22), "https://good-morning.example"),
            {
                "source": "flashcard",
                "url": "https://good-morning.example",
                "title": "What is a port?",
                "answer": "A number.",
                "tags": ["Networking"],
                "date": "2026-12-22",
                "rank": 1,
            },
        )


if __name__ == "__main__":
    unittest.main()
