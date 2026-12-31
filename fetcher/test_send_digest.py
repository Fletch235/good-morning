"""Tests for send_digest.py. Run: python -m unittest discover -s fetcher"""

import contextlib
import datetime
import io
import json
import os
import unittest
from unittest import mock

import httpx
from postgrest import APIError, SyncPostgrestClient

from send_digest import NEETCODE_150, Practice, build_email, main, resend_sender, run, select_practice

SITE = "https://good-morning.example"
ITEM = {
    "source": "leetcode_daily",
    "url": "https://leetcode.com/problems/two-sum/",
    "title": "1. Two Sum",
    "difficulty": "Easy",
}
STORIES = [
    {
        "source": "hackernews",
        "url": f"https://example.com/story-{rank}",
        "discussion_url": f"https://news.ycombinator.com/item?id=10{rank}",
        "title": f"Story {rank}",
        "difficulty": None,
        "rank": rank,
    }
    for rank in (1, 2, 3)
]
PAPER = {
    "source": "papers_we_love",
    "url": "https://example.com/paper.pdf",
    "discussion_url": None,
    "title": "Out of the Tar Pit",
    "difficulty": None,
}
READING = {
    "source": "system_design",
    "url": "https://github.com/donnemartin/system-design-primer#cap-theorem",
    "discussion_url": None,
    "title": "CAP theorem",
    "difficulty": None,
}
FLASHCARD = {
    "source": "flashcard",
    "url": SITE,
    "title": "What does ARP do?",
    "difficulty": None,
    "answer": "It maps an IP address to a MAC address.",
}
TOKEN = "aaaaaaaa-0000-4000-8000-00000000000a." + "f" * 64
LA = "America/Los_Angeles"
PROBLEMS = {problem["leetcode_slug"]: problem for problem in NEETCODE_150}
NEW_USER = Practice(PROBLEMS["contains-duplicate"], done_today=False, done_count=0, reviews=[])


def december_2026_utc(day, hour, minute=0):
    return datetime.datetime(2026, 12, day, hour, minute, tzinfo=datetime.UTC)


def user(name, timezone=None):
    return {
        "user_id": f"id-{name}",
        "email": f"{name}@example.com",
        "unsubscribe_token": TOKEN,
        "timezone": timezone,
        "last_sent_at": None,
    }


def done(leetcode_slug, done_at, review_due=None, last_review=None):
    return {
        "leetcode_slug": leetcode_slug,
        "done_at": done_at,
        "review_due": review_due,
        "last_review": last_review,
    }


def due_review(leetcode_slug, due):
    last_review = datetime.datetime.fromisoformat(due) - datetime.timedelta(days=1)
    return done(leetcode_slug, "2026-10-01T10:00:00+00:00", due, last_review.isoformat())


def select_at(rows, timezone, now):
    return select_practice(rows, timezone, datetime.datetime.fromisoformat(now))


def neetcode_url(leetcode_slug):
    return f"https://neetcode.io/problems/{PROBLEMS[leetcode_slug]['neetcode_slug']}/question"


class FakeResendAndDatabase:
    def __init__(self, *recipients):
        self.recipients = recipients
        self.attempts = []
        self.received = []
        self.emails = {}
        self.failing = set()
        self.progress = {}

    def run(self, now, items=(ITEM,)):
        def load_progress(user_id):
            return self.progress.get(user_id.removeprefix("id-"), [])

        def send(to, email, idempotency_key):
            name = to.removesuffix("@example.com")
            self.attempts.append((to, idempotency_key))
            if name in self.failing:
                return False
            self.received.append(name)
            self.emails[name] = email
            return True

        def record_send_or_abort(user_id):
            recipient = next(r for r in self.recipients if r["user_id"] == user_id)
            recipient["last_sent_at"] = now.isoformat()

        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            code = run(list(items), self.recipients, load_progress, send, record_send_or_abort, SITE, now)
        self.output = out.getvalue()
        return code


