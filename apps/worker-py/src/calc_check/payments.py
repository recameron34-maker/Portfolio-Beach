"""What a position paid in and received when a source states totals and no dates (docs/08, 18).

An implementation of its own, in exact fractions: the payments on record are a running account read
day by day, and a statement is a reading of the same account by somebody else. Where our own
reading comes to theirs, ours is the record; where it falls short, theirs stands up to its day and
our payments after that day are added. Nothing is shared with packages/calc/src/payments.ts.
"""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass
from datetime import date, timedelta
from fractions import Fraction
from typing import Any

Row = dict[str, Any]

# What a flow of each kind is to us: paid into the value, received out of it, or paid beside it.
PAID_IN = ("contribution",)
RECEIVED = ("distribution", "recallable", "interest", "principal")
BESIDE = ("fee", "expense")

# A manager's own account of us counts before a schedule somebody kept, on one day.
SOURCES = ("capital_account", "schedule")
# Two readings of one account may differ by this share of what is stated, and
LEEWAY = Fraction(2, 100)
# a statement may already hold a payment that is made up to this many days after its own.
DAYS_AHEAD = 30


def day(iso: str) -> date:
    return date.fromisoformat(iso)


def size(flow: Row) -> Fraction:
    """The size of a stored flow: money out is stored below zero, money in above."""
    return abs(Fraction(flow["amount"]))


@dataclass(frozen=True)
class Account:
    """Our own payments over a span of days."""

    paid_in: Fraction
    beside: Fraction
    received: Fraction
    again: Fraction


def account(flows: list[Row], until: date, after: date = date.min) -> Account:
    """The payments on record after one day and up to another."""
    inside = [f for f in flows if after < day(f["date"]) <= until]

    def of(*kinds: str) -> Fraction:
        return sum((size(f) for f in inside if f["kind"] in kinds), Fraction(0))

    return Account(of(*PAID_IN), of(*BESIDE), of(*RECEIVED), of("recallable"))


def _amount(raw: str | None) -> Fraction | None:
    return None if raw is None else Fraction(raw)


def paid_in_as_stated(statement: Row) -> Fraction | None:
    """What a statement says went in; the cost still in place, while it says nothing came back."""
    if statement["paidIn"] is not None:
        return Fraction(statement["paidIn"])
    if statement["cost"] is None or statement["distributions"] is None:
        return None
    return None if Fraction(statement["distributions"]) != 0 else Fraction(statement["cost"])


def latest(statements: list[Row], until: date) -> Row | None:
    """The last of some statements on or before a day, the manager's own first."""
    read = [s for s in statements if day(s["asOf"]) <= until]
    if not read:
        return None
    # The later day first and, on one day, the source listed first.
    return max(read, key=lambda s: (day(s["asOf"]), -SOURCES.index(s["source"])))


def in_force(statements: list[Row], until: date) -> Row | None:
    """The statement whose totals count on a day, its amounts as fractions; None with none."""
    chosen = latest([s for s in statements if paid_in_as_stated(s) is not None], until)
    if chosen is None:
        return None
    return {
        "asOf": chosen["asOf"],
        "source": chosen["source"],
        "paidIn": paid_in_as_stated(chosen),
        "distributions": _amount(chosen["distributions"]),
        "recallable": _amount(chosen["recallable"]),
        "unfunded": _amount(chosen["unfunded"]),
    }


def _short(stated: Fraction, ours: Fraction) -> bool:
    """Our reading is short of a stated total by more than the leeway."""
    return stated - ours > LEEWAY * stated


def _same(stated: Fraction, ours: Fraction) -> bool:
    return abs(stated - ours) <= LEEWAY * stated


