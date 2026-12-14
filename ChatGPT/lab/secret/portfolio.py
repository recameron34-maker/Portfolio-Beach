"""Quarter-end direct holdings. Monetary inputs are whole USD for this synthetic period."""
from dataclasses import asdict, dataclass
import json
from pathlib import Path

AS_OF = "2026-09-30"
CLASSES = {
    "bonds": "Public fixed income", "private-credit": "Private and structured credit",
    "abl": "Asset-based lending", "clo": "CLOs", "cre": "Commercial real estate debt",
    "pe": "Private equity",
}


@dataclass(frozen=True)
class Position:
    id: str
    name: str
    vehicle: str
    asset_class: str
    cost: int
    fair_value: int
    source: str


# One local September close pack, with one exclusive reporting bucket per direct holding.
BASE_BOOK = [
    Position("FI-11", "North Inlet senior notes", "Harbor income", "bonds", 10_000_000, 9_850_000, "Bond pricing sheet · line 11"),
    Position("FI-14", "Windward utility notes", "Harbor income", "bonds", 3_000_000, 3_090_000, "Bond pricing sheet · line 14"),
    Position("PC-08", "Cedar Ridge term loan", "Inlet alternatives", "private-credit", 8_000_000, 7_840_000, "Private credit marks · line 8"),
    Position("AB-03", "Alder receivables facility", "Harbor income", "abl", 4_500_000, 4_455_000, "Collateral ledger · line 3"),
    Position("CL-02", "Harbor pool class B", "Harbor income", "clo", 5_000_000, 4_900_000, "Tranche marks · line 2"),
    Position("RE-07", "Dune logistics mortgage", "Inlet alternatives", "cre", 7_000_000, 6_865_000, "Mortgage marks · line 7"),
]
FIELD_MAP = json.loads(Path(__file__).with_name("portal_fixture.json").read_text())["binding"]


def map_extract(data):
    if not isinstance(data, dict) or not isinstance(data.get("records"), list):
        raise ValueError("Expected a list of holdings in the PE extract.")
    if (data.get("table"), data.get("as_of"), data.get("currency")) != ("lab_peholding", AS_OF, "USD"):
        raise ValueError("Expected the September PE holdings table in USD.")
    rows = []
    seen = {p.id for p in BASE_BOOK}
    for index, raw in enumerate(data["records"], start=1):
        if not isinstance(raw, dict):
            raise ValueError(f"Record {index} must be a holding.")
        missing = [name for name in FIELD_MAP.values() if raw.get(name) is None]
        if missing:
            raise ValueError(f"Record {index} is missing {', '.join(missing)}.")
        values = {key: raw[col] for key, col in FIELD_MAP.items()}
        if not all(isinstance(values[k], str) and values[k].strip() for k in ("id", "name", "vehicle")):
            raise ValueError(f"Record {index} needs a holding ID, name and vehicle.")
        if values["id"] in seen:
            raise ValueError(f"Duplicate holding ID {values['id']}.")
        if not all(type(values[k]) is int and values[k] >= 0 for k in ("cost", "fair_value")):
            raise ValueError(f"Record {index} has an invalid USD amount.")
        seen.add(values["id"])
        rows.append(Position(**values, asset_class="pe", source=f'Dataverse fixture · lab_peholding / {values["id"]}'))
    # Independent synthetic close controls, in whole USD.
    if (len(rows), sum(p.cost for p in rows), sum(p.fair_value for p in rows)) != (3, 26_000_000, 28_800_000):
        raise ValueError("The extract does not reconcile to the September close controls.")
    return [asdict(p) for p in rows]


def latest_team_batch(db, key, approved=False):
    query = "SELECT * FROM team_batches WHERE asset_class=? AND period=?"
    if approved:
        query += " AND state='Approved'"
    return db.execute(query + " ORDER BY id DESC LIMIT 1", (key, AS_OF)).fetchone()


def approved_rows(db, key):
    batch = latest_team_batch(db, key, approved=True)
    if batch:
        return [Position(**p) for p in json.loads(batch["positions"])]
    return [p for p in BASE_BOOK if p.asset_class == key]


def holdings(db):
    closed = db.execute("SELECT positions FROM pe_batches WHERE approved_by IS NOT NULL ORDER BY id DESC LIMIT 1").fetchone()
    extra = [Position(**row) for row in json.loads(closed["positions"])] if closed else []
    return [p for key in CLASSES if key != "pe" for p in approved_rows(db, key)] + extra
