"""What a position paid in and received when a source states totals and no dates (docs/08, 18).

An implementation of its own, in exact fractions: the payments on record are a running account read
day by day, and a statement is a reading of the same account by somebody else. Where our own
reading comes to theirs, ours is the record; where it falls short, theirs stands up to its day and
our payments after that day are added. Nothing is shared with packages/calc/src/payments.ts.
"""

from __future__ import annotations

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
# A reading is good for its own day and the week after it: a close is not always on the last day.
DAYS_A_READING_IS_GOOD = 7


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


def _amount(raw: Any) -> Fraction | None:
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


def _following(statements: list[Row], on: date) -> Row | None:
    """The first reading after a day; None when nobody read the account again."""
    ahead = [
        day(s["asOf"])
        for s in statements
        if paid_in_as_stated(s) is not None and day(s["asOf"]) > on
    ]
    return in_force(statements, min(ahead)) if ahead else None


def next_falls_short(flows: list[Row], statements: list[Row], as_of: str) -> str | None:
    """The day of the first statement after a day, if it says that more was paid by then than we
    have on record; None if we hold it, or there is none.

    When it was paid nobody knows, so our own reading on the earlier day may be short as well.
    """
    first = _following(statements, day(as_of))
    return None if first is None or holds_from(first, flows) is not None else str(first["asOf"])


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
        }
    since = account(known, until, after=day(statement["asOf"]))

    def plus(stated: Fraction | None, more: Fraction) -> Fraction | None:
        return None if stated is None else stated + more

    return {
        "basis": "stated",
        "paidIn": statement["paidIn"] + since.paid_in,
        "received": plus(statement["distributions"], since.received),
        "recallable": plus(statement["recallable"], since.again),
        "statement": statement,
        "heldFrom": None,
    }


def _day_before_its_period(statement: Row) -> Row | None:
    """A statement of a period read backwards: how the account stood when the period began."""
    begins, went_in = statement.get("periodStart"), _amount(statement.get("contributionsInPeriod"))
    ends_in = paid_in_as_stated(statement)
    if begins is None or went_in is None or ends_in is None:
        return None
    if day(begins) > day(statement["asOf"]) or went_in > ends_in:
        return None
    ends_back, came_back = (
        _amount(statement["distributions"]),
        _amount(statement.get("distributionsInPeriod")),
    )
    began_back = None if ends_back is None or came_back is None else ends_back - came_back
    if began_back is not None and began_back < 0:
        return None
    return {
        "asOf": (day(begins) - timedelta(days=1)).isoformat(),
        "source": statement["source"],
        "paidIn": ends_in - went_in,
        "cost": None,
        "distributions": began_back,
        "recallable": None,
        "unfunded": None,
    }


def readings(statements: list[Row], source: str) -> list[Row]:
    """Every reading one source gives of the account. Its statements come first: of two readings
    of one day the first listed counts, and one somebody wrote down is worth more than ours."""
    own = [s for s in statements if s["source"] == source]
    return own + [r for r in map(_day_before_its_period, own) if r is not None]


def _told(
    book: list[Row], flows: list[Row], amount: str, start: date, end: date, speaks_last: bool
) -> Fraction | None:
    """What one source tells of an amount ("paidIn" or "received") that moved after one day and up
    to another; None when it does not tell.

    A day is as good as read within a week of a reading. Any other day lies on a stretch between
    two readings, and is as good as read when our own payments make up the whole of that stretch;
    or beyond the last reading, where ours are all there is if nobody else speaks after it.
    """
    if in_force(book, start) is None:
        return None

    def read(on: date) -> bool:
        behind = in_force(book, on)
        return behind is not None and (on - day(behind["asOf"])).days <= DAYS_A_READING_IS_GOOD

    def made_up(on: date) -> bool:
        behind, beyond = in_force(book, on), _following(book, on)
        if behind is None or beyond is None:
            return speaks_last and beyond is None
        ours = account(flows, day(beyond["asOf"]), after=day(behind["asOf"]))
        if amount == "paidIn":
            grew = beyond["paidIn"] - behind["paidIn"]
            return _same(grew, ours.paid_in) or _same(grew, ours.paid_in + ours.beside)
        if beyond["distributions"] is None or behind["distributions"] is None:
            return False
        return _same(beyond["distributions"] - behind["distributions"], ours.received)

    # From a day nobody read, our own payments lead to the next one somebody did.
    so_far, reached = Fraction(0), start
    if not read(start):
        if not made_up(start):
            return None
        beyond = _following(book, start)
        reached = end if beyond is None else min(end, day(beyond["asOf"]))
        ours = account(flows, reached, after=start)
        so_far = ours.paid_in if amount == "paidIn" else ours.received
        if reached == end:
            return so_far
    if not read(end) and not made_up(end):
        return None
    opening = totals(flows, book, reached.isoformat())[amount]
    closing = totals(flows, book, end.isoformat())[amount]
    return None if opening is None or closing is None else so_far + closing - opening


