"""Properties of amounts in more than one currency (docs/08 section 19), on the Python side.

Golden fixture 56 pins the worked examples and the cross-check compares both implementations; these
hold for any book and any rates.
"""

from datetime import date, timedelta
from decimal import Decimal
from fractions import Fraction
from typing import Any

import pytest
from hypothesis import given, settings
from hypothesis import strategies as st

from calc_check import currency
from calc_check import on_date as od

Row = dict[str, Any]
START = date(2021, 1, 1)
DAYS = 400
AS_OF = (START + timedelta(days=DAYS)).isoformat()


def on_day(n: int) -> str:
    return (START + timedelta(days=n)).isoformat()


money = st.integers(100, 900_000_000).map(lambda c: str(Decimal(c) / 100))
some_day = st.integers(0, DAYS).map(on_day)
dollars = st.integers(1_000_000, 2_000_000_000).map(lambda n: str(Decimal(n).scaleb(-8)))


@st.composite
def book(draw: st.DrawFn) -> Row:
    """A position in euros that was paid for, with money back, fees and a mark or none."""
    paid = ("contribution", "fee")
    kinds = st.sampled_from(["contribution", "contribution", "distribution", "interest", "fee"])
    rows = draw(st.lists(st.tuples(some_day, kinds, money), max_size=6))
    flows = [{"date": on_day(0), "kind": "contribution", "amount": f"-{draw(money)}"}]
    flows += [
        {"date": day, "kind": kind, "amount": f"-{size}" if kind in paid else size}
        for day, kind, size in rows
    ]
    marks = draw(st.lists(st.tuples(some_day, money), max_size=2))
    return {
        "currency": "EUR",
        "flows": flows,
        "marks": [{"periodEnd": day, "state": "Locked", "fairValue": v} for day, v in marks],
        "exitDate": draw(st.one_of(st.none(), some_day)),
    }


def a_million_times(position: Row) -> Row:
    """The same position in amounts the size of a book's.

    The solver of the twin ends once the value left over is under a set amount, so the rate it
    finds for a position of one euro is good to fewer places than that of one of a million.
    """

    def more(amount: str) -> str:
        return str(Decimal(amount) * 1_000_000)

    return {
        **position,
        "flows": [{**f, "amount": more(f["amount"])} for f in position["flows"]],
        "marks": [{**m, "fairValue": more(m["fairValue"])} for m in position["marks"]],
    }


@st.composite
def rates(draw: st.DrawFn) -> list[Row]:
    """Euros on some days of the year and pounds on others."""
    days = st.sets(st.integers(-4, DAYS), min_size=1, max_size=40)
    return [
        {"currency": code, "date": on_day(n), "dollars": draw(dollars)}
        for code in ("EUR", "GBP")
        for n in sorted(draw(days))
    ]


def exchange(table: list[Row], source: str = "EUR", target: str = "USD") -> currency.Exchange:
    return currency.Exchange(source, target, currency.rate_table(table), 4)


@settings(max_examples=200, deadline=None)
@given(rates(), st.integers(-6, DAYS + 9), st.integers(0, 120))
def test_the_rate_of_a_day_is_the_last_before_it_and_never_older_than_allowed(
    table: list[Row], n: int, back: int
) -> None:
    found = currency.rate_on(currency.rate_table(table), "EUR", on_day(n), back)
    before = [r for r in table if r["currency"] == "EUR" and r["date"] <= on_day(n)]
    last = max(before, key=lambda r: str(r["date"]), default=None)
    if last is None or date.fromisoformat(last["date"]) < START + timedelta(days=n - back):
        assert found is None
    else:
        assert found == (date.fromisoformat(last["date"]), Fraction(last["dollars"]))


@settings(max_examples=150, deadline=None)
@given(book(), rates())
def test_a_figure_is_open_where_an_amount_of_its_own_has_no_rate_and_closes_with_it(
    position: Row, table: list[Row]
) -> None:
    there = currency.in_currency(position, AS_OF, exchange(table))
    own = od.position_on_date({**position, "asOf": AS_OF})
    lacking = {day for day, _ in there["needed"]}
    known = {day for day, _ in there["used"]}
    assert not lacking & known
    is_open = [there[key] for key in ("openValue", "openPaidIn", "openReceived", "openIrr")]
    assert any(is_open) == bool(lacking)
    # With a rate for each of those days, and for no other, nothing waits any more.
    more = [{"currency": "EUR", "date": day, "dollars": "1.25"} for day in sorted(lacking)]
    whole = currency.in_currency(position, AS_OF, exchange([*table, *more]))
    assert not whole["needed"]
    for key in ("paidIn", "received", "nav"):
        assert (whole[key] is None) == (own[key] is None)
        if there[key] is not None:
            assert there[key] == whole[key]


