"""The roll-up of the value creation views (docs/08 section 8), worked independently.

Position rows arrive as they travel: decimal strings, each row with its signed dated flows. The
portfolio sums our gain by driver over the rows that are split; a cohort pools the rows of one
band by the pooled rule of sections 2 and 3. Nothing is rounded here: the comparison with the
TypeScript library allows for the ten places its figures travel with.
"""

from __future__ import annotations

from decimal import Decimal, localcontext
from typing import Any

from calc_check import CTX
from calc_check.irr import Flow, xirr

REASONS = (
    "no_entry_snapshot",
    "entry_snapshot_forward_dated",
    "no_current_quarter",
    "other_currency",
    "missing_figures",
    "non_positive_ebitda",
    "non_positive_entry_equity",
    "no_gain",
    "no_rate",
)
PARTS = ("ebitdaGrowth", "multipleExpansion", "debtPaydown", "other")

Row = dict[str, Any]


def _total(values: list[str | None]) -> Decimal:
    with localcontext(CTX):
        return sum((Decimal(v) for v in values if v is not None), Decimal(0))


def least_known(payments: list[str]) -> str:
    """How the payments of several positions are known: as those of the least known one."""
    return next((basis for basis in ("missing", "stated") if basis in payments), "dated")


def pooled(
    count: int,
    contributions: Decimal | None,
    distributions: Decimal | None,
    nav: Decimal | None,
    flows: list[Flow],
    payments: str = "dated",
) -> dict[str, Decimal | int | str | None]:
    """Multiples over the sums; the IRR over the flows, the value of each position among them.

    A sum nobody knows takes the multiples it is in with it, and a payment without a date or not
    on record at all takes the IRR (section 18).
    """
    empty: dict[str, Decimal | int | str | None] = {
        key: None for key in ("invested", "distributions", "nav", "dpi", "rvpi", "tvpi")
    }
    if count == 0:
        return {
            **empty,
            "count": 0,
            "grossMoic": None,
            "grossIrr": None,
            "irrFlag": "insufficient_flows",
        }
    paid = contributions is not None and contributions != 0
    irr: Decimal | None = None
    flag: str | None
    if nav is None:
        flag = "no_valuation"
    elif payments != "dated":
        flag = "payments_missing" if payments == "missing" else "undated_flows"
    else:
        result = xirr(flows)
        irr = result.value
        short = "short_period" if result.short_period else None
        flag = result.reason if irr is None else short
    with localcontext(CTX):

        def over_paid(value: Decimal | None) -> Decimal | None:
            return None if value is None or not contributions else value / contributions

        worth = None if nav is None or distributions is None else distributions + nav
        return {
            "count": count,
            "invested": contributions if paid else None,
            "distributions": distributions if paid else None,
            "nav": nav,
            "dpi": over_paid(distributions),
            "rvpi": over_paid(nav),
            "tvpi": over_paid(worth),
            "grossMoic": over_paid(worth),
            "grossIrr": irr,
            "irrFlag": flag,
        }


def portfolio(rows: list[Row]) -> dict[str, Any]:
    split = [r for r in rows if r["gainByDriver"] is not None]
    not_calculable = [
        {"reason": reason, "count": n}
        for reason in REASONS
        if (n := sum(1 for r in rows if r["gainNotCalculable"] == reason)) > 0
    ]
    if not split:
        return {
            "positions": 0,
            "invested": None,
            "nav": None,
            "distributions": None,
            "totalValue": None,
            "gain": None,
            "gainByDriver": None,
            "notCalculable": not_calculable,
        }
    nav = _total([r["nav"] for r in split])
    distributions = _total([r["distributions"] for r in split])
    parts: dict[str, Decimal | None] = {
        key: _total([r["gainByDriver"][key] for r in split]) for key in PARTS
    }
    opened = all(r["gainByDriver"]["revenueGrowth"] is not None for r in split)
    for key in ("revenueGrowth", "marginChange"):
        parts[key] = _total([r["gainByDriver"][key] for r in split]) if opened else None
    with localcontext(CTX):
        return {
            "positions": len(split),
            "invested": _total([r["invested"] for r in split]),
            "nav": nav,
            "distributions": distributions,
            "totalValue": nav + distributions,
            "gain": _total([r["gain"] for r in split]),
            "gainByDriver": parts,
            "notCalculable": not_calculable,
        }


def _runs_over(row: Row) -> list[Flow]:
    """The flows of a row up to the day its mark is counted from, then the mark; else every one.

    A line of zero moved nothing, so its day is no part of the return.
    """
    lines = [(f["date"], Decimal(f["amount"])) for f in row["flows"]]
    every: list[Flow] = [(on, amount) for on, amount in lines if amount != 0]
    mark = row["reported"]
    if mark is None or mark["usedUp"]:
        return every
    on, amount = mark["countedFrom"], Decimal(mark["amount"])
    return [*(f for f in every if f[0] <= on), (on, amount)]


