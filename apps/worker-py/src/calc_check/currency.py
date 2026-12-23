"""Amounts in more than one currency (docs/08 section 19), worked independently.

A figure here is a list of legs, each an amount of the position's own currency and the day whose
rate it takes: what was paid in, what came back, the value, and what the IRR runs over. A leg is
exchanged in exact fractions and rounded once to the ten places a result travels with; the rate of
a day is found by stepping back from it one day at a time. A figure with a leg that has no rate is
open. What is known of a position in its own currency comes from on_date.py.
"""

from __future__ import annotations

from collections.abc import Iterable
from dataclasses import dataclass, field
from datetime import date, timedelta
from decimal import Decimal
from fractions import Fraction
from typing import Any

from calc_check import bridge as vc
from calc_check import fund, rollup
from calc_check import on_date as od
from calc_check.irr import Flow
from calc_check.payments import PAID_IN, RECEIVED, size
from calc_check.suggestion import half_up, travels

Row = dict[str, Any]

DOLLARS = "USD"


class RateError(ValueError):
    """Rates that cannot be: two for one day, one of the dollar, one that is not above zero."""


@dataclass(frozen=True)
class Leg:
    """An amount of a position's own currency, and the day it takes its rate of."""

    amount: Fraction
    day: str


@dataclass
class Exchange:
    """From one currency into another, by what one unit of each was in dollars on a day."""

    source: str
    target: str
    rates: dict[tuple[str, date], Fraction]
    days_back: int
    needed: set[tuple[str, str]] = field(default_factory=set)
    used: dict[tuple[str, str], tuple[date, Fraction]] = field(default_factory=dict)

    def rate(self, currency: str, day: str) -> tuple[date, Fraction] | None:
        return rate_on(self.rates, currency, day, self.days_back)

    def put(self, leg: Leg, is_asked: bool = True) -> Fraction | None:
        """The leg in the other currency; None without a rate, which is then written down."""
        if self.source == self.target or leg.amount == 0:
            return leg.amount
        pair = {c: self.rate(c, leg.day) for c in (self.source, self.target)}
        lacking = [c for c, found in pair.items() if found is None]
        if is_asked:
            self.needed |= {(leg.day, c) for c in lacking}
        given, asked = pair[self.source], pair[self.target]
        if given is None or asked is None:
            return None
        if is_asked:
            for currency, found in pair.items():
                if currency != DOLLARS and found is not None:
                    self.used[(leg.day, currency)] = found
        return half_up(leg.amount * given[1] / asked[1], 10)


def rate_table(rates: list[Row]) -> dict[tuple[str, date], Fraction]:
    table: dict[tuple[str, date], Fraction] = {}
    for row in rates:
        key = (row["currency"], date.fromisoformat(row["date"]))
        dollars = Fraction(row["dollars"])
        if row["currency"] == DOLLARS or dollars <= 0 or key in table:
            raise RateError(f"no such rate: {row['currency']} {row['date']}")
        table[key] = dollars
    return table


def rate_on(
    rates: dict[tuple[str, date], Fraction], currency: str, day: str, days_back: int
) -> tuple[date, Fraction] | None:
    """The rate of the day, or of the nearest day before it, not further back than allowed."""
    asked = date.fromisoformat(day)
    if currency == DOLLARS:
        return asked, Fraction(1)
    for back in range(days_back + 1):
        found = rates.get((currency, asked - timedelta(days=back)))
        if found is not None:
            return asked - timedelta(days=back), found
    return None


def _signed(flow: Row) -> Fraction:
    return size(flow) if flow["kind"] in RECEIVED else -size(flow)


def _whole(legs: Iterable[Fraction | None]) -> Fraction | None:
    """The sum of the legs; one without a rate leaves it open."""
    amounts = list(legs)
    return None if None in amounts else sum((a for a in amounts if a is not None), Fraction(0))


