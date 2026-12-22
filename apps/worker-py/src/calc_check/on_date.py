"""A position's value and its cash on one date (docs/08 section 2, "Value on a date").

An implementation of its own, in exact fractions on calendar dates: the last Locked mark is an
account that opens on the day it is counted from, payments in are added to it and money back is
taken out, and the IRR ends in that opening balance on that day. What was paid in and received is
our own payments or what a source states of them (payments.py, section 18). Once a position is
sold what is left of it is a claim on whoever bought it ("After a sale"). The TypeScript library
(packages/calc/src/value.ts) states the same rule over its own sums; nothing is shared.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date, timedelta
from decimal import Decimal, localcontext
from fractions import Fraction
from typing import Any

from calc_check import CTX, payments, rollup
from calc_check.irr import Flow
from calc_check.payments import BESIDE, PAID_IN, RECEIVED
from calc_check.payments import day as _day
from calc_check.payments import size as _size
from calc_check.suggestion import travels

Row = dict[str, Any]

# A call is paid within about two weeks of its notice: a month after a mark is well past that.
DAYS_TO_PAY = 30
# And what it bought is worth neither more than twice what was paid nor less than half of it.
OF_ONE_SIZE = 2
# A buyer pays within the quarter: for so many days a sold position is still worth its last value.
DAYS_TO_PAY_OUT = 90
# It has paid once half of that value is back, or a tenth of what was left came from the sale on.
MOST_OF_IT = Fraction(1, 2)
A_PRICE = Fraction(1, 10)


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


def _paid_by(flows: list[Row], as_of: str) -> list[Row]:
    return [f for f in flows if _day(f["date"]) <= _day(as_of)]


def _that_moved(flows: list[Row]) -> list[Row]:
    """The payments on record, without the lines of zero: nothing moved on their dates."""
    return [f for f in flows if _size(f) != 0]


def _bought(mark: Row, known: list[Row]) -> date:
    """The day of the first payment, when it bought what a mark above zero shows; else its own."""
    opening, own = Fraction(mark["fairValue"]), _day(mark["periodEnd"])
    moved = sorted(_day(f["date"]) for f in known if f["kind"] not in BESIDE)
    calls = sorted(_day(f["date"]) for f in known if f["kind"] in PAID_IN)
    # With no money in or out before it, a mark is what the first payment bought when that payment
    # follows within the month and is of one size with it. Otherwise it rests on payments nobody
    # recorded.
    if not calls or moved[0] <= own or (calls[0] - own).days > DAYS_TO_PAY:
        return own
    first = calls[0]
    bought = sum(_size(f) for f in known if _day(f["date"]) == first and f["kind"] in PAID_IN)
    small, large = sorted((opening, Fraction(bought)))
    return first if large <= OF_ONE_SIZE * small else own


def _holds_to(
    mark: Row, flows: list[Row], statements: list[Row], paid: Row, as_of: str
) -> tuple[tuple[date, date], tuple[date, date]]:
    """The last days whose payments in, and whose payments out, the account of a mark holds; to
    the payment, and as near as the leeway tells."""
    own = _day(mark["periodEnd"])
    if Fraction(mark["fairValue"]) <= 0:
        return (own, own), (own, own)
    # The value on a statement that had already counted a payment made days later holds it too,
    # whatever is stated after it.
    exact, about = payments.held_by_a_value(
        statements, flows, mark["periodEnd"], payments.counted_by(paid, _day(as_of))
    )
    if paid["basis"] == "stated":
        return exact, about
    bought = _bought(mark, _paid_by(flows, as_of))
    return (
        (max(exact[0], bought), max(exact[1], bought)),
        (max(about[0], bought), max(about[1], bought)),
    )


@dataclass(frozen=True)
class Worth:
    """What a position is worth on a day, and what that rests on."""

    # None with no value to go by.
    amount: Fraction | None
    # The mark behind it and what moved since; None with none, and once nothing is owed.
    account: Row | None
    # Whether a rate can end in it: not while the totals have no dates, nor where no day has just
    # what the mark holds of both sums.
    has_an_end: bool
    # The last days whose payments in, and whose payments out, it holds.
    held_to: tuple[date, date]
    # Its own day, for a payment in and for one out that it holds, that is made later and that the
    # totals do not hold.
    early: tuple[str | None, str | None] = (None, None)
    # It was sold, nobody ever saw the price, and nobody says what is still owed.
    price_missing: bool = False


def _one_day(held: tuple[date, date], flows: list[Row], by: date) -> date | None:
    """A day, up to another, by which just what a value holds of both sums had moved; or None."""
    for on in (max(held), min(held)):
        went_in, came_back = (
            payments.account(flows, max(on, to), after=min(on, to)) for to in held
        )
        if on <= by and went_in.paid_in == 0 and came_back.received == 0:
            return on
    return None


def _account_of(
    mark: Row,
    flows: list[Row],
    as_of: str,
    statements: list[Row],
    sold: str | None = None,
    at_closing: bool = False,
) -> tuple[Worth, payments.Since]:
    """What a mark is worth on a later day, and what moved since it.

    A mark given at the closing of a sale (`at_closing`) is what was sold: the money of that day
    comes out of it. Of money nobody can place, what comes to most of the mark is that money.
    """
    opening, own = Fraction(mark["fairValue"]), _day(mark["periodEnd"])

    def held_by(day: str) -> tuple[tuple[date, date], tuple[date, date]]:
        by_then = payments.totals(flows, statements, day)
        exact, about = _holds_to(mark, flows, statements, by_then, day)
        if not at_closing:
            return exact, about
        the_day_before = own - timedelta(days=1)
        return (exact[0], the_day_before), (about[0], the_day_before)

    held, about = held_by(as_of)
    paid = payments.totals(flows, statements, as_of)
    in_by, back_by = payments.counted_by(paid, _day(as_of))
    counts_early = (
        payments.account(flows, held[0], after=in_by).paid_in,
        payments.account(flows, held[1], after=back_by).received,
    )
    end = None if sold is None else _day(sold)
    since = payments.moved(flows, statements, paid, mark["periodEnd"], held, as_of, end)
    received = since.received
    if at_closing and since.most_received >= MOST_OF_IT * opening:
        received = since.most_received
    balance = opening + since.paid_in - received
    on = None
    if paid["basis"] == "dated":
        # Where no day has just that there may still be one that has it but for the leeway.
        on = _one_day(held, flows, _day(as_of)) or _one_day(about, flows, _day(as_of))
    # Before a month is over the payment the mark was given for may be yet to come.
    a_month_on = own + timedelta(days=payments.DAYS_AHEAD)
    ahead = held if _day(as_of) >= a_month_on else held_by(a_month_on.isoformat())[0]
    behind = {
        "amount": opening,
        "date": str(mark["periodEnd"]),
        "countedFrom": (on or own).isoformat(),
        "paidInSince": since.paid_in,
        "receivedSince": received,
        "usedUp": balance < 0,
    }
    # Money that used the value up is the whole of the return, on whatever day.
    worth = Worth(
        max(balance, Fraction(0)),
        behind,
        on is not None or balance < 0,
        (max(since.up_to[0], ahead[0]), max(since.up_to[1], ahead[1])),
        early=(
            str(mark["periodEnd"]) if counts_early[0] else None,
            str(mark["periodEnd"]) if counts_early[1] else None,
        ),
    )
    return worth, since


def value_on_date(
    mark: Row, flows: list[Row], as_of: str, statements: list[Row] | None = None
) -> tuple[Fraction, Row]:
    """What a mark is worth on a later day, and the account it was worked out on."""
    worth, _ = _account_of(mark, _that_moved(flows), as_of, statements or [])
    assert worth.amount is not None and worth.account is not None
    return worth.amount, worth.account


def of_the_position(
    mark: Row, sold: str | None, flows: list[Row], statements: list[Row], as_of: str
) -> bool:
    """Whether a mark is of the position itself, rather than of what a buyer still owes for it.

    On the day of the sale it may be either: it is the position's while the money of that day is
    no more than twice of it, and what was left after the money otherwise.
    """
    own, worth = _day(mark["periodEnd"]), Fraction(mark["fairValue"])
    if sold is None or own < _day(sold):
        return True
    if own > _day(sold) or worth <= 0:
        return False
    moving = _that_moved(flows)
    paid = payments.totals(moving, statements, as_of)
    held = (own, own - timedelta(days=1))
    since = payments.moved(moving, statements, paid, mark["periodEnd"], held, as_of, _day(sold))
    later = payments.account(moving, since.up_to[1], after=own).received
    return since.most_received - later <= OF_ONE_SIZE * worth


def _bought_by_nobody_knows_what(sold: str, flows: list[Row], counts: Row | None) -> bool:
    """Whether something was sold that we know of no payment for: there must have been one.

    Totals of the day of the sale or a later one that say nothing went in are believed: the deal
    was never paid for. Totals of an earlier day say nothing of what went in after them.
    """
    if counts is not None and (counts["paidIn"] != 0 or _day(counts["asOf"]) >= _day(sold)):
        return False
    return payments.account(flows, _day(sold)).paid_in == 0


def _claim_on_the_buyer(inp: Row, flows: list[Row], statements: list[Row], paid: Row) -> Worth:
    """What a sold position is still worth: a claim on whoever bought it.

    Whoever values it from the sale on says what the claim is worth. Until somebody does it is
    worth what the position was, until the price is there or the time to pay it has run out: a
    quarter, or longer when something of a later day shows that it was still open then. A price
    paid in parts within that time is not there while at least half of the rest is still to come.
    A value of zero, whenever it is given, says that no price was to come.
    """
    sold, as_of = str(inp["exitDate"]), str(inp["asOf"])
    totals_hold = payments.counted_by(paid, _day(as_of))
    settled = Worth(Fraction(0), None, True, totals_hold)
    locked = [m for m in inp["marks"] if m["state"] == "Locked"]

    given = latest_locked([m for m in locked if _day(m["periodEnd"]) >= _day(sold)], as_of)
    if given is not None:
        whole = of_the_position(given, sold, flows, statements, as_of)
        claim, _ = _account_of(
            given, flows, as_of, statements, sold if whole else None, at_closing=whole
        )
        return claim if claim.amount else settled

    last = latest_locked([m for m in locked if _day(m["periodEnd"]) < _day(sold)], as_of)
    until, the_day_before = _day(as_of), _day(sold) - timedelta(days=1)
    on_record = payments.account(flows, until).received
    ever: Fraction = on_record if paid["received"] is None else paid["received"]
    # The totals that count may be silent on it, or have less than the last word on it.
    word = payments.last_word("distributions", flows, statements, until, settled.held_to[1])
    ever = max(ever, word or Fraction(0))
    if last is None:
        # With no value to go by, what was paid in stands in for one to tell whether it was paid.
        still = Worth(None, None, True, settled.held_to)
        whole_of_it, back, back_to = Fraction(paid["paidIn"]), ever, totals_hold[1]
    else:
        still, since = _account_of(last, flows, as_of, statements, sold)
        assert still.account is not None
        whole_of_it = still.account["amount"] + still.account["paidInSince"]
        back, back_to = since.most_received, since.up_to[1]
    # Some of it may be of a later day, when the totals had counted it.
    price = payments.account(flows, back_to, after=the_day_before).received
    in_the_dark = last is None and _bought_by_nobody_knows_what(sold, flows, paid["statement"])

    def paid_with(more: Fraction) -> bool:
        if in_the_dark:
            # No share of what nobody knows: any money at all is a price, and none is not.
            return back + more > 0
        in_parts = back + more >= MOST_OF_IT * whole_of_it
        return in_parts or price + more >= A_PRICE * (whole_of_it - (back - price))

    # The totals stated of what was received, and what the later ones have more than is known.
    stated = [
        (_day(s["asOf"]), Fraction(s["distributions"]) - ever)
        for s in statements
        if s["distributions"] is not None
    ]
    told_later = [(day, more) for day, more in stated if day > until]

    def yet_to_come(last_day: date) -> Fraction:
        told = [more for day, more in told_later if day <= last_day]
        return max([payments.account(flows, last_day, after=totals_hold[1]).received, *told])

    time_is_up = _day(sold) + timedelta(days=DAYS_TO_PAY_OUT)
    if paid_with(Fraction(0)):
        due = whole_of_it - back
        # What stands has to be the rest itself: some of what came back may have no day.
        a_part = still.amount in (None, due) and due > 0
        return still if a_part and yet_to_come(time_is_up) >= MOST_OF_IT * due else settled

    # A total with the price in it gives no day for it. It was still to come on the day of one
    # before that, given once the time was up, which has not got it.
    first_with_it = min((day for day, more in told_later if paid_with(more)), default=None)
    waited = first_with_it is not None and any(
        time_is_up < day < first_with_it for day, _ in stated
    )
    comes_later = paid_with(payments.account(flows, date.max, after=totals_hold[1]).received)
    valued_later = [Fraction(m["fairValue"]) for m in locked if _day(m["periodEnd"]) > until]
    if until <= time_is_up or comes_later or waited or any(worth > 0 for worth in valued_later):
        return still
    settles = any(time_is_up < day <= until for day, _ in stated)
    written_off = bool(valued_later) and first_with_it is None
    missing = not (settles or written_off)
    return Worth(Fraction(0), None, True, settled.held_to, price_missing=missing)


def worth_on_date(inp: Row) -> Worth:
    """What a position is worth on a day: held by its last mark, sold by what is still owed."""
    flows, statements = _that_moved(inp["flows"]), inp.get("statements") or []
    paid = payments.totals(flows, statements, inp["asOf"])
    if inp["exitDate"] is not None and _day(inp["exitDate"]) <= _day(inp["asOf"]):
        return _claim_on_the_buyer(inp, flows, statements, paid)
    mark = latest_locked(inp["marks"], inp["asOf"])
    if mark is None:
        return Worth(None, None, True, payments.counted_by(paid, _day(inp["asOf"])))
    return _account_of(mark, flows, inp["asOf"], statements, inp["exitDate"])[0]


def _told_next(inp: Row, known: Row, worth: Worth) -> Row | None:
    """What the next statement says more of than we know, where it has to be heard at all.

    Totals stated by the day answer for what was paid up to their own, and for a value of that day
    or before. A value given after them may hold what was paid since.
    """
    counts, behind = known["statement"], worth.account
    if counts is not None and (behind is None or _day(behind["date"]) <= _day(counts["asOf"])):
        return None
    everything, statements = _that_moved(inp["flows"]), inp.get("statements") or []
    return payments.told_next(everything, statements, known, inp["asOf"])


def _short_of(inp: Row, known: Row, told: Row | None, early: Row) -> Row:
    """Who says that more went in, and that more came back, than we have on record: the day of each.

    Somebody whose word leaves the sum open is heard before the statement that counts, which only
    says it in our place. So is a value that counts money still to be paid (`early`, its day).
    """
    everything, statements = _that_moved(inp["flows"]), inp.get("statements") or []
    counts = known["statement"]
    more_in = payments.more_left_at_cost(everything, statements, known, inp["asOf"])
    more_in = more_in or early["paidIn"]
    more_back = known["moreBack"] or early["received"]
    if counts is not None:
        lacks_in, lacks_back = payments.short_of(counts, _paid_by(everything, inp["asOf"]))
        more_in = more_in or (counts["asOf"] if lacks_in else None)
        more_back = more_back or (counts["asOf"] if lacks_back else None)
    if told is not None:
        more_in = told["asOf"] if told["paidIn"] else more_in
        more_back = told["asOf"] if told["received"] else more_back
    return {"paidIn": more_in, "received": more_back}


def _gap(inp: Row, known: Row, told: Row | None) -> Row | None:
    """What shows that some payment is neither on record nor stated, and its day; None with none.

    The first money back, or the first value above zero, that no payment on record came before:
    what was paid before either is missing for good, and no later payment, value or sale puts it
    there. Only somebody who states the totals does; and somebody who first states them on a later
    day may show that they are short on this one too. One who leaves out what was paid in is heard
    last: more came back than we know of, or more is left at cost than ever went in.

    With totals stated by the day it takes more paid in, or more left at cost: when only more came
    back, that alone is open. Totals of nothing paid in stand behind nothing that comes later: the
    first money back and the first value after their own day are asked as before.

    When none of them has anything to say, a sale still does: somebody had paid for what was sold.
    """
    everything, statements = _that_moved(inp["flows"]), inp.get("statements") or []

    def shown(by: str, on: str | None) -> Row | None:
        return None if on is None else {"shownBy": by, "date": on}

    at_cost = shown(
        "statement", payments.more_left_at_cost(everything, statements, known, inp["asOf"])
    )
    counts = known["statement"]
    if told is not None and (told["paidIn"] or (told["received"] and counts is None)):
        return shown("statement", told["asOf"])
    if counts is not None and counts["paidIn"] != 0:
        return at_cost
    until = _day(inp["asOf"])
    begins = date.min if counts is None else _day(counts["asOf"]) + timedelta(days=1)

    def asked(on: str) -> bool:
        return begins <= _day(on) <= until

    flows = _paid_by(everything, inp["asOf"])

    def unpaid(by: date) -> bool:
        return payments.account(flows, by).paid_in == 0

    came_back = [f["date"] for f in flows if f["kind"] in RECEIVED and asked(f["date"])]
    back = min(came_back, key=_day, default=None)
    if back is not None and unpaid(_day(back)):
        return shown("receipt", back)
    worth = [
        m
        for m in inp["marks"]
        if m["state"] == "Locked" and asked(m["periodEnd"]) and Fraction(m["fairValue"]) > 0
    ]
    earliest = min(worth, key=lambda m: _day(m["periodEnd"]), default=None)
    if earliest is not None and unpaid(
        _holds_to(earliest, everything, statements, known, inp["asOf"])[0][0]
    ):
        return shown("mark", earliest["periodEnd"])
    told_back = known["moreBack"]
    # Beside totals of nothing paid in that is one more way to say that money came back.
    if told_back is not None and counts is not None:
        on = _day(told_back)
        told_back = told_back if on >= begins and unpaid(on) else None
        if told_back is not None and told is not None and told["received"]:
            told_back = told["asOf"]
    by_word = shown("statement", told_back) or at_cost
    sold = inp["exitDate"]
    if by_word is None and sold is not None and _day(sold) <= until:
        return shown("exit", sold if _bought_by_nobody_knows_what(sold, flows, counts) else None)
    return by_word


def position_on_date(inp: Row) -> Row:
    """What a position has paid in, received and is worth on a day, and what its IRR runs over."""
    everything = _that_moved(inp["flows"])
    flows = _paid_by(everything, inp["asOf"])
    statements = inp.get("statements") or []
    signed: list[Flow] = [
        (f["date"], _decimal(_size(f) if f["kind"] in RECEIVED else -_size(f))) for f in flows
    ]
    worth = worth_on_date(inp)
    reported = worth.account
    runs_over = signed
    if reported is not None and not reported["usedUp"]:
        opens = reported["countedFrom"]
        runs_over = [f for f in signed if _day(f[0]) <= _day(opens)]
        runs_over.append((opens, _decimal(reported["amount"])))
    known = payments.totals(everything, statements, inp["asOf"])
    told = _told_next(inp, known, worth)
    early = {"paidIn": worth.early[0], "received": worth.early[1]}
    # What went in is known unless something shows a payment in that nobody recorded; what came
    # back is not known either while the price of a sale was never seen.
    into = _gap(inp, known, told)
    if into is None and early["paidIn"] is not None:
        # The value counts a call that nothing else does yet: no ratio of the two is right.
        into = {"shownBy": "statement", "date": early["paidIn"]}
    unseen = {"shownBy": "sale", "date": inp["exitDate"]} if worth.price_missing else None
    gap = into or unseen
    # Somebody else says that more came back: how much did, nobody can say then.
    more_back = known["moreBack"] is not None or (told is not None and told["received"])
    more_back = more_back or early["received"] is not None
    told_all = gap is None and not more_back
    dated = into is None and not more_back and known["basis"] == "dated"
    whole = dated and worth.has_an_end
    paid_on = [f["date"] for f in flows if f["kind"] in PAID_IN]
    return {
        "payments": "missing" if gap is not None else ("dated" if whole else "stated"),
        "missing": gap,
        "shortOf": _short_of(inp, known, told, early),
        "paidIn": known["paidIn"] if into is None else None,
        "received": known["received"] if told_all else None,
        "recallable": known["recallable"] if told_all else None,
        "firstPaidOn": min(paid_on, key=_day, default=None) if whole else None,
        "stated": known["statement"],
        "addedAfter": known["addedAfter"] if into is None else None,
        "nav": worth.amount,
        "reported": reported,
        "returnFlows": runs_over,
    }


def _as_it_stood(inp: Row, on: str) -> Row:
    """A position on a day as we had it then: without anything of a later day."""

    def by_then(rows: list[Row], dated: str) -> list[Row]:
        return [r for r in rows if _day(r[dated]) <= _day(on)]

    return {
        **inp,
        "flows": by_then(inp["flows"], "date"),
        "marks": by_then(inp["marks"], "periodEnd"),
        "statements": by_then(inp.get("statements") or [], "asOf"),
        "asOf": on,
    }


def moved_between(inp: Row, start: str | None, end: str) -> Row:
    """Rule 18.10: what was paid in and received between the values of two days, or up to the
    second with no first, as it travels; None for what nobody can say. And whether anything moved,
    which may be seen where nobody can say how much.

    Each sum runs from the last payment the first value holds to the last one the second does. Our
    own payments come first while every one of them has its day, and what the sources tell first
    where some have none.
    """
    flows, statements = _that_moved(inp["flows"]), inp.get("statements") or []
    first = None if start is None else worth_on_date({**inp, "asOf": start})
    second = worth_on_date({**inp, "asOf": end})
    by = max(second.held_to).isoformat()
    now = payments.totals(flows, statements, by)
    # Beside totals that count the next statement is not heard here: each source is asked below.
    later = payments.told_next(flows, statements, now, by) if now["statement"] is None else None
    gap = _gap({**inp, "asOf": by}, now, later) is not None
    sold = None if inp["exitDate"] is None else _day(inp["exitDate"])

    def on_record(side: int) -> Fraction:
        after = date.min if first is None else first.held_to[side]
        ours = payments.account(flows, second.held_to[side], after=after)
        return ours.paid_in if side == 0 else ours.received

    def between(what: str, side: int) -> Fraction | None:
        if side == 1 and second.price_missing:
            return None
        # More is left at cost than the statement that counts says went in.
        if side == 0 and gap and now["statement"] is not None:
            return None
        after, until = None if first is None else first.held_to[side], second.held_to[side]
        # Ours are not the whole of it while totals count that are silent on what came back, nor
        # where a statement of either day has more: by the first one that is in the span before.
        silent = side == 1 and now["received"] is None
        whole = not gap and not silent and payments.all_ours(what, flows, statements, until)
        if after is not None:
            whole = whole and payments.is_level(what, flows, statements, after)
        own = [on_record(side)] if whole else []
        read = payments.told(what, (after, until), flows, statements, now["statement"], sold)
        told = [amount for amount, _, _ in read]
        may_be = [a for a in (own + told if now["basis"] == "dated" else told + own) if a >= 0]
        begins, ends = None if first is None else first.account, second.account
        if begins is not None and ends is not None and begins["date"] == ends["date"]:
            # One mark stands behind both values, and by itself it earns nothing.
            key = "paidInSince" if side == 0 else "receivedSince"
            may_be = [a for a in may_be if a == ends[key] - begins[key]]
        return may_be[0] if may_be else None

    amounts = {what: between(what, side) for side, what in enumerate(("paidIn", "distributions"))}

    def something_did(what: str, side: int) -> bool:
        amount = amounts[what]
        if amount is not None:
            return amount != 0
        if on_record(side) != 0:
            return True
        if start is None or first is None:
            return False
        # Nobody can say how much, and somebody may still have another sum by the second day than
        # we knew on the first. Until then nothing may have begun, or the price was missing: a
        # first word on either is of something that was, on whatever day.
        knew = position_on_date(_as_it_stood(inp, start))
        if side == 1 and knew["missing"] is not None and knew["missing"]["shownBy"] == "sale":
            return False
        known = (knew["paidIn"], knew["received"])[side] if knew["paidIn"] else None
        span, held = (_day(start), _day(end)), (first.held_to[side], second.held_to[side])
        return payments.heard_of_more(what, span, held, flows, statements, known)

    return {
        "paidIn": travels(amounts["paidIn"]),
        "received": travels(amounts["distributions"]),
        "hasMoved": something_did("paidIn", 0) or something_did("distributions", 1),
    }


def stated_as_it_travels(statement: Row | None) -> Row | None:
    if statement is None:
        return None
    return {
        "asOf": statement["asOf"],
        "source": statement["source"],
        "paidIn": travels(statement["paidIn"]),
        "distributions": travels(statement["distributions"]),
    }


def reported_as_it_travels(reported: Row | None) -> Row | None:
    if reported is None:
        return None
    money = ("amount", "paidInSince", "receivedSince")
    return {key: travels(v) if key in money else v for key, v in reported.items()}


def pooled_figures(positions: list[Row]) -> Row:
    """The pooled returns of positions worked out on one day, as they travel."""

    def whole(key: str) -> Decimal | None:
        figures = [p[key] for p in positions]
        return None if None in figures else _decimal(sum(figures, Fraction(0)))

    pool = rollup.pooled(
        len(positions),
        whole("paidIn"),
        whole("received"),
        whole("nav"),
        [flow for p in positions for flow in p["returnFlows"]],
        rollup.least_known([p["payments"] for p in positions]),
    )
    return {
        key: travels(Fraction(value)) if isinstance(value, Decimal) else value
        for key, value in pool.items()
    }


RATE = ("count", "grossIrr", "irrFlag")


def coverage(positions: list[Row]) -> Row | None:
    """What a pool leaves open and what the rest of it comes to; None when nothing is open."""
    worth = [p for p in positions if p["nav"] is not None]
    multiples = [p for p in worth if p["paidIn"] is not None and p["received"] is not None]
    dated = [p for p in worth if p["payments"] == "dated"]
    if len(multiples) == len(dated) == len(positions):
        return None

    def rest(part: list[Row]) -> Row | None:
        return pooled_figures(part) if 0 < len(part) < len(positions) else None

    over, rate = rest(multiples), rest(dated)
    return {
        "withoutValue": len(positions) - len(worth),
        "withoutPayments": sum(1 for p in positions if p["paidIn"] is None),
        "withoutDistributions": sum(
            1 for p in positions if p["paidIn"] is not None and p["received"] is None
        ),
        "withoutDates": sum(1 for p in positions if p["payments"] == "stated"),
        "multiplesOver": None
        if over is None
        else {k: v for k, v in over.items() if k == "count" or k not in RATE},
        "irrOver": None if rate is None else {k: rate[k] for k in RATE},
    }


def answers(inp: Row, stated: bool = False) -> Row:
    """Each position on its day, and each pool, as the fixtures and the cross-check state them;
    with how their payments are known, and what shows that some are missing, when statements are
    among them (section 18)."""

    def on(name: str, as_of: str) -> Row:
        return position_on_date({**inp["positions"][name], "asOf": as_of})

    def case(p: Row) -> Row:
        answer = {**pooled_figures([p]), "reported": reported_as_it_travels(p["reported"])}
        if stated:
            answer["payments"] = p["payments"]
            answer["missing"] = p["missing"]
            answer["shortOf"] = p["shortOf"]
            answer["firstContributionDate"] = p["firstPaidOn"]
            answer["stated"] = stated_as_it_travels(p["stated"])
        return answer

    def pool(positions: list[Row]) -> Row:
        answer = pooled_figures(positions)
        return {**answer, "coverage": coverage(positions)} if stated else answer

    return {
        "cases": [case(on(c["position"], c["asOf"])) for c in inp["cases"]],
        "pools": [pool([on(name, p["asOf"]) for name in p["positions"]]) for p in inp["pools"]],
    }
