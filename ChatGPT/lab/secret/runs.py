"""Persistent closeout of a single seeded exercise per pilot and database."""
import json
import time
from dataclasses import dataclass

from pilots import DEVELOPMENTS, assessment, pilot_items


@dataclass
class ReviewError(Exception):
    status: int
    message: str


def baseline_seconds(fields, field):
    value = fields.get(field, "").strip()
    if not value:
        return None
    if not value.isascii() or not value.isdigit() or len(value) > 6 or not 1 <= int(value) <= 604800:
        raise ReviewError(400, "Enter a measured duration between 1 and 604800 seconds, or leave it blank.")
    return int(value)


def update(db, pilot, action, reviewer, fields):
    """Serialize changes against item decisions and other reviewer sessions."""
    with db:
        db.execute("BEGIN IMMEDIATE")
        now = int(time.time())
        items = pilot_items(pilot)
        records = {row["item"]: row for row in db.execute("SELECT * FROM reviews") if row["item"] in items}
        row = db.execute("SELECT * FROM pilot_runs WHERE pilot=?", (pilot,)).fetchone()
        if row and row["finished_at"] is not None:
            raise ReviewError(409, "This pilot already has a signed result.")
        if action == "start":
            if row:
                return
            if records:
                raise ReviewError(409, "Decisions already exist. Finish this exercise without a full review time.")
            db.execute("INSERT INTO pilot_runs(pilot,started_at,started_by) VALUES (?,?,?)", (pilot, now, reviewer))
            return
        if len(records) != len(items):
            raise ReviewError(409, "Record a decision for every item before signing the result.")
        note = fields.get("note", "").strip()
        if not 1 <= len(note) <= 1000:
            raise ReviewError(400, "Enter a closeout note of up to 1,000 characters.")
        development = fields.get("development", "")
        if pilot == "credit" and development not in DEVELOPMENTS:
            raise ReviewError(400, "Select the additional material development you found, or select none.")
        result = assessment(pilot, records, development)
        manual = baseline_seconds(fields, "manual")
        copilot = baseline_seconds(fields, "copilot")
        db.execute("INSERT OR IGNORE INTO pilot_runs(pilot) VALUES (?)", (pilot,))
        db.execute("""UPDATE pilot_runs SET finished_at=?, finished_by=?, note=?, development=?,
                         manual_seconds=?, copilot_seconds=?, result=? WHERE pilot=?""",
                   (now, reviewer, note, development, manual, copilot, json.dumps(result), pilot))