class BuildEmailTest(unittest.TestCase):
    def test_contains_problem_site_and_unsubscribe(self):
        email = build_email([ITEM], SITE, TOKEN, NEW_USER)

        self.assertEqual(email["subject"], "Good morning: 1. Two Sum (Easy)")
        for body in (email["html"], email["text"]):
            self.assertIn("1. Two Sum", body)
            self.assertIn("Easy", body)
            self.assertIn(ITEM["url"], body)
            self.assertIn("Open good-morning", body)
            self.assertIn(SITE, body)
            self.assertIn(f"{SITE}/unsubscribe?token={TOKEN}", body)
        self.assertIn(f'<a href="{SITE}">Open good-morning</a>', email["html"])
        self.assertEqual(
            email["headers"],
            {
                "List-Unsubscribe": f"<{SITE}/api/unsubscribe?token={TOKEN}>",
                "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
            },
        )

    def test_escapes_html_in_titles(self):
        email = build_email([{**ITEM, "title": "<b>Bold</b>"}], SITE, TOKEN, NEW_USER)
        self.assertIn("&lt;b&gt;Bold&lt;/b&gt;", email["html"])
        self.assertNotIn("<b>Bold</b>", email["html"])

    def test_stories_come_after_the_problem_with_both_links(self):
        email = build_email([*STORIES, ITEM], SITE, TOKEN, NEW_USER)

        self.assertEqual(email["subject"], "Good morning: 1. Two Sum (Easy)")
        expected_order = [ITEM["url"]]
        for story in STORIES:
            expected_order += [story["url"], story["discussion_url"]]
        for body in (email["html"], email["text"]):
            positions = [body.index(url) for url in expected_order]
            self.assertEqual(positions, sorted(positions))
            self.assertEqual(body.count("Hacker News"), 3)
        for story in STORIES:
            self.assertIn(f'<a href="{story["url"]}">{story["title"]}</a>', email["html"])
            self.assertIn(f'<a href="{story["discussion_url"]}">Discussion</a>', email["html"])

    def test_paper_comes_between_the_problem_and_the_stories(self):
        email = build_email([*STORIES, PAPER, ITEM], SITE, TOKEN, NEW_USER)

        self.assertEqual(email["subject"], "Good morning: 1. Two Sum (Easy)")
        expected_order = [ITEM["url"], PAPER["url"], *(story["url"] for story in STORIES)]
        for body in (email["html"], email["text"]):
            positions = [body.index(url) for url in expected_order]
            self.assertEqual(positions, sorted(positions))
        self.assertIn(f"Papers We Love: {PAPER['title']}\n{PAPER['url']}", email["text"])
        self.assertIn(
            f'<strong>Papers We Love</strong>: <a href="{PAPER["url"]}">{PAPER["title"]}</a>',
            email["html"],
        )

    def test_lobsters_stories_follow_hacker_news_with_both_links(self):
        lobsters = {
            **STORIES[0],
            "source": "lobsters",
            "url": "https://example.com/lobsters-story",
            "discussion_url": "https://lobste.rs/s/aaaaaa/story",
            "title": "Lobsters story",
        }

        email = build_email([lobsters, FLASHCARD, *STORIES, ITEM, READING], SITE, TOKEN, NEW_USER)

        for body in (email["html"], email["text"]):
            last_hacker_news = body.index(STORIES[-1]["discussion_url"])
            self.assertLess(last_hacker_news, body.index(lobsters["url"]))
            self.assertLess(body.index(lobsters["url"]), body.index(lobsters["discussion_url"]))
        self.assertIn("Lobsters: Lobsters story", email["text"])
        self.assertIn("<strong>Lobsters</strong>", email["html"])

    def test_includes_the_behavioral_question_after_the_problem(self):
        question = {
            "source": "behavioral",
            "url": "https://example.com/star-guide",
            "title": "Tell me about a deadline.",
            "difficulty": None,
        }

        email = build_email([question, FLASHCARD, *STORIES, ITEM, READING], SITE, TOKEN, NEW_USER)

        self.assertEqual(email["subject"], "Good morning: 1. Two Sum (Easy)")
        for body in (email["html"], email["text"]):
            self.assertIn("Behavioral question", body)
            self.assertIn(question["title"], body)
            expected_order = [ITEM["url"], READING["url"], question["url"], FLASHCARD["title"], STORIES[0]["url"]]
            positions = [body.index(part) for part in expected_order]
            self.assertEqual(positions, sorted(positions))

    def test_system_design_topic_comes_between_the_problem_and_the_stories(self):
        email = build_email([*STORIES, READING, ITEM], SITE, TOKEN, NEW_USER)

        self.assertEqual(email["subject"], "Good morning: 1. Two Sum (Easy)")
        for body in (email["html"], email["text"]):
            expected_order = ["LeetCode daily", "System design", READING["url"], "Hacker News", "NeetCode 150"]
            positions = [body.index(part) for part in expected_order]
            self.assertEqual(positions, sorted(positions))
            self.assertNotIn("system_design", body)
        self.assertIn(f'<a href="{READING["url"]}">CAP theorem</a>', email["html"])
        self.assertIn(f"System design: CAP theorem\n{READING['url']}", email["text"])

    def test_flashcard_question_links_to_the_site_without_the_answer(self):
        email = build_email([FLASHCARD, *STORIES, ITEM, READING], SITE, TOKEN, NEW_USER)

        self.assertEqual(email["subject"], "Good morning: 1. Two Sum (Easy)")
        for body in (email["html"], email["text"]):
            self.assertIn("CS fundamentals flashcard", body)
            expected_order = [ITEM["url"], READING["url"], FLASHCARD["title"], STORIES[0]["url"]]
            positions = [body.index(part) for part in expected_order]
            self.assertEqual(positions, sorted(positions))
            self.assertNotIn(FLASHCARD["answer"], body)
        self.assertIn(f'<a href="{SITE}">{FLASHCARD["title"]}</a>', email["html"])
        self.assertIn(f"{FLASHCARD['title']}\n{SITE}\n", email["text"])

    def test_escapes_html_in_story_titles(self):
        email = build_email([ITEM, {**STORIES[0], "title": "<script>x</script>"}], SITE, TOKEN, NEW_USER)
        self.assertIn("&lt;script&gt;x&lt;/script&gt;", email["html"])
        self.assertNotIn("<script>", email["html"])

    def test_shows_reviews_then_the_open_neetcode_problem(self):
        reviews = [PROBLEMS["two-sum"], PROBLEMS["group-anagrams"]]
        practice = Practice(PROBLEMS["valid-anagram"], done_today=False, done_count=3, reviews=reviews)
        email = build_email([ITEM], SITE, TOKEN, practice)

        expected_order = [
            ITEM["url"],
            "Review today",
            "Two Sum",
            "(Easy)",
            "Group Anagrams",
            "(Medium)",
            "NeetCode 150",
            "3 of 150 done",
            "Valid Anagram",
            "(Easy)",
            "Open good-morning",
        ]
        for body in (email["html"], email["text"]):
            position = 0
            for part in expected_order:
                position = body.index(part, position) + len(part)
            self.assertNotIn("Done for today.", body)
        for slug in ("two-sum", "group-anagrams", "valid-anagram"):
            title = PROBLEMS[slug]["title"]
            self.assertIn(f'<a href="{neetcode_url(slug)}">{title}</a>', email["html"])
            self.assertIn(f"{title} ({PROBLEMS[slug]['difficulty']})\n{neetcode_url(slug)}", email["text"])

    def test_shows_a_problem_finished_today_as_done(self):
        practice = Practice(PROBLEMS["valid-anagram"], done_today=True, done_count=2, reviews=[])
        email = build_email([ITEM], SITE, TOKEN, practice)
        for body in (email["html"], email["text"]):
            self.assertIn("2 of 150 done", body)
            self.assertIn(neetcode_url("valid-anagram"), body)
            self.assertIn("Done for today.", body)

    def test_has_no_review_heading_when_nothing_is_due(self):
        email = build_email([ITEM], SITE, TOKEN, NEW_USER)
        for body in (email["html"], email["text"]):
            self.assertNotIn("Review today", body)
            self.assertIn("0 of 150 done", body)

    def test_offers_no_problem_once_all_150_are_done(self):
        practice = Practice(None, done_today=False, done_count=150, reviews=[])
        email = build_email([ITEM], SITE, TOKEN, practice)
        for body in (email["html"], email["text"]):
            self.assertIn("150 of 150 done", body)
            self.assertNotIn("neetcode.io", body)


