import datetime
import json
import os
import unittest
from pathlib import Path
from unittest import mock

import reading

PRIMER = "https://github.com/donnemartin/system-design-primer"
DATA = Path(__file__).parent / "data"


def load(name):
    return json.loads((DATA / name).read_text(encoding="utf-8"))


class EntryForDateTest(unittest.TestCase):
    def test_consecutive_days_take_consecutive_entries_and_wrap(self):
        entries = load("system-design-primer.json")
        start = datetime.date(2026, 12, 30)
        picked = [
            entries.index(reading.entry_for_date(entries, start + datetime.timedelta(days=n)))
            for n in range(len(entries) + 1)
        ]

        for today, tomorrow in zip(picked, picked[1:]):
            self.assertEqual(tomorrow, 0 if today == len(entries) - 1 else today + 1)
        self.assertEqual(picked[-1], picked[0])


class ToRowTest(unittest.TestCase):
    def test_row_for_one_topic(self):
        entry = {"title": "CAP theorem", "url": f"{PRIMER}#cap-theorem"}

        self.assertEqual(
            reading.to_row(entry, datetime.date(2026, 12, 30)),
            {
                "source": "system_design",
                "url": f"{PRIMER}#cap-theorem",
                "title": "CAP theorem",
                "date": "2026-12-30",
                "rank": 1,
            },
        )


class MainTest(unittest.TestCase):
    def test_second_run_on_a_utc_day_repeats_the_same_upsert(self):
        env = {"SUPABASE_URL": "https://db.test", "SUPABASE_SERVICE_KEY": "key"}
        with (
            mock.patch("dotenv.load_dotenv"),
            mock.patch.dict(os.environ, env),
            mock.patch("supabase.create_client") as create_client,
            mock.patch("reading.datetime", wraps=datetime) as clock,
            mock.patch("builtins.print"),
        ):
            clock.UTC = datetime.UTC
            clock.datetime.now.side_effect = [
                datetime.datetime(2026, 12, 30, hour, 5, tzinfo=datetime.UTC) for hour in (0, 23)
            ]
            reading.main()
            reading.main()

        clock.datetime.now.assert_called_with(datetime.UTC)
        create_client.return_value.table.assert_called_with("content_items")
        first, second = create_client.return_value.table.return_value.upsert.call_args_list
        self.assertEqual(first, second)
        self.assertEqual(first.args[0]["date"], "2026-12-30")
        self.assertEqual(
            first.kwargs, {"on_conflict": "source,date,rank", "ignore_duplicates": True}
        )


class PrimerListTest(unittest.TestCase):
    def test_at_least_30_topics_each_linking_to_its_own_primer_section(self):
        urls = [entry["url"] for entry in load("system-design-primer.json")]
        sections = {f"{PRIMER}#{anchor}" for anchor in load("system-design-primer-anchors.json")}

        self.assertGreaterEqual(len(urls), 30)
        self.assertEqual(len(set(urls)), len(urls))
        self.assertEqual([url for url in urls if url not in sections], [])


if __name__ == "__main__":
    unittest.main()
