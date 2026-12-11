import http.client
import sqlite3
import tempfile
import threading
import unittest
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
from pathlib import Path
from urllib.parse import urlencode

import lab
from pilots import credit_claims, pilot_items, trade_breaks, trade_explanation


class PilotTest(unittest.TestCase):
    def test_known_answers(self):
        claims = {c["id"]: (c["old"], c["new"]) for c in credit_claims()}
        self.assertEqual(claims, {"revenue": ("84", "90"), "debt": ("98", "105"), "margin": ("16.7", "13.3")})
        self.assertEqual(trade_breaks(), {
            "LB-1042": ["Quantity mismatch"], "LB-1043": ["Price mismatch"],
            "LB-1044": ["Missing from custody"], "LB-1045": ["Missing from book"],
        })

    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.path = Path(tmp.name) / "lab.db"
        lab.initialize(self.path)
        server = lab.ThreadingHTTPServer(("127.0.0.1", 0), lab.Handler)
        server.db_path = self.path
        self.port = server.server_port
        threading.Thread(target=server.serve_forever, daemon=True).start()
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)

    def call(self, path, fields=None, cookie="", origin=None):
        headers = {"Cookie": cookie}
        if fields is not None:
            headers.update({"Content-Type": "application/x-www-form-urlencoded",
                            "Origin": origin or f"http://127.0.0.1:{self.port}"})
        with closing(http.client.HTTPConnection("127.0.0.1", self.port)) as conn:
            conn.request("POST" if fields is not None else "GET", path,
                         None if fields is None else urlencode(fields), headers)
            response = conn.getresponse()
            return response.status, response.headers, response.read().decode()

    def sign_in(self, role):
        with closing(lab.database(self.path)) as db:
            token = lab.issue(db, f"Synthetic {role} reviewer", role)
        fields = {"invite": token}
        status, headers, _ = self.call("/secret/login", fields)
        self.assertEqual(status, 303)
        self.assertEqual(self.call("/secret/login", fields)[0], 401)
        return headers["Set-Cookie"].split(";")[0]

    def test_scope_and_gate(self):
        self.assertEqual(self.call("/")[0], 404)
        for path in ("", "/trades", "/sources/q2", "/sources/book", "/audit"):
            status, headers, body = self.call("/secret" + path)
            self.assertEqual(status, 401)
            self.assertEqual(headers["Cache-Control"], "no-store")
            self.assertNotIn("North Inlet", body)
        self.assertEqual(self.call("/secret/login", {"invite": "invalid"})[0], 401)

    def test_review_and_audit(self):
        credit, ops = self.sign_in("credit"), self.sign_in("operations")
        self.assertIn("Q3 earnings release", self.call("/secret/sources/q3", cookie=credit)[2])
        fields = {"item": "LB-1042", "decision": "Confirm break", "note": "Verified 200-share difference."}
        self.assertEqual(self.call("/secret/review", fields, credit)[0], 403)
        self.assertEqual(self.call("/secret/review", fields, ops, "https://unrelated.invalid")[0], 403)
        self.assertEqual(self.call("/secret/review", dict(fields, note=" "), ops)[0], 400)
        self.assertEqual(self.call("/secret/review", fields, ops)[0], 303)
        self.assertEqual(self.call("/secret/review", fields, ops)[0], 409)
        claim = {"item": "margin", "decision": "Verify claim", "note": "Checked both quarterly filings."}
        self.assertEqual(self.call("/secret/review", claim, credit)[0], 303)
        audit = self.call("/secret/audit", cookie=ops)[2]
        for expected in ("Synthetic operations reviewer", fields["note"], claim["note"]):
            self.assertIn(expected, audit)
        self.assertEqual(self.call("/secret/logout", {}, ops)[0], 303)
        self.assertEqual(self.call("/secret/audit", cookie=ops)[0], 401)

    def record_items(self, pilot, cookie, exceptions=None):
        default = "Verify claim" if pilot == "credit" else "Confirm break"
        for item in pilot_items(pilot):
            fields = {"item": item, "decision": (exceptions or {}).get(item, default),
                      "note": "Compared the two synthetic records."}
            self.assertEqual(self.call("/secret/review", fields, cookie)[0], 303)

    def test_trade_evidence(self):
        ops = self.sign_in("operations")
        body = self.call("/secret/trades", cookie=ops)[2]
        self.assertIn("200 more shares", body)
        self.assertIn("$0.25 above custody", body)
        self.assertIn("/secret/sources/book#LB-1042", body)
        self.assertIn('id="LB-1042"', self.call("/secret/sources/book", cookie=ops)[2])
        self.assertEqual(trade_explanation("LB-1041"), "")

    def test_credit_closeout(self):
        credit, ops = self.sign_in("credit"), self.sign_in("operations")
        start, finish = "/secret/run/start", "/secret/run/finish"
        fields = {"pilot": "credit", "development": "maturity", "note": "Reconciled all lines.",
                  "manual": "240", "copilot": "180"}
        self.assertEqual(self.call(start, fields)[0], 401)
        self.assertEqual(self.call(start, fields, ops)[0], 403)
        self.assertEqual(self.call(start, fields, credit)[0], 303)
        with closing(lab.database(self.path)) as db, db:
            db.execute("UPDATE pilot_runs SET started_at=started_at-65")
            started = db.execute("SELECT started_at FROM pilot_runs").fetchone()[0]
        self.assertEqual(self.call(start, fields, credit)[0], 303)
        self.assertEqual(self.call(finish, fields, credit)[0], 409)
        self.record_items("credit", credit)
        self.assertEqual(self.call(finish, fields, ops)[0], 403)
        for bad in [dict(manual="-1"), dict(copilot="1.5"), dict(development=""),
                    dict(note=" "), dict(manual="604801")]:
            self.assertEqual(self.call(finish, fields | bad, credit)[0], 400)
        with ThreadPoolExecutor(max_workers=2) as pool:
            results = list(pool.map(lambda _: self.call(finish, fields, credit)[0], range(2)))
        self.assertEqual(sorted(results), [303, 409])
        with closing(lab.database(self.path)) as db:
            row = db.execute("SELECT * FROM pilot_runs").fetchone()
            self.assertEqual(row["started_at"], started)
            self.assertEqual(row["finished_by"], "Synthetic credit reviewer")
            self.assertEqual(row["manual_seconds"], 240)
        lab.initialize(self.path)
        body = self.call("/secret/audit", cookie=ops)[2]
        for expected in ["Verified with source addendum", "Q3 financing update", "3 verified claims",
                         "0 flagged", "4m 00s", "Lab took", "Reconciled all lines."]:
            self.assertIn(expected, body)

    def test_untimed_credit_and_incorrect_finding(self):
        credit = self.sign_in("credit")
        self.record_items("credit", credit, {"debt": "Flag for revision"})
        fields = {"pilot": "credit", "development": "none", "note": "Disputed one claim."}
        self.assertEqual(self.call("/secret/run/start", fields, credit)[0], 409)
        self.assertEqual(self.call("/secret/run/finish", fields, credit)[0], 303)
        body = self.call("/secret/credit", cookie=credit)[2]
        for expected in ["Brief needs revision", "Missed the seeded maturity extension",
                         "1 flagged for revision", "Unmeasured"]:
            self.assertIn(expected, body)

    def test_operations_closeout(self):
        ops = self.sign_in("operations")
        self.record_items("trades", ops, {"LB-1044": "Dismiss false flag"})
        fields = {"pilot": "trades", "note": "Missed the one-sided trade."}
        self.assertEqual(self.call("/secret/run/finish", fields, ops)[0], 303)
        body = self.call("/secret/audit", cookie=ops)[2]
        self.assertIn("Matcher found 4 of 4 seeded breaks", body)
        self.assertIn("Reconciliation needs investigation", body)
        self.assertIn("<td>Seeded breaks left unconfirmed</td><td>LB-1044</td>", body)
        self.assertIn("<td>Unexpected flags</td><td>None</td>", body)

    def test_revocation_and_access_events(self):
        session = self.sign_in("credit")
        reviewer = "Synthetic credit reviewer"
        with closing(lab.database(self.path)) as db:
            outstanding = lab.issue(db, reviewer, "credit")
            lab.revoke(db, reviewer)
        self.assertEqual(self.call("/secret/sources/q3", cookie=session)[0], 401)
        self.assertEqual(self.call("/secret/login", {"invite": outstanding})[0], 401)
        with closing(lab.database(self.path)) as db:
            events = [r["event"] for r in db.execute("SELECT event FROM access_events ORDER BY id")]
        self.assertEqual(events[-3:], ["Revoked access", "Denied anonymous request", "Rejected invitation"])

    def test_onboarding_handoffs(self):
        owner = self.sign_in("credit")
        sponsor = self.sign_in("sponsor")
        route = "/secret/onboarding"
        fields = {"pilot": "credit", "use_case": "Compare reports", "measure": "Reconcile figures",
                  "action": "submit", "revision": "0", "orientation": "yes"}
        self.assertIn("Pilot onboarding", self.call("/secret", cookie=owner)[2])
        self.assertEqual(self.call(route, fields, sponsor)[0], 403)
        self.assertEqual(self.call(route, fields | {"orientation": ""}, owner)[0], 400)
        self.assertEqual(self.call(route, fields, owner)[0], 303)

        def revision():
            with closing(lab.database(self.path)) as db:
                return str(db.execute("SELECT MAX(id) FROM onboarding_events").fetchone()[0])

        decision = {"pilot": "credit", "action": "return", "note": "Specify the review period.", "revision": revision()}
        self.assertEqual(self.call(route, decision, owner)[0], 403)
        self.assertEqual(self.call(route, decision, sponsor)[0], 303)
        self.assertIn("Changes requested", self.call(route, cookie=owner)[2])
        self.assertEqual(self.call(route, fields, owner)[0], 409)
        updated = fields | {"revision": revision(), "measure": "Reconcile Q3 figures"}
        self.assertEqual(self.call(route, updated, owner)[0], 303)
        approval = decision | {"revision": revision(), "action": "approve", "note": "Ready for review."}
        with ThreadPoolExecutor(max_workers=2) as pool:
            responses = list(pool.map(lambda _: self.call(route, approval, sponsor)[0], range(2)))
        self.assertEqual(sorted(responses), [303, 409])
        self.assertIn("Start the pilot", self.call(route, cookie=owner)[2])
        trades = self.call(route + "?pilot=trades", cookie=sponsor)[2]
        self.assertIn("Define the pilot scope", trades)
        self.assertNotIn("Reconcile Q3 figures", trades)

    def test_pe_portal_to_cfo(self):
        import portal
        ops, sponsor, cfo = (self.sign_in(r) for r in ("operations", "sponsor", "cfo"))
        route = "/secret/pe-portal"

        def act(action, service="dataverse", cookie=ops, **extra):
            with closing(lab.database(self.path)) as db:
                version = str(portal.revision(db))
            return self.call(route, {"revision": version, "action": action, "service": service} | extra, cookie)[0]

        def book(query=""):
            return self.call("/secret/positions" + query, cookie=cfo)

        self.assertEqual(self.call(route, cookie=cfo)[0], 403)
        self.assertEqual(self.call("/secret/positions", cookie=ops)[0], 403)
        self.assertEqual(self.call("/secret/positions?holding=FI-11")[0], 401)
        self.assertEqual(book("?holding=PE-101")[0], 404)
        self.assertIn("$37,000,000", book()[2])
        self.assertIn("5 of 6", book()[2])
        self.assertEqual(act("stage"), 409)
        self.assertEqual(act("enable"), 303)
        for fault in ("drift", "missing", "denied"):
            self.assertEqual(act("test", scenario=fault), 303)
            self.assertEqual(act("stage"), 409)
        self.assertEqual(act("test"), 303)
        self.assertEqual(act("stage"), 303)
        self.assertEqual(act("approve"), 403)
        self.assertEqual(act("handoff"), 409)
        self.assertEqual(act("disable"), 303)
        self.assertEqual(act("approve", cookie=sponsor), 409)
        self.assertEqual(act("enable"), 303)
        self.assertEqual(act("test"), 303)
        self.assertEqual(act("stage"), 303)
        self.assertEqual(act("enable", "powerapps"), 303)
        self.assertEqual(act("test", "powerapps", scenario="denied"), 303)
        self.assertEqual(act("handoff"), 409)
        self.assertEqual(act("test", "powerapps"), 303)
        self.assertEqual(act("handoff"), 303)
        self.assertEqual(act("handoff"), 409)
        self.assertEqual(book("?holding=PE-101")[0], 404)
        self.assertEqual(act("approve", cookie=sponsor), 303)
        self.assertEqual(act("approve", cookie=sponsor), 409)
        self.assertEqual(act("stage"), 409)
        self.assertEqual(act("disable"), 303)
        lab.initialize(self.path)
        body = book()[2]
        self.assertIn("$65,800,000", body)
        self.assertIn("6 of 6", body)
        self.assertIn("lab_fairvalueusd", book("?holding=PE-101")[2])
        self.assertIn("Synthetic sponsor reviewer", book("?holding=PE-101")[2])
        self.assertNotIn("North Inlet senior notes", book("?class=pe")[2])
        self.assertEqual(book("?class=unknown")[0], 404)

    def test_portal_currency_period_duplicates_and_controls(self):
        import json
        from mcp_fixture import FIXTURE
        from portfolio import map_extract
        raw = json.loads(FIXTURE.read_text())
        self.assertEqual(len(map_extract(raw)), 3)
        for change in ({"currency":"EUR"}, {"as_of":"2026-06-30"}, {"records":raw["records"][:2]},
                       {"records":[raw["records"][0]]*3}):
            with self.assertRaises(ValueError):
                map_extract(raw | change)

    def test_team_boundaries_and_reporting_download(self):
        bonds = self.sign_in("team-bonds")
        pe = self.sign_in("team-pe")
        credit = self.sign_in("team-private-credit")
        preparer = self.sign_in("reporting")
        cfo = self.sign_in("cfo")
        sponsor = self.sign_in("sponsor")
        for route in ("/teams", "/teams/cre", "/surveillance?case=PC-08", "/reports", "/reports/positions.csv"):
            self.assertEqual(self.call("/secret" + route)[0], 401)
        self.assertNotIn("Collateral operations", self.call("/secret/teams", cookie=bonds)[2])
        self.assertEqual(self.call("/secret/teams/cre", cookie=bonds)[0], 403)
        self.assertEqual(self.call("/secret/pe-portal", cookie=bonds)[0], 403)
        self.assertEqual(self.call("/secret/pe-portal", cookie=pe)[0], 200)
        self.assertEqual(self.call("/secret/surveillance?case=PC-08", cookie=credit)[0], 200)
        self.assertEqual(self.call("/secret/surveillance?case=CL-02", cookie=credit)[0], 403)
        self.assertEqual(self.call("/secret/positions", cookie=preparer)[0], 403)
        self.assertEqual(self.call("/secret/reports/positions.csv", cookie=bonds)[0], 403)
        self.assertEqual(self.call("/secret/reports/positions.csv", cookie=cfo)[0], 404)
        self.assertEqual(self.call("/secret/reports", {"action": "submit"}, cfo)[0], 403)
        path = "/secret/teams/bonds"
        fields = dict(action="stage", revision="0", csv="holding_id,cost_usd,fair_value_usd\nFI-11,10000000,9850000\nFI-14,3000000,3090000",
                      note="Synthetic source remark.", cost_control="13000000", value_control="12940000")
        self.assertEqual(self.call(path, fields, cfo)[0], 403)
        self.assertEqual(self.call(path, dict(fields, value_control="0"), bonds)[0], 400)
        self.assertEqual(self.call(path, fields, bonds)[0], 303)
        self.assertNotIn(fields["note"], self.call(path, cookie=cfo)[2])
        self.assertNotIn("Staged feed", self.call(path, cookie=cfo)[2])
        decision = dict(action="approve", revision="1", note="Checked both notes.")
        with ThreadPoolExecutor(max_workers=2) as pool:
            results = list(pool.map(lambda _: self.call(path, decision, sponsor)[0], range(2)))
        self.assertEqual(sorted(results), [303, 409])
        self.assertIn("Team position feed #1", self.call(path, cookie=cfo)[2])

    def test_expiry(self):
        with closing(lab.database(self.path)) as db, db:
            expired = lab.issue(db, "Synthetic reviewer", "operations")
            db.execute("UPDATE invites SET expires=0")
        self.assertEqual(self.call("/secret/login", {"invite": expired})[0], 401)
        active = self.sign_in("operations")
        with closing(lab.database(self.path)) as db, db:
            db.execute("UPDATE sessions SET expires=0")
        self.assertEqual(self.call("/secret/trades", cookie=active)[0], 401)

    def test_migrate_existing_review_database(self):
        path = self.path.with_name("legacy.sqlite")
        with closing(sqlite3.connect(path)) as db, db:
            db.execute("""CREATE TABLE reviews (item TEXT PRIMARY KEY, reviewer TEXT NOT NULL,
                        decision TEXT NOT NULL, note TEXT NOT NULL, at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)""")
            db.execute("INSERT INTO reviews(item,reviewer,decision,note) VALUES('debt','Reviewer A','Verify claim','Checked')")
        lab.initialize(path)
        with closing(lab.database(path)) as db:
            self.assertEqual(db.execute("SELECT note FROM reviews").fetchone()["note"], "Checked")
            self.assertEqual(db.execute("SELECT COUNT(*) FROM pilot_runs").fetchone()[0], 0)


if __name__ == "__main__":
    unittest.main()