class CurrentProblemTest(unittest.TestCase):
    def assert_current(self, practice, leetcode_slug, done_today, done_count):
        self.assertEqual(practice.problem, PROBLEMS[leetcode_slug])
        self.assertEqual(practice.done_today, done_today)
        self.assertEqual(practice.done_count, done_count)

    def test_new_user_gets_problem_1(self):
        practice = select_at([], LA, "2026-12-25T10:00:00-08:00")
        self.assert_current(practice, "contains-duplicate", done_today=False, done_count=0)

    def test_unfinished_problem_is_offered_again_the_next_day(self):
        rows = [done("contains-duplicate", "2026-12-24T10:00:00-08:00")]
        for now in ("2026-12-25T10:00:00-08:00", "2026-12-26T10:00:00-08:00"):
            with self.subTest(now=now):
                self.assert_current(select_at(rows, LA, now), "valid-anagram", done_today=False, done_count=1)

    def test_finished_problem_stays_until_local_midnight_not_utc_midnight(self):
        rows = [done("contains-duplicate", "2026-12-25T10:00:00-08:00")]
        before = select_at(rows, LA, "2026-12-25T23:59:00-08:00")
        self.assert_current(before, "contains-duplicate", done_today=True, done_count=1)
        after = select_at(rows, LA, "2026-12-26T00:00:00-08:00")
        self.assert_current(after, "valid-anagram", done_today=False, done_count=1)

    def test_last_listed_of_two_problems_finished_today_is_shown(self):
        finished_at = "2026-12-25T09:00:00-08:00"
        rows = [done("valid-anagram", finished_at), done("contains-duplicate", finished_at)]
        practice = select_at(rows, LA, "2026-12-25T10:00:00-08:00")
        self.assert_current(practice, "valid-anagram", done_today=True, done_count=2)

    def test_uses_the_real_local_day_once_a_missing_time_zone_is_filled_in(self):
        rows = [done("contains-duplicate", "2026-12-25T19:00:00-08:00")]
        self.assertTrue(select_at(rows, None, "2026-12-25T19:01:00-08:00").done_today)
        self.assertTrue(select_at(rows, LA, "2026-12-25T19:02:00-08:00").done_today)
        self.assertFalse(select_at(rows, LA, "2026-12-26T10:00:00-08:00").done_today)

    def test_first_problem_not_done_even_if_later_ones_are(self):
        rows = [
            done("contains-duplicate", "2026-12-20T10:00:00-08:00"),
            done("two-sum", "2026-12-21T10:00:00-08:00"),
        ]
        practice = select_at(rows, LA, "2026-12-25T10:00:00-08:00")
        self.assert_current(practice, "valid-anagram", done_today=False, done_count=2)

    def test_missing_or_invalid_zone_uses_the_utc_day(self):
        rows = [done("contains-duplicate", "2026-12-25T18:00:00+00:00")]
        for timezone in (None, "", "Not/AZone"):
            with self.subTest(timezone=timezone):
                self.assertTrue(select_at(rows, timezone, "2026-12-25T23:59:00+00:00").done_today)
                self.assertFalse(select_at(rows, timezone, "2026-12-26T00:00:00+00:00").done_today)

    def test_no_problem_left_once_all_150_are_done(self):
        rows = [done(slug, "2026-12-20T10:00:00-08:00") for slug in PROBLEMS]
        practice = select_at(rows, LA, "2026-12-25T10:00:00-08:00")
        self.assertEqual(practice, Practice(None, done_today=False, done_count=150, reviews=[]))

    def test_slug_outside_the_150_is_not_counted(self):
        rows = [done("not-in-the-list", "2026-12-25T09:00:00-08:00")]
        practice = select_at(rows, LA, "2026-12-25T10:00:00-08:00")
        self.assert_current(practice, "contains-duplicate", done_today=False, done_count=0)


