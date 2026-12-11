"""September monitoring cases for four direct holdings in the synthetic close pack."""
import json
import re
from dataclasses import asdict, dataclass
from decimal import Decimal

from portfolio import BASE_BOOK
from runs import ReviewError

SCHEMA = """
CREATE TABLE IF NOT EXISTS surveillance_events (
 id INTEGER PRIMARY KEY, holding TEXT NOT NULL, state TEXT NOT NULL, actor TEXT NOT NULL,
 note TEXT NOT NULL, evidence TEXT NOT NULL, at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE INDEX IF NOT EXISTS ix_surveillance_holding ON surveillance_events(holding,id);
"""

# Source values are in whole USD, square feet or percentages as labelled.
CASES = {
    "PC-08": dict(title="Borrower leverage", role="credit", question="Net leverage (times)",
        rule="Original credit agreement §7.2 capped net debt / LTM EBITDA at 4.50x. Signed amendment A1 §2 lowers the maximum to 4.00x for September. Net debt deducts unrestricted cash only.",
        source="Cedar Ridge · September compliance certificate §3",
        columns=("Total debt (USD)", "Unrestricted cash (USD)", "LTM EBITDA (USD)"),
        rows=((92000000, 8000000, 20000000),), limit=Decimal("4.00")),
    "AB-03": dict(title="Borrowing base", role="operations", question="Availability after drawn balance (USD)",
        rule="Facility schedule B §4 advances 80% on undisputed receivables aged 90 days or less. Exclude each ineligible line once. The September draw notice records $4,500,000 outstanding.",
        source="Alder · September servicing tape",
        columns=("Pool", "Receivables (USD)", "Days old", "Disputed"),
        rows=(("Current pool", 5000000, 45, "No"), ("Late pool", 1000000, 98, "No"), ("Disputed pool", 500000, 60, "Yes")),
        days=90, advance_percent=80, drawn=4500000),
    "CL-02": dict(title="CLO concentration", role="credit", question="Known CCC share of total par (%)",
        rule="Indenture schedule 5 §2 caps CCC-rated loans at 7.50% of total pool par. Use total par as the denominator. Report unrated exposure separately until the rating is supplied.",
        source="Harbor pool · September trustee collateral report",
        columns=("Loan pool", "Par (USD)", "Rating"),
        rows=(("Pool A", 90000000, "B"), ("Pool B", 5000000, "CCC"), ("Pool C", 3000000, "CCC"),
              ("Pool D", 2000000, "Unrated")), limit=Decimal("7.50")),
    "RE-07": dict(title="Rent roll variance", role="credit", question="Occupancy change (percentage points)",
        rule="Loan surveillance schedule §3 uses occupied area / total rentable area. Compare June and September, including vacant suites. Flag occupancy declines of at least 5 percentage points and leases expiring in the next quarter.",
        source="Dune logistics · June and September rent rolls and lease abstract",
        columns=("Suite", "Area (sq ft)", "June occupancy", "Sept occupancy", "June monthly rent (USD)", "Sept monthly rent (USD)", "Active lease expiry"),
        rows=(("A", 60000, "Leased", "Leased", 90000, 90000, "2029-03-31"), ("B", 24000, "Leased", "Leased", 36000, 36000, "2026-12-15"),
              ("C", 6000, "Leased", "Vacant", 9000, 0, "Vacated"), ("D", 10000, "Vacant", "Vacant", 0, 0, "Vacant")), limit=5),
}


@dataclass(frozen=True)
class Result:
    value: Decimal
    unit: str
    finding: str
    detail: str


def calculate(key):
    case = CASES[key]
    rows = case["rows"]
    if key == "PC-08":
        (debt, cash, ebitda), = rows
        ratio = Decimal(debt - cash) / ebitda
        return Result(ratio.quantize(Decimal(".01")), "x", "Amended limit exceeded" if ratio > case["limit"] else "Within limit",
                      f"Net debt is ${debt - cash:,}. Divide by ${ebitda:,} LTM EBITDA and compare with the amended {case['limit']}x ceiling.")
    if key == "AB-03":
        eligible = sum(amount for _, amount, age, disputed in rows if age <= case["days"] and disputed == "No")
        base = Decimal(eligible) * case["advance_percent"] / 100
        available = base - case["drawn"]
        return Result(available, " USD", "Borrowing base shortfall" if available < 0 else "Covered",
                      f"Eligible ${eligible:,} × {case['advance_percent']}% gives ${base:,} collateral availability before the ${case['drawn']:,} draw.")
    if key == "CL-02":
        total = sum(par for _, par, _ in rows)
        ccc = sum(par for _, par, rating in rows if rating == "CCC")
        unknown = sum(par for _, par, rating in rows if rating == "Unrated")
        share = Decimal(ccc * 100) / total
        finding = "Known CCC exposure exceeds limit" if share > case["limit"] else "Rating review required" if unknown else "Within limit"
        return Result(share, "%", finding, f"${ccc:,} known CCC / ${total:,} total par. A further ${unknown:,} is unrated.")
    area = sum(row[1] for row in rows)
    june, sept = (sum(row[1] for row in rows if row[i] == "Leased") for i in (2, 3))
    delta = Decimal((sept - june) * 100) / area
    rent_change = sum(row[5] - row[4] for row in rows)
    expiries = ", ".join(f"Suite {suite} ({expiry})" for suite, _, _, status, _, _, expiry in rows
                         if status == "Leased" and "2026-10-01" <= expiry <= "2026-12-31")
    return Result(delta, " pp", "Occupancy trigger reached" if delta <= -case["limit"] else "Within limit",
                  f"Occupied area moved from {june:,} to {sept:,} of {area:,} sq ft. Monthly rent change: {rent_change:,} USD. Next-quarter expiries: {expiries or 'none'}.")


def team_role(key):
    return "team-" + next(p.asset_class for p in BASE_BOOK if p.id == key)


def latest(db, key):
    return db.execute("SELECT * FROM surveillance_events WHERE holding=? ORDER BY id DESC LIMIT 1", (key,)).fetchone() or {
        "id": 0, "state": "Awaiting review"}


def record(db, user, fields):
    key = fields.get("case")
    if key not in CASES:
        raise ReviewError(404, "Unknown surveillance case.")
    case = CASES[key]
    if user["role"] not in {case["role"], team_role(key)}:
        raise ReviewError(403, "This case belongs to the assigned review team.")
    action = fields.get("action")
    note = fields.get("note", "").strip()
    if action not in {"confirm", "query"} or not 1 <= len(note) <= 1000:
        raise ReviewError(400, "Choose a decision and enter a review note of up to 1,000 characters.")
    result = calculate(key)
    with db:
        db.execute("BEGIN IMMEDIATE")
        last = latest(db, key)
        if last["state"] == "Confirmed" or fields.get("revision") != str(last["id"]):
            raise ReviewError(409, "The case changed. Check its latest decision.")
        if action == "confirm":
            answer = fields.get("answer", "").strip()
            if not re.fullmatch(r"-?[0-9]{1,12}(?:\.[0-9]{1,6})?", answer) or Decimal(answer) != result.value:
                raise ReviewError(400, "The check does not reconcile. Enter the signed result in the stated units.")
        evidence = dict(source=case["source"], rule=case["rule"], columns=case["columns"], rows=case["rows"],
                        **asdict(result))
        db.execute("INSERT INTO surveillance_events(holding,state,actor,note,evidence) VALUES(?,?,?,?,?)",
                   (key, "Confirmed" if action == "confirm" else "Query open", user["reviewer"], note,
                    json.dumps(evidence, default=str)))
