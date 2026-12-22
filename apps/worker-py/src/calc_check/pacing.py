"""Pacing and exposure targets of docs/08 section 14 (rules 14.1 and 14.2), in exact fractions.

What the record holds beside a plan and beside target ranges: commitments by vintage year against
the planned amount of each year, and the shares of one base against a floor and a ceiling. Sums
and quotients are fractions, rounded once, half up, where a figure travels. Nothing here shares
code with the TypeScript library, and nothing here forecasts.
"""

from __future__ import annotations

import re
from fractions import Fraction
from typing import Any

from calc_check.suggestion import travels

Row = dict[str, Any]

_YEAR_KEY = re.compile(r"[1-9][0-9]{3}")


class PacingError(ValueError):
    def __init__(self, message: str, code: str) -> None:
        super().__init__(message)
        self.code = code


def _held(value: Fraction) -> Fraction:
    """A figure at the ten places it travels with, as a fraction."""
    travelled = travels(value)
    assert travelled is not None
    return Fraction(travelled)


def _is_vintage(year: object) -> bool:
    return isinstance(year, int) and not isinstance(year, bool) and 1000 <= year <= 9999


def _figures(committed: Fraction, planned: Fraction | None, missing: str) -> Row:
    if planned is None:
        return {
            "committed": travels(committed),
            "planned": None,
            "difference": None,
            "shareOfPlan": None,
            "reason": missing,
        }
    return {
        "committed": travels(committed),
        "planned": travels(planned),
        "difference": travels(committed - planned),
        "shareOfPlan": None if planned == 0 else travels(committed / planned),
        "reason": "zero_plan" if planned == 0 else None,
    }


def pacing_by_vintage(inp: Row) -> Row:
    """Rule 14.1: the commitments of one vehicle by vintage year, beside its plan."""
    currency = inp["currency"]
    raw_plan = inp["plan"]
    plan: dict[int, Fraction] = {}
    for key, raw in ({} if raw_plan is None else raw_plan["years"]).items():
        if _YEAR_KEY.fullmatch(key) is None:
            raise PacingError(f"not a vintage year: {key}", "invalid_pacing_plan")
        amount = Fraction(raw)
        if amount < 0:
            raise PacingError(f"the plan of {key} is below zero", "invalid_pacing_plan")
        plan[int(key)] = amount
    compared = raw_plan is not None and raw_plan["currency"] == currency
    missing = "plan_in_another_currency" if raw_plan is not None and not compared else "no_plan"

    by_year: dict[int, Fraction] = {}
    unplaced = Fraction(0)
    no_vintage = 0
    other_currency = 0
    for commitment in inp["commitments"]:
        amount = Fraction(commitment["amount"])
        if amount < 0:
            raise PacingError("a commitment cannot be below zero", "invalid_pacing_input")
        vintage = commitment["vintage"]
        if vintage is not None and not _is_vintage(vintage):
            raise PacingError(f"not a vintage year: {vintage}", "invalid_pacing_input")
        if commitment["currency"] != currency:
            other_currency += 1
        elif vintage is None:
            no_vintage += 1
            unplaced += amount
        else:
            by_year[vintage] = by_year.get(vintage, Fraction(0)) + amount

    def plan_of(year: int) -> Fraction | None:
        return plan.get(year) if compared else None

    years = sorted(set(by_year) | set(plan))
    in_plan = [year for year in years if plan_of(year) is not None]
    if in_plan:
        total = {
            "plannedYears": len(in_plan),
            **_figures(
                sum((by_year.get(year, Fraction(0)) for year in in_plan), Fraction(0)),
                sum((plan[year] for year in in_plan), Fraction(0)),
                missing,
            ),
        }
    else:
        total = {
            "plannedYears": 0,
            "committed": None,
            "planned": None,
            "difference": None,
            "shareOfPlan": None,
            "reason": missing,
        }
    return {
        "currency": currency,
        "years": [
            {"year": year, **_figures(by_year.get(year, Fraction(0)), plan_of(year), missing)}
            for year in years
        ],
        "total": total,
        "committedAllYears": travels(sum(by_year.values(), Fraction(0))),
        "apart": {
            "noVintage": {"count": no_vintage, "amount": travels(unplaced)},
            "otherCurrency": {"count": other_currency},
        },
    }


def _bound(raw: str | None) -> Fraction | None:
    return None if raw is None else Fraction(raw)


def _standing(share: Fraction, low: Fraction | None, high: Fraction | None) -> str:
    if low is not None and share < low:
        return "below"
    return "above" if high is not None and share > high else "within"


def exposure_against_ranges(lines: list[Row], ranges: dict[str, Row]) -> Row:
    """Rule 14.2: the shares of one base by one dimension, beside the target range of each."""
    bounds: dict[str, tuple[Fraction | None, Fraction | None]] = {}
    for key, raw in ranges.items():
        low, high = _bound(raw["low"]), _bound(raw["high"])
        if low is None and high is None:
            raise PacingError(f"{key} has neither bound", "invalid_exposure_ranges")
        floor = Fraction(0) if low is None else low
        ceiling = Fraction(1) if high is None else high
        if not 0 <= floor <= ceiling <= 1:
            raise PacingError(f"{key} needs 0 <= low <= high <= 1", "invalid_exposure_ranges")
        bounds[key] = (
            None if low is None else _held(low),
            None if high is None else _held(high),
        )

    amounts: dict[str, Fraction | None] = {}
    for line in lines:
        key = line["key"]
        if key in amounts:
            raise PacingError(f"{key} is listed twice", "invalid_exposure_input")
        amount = None if line["amount"] is None else Fraction(line["amount"])
        if amount is not None and amount < 0:
            raise PacingError(f"the amount of {key} is below zero", "invalid_exposure_input")
        amounts[key] = amount
    # What has no bucket on record may belong to any key but its own line.
    unplaced = {line["key"] for line in lines if line.get("unplaced")}
    free = sum((amounts[key] or Fraction(0) for key in unplaced), Fraction(0))
    there = [amount for amount in amounts.values() if amount is not None]
    whole = sum(there, Fraction(0)) if there else None
    based = whole is not None and whole > 0

    answered: list[Row] = []
    out_of_range = 0
    for key in sorted(set(amounts) | set(bounds)):
        amount = amounts[key] if key in amounts else Fraction(0)
        low, high = bounds.get(key, (None, None))
        share: Fraction | None = None
        if based and amount is not None:
            assert whole is not None
            share = _held(amount / whole)
        status: str | None = None
        reason: str | None = None
        if share is None or amount is None or whole is None:
            reason = "no_amount" if based else "no_base"
        elif key not in bounds:
            reason = "no_range"
        else:
            # From none of what is unplaced to all of it: a status holds at both ends.
            most = share if key in unplaced else _held((amount + free) / whole)
            ends = {_standing(end, low, high) for end in (share, most)}
            if len(ends) == 1:
                status = ends.pop()
            else:
                reason = "unplaced"
            out_of_range += status in ("below", "above")
        answered.append(
            {
                "key": key,
                "amount": travels(amount),
                "share": travels(share),
                "low": travels(low),
                "high": travels(high),
                "status": status,
                "reason": reason,
            }
        )
    return {"base": travels(whole), "lines": answered, "outOfRange": out_of_range}
