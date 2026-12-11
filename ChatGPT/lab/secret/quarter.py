"""Prepare, review and release a versioned September report from the approved book."""
import csv
import io
import json
from dataclasses import asdict

import feeds
import surveillance
from portfolio import AS_OF, CLASSES, holdings
from runs import ReviewError

SCHEMA = """
CREATE TABLE IF NOT EXISTS close_reports (
 id INTEGER PRIMARY KEY, period TEXT NOT NULL, state TEXT NOT NULL,
 snapshot TEXT NOT NULL, preparer TEXT NOT NULL, prepared_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 preparation_note TEXT NOT NULL, reviewer TEXT, reviewed_at TEXT, decision_note TEXT);
CREATE UNIQUE INDEX IF NOT EXISTS ix_close_open ON close_reports(period) WHERE state='Submitted';
CREATE UNIQUE INDEX IF NOT EXISTS ix_close_released ON close_reports(period) WHERE state='Released';
"""

# Separately specified September controller's trial balance: count, carrying cost and closing FV.
CONTROL = {
    "bonds": (2, 13000000, 12940000), "private-credit": (1, 8000000, 7840000),
    "abl": (1, 4500000, 4455000), "clo": (1, 5000000, 4900000),
    "cre": (1, 7000000, 6865000), "pe": (3, 26000000, 28800000),
}


def revision(db):
    return db.execute("SELECT COUNT(*) + COUNT(reviewed_at) FROM close_reports WHERE period=?", (AS_OF,)).fetchone()[0]


def report(db, role):
    sql = "SELECT * FROM close_reports WHERE period=?"
    if role == "cfo":
        sql += " AND state='Released'"
    return db.execute(sql + " ORDER BY id DESC LIMIT 1", (AS_OF,)).fetchone()


def close_data(db):
    book = holdings(db)
    checks, allocation, blockers = [], [], []
    for key, label in CLASSES.items():
        rows = [p for p in book if p.asset_class == key]
        values = (len(rows), sum(p.cost for p in rows), sum(p.fair_value for p in rows))
        allocation.append(dict(label=label, count=values[0], cost=values[1], fair_value=values[2]))
        if key != "pe":
            current = feeds.latest(db, key)
            if current and current["state"] == "Staged":
                blockers.append(f"{label} has a staged team submission awaiting a decision.")
        if values != CONTROL[key]:
            blockers.append(f"{label} must reconcile to the September controller’s close schedule.")
    if db.execute("SELECT 1 FROM pe_batches WHERE approved_by IS NULL AND cancelled=0 LIMIT 1").fetchone():
        blockers.append("Private equity has a staged extract awaiting a decision.")
    for key in surveillance.CASES:
        row = surveillance.latest(db, key)
        if row["state"] != "Confirmed":
            blockers.append(f"{key} · {surveillance.CASES[key]['title']} · {row['state']}")
        else:
            checks.append(dict(holding=key, actor=row["actor"], at=row["at"], note=row["note"],
                               evidence=json.loads(row["evidence"])))
    pe = db.execute("SELECT id,approved_by,approved_at FROM pe_batches WHERE approved_by IS NOT NULL ORDER BY id DESC LIMIT 1").fetchone()
    snapshot = dict(period=AS_OF, currency="USD", positions=[dict(asdict(p), class_label=CLASSES[p.asset_class]) for p in book], allocation=allocation,
                    fair_value=sum(p.fair_value for p in book), cost=sum(p.cost for p in book), checks=checks,
                    sources={k: feeds.provenance(db, k) for k in CLASSES},
                    pe_approval=dict(pe) if pe else None)
    return snapshot, blockers


def act(db, user, fields):
    action = fields.get("action")
    if action not in {"submit", "return", "release"}:
        raise ReviewError(400, "Unknown reporting action.")
    if user["role"] != ("reporting" if action == "submit" else "sponsor"):
        raise ReviewError(403, "This action belongs to the preparer or the assigned sponsor.")
    note = fields.get("note", "").strip()
    if not 1 <= len(note) <= 1000:
        raise ReviewError(400, "Enter a note of up to 1,000 characters.")
    with db:
        db.execute("BEGIN IMMEDIATE")
        if fields.get("revision") != str(revision(db)):
            raise ReviewError(409, "The report changed. Review the current version.")
        last = report(db, user["role"])
        if action == "submit":
            if last and last["state"] != "Returned":
                raise ReviewError(409, "This quarter already has a submitted or released report.")
            data, blockers = close_data(db)
            if blockers:
                raise ReviewError(409, blockers[0])
            db.execute("""INSERT INTO close_reports(period,state,snapshot,preparer,preparation_note)
                       VALUES(?,'Submitted',?,?,?)""", (AS_OF, json.dumps(data), user["reviewer"], note))
            return
        if not last or last["state"] != "Submitted":
            raise ReviewError(409, "There is no submitted report to review.")
        if last["preparer"].strip().casefold() == user["reviewer"].strip().casefold():
            raise ReviewError(403, "A different reviewer must decide this report.")
        if action == "release":
            data, blockers = close_data(db)
            if blockers or data != json.loads(last["snapshot"]):
                raise ReviewError(409, "Source records changed. Return this version for reconciliation.")
        db.execute("""UPDATE close_reports SET state=?, reviewer=?, reviewed_at=CURRENT_TIMESTAMP, decision_note=?
                   WHERE id=?""", ("Released" if action == "release" else "Returned", user["reviewer"], note, last["id"]))


def positions_csv(row):
    data = json.loads(row["snapshot"])
    stream = io.StringIO(newline="")
    out = csv.writer(stream)
    out.writerow(("Report version", "Reporting date", "Currency", "Holding ID", "Holding", "Vehicle", "Asset class",
                  "Cost (USD)", "Fair value (USD)", "Valuation source", "Contributing team", "Feed", "Feed version"))
    for p in data["positions"]:
        origin = data["sources"][p["asset_class"]]
        out.writerow((row["id"], data["period"], data["currency"], p["id"], p["name"], p["vehicle"],
                      p["class_label"], p["cost"], p["fair_value"], p["source"], origin["team"],
                      origin["source"], origin["batch"] or "Baseline"))
    return stream.getvalue()
