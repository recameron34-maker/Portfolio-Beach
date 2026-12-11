"""Team-owned, full-period position feeds into the shared CFO book."""
import csv
import io
import json
import re
from dataclasses import asdict, replace

from portfolio import AS_OF, BASE_BOOK, CLASSES, approved_rows, latest_team_batch as latest
from runs import ReviewError

TEAMS = {"bonds": "Public credit research", "private-credit": "Private credit surveillance",
         "abl": "Collateral operations", "clo": "CLO portfolio management",
         "cre": "Real estate surveillance", "pe": "Private equity"}
SCHEMA = """
CREATE TABLE IF NOT EXISTS team_batches (
 id INTEGER PRIMARY KEY, asset_class TEXT NOT NULL, period TEXT NOT NULL, state TEXT NOT NULL,
 positions TEXT NOT NULL, staged_by TEXT NOT NULL, staged_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 stage_note TEXT NOT NULL, cost_control INTEGER NOT NULL, value_control INTEGER NOT NULL,
 decided_by TEXT, decided_at TEXT, decision_note TEXT);
CREATE UNIQUE INDEX IF NOT EXISTS ix_team_pending ON team_batches(asset_class,period) WHERE state='Staged';
"""
COLUMNS = ["holding_id", "cost_usd", "fair_value_usd"]


def revision(db, key):
    return db.execute("SELECT COUNT(*)+COUNT(decided_at) FROM team_batches WHERE asset_class=? AND period=?", (key, AS_OF)).fetchone()[0]


def provenance(db, key):
    if key == "pe":
        row = db.execute("SELECT id,approved_by,approved_at FROM pe_batches WHERE approved_by IS NOT NULL ORDER BY id DESC LIMIT 1").fetchone()
        return dict(team=TEAMS[key], source="Dataverse PE extract", batch=row["id"], reviewer=row["approved_by"], at=row["approved_at"]) if row else None
    row = latest(db, key, approved=True)
    if row:
        return dict(team=TEAMS[key], source="Team position feed", batch=row["id"], reviewer=row["decided_by"], at=row["decided_at"])
    return dict(team=TEAMS[key], source="Synthetic close pack", batch=None, reviewer=None, at=None)


def template(db, key):
    out = io.StringIO(newline="")
    writer = csv.writer(out, lineterminator="\n")
    writer.writerow(COLUMNS)
    writer.writerows((p.id, p.cost, p.fair_value) for p in approved_rows(db, key))
    return out.getvalue()


def amount(value):
    if not re.fullmatch(r"[0-9]{1,12}", value or ""):
        raise ReviewError(400, "Use nonnegative whole USD amounts, with up to 12 digits and no separators.")
    return int(value)


def parse_rows(key, text):
    reader = csv.reader(io.StringIO(text.strip()), strict=True)
    expected = {p.id: p for p in BASE_BOOK if p.asset_class == key}
    data = {}
    try:
        if next(reader, []) != COLUMNS:
            raise ReviewError(400, "Use the three column names from the template.")
        for line in reader:
            if len(line) != 3 or line[0] not in expected or line[0] in data:
                raise ReviewError(400, "Each team holding must appear exactly once in its own feed.")
            data[line[0]] = replace(expected[line[0]], cost=amount(line[1]), fair_value=amount(line[2]))
    except csv.Error as error:
        raise ReviewError(400, "Cannot read this CSV. Check the columns and quotation marks.") from error
    if data.keys() != expected.keys():
        raise ReviewError(400, "Submit the complete September roster for this team.")
    return [data[ident] for ident in expected]


def act(db, key, user, fields):
    if key not in CLASSES or key == "pe":
        raise ReviewError(404, "This team uses a different intake.")
    action = fields.get("action")
    if action not in {"stage", "approve", "return"}:
        raise ReviewError(400, "Unknown feed decision.")
    if user["role"] != ("team-" + key if action == "stage" else "sponsor"):
        raise ReviewError(403, "Only the assigned team can stage and a sponsor can decide this feed.")
    note = fields.get("note", "").strip()
    if not 1 <= len(note) <= 800:
        raise ReviewError(400, "Enter a source or decision note of up to 800 characters.")
    with db:
        db.execute("BEGIN IMMEDIATE")
        if fields.get("revision") != str(revision(db, key)):
            raise ReviewError(409, "This feed changed. Review the latest version.")
        current = latest(db, key)
        if action == "stage":
            if current and current["state"] == "Staged":
                raise ReviewError(409, "There is already a feed awaiting sponsor review.")
            rows = parse_rows(key, fields.get("csv", ""))
            cost, value = amount(fields.get("cost_control")), amount(fields.get("value_control"))
            if (cost, value) != (sum(p.cost for p in rows), sum(p.fair_value for p in rows)):
                raise ReviewError(400, "The position amounts do not reconcile to the two supplied controls.")
            payload = json.dumps([asdict(p) for p in rows])
            previous = latest(db, key, approved=True)
            if previous and previous["positions"] == payload:
                raise ReviewError(409, "This exact roster and these amounts are already approved.")
            db.execute("""INSERT INTO team_batches(asset_class,period,state,positions,staged_by,stage_note,cost_control,value_control)
                       VALUES(?,?,'Staged',?,?,?,?,?)""", (key, AS_OF, payload, user["reviewer"], note, cost, value))
            return
        if not current or current["state"] != "Staged":
            raise ReviewError(409, "There is no staged feed to decide.")
        if user["reviewer"].strip().casefold() == current["staged_by"].strip().casefold():
            raise ReviewError(403, "A different reviewer must decide this feed.")
        db.execute("UPDATE team_batches SET state=?,decided_by=?,decided_at=CURRENT_TIMESTAMP,decision_note=? WHERE id=?",
                   ("Approved" if action == "approve" else "Returned", user["reviewer"], note, current["id"]))
