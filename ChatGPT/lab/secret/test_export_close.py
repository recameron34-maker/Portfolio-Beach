"""Keep the public sample used by the private Worker aligned with the offline Lab."""
import json
import unittest
from decimal import Decimal

from export_close import HERE, close_fixture
from pilots import EXPECTED_BREAKS


class HostedSampleTest(unittest.TestCase):
    def test_close_matches_local_schedules_and_surveillance(self):
        snapshot = json.loads((HERE.parents[1] / "hosting" / "close.json").read_text())
        self.assertEqual(snapshot, json.loads(json.dumps(close_fixture(), default=str)))
        teams = {team["key"] for team in snapshot["teams"]}
        ids = {row["id"] for row in snapshot["positions"]}
        self.assertEqual(len(ids), len(snapshot["positions"]))
        self.assertEqual(teams, {row["asset_class"] for row in snapshot["positions"]})
        self.assertTrue(all(check["id"] in ids for check in snapshot["checks"]))
        for check in snapshot["checks"]:
            self.assertTrue(Decimal(check["value"]).is_finite())

    def test_hosted_trade_findings_match_the_independent_key(self):
        pilots = close_fixture()["pilots"]
        self.assertEqual(pilots["breaks"], EXPECTED_BREAKS)
        all_trades = pilots["trades"].keys() | pilots["custody"].keys()
        self.assertEqual(all_trades - pilots["breaks"].keys(), {"LB-1041"})
        self.assertEqual(pilots["trades"]["LB-1041"], pilots["custody"]["LB-1041"])