def holds_from(statement: Row, flows: list[Row]) -> str | None:
    """The day our own account comes to what a statement says; None when it never does.

    On the statement's day we may hold more than it says. On one of the days after it, a payment
    the statement had already counted has to bring us to just what it says.
    """
    stated_in, stated_back = statement["paidIn"], statement["distributions"]
    first = day(statement["asOf"])
    ours = account(flows, first)
    paid_done = not _short(stated_in, ours.paid_in + ours.beside)
    back_done = stated_back is None or not _short(stated_back, ours.received)
    if paid_done and back_done:
        return str(statement["asOf"])
    for ahead in range(1, DAYS_AHEAD + 1):
        then = account(flows, first + timedelta(days=ahead))
        paid = _same(stated_in, then.paid_in) or _same(stated_in, then.paid_in + then.beside)
        paid = paid or (paid_done and then.paid_in == ours.paid_in)
        back = stated_back is None or _same(stated_back, then.received)
        back = back or (back_done and then.received == ours.received)
        if paid and back:
            return (first + timedelta(days=ahead)).isoformat()
    return None


def _in_total_to(
    stated: Fraction | None, first: date, ours: Callable[[date], list[Fraction]]
) -> str:
    """The last day whose payments a stated total holds; those after it are added to it.

    The statement's own, unless our account is short of the total then and a payment of the month
    after brings it there: that payment was in the total all along. An account with nothing in it
    by the statement's day cannot show that.
    """
    if stated is None or ours(first)[0] == 0 or not _short(stated, max(ours(first))):
        return first.isoformat()
    month = (first + timedelta(days=n) for n in range(1, DAYS_AHEAD + 1))
    return next((d for d in month if any(_same(stated, o) for o in ours(d))), first).isoformat()


def next_falls_short(flows: list[Row], statements: list[Row], as_of: str) -> bool:
    """The first statement after a day says that more was paid by its own than we have on record.

    When it was paid nobody knows, so our own reading on the earlier day may be short as well.
    """
    ahead = [
        day(s["asOf"])
        for s in statements
        if paid_in_as_stated(s) is not None and day(s["asOf"]) > day(as_of)
    ]
    if not ahead:
        return False
    first = in_force(statements, min(ahead))
    return first is not None and holds_from(first, flows) is None


def totals(flows: list[Row], statements: list[Row], as_of: str) -> Row:
    """What was paid in and received by a day, and whose reading of the account that is."""
    until = day(as_of)
    statement = in_force(statements, until)
    known = [f for f in flows if day(f["date"]) <= until]
    held_from = None if statement is None else holds_from(statement, known)
    if statement is None or held_from is not None:
        ours = account(known, until)
        return {
            "basis": "dated",
            "paidIn": ours.paid_in,
            "received": ours.received,
            "recallable": ours.again,
            "statement": statement,
            "heldFrom": held_from,
            "addedAfter": None,
        }
    first = day(statement["asOf"])

    def paid(d: date) -> list[Fraction]:
        ours = account(known, d)
        return [ours.paid_in, ours.paid_in + ours.beside]

    # Each total is added to from a day of its own: the one it holds our payments up to.
    paid_to = _in_total_to(statement["paidIn"], first, paid)
    back_to = _in_total_to(
        statement["distributions"], first, lambda d: [account(known, d).received]
    )
    back = account(known, until, after=day(back_to))

    def plus(stated: Fraction | None, more: Fraction) -> Fraction | None:
        return None if stated is None else stated + more

    return {
        "basis": "stated",
        "paidIn": statement["paidIn"] + account(known, until, after=day(paid_to)).paid_in,
        "received": plus(statement["distributions"], back.received),
        "recallable": plus(statement["recallable"], back.again),
        "statement": statement,
        "heldFrom": None,
        "addedAfter": (paid_to, back_to),
    }


def moved(
    flows: list[Row], statements: list[Row], now: Row, opens: str, as_of: str
) -> tuple[Fraction, Fraction]:
    """What went into a value and came out of it between the day it opens on and another day.

    Our own payments in between, unless a later statement counted some we do not have: then the
    same source's two readings, one on or before the opening day, tell what moved between them.
    """
    ours = account(flows, day(as_of), after=day(opens))
    statement = now["statement"]
    if now["basis"] == "dated" or day(statement["asOf"]) <= day(opens):
        return ours.paid_in, ours.received
    same = [s for s in statements if s["source"] == statement["source"]]
    then = totals(flows, same, opens)
    if then["statement"] is None:
        return ours.paid_in, ours.received
    both = now["received"] is not None and then["received"] is not None
    return (
        now["paidIn"] - then["paidIn"],
        now["received"] - then["received"] if both else ours.received,
    )
