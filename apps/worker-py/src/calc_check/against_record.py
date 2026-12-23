"""A statement against our record, line by line (docs/08 section 28), in exact fractions.

An implementation of its own. Each line of the statement is put to the record as a list of
readings, the plain one first and then each way a manager may have counted, and the first reading
that comes to what is stated is the answer. What is left differs by the plain one. Nothing is
shared with packages/calc/src/against-record.ts.
"""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass
from datetime import date, timedelta
from fractions import Fraction
from typing import Any

from calc_check import marks as mk
from calc_check import payments
from calc_check.fund import FundError, _held, _not_negative
from calc_check.suggestion import travels

Row = dict[str, Any]

LINES = (
    "committed",
    "opening",
    "contributions",
    "distributions",
    "paid_in",
    "received",
    "recallable",
    "unfunded",
    "closing",
)
_FIELD = {
    "committed": "committed",
    "opening": "opening",
    "contributions": "contributionsInPeriod",
    "distributions": "distributionsInPeriod",
    "paid_in": "paidIn",
    "received": "distributions",
    "recallable": "recallable",
    "unfunded": "unfunded",
    "closing": "value",
}


@dataclass(frozen=True)
class Reading:
    """One way the record reads for a line, over which days, and why it is not the plain way."""

    ours: Fraction
    start: date | None
    end: date | None
    why: str | None = None


def _iso(on: date | None) -> str | None:
    return None if on is None else on.isoformat()


def _line(name: str, stated: Fraction, reading: Reading | None, answer: str, **more: Any) -> Row:
    return {
        "line": name,
        "stated": travels(stated),
        "ours": None if reading is None else travels(reading.ours),
        "difference": None if reading is None else travels(stated - reading.ours),
        "answer": answer,
        "because": None if reading is None else reading.why,
        "noticed": None,
        "from": None if reading is None else _iso(reading.start),
        "to": None if reading is None else _iso(reading.end),
        "basis": None,
        **more,
    }


def _days_of_period(said: Row) -> tuple[date, list[date], bool] | None:
    """The first day of the period, the days its opening may be of, and whether it is stated."""
    end = payments.day(said["asOf"])
    if said["periodStart"] is not None:
        start = payments.day(said["periodStart"])
        if start > end:
            raise FundError("the period of the statement starts after its date", "period_order")
        return start, [start - timedelta(days=1), start], True
    if not mk.is_quarter_end(said["asOf"]):
        return None
    before = payments.day(mk.previous_quarter_end(said["asOf"]))
    return before + timedelta(days=1), [before], False


def _closed_on(statements: list[Row], days: list[date]) -> list[Row]:
    """The statements of some days, by day and then by the source that counts first."""
    read = [s for s in statements if payments.day(s["asOf"]) in days]
    return sorted(
        read,
        key=lambda s: (
            days.index(payments.day(s["asOf"])),
            payments.SOURCES.index(s["source"]),
        ),
    )


def _counted_to(before: list[Row], what: str, flows: list[Row]) -> date | None:
    """The last day whose payments the statement before had in one of its totals."""
    says = next((s for s in before if s[what] is not None), None)
    if says is None:
        return None
    ways = payments._went_in if what == "paidIn" else payments._came_back
    return payments._comes_to({**says, what: Fraction(says[what])}, what, flows, ways)


def _nets(short_in: Fraction, short_out: Fraction, again: Fraction, tie: Fraction) -> bool:
    """Short of both by one amount, which is no more than what came back to be called again."""
    return (
        min(short_in, short_out) > tie
        and abs(short_in - short_out) <= tie
        and max(short_in, short_out) <= again + tie
    )


