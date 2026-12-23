"""A sale recorded by a person (docs/08 section 27, rules 27.1 and 27.2), in exact fractions.

A buyer owes an account that opens on the day of the sale and is run down by what he pays: what a
person says is still to come is what stands on it at its end. The value kept for the day of the
sale is that account before the money of the day. A part sold is a split of the cost, and what it
brought beside it. Nothing here shares code with packages/calc/src/sale.ts.
"""

from __future__ import annotations

from datetime import date, timedelta
from fractions import Fraction
from typing import Any

from calc_check import on_date
from calc_check.payments import RECEIVED, account, day, size
from calc_check.suggestion import cents, travels

Row = dict[str, Any]

# What of the money received is capital that came back: a loan repaid, and what may be called again.
CAPITAL_BACK = ("principal", "recallable")


class SaleError(ValueError):
    def __init__(self, message: str, code: str = "invalid_sale") -> None:
        super().__init__(message)
        self.code = code


def _amount(raw: str) -> Fraction:
    value = Fraction(raw)
    if value < 0:
        raise SaleError("an amount of a sale cannot be below zero")
    return value


# ---- 27.1 ----


def _still_owed(flows: list[Row], at_the_end: Fraction, on: date) -> Fraction:
    """What the buyer owes once a day is over: what he pays later, and what is left at the end."""
    later = account(flows, date.max, on)
    return max(at_the_end + later.received - later.paid_in, Fraction(0))


def sale_of_all(inp: Row) -> Row:
    """Rule 27.1: what is owed after the day of a sale, and the value to keep for that day."""
    at_the_end = _amount(inp["toCome"])
    flows = list(inp["flows"])
    if inp["received"] is not None:
        _amount(inp["received"]["amount"])
        flows.append({**inp["received"], "kind": "distribution"})
    sold = day(inp["soldOn"])
    record = {**inp, "flows": flows, "exitDate": inp["soldOn"]}

    def says_so(on: date) -> bool:
        worth = on_date.worth_on_date({**record, "asOf": on.isoformat()}).amount
        return worth is not None and worth == _still_owed(flows, at_the_end, on)

    # The account moves on the days of money after the sale: it is read then and the day before.
    moves = {day(f["date"]) for f in flows if f["kind"] in RECEIVED and size(f) > 0}
    days = {on - timedelta(days=back) for on in moves if on > sold for back in (0, 1)}
    needs_none = at_the_end == 0 and all(says_so(on) for on in {sold, *days})
    after = account(flows, date.max, sold)
    of_the_day = account(flows, sold, sold - timedelta(days=1)).received
    opens_at = max(at_the_end + after.received - after.paid_in + of_the_day, Fraction(0))

    later = [m for m in inp["marks"] if m["state"] == "Locked" and day(m["periodEnd"]) > sold]
    last = max(later, key=lambda m: day(m["periodEnd"]), default=None)
    said_later: Row | None = None
    if last is not None:
        owed_then = _still_owed(flows, at_the_end, day(last["periodEnd"]))
        if Fraction(last["fairValue"]) != owed_then:
            said_later = {
                "date": last["periodEnd"],
                "value": travels(Fraction(last["fairValue"])),
                "owed": travels(owed_then),
            }
    return {
        "owed": travels(_still_owed(flows, at_the_end, sold)),
        "value": None if needs_none else travels(opens_at),
        "saidLater": said_later,
    }


# ---- 27.2 ----


def cost_held_on(inp: Row) -> Row:
    """Rule 27.2: what is left at cost, from the last cost stated or from all that was paid in."""
    until = day(inp["asOf"])
    if inp["exitDate"] is not None and day(inp["exitDate"]) <= until:
        return {"cost": travels(Fraction(0)), "statedOn": None}
    stated = [
        s for s in inp.get("statements") or [] if s["cost"] is not None and day(s["asOf"]) <= until
    ]
    last = max(stated, key=lambda s: day(s["asOf"]), default=None)
    since = date.min if last is None else day(last["asOf"])
    went_in: Fraction | None
    if last is None:
        went_in = on_date.position_on_date(inp)["paidIn"]
    else:
        went_in = Fraction(last["cost"]) + account(inp["flows"], until, since).paid_in
    came_back = sum(
        (
            size(f)
            for f in inp["flows"]
            if f["kind"] in CAPITAL_BACK and since < day(f["date"]) <= until
        ),
        Fraction(0),
    )
    return {
        "cost": None if went_in is None else travels(max(went_in - came_back, Fraction(0))),
        "statedOn": None if last is None else last["asOf"],
    }


def part_sold(inp: Row) -> Row:
    """Rule 27.2: what a part cost, what it brought, and what is left at cost."""
    share = Fraction(inp["shareSold"])
    if not 0 < share < 1:
        raise SaleError("a part is more than nothing and less than all", "invalid_share_sold")
    cost, to_come = _amount(inp["costSold"]), _amount(inp["toCome"])
    received = None if inp["received"] is None else _amount(inp["received"])
    held = None if inp["costHeld"] is None else _amount(inp["costHeld"])
    if held is not None and cost > held:
        raise SaleError("more cost went than was held", "cost_above_held")
    brought = None if received is None else received + to_come
    return {
        "costOffered": None if held is None else travels(cents(held * share)),
        "costLeft": None if held is None else travels(held - cost),
        "proceeds": travels(brought),
        "gain": None if brought is None else travels(brought - cost),
        "multiple": None if brought is None or cost == 0 else travels(brought / cost),
        "reason": "no_proceeds" if brought is None else ("no_cost" if cost == 0 else None),
    }


def parts_sold_together(parts: list[Row]) -> Row:
    """The parts added up over those whose money is on record."""
    priced = [p for p in parts if p["received"] is not None]

    def total(key: str) -> Fraction:
        return sum((Fraction(p[key]) for p in priced), Fraction(0))

    received, to_come, cost = total("received"), total("toCome"), total("costSold")
    brought = received + to_come
    return {
        "count": len(parts),
        "withProceeds": len(priced),
        "received": travels(received),
        "toCome": travels(to_come),
        "proceeds": travels(brought),
        "costSold": travels(cost),
        "gain": travels(brought - cost),
        "multiple": None if cost == 0 else travels(brought / cost),
    }
