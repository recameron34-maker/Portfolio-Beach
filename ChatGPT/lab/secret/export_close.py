"""Export the same synthetic close schedule and evidence as the local Lab."""
import json
from dataclasses import asdict
from pathlib import Path

import pilots
from feeds import TEAMS
from portfolio import AS_OF, BASE_BOOK, CLASSES, map_extract
from quarter import CONTROL
from surveillance import CASES, calculate

HERE = Path(__file__).resolve().parent


def close_fixture():
    positions = [asdict(p) for p in BASE_BOOK]
    positions.extend(map_extract(json.loads((HERE / "portal_fixture.json").read_text())))
    teams = []
    for key, name in TEAMS.items():
        members = [p for p in positions if p["asset_class"] == key]
        counts = len(members), sum(p["cost"] for p in members), sum(p["fair_value"] for p in members)
        if counts != CONTROL[key]:
            raise ValueError(f"Check the controller schedule for {key}.")
        teams.append(dict(key=key, team=name, label=CLASSES[key], control=CONTROL[key]))
    checks = [dict(id=key, **case, **asdict(calculate(key))) for key, case in CASES.items()]
    samples = dict(
        credit=pilots.credit_claims(), disclosures=pilots.DISCLOSURES,
        trades=pilots.BOOK, custody=pilots.CUSTODY, breaks=pilots.trade_breaks(),
    )
    return dict(period=AS_OF, positions=positions, teams=teams, checks=checks, pilots=samples)


if __name__ == "__main__":
    output = HERE.parents[1] / "hosting" / "close.json"
    output.write_text(json.dumps(close_fixture(), ensure_ascii=False, default=str, indent=2) + "\n")