def lines_against_record(said: Row, record: Row, tie_usd: str, pct_tolerance: str) -> list[Row]:
    """Every line a statement states, beside what our record gives for it."""
    tie = _not_negative(tie_usd, "the tie tolerance")
    share = _not_negative(pct_tolerance, "the tolerance against the record")
    flows: list[Row] = record["flows"]
    end = payments.day(said["asOf"])
    period = _days_of_period(said)
    before = [] if period is None else _closed_on(record["statements"], period[1])
    stated = {name: said[_FIELD[name]] for name in LINES}
    amounts = {name: Fraction(raw) for name, raw in stated.items() if raw is not None}
    committed = None if record["committed"] is None else Fraction(record["committed"])
    later = sorted(
        {
            on
            for on in (payments.day(f["date"]) for f in flows)
            if end < on <= end + timedelta(days=payments.DAYS_AHEAD)
        }
    )
    nothing_yet = all(payments.day(f["date"]) > end for f in flows)
    out: list[Row] = []

    def near(theirs: Fraction, ours: Fraction) -> bool:
        return abs(theirs - ours) <= tie

    def near_total(theirs: Fraction, ours: Fraction) -> bool:
        within = ours != 0 and abs(_held((theirs - ours) / abs(ours))) <= share
        return within or near(theirs, ours)

    def balance(name: str, theirs: Fraction, raw: str, on: date | None, basis: str) -> Row:
        ours = Fraction(raw)
        answer = "agrees" if near(theirs, ours) else "differs"
        return _line(name, theirs, Reading(ours, None, on), answer, basis=basis)

    def silent(name: str, theirs: Fraction, why: str, **more: Any) -> Row:
        return _line(name, theirs, None, "not_compared", because=why, **more)

    def first_day(what: str) -> date:
        assert period is not None
        opens = period[0]
        if before and payments.day(before[0]["asOf"]) == opens:
            opens += timedelta(days=1)
        counted = _counted_to(before, what, flows)
        return opens if counted is None else max(opens, counted + timedelta(days=1))

    def moved(name: str, theirs: Fraction) -> Row:
        if period is None:
            return silent(name, theirs, "no_period", to=_iso(end))
        paid = name == "contributions"
        start = first_day("paidIn" if paid else "distributions")
        due = [
            abs(Fraction(n["amount"]))
            for n in record["notices"]
            if (n["way"] == "called") == paid and period[0] <= payments.day(n["date"]) <= end
        ]
        noticed = sum(due, Fraction(0)) if due else None
        about = {"noticed": None if noticed is None else travels(noticed)}

        def readings(since: date, until: date, why: str | None) -> list[Reading]:
            ours = payments.account(flows, until, since - timedelta(days=1))
            if not paid:
                return [Reading(ours.received, since, until, why)]
            return [
                Reading(ours.paid_in, since, until, why),
                Reading(ours.paid_in + ours.beside, since, until, why or "with_fees"),
            ]

        ahead = [way for on in later for way in readings(start, on, "counted_ahead")]
        if nothing_yet:
            for way in ahead:
                if near(theirs, way.ours):
                    return _line(name, theirs, way, "agrees", basis="payments", **about)
            days = {"from": _iso(start), "to": _iso(end)}
            return silent(name, theirs, "no_payments", **about, **days)
        ways = readings(start, end, None)
        plain = ways[0]
        if stated["contributions"] is not None and stated["distributions"] is not None:
            paid_since = payments.account(flows, end, first_day("paidIn") - timedelta(days=1))
            back_since = payments.account(
                flows, end, first_day("distributions") - timedelta(days=1)
            )
            if _nets(
                paid_since.paid_in - amounts["contributions"],
                back_since.received - amounts["distributions"],
                back_since.again,
                tie,
            ):
                # The shortfall is explained whatever the size of it: it is taken as it is.
                ways.append(Reading(plain.ours, start, end, "net_of_returned"))
        ways.extend(ahead)
        if not period[2]:
            ways.extend(readings(date(end.year, 1, 1), end, "year_to_date"))
        for way in ways:
            if near(theirs, way.ours) or way.why == "net_of_returned":
                return _line(name, theirs, way, "agrees", basis="payments", **about)
        if not period[2]:
            open_ended = Reading(plain.ours, start, end, "no_period")
            return _line(name, theirs, open_ended, "not_compared", basis="payments", **about)
        told = noticed is not None and near(theirs, noticed)
        left = Reading(plain.ours, start, end, "as_noticed" if told else None)
        return _line(name, theirs, left, "differs", basis="payments", **about)

    earlier = [s for s in record["statements"] if payments.day(s["asOf"]) < end]
    held = _as_we_have_it(flows, earlier, committed, end)

    def is_whole(name: str, what: str) -> bool:
        ours = held.readings[what][0]
        return name in amounts and ours is not None and near_total(amounts[name], ours)

    def may_be_older(name: str, theirs: Fraction, ours: Fraction) -> bool:
        """Nobody said what was paid before our first payment, and what is short may be that."""
        if held.any_before or _has_the_first(record):
            return False
        if name == "unfunded":
            return theirs < ours and not is_whole("paid_in", "paid_in")
        if name == "recallable" and is_whole("received", "received"):
            return False
        return theirs > ours

    def total(name: str, theirs: Fraction) -> Row:
        def reading(now: Held, at: int, until: date, why: str | None) -> Reading | None:
            ours = now.readings[name][at]
            return None if ours is None else Reading(ours, now.rests_on, until, why)

        def said_by(now: Held) -> str:
            return "payments" if now.rests_on is None else "statement_and_payments"

        ways = [(held, reading(held, 0, end, None)), (held, reading(held, 1, end, "with_fees"))]
        if name in ("paid_in", "received") and "paid_in" in amounts and "received" in amounts:
            paid_in, received = held.readings["paid_in"][0], held.readings["received"][0]
            if (
                paid_in is not None
                and received is not None
                and _nets(
                    paid_in - amounts["paid_in"], received - amounts["received"], held.again, tie
                )
            ):
                ways.append((held, reading(held, 0, end, "net_of_returned")))
        ahead: list[tuple[Held, Reading | None]] = []
        for on in later:
            then = _as_we_have_it(flows, earlier, committed, on)
            ahead += [(then, reading(then, at, on, "counted_ahead")) for at in (0, 1)]
        for now, way in ahead if nothing_yet else ways + ahead:
            if way is not None and (near_total(theirs, way.ours) or way.why == "net_of_returned"):
                return _line(name, theirs, way, "agrees", basis=said_by(now))
        if nothing_yet:
            return silent(name, theirs, "no_payments", to=_iso(end))
        plain = ways[0][1]
        if plain is None:
            start = {"from": _iso(held.rests_on)}
            return silent(name, theirs, "older_payments", to=_iso(end), **start)
        if may_be_older(name, theirs, plain.ours):
            older = Reading(plain.ours, plain.start, end, "older_payments")
            return _line(name, theirs, older, "not_compared", basis=said_by(held))
        return _line(name, theirs, plain, "differs", basis=said_by(held))

    for name, theirs in amounts.items():
        if name == "committed":
            out.append(
                silent(name, theirs, "no_commitment")
                if committed is None
                else balance(name, theirs, record["committed"], None, "commitment")
            )
        elif name == "opening":
            out.append(_opening(theirs, record, period, before, balance, silent))
        elif name == "closing":
            mark = next((m for m in record["marks"] if m["asOf"] == said["asOf"]), None)
            out.append(
                silent(name, theirs, "no_value", to=said["asOf"])
                if mark is None
                else balance(name, theirs, mark["value"], end, "mark")
            )
        elif name in ("contributions", "distributions"):
            out.append(moved(name, theirs))
        elif name == "unfunded" and committed is None:
            out.append(silent(name, theirs, "no_commitment", to=_iso(end)))
        else:
            out.append(total(name, theirs))
    return _told_once(out, tie)


