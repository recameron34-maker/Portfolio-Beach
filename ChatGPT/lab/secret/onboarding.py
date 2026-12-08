"""Team-level pilot intake. Invitations and pilot review decisions have separate lifecycles."""
from pilots import PILOTS, pilot_items
from runs import ReviewError

PROFILES = {
    "credit": {
        "input": "Two quarterly issuer disclosures",
        "output": "A reviewed credit brief with source citations",
        "example": "Compare quarterly financing and operating changes for one synthetic issuer.",
        "measure": "Verify every material claim and identify any omitted financing development.",
    },
    "trades": {
        "input": "One trade book and one custody extract",
        "output": "A reconciled queue with a decision on every break",
        "example": "Compare synthetic trade records and route differences to investment operations.",
        "measure": "Find every seeded break and explain any false flags.",
    },
}


def latest(db, pilot):
    return db.execute("SELECT * FROM onboarding_events WHERE pilot=? ORDER BY id DESC LIMIT 1", (pilot,)).fetchone()


def stage(event, run, reviewed):
    if not event or event["state"] == "returned":
        return 0
    if event["state"] == "submitted":
        return 1
    if run and run["finished_at"] is not None:
        return 4
    if run or reviewed:
        return 3
    return 2


def progress(db, pilot):
    events = db.execute("SELECT * FROM onboarding_events WHERE pilot=? ORDER BY id DESC", (pilot,)).fetchall()
    run = db.execute("SELECT * FROM pilot_runs WHERE pilot=?", (pilot,)).fetchone()
    items = pilot_items(pilot)
    reviewed = sum(row["item"] in items for row in db.execute("SELECT item FROM reviews"))
    return {
        "events": events, "event": events[0] if events else None, "run": run, "reviewed": reviewed,
        "total": len(items), "stage": stage(events[0] if events else None, run, reviewed),
    }


def save(db, pilot, user, fields):
    action = fields.get("action")
    if action not in {"submit", "approve", "return"}:
        raise ReviewError(400, "Choose an onboarding action.")
    required_role = PILOTS[pilot][1] if action == "submit" else "sponsor"
    if required_role != user["role"]:
        raise ReviewError(403, "This action belongs to the pilot owner or sponsor shown on the dashboard.")
    with db:
        db.execute("BEGIN IMMEDIATE")
        previous = latest(db, pilot)
        revision = previous["id"] if previous else 0
        if fields.get("revision") != str(revision):
            raise ReviewError(409, "Another reviewer updated this intake. Reopen the dashboard to see the latest decision.")
        if action == "submit":
            if previous and previous["state"] != "returned":
                raise ReviewError(409, "This intake has already been submitted.")
            use_case, measure = (fields.get(key, "").strip() for key in ("use_case", "measure"))
            if any(not 1 <= len(text) <= 800 for text in (use_case, measure)) or fields.get("orientation") != "yes":
                raise ReviewError(400, "Enter the use case and success measure, then confirm the synthetic-data orientation.")
            state, note = "submitted", ""
        else:
            if not previous or previous["state"] != "submitted":
                raise ReviewError(409, "A submitted intake is required for this decision.")
            if user["reviewer"] == previous["actor"]:
                raise ReviewError(403, "A different reviewer must make the sponsor decision.")
            use_case, measure = previous["use_case"], previous["measure"]
            note = fields.get("note", "").strip()
            if not 1 <= len(note) <= 800:
                raise ReviewError(400, "Enter a sponsor note of up to 800 characters.")
            state = "approved" if action == "approve" else "returned"
        db.execute("""INSERT INTO onboarding_events(pilot,state,actor,use_case,measure,note)
                      VALUES(?,?,?,?,?,?)""", (pilot, state, user["reviewer"], use_case, measure, note))