class DueReviewsTest(unittest.TestCase):
    def assert_due(self, rows, timezone, now, expected_slugs):
        reviews = select_at(rows, timezone, now).reviews
        self.assertEqual([problem["leetcode_slug"] for problem in reviews], expected_slugs)

    def test_listed_from_local_midnight_before_the_due_time(self):
        rows = [due_review("two-sum", "2026-12-26T18:00:00-08:00")]
        self.assert_due(rows, LA, "2026-12-26T00:00:00-08:00", ["two-sum"])

    def test_due_tomorrow_is_left_out_even_once_the_utc_date_has_rolled_over(self):
        rows = [due_review("two-sum", "2026-12-26T18:00:00-08:00")]
        self.assert_due(rows, LA, "2026-12-25T23:59:00-08:00", [])

    def test_three_oldest_of_four_oldest_first(self):
        rows = [
            due_review("two-sum", "2026-12-24T10:00:00Z"),
            due_review("valid-anagram", "2026-12-26T10:00:00Z"),
            due_review("group-anagrams", "2026-12-20T10:00:00Z"),
            due_review("contains-duplicate", "2026-12-25T10:00:00Z"),
        ]
        expected = ["group-anagrams", "two-sum", "contains-duplicate"]
        self.assert_due(rows, "UTC", "2026-12-26T12:00:00Z", expected)

    def test_details_come_from_the_neetcode_150_list(self):
        rows = [due_review("two-sum", "2026-12-26T10:00:00Z")]
        reviews = select_at(rows, "UTC", "2026-12-26T12:00:00Z").reviews
        self.assertEqual(reviews, [PROBLEMS["two-sum"]])

    def test_missing_or_invalid_zone_uses_the_utc_day(self):
        rows = [due_review("two-sum", "2026-12-26T18:00:00Z")]
        for timezone in (None, "", "Not/AZone"):
            with self.subTest(timezone=timezone):
                self.assert_due(rows, timezone, "2026-12-25T23:59:00Z", [])
                self.assert_due(rows, timezone, "2026-12-26T00:00:00Z", ["two-sum"])

    def test_not_brought_back_on_the_25_hour_day_it_was_rated(self):
        rows = [
            done("two-sum", "2026-10-01T10:00:00Z", "2026-11-01T23:10:00-08:00", "2026-11-01T00:10:00-07:00")
        ]
        self.assert_due(rows, LA, "2026-11-01T23:30:00-08:00", [])
        self.assert_due(rows, LA, "2026-11-02T00:00:00-08:00", ["two-sum"])

    def test_oldest_first_across_the_repeated_hour(self):
        rows = [
            due_review("valid-anagram", "2026-11-01T01:10:00-08:00"),
            due_review("two-sum", "2026-11-01T01:50:00-07:00"),
        ]
        self.assert_due(rows, LA, "2026-11-02T08:00:00-08:00", ["two-sum", "valid-anagram"])

    def test_slug_outside_the_150_does_not_take_a_place(self):
        rows = [
            due_review("not-in-the-list", "2026-12-19T10:00:00Z"),
            due_review("group-anagrams", "2026-12-20T10:00:00Z"),
            due_review("two-sum", "2026-12-24T10:00:00Z"),
            due_review("contains-duplicate", "2026-12-25T10:00:00Z"),
        ]
        expected = ["group-anagrams", "two-sum", "contains-duplicate"]
        self.assert_due(rows, "UTC", "2026-12-26T12:00:00Z", expected)

    def test_unreadable_card_is_left_out(self):
        reviewed = "2026-12-20T10:00:00Z"
        for review_due, last_review in (
            (None, reviewed),
            (reviewed, None),
            ("soon", reviewed),
            ("1" + "0" * 5000, reviewed),
            ("0001-01-01T00:00:00Z", reviewed),
            ("9999-12-31T23:59:59", reviewed),
        ):
            with self.subTest(review_due=review_due, last_review=last_review), contextlib.redirect_stdout(io.StringIO()):
                rows = [
                    done("valid-anagram", "2026-12-20T10:00:00Z", review_due, last_review),
                    due_review("two-sum", "2026-12-24T10:00:00Z"),
                ]
                self.assert_due(rows, LA, "2026-12-26T12:00:00Z", ["two-sum"])