def _has_the_first(record: Row) -> bool:
    """The day we first invested is stated, and a payment of ours by then is on record."""
    if record["began"] is None:
        return False
    paid = [payments.day(f["date"]) for f in record["flows"] if f["kind"] == "contribution"]
    return bool(paid) and min(paid) <= payments.day(record["began"])


@dataclass(frozen=True)
class Held:
    """What we have of an account by a day, each total as it is and with the fees in it."""

    readings: dict[str, tuple[Fraction | None, Fraction | None]]
    again: Fraction
    rests_on: date | None
    any_before: bool


def _as_we_have_it(
    flows: list[Row], earlier: list[Row], committed: Fraction | None, until: date
) -> Held:
    """Our payments by a day or, short of an earlier statement, what that says and those since."""
    now = payments.totals(flows, earlier, until.isoformat())
    said, since = now["statement"], now["addedAfter"]
    first = (date.min, date.min) if since is None else tuple(payments.day(on) for on in since)
    in_since = payments.account(flows, until, after=first[0])
    back_since = payments.account(flows, until, after=first[1])
    left: Fraction | None = None
    if committed is not None:
        again = back_since.again if now["recallable"] is None else now["recallable"]
        left = committed - now["paidIn"] + again
        if since is not None and said["unfunded"] is not None:
            in_to, back_to = now["heldTo"]
            called = payments.account(flows, until, after=in_to).paid_in
            left = said["unfunded"] - called + payments.account(flows, until, after=back_to).again
    return Held(
        readings={
            "paid_in": (now["paidIn"], now["paidIn"] + in_since.beside),
            "received": (now["received"], None),
            "recallable": (now["recallable"], None),
            "unfunded": (left, None if left is None else left - in_since.beside),
        },
        again=back_since.again,
        rests_on=None if since is None else payments.day(said["asOf"]),
        any_before=said is not None,
    )


