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


class RunTest(unittest.TestCase):
    def test_missing_content_sends_nothing(self):
        calls = []
        recipients = [{"email": "a@example.com", "unsubscribe_token": TOKEN}]

        code, out = capture(run, [], recipients, lambda *a: calls.append(a), SITE, TODAY)

        self.assertEqual(code, 1)
        self.assertEqual(calls, [])
        self.assertIn(f"No content for {TODAY}", out)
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