def in_currency(inp: Row, as_of: str, exchange: Exchange) -> Row:
    """What a position comes to on a day in another currency; what that takes and leaves open."""
    own = od.position_on_date({**inp, "asOf": as_of})
    if exchange.source == exchange.target:
        return own
    moved = [f for f in inp["flows"] if f["date"] <= as_of and size(f) != 0]
    paid = [Leg(-_signed(f), f["date"]) for f in moved if f["kind"] in PAID_IN]
    back = [Leg(_signed(f), f["date"]) for f in moved if f["kind"] in RECEIVED]
    undated = own["addedAfter"] is not None

    def total(known: str, legs: list[Leg]) -> Fraction | None:
        if own[known] is None or undated:
            return None
        return _whole([exchange.put(leg) for leg in legs])

    paid_in, received = total("paidIn", paid), total("received", back)
    account = own["reported"]
    mark_day = as_of if account is None or account["usedUp"] else account["date"]
    value_uses: set[tuple[str, str]] = set()
    nav = None
    if own["nav"] is not None:
        nav = exchange.put(Leg(own["nav"], mark_day))
        if nav is not None and own["nav"] != 0:
            value_uses = {(mark_day, c) for c in (exchange.source, exchange.target)} & set(
                exchange.used
            )

    # The IRR: every payment, fees among them, up to the day it ends on, and the mark on that day
    # at the rate of its own.
    runs_over: list[Flow] = []
    waits = False
    if own["payments"] == "dated":
        ends = None if account is None or account["usedUp"] else account
        until = as_of if ends is None else ends["countedFrom"]
        legs = [(f["date"], Leg(_signed(f), f["date"])) for f in moved if f["date"] <= until]
        if ends is not None:
            legs.append((ends["countedFrom"], Leg(ends["amount"], ends["date"])))
        for on, leg in legs:
            amount = exchange.put(leg)
            if amount is None:
                waits = True
            else:
                runs_over.append((on, travels(amount) or Decimal(0)))

    has_gain = paid_in is not None and received is not None and nav is not None
    last = max((leg.day for leg in [*paid, *back]), default=None)
    parts_on = (last if nav == 0 else mark_day) if has_gain else None
    return {
        **own,
        "paidIn": paid_in,
        "received": received,
        "nav": nav,
        "reported": _account_in(account, exchange),
        "returnFlows": runs_over,
        "own": own,
        "undated": undated,
        "partsOn": parts_on,
        "openValue": own["nav"] is not None and nav is None,
        "openPaidIn": own["paidIn"] is not None and paid_in is None,
        "openReceived": own["received"] is not None and received is None,
        "openIrr": waits,
        "valueUses": value_uses,
        "needed": set(exchange.needed),
        "used": dict(exchange.used),
    }


def _account_in(account: Row | None, exchange: Exchange) -> Row | None:
    """The mark behind a value and what moved since, all at the rate of the day of the mark."""
    if account is None:
        return None
    there = {
        key: exchange.put(Leg(account[key], account["date"]), is_asked=False)
        for key in ("amount", "paidInSince", "receivedSince")
    }
    return None if None in there.values() else {**account, **there}


def _names(days: Iterable[tuple[str, str]]) -> list[Row]:
    return [{"currency": currency, "day": day} for day, currency in sorted(days)]


def _rates_used(position: Row, days: Iterable[tuple[str, str]]) -> list[Row]:
    return [
        {**name, "date": found[0].isoformat(), "dollars": travels(found[1])}
        for name in _names(days)
        for found in [position["used"][(name["day"], name["currency"])]]
    ]


def conversion(position: Row, exchange: Exchange) -> Row | None:
    if "own" not in position:
        return None
    in_order = _rates_used(position, position["valueUses"])
    # The value names the currency it is in first, and then the one asked for.
    in_order.sort(key=lambda r: r["currency"] != exchange.source)
    return {
        "from": exchange.source,
        "to": exchange.target,
        "open": {
            "value": position["openValue"],
            "paidIn": position["openPaidIn"],
            "received": position["openReceived"],
            "irr": position["openIrr"],
        },
        "undated": position["undated"],
        "needed": _names(position["needed"]),
        "used": _rates_used(position, position["used"]),
        "valueAt": in_order,
        "partsOn": position["partsOn"],
    }


