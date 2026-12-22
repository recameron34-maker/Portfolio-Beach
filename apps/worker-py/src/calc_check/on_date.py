"""A position's value and its cash on one date (docs/08 section 2, "Value on a date").

An implementation of its own, in exact fractions on calendar dates: the last Locked mark is an
account that opens on the day it is counted from, payments in are added to it and money back is
taken out, and the IRR ends in that opening balance on that day. What was paid in and received is
our own payments or what a source states of them (payments.py, section 18). Once a position is
sold what is left of it is a claim on whoever bought it ("After a sale"). The TypeScript library
(packages/calc/src/value.ts) states the same rule over its own sums; nothing is shared.
"""

from __future__ import annotations

from datetime import timedelta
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


def _opens_on(mark: Row, known: list[Row], paid: Row) -> str:
    """The day the account a mark opens is opened on: its own, or that of a payment it holds."""
    opening, own = Fraction(mark["fairValue"]), str(mark["periodEnd"])
    if opening <= 0 or paid["basis"] == "stated":
        return own
    # The value on a statement that had already counted a payment made days later holds it too.
    held_from = paid["heldFrom"]
    if held_from is not None and paid["statement"]["asOf"] == own and _day(held_from) > _day(own):
        return str(held_from)
    moved = sorted(_day(f["date"]) for f in known if f["kind"] not in BESIDE)
    calls = sorted(_day(f["date"]) for f in known if f["kind"] in PAID_IN)
    # A mark above zero with no money in or out before it is what the first payment bought, when
    # that payment follows within the month and is of one size with it. Otherwise it rests on
    # payments nobody recorded.
    if not calls or moved[0] <= _day(own) or (calls[0] - _day(own)).days > DAYS_TO_PAY:
        return own
    first = calls[0].isoformat()
    bought = sum(_size(f) for f in known if f["date"] == first and f["kind"] in PAID_IN)
    small, large = sorted((opening, Fraction(bought)))
    return first if large <= OF_ONE_SIZE * small else own


def value_on_date(
    mark: Row,
    flows: list[Row],
    as_of: str,
    statements: list[Row] | None = None,
    opens: str | None = None,
) -> tuple[Fraction, Row]:
    """What a mark is worth on a later day, and the account it was worked out on."""
    opening = Fraction(mark["fairValue"])
    known = [f for f in flows if _day(f["date"]) <= _day(as_of)]
    said = statements or []
    paid = payments.totals(known, said, as_of)
    opens = opens or _opens_on(mark, known, paid)
    paid_in, received = payments.moved(known, said, paid, opens, as_of)
    balance = opening + paid_in - received
    return max(balance, Fraction(0)), {
        "amount": opening,
        "date": mark["periodEnd"],
        "countedFrom": opens,
        "paidInSince": paid_in,
        "receivedSince": received,
        "usedUp": balance < 0,
    }


Claim = tuple[Fraction | None, Row | None, bool]


def _claim_on_the_buyer(inp: Row, flows: list[Row], statements: list[Row], known: Row) -> Claim:
    """What is left of a sold position: its worth, the account behind that worth, and whether the
    price was never seen.

    Whoever values it after the sale says what the claim is worth. Until somebody does it is worth
    what the position was, until the price is there or the time to pay it has run out.
    """
    sold, as_of = str(inp["exitDate"]), str(inp["asOf"])
    settled: Claim = (Fraction(0), None, False)
    the_day_before = (_day(sold) - timedelta(days=1)).isoformat()

    given = latest_locked([m for m in inp["marks"] if _day(m["periodEnd"]) >= _day(sold)], as_of)
    if given is not None:
        opens = None
        if _day(given["periodEnd"]) == _day(sold):
            at_closing = payments.account(flows, _day(sold), after=_day(the_day_before)).received
            # A value of that very day that could hold what came in was put on the whole of it.
            if 0 < at_closing <= OF_ONE_SIZE * Fraction(given["fairValue"]):
                opens = the_day_before
        worth, behind = value_on_date(given, flows, as_of, statements, opens)
        return (worth, behind, False) if worth > 0 else settled

    last = latest_locked([m for m in inp["marks"] if _day(m["periodEnd"]) < _day(sold)], as_of)
    still: tuple[Fraction | None, Row | None] = (None, None)
    whole, since = Fraction(known["paidIn"]), None
    if last is not None:
        worth, behind = value_on_date(last, flows, as_of, statements)
        still = (worth, behind)
        whole, since = behind["amount"] + behind["paidInSince"], behind["countedFrom"]
    back = payments.most_back(flows, statements, known, since, as_of)
    price = payments.account(flows, _day(as_of), after=_day(the_day_before)).received
    # The price came in parts before the day of the sale, or what came from that day on is a price.
    if 2 * back >= whole or 10 * price >= whole - (back - price):
        return settled
    if (_day(as_of) - _day(sold)).days <= DAYS_TO_PAY_OUT:
        return (*still, False)
    said = known["statement"]
    told = said is not None and said["distributions"] is not None
    late_enough = told and (_day(said["asOf"]) - _day(sold)).days > DAYS_TO_PAY_OUT
    return (Fraction(0), None, not late_enough)


