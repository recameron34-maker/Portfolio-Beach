"""A position's value and its cash on one date (docs/08 section 2, "Value on a date").

An implementation of its own, in exact fractions on calendar dates: the last Locked mark is an
account that opens on the day it is counted from, payments in are added to it and money back is
taken out, and the IRR ends in that opening balance on that day. The TypeScript library
(packages/calc/src/value.ts) states the same rule over its own sums; nothing is shared.
"""

from __future__ import annotations

from datetime import date
from decimal import Decimal, localcontext
from fractions import Fraction
from typing import Any

from calc_check import CTX, rollup
from calc_check.irr import Flow
from calc_check.suggestion import travels

Row = dict[str, Any]

# What a flow of each kind is to us: paid into the value, received out of it, or paid beside it.
PAID_IN = ("contribution",)
RECEIVED = ("distribution", "recallable", "interest", "principal")
BESIDE = ("fee", "expense")

# A call is paid within about two weeks of its notice: a month after a mark is well past that.
DAYS_TO_PAY = 30


def _day(iso: str) -> date:
    return date.fromisoformat(iso)


def _size(flow: Row) -> Fraction:
    """The size of a stored flow: money out is stored below zero, money in above."""
    return abs(Fraction(flow["amount"]))


def _decimal(value: Fraction) -> Decimal:
    with localcontext(CTX):
        return Decimal(value.numerator) / Decimal(value.denominator)


def latest_locked(marks: list[Row], as_of: str) -> Row | None:
    """The latest Locked mark dated on or before a day; of two with one date, the first listed."""
    counts = [m for m in marks if m["state"] == "Locked" and _day(m["periodEnd"]) <= _day(as_of)]
    if not counts:
        return None
    last = max(_day(m["periodEnd"]) for m in counts)
    return next(m for m in counts if _day(m["periodEnd"]) == last)


def value_on_date(mark: Row, flows: list[Row], as_of: str) -> tuple[Fraction, Row]:
    """What a mark is worth on a later day, and the account it was worked out on."""
    opening = Fraction(mark["fairValue"])
    known = [f for f in flows if _day(f["date"]) <= _day(as_of)]
    opens = mark["periodEnd"]
    moved = sorted(_day(f["date"]) for f in known if f["kind"] not in BESIDE)
    payments = sorted(_day(f["date"]) for f in known if f["kind"] in PAID_IN)
    # A mark above zero with no money in or out before it is what the first payment bought, when
    # that payment follows within the month. Otherwise it rests on payments nobody recorded.
    if opening > 0 and payments and moved[0] > _day(opens):
        if (payments[0] - _day(opens)).days <= DAYS_TO_PAY:
            opens = payments[0].isoformat()
    since = [f for f in known if _day(f["date"]) > _day(opens)]
    paid_in = sum((_size(f) for f in since if f["kind"] in PAID_IN), Fraction(0))
    received = sum((_size(f) for f in since if f["kind"] in RECEIVED), Fraction(0))
    balance = opening + paid_in - received
    return max(balance, Fraction(0)), {
        "amount": opening,
        "date": mark["periodEnd"],
        "countedFrom": opens,
        "paidInSince": paid_in,
        "receivedSince": received,
        "usedUp": balance < 0,
    }


def position_on_date(inp: Row) -> Row:
    """What a position has paid in, received and is worth on a day, and what its IRR runs over."""
    flows = [f for f in inp["flows"] if _day(f["date"]) <= _day(inp["asOf"])]
    signed: list[Flow] = [
        (f["date"], _decimal(_size(f) if f["kind"] in RECEIVED else -_size(f))) for f in flows
    ]
    nav: Fraction | None = Fraction(0)
    reported: Row | None = None
    if inp["isActive"]:
        mark = latest_locked(inp["marks"], inp["asOf"])
        if mark is None:
            nav = None
        else:
            nav, reported = value_on_date(mark, flows, inp["asOf"])
    runs_over = signed
    if reported is not None and not reported["usedUp"]:
        opens = reported["countedFrom"]
        runs_over = [f for f in signed if _day(f[0]) <= _day(opens)]
        runs_over.append((opens, _decimal(reported["amount"])))
    return {
        "paidIn": sum((_size(f) for f in flows if f["kind"] in PAID_IN), Fraction(0)),
        "received": sum((_size(f) for f in flows if f["kind"] in RECEIVED), Fraction(0)),
        "nav": nav,
        "reported": reported,
        "returnFlows": runs_over,
    }


def reported_as_it_travels(reported: Row | None) -> Row | None:
    if reported is None:
        return None
    money = ("amount", "paidInSince", "receivedSince")
    return {key: travels(v) if key in money else v for key, v in reported.items()}


def pooled_figures(positions: list[Row]) -> Row:
    """The pooled returns of positions worked out on one day, as they travel."""
    held = [p["nav"] for p in positions]
    nav = None if None in held else sum(held, Fraction(0))
    pool = rollup.pooled(
        len(positions),
        _decimal(sum((p["paidIn"] for p in positions), Fraction(0))),
        _decimal(sum((p["received"] for p in positions), Fraction(0))),
        None if nav is None else _decimal(nav),
        [flow for p in positions for flow in p["returnFlows"]],
    )
    return {
        key: travels(Fraction(value)) if isinstance(value, Decimal) else value
        for key, value in pool.items()
    }


def answers(inp: Row) -> Row:
    """Each position on its day, and each pool, as the fixture and the cross-check state them."""

    def on(name: str, as_of: str) -> Row:
        return position_on_date({**inp["positions"][name], "asOf": as_of})

    cases = [on(c["position"], c["asOf"]) for c in inp["cases"]]
    return {
        "cases": [
            {**pooled_figures([p]), "reported": reported_as_it_travels(p["reported"])}
            for p in cases
        ],
        "pools": [
            pooled_figures([on(name, pool["asOf"]) for name in pool["positions"]])
            for pool in inp["pools"]
        ],
    }
