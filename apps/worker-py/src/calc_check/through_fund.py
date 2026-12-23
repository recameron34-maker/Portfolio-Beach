"""Our part of what a fund holds (docs/08 section 27, rule 27.3), in exact fractions.

A fund is cut into as many equal pieces as it has cents of commitments: we own the pieces our pools
have committed, and a company the fund holds is spread over all of them. Nothing here shares code
with packages/calc/src/through-fund.ts.
"""

from __future__ import annotations

from fractions import Fraction
from typing import Any

from calc_check.payments import day
from calc_check.suggestion import travels

Row = dict[str, Any]


class ThroughFundError(ValueError):
    def __init__(self, message: str) -> None:
        super().__init__(message)
        self.code = "invalid_commitment"


def _pieces(raw: str) -> int:
    """An amount in whole cents: the pieces a fund is cut into."""
    cents = Fraction(raw) * 100
    if cents < 0:
        raise ThroughFundError("a commitment and the size of a fund cannot be below zero")
    if cents.denominator != 1:
        raise ThroughFundError("a commitment is in whole cents")
    return cents.numerator


def _why_no_share(ours: list[int], currencies: set[str], pieces: int, currency: str) -> str | None:
    if sum(ours) == 0:
        return "no_commitment"
    if pieces == 0:
        return "no_final_size"
    if currencies != {currency}:
        return "other_currency"
    if sum(ours) > pieces:
        return "above_final_size"
    return None


def part_through_fund(inp: Row) -> Row:
    """Rule 27.3: our share of the fund, and that share of what it states for one company."""
    pieces = 0 if inp["finalSize"] is None else _pieces(inp["finalSize"])
    ours = [_pieces(c["amount"]) for c in inp["commitments"]]
    currencies = {c["currency"] for c in inp["commitments"]}
    reason = _why_no_share(ours, currencies, pieces, inp["currency"])
    if reason is not None:
        return {"share": None, "value": None, "cost": None, "reason": reason}
    share = Fraction(sum(ours), pieces)
    said = inp["stated"]
    answer: Row = {"share": travels(share), "value": None, "cost": None, "reason": "not_stated"}
    if said is None:
        return answer
    last = inp["fundStatedOn"]
    if last is not None and day(last) > day(said["asOf"]):
        return {**answer, "reason": "no_longer_stated"}
    for figure in ("value", "cost"):
        if said[figure] is not None:
            answer[figure] = travels(Fraction(said[figure]) * share)
    if answer["value"] is not None:
        answer["reason"] = None
    return answer
