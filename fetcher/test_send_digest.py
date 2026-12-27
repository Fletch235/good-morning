"""Tests for send_digest.py. Run: python -m unittest discover -s fetcher"""

import contextlib
import io
import unittest

from send_digest import build_email, run

SITE = "https://good-morning.example"
TODAY = "2026-12-22"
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
TOKEN = "aaaaaaaa-0000-4000-8000-00000000000a." + "f" * 64


def capture(fn, *args):
    out = io.StringIO()
    with contextlib.redirect_stdout(out):
        code = fn(*args)
    return code, out.getvalue()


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

    def test_escapes_html_in_story_titles(self):
        email = build_email([ITEM, {**STORIES[0], "title": "<script>x</script>"}], SITE, TOKEN)
        self.assertIn("&lt;script&gt;x&lt;/script&gt;", email["html"])
        self.assertNotIn("<script>", email["html"])


class RunTest(unittest.TestCase):
    def test_missing_content_sends_nothing(self):
        calls = []
        recipients = [{"email": "a@example.com", "unsubscribe_token": TOKEN}]

        code, out = capture(run, [], recipients, lambda *a: calls.append(a), SITE, TODAY)

        self.assertEqual(code, 1)
        self.assertEqual(calls, [])
        self.assertIn(f"No content for {TODAY}", out)
        self.assertIn("not sending", out)

    def test_stories_without_a_problem_send_nothing(self):
        calls = []
        recipients = [{"email": "a@example.com", "unsubscribe_token": TOKEN}]

        code, out = capture(run, STORIES, recipients, lambda *a: calls.append(a), SITE, TODAY)

        self.assertEqual(code, 1)
        self.assertEqual(calls, [])
        self.assertIn("not sending", out)

    def test_one_email_per_recipient_and_counts_without_addresses(self):
        calls = []
        results = iter([True, False])

        def send(to, email):
            calls.append((to, email))
            return next(results)

        recipients = [
            {"email": "first@example.com", "unsubscribe_token": TOKEN},
            {"email": "second@example.com", "unsubscribe_token": TOKEN},
        ]
        code, out = capture(run, [ITEM], recipients, send, SITE, TODAY)

        self.assertEqual(code, 1)
        self.assertEqual([to for to, _ in calls], ["first@example.com", "second@example.com"])
        self.assertIn("sent 1, failed 1", out)
        self.assertNotIn("@", out)

    def test_all_sent_exits_zero(self):
        recipients = [{"email": "a@example.com", "unsubscribe_token": TOKEN}]
        code, out = capture(run, [ITEM], recipients, lambda to, email: True, SITE, TODAY)
        self.assertEqual(code, 0)
        self.assertIn("sent 1, failed 0", out)


if __name__ == "__main__":
    unittest.main()