def differing(lines: list[Row]) -> list[str]:
    """The lines a person has to look at: a difference that is told again is not one of them."""
    return [
        row["line"]
        for row in lines
        if row["answer"] == "differs" and row["because"] != "same_difference"
    ]


def _opening(
    theirs: Fraction,
    record: Row,
    period: tuple[date, list[date], bool] | None,
    before: list[Row],
    balance: Callable[..., Row],
    silent: Callable[..., Row],
) -> Row:
    if period is None:
        return silent("opening", theirs, "no_period")
    closed = next((s for s in before if s["value"] is not None), None)
    if closed is not None:
        return balance(
            "opening", theirs, closed["value"], payments.day(closed["asOf"]), "statement"
        )
    for on in period[1]:
        for mark in record["marks"]:
            if payments.day(mark["asOf"]) == on:
                return balance("opening", theirs, mark["value"], on, "mark")
    return silent("opening", theirs, "no_closing", to=_iso(period[1][0]))


def _told_once(lines: list[Row], tie: Fraction) -> list[Row]:
    """A difference that a line above already tells, by its amount, says that it is the same one.

    Where the line above is short of what may be older than our first payment, so is this one.
    """
    apart: dict[str, tuple[Fraction, bool]] = {}
    out: list[Row] = []
    for row in lines:
        older = row["because"] == "older_payments"
        if row["difference"] is None or not (older or row["answer"] == "differs"):
            out.append(row)
            continue
        by = Fraction(row["difference"])
        told = _told_above(row["line"], apart)
        if told is not None and abs(by - told[0]) <= tie:
            older = told[1]
            row = {
                **row,
                "answer": "not_compared" if older else "differs",
                "because": "older_payments" if older else "same_difference",
            }
        apart[row["line"]] = (by, older)
        out.append(row)
    return out


def _told_above(name: str, apart: dict[str, tuple[Fraction, bool]]) -> tuple[Fraction, bool] | None:
    """What the lines above leave a line off by, and whether any of it may be older."""
    if name in ("paid_in", "received"):
        return apart.get("contributions" if name == "paid_in" else "distributions")
    if name != "unfunded":
        return None
    paid = apart.get("paid_in", apart.get("contributions"))
    parts = [] if paid is None else [(-paid[0], paid[1])]
    parts += [apart[one] for one in ("committed", "recallable") if one in apart]
    if not parts:
        return None
    return sum((by for by, _ in parts), Fraction(0)), any(older for _, older in parts)
