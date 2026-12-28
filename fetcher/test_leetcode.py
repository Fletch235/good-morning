import contextlib
import io
import os
import unittest
from unittest import mock

import requests

import leetcode

DAILY = {
    "date": "2026-12-22",
    "link": "/problems/two-sum/",
    "question": {
        "questionFrontendId": "1",
        "title": "Two Sum",
        "titleSlug": "two-sum",
        "difficulty": "Easy",
        "topicTags": [{"name": "Array"}, {"name": "Hash Table"}],
    },
}


class MainTest(unittest.TestCase):
    def setUp(self):
        env = {"SUPABASE_URL": "https://db.example", "SUPABASE_SERVICE_KEY": "key"}
        self.enterContext(mock.patch.dict(os.environ, env))
        self.enterContext(contextlib.redirect_stdout(io.StringIO()))
        self.enterContext(contextlib.redirect_stderr(io.StringIO()))
        self.post = self.enterContext(mock.patch("requests.post"))
        create_client = self.enterContext(mock.patch("leetcode.create_client"))
        self.upsert = create_client.return_value.table.return_value.upsert

    def respond(self, body):
        self.post.return_value.json.return_value = body

    def test_saves_the_daily_problem(self):
        self.respond({"data": {"activeDailyCodingChallengeQuestion": DAILY}})
        leetcode.main()
        self.upsert.assert_called_once_with(
            {
                "source": "leetcode_daily",
                "url": "https://leetcode.com/problems/two-sum/",
                "title": "1. Two Sum",
                "difficulty": "Easy",
                "tags": ["Array", "Hash Table"],
                "date": "2026-12-22",
                "rank": 1,
            },
            on_conflict="source,date,rank",
        )

    def test_leetcode_failure_saves_nothing_and_does_not_fail_the_job(self):
        self.post.side_effect = requests.ConnectionError
        leetcode.main()
        self.post.side_effect = None
        self.respond({"errors": [{"message": "down"}]})
        leetcode.main()
        self.upsert.assert_not_called()

    def test_database_failure_fails_the_job(self):
        self.respond({"data": {"activeDailyCodingChallengeQuestion": DAILY}})
        self.upsert.return_value.execute.side_effect = ConnectionError
        with self.assertRaises(ConnectionError):
            leetcode.main()


if __name__ == "__main__":
    unittest.main()