def _in_and_back(row: Row) -> tuple[Decimal | None, Decimal | None]:
    """What a row paid in and received: off its own flows, or as somebody states it."""
    basis = row.get("payments", "dated")
    if basis == "missing":
        # Where only the price of a sale is missing the row still says what went in.
        return None if row["invested"] is None else Decimal(row["invested"]), None
    paid = Decimal(row["invested"] or 0)
    if basis == "stated":
        return paid, None if row["distributions"] is None else Decimal(row["distributions"])
    amounts = [Decimal(f["amount"]) for f in row["flows"]]
    return paid, sum((amount for amount in amounts if amount > 0), Decimal(0))


def cohort(band: dict[str, str | None], members: list[Row]) -> dict[str, Any]:
    flows = [flow for r in members for flow in _runs_over(r)]
    # Held or sold: what is still owed for a sold one is worth as much as any value.
    nav = None if any(r["nav"] is None for r in members) else _total([r["nav"] for r in members])
    with localcontext(CTX):
        sides: list[Decimal | None] = []
        for side in (0, 1):
            figures = [_in_and_back(r)[side] for r in members]
            known = [figure for figure in figures if figure is not None]
            sides.append(sum(known, Decimal(0)) if len(known) == len(figures) else None)
        weighed = [
            (Decimal(r["invested"]), Decimal(r["growth"]["ebitdaGrowth"]))
            for r in members
            if r["invested"] is not None and r["growth"]["ebitdaGrowth"] is not None
        ]
        weight = sum((w for w, _ in weighed), Decimal(0))
        growth = None if weight == 0 else sum((w * g for w, g in weighed), Decimal(0)) / weight
    return {
        **band,
        **pooled(
            len(members),
            sides[0],
            sides[1],
            nav,
            flows,
            least_known([r.get("payments", "dated") for r in members]),
        ),
        "ebitdaGrowth": growth,
        "ebitdaGrowthPositions": len(weighed),
    }


def rollup(rows: list[Row], bands: dict[str, list[dict[str, str | None]]]) -> dict[str, Any]:
    def cohorts(name: str, key: str) -> list[dict[str, Any]]:
        return [cohort(b, [r for r in rows if r[key] == b["key"]]) for b in bands[name]]

    return {
        "portfolio": portfolio(rows),
        "cohorts": {
            "byEntryMultiple": cohorts("byEntryMultiple", "entryMultipleBand"),
            "byEntryLeverage": cohorts("byEntryLeverage", "entryLeverageBand"),
        },
    }


def cohort_bands(edges: list[Decimal], labels: list[str]) -> list[dict[str, str | None]]:
    """The cohorts of an entry metric: a band per label, then the one with no entry figure."""
    bounds: list[Decimal | None] = [None, *edges, None]

    def text(edge: Decimal | None) -> str | None:
        return None if edge is None else format(edge.normalize(), "f")

    bands: list[dict[str, str | None]] = [
        {
            "key": f"band_{i}",
            "label": label,
            "lower": text(bounds[i]),
            "upper": text(bounds[i + 1]),
        }
        for i, label in enumerate(labels)
    ]
    none = {"key": "not_calculable", "label": "Not calculable", "lower": None, "upper": None}
    return [*bands, none]


NUMERIC = (
    "invested",
    "nav",
    "distributions",
    "totalValue",
    "gain",
    "dpi",
    "rvpi",
    "tvpi",
    "grossMoic",
    "grossIrr",
    "ebitdaGrowth",
    "revenueGrowth",
    "marginChange",
    *PARTS,
)


def differences(mine: Any, theirs: Any, tol: Decimal, path: str = "") -> list[str]:
    """Where a roll-up worked here differs from one as it travels; figures within the tolerance."""
    if isinstance(theirs, dict):
        if not isinstance(mine, dict) or set(mine) != set(theirs):
            return [f"{path}: keys {sorted(mine) if isinstance(mine, dict) else mine}"]
        return [d for k in theirs for d in _field(k, mine[k], theirs[k], tol, f"{path}.{k}")]
    if isinstance(theirs, list):
        if not isinstance(mine, list) or len(mine) != len(theirs):
            return [f"{path}: length"]
        return [
            d
            for i, (m, t) in enumerate(zip(mine, theirs, strict=True))
            for d in differences(m, t, tol, f"{path}[{i}]")
        ]
    return [] if mine == theirs else [f"{path}: {mine} vs {theirs}"]


def _field(key: str, mine: Any, theirs: Any, tol: Decimal, path: str) -> list[str]:
    if key not in NUMERIC or isinstance(theirs, dict):
        return differences(mine, theirs, tol, path)
    if mine is None or theirs is None:
        return [] if mine is None and theirs is None else [f"{path}: {mine} vs {theirs}"]
    scale = max(Decimal(1), abs(mine), abs(Decimal(theirs)))
    return [] if abs(mine - Decimal(theirs)) <= tol * scale else [f"{path}: {mine} vs {theirs}"]
