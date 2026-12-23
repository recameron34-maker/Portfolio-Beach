"""What a vehicle has left to invest (docs/08 section 27, rule 27.4), in exact fractions.

Everything a vehicle holds has an envelope with its name on it. Money goes into the envelope when
it is promised or paid, comes out of it only when nobody can ask for it any more, and what is left
of what the clients committed is what stands in no envelope. Nothing here shares code with
packages/calc/src/capital.ts.
"""

from __future__ import annotations

from dataclasses import dataclass
from fractions import Fraction
from itertools import groupby
from typing import Any

from calc_check.payments import BESIDE, PAID_IN, day, size
from calc_check.suggestion import travels

Row = dict[str, Any]

NOTHING = Fraction(0)
# Shares given as rounded percentages may miss the whole by this much before a client is missing.
MAY_MISS = Fraction(1, 200)


class CapitalError(ValueError):
    def __init__(self, message: str) -> None:
        super().__init__(message)
        self.code = "invalid_capital"


def _amount(raw: str) -> Fraction:
    value = Fraction(raw)
    if value < 0:
        raise CapitalError("an amount of what a vehicle has left cannot be below zero")
    return value


@dataclass(frozen=True)
class Envelope:
    """What is set aside for one holding, and how much of it has been paid."""

    paid_in: Fraction
    beside: Fraction
    came_back: Fraction
    set_aside: Fraction

    @property
    def out(self) -> Fraction:
        """Paid and not to be asked for again."""
        return self.paid_in - self.came_back

    def as_it_travels(self) -> Row:
        return {
            "paidIn": travels(self.paid_in),
            "fees": travels(self.beside),
            "cameBack": travels(self.came_back),
            "promised": travels(self.set_aside - self.out),
            "takes": travels(self.set_aside + self.beside),
        }


def _nothing_known(promised: Fraction, counts: bool) -> Row:
    return {
        "paidIn": None,
        "fees": travels(NOTHING),
        "cameBack": travels(NOTHING),
        "promised": travels(promised),
        "takes": travels(promised) if counts else None,
    }


def _moves(flow: Row) -> Fraction:
    """What a payment puts into the holding, or gives back to be asked for again."""
    if flow["kind"] in PAID_IN:
        return size(flow)
    return -size(flow) if flow["kind"] == "recallable" else NOTHING


def _read(known: Row) -> tuple[Envelope, bool]:
    """The envelope as far as the payments fill it, and whether what came back is known."""
    if known["by"] == "totals":
        paid_in = _amount(known["paidIn"])
        back = known["recallable"]
        came_back = NOTHING if back is None else _amount(back)
        return Envelope(paid_in, NOTHING, came_back, paid_in), back is not None
    flows = sorted(known["flows"], key=lambda flow: str(flow["date"]))
    out = set_aside = NOTHING
    for _, of_the_day in groupby(flows, key=lambda flow: day(flow["date"])):
        out += sum((_moves(flow) for flow in of_the_day), NOTHING)
        set_aside = max(set_aside, out)
    paid_in = sum((size(f) for f in flows if f["kind"] in PAID_IN), NOTHING)
    beside = sum((size(f) for f in flows if f["kind"] in BESIDE), NOTHING)
    return Envelope(paid_in, beside, paid_in - out, set_aside), True


def _with(envelope: Envelope, set_aside: Fraction, came_back: Fraction | None = None) -> Envelope:
    back = envelope.came_back if came_back is None else came_back
    return Envelope(envelope.paid_in, envelope.beside, back, set_aside)


def investment_takes(inp: Row) -> Row:
    """Rule 27.4 for an investment in a company."""
    called = _amount(inp["called"])
    got = NOTHING if inp["allocated"] is None else _amount(inp["allocated"])
    if inp["paid"] is None:
        return _nothing_known(NOTHING, counts=False)
    envelope, _ = _read(inp["paid"])
    asked = envelope.out + called
    whole = asked if inp["isSold"] else max(envelope.set_aside, got, asked)
    return _with(envelope, whole).as_it_travels()


def commitment_takes(inp: Row) -> Row:
    """Rule 27.4 for a commitment to a fund."""
    whole = _amount(inp["amount"])
    if inp["paid"] is None:
        sold = inp["isSold"]
        return _nothing_known(NOTHING if sold else whole, counts=not sold)
    envelope, back_is_known = _read(inp["paid"])
    still = None if inp["unfunded"] is None else max(Fraction(inp["unfunded"]), NOTHING)
    if still is not None and not back_is_known:
        # The fund may ask for more than the rest of the commitment only if some of it came back.
        beyond = envelope.paid_in + still - whole
        envelope = _with(envelope, envelope.set_aside, max(beyond, NOTHING))
    if inp["isSold"]:
        return _with(envelope, envelope.out).as_it_travels()
    if still is None:
        return _with(envelope, max(whole, envelope.out)).as_it_travels()
    return _with(envelope, envelope.out + still).as_it_travels()


def _clients(rows: list[Row], as_of: str) -> tuple[Fraction, str | None, Fraction | None]:
    """What is committed by the day, why one is missing, and what the shares of all come to."""
    here = [_amount(row["amount"]) for row in rows if day(row["date"]) <= day(as_of)]
    shares = [_amount(row["share"]) for row in rows if row["share"] is not None]
    whole = sum(shares, NOTHING) if rows and len(shares) == len(rows) else None
    if not here:
        return NOTHING, "none", whole
    is_short = whole is not None and abs(whole - 1) > MAY_MISS
    return sum(here, NOTHING), "not_whole" if is_short else None, whole


def capital_left(inp: Row) -> Row:
    """Rule 27.4: what stands in no envelope of what the clients of a vehicle committed."""
    on_record, missing, shares = _clients(inp["clients"], inp["asOf"])
    held = [investment_takes(row) for row in inp["investments"]]
    held += [commitment_takes(row) for row in inp["commitments"]]

    def of(part: str) -> Fraction:
        return sum((Fraction(row[part]) for row in held if row[part] is not None), NOTHING)

    deals = sum((_amount(deal) for deal in inp["deals"]), NOTHING)
    kept = None if inp["reserve"] is None else _amount(inp["reserve"])
    is_known = all(row["takes"] is not None for row in held)
    in_envelopes = of("takes") + deals + (kept or NOTHING) if is_known else None
    left = None if missing or in_envelopes is None else on_record - in_envelopes
    return {
        "committed": None if missing else travels(on_record),
        "committedOnRecord": travels(on_record),
        "clients": missing,
        "shares": travels(shares),
        "paidIn": travels(of("paidIn")) if is_known else None,
        "fees": travels(of("fees")),
        "cameBack": travels(of("cameBack")),
        "promised": travels(of("promised")),
        "deals": travels(deals),
        "reserve": travels(kept),
        "taken": travels(in_envelopes),
        "left": travels(left),
        "leftShare": None if left is None or on_record == 0 else travels(left / on_record),
    }
