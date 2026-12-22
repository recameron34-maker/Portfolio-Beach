"""A position's value and its cash on one date (docs/08 section 2, "Value on a date").

An implementation of its own, in exact fractions on calendar dates: the last Locked mark is an
account that opens on the day it is counted from, payments in are added to it and money back is
taken out, and the IRR ends in that opening balance on that day. What was paid in and received is
our own payments or what a source states of them (payments.py, section 18). The TypeScript library
(packages/calc/src/value.ts) states the same rule over its own sums; nothing is shared.
"""

from __future__ import annotations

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


def value_on_date(
    mark: Row, flows: list[Row], as_of: str, statements: list[Row] | None = None
) -> tuple[Fraction, Row, bool, tuple[Fraction, Fraction]]:
    """What a mark is worth on a later day, the account it was worked out on, and whether a rate
    can end in it: not while the totals have no dates, nor where money moved before the day the
    account opens on that the mark does not hold, for no day has both then. And what it holds of
    payments in, and of payments out, that are made later and that the totals do not hold."""
    opening, own = Fraction(mark["fairValue"]), str(mark["periodEnd"])
    ours = _that_moved(flows)
    said = statements or []
    paid = payments.totals(ours, said, as_of)
    held, about = _holds_to(mark, ours, said, paid, as_of)

    def nothing_outside(to: tuple[date, date]) -> bool:
        paid_in = payments.account(ours, max(to), after=to[0]).paid_in
        return paid_in == 0 and payments.account(ours, max(to), after=to[1]).received == 0

    # With money outside the account before the day it opens, there may still be a day that has all
    # of it but for the leeway.
    days = [max(to) for to in (held, about) if max(to) <= _day(as_of) and nothing_outside(to)]
    opens = days[0] if days and paid["basis"] == "dated" else None
    in_by, back_by = payments.counted_by(paid, _day(as_of))
    early = (
        payments.account(ours, held[0], after=in_by).paid_in,
        payments.account(ours, held[1], after=back_by).received,
    )
    paid_in, received = payments.moved(ours, said, paid, own, held, as_of)
    balance = opening + paid_in - received
    return (
        max(balance, Fraction(0)),
        {
            "amount": opening,
            "date": own,
            "countedFrom": own if opens is None else opens.isoformat(),
            "paidInSince": paid_in,
            "receivedSince": received,
            "usedUp": balance < 0,
        },
        opens is not None,
        early,
    )


def _told_next(inp: Row, known: Row) -> Row | None:
    """What the next statement says more of than we know, where it has to be heard at all.

    Totals stated by the day answer for what was paid up to their own, and for a value of that day
    or before. A value given after them may hold what was paid since.
    """
    everything, statements = _that_moved(inp["flows"]), inp.get("statements") or []
    counts = known["statement"]
    if counts is not None:
        mark = latest_locked(inp["marks"], inp["asOf"]) if inp["isActive"] else None
        if mark is None or _day(mark["periodEnd"]) <= _day(counts["asOf"]):
            return None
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
    return shown("statement", told_back) or at_cost


def position_on_date(inp: Row) -> Row:
    """What a position has paid in, received and is worth on a day, and what its IRR runs over."""
    everything = _that_moved(inp["flows"])
    flows = _paid_by(everything, inp["asOf"])
    statements = inp.get("statements") or []
    signed: list[Flow] = [
        (f["date"], _decimal(_size(f) if f["kind"] in RECEIVED else -_size(f))) for f in flows
    ]
    nav: Fraction | None = Fraction(0)
    reported: Row | None = None
    has_an_end = True
    called_early = returned_early = Fraction(0)
    if inp["isActive"]:
        mark = latest_locked(inp["marks"], inp["asOf"])
        if mark is None:
            nav = None
        else:
            nav, reported, on_one_day, (called_early, returned_early) = value_on_date(
                mark, everything, inp["asOf"], statements
            )
            # Money that used the value up is the whole of the return.
            has_an_end = on_one_day or reported["usedUp"]
    runs_over = signed
    if reported is not None and not reported["usedUp"]:
        opens = reported["countedFrom"]
        runs_over = [f for f in signed if _day(f[0]) <= _day(opens)]
        runs_over.append((opens, _decimal(reported["amount"])))
    known = payments.totals(everything, statements, inp["asOf"])
    told = _told_next(inp, known)
    gap = _gap(inp, known, told)
    valued_on = None if reported is None else reported["date"]
    early = {
        "paidIn": valued_on if called_early else None,
        "received": valued_on if returned_early else None,
    }
    if gap is None and early["paidIn"] is not None:
        # The value counts a call that nothing else does yet: no ratio of the two is right.
        gap = {"shownBy": "statement", "date": early["paidIn"]}
    # Somebody else says that more came back: how much did, nobody can say then.
    more_back = known["moreBack"] is not None or (told is not None and told["received"])
    more_back = more_back or early["received"] is not None
    told_all = gap is None and not more_back
    whole = told_all and known["basis"] == "dated" and has_an_end
    paid_on = [f["date"] for f in flows if f["kind"] in PAID_IN]
    return {
        "payments": "missing" if gap is not None else ("dated" if whole else "stated"),
        "missing": gap,
        "shortOf": _short_of(inp, known, told, early),
        "paidIn": known["paidIn"] if gap is None else None,
        "received": known["received"] if told_all else None,
        "recallable": known["recallable"] if told_all else None,
        "firstPaidOn": min(paid_on, key=_day, default=None) if whole else None,
        "stated": known["statement"],
        "addedAfter": known["addedAfter"] if gap is None else None,
        "nav": nav,
        "reported": reported,
        "returnFlows": runs_over,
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
        "withoutPayments": sum(1 for p in positions if p["payments"] == "missing"),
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
