"""The limits of a vehicle or a client (docs/08 section 27, rule 27.5), in exact fractions.

A limit draws two marks on a glass: one where it is full and one a little below. What is known to
be in the glass stands at a height, and what nobody has measured could still be poured on top. The
answer is what is true at both heights; where they differ, only a warning may be given. Nothing
here shares code with packages/calc/src/limits.ts.
"""

from __future__ import annotations

from dataclasses import dataclass
from decimal import Decimal
from fractions import Fraction
from typing import Any

from calc_check.capital import commitment_takes, investment_takes
from calc_check.suggestion import travels

Row = dict[str, Any]

NOTHING = Fraction(0)
WITHIN, NEAR, OVER = range(3)
SAID = {WITHIN: "within", NEAR: "near", OVER: "over"}


class LimitError(ValueError):
    def __init__(self, message: str) -> None:
        super().__init__(message)
        self.code = "invalid_limit"


def _amount(raw: str) -> Fraction:
    value = Fraction(raw)
    if value < 0:
        raise LimitError("an amount against a limit cannot be below zero")
    return value


def _part(raw: str) -> Fraction:
    value = Fraction(raw)
    if not 0 < value <= 1:
        raise LimitError("a limit is more than nothing and at most everything")
    return value


def investment_counts(inp: Row) -> Decimal | None:
    """What is still invested at cost and what is still to be paid for it."""
    if inp["isSold"]:
        return travels(NOTHING)
    taken = investment_takes(inp)
    at_cost = None if inp["atCost"] is None else _amount(inp["atCost"])
    if inp["paid"] is None and taken["takes"] is not None:
        return travels(Fraction(taken["takes"]))
    if at_cost is None:
        return None
    to_come = Fraction(inp["called"] if inp["paid"] is None else taken["promised"])
    return travels(at_cost + to_come)


def commitment_counts(inp: Row) -> Decimal | None:
    """The whole commitment to a fund, or what the fund has of it where that is more."""
    if inp["isSold"]:
        return travels(NOTHING)
    taken = commitment_takes(inp)
    out = Fraction(taken["takes"]) - Fraction(taken["fees"])
    return travels(max(Fraction(inp["amount"]), out))


@dataclass(frozen=True)
class Poured:
    """What is known to be in, and whether anything in it was never measured."""

    known: Fraction
    is_measured: bool

    @classmethod
    def of(cls, amounts: list[str | None]) -> Poured:
        measured = [_amount(raw) for raw in amounts if raw is not None]
        return cls(sum(measured, NOTHING), len(measured) == len(amounts))


@dataclass(frozen=True)
class Glass:
    full: Fraction
    mark: Fraction
    beside: Poured

    def at(self, height: Fraction) -> int:
        return (height >= self.mark) + (height > self.full)

    def reads(self, line: Poured) -> tuple[int | None, str | None]:
        """How high it stands for certain, and why it may stand higher."""
        low = self.at(line.known)
        if line.is_measured and self.beside.is_measured:
            high = self.at(line.known + self.beside.known)
        else:
            high = OVER
        if low == high:
            return low, None
        why = "unplaced" if line.is_measured else "no_amount"
        return (low if low > WITHIN else None), why


def against_limit(inp: Row) -> Row:
    """Rule 27.5: where a limit stands, with the room each of its lines has left."""
    limit, near = _part(inp["limit"]), _part(inp["nearAt"])
    base = NOTHING if inp["base"] is None else _amount(inp["base"])
    beside = Poured.of(inp["unplaced"])
    glass = Glass(base * limit, base * limit * near, beside) if base else None

    lines: dict[str, Poured] = {}
    for line in inp["lines"]:
        if line["key"] in lines:
            raise LimitError("a line is listed twice")
        lines[line["key"]] = Poured.of(line["amounts"])

    def standing(line: Poured) -> tuple[int | None, str | None]:
        return (None, "no_base") if glass is None else glass.reads(line)

    rows: list[Row] = []
    for key in sorted(lines, key=lambda key: (-lines[key].known, key)):
        line = lines[key]
        height, why = standing(line)
        measured = line.is_measured
        rows.append(
            {
                "key": key,
                "known": travels(line.known),
                "amount": travels(line.known) if measured else None,
                "share": travels(line.known / base) if base else None,
                "room": travels(glass.full - line.known) if glass and measured else None,
                "standing": None if height is None else SAID[height],
                "reason": why,
            }
        )

    # All that has no place could belong together in a line that nobody has named.
    seen = [standing(line) for line in lines.values()] + [standing(Poured(NOTHING, True))]
    heights = [height for height, _ in seen]
    worst = max((height for height in heights if height is not None), default=WITHIN)
    is_open = worst == WITHIN and None in heights
    reasons = {why for _, why in seen}
    return {
        "allowed": travels(glass.full) if glass else None,
        "standing": None if is_open else SAID[worst],
        "reason": next(
            (why for why in ("no_base", "no_amount", "unplaced") if why in reasons), None
        ),
        "lines": rows,
        "unplaced": travels(beside.known),
    }