def _of_its_own(position: Row) -> Row:
    own: Row = position.get("own", position)
    return own


def _waits_for_value_or_irr(position: Row) -> bool:
    return bool(position.get("openValue") or position.get("openIrr"))


def pooled(positions: list[Row]) -> Row:
    """The pool, and why it has no IRR: first what no rate would close, and then a rate."""
    answer = od.pooled_figures(positions)
    own = [_of_its_own(p) for p in positions]
    if any(p["nav"] is None for p in own) or not any(map(_waits_for_value_or_irr, positions)):
        return answer
    known = rollup.least_known([p["payments"] for p in own])
    why = {"missing": "payments_missing", "stated": "undated_flows", "dated": "rate_missing"}
    return {**answer, "grossIrr": None, "irrFlag": why[known]}


def coverage(positions: list[Row]) -> Row | None:
    """What a pool leaves open and why, and what the rest of it comes to."""
    own = [_of_its_own(p) for p in positions]
    lacks = {
        "withoutValue": sum(p["nav"] is None for p in own),
        "withoutPayments": sum(p["paidIn"] is None for p in own),
        "withoutDistributions": sum(p["paidIn"] is not None and p["received"] is None for p in own),
        "withoutDates": sum(p["payments"] == "stated" for p in own),
    }
    figures = ("nav", "paidIn", "received")
    whole = [p for p in positions if all(p[key] is not None for key in figures)]
    dated = [
        p
        for p in positions
        if p["nav"] is not None and p["payments"] == "dated" and not _waits_for_value_or_irr(p)
    ]
    if len(whole) == len(dated) == len(positions):
        return None

    def rest(part: list[Row]) -> Row | None:
        return pooled(part) if 0 < len(part) < len(positions) else None

    over, rate = rest(whole), rest(dated)
    answer: Row = {
        **lacks,
        "multiplesOver": None
        if over is None
        else {k: v for k, v in over.items() if k == "count" or k not in od.RATE},
        "irrOver": None if rate is None else {k: rate[k] for k in od.RATE},
    }
    waiting = [p for p in positions if p.get("needed")]
    if waiting:
        days = {(currency, day) for p in waiting for day, currency in p["needed"]}
        answer["withoutRate"] = len(waiting)
        answer["ratesMissing"] = [
            {"currency": c, "days": sorted(day for other, day in days if other == c)}
            for c in sorted({c for c, _ in days})
        ]
    undated = sum(1 for p in positions if p.get("undated"))
    return {**answer, "withoutDay": undated} if undated else answer


def _figure(raw: str | None) -> Decimal | None:
    return None if raw is None else Decimal(raw)


def gain(position: Row, entry: Row, current: Row, exchange: Exchange) -> Row | None:
    """Our gain by driver at the rate of one day, and what is left of it: what the rates did."""
    if "own" not in position or position["partsOn"] is None:
        return None
    points = [
        {key: _figure(at.get(key)) for key in ("ebitda", "ev", "netDebt", "revenue")}
        for at in (entry, current)
    ]
    company: Any = vc.bridge(*points)
    own = position["own"]
    if company is None or own["paidIn"] == 0:
        return None

    def exact(value: Fraction) -> Decimal:
        return travels(value) or Decimal(0)

    ours = own["received"] + own["nav"] - own["paidIn"]
    split = vc.gain_by_driver(
        exact(ours),
        exact(own["paidIn"]),
        company["equityAtEntry"],
        company["ebitdaGrowth"],
        company["multipleExpansion"],
        company["debtPaydown"],
        company["revenueGrowth"],
    )
    if isinstance(split, str):
        return None

    def there(part: str) -> Fraction | None:
        amount = split[part]
        if amount is None:
            return None
        return exchange.put(Leg(Fraction(amount), position["partsOn"]), is_asked=False)

    four = {key: there(key) for key in rollup.PARTS}
    whole = _whole(four.values())
    if whole is None:
        return None
    total = position["received"] + position["nav"] - position["paidIn"]
    revenue, growth = there("revenueGrowth"), four["ebitdaGrowth"]
    margin = None if revenue is None or growth is None else growth - revenue
    return {
        **{key: travels(value) for key, value in four.items()},
        "revenueGrowth": travels(revenue),
        "marginChange": travels(margin),
        "exchangeRate": travels(total - whole),
        "gain": travels(total),
    }


