"""PE data intake and independently controlled local connector rehearsals."""
import json

from mcp_client import ProbeError, read_fixture
from portfolio import map_extract
from runs import ReviewError

SERVICES = {"dataverse": "Dataverse", "powerapps": "Power Apps"}
SCENARIOS = {"ok": "Successful connection", "denied": "Access denied",
             "missing": "Missing valuation", "drift": "Renamed field"}
SCHEMA = """
CREATE TABLE IF NOT EXISTS pe_connections (
 service TEXT PRIMARY KEY, enabled INTEGER NOT NULL DEFAULT 0, ready INTEGER NOT NULL DEFAULT 0,
 scenario TEXT NOT NULL DEFAULT 'ok', detail TEXT NOT NULL DEFAULT 'Off');
INSERT OR IGNORE INTO pe_connections(service) VALUES ('dataverse'), ('powerapps');
CREATE TABLE IF NOT EXISTS pe_batches (
 id INTEGER PRIMARY KEY, raw_data TEXT NOT NULL, positions TEXT NOT NULL, staged_by TEXT NOT NULL,
 staged_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, approved_by TEXT, approved_at TEXT,
 handoff TEXT, cancelled INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS pe_returns (
 batch_id INTEGER PRIMARY KEY, actor TEXT NOT NULL, note TEXT NOT NULL, at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS pe_events (
 id INTEGER PRIMARY KEY, actor TEXT NOT NULL, detail TEXT NOT NULL, at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
"""


def revision(db):
    return db.execute("SELECT COALESCE(MAX(id),0) FROM pe_events").fetchone()[0]


def pending(db):
    return db.execute("SELECT * FROM pe_batches WHERE approved_by IS NULL AND cancelled=0 ORDER BY id DESC LIMIT 1").fetchone()


def act(db, user, fields):
    action, key = fields.get("action"), fields.get("service", "dataverse")
    if action not in {"enable", "disable", "test", "stage", "handoff", "approve", "return"} or key not in SERVICES:
        raise ReviewError(400, "Unknown connector action.")
    if user["role"] not in ({"sponsor"} if action in {"approve", "return"} else {"operations", "team-pe"}):
        raise ReviewError(403, "Your role can view this step. The assigned reviewer performs it.")
    with db:
        db.execute("BEGIN IMMEDIATE")
        if fields.get("revision") != str(revision(db)):
            raise ReviewError(409, "The intake changed. Refresh before continuing.")
        if action in {"enable", "disable", "test"}:
            detail = configure(db, key, action, fields.get("scenario", "ok"))
        else:
            detail = process_batch(db, user, action, fields.get("note", "").strip())
        db.execute("INSERT INTO pe_events(actor,detail) VALUES(?,?)", (user["reviewer"], detail))


def configure(db, key, action, scenario):
    service = SERVICES[key]
    current = db.execute("SELECT * FROM pe_connections WHERE service=?", (key,)).fetchone()
    if action in {"enable", "disable"}:
        enable = action == "enable"
        if bool(current["enabled"]) == enable:
            raise ReviewError(409, "The connector already has that setting.")
        detail = "Ready to test" if enable else "Off"
        db.execute("UPDATE pe_connections SET enabled=?,ready=0,detail=?,scenario='ok' WHERE service=?", (enable, detail, key))
    else:
        if not current["enabled"]:
            raise ReviewError(409, "Turn on this local connector before testing.")
        if scenario not in (SCENARIOS if key == "dataverse" else ("ok", "denied")):
            raise ReviewError(400, "Choose an available rehearsal scenario.")
        try:
            data = read_fixture(key, scenario, discover_only=(key == "powerapps"))
            detail = (f"Read and reconciled {len(map_extract(data))} holdings." if key == "dataverse"
                      else "Discovered the human-review tool. Ready for a simulated handoff.")
            ready = True
        except ValueError as error:
            detail, ready = str(error), False
        db.execute("UPDATE pe_connections SET ready=?,scenario=?,detail=? WHERE service=?", (ready, scenario, detail, key))
    if key == "dataverse":
        db.execute("UPDATE pe_batches SET cancelled=1 WHERE approved_by IS NULL AND cancelled=0")
    return f"{service} · {detail}"


def process_batch(db, user, action, note):
    batch = pending(db)
    if action == "stage":
        connection = db.execute("SELECT * FROM pe_connections WHERE service='dataverse'").fetchone()
        if not connection["ready"] or batch:
            raise ReviewError(409, "Stage once after a successful Dataverse test.")
        try:
            raw = read_fixture("dataverse", connection["scenario"])
            positions = map_extract(raw)
        except ValueError as error:
            raise ReviewError(409, str(error)) from error
        existing = db.execute("SELECT raw_data FROM pe_batches WHERE approved_by IS NOT NULL ORDER BY id DESC LIMIT 1").fetchone()
        if existing and json.loads(existing["raw_data"]) == raw:
            raise ReviewError(409, "The CFO book already contains this extract.")
        db.execute("INSERT INTO pe_batches(raw_data,positions,staged_by) VALUES(?,?,?)",
                   (json.dumps(raw), json.dumps(positions), user["reviewer"]))
        return "Staged three September PE holdings for review."
    if not batch:
        raise ReviewError(409, "There is no pending extract.")
    if action == "handoff":
        connection = db.execute("SELECT * FROM pe_connections WHERE service='powerapps'").fetchone()
        if not connection["ready"] or batch["handoff"]:
            raise ReviewError(409, "A handoff needs a tested Power Apps connection and an unsent batch.")
        try:
            result = read_fixture("powerapps", connection["scenario"])
        except ProbeError as error:
            raise ReviewError(409, str(error)) from error
        db.execute("UPDATE pe_batches SET handoff=? WHERE id=?", (result["feed"], batch["id"]))
        return "Simulated Power Apps handoff to Needs Attention."
    if user["reviewer"].strip().casefold() == batch["staged_by"].strip().casefold():
        raise ReviewError(403, "A different reviewer must decide this extract.")
    if action == "return":
        if not 1 <= len(note) <= 1000:
            raise ReviewError(400, "Give operations a reason for returning the extract (up to 1,000 characters).")
        db.execute("INSERT INTO pe_returns(batch_id,actor,note) VALUES(?,?,?)", (batch["id"], user["reviewer"], note))
        db.execute("UPDATE pe_batches SET cancelled=1 WHERE id=?", (batch["id"],))
        db.execute("UPDATE pe_connections SET ready=0,detail='Retest requested by sponsor' WHERE service='dataverse'")
        return f"Returned PE extract #{batch['id']} for a new test: {note}"
    db.execute("UPDATE pe_batches SET approved_by=?,approved_at=CURRENT_TIMESTAMP WHERE id=?",
               (user["reviewer"], batch["id"]))
    return "Approved the September PE extract for the CFO book."
