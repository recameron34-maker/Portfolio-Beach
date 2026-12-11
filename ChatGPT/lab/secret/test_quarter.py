import csv
import io
import json
import tempfile
import unittest
from contextlib import closing
from pathlib import Path

import lab
import feeds
import portal
import quarter
import surveillance as sv
from runs import ReviewError


class QuarterTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.path = Path(tmp.name) / "lab.sqlite"
        lab.initialize(self.path)
        self.db = self.enterContext(closing(lab.database(self.path)))

    def review(self, key, action="confirm", answer=None):
        case = sv.CASES[key]
        sv.record(self.db, {"role": case["role"], "reviewer": "Reviewer A"},
                  dict(case=key, action=action, answer=answer or str(sv.calculate(key).value),
                       note="Checked the signed record.", revision=str(sv.latest(self.db, key)["id"])))

    def test_calculations_and_missing_ratings(self):
        self.assertEqual(str(sv.calculate("PC-08").value), "4.20")
        self.assertEqual(sv.calculate("AB-03").value, -500000)
        self.assertEqual(sv.calculate("CL-02").value, 8)
        self.assertIn("unrated", sv.calculate("CL-02").detail)
        self.assertEqual(sv.calculate("RE-07").value, -6)
        self.assertIn("9,000", sv.calculate("RE-07").detail)

    def test_review_rework_and_history(self):
        self.review("PC-08", "query")
        self.assertEqual(sv.latest(self.db, "PC-08")["state"], "Query open")
        for invalid in ("4.19", "NaN", "Infinity", "1e999999", "4.2x"):
            with self.assertRaises(ReviewError):
                self.review("PC-08", answer=invalid)
        self.review("PC-08", answer="4.2")
        with self.assertRaises(ReviewError):
            self.review("PC-08")
        self.assertEqual(self.db.execute("SELECT count(*) FROM surveillance_events").fetchone()[0], 2)

    def workflow(self, action, actor, role, note="Checked the September close.", revision=None):
        return quarter.act(self.db, {"role": role, "reviewer": actor}, dict(action=action, note=note,
                           revision=str(quarter.revision(self.db) if revision is None else revision)))

    def test_team_feed_isolated_until_accepted_and_replaced_once(self):
        key = "bonds"
        owner = dict(role="team-bonds", reviewer="Bond team")
        sponsor = dict(role="sponsor", reviewer="Sponsor")
        def send(action, user, rev=None, **updates):
            fields = dict(action=action, revision=str(feeds.revision(self.db, key) if rev is None else rev),
                          csv=feeds.template(self.db, key), note="September marks checked.",
                          cost_control="13000000", value_control="12940000")
            feeds.act(self.db, key, user, fields | updates)
        def value():
            return sum(p.fair_value for p in quarter.holdings(self.db) if p.asset_class == key)
        raw = feeds.template(self.db, key)
        for bad in (raw + raw, raw.replace("FI-11", "PC-08"), raw.replace("9850000", "12.8")):
            with self.assertRaises(ReviewError):
                send("stage", owner, csv=bad)
        with self.assertRaises(ReviewError):
            send("stage", dict(role="team-cre", reviewer="Other team"))
        revised = raw.replace("9850000", "9860000")
        send("stage", owner, csv=revised, value_control="12950000")
        self.assertEqual(value(), 12940000)
        with self.assertRaises(ReviewError):
            send("approve", dict(role="sponsor", reviewer="Bond team"))
        send("return", sponsor)
        send("stage", owner, csv=revised, value_control="12950000")
        with self.assertRaises(ReviewError):
            send("approve", sponsor, rev=0)
        send("approve", sponsor)
        self.assertEqual(value(), 12950000)
        self.assertEqual(len(quarter.holdings(self.db)), 6)
        self.assertTrue(any("Public fixed income" in x for x in quarter.close_data(self.db)[1]))
        with self.assertRaises(ReviewError):
            send("stage", owner, csv=revised, value_control="12950000")
        send("stage", owner, csv=raw)
        send("approve", sponsor)
        self.assertEqual(value(), 12940000)

    def test_snapshot_release_and_revision_control(self):
        with self.assertRaises(ReviewError):
            self.workflow("submit", "Reporting A", "reporting")
        for key in sv.CASES:
            self.review(key)
        for action in ("enable", "test", "stage", "approve"):
            role = "sponsor" if action == "approve" else "operations"
            portal.act(self.db, dict(role=role, reviewer=role), dict(action=action, revision=str(portal.revision(self.db))))
        self.workflow("submit", "Reporting A", "reporting")
        with self.assertRaises(ReviewError):
            self.workflow("release", "Reporting A", "sponsor")
        with self.assertRaises(ReviewError):
            self.workflow("release", "Sponsor B", "sponsor", revision=0)
        self.workflow("return", "Sponsor B", "sponsor", "Explain the open rating on the CLO.")
        self.assertIsNone(quarter.report(self.db, "cfo"))
        self.workflow("submit", "Reporting A", "reporting", "Unrated pool balance is disclosed.")
        self.workflow("release", "Sponsor B", "sponsor")
        released = quarter.report(self.db, "cfo")
        snapshot = json.loads(released["snapshot"])
        self.assertEqual((snapshot["cost"], snapshot["fair_value"]), (63500000, 65800000))
        self.assertEqual(len(snapshot["checks"]), 4)
        self.assertEqual(len(snapshot["positions"]), 9)
        self.assertEqual(released["id"], 2)
        with self.assertRaises(ReviewError):
            self.workflow("release", "Sponsor B", "sponsor")
        with self.db:
            self.db.execute("DELETE FROM pe_batches")
        lab.initialize(self.path)
        loaded = quarter.report(self.db, "cfo")
        self.assertEqual(released["snapshot"], loaded["snapshot"])
        rows = list(csv.DictReader(io.StringIO(quarter.positions_csv(loaded))))
        self.assertEqual(len(rows), 9)
        self.assertEqual(sum(int(r["Fair value (USD)"]) for r in rows), 65800000)
        self.assertTrue(all(r["Valuation source"] and r["Reporting date"] == "2026-09-30" for r in rows))
