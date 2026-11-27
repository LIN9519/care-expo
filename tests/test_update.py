import datetime as dt
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "scripts"))
import update as u  # noqa: E402


class ExtractRanges(unittest.TestCase):
    def check(self, text, expected):
        self.assertIn(expected, u.extract_ranges(text), text)

    def test_formats(self):
        self.check("日期：2027/5/13(四) - 5/16(日)", ("2027-05-13", "2027-05-16"))
        self.check("展期 2026.12.03(四) ~ 12.06(日)", ("2026-12-03", "2026-12-06"))
        self.check("2026年12月3日至6日於南港", ("2026-12-03", "2026-12-06"))
        self.check("2027 年 3 月 16 日至 3 月 19 日", ("2027-03-16", "2027-03-19"))
        self.check("16 to 19 November 2026", ("2026-11-16", "2026-11-19"))
        self.check("15.–18. September 2027", ("2027-09-15", "2027-09-18"))
        self.check("April 5-8, 2027 in Chicago", ("2027-04-05", "2027-04-08"))
        self.check("January 22–24, 2027", ("2027-01-22", "2027-01-24"))
        self.check("15.09.-18.09.2027", ("2027-09-15", "2027-09-18"))
        self.check("30 March – 2 April 2027", ("2027-03-30", "2027-04-02"))

    def test_rejects_long_or_invalid(self):
        self.assertEqual(u.extract_ranges("2027/1/1 - 2027/12/31"), [])
        self.assertEqual(u.extract_ranges("2027/2/30 - 3/2"), [])


class CheckEvent(unittest.TestCase):
    today = dt.date(2026, 11, 27)

    def ev(self, **kw):
        base = {"id": "x-2027", "name": "X 2027", "url": "https://a.example/", "sources": [],
                "start": "2027-05-13", "end": "2027-05-16", "verification": "tbc", "series": "x"}
        base.update(kw)
        return base

    def test_match_upgrades_to_official(self):
        e = self.ev()
        u.check_event(e, self.today, fetcher=lambda url: (200, "<p>2027/5/13 - 5/16</p>"))
        self.assertEqual(e["verification"], "official")

    def test_mismatch_flags_change(self):
        e = self.ev(verification="official")
        r = u.check_event(e, self.today, fetcher=lambda url: (200, "<p>2027/5/20 - 5/23</p>"))
        self.assertEqual(r["result"], "mismatch")
        self.assertEqual(e["verification"], "changed")
        self.assertEqual(e["start"], "2027-05-13")  # 原資料保留，交由網頁顯示警示

    def test_tba_autofill_only_when_unambiguous(self):
        e = self.ev(start=None, end=None, verification="tba")
        u.check_event(e, self.today, fetcher=lambda url: (200, "Last year 2026/6/25 - 6/27. Next: 2027/6/24 - 6/26"))
        self.assertEqual((e["start"], e["verification"]), ("2027-06-24", "auto"))
        e2 = self.ev(start=None, end=None, verification="tba")
        u.check_event(e2, self.today, fetcher=lambda url: (200, "2027/6/24 - 6/26 and 2027/9/1 - 9/3"))
        self.assertIsNone(e2["start"])

    def test_unreachable_site_changes_nothing(self):
        e = self.ev(verification="official")
        r = u.check_event(e, self.today, fetcher=lambda url: (0, ""))
        self.assertEqual((r["result"], e["verification"]), ("not_found", "official"))


class RollSeries(unittest.TestCase):
    def test_creates_next_edition(self):
        evs = [{"id": "medica-2026", "name": "MEDICA 2026", "name_en": "MEDICA 2026", "series": "medica",
                "start": "2026-11-16", "end": "2026-11-19", "url": "u", "verification": "official"}]
        added = u.roll_series(evs, dt.date(2026, 11, 27))
        self.assertEqual(added[0]["id"], "medica-2027")
        self.assertIsNone(added[0]["start"])
        self.assertEqual(added[0]["verification"], "tba")
        self.assertEqual(u.roll_series(evs, dt.date(2026, 11, 28)), [])  # 不重複建立


if __name__ == "__main__":
    unittest.main()