def account(question: Row, rates: dict[tuple[str, date], Fraction]) -> Row:
    """A commitment in another currency: its account as any position's, and what is open by its own.

    The commitment and what may still be called of it have no day: both take the last rate on or
    before the day asked for, out of a longer look back (rule 19.4).
    """
    own = fund.commitment_account(question)
    source, target, as_of = question["currency"], question["to"], question["asOf"]
    dated = Exchange(source, target, rates, question["daysBack"])
    without_day = Exchange(source, target, rates, question["openDaysBack"])

    def open_part(raw: str | None) -> Decimal | None:
        return None if raw is None else travels(without_day.put(Leg(Fraction(raw), as_of)))

    committed, open_there = open_part(question["commitment"]), open_part(own["unfunded"])
    if source == target:
        nothing_put = {"undated": False, "needed": [], "valueAt": [], "openAt": []}
        return {
            **own,
            "committed": committed,
            "conversion": {"from": source, "to": target, **nothing_put},
        }
    position = {
        **question,
        "marks": question["marks"] or [],
        "exitDate": None if question["marks"] is None else question["exitDate"],
    }
    there = in_currency(position, as_of, dated)
    alone = pooled([there])
    account_there = there["reported"]
    nothing = own["paidIn"] is None and own["distributed"] is None and own["stated"] is None
    received = None if nothing or own["distributed"] is None else there["received"]

    split = dict.fromkeys([*fund.SUM_KEYS.values(), "notSplitToDate"])
    again = None
    if received is not None:
        back = [f for f in question["flows"] if f["date"] <= as_of and f["kind"] in RECEIVED]

        def part(chosen: list[Row]) -> Fraction:
            legs = [Leg(_signed(f), f["date"]) for f in chosen]
            return _whole(dated.put(leg, is_asked=False) for leg in legs) or Fraction(0)

        for character, key in fund.SUM_KEYS.items():
            split[key] = travels(part([f for f in back if f["character"] == character]))
        split["notSplitToDate"] = travels(part([f for f in back if f["character"] is None]))
        again = part([f for f in back if f["kind"] == "recallable"])
    return {
        **own,
        **split,
        "paidIn": None if nothing else travels(there["paidIn"]),
        "distributed": travels(received),
        "recallable": travels(again),
        "unfunded": open_there,
        "nav": travels(there["nav"]),
        "navDate": None if account_there is None else account_there["date"],
        "reported": od.reported_as_it_travels(account_there),
        **{key: alone[key] for key in ("dpi", "rvpi", "tvpi", "irrFlag")},
        "irr": alone["grossIrr"],
        "committed": committed,
        "conversion": {
            "from": source,
            "to": target,
            "undated": there["undated"],
            "needed": _names(dated.needed | without_day.needed),
            "valueAt": sorted(
                _rates_used(there, there["valueUses"]), key=lambda r: r["currency"] != source
            ),
            "openAt": _rates_used({"used": without_day.used}, without_day.used),
        },
    }


