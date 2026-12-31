import datetime
import unittest

from papers import PAPERS, paper_row

DAY = datetime.date(2026, 12, 30)


class PaperRowTest(unittest.TestCase):
    def test_row_is_the_days_single_paper(self):
        row = paper_row(DAY)

        self.assertEqual(set(row), {"source", "url", "title", "date", "rank"})
        self.assertEqual(row["source"], "papers_we_love")
        self.assertEqual(row["date"], "2026-12-30")
        self.assertEqual(row["rank"], 1)
        self.assertIn((row["title"], row["url"]), PAPERS)

    def test_same_day_gives_the_same_paper(self):
        self.assertEqual(paper_row(DAY), paper_row(DAY))

    def test_every_paper_is_shown_once_before_any_repeats(self):
        rows = [paper_row(DAY + datetime.timedelta(days=n)) for n in range(len(PAPERS))]
        self.assertCountEqual([(row["title"], row["url"]) for row in rows], PAPERS)


class PaperListTest(unittest.TestCase):
    def test_nothing_repeats_within_a_month(self):
        self.assertGreaterEqual(len(PAPERS), 31)

    def test_links_are_https_and_nothing_is_listed_twice(self):
        titles = [title for title, _ in PAPERS]
        urls = [url for _, url in PAPERS]
        for url in urls:
            self.assertTrue(url.startswith("https://"), url)
        self.assertEqual(len(set(titles)), len(titles))
        self.assertEqual(len(set(urls)), len(urls))


if __name__ == "__main__":
    unittest.main()
