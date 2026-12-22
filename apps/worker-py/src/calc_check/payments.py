"""What a position paid in and received when a source states totals and no dates (docs/08, 18).

An implementation of its own, in exact fractions: the payments on record are a running account read
day by day, and a statement is a reading of the same account by somebody else. Where our own
reading comes to theirs, ours is the record; where it falls short, theirs stands up to its day and
our payments after that day are added. Nothing is shared with packages/calc/src/payments.ts.
"""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass, replace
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
# Once the last of those is made, the two readings are no further apart than this share.
CLOSE = Fraction(1, 1000)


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


def _same(stated: Fraction, ours: Fraction, off: Fraction = Fraction(0)) -> bool:
    """Our reading is what is stated, or more than that by no more than what may be off it."""
    return -LEEWAY * stated <= ours - stated <= LEEWAY * stated + off


# The ways our own account reads for one of a statement's two totals, the plain one first.
Ways = Callable[[Account], list[Fraction]]


def _went_in(ours: Account) -> list[Fraction]:
    return [ours.paid_in, ours.paid_in + ours.beside]


def _came_back(ours: Account) -> list[Fraction]:
    return [ours.received]


def _off(statement: Row, ours: Account) -> Fraction:
    """How much less than what went in a statement may give: nothing, unless it gives what is left.

    That is less by the part of what came back that was taken off the cost, some of it or all.
    """
    if not statement.get("atCost"):
        return Fraction(0)
    return ours.received if statement["distributions"] is None else statement["distributions"]


def holds_from(statement: Row, flows: list[Row]) -> str | None:
    """The day our own account comes to what a statement says; None when it never does.

    On the statement's day we may hold more than it says. On one of the days after it, a payment
    the statement had already counted has to bring us to just what it says. A total it leaves out
    asks nothing of us. What is left at cost tells of a call only while we are short of it.
    """
    stated_in, stated_back = statement["paidIn"], statement["distributions"]
    first = day(statement["asOf"])
    ours = account(flows, first)
    paid_done = stated_in is None or not _short(stated_in, ours.paid_in + ours.beside)
    back_done = stated_back is None or not _short(stated_back, ours.received)
    if paid_done and back_done:
        return str(statement["asOf"])
    for ahead in range(1, DAYS_AHEAD + 1):
        then = account(flows, first + timedelta(days=ahead))
        off = Fraction(0) if paid_done else _off(statement, then)
        paid = stated_in is None or any(_same(stated_in, o, off) for o in _went_in(then))
        paid = paid or (paid_done and then.paid_in == ours.paid_in)
        back = stated_back is None or _same(stated_back, then.received)
        back = back or (back_done and then.received == ours.received)
        if paid and back:
            return (first + timedelta(days=ahead)).isoformat()
    return None


def _comes_to(statement: Row, what: str, flows: list[Row], ways: Ways) -> date | None:
    """The day our account comes to one of a statement's two totals; None when it never does.

    That is the statement's own, unless we are short of it then and a payment of the month after
    brings us to just that: that payment was in the total all along.
    """
    stated, first = statement[what], day(statement["asOf"])
    if stated is None or not _short(stated, max(ways(account(flows, first)))):
        return first
    for ahead in range(1, DAYS_AHEAD + 1):
        then = account(flows, first + timedelta(days=ahead))
        off = _off(statement, then) if what == "paidIn" else Fraction(0)
        if any(_same(stated, o, off) for o in ways(then)):
            return first + timedelta(days=ahead)
    return None


def short_of(statement: Row, flows: list[Row]) -> tuple[bool, bool]:
    """Whether our account never comes to what a statement says went in, and to what came back."""
    return (
        _comes_to(statement, "paidIn", flows, _went_in) is None,
        _comes_to(statement, "distributions", flows, _came_back) is None,
    )


def _held_to(statement: Row, flows: list[Row]) -> tuple[date, date]:
    """The last day whose payments each of a statement's two totals already held.

    Money that had come back came of a call: with none in our account by the statement's day, a
    first one of ours is another. And an empty account cannot show that a receipt was counted.
    """
    first = day(statement["asOf"])
    ours = account(flows, first)
    called = ours.paid_in != 0
    another = not called and bool(statement["distributions"])
    in_to = None if another else _comes_to(statement, "paidIn", flows, _went_in)
    begun = called or ours.received != 0
    back_to = _comes_to(statement, "distributions", flows, _came_back) if begun else None
    return in_to or first, back_to or first