def _begins_part_way(inp: Row, flows: list[Row], known: Row) -> Row | None:
    """The first money back, or the first value above zero, that no payment on record came before:
    what of the two it is and its day; None when neither is there.

    What was paid before either is missing from the record for good: no later payment, value or
    sale puts it there. Only somebody who states the totals does; and somebody who first states
    them on a later day may show that they are short on this one too.
    """
    if known["statement"] is not None:
        return None
    short = payments.next_falls_short(inp["flows"], inp.get("statements") or [], inp["asOf"])
    if short is not None:
        return {"shownBy": "statement", "date": short}
    begins = [_day(f["date"]) for f in flows if f["kind"] in RECEIVED and _size(f) > 0]
    worth = [
        m
        for m in inp["marks"]
        if m["state"] == "Locked"
        and _day(m["periodEnd"]) <= _day(inp["asOf"])
        and Fraction(m["fairValue"]) > 0
    ]
    if begins and payments.account(flows, min(begins)).paid_in == 0:
        return {"shownBy": "receipt", "date": min(begins).isoformat()}
    if worth:
        earliest = min(worth, key=lambda m: _day(m["periodEnd"]))
        if payments.account(flows, _day(_opens_on(earliest, flows, known))).paid_in == 0:
            return {"shownBy": "mark", "date": earliest["periodEnd"]}
    return None


def position_on_date(inp: Row) -> Row:
    """What a position has paid in, received and is worth on a day, and what its IRR runs over."""
    flows = [f for f in inp["flows"] if _day(f["date"]) <= _day(inp["asOf"])]
    statements = inp.get("statements") or []
    signed: list[Flow] = [
        (f["date"], _decimal(_size(f) if f["kind"] in RECEIVED else -_size(f))) for f in flows
    ]
    known = payments.totals(flows, statements, inp["asOf"])
    nav: Fraction | None = None
    reported: Row | None = None
    price_missing = False
    mark = latest_locked(inp["marks"], inp["asOf"])
    if inp["exitDate"] is not None and _day(inp["exitDate"]) <= _day(inp["asOf"]):
        nav, reported, price_missing = _claim_on_the_buyer(inp, flows, statements, known)
    elif mark is not None:
        nav, reported = value_on_date(mark, flows, inp["asOf"], statements)
    runs_over = signed
    if reported is not None and not reported["usedUp"]:
        opens = reported["countedFrom"]
        runs_over = [f for f in signed if _day(f[0]) <= _day(opens)]
        runs_over.append((opens, _decimal(reported["amount"])))
    # What went in is known unless something shows a payment in that nobody recorded; what came
    # back is not known either while the price of a sale has not been seen.
    into = _begins_part_way(inp, flows, known)
    missing = into or ({"shownBy": "sale", "date": inp["exitDate"]} if price_missing else None)
    return {
        "payments": known["basis"] if missing is None else "missing",
        "missing": missing,
        "paidIn": known["paidIn"] if into is None else None,
        "received": known["received"] if missing is None else None,
        "recallable": known["recallable"] if missing is None else None,
        "stated": known["statement"],
        "nav": nav,
        "reported": reported,
        "returnFlows": runs_over,
    }


def moved_between(inp: Row, start: str | None, end: str) -> Row:
    """Rule 18.10: what was paid in and received after one day (from the first of all, with none)
    and up to another, as it travels; None for what nobody can say."""
    ours = position_on_date({**inp, "asOf": end})
    flows, statements = inp["flows"], inp.get("statements") or []
    unseen = ours["missing"] is not None and ours["missing"]["shownBy"] == "sale"
    whole = ours["missing"] is None or unseen
    until_end = [f for f in flows if _day(f["date"]) <= _day(end)]
    now = payments.totals(until_end, statements, end)
    if start is not None:
        went_in, came_back = payments.between(flows, statements, now, whole, start, end)
    else:
        went_in, came_back = (now["paidIn"], now["received"]) if whole else (None, None)

    def amount(value: Fraction | None) -> Decimal | None:
        return None if value is None or value < 0 else travels(value)

    return {"paidIn": amount(went_in), "received": None if unseen else amount(came_back)}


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
            1 for p in positions if p["payments"] != "missing" and p["received"] is None
        ),
        "withoutDates": sum(1 for p in positions if p["payments"] == "stated"),
        "multiplesOver": None
        if over is None
        else {k: v for k, v in over.items() if k == "count" or k not in RATE},
        "irrOver": None if rate is None else {k: rate[k] for k in RATE},
    }


def answers(inp: Row, stated: bool = False, sales: bool = False) -> Row:
    """Each position on its day, and each pool, as the fixtures and the cross-check state them;
    with how their payments are known when statements are among them (section 18), and with what
    shows that some are missing where positions are sold."""

    def on(name: str, as_of: str) -> Row:
        return position_on_date({**inp["positions"][name], "asOf": as_of})

    def case(p: Row) -> Row:
        answer = {**pooled_figures([p]), "reported": reported_as_it_travels(p["reported"])}
        if stated:
            answer["payments"] = p["payments"]
            answer["stated"] = stated_as_it_travels(p["stated"])
        if sales:
            answer["missing"] = p["missing"]
        return answer

    def pool(positions: list[Row]) -> Row:
        answer = pooled_figures(positions)
        return {**answer, "coverage": coverage(positions)} if stated else answer

    return {
        "cases": [case(on(c["position"], c["asOf"])) for c in inp["cases"]],
        "pools": [pool([on(name, p["asOf"]) for name in p["positions"]]) for p in inp["pools"]],
    }