class LocalTimeTest(unittest.TestCase):
    def assert_first_sent_at(self, timezone, too_early, on_time):
        fakes = FakeResendAndDatabase(user("a", timezone))
        self.assertEqual(fakes.run(too_early), 0)
        self.assertEqual(fakes.received, [])
        self.assertEqual(fakes.run(on_time), 0)
        self.assertEqual(fakes.received, ["a"])

    def test_ahead_of_utc(self):
        self.assert_first_sent_at("Asia/Tokyo", december_2026_utc(22, 21, 59), december_2026_utc(22, 22))

    def test_behind_utc(self):
        self.assert_first_sent_at("America/Los_Angeles", december_2026_utc(22, 14, 59), december_2026_utc(22, 15))

    def test_missing_or_invalid_zone_is_utc(self):
        for timezone in (None, "Not/AZone", "Not?AZone", "America", "../x"):
            with self.subTest(timezone=timezone):
                self.assert_first_sent_at(timezone, december_2026_utc(22, 6, 59), december_2026_utc(22, 7))

    def test_legacy_zone_name_from_browsers(self):
        self.assert_first_sent_at("Asia/Calcutta", december_2026_utc(22, 1, 29), december_2026_utc(22, 1, 30))

    def test_invalid_zone_does_not_stop_other_users(self):
        fakes = FakeResendAndDatabase(user("bad", "Not?AZone"), user("tokyo", "Asia/Tokyo"))
        fakes.run(december_2026_utc(22, 22))
        self.assertEqual(fakes.received, ["bad", "tokyo"])

    def test_hourly_runs_send_once_per_local_day(self):
        fakes = FakeResendAndDatabase(user("tokyo", "Asia/Tokyo"), user("la", "America/Los_Angeles"))
        emailed_at = {"tokyo": [], "la": []}
        for day in (22, 23, 24):
            for hour in range(24):
                fakes.received.clear()
                fakes.run(december_2026_utc(day, hour, 5))
                for name in fakes.received:
                    emailed_at[name].append((day, hour))

        self.assertEqual(emailed_at["tokyo"], [(22, 0), (22, 22), (23, 22), (24, 22)])
        self.assertEqual(emailed_at["la"], [(22, 0), (22, 15), (23, 15), (24, 15)])