def _holds_about(statement: Row, flows: list[Row]) -> tuple[date, date]:
    """The last days whose payments in, and whose payments out, a statement held, by the leeway.

    One day for both when our account comes to the statement on it, else a day for each total. What
    it leaves out it cannot have counted ahead: that it holds up to its own day.
    """
    met, own = holds_from(statement, flows), day(statement["asOf"])
    if met is None:
        return _held_to(statement, flows)
    return (
        own if statement["paidIn"] is None else day(met),
        own if statement["distributions"] is None else day(met),
    )


def _reads_just(statement: Row, what: str, flows: list[Row], ways: Ways, by: date) -> date | None:
    """The first day, up to another, on which our account reads just what a total is; or None.

    The leeway calls a total ours while a small payment it held is still to be made. On the day of
    that payment nothing is left between the two readings but a rounding.
    """
    stated, first = Fraction(statement[what]), day(statement["asOf"])
    for ahead in range(min((by - first).days, DAYS_AHEAD) + 1):
        then = first + timedelta(days=ahead)
        if any(abs(ours - stated) <= CLOSE * stated for ours in ways(account(flows, then))):
            return then
    return None


def _holds_up_to(
    statement: Row, flows: list[Row], by: tuple[date, date] = (date.max, date.max)
) -> tuple[date, date]:
    """The last days whose payments in, and whose payments out, a statement already held.

    Where the leeway calls a total ours, the day we read just that total shows which payment was the
    last it held; the days up to `by` are read. All we have on file is read for it, whichever day is
    asked about: a payment is no news while a later one is due.
    """
    in_to, back_to = _holds_about(statement, flows)

    def last(what: str, ways: Ways, about: date, until: date) -> date:
        stated = statement[what]
        if stated is None or _short(stated, max(ways(account(flows, about)))):
            return about
        return _reads_just(statement, what, flows, ways, until) or about

    return (
        last("paidIn", _went_in, in_to, by[0]),
        last("distributions", _came_back, back_to, by[1]),
    )


def _carried(statement: Row, flows: list[Row], until: date) -> tuple[Fraction | None, ...]:
    """A statement's two totals on a later day: our payments they did not hold are added."""
    in_to, back_to = _holds_up_to(statement, flows)
    paid_in, back = statement["paidIn"], statement["distributions"]
    return (
        None if paid_in is None else paid_in + account(flows, until, after=in_to).paid_in,
        None if back is None else back + account(flows, until, after=back_to).received,
    )


def _said_on(statements: list[Row], on: str) -> Row:
    """What the statements of one day say between them of the two sums, the manager's own first.

    While none of them says what was paid in, what one has left at cost is read for it.
    """
    same_day = [s for s in statements if s["asOf"] == on]
    told = in_force(same_day, day(on))
    at_cost = latest([s for s in same_day if s["cost"] is not None], day(on))
    came_back = latest([s for s in same_day if s["distributions"] is not None], day(on))
    left = None if at_cost is None else Fraction(at_cost["cost"])
    return {
        "asOf": on,
        "paidIn": left if told is None else told["paidIn"],
        "distributions": None if came_back is None else Fraction(came_back["distributions"]),
        "atCost": told is None,
    }


def held_by_a_value(
    statements: list[Row], flows: list[Row], on: str, by: tuple[date, date]
) -> tuple[tuple[date, date], tuple[date, date]]:
    """The last days whose payments in, and whose payments out, a value of a day already holds.

    Those of the statements of that day, whichever one counts now, and the same by the leeway
    alone. `by` are the last days whose payments the totals beside the value hold: a small payment
    still to be made after those is in neither.
    """
    said = _said_on(statements, on)
    return _holds_up_to(said, flows, by), _holds_about(said, flows)


