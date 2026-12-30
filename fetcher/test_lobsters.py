import json
import pathlib
import unittest

from lobsters import to_rows

DAY = "2026-12-22"
FIXTURE = pathlib.Path(__file__).parent / "fixtures" / "lobsters_hottest.json"


def row(rank, title, url, discussion_url):
    return {
        "source": "lobsters",
        "url": url,
        "discussion_url": discussion_url,
        "title": title,
        "date": DAY,
        "rank": rank,
    }


class ToRowsTest(unittest.TestCase):
    def setUp(self):
        self.stories = json.loads(FIXTURE.read_text(encoding="utf-8"))

    def test_first_three_in_feed_order_with_both_links(self):
        text_post = "https://lobste.rs/s/cccccc/text_post"

        self.assertEqual(
            to_rows(self.stories, set(), DAY),
            [
                row(1, "Already on Hacker News", "https://example.com/on-hacker-news",
                    "https://lobste.rs/s/aaaaaa/already_on_hacker_news"),
                row(2, "A linked article", "https://example.com/article",
                    "https://lobste.rs/s/bbbbbb/linked_article"),
                row(3, "A text post", text_post, text_post),
            ],
        )

    def test_a_story_on_hacker_news_is_replaced_by_the_next_one(self):
        rows = to_rows(self.stories, {"https://example.com/on-hacker-news"}, DAY)

        plain_http = "https://lobste.rs/s/dddddd/plain_http_article"
        self.assertEqual(
            [(r["rank"], r["title"], r["url"]) for r in rows],
            [
                (1, "A linked article", "https://example.com/article"),
                (2, "A text post", "https://lobste.rs/s/cccccc/text_post"),
                (3, "A plain http article", plain_http),
            ],
        )


if __name__ == "__main__":
    unittest.main()