@settings(max_examples=100, deadline=None)
@given(book().map(a_million_times), dollars)
def test_a_rate_that_never_moves_changes_no_multiple_and_does_nothing_to_a_gain(
    position: Row, rate: str
) -> None:
    table = [{"currency": "EUR", "date": on_day(n), "dollars": rate} for n in range(DAYS + 1)]
    own = od.position_on_date({**position, "asOf": AS_OF})
    there = currency.in_currency(position, AS_OF, exchange(table))
    mine, theirs = od.pooled_figures([own]), currency.pooled([there])
    assert mine["irrFlag"] == theirs["irrFlag"]
    for key in ("dpi", "rvpi", "tvpi", "grossMoic", "grossIrr"):
        assert (mine[key] is None) == (theirs[key] is None)
        if mine[key] is not None:
            assert abs(mine[key] - theirs[key]) <= Decimal("0.0000001")
    figures = {"ebitda": "10", "ev": "100", "netDebt": "40", "revenue": "50"}
    now = {"ebitda": "12", "ev": "132", "netDebt": "42", "revenue": "57.5"}
    split = currency.gain(there, figures, now, exchange(table))
    if split is not None:
        assert abs(split["exchangeRate"]) <= Decimal("0.0000001")


@settings(max_examples=150, deadline=None)
@given(book(), rates())
def test_the_five_parts_are_the_gain_and_have_a_rate_wherever_it_has(
    position: Row, table: list[Row]
) -> None:
    there = currency.in_currency(position, AS_OF, exchange(table))
    figures = {"ebitda": "10", "ev": "100", "netDebt": "40"}
    now = {"ebitda": "13", "ev": "121", "netDebt": "37"}
    split = currency.gain(there, figures, now, exchange(table))
    known = all(there[key] is not None for key in ("paidIn", "received", "nav"))
    assert (split is not None) == (known and there["own"]["paidIn"] != 0)
    if split is not None:
        parts = ("ebitdaGrowth", "multipleExpansion", "debtPaydown", "other", "exchangeRate")
        assert sum((Fraction(split[key]) for key in parts), Fraction(0)) == Fraction(split["gain"])


@settings(max_examples=100, deadline=None)
@given(st.lists(book(), min_size=1, max_size=3), rates())
def test_a_pool_sums_what_its_positions_come_to_and_names_what_each_waits_for(
    positions: list[Row], table: list[Row]
) -> None:
    there = [currency.in_currency(p, AS_OF, exchange(table)) for p in positions]
    pool, beside = currency.pooled(there), currency.coverage(there)
    navs = [p["nav"] for p in there]
    assert (pool["nav"] is None) == (None in navs)
    if None not in navs:
        assert Fraction(pool["nav"]) == sum(navs, Fraction(0))
    waiting = [p for p in there if p["needed"]]
    assert (beside or {}).get("withoutRate", 0) == len(waiting)
    named = {day for row in (beside or {}).get("ratesMissing", []) for day in row["days"]}
    assert named == {day for p in waiting for day, _ in p["needed"]}


@settings(max_examples=150, deadline=None)
@given(book(), rates(), st.lists(st.integers(1, 390), min_size=1, max_size=3, unique=True))
def test_the_lines_of_a_position_have_each_payment_once_at_the_rate_of_its_day(
    position: Row, table: list[Row], days: list[int]
) -> None:
    ends = [on_day(n) for n in sorted(days)]
    own = [od.moved_between(position, a, b) for a, b in zip([None, *ends], ends, strict=False)]
    there = [
        currency.moved_in_currency(position, a, b, exchange(table))
        for a, b in zip([None, *ends], ends, strict=False)
    ]
    held = od.worth_on_date({**position, "asOf": ends[-1]}).held_to
    for side, key in enumerate(("paidIn", "received")):
        for mine, theirs in zip(own, there, strict=True):
            # Every payment is on record here, so a rate is all that can be missing.
            assert theirs["open"][key] in (None, "no_rate")
            assert (theirs[key] is None) == (mine[key] is None or theirs["open"][key] is not None)
        if any(line[key] is None for line in there):
            continue
        kinds = ("contribution",) if side == 0 else ("distribution", "interest")
        paid = [
            exchange(table).put(currency.Leg(abs(Fraction(f["amount"])), f["date"]))
            for f in position["flows"]
            if f["kind"] in kinds and date.fromisoformat(f["date"]) <= held[side]
        ]
        assert None not in paid
        total = sum((amount for amount in paid if amount is not None), Fraction(0))
        assert sum((Fraction(line[key]) for line in there), Fraction(0)) == total


def test_rates_that_cannot_be_are_refused() -> None:
    euro = {"currency": "EUR", "date": "2024-06-28", "dollars": "1.07"}
    for wrong in (
        [euro, {**euro, "dollars": "1.08"}],
        [{**euro, "dollars": "0"}],
        [{**euro, "currency": "USD", "dollars": "1"}],
    ):
        with pytest.raises(currency.RateError):
            currency.rate_table(wrong)