def _asked(what: str, statements: list[Row], until: date) -> Row | None:
    """The last statement to give something by a day, or else the first to give it later."""
    giving = [s for s in statements if s[what] is not None]
    if not giving:
        return None
    return latest(giving, max(until, min(day(s["asOf"]) for s in giving)))


def _known(
    total: Fraction,
    said: Row,
    until: date,
    ours: Callable[[date], list[Fraction]],
    off: Callable[[date], Fraction] = lambda _: Fraction(0),
) -> bool:
    """We come to what a statement gives of something, so it tells of nothing we do not know.

    We are read on the statement's day and through the month after it, but not past the day we are
    asked about, unless the statement is of a later day itself.
    """
    first = day(said["asOf"])
    if not _short(total, max(ours(first))):
        return True
    month = first + timedelta(days=DAYS_AHEAD)
    last = month if first > until else min(month, until)
    later = (first + timedelta(days=n) for n in range(1, (last - first).days + 1))
    return any(_same(total, o, off(on)) for on in later for o in ours(on))


def _more_back(statements: list[Row], until: date, ours: Callable[[date], Fraction]) -> str | None:
    """The day of a statement that says more came back than we ever come to; None with none."""
    said = _asked("distributions", statements, until)
    if said is None or _known(Fraction(said["distributions"]), said, until, lambda on: [ours(on)]):
        return None
    return str(said["asOf"])


def _ours_by(flows: list[Row], now: Row) -> Callable[[date], Account]:
    """Our account by a day as far as we know it: stated totals stand for the payments they hold."""

    def ours(on: date) -> Account:
        own = account(flows, on)
        if now["basis"] == "dated":
            return own
        counts = now["statement"]
        in_to, back_to = map(day, now["addedAfter"])
        back = counts["distributions"] or Fraction(0)
        return replace(
            own,
            paid_in=counts["paidIn"] + account(flows, on, after=in_to).paid_in,
            received=back + account(flows, on, after=back_to).received,
        )

    return ours


def told_next(flows: list[Row], statements: list[Row], now: Row, as_of: str) -> Row | None:
    """The first statement after a day to say what was paid in, and which totals we fall short of.

    When the rest was paid nobody knows, so our own reading on the earlier day may be short as
    well. Each total by itself: the two need not be ours on one day for every payment to be ours.
    """
    until = day(as_of)
    days = [day(s["asOf"]) for s in statements if paid_in_as_stated(s) is not None]
    later = min((d for d in days if d > until), default=None)
    if later is None:
        return None
    said = in_force(statements, later)
    assert said is not None
    ours = _ours_by(flows, now)

    def short(what: str, ways: Ways) -> bool:
        return not _known(said[what], said, until, lambda on: ways(ours(on)))

    # What nobody has said came back is open by the earlier day whatever is said of it later.
    told = said["distributions"] is not None and now["received"] is not None
    return {
        "asOf": str(said["asOf"]),
        "paidIn": short("paidIn", _went_in),
        "received": told and short("distributions", _came_back),
    }


def more_left_at_cost(flows: list[Row], statements: list[Row], now: Row, as_of: str) -> str | None:
    """The day of a statement that leaves out what was paid in and has more left at cost than that.

    What is left was paid in once, whatever came back of it, and each return leaves less: every
    one by the day is asked, and the last to show it named. Asked of the statements between the
    last to say what was paid in and the next; where one counts already, only by the day itself.
    """
    # Interest may have been added to what a loan has left at cost, and was never paid in.
    if any(f["kind"] in ("interest", "principal") and size(f) != 0 for f in flows):
        return None
    until = day(as_of)
    told = [day(s["asOf"]) for s in statements if paid_in_as_stated(s) is not None]
    after = max((d for d in told if d <= until), default=date.min)
    before = min((d for d in told if d > until), default=date.max)
    if now["statement"] is not None:
        before = until + timedelta(days=1)
    ours = _ours_by(flows, now)

    def shows(said: Row) -> bool:
        back = _amount(said["distributions"])
        return not _known(
            Fraction(said["cost"]),
            said,
            until,
            lambda on: _went_in(ours(on)),
            lambda on: ours(on).received if back is None else back,
        )

    between = [s for s in statements if after < day(s["asOf"]) < before and s["cost"] is not None]
    by_then = [s for s in between if day(s["asOf"]) <= until]
    first_later = _asked("cost", between, until)
    asked = by_then or ([] if first_later is None else [first_later])
    said = latest([s for s in asked if shows(s)], date.max)
    return None if said is None else str(said["asOf"])


