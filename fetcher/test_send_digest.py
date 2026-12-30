"""Tests for send_digest.py. Run: python -m unittest discover -s fetcher"""

import contextlib
import datetime
import io
import os
import unittest
from unittest import mock

from postgrest import APIError

from send_digest import build_email, main, resend_sender, run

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


class FakeResendAndDatabase:
    def __init__(self, *recipients):
        self.recipients = recipients
        self.attempts = []
        self.received = []
        self.failing = set()

    def run(self, now, items=(ITEM,)):
        def send(to, email, idempotency_key):
            name = to.removesuffix("@example.com")
            self.attempts.append((to, idempotency_key))
            if name in self.failing:
                return False
            self.received.append(name)
            return True

        def record_send_or_abort(user_id):
            recipient = next(r for r in self.recipients if r["user_id"] == user_id)
            recipient["last_sent_at"] = now.isoformat()

        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            code = run(list(items), self.recipients, send, record_send_or_abort, SITE, now)
        self.output = out.getvalue()
        return code


class BuildEmailTest(unittest.TestCase):
    def test_contains_problem_site_and_unsubscribe(self):
        email = build_email([ITEM], SITE, TOKEN)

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
        email = build_email([{**ITEM, "title": "<b>Bold</b>"}], SITE, TOKEN)
        self.assertIn("&lt;b&gt;Bold&lt;/b&gt;", email["html"])
        self.assertNotIn("<b>Bold</b>", email["html"])

    def test_stories_come_after_the_problem_with_both_links(self):
        email = build_email([*STORIES, ITEM], SITE, TOKEN)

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

    def test_system_design_topic_comes_between_the_problem_and_the_stories(self):
        email = build_email([*STORIES, READING, ITEM], SITE, TOKEN)

        self.assertEqual(email["subject"], "Good morning: 1. Two Sum (Easy)")
        for body in (email["html"], email["text"]):
            expected_order = ["LeetCode daily", "System design", READING["url"], "Hacker News"]
            positions = [body.index(part) for part in expected_order]
            self.assertEqual(positions, sorted(positions))
            self.assertNotIn("system_design", body)
        self.assertIn(f'<a href="{READING["url"]}">CAP theorem</a>', email["html"])
        self.assertIn(f"System design: CAP theorem\n{READING['url']}", email["text"])

    def test_flashcard_question_links_to_the_site_without_the_answer(self):
        email = build_email([FLASHCARD, *STORIES, ITEM, READING], SITE, TOKEN)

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
        email = build_email([ITEM, {**STORIES[0], "title": "<script>x</script>"}], SITE, TOKEN)
        self.assertIn("&lt;script&gt;x&lt;/script&gt;", email["html"])
        self.assertNotIn("<script>", email["html"])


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
            run([ITEM], [user("a"), user("b")], send, record_send_or_abort, SITE, december_2026_utc(22, 7))
        self.assertEqual(sent, ["a@example.com"])


class MainTest(unittest.TestCase):
    def setUp(self):
        names = ["SUPABASE_URL", "SUPABASE_SERVICE_KEY", "RESEND_API_KEY", "SITE_URL", "DIGEST_FROM"]
        self.enterContext(mock.patch.dict(os.environ, {name: "test" for name in names}))
        self.enterContext(contextlib.redirect_stdout(io.StringIO()))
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
            result.execute.return_value.data = [dict(recipient)]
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