def _in_force_since(statements: list[Row], now: Row, opens: str, as_of: str) -> list[Row] | None:
    """The readings by a day of the source we go by, if it read the account after another day."""
    statement = now["statement"]
    if now["basis"] == "dated" or day(statement["asOf"]) <= day(opens):
        return None
    given = [s for s in statements if day(s["asOf"]) <= day(as_of)]
    return readings(given, statement["source"])


def moved(
    flows: list[Row], statements: list[Row], now: Row, opens: str, as_of: str
) -> tuple[Fraction, Fraction]:
    """What went into a value and came out of it between the day it opens on and another day.

    Our own payments in between, unless a later statement counted some we do not have: then what
    that source tells of the time between, and our own again for what it does not tell.
    """
    ours = account(flows, day(as_of), after=day(opens))
    book = _in_force_since(statements, now, opens, as_of)
    if book is None:
        return ours.paid_in, ours.received
    went_in = _told(book, flows, "paidIn", day(opens), day(as_of), True)
    came_back = _told(book, flows, "received", day(opens), day(as_of), True)
    return (
        ours.paid_in if went_in is None else went_in,
        ours.received if came_back is None else came_back,
    )


def most_back(
    flows: list[Row], statements: list[Row], now: Row, opens: str | None, as_of: str
) -> Fraction:
    """What came back after a day, or from the start; the most it can be where nobody can say."""
    everything = account(flows, day(as_of))
    if opens is None:
        return everything.received if now["received"] is None else Fraction(now["received"])
    ours = account(flows, day(as_of), after=day(opens)).received
    book = _in_force_since(statements, now, opens, as_of)
    if book is None or now["received"] is None:
        return ours
    told = _told(book, flows, "received", day(opens), day(as_of), True)
    if told is not None:
        return told
    # All that is stated, but for what had come by then: as that source read it, or on our books.
    by_then: Fraction | None = totals(flows, book, opens)["received"]
    if by_then is None:
        by_then = account(flows, day(opens)).received
    return max(ours, Fraction(now["received"]) - by_then)


def between(
    flows: list[Row], statements: list[Row], now: Row, whole: bool, start: str, end: str
) -> tuple[Fraction | None, Fraction | None]:
    """What moved after one day and up to another, for a line that runs from one to the other.

    `now` is the account on the last day and `whole` says that nothing before it is missing. Ours
    counts while it is whole and no later reading of the source we go by says otherwise; else what
    one source tells of both days; else nobody knows.
    """
    statement = now["statement"]
    doubted = False
    if statement is not None and (day(end) - day(statement["asOf"])).days > DAYS_A_READING_IS_GOOD:
        beyond = _following(readings(statements, statement["source"]), day(end))
        doubted = beyond is not None and holds_from(beyond, flows) is None
    if whole and now["basis"] == "dated" and not doubted:
        since = day(start)
        first = in_force(statements, since)
        if first is not None:
            # What the statement of the first day had already counted is not counted again.
            until_end = [f for f in flows if day(f["date"]) <= day(end)]
            since = max(since, day(holds_from(first, until_end) or start))
        ours = account(flows, day(end), after=since)
        return ours.paid_in, ours.received
    best: tuple[Fraction | None, Fraction | None] | None = None
    ours_by = None if statement is None else statement["source"]
    for source in sorted(SOURCES, key=lambda s: s != ours_by):
        book = readings(statements, source)
        told = (
            _told(book, flows, "paidIn", day(start), day(end), source == ours_by),
            _told(book, flows, "received", day(start), day(end), source == ours_by),
        )
        if None not in told:
            return told
        best = best or told
    return best or (None, None)