def totals(flows: list[Row], statements: list[Row], as_of: str) -> Row:
    """What was paid in and received by a day, and whose reading of the account that is.

    Payments and statements of a later day are handed on as well. They count for nothing here but
    for `moreBack`: the day of a statement that says more came back than the reading that counts.
    """
    until = day(as_of)
    statement = in_force(statements, until)
    known = [f for f in flows if day(f["date"]) <= until]
    if statement is None or holds_from(statement, known) is not None:
        ours = account(known, until)
        return {
            "basis": "dated",
            "paidIn": ours.paid_in,
            "received": ours.received,
            "recallable": ours.again,
            "statement": statement,
            "heldTo": None if statement is None else _holds_up_to(statement, flows),
            "addedAfter": None,
            "moreBack": _more_back(statements, until, lambda on: account(flows, on).received),
        }
    # Each total is added to from a day of its own: the last one whose payments it holds.
    in_to, back_to = _holds_up_to(statement, flows)
    paid_in, received = _carried(statement, flows, until)
    back = statement["distributions"]
    more_back = None
    if back is not None:
        more_back = _more_back(
            statements, until, lambda on: back + account(flows, on, after=back_to).received
        )
    again = account(known, until, after=back_to).again
    return {
        "basis": "stated",
        "paidIn": paid_in,
        "received": received,
        "recallable": None if statement["recallable"] is None else statement["recallable"] + again,
        "statement": statement,
        "heldTo": (in_to, back_to),
        "addedAfter": (in_to.isoformat(), back_to.isoformat()),
        "moreBack": more_back,
    }


def counted_by(now: Row, until: date) -> tuple[date, date]:
    """The last days whose payments in, and whose payments out, the totals of a day hold.

    That day, unless they are somebody's who had counted a payment that is made after it.
    """
    ahead = now["addedAfter"]
    if ahead is None:
        return until, until
    return max(until, day(ahead[0])), max(until, day(ahead[1]))


def moved(
    flows: list[Row],
    statements: list[Row],
    now: Row,
    opens: str,
    held: tuple[date, date],
    as_of: str,
) -> tuple[Fraction, Fraction]:
    """What went into a value and came out of it between the day it opens on and another day.

    `held` are the last days whose payments the value holds, for the two sums. Our own payments
    after them and up to those the totals hold, unless a later statement counted some we do not
    have: then each sum is set against the last word on it by the opening day, whoever's it was.
    """
    in_by, back_by = counted_by(now, day(as_of))
    ours = (
        account(flows, in_by, after=held[0]).paid_in,
        account(flows, back_by, after=held[1]).received,
    )
    statement = now["statement"]
    if now["basis"] == "dated" or day(statement["asOf"]) <= day(opens):
        return ours

    told = [
        {
            "asOf": s["asOf"],
            "own": s["source"] == statement["source"],
            "paidIn": paid_in_as_stated(s),
            "distributions": _amount(s["distributions"]),
        }
        for s in statements
        if day(s["asOf"]) <= day(opens)
    ]

    def since(which: int, what: str, total: Fraction | None) -> Fraction:
        """One of the two sums now, less that last word and what we paid or received since."""
        words = [s for s in told if s[what] is not None]
        if total is None or not words:
            return ours[which]
        # On one day the source of the later statement is believed first.
        said = max(words, key=lambda s: (str(s["asOf"]), bool(s["own"])))
        then = _carried(said, flows, held[which])[which]
        assert then is not None
        # The other source may count fees apart, or round: a small difference is no payment, and
        # neither is a higher word than the later one.
        if not said["own"] and _same(total, then + ours[which]):
            return ours[which]
        return total - then if said["own"] else max(total - then, Fraction(0))

    return since(0, "paidIn", now["paidIn"]), since(1, "distributions", now["received"])