def moved_in_currency(inp: Row, start: str | None, end: str, exchange: Exchange) -> Row:
    """Rule 19.8: what went in and came back between two values, in another currency, as it travels.

    Our own payments of the time between are legs of their own days. Where they are not the whole of
    what is known to have moved, a total says it, and a total has no day.
    """
    own = od.moved_between(inp, start, end)
    if exchange.source == exchange.target:
        return {**own, "open": {"paidIn": None, "received": None}, "needed": [], "used": []}
    first = None if start is None else od.worth_on_date({**inp, "asOf": start})
    until = od.worth_on_date({**inp, "asOf": end}).held_to
    there: dict[str, Fraction | None] = {}
    why: dict[str, str | None] = {}
    for side, (key, kinds) in enumerate((("paidIn", PAID_IN), ("received", RECEIVED))):
        there[key], why[key] = None, None
        if own[key] is None:
            continue
        legs = [
            Leg(size(f), f["date"])
            for f in inp["flows"]
            if f["kind"] in kinds
            and size(f) != 0
            and date.fromisoformat(f["date"]) <= until[side]
            and (first is None or date.fromisoformat(f["date"]) > first.held_to[side])
        ]
        if Fraction(own[key]) == 0:
            there[key] = Fraction(0)
        elif sum((leg.amount for leg in legs), Fraction(0)) != Fraction(own[key]):
            why[key] = "no_day"
        else:
            there[key] = _whole([exchange.put(leg) for leg in legs])
            why[key] = "no_rate" if there[key] is None else None
    return {
        "paidIn": travels(there["paidIn"]),
        "received": travels(there["received"]),
        "hasMoved": own["hasMoved"],
        "open": why,
        "needed": _names(exchange.needed),
        "used": _rates_used({"used": exchange.used}, exchange.used),
    }


def answers(inp: Row) -> Row:
    """Every question of a book in more than one currency, as fixture 56 and the cross-check ask."""

    def table(question: Row) -> dict[tuple[str, date], Fraction]:
        without = question.get("without") or []
        kept = [r for r in inp["rates"] if f"{r['currency']} {r['date']}" not in without]
        return rate_table(kept)

    def exchange_of(name: str, question: Row) -> Exchange:
        source = inp["positions"][name]["currency"]
        return Exchange(source, question["to"], table(question), question["daysBack"])

    def held(name: str, question: Row) -> Row:
        return in_currency(inp["positions"][name], question["asOf"], exchange_of(name, question))

    def case(question: Row) -> Row:
        position = held(question["position"], question)
        return {
            **pooled([position]),
            "reported": od.reported_as_it_travels(position["reported"]),
            "conversion": conversion(position, exchange_of(question["position"], question)),
        }

    def pool(question: Row) -> Row:
        positions = [held(name, question) for name in question["positions"]]
        return {**pooled(positions), "coverage": coverage(positions)}

    def lookup(question: Row) -> Row | None:
        found = rate_on(table({}), question["currency"], question["day"], question["daysBack"])
        if found is None:
            return None
        return {"date": found[0].isoformat(), "dollars": travels(found[1])}

    def amount(question: Row) -> Row:
        exchange = Exchange(question["from"], question["to"], table({}), question["daysBack"])
        result = exchange.put(Leg(Fraction(question["amount"]), question["day"]))
        first = question["from"]
        used = _rates_used({"used": exchange.used}, exchange.used)
        return {
            "amount": travels(result),
            "used": sorted(used, key=lambda r: r["currency"] != first),
            "needed": sorted(_names(exchange.needed), key=lambda r: r["currency"] != first),
        }

    return {
        "lookups": [lookup(q) for q in inp["lookups"]],
        "amounts": [amount(q) for q in inp["amounts"]],
        "cases": [case(q) for q in inp["cases"]],
        "pools": [pool(q) for q in inp["pools"]],
        "gains": [
            gain(
                held(q["position"], q),
                q["entry"],
                q["current"],
                exchange_of(q["position"], q),
            )
            for q in inp["gains"]
        ],
        "accounts": [account(q, table(q)) for q in inp["accounts"]],
        "moves": [
            moved_in_currency(
                inp["positions"][q["position"]],
                q["from"],
                q["asOf"],
                exchange_of(q["position"], q),
            )
            for q in inp["moves"]
        ],
    }