class OncePerDayTest(unittest.TestCase):
    def test_rerun_sends_nothing_more(self):
        fakes = FakeResendAndDatabase(user("a"))
        fakes.run(december_2026_utc(22, 7))
        fakes.run(december_2026_utc(22, 7))
        self.assertEqual(fakes.received, ["a"])

    def test_failed_send_is_retried_on_the_next_run(self):
        fakes = FakeResendAndDatabase(user("first"), user("second"))
        fakes.failing = {"first"}
        self.assertEqual(fakes.run(december_2026_utc(22, 7)), 1)
        self.assertEqual(fakes.received, ["second"])
        self.assertIn("sent 1, failed 1", fakes.output)
        self.assertNotIn("@", fakes.output)

        fakes.failing = set()
        self.assertEqual(fakes.run(december_2026_utc(22, 8)), 0)
        self.assertEqual(fakes.received, ["second", "first"])
        self.assertIn("sent 1, failed 0", fakes.output)

        fakes.run(december_2026_utc(22, 9))
        self.assertEqual(fakes.received, ["second", "first"])

    def test_late_first_run_still_sends_once(self):
        fakes = FakeResendAndDatabase(user("a"))
        fakes.run(december_2026_utc(22, 15))
        fakes.run(december_2026_utc(22, 16))
        self.assertEqual(fakes.received, ["a"])

    def test_idempotency_key_is_per_user_and_local_day(self):
        fakes = FakeResendAndDatabase(user("a", "Asia/Tokyo"))
        fakes.failing = {"a"}
        for now in (december_2026_utc(22, 22), december_2026_utc(23, 0), december_2026_utc(23, 22)):
            fakes.run(now)
        self.assertEqual(
            [key for _, key in fakes.attempts],
            ["id-a/2026-12-23", "id-a/2026-12-23", "id-a/2026-12-24"],
        )

    def test_stops_when_a_send_cannot_be_recorded(self):
        sent = []

        def send(to, email, idempotency_key):
            sent.append(to)
            return True

        def record_send_or_abort(user_id):
            raise ConnectionError

        with self.assertRaises(ConnectionError):
            run(
                [ITEM],
                [user("a"), user("b")],
                lambda user_id: [],
                send,
                record_send_or_abort,
                SITE,
                december_2026_utc(22, 7),
            )
        self.assertEqual(sent, ["a@example.com"])


