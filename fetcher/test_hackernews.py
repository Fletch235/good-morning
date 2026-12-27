import unittest

import requests

from hackernews import to_row, top_stories

DAY = "2026-12-22"
API = "https://hacker-news.firebaseio.com/v0"


def story(id, **fields):
    return {"id": id, "type": "story", "title": f"Story {id}", **fields}


def fake_api(items):
    pages = {f"{API}/item/{item['id']}.json": item for item in items}
    pages[f"{API}/topstories.json"] = [item["id"] for item in items]
    return pages.__getitem__


class TopStoriesTest(unittest.TestCase):
    def test_first_three_stories_in_order_without_job_posts(self):
        get_json = fake_api([story(9), {**story(7), "type": "job"}, story(8), story(3), story(5)])

        self.assertEqual([s["id"] for s in top_stories(get_json)], [9, 8, 3])

    def test_a_failed_item_request_raises(self):
        serve = fake_api([story(1), story(2), story(3)])

        def get_json(url):
            if url.endswith("/item/2.json"):
                raise requests.ConnectionError("down")
            return serve(url)

        with self.assertRaises(requests.ConnectionError):
            top_stories(get_json)


class ToRowTest(unittest.TestCase):
    def test_https_story_links_to_the_story_and_its_discussion(self):
        self.assertEqual(
            to_row(story(42, url="https://example.com/post"), 2, DAY),
            {
                "source": "hackernews",
                "url": "https://example.com/post",
                "discussion_url": "https://news.ycombinator.com/item?id=42",
                "title": "Story 42",
                "date": DAY,
                "rank": 2,
            },
        )

    def test_story_without_an_https_url_links_to_its_discussion(self):
        for fields in ({}, {"url": "http://example.com/post"}):
            with self.subTest(fields):
                row = to_row(story(42, **fields), 1, DAY)
                self.assertEqual(row["url"], "https://news.ycombinator.com/item?id=42")
                self.assertEqual(row["discussion_url"], "https://news.ycombinator.com/item?id=42")


if __name__ == "__main__":
    unittest.main()