class PersonalPracticeTest(unittest.TestCase):
    def test_each_recipient_gets_their_own_practice(self):
        fakes = FakeResendAndDatabase(user("new"), user("returning"))
        fakes.progress["returning"] = [due_review("contains-duplicate", "2026-12-22T10:00:00Z")]
        self.assertEqual(fakes.run(december_2026_utc(22, 7)), 0)

        new, returning = fakes.emails["new"]["text"], fakes.emails["returning"]["text"]
        self.assertIn("0 of 150 done", new)
        self.assertNotIn("Review today", new)
        self.assertIn("1 of 150 done", returning)
        self.assertIn("Review today", returning)
        self.assertIn(neetcode_url("valid-anagram"), returning)
        self.assertNotIn(neetcode_url("valid-anagram"), new)

    def test_unreadable_card_does_not_stop_any_email(self):
        fakes = FakeResendAndDatabase(user("bad"), user("good"))
        done_at = "2026-12-20T10:00:00Z"
        fakes.progress["bad"] = [done("contains-duplicate", done_at, "someone@example.com", done_at)]
        fakes.progress["good"] = [due_review("contains-duplicate", "2026-12-22T10:00:00Z")]
        self.assertEqual(fakes.run(december_2026_utc(22, 7)), 0)

        self.assertEqual(fakes.received, ["bad", "good"])
        self.assertIn("1 of 150 done", fakes.emails["bad"]["text"])
        self.assertIn("Review today", fakes.emails["good"]["text"])
        self.assertIn("skipped a review card", fakes.output)
        self.assertNotIn("@", fakes.output)

    def test_unrated_problem_is_not_logged_as_unreadable(self):
        fakes = FakeResendAndDatabase(user("a"))
        fakes.progress["a"] = [done("contains-duplicate", "2026-12-20T10:00:00Z")]
        self.assertEqual(fakes.run(december_2026_utc(22, 7)), 0)
        self.assertNotIn("Review today", fakes.emails["a"]["text"])
        self.assertNotIn("skipped", fakes.output)

    def test_failed_progress_load_is_retried_on_the_next_run(self):
        fakes = FakeResendAndDatabase(user("first"), user("second"))
        fakes.progress["first"] = None
        self.assertEqual(fakes.run(december_2026_utc(22, 7)), 1)
        self.assertEqual(fakes.received, ["second"])
        self.assertIn("sent 1, failed 1", fakes.output)

        fakes.progress["first"] = []
        self.assertEqual(fakes.run(december_2026_utc(22, 8)), 0)
        self.assertEqual(fakes.received, ["second", "first"])


class MainTest(unittest.TestCase):
    def setUp(self):
        names = ["SUPABASE_URL", "SUPABASE_SERVICE_KEY", "RESEND_API_KEY", "SITE_URL", "DIGEST_FROM"]
        self.enterContext(mock.patch.dict(os.environ, {name: "test" for name in names}))
        self.output = self.enterContext(contextlib.redirect_stdout(io.StringIO()))
        self.enterContext(mock.patch("time.sleep"))
        self.post = self.enterContext(mock.patch("requests.post"))
        create_client = self.enterContext(mock.patch("supabase.create_client"))
        self.client = create_client.return_value
        query = self.client.table.return_value.select.return_value.eq.return_value
        query.order.return_value.order.return_value.execute.return_value.data = [ITEM]

    def test_sends_nothing_before_the_migration_has_run(self):
        self.client.rpc.return_value.execute.side_effect = APIError({"code": "PGRST202"})
        with self.assertRaises(APIError):
            main()
        self.post.assert_not_called()

    def test_send_finishing_after_local_midnight_does_not_use_up_the_next_day(self):
        recipient = user("a")
        clock = december_2026_utc(22, 23, 59)

        class Clock(datetime.datetime):
            @classmethod
            def now(cls, tz=None):
                return clock.astimezone(tz)

        def rpc(name, params=None):
            if name == "mark_email_digest_sent":
                recipient["last_sent_at"] = params["run_started_at"]
            result = mock.Mock()
            no_progress = name == "email_digest_neetcode_progress"
            result.execute.return_value.data = [] if no_progress else [dict(recipient)]
            return result

        def post(*args, **kwargs):
            nonlocal clock
            clock += datetime.timedelta(minutes=2)
            return mock.Mock(ok=True)

        self.client.rpc.side_effect = rpc
        self.post.side_effect = post
        with mock.patch("datetime.datetime", Clock):
            for clock in (clock, december_2026_utc(23, 0, 5), december_2026_utc(23, 7, 5)):
                with self.assertRaises(SystemExit) as exit_:
                    main()
                self.assertEqual(exit_.exception.code, 0)

        keys = [call.kwargs["headers"]["Idempotency-Key"] for call in self.post.call_args_list]
        self.assertEqual(keys, ["id-a/2026-12-22", "id-a/2026-12-23"])

    def run_main_with_progress(self, **execute):
        def rpc(name, params=None):
            result = mock.Mock()
            if name == "email_digest_recipients_with_last_sent":
                result.execute.return_value.data = [user("a")]
            elif name == "email_digest_neetcode_progress":
                self.assertEqual(params, {"user_id": "id-a"})
                result.execute.configure_mock(**execute)
            return result

        self.client.rpc.side_effect = rpc
        return self.run_main_in_the_morning()

    def run_main_with_responses(self, progress_responses):
        def respond(request):
            if request.url.path.endswith("/email_digest_recipients_with_last_sent"):
                return httpx.Response(200, json=[user("bad"), user("good")])
            if request.url.path.endswith("/email_digest_neetcode_progress"):
                user_id = json.loads(request.content)["user_id"]
                return progress_responses.get(user_id, httpx.Response(200, json=[]))
            return httpx.Response(204)

        url = "https://database.example"
        http_client = httpx.Client(base_url=url, transport=httpx.MockTransport(respond))
        self.enterContext(http_client)
        database = SyncPostgrestClient(url, http_client=http_client)
        self.client.rpc.side_effect = lambda name, params=None: database.rpc(name, params or {})
        return self.run_main_in_the_morning()

    def run_main_in_the_morning(self):
        class Morning(datetime.datetime):
            @classmethod
            def now(cls, tz=None):
                return december_2026_utc(22, 7).astimezone(tz)

        with mock.patch("datetime.datetime", Morning), self.assertRaises(SystemExit) as exit_:
            main()
        return exit_.exception.code

    def test_emails_the_progress_loaded_for_the_user(self):
        rows = [due_review("contains-duplicate", "2026-12-22T10:00:00Z")]
        self.assertEqual(self.run_main_with_progress(**{"return_value.data": rows}), 0)
        text = self.post.call_args.kwargs["json"]["text"]
        self.assertIn("1 of 150 done", text)
        self.assertIn("Review today", text)

    def test_failed_progress_load_logs_no_address(self):
        for error, logged in (
            (APIError({"code": "57014", "message": "a@example.com"}), "57014"),
            (httpx.ReadTimeout("a@example.com"), "ReadTimeout"),
        ):
            with self.subTest(logged=logged):
                self.assertEqual(self.run_main_with_progress(side_effect=error), 1)
                self.post.assert_not_called()
                self.assertIn(f"progress load failed: {logged}", self.output.getvalue())
                self.assertNotIn("@", self.output.getvalue())

    def test_unreadable_progress_response_does_not_stop_other_users(self):
        for body in ('[{"leetcode_slug": 1' + "0" * 5000 + "}]", "<html>a@example.com</html>"):
            with self.subTest(body=body[:30]):
                bad_response = httpx.Response(200, text=body)
                self.post.reset_mock()
                self.assertEqual(self.run_main_with_responses({"id-bad": bad_response}), 1)
                emailed = [call.kwargs["json"]["to"] for call in self.post.call_args_list]
                self.assertEqual(emailed, [["good@example.com"]])
                self.assertIn("progress load failed", self.output.getvalue())
                self.assertNotIn("@", self.output.getvalue())


class MissingContentTest(unittest.TestCase):
    def test_sends_nothing_and_fails_only_when_overdue(self):
        for now, expected in ((december_2026_utc(22, 0, 5), 0), (december_2026_utc(22, 6), 0), (december_2026_utc(22, 6, 1), 1)):
            with self.subTest(now=now):
                fakes = FakeResendAndDatabase(user("a", "America/Los_Angeles"))
                self.assertEqual(fakes.run(now, items=[]), expected)
                self.assertEqual(fakes.received, [])
                self.assertIn("No content for 2026-12-22", fakes.output)

    def test_stories_without_a_problem_count_as_missing_content(self):
        for now, expected in ((december_2026_utc(22, 0, 5), 0), (december_2026_utc(22, 7), 1)):
            with self.subTest(now=now):
                fakes = FakeResendAndDatabase(user("a", "America/Los_Angeles"))
                self.assertEqual(fakes.run(now, items=STORIES), expected)
                self.assertEqual(fakes.received, [])
                self.assertIn("not sending", fakes.output)

    def test_sends_once_content_arrives(self):
        fakes = FakeResendAndDatabase(user("a", "Asia/Tokyo"))
        fakes.run(december_2026_utc(22, 0, 5), items=[])
        fakes.run(december_2026_utc(22, 1, 5))
        self.assertEqual(fakes.received, ["a"])


class ResendSenderTest(unittest.TestCase):
    def test_sends_the_idempotency_key(self):
        with mock.patch("requests.post") as post, mock.patch("time.sleep"):
            post.return_value.ok = True
            send = resend_sender("key", "from@example.com")
            self.assertTrue(send("a@example.com", {"subject": "Hi"}, "id-a/2026-12-22"))
        self.assertEqual(post.call_args.kwargs["headers"]["Idempotency-Key"], "id-a/2026-12-22")


if __name__ == "__main__":
    unittest.main()
