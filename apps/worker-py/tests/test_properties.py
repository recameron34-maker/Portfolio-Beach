import random
from datetime import date, timedelta
from decimal import Decimal, localcontext
from fractions import Fraction
from itertools import pairwise
from typing import Any, cast

import pytest
from hypothesis import assume, example, given, settings
from hypothesis import strategies as st

from calc_check import (
    CTX,
    attribution,
    bridge,
    capital,
    credit,
    fund,
    limits,
    marks,
    multiples,
    on_date,
    pacing,
    payments,
    rollup,
    sale,
    securities,
    through_fund,
)
from calc_check import suggestion as sg
from calc_check import underwriting as uw
from calc_check.irr import Flow, npv, xirr

# How long one example takes says how busy the machine is, not whether a figure is right.
settings.register_profile("no clock", deadline=None)
settings.load_profile("no clock")


@st.composite
def flows(draw: st.DrawFn) -> list[Flow]:
    start = date(2015, 1, 1)
    items = draw(
        st.lists(st.tuples(st.integers(0, 3650), st.integers(1, 5_000_000)), min_size=1, max_size=4)
    )
    out: list[Flow] = [(start.isoformat(), Decimal(-1_000_000))]
    for day, amount in items:
        out.append(((start + timedelta(days=day + 1)).isoformat(), Decimal(amount)))
    return out


@settings(max_examples=40, deadline=None)
@given(flows(), st.integers(2, 1000))
def test_irr_scale_invariant(fs: list[Flow], k: int) -> None:
    a = xirr(fs)
    b = xirr([(d, amt * k) for d, amt in fs])
    if a.value is None or b.value is None:
        assert a.reason == b.reason
        return
    assert abs(a.value - b.value) < Decimal("1e-9")


@settings(max_examples=40, deadline=None)
@given(flows())
def test_npv_at_irr_is_zero(fs: list[Flow]) -> None:
    r = xirr(fs)
    if r.value is not None:
        assert abs(npv(fs, r.value)) <= Decimal("1e-8")


@settings(max_examples=40, deadline=None)
@given(
    flows(),
    st.lists(st.tuples(st.integers(1, 7300), st.integers(0, 5_000_000)), min_size=1, max_size=3),
)
def test_days_that_come_to_nothing_move_no_irr(
    fs: list[Flow], settled: list[tuple[int, int]]
) -> None:
    # A zero, or a payment out and back in one day, up to twenty years before the first money.
    early: list[Flow] = []
    for days, amount in settled:
        day = (date(2015, 1, 1) - timedelta(days=days)).isoformat()
        early += [(day, Decimal(-amount)), (day, Decimal(amount))]
    alone, beside = xirr(fs), xirr([*early, *fs])
    assert (beside.value, beside.reason) == (alone.value, alone.reason)


def test_a_zero_long_before_a_loss_makes_no_gain_of_it() -> None:
    held: list[Flow] = [("2020-01-01", Decimal(-100)), ("2021-12-31", Decimal(90))]
    r = xirr([("2012-01-01", Decimal(0)), *held])
    assert r.value is not None and abs((1 + r.value) ** 2 - Decimal("0.9")) < Decimal("1e-9")


def test_an_irr_that_the_search_looks_at_is_found_and_not_the_next_one() -> None:
    # At 20.01% these come to nothing to the last bit of a floating point number.
    r = xirr(
        [
            ("2019-01-01", Decimal("-10000000000")),
            ("2020-01-01", Decimal("3000000000")),
            ("2020-12-31", Decimal("-2000000000")),
            ("2021-12-31", Decimal("15363800330.01")),
        ]
    )
    assert r.value is not None and abs(r.value - Decimal("0.2001")) < Decimal("1e-12")


def _meeting(apart: int, *rates: str) -> list[Flow]:
    """Flows so many days apart that come to nothing at each of the rates, and at no other."""
    zero = Decimal(0)
    with localcontext(prec=80):
        # The product of (factor - factor at the rate), multiplied out by the powers of the factor.
        powers = [Decimal(1_000_000)]
        for rate in rates:
            at = (1 + Decimal(rate)) ** (Decimal(-apart) / 365)
            pairs = zip([zero, *powers], [*powers, zero], strict=True)
            powers = [lower - at * own for lower, own in pairs]
    first = date(2020, 1, 1)
    return [((first + timedelta(days=i * apart)).isoformat(), x) for i, x in enumerate(powers)]


def test_irrs_close_together_are_told_apart_and_one_alone_is_given_to_twelve_places() -> None:
    # The value is so flat here that a float's last bit has its sign, and the tolerance its rate.
    assert xirr(_meeting(1, "-0.02", "0.0005", "0.02")).reason == "multiple_irr"
    assert xirr(_meeting(1, "0.1", "0.10015", "0.1012")).reason == "multiple_irr"
    alone = xirr(_meeting(1, "0.8452", "0.8472", "0.8473"))
    assert alone.value is not None and abs(alone.value - Decimal("0.8452")) < Decimal("1e-12")


def test_an_irr_that_the_search_looks_at_has_no_sign_there_and_the_next_rate_decides() -> None:
    # On either side of two rates the value has one sign, so neither is seen, wherever they lie.
    for looked in range(-7999, 20_000, 1000):
        for beside in (looked - 4, looked + 4):
            assert xirr(_meeting(365, f"{looked}e-4", f"{beside}e-4")).reason == "no_root"


def test_a_day_comes_to_nothing_to_the_last_digit_however_many_its_payments_have() -> None:
    # Fifty digits before the point: a total rounded on the way would keep some of them as money.
    much = "7" * 50 + ".77"
    held: list[Flow] = [("2020-01-02", Decimal(-100)), ("2022-01-02", Decimal(90))]
    settled: list[Flow] = [("2010-01-04", Decimal(f"-{much}")), ("2010-01-04", Decimal(much))]
    assert xirr(settled + held).value == xirr(held).value


def test_days_that_all_come_to_nothing_have_no_irr() -> None:
    settled: list[Flow] = [("2020-01-01", Decimal(-100)), ("2020-01-01", Decimal(100))]
    r = xirr([*settled, ("2022-01-01", Decimal(0))])
    assert (r.value, r.reason) == (None, "no_root")


@given(st.integers(1, 1_000_000), st.integers(0, 1_000_000), st.integers(0, 1_000_000))
def test_tvpi_is_dpi_plus_rvpi(pi: int, dist: int, nav: int) -> None:
    t = multiples.tvpi(Decimal(dist), Decimal(nav), Decimal(pi))
    d = multiples.dpi(Decimal(dist), Decimal(pi))
    r = multiples.rvpi(Decimal(nav), Decimal(pi))
    assert t is not None and d is not None and r is not None
    assert abs(t - (d + r)) <= Decimal("1e-22") * max(Decimal(1), t)


@given(st.integers(1, 100_000_000), st.integers(0, 2000))
def test_par_never_falls_on_pik(par: int, bps: int) -> None:
    after = credit.capitalize_pik(Decimal(par), Decimal(bps) / Decimal(10000), "quarterly")
    assert after >= Decimal(par)


@given(st.integers(1, 900_000_000), st.integers(0, 900_000_000), st.integers(0, 99))
def test_value_change_rebuilds_the_current_value(prior: int, current: int, cents: int) -> None:
    now = Decimal(current) + Decimal(cents) / Decimal(100)
    change = multiples.value_change(now, Decimal(prior))
    assert change is not None
    rebuilt = Decimal(prior) * (change + 1)
    assert abs(rebuilt - now) <= (now + Decimal(prior)) * Decimal("1e-25")
    assert (change > 0) == (now > prior)
    assert (change < 0) == (now < prior)


@given(st.integers(0, 1_000_000))
def test_value_change_is_none_without_a_base(current: int) -> None:
    assert multiples.value_change(Decimal(current), Decimal(0)) is None
    assert multiples.value_change(None, Decimal(10)) is None
    assert multiples.value_change(Decimal(current), None) is None


def cents(lo: int, hi: int) -> st.SearchStrategy[Decimal]:
    """Dollars and cents between two whole-dollar bounds."""
    return st.integers(lo * 100, hi * 100).map(lambda c: Decimal(c) / Decimal(100))


@st.composite
def company(draw: st.DrawFn) -> dict[str, Decimal | None]:
    """A company at one date: positive EBITDA, EV of 2 to 40 turns, net cash to 90% net debt."""
    ebitda = draw(cents(100_000, 2_000_000_000))
    ev = (ebitda * draw(st.integers(200, 4000)) / Decimal(100)).quantize(Decimal("0.01"))
    net_debt = (ev * draw(st.integers(-20, 90)) / Decimal(100)).quantize(Decimal("0.01"))
    revenue = (ebitda * draw(st.integers(150, 2000)) / Decimal(100)).quantize(Decimal("0.01"))
    return {"ebitda": ebitda, "ev": ev, "netDebt": net_debt, "revenue": revenue}


DRIVERS = ("ebitdaGrowth", "multipleExpansion", "debtPaydown")


def whole(*parts: Decimal) -> Fraction:
    """The exact sum of decimals, free of any rounding context."""
    return sum((Fraction(p) for p in parts), Fraction(0))


@settings(max_examples=150, deadline=None)
@given(company(), company())
def test_bridge_drivers_sum_exactly_to_the_equity_change(
    entry: dict[str, Decimal | None], current: dict[str, Decimal | None]
) -> None:
    b = bridge.bridge(entry, current)
    assert b is not None
    parts = [cast(Decimal, b[k]) for k in DRIVERS]
    total = cast(Decimal, b["total"])
    assert whole(*parts) == Fraction(total)
    ev0, d0 = cast(Decimal, entry["ev"]), cast(Decimal, entry["netDebt"])
    ev1, d1 = cast(Decimal, current["ev"]), cast(Decimal, current["netDebt"])
    assert Fraction(total) == whole(ev1, -d1, -ev0, d0)
    assert Fraction(parts[2]) == whole(d0, -d1)
    # The remainder given to the multiple is the substitution step itself, to the held places.
    e0, e1 = cast(Decimal, entry["ebitda"]), cast(Decimal, current["ebitda"])
    step = Fraction(e1) * (Fraction(ev1) / Fraction(e1) - Fraction(ev0) / Fraction(e0))
    assert abs(Fraction(parts[1]) - step) <= Fraction(1, 10**20)
    shares = cast(dict[str, Decimal] | None, b["shares"])
    if shares is not None:
        largest = max(abs(Fraction(v)) for v in shares.values())
        assert abs(whole(*shares.values()) - 1) <= Fraction(1, 10**28) * max(largest, Fraction(1))


@settings(max_examples=150, deadline=None)
@given(company(), company())
def test_ebitda_step_is_the_revenue_step_plus_the_margin_step(
    entry: dict[str, Decimal | None], current: dict[str, Decimal | None]
) -> None:
    b = bridge.bridge(entry, current)
    four = attribution.attribution(
        {k: cast(Decimal, v) for k, v in entry.items()},
        {k: cast(Decimal, v) for k, v in current.items()},
    )
    assert b is not None and four is not None
    tol = Fraction(1, 10**12)

    def near(mine: object, *theirs: Decimal) -> bool:
        return abs(Fraction(cast(Decimal, mine)) - whole(*theirs)) <= tol

    assert near(b["ebitdaGrowth"], four["revenueGrowth"], four["marginChange"])
    assert near(b["multipleExpansion"], four["multipleChange"])
    assert near(b["debtPaydown"], four["netDebtChange"])
    assert near(b["revenueGrowth"], four["revenueGrowth"])
    revenue, margin = cast(Decimal, b["revenueGrowth"]), cast(Decimal, b["marginChange"])
    assert whole(revenue, margin) == Fraction(cast(Decimal, b["ebitdaGrowth"]))


def split_of(
    b: dict[str, Decimal | dict[str, Decimal] | None], gain: Decimal, invested: Decimal
) -> dict[str, Decimal | None] | str:
    return bridge.gain_by_driver(
        gain,
        invested,
        cast(Decimal, b["equityAtEntry"]),
        cast(Decimal, b["ebitdaGrowth"]),
        cast(Decimal, b["multipleExpansion"]),
        cast(Decimal, b["debtPaydown"]),
        cast(Decimal | None, b["revenueGrowth"]),
    )


@settings(max_examples=150, deadline=None)
@given(company(), company(), cents(1, 2_000_000_000), cents(-2_000_000_000, 2_000_000_000))
def test_gain_parts_with_the_remainder_sum_exactly_to_the_gain(
    entry: dict[str, Decimal | None],
    current: dict[str, Decimal | None],
    invested: Decimal,
    gain: Decimal,
) -> None:
    b = bridge.bridge(entry, current)
    assert b is not None
    equity = cast(Decimal, b["equityAtEntry"])
    split = split_of(b, gain, invested)
    if equity <= 0:
        assert split == "non_positive_entry_equity"
        return
    assert not isinstance(split, str)
    parts = [cast(Decimal, split[k]) for k in DRIVERS]
    other = cast(Decimal, split["other"])
    # Any stake, any gain, any company total (zero included).
    assert whole(*parts, other) == Fraction(gain)
    stake = Fraction(invested) / Fraction(equity)
    for key, part in zip(DRIVERS, parts, strict=True):
        exact = stake * Fraction(cast(Decimal, b[key]))
        assert abs(Fraction(part) - exact) <= Fraction(1, 2 * 10**10)
    revenue, margin = cast(Decimal, split["revenueGrowth"]), cast(Decimal, split["marginChange"])
    assert whole(revenue, margin) == Fraction(parts[0])


@settings(max_examples=150, deadline=None)
@given(
    company(),
    company(),
    cents(1, 20_000_000),
    cents(-2_000_000_000, 2_000_000_000),
    st.integers(2, 100),
)
def test_driver_parts_scale_linearly_with_the_stake(
    entry: dict[str, Decimal | None],
    current: dict[str, Decimal | None],
    invested: Decimal,
    gain: Decimal,
    k: int,
) -> None:
    b = bridge.bridge(entry, current)
    assert b is not None
    assume(cast(Decimal, b["equityAtEntry"]) > 0)
    one = split_of(b, gain, invested)
    many = split_of(b, gain, invested * k)
    assert not isinstance(one, str) and not isinstance(many, str)
    # One rounding at the tenth place on each side: k halves and one more.
    tol = Fraction(k + 1, 2 * 10**10)
    for key in DRIVERS:
        scaled = Fraction(cast(Decimal, one[key])) * k
        assert abs(Fraction(cast(Decimal, many[key])) - scaled) <= tol


@given(
    st.lists(st.integers(1, 400), min_size=1, max_size=8, unique=True),
    st.integers(-5000, 50_000),
)
def test_bands_hold_every_value_exactly_once(tenths: list[int], hundredths: int) -> None:
    edges = [Decimal(t) / Decimal(10) for t in sorted(tenths)]
    value = Decimal(hundredths) / Decimal(100)
    index = bridge.band_index(value, edges)
    bounds: list[Decimal | None] = [None, *edges, None]

    def holds(i: int) -> bool:
        lower, upper = bounds[i], bounds[i + 1]
        return (lower is None or lower <= value) and (upper is None or value < upper)

    assert [i for i in range(len(edges) + 1) if holds(i)] == [index]
    labels = bridge.band_labels(edges)
    assert len(labels) == len(edges) + 1 and len(set(labels)) == len(labels)
    for i, edge in enumerate(edges):
        assert bridge.band_index(edge, edges) == i + 1


def unmoved(day: str, amount: Decimal) -> dict[str, Any]:
    """The mark behind a value as it travels, with no cash since."""
    return {
        "amount": str(amount),
        "date": day,
        "countedFrom": day,
        "paidInSince": "0",
        "receivedSince": "0",
        "usedUp": False,
    }


@st.composite
def rollup_row(draw: st.DrawFn) -> dict[str, Any]:
    """A position row as it travels: our figures, the parts of its gain and its signed flows."""
    invested = draw(cents(1, 60_000_000))
    received = draw(st.one_of(st.none(), cents(1, 80_000_000)))
    nav = draw(st.one_of(st.none(), cents(0, 90_000_000)))
    distributions = received or Decimal(0)
    gain = None if nav is None else distributions + nav - invested
    parts = [draw(cents(-40_000_000, 40_000_000)) for _ in range(3)]
    split = None
    if gain is not None and draw(st.booleans()):
        split = {
            "ebitdaGrowth": str(parts[0]),
            "multipleExpansion": str(parts[1]),
            "debtPaydown": str(parts[2]),
            "other": str(gain - parts[0] - parts[1] - parts[2]),
            "revenueGrowth": None,
            "marginChange": None,
        }
    flows = [{"date": "2020-03-31", "amount": str(-invested)}]
    if received is not None:
        flows.append({"date": "2023-09-30", "amount": str(received)})
    reason = "no_gain" if gain is None else "missing_figures"
    return {
        "invested": str(invested),
        "nav": None if nav is None else str(nav),
        "reported": None if nav is None else unmoved("2024-06-30", nav),
        "distributions": str(distributions),
        "gain": None if gain is None else str(gain),
        "gainByDriver": split,
        "gainNotCalculable": None if split is not None else reason,
        "growth": {"ebitdaGrowth": None},
        "flows": flows,
        "entryMultipleBand": "band_0",
        "entryLeverageBand": "band_0",
    }


@settings(max_examples=100, deadline=None)
@given(st.lists(rollup_row(), max_size=8), st.lists(st.booleans(), min_size=8, max_size=8))
def test_rollup_parts_are_the_gain_and_add_over_any_split_of_the_rows(
    rows: list[dict[str, Any]], side: list[bool]
) -> None:
    def total(p: dict[str, Any], key: str) -> Fraction:
        return Fraction(0) if p[key] is None else Fraction(p[key])

    def part(p: dict[str, Any], key: str) -> Fraction:
        return Fraction(0) if p["gainByDriver"] is None else Fraction(p["gainByDriver"][key])

    everything = rollup.portfolio(rows)
    parts = sum((part(everything, k) for k in rollup.PARTS), Fraction(0))
    assert parts == total(everything, "gain")
    assert total(everything, "invested") + parts == total(everything, "totalValue")
    counted = sum(r["count"] for r in everything["notCalculable"])
    assert everything["positions"] + counted == len(rows)
    one = rollup.portfolio([r for r, s in zip(rows, side, strict=False) if s])
    other = rollup.portfolio([r for r, s in zip(rows, side, strict=False) if not s])
    for key in ("invested", "nav", "distributions", "totalValue", "gain"):
        assert total(everything, key) == total(one, key) + total(other, key)
    for key in rollup.PARTS:
        assert part(everything, key) == part(one, key) + part(other, key)


@settings(max_examples=40, deadline=None)
@given(st.lists(rollup_row(), min_size=1, max_size=4))
def test_a_cohort_pools_what_the_irr_of_each_row_runs_over(rows: list[dict[str, Any]]) -> None:
    band = {"key": "band_0", "label": "Below 8.0x", "lower": None, "upper": "8"}
    answer = rollup.cohort(band, rows)
    if any(r["nav"] is None for r in rows):
        assert answer["irrFlag"] == "no_valuation" and answer["grossIrr"] is None
        return
    # A row's own mark ends its flows, on the mark's own day; nothing is added on any other day.
    pooled: list[Flow] = [(f["date"], Decimal(f["amount"])) for r in rows for f in r["flows"]]
    pooled += [(r["reported"]["countedFrom"], Decimal(r["reported"]["amount"])) for r in rows]
    alone = xirr(pooled)
    assert (answer["grossIrr"], answer["irrFlag"]) == (alone.value, alone.reason)


RANK = {"behind": 0, "on_plan": 1, "ahead": 2}


@st.composite
def plan_span(draw: st.DrawFn) -> tuple[list[dict[str, str | None]], str, str, str]:
    """Two plan points with every figure, and a day strictly between them."""
    start = date(2019, 1, 1) + timedelta(days=draw(st.integers(0, 2000)))
    length = draw(st.integers(2, 2000))
    day = start + timedelta(days=draw(st.integers(1, length - 1)))
    end = start + timedelta(days=length)

    def point(on: date) -> dict[str, str | None]:
        return {
            "periodEnd": on.isoformat(),
            "revenueLtm": str(draw(cents(1, 4_000_000_000))),
            "ebitdaLtm": str(draw(cents(1, 900_000_000))),
            "netDebt": str(draw(cents(-200_000_000, 3_000_000_000))),
        }

    return [point(start), point(end)], start.isoformat(), day.isoformat(), end.isoformat()


@given(plan_span(), st.sampled_from(uw.METRICS))
def test_plan_between_two_dates_lies_between_their_figures(
    span: tuple[list[dict[str, str | None]], str, str, str], metric: str
) -> None:
    points, start, day, end = span
    first, _, _ = uw.plan_at(points, metric, start)
    last, _, _ = uw.plan_at(points, metric, end)
    plan, line, reason = uw.plan_at(points, metric, day)
    assert first is not None and last is not None and plan is not None
    assert line and reason is None
    assert min(first, last) <= plan <= max(first, last)
    # Outside the two dates there is no figure, and none is borrowed from the nearest point.
    before = (date.fromisoformat(start) - timedelta(days=1)).isoformat()
    after = (date.fromisoformat(end) + timedelta(days=1)).isoformat()
    assert uw.plan_at(points, metric, before) == (None, False, "before_plan_start")
    assert uw.plan_at(points, metric, after) == (None, False, "past_plan_end")


@given(plan_span(), cents(-900_000_000, 1_800_000_000), cents(-900_000_000, 1_800_000_000))
def test_a_higher_ebitda_never_reads_worse_and_a_higher_net_debt_never_better(
    span: tuple[list[dict[str, str | None]], str, str, str], a: Decimal, b: Decimal
) -> None:
    points, _, day, _ = span
    low, high = sorted((a, b))

    def rows(value: Decimal) -> dict[str, Any]:
        quarter: dict[str, str | None] = {
            "periodEnd": day,
            "revenueLtm": None,
            "ebitdaLtm": str(value),
            "netDebt": str(value),
        }
        return {r["metric"]: r for r in uw.plan_metrics(points, quarter, "0.05")}

    lower, higher = rows(low), rows(high)
    assert RANK[higher["ebitda"]["status"]] >= RANK[lower["ebitda"]["status"]]
    assert lower["revenue"]["notCalculable"] == "missing_actual"
    debt_low, debt_high = lower["net_debt"]["status"], higher["net_debt"]["status"]
    assert (debt_low is None) == (debt_high is None)
    if debt_low is not None:
        assert RANK[debt_high] <= RANK[debt_low]
    for row in (*lower.values(), *higher.values()):
        if row["variance"] is not None:
            assert row["variance"] == row["actual"] - row["plan"]


@st.composite
def held_position(draw: st.DrawFn) -> dict[str, Any]:
    """Our flows on a position: a first funding, follow-ons and money back, read some days on."""
    funded = date(2015, 1, 1) + timedelta(days=draw(st.integers(0, 2500)))
    first = draw(cents(100_000, 60_000_000))
    paid: list[dict[str, str]] = [{"date": funded.isoformat(), "amount": str(-first)}]
    invested, distributions, last = first, Decimal(0), 0
    later = st.tuples(st.integers(1, 2400), st.booleans(), cents(1, 30_000_000))
    for day, follow_on, amount in draw(st.lists(later, max_size=5)):
        last = max(last, day)
        if follow_on:
            invested += amount
        else:
            distributions += amount
        on = (funded + timedelta(days=day)).isoformat()
        paid.append({"date": on, "amount": str(-amount if follow_on else amount)})
    return {
        "asOf": (funded + timedelta(days=last + draw(st.integers(0, 400)))).isoformat(),
        "flows": paid,
        "invested": str(invested),
        "distributions": str(distributions),
    }


def loan_against(position: dict[str, Any], rate: Decimal) -> dict[str, Any]:
    """A loan underwritten at a rate whose planned repayment is the day the position is read."""
    return {
        "form": "credit",
        "plannedExitDate": position["asOf"],
        "exitMultiple": None,
        "grossMoic": "1.5",
        "grossIrr": str(rate),
        "points": [],
    }


def returns_of(
    position: dict[str, Any], rate: Decimal, nav: Decimal, irr: Decimal | None
) -> dict[str, Any]:
    moic = (Fraction(position["distributions"]) + Fraction(nav)) / Fraction(position["invested"])
    inp = {
        **position,
        "reported": unmoved(position["asOf"], nav),
        "isActive": True,
        "grossMoic": str(uw.travels(moic)),
        "grossIrr": None if irr is None else str(irr),
        "irrFlag": None,
    }
    return uw.returns(loan_against(position, rate), inp, Fraction(2, 100))


@settings(max_examples=150, deadline=None)
@given(held_position(), st.integers(-3000, 6000))
def test_a_nav_on_the_path_earns_the_underwritten_rate_and_closes_the_moic_gap(
    position: dict[str, Any], bp: int
) -> None:
    rate = Decimal(bp) / Decimal(10000)
    nav = uw.path_value(position["flows"], rate, position["asOf"])
    # With the path value as the terminal value, the flows are worth nothing at the rate: it is
    # their IRR. The value is held to ten places, and discounting can grow that last place.
    closed: list[Flow] = [(f["date"], Decimal(f["amount"])) for f in position["flows"]]
    closed.append((position["asOf"], nav))
    assert abs(npv(closed, rate)) <= Decimal("1e-7")
    answer = returns_of(position, rate, nav, None)
    assert answer["pathNotCalculable"] is None
    assert answer["moicOnPath"] == answer["grossMoic"]
    assert answer["moicGap"] == 0


@settings(max_examples=150, deadline=None)
@given(
    held_position(),
    st.integers(-3000, 6000),
    st.tuples(cents(0, 90_000_000), cents(0, 90_000_000)),
    st.tuples(st.integers(-9000, 30000), st.integers(-9000, 30000)),
)
def test_a_higher_nav_never_lowers_the_moic_gap_nor_a_higher_irr_its_status(
    position: dict[str, Any], bp: int, navs: tuple[Decimal, Decimal], irrs: tuple[int, int]
) -> None:
    rate = Decimal(bp) / Decimal(10000)
    low_irr, high_irr = (Decimal(i) / Decimal(10000) for i in sorted(irrs))
    lower = returns_of(position, rate, min(navs), low_irr)
    higher = returns_of(position, rate, max(navs), high_irr)
    assert higher["moicGap"] >= lower["moicGap"]
    assert RANK[higher["irrStatus"]] >= RANK[lower["irrStatus"]]
    # The gap is the IRR received less the underwritten one, in points, and the path is one path.
    assert higher["irrGap"] == high_irr - rate
    assert higher["moicOnPath"] == lower["moicOnPath"]
    # After the planned repayment there is no path to stand on, whatever the mark.
    late = {**position, "asOf": (date.fromisoformat(position["asOf"]) + timedelta(1)).isoformat()}
    case = loan_against(position, rate)
    unread = {"grossMoic": "1.2", "grossIrr": None, "irrFlag": None, "reported": None}
    inp = {**late, "isActive": True, **unread}
    assert uw.returns(case, inp, Fraction(2, 100))["pathNotCalculable"] == "past_plan_end"


@settings(max_examples=100, deadline=None)
@given(
    held_position(),
    st.integers(-3000, 6000),
    st.lists(st.tuples(st.integers(1, 200), st.booleans(), cents(1, 900_000)), max_size=4),
)
def test_cash_after_a_mark_on_the_path_leaves_both_gaps_closed(
    position: dict[str, Any], bp: int, later: list[tuple[int, bool, Decimal]]
) -> None:
    rate = Decimal(bp) / Decimal(10000)
    mark = uw.path_value(position["flows"], rate, position["asOf"])
    paid_in = sum((amount for _, called, amount in later if called), Decimal(0))
    received = sum((amount for _, called, amount in later if not called), Decimal(0))
    left = mark + paid_in - received
    assume(left >= 0)
    moved = [
        {
            "date": shifted(position["asOf"], day),
            "amount": str(-amount if called else amount),
        }
        for day, called, amount in later
    ]
    after: dict[str, Any] = {
        "asOf": shifted(position["asOf"], 200),
        "flows": [*position["flows"], *moved],
        "invested": str(Decimal(position["invested"]) + paid_in),
        "distributions": str(Decimal(position["distributions"]) + received),
    }
    moic = (Fraction(after["distributions"]) + Fraction(left)) / Fraction(after["invested"])
    answer = uw.returns(
        loan_against(after, rate),
        {
            **after,
            "isActive": True,
            # Our IRR ends in the mark on its own day, so the path is read there too.
            "reported": {
                **unmoved(position["asOf"], mark),
                "paidInSince": str(paid_in),
                "receivedSince": str(received),
            },
            "grossMoic": str(uw.travels(moic)),
            "grossIrr": str(rate),
            "irrFlag": None,
        },
        Fraction(2, 100),
    )
    assert (answer["irrGap"], answer["moicGap"]) == (0, 0)


@settings(max_examples=150, deadline=None)
@given(
    company(),
    company(),
    st.integers(300, 2500),
    st.tuples(*(cents(-900_000_000, 900_000_000) for _ in DRIVERS)),
)
def test_planned_bridge_adds_up_to_the_planned_equity_change(
    entry: dict[str, Decimal | None],
    at_exit: dict[str, Decimal | None],
    turns: int,
    earned: tuple[Decimal, ...],
) -> None:
    multiple = Fraction(turns, 100)
    case = {
        "plannedExitDate": "2026-06-30",
        "points": [
            {
                "periodEnd": "2026-06-30",
                "revenueLtm": None,
                "ebitdaLtm": str(at_exit["ebitda"]),
                "netDebt": str(at_exit["netDebt"]),
            }
        ],
    }
    actual = dict(zip(DRIVERS, earned, strict=True)) | {"total": sum(earned, Decimal(0))}
    inp = {
        "entry": {
            "periodEnd": "2021-06-30",
            "ebitdaLtm": str(entry["ebitda"]),
            "ev": str(entry["ev"]),
            "netDebt": str(entry["netDebt"]),
        },
        "current": {"periodEnd": "2024-06-30"},
        "bridge": {key: str(value) for key, value in actual.items()},
        "bridgeNotCalculable": None,
    }
    answer = uw.value_creation(case, multiple, inp)
    planned = answer["planned"]
    assert planned is not None and answer["notCalculable"] is None
    # The planned total is the planned change in equity value: exit EV less exit net debt, less
    # the same at entry. The three drivers are that total, within the last place each is held to.
    assert entry["ev"] is not None and entry["netDebt"] is not None
    assert at_exit["ebitda"] is not None and at_exit["netDebt"] is not None
    change = (
        multiple * Fraction(at_exit["ebitda"])
        - Fraction(at_exit["netDebt"])
        - (Fraction(entry["ev"]) - Fraction(entry["netDebt"]))
    )
    assert planned["total"] == uw.travels(change)
    assert abs(whole(*(planned[key] for key in DRIVERS)) - change) <= Fraction(2, 10**10)
    for key in uw.DRIVERS:
        share = answer["progress"][key]
        if planned[key] <= 0:
            assert share is None
        else:
            # Progress times the planned figure gives back what was earned, to the last place.
            rebuilt = Fraction(share) * Fraction(planned[key])
            assert abs(rebuilt - Fraction(actual[key])) <= Fraction(planned[key]) / 10**10
    assert answer["actual"] == actual
    assert answer["timePassed"] == uw.travels(Fraction(1096, 1826))


@given(
    st.integers(min_value=-2_000, max_value=4_000),
    st.integers(min_value=1, max_value=4_000),
)
def test_time_passed_is_never_below_zero(gone: int, whole: int) -> None:
    # docs/08 section 11 rule 4: no time passed for a quarter dated before the entry snapshot.
    entry = date(2020, 1, 1)
    point = {"revenueLtm": None, "ebitdaLtm": "10", "netDebt": "5"}
    exit_day = (entry + timedelta(days=whole)).isoformat()
    case = {
        "form": "equity",
        "plannedExitDate": exit_day,
        "exitMultiple": "10",
        "grossMoic": "2",
        "grossIrr": "0.2",
        "points": [{"periodEnd": entry.isoformat(), **point}, {"periodEnd": exit_day, **point}],
    }
    quarter = {"periodEnd": (entry + timedelta(days=gone)).isoformat(), **point}
    inp = {
        "entry": {"periodEnd": entry.isoformat(), "ev": "100", **point},
        "current": quarter,
        "bridge": None,
        "bridgeNotCalculable": "missing_figures",
    }
    passed = uw.value_creation(case, Fraction(10), inp)["timePassed"]
    if gone < 0:
        assert passed is None
    else:
        assert passed == uw.travels(Fraction(gone, whole))
        assert passed >= 0


def test_a_last_place_difference_is_seen_on_a_figure_of_any_size() -> None:
    # docs/08 section 11: the two implementations agree to the last place, also on a plan figure
    # of hundreds of millions, where a relative tolerance would let ten places slip.
    ours = {"plan": Decimal("445100516.1393063584"), "status": "on_plan"}
    assert uw.differences(ours, {"plan": "445100516.1393063584", "status": "on_plan"}, "row") == []
    assert uw.differences(ours, {"plan": "445100516.13930635840", "status": "on_plan"}, "row") == []
    assert uw.differences(ours, {"plan": "445100516.1393063585", "status": "on_plan"}, "row") == [
        "row.plan: 445100516.1393063584 vs 445100516.1393063585"
    ]
    assert uw.differences(ours, {"plan": "445100516.1393063584", "status": "behind"}, "row") == [
        "row.status: on_plan vs behind"
    ]


@settings(max_examples=150, deadline=None)
@given(
    st.lists(st.integers(0, 60), unique=True, max_size=6),
    st.lists(st.integers(0, 60), unique=True, max_size=8),
    st.one_of(st.none(), st.integers(0, 60)),
)
def test_series_holds_each_plan_date_and_each_quarter_so_far_once_and_in_order(
    plan_months: list[int], quarter_months: list[int], current_month: int | None
) -> None:
    def day(month: int) -> str:
        return (date(2021, 6, 30) + timedelta(days=30 * month)).isoformat()

    def figures(month: int, revenue: int | None) -> dict[str, str | None]:
        return {
            "periodEnd": day(month),
            "revenueLtm": None if revenue is None else f"{revenue + month}000000.00",
            "ebitdaLtm": f"{40 + month}000000.00",
            "netDebt": None,
        }

    points = [figures(m, 200) for m in plan_months]
    quarters = [figures(m, 190) for m in quarter_months]
    current = None if current_month is None else figures(current_month, None)
    # Without a current quarter no quarter counts; with one, those dated before it and itself.
    counted: dict[str, dict[str, str | None]] = {}
    if current is not None and current_month is not None:
        counted = {day(m): figures(m, 190) for m in quarter_months if m < current_month}
        counted[day(current_month)] = current
    want = sorted({day(m) for m in plan_months} | set(counted))
    out = uw.series(points, quarters, current)
    assert [s["metric"] for s in out] == list(uw.METRICS)
    for one in out:
        metric = str(one["metric"])
        column = {"ebitda": "ebitdaLtm", "revenue": "revenueLtm", "net_debt": "netDebt"}[metric]
        assert [row["periodEnd"] for row in one["points"]] == want
        for row in one["points"]:
            # An actual is a quarter's own figure or nothing: it is never read off a line.
            quarter = counted.get(row["periodEnd"])
            own = None if quarter is None else quarter[column]
            assert row["actual"] == (None if own is None else Decimal(own))
            plan, line, _ = uw.plan_at(points, metric, row["periodEnd"])
            assert row["plan"] == (None if plan is None else uw.travels(plan))
            assert row["interpolated"] is line
            if metric == "net_debt":
                assert row["plan"] is None and row["actual"] is None


# ---- Valuation suggestions (docs/08 section 12) ----

HALF_A_CENT = Decimal("0.005")


def stake_input(mark: Decimal, then: Decimal, now: Decimal) -> dict[str, Any]:
    """Rule 12.2's inputs for a company with no net debt at either end."""
    return {
        "referenceMark": str(mark),
        "flowsSinceReferenceMark": False,
        "reference": {"ev": str(then), "netDebt": "0.00"},
        "current": {"ev": str(now), "netDebt": "0.00"},
    }


def statement_value(ending: Decimal, share: Decimal | None) -> Decimal | None:
    lines: dict[str, str | None] = {
        "beginningBalance": None,
        "contributionsInPeriod": None,
        "distributionsInPeriod": None,
        "netGainLoss": None,
        "endingBalance": str(ending),
        "contributionsToDate": None,
        "share": None if share is None else str(share),
    }
    return cast(Decimal | None, sg.statement_mark(lines, "0", "25000", "0.02")["value"])


@settings(max_examples=150, deadline=None)
@given(
    cents(1, 900_000_000),
    st.integers(2, 9),
    cents(1, 900_000_000),
    cents(1, 900_000_000),
)
def test_scaling_the_reference_mark_scales_the_suggested_value_to_the_cent(
    mark: Decimal, k: int, then: Decimal, now: Decimal
) -> None:
    one = sg.stake_mark(stake_input(mark, then, now))["value"]
    many = sg.stake_mark(stake_input(mark * k, then, now))["value"]
    if one is None or many is None:
        # Only a figure under half a cent has no value here.
        assert (one is None) == (mark * now / then < HALF_A_CENT)
        return
    # Each value is within half a cent of the exact figure.
    assert abs(many - one * k) <= HALF_A_CENT * (k + 1)


@settings(max_examples=150, deadline=None)
@given(
    cents(1, 900_000_000),
    cents(1, 900_000_000),
    cents(-200_000_000, 900_000_000),
    cents(-200_000_000, 900_000_000),
)
def test_an_unchanged_equity_value_gives_back_the_reference_mark(
    mark: Decimal, equity: Decimal, debt_then: Decimal, debt_now: Decimal
) -> None:
    answer = sg.stake_mark(
        {
            "referenceMark": str(mark),
            "flowsSinceReferenceMark": False,
            "reference": {"ev": str(equity + debt_then), "netDebt": str(debt_then)},
            "current": {"ev": str(equity + debt_now), "netDebt": str(debt_now)},
        }
    )
    assert answer["reason"] is None
    assert answer["value"] == mark
    assert answer["referenceEquity"] == answer["equity"] == equity


@settings(max_examples=150, deadline=None)
@given(cents(1, 900_000_000), st.integers(1, 2500), st.integers(2, 4))
def test_a_statement_value_is_linear_in_our_share_to_the_cent(
    ending: Decimal, ten_thousandths: int, k: int
) -> None:
    share = Decimal(ten_thousandths) / Decimal(10_000)
    one = statement_value(ending, share)
    many = statement_value(ending, share * k)
    assert statement_value(ending, Decimal(1)) == ending == statement_value(ending, None)
    if one is None or many is None:
        assert (one is None) == (ending * share < HALF_A_CENT)
        return
    assert abs(many - one * k) <= HALF_A_CENT * (k + 1)
    assert many <= ending


@settings(max_examples=150, deadline=None)
@given(
    cents(1, 900_000_000),
    st.integers(1, 900_000_000),
    st.integers(4, 20),
    cents(-200_000_000, 900_000_000),
    st.integers(1, 900_000_000),
    cents(-200_000_000, 900_000_000),
)
def test_the_multiple_held_is_rule_12_2_at_the_enterprise_value_it_implies(
    mark: Decimal,
    ebitda_then: int,
    multiple: int,
    debt_then: Decimal,
    ebitda_now: int,
    debt_now: Decimal,
) -> None:
    # A whole multiple, so the enterprise value it gives is exact and rule 12.2 can be asked.
    then = {"ev": f"{ebitda_then * multiple}.00", "netDebt": str(debt_then)}
    by_multiple = sg.held_multiple_mark(
        {
            "referenceMark": str(mark),
            "flowsSinceReferenceMark": False,
            "reference": {**then, "ebitda": f"{ebitda_then}.00"},
            "current": {"ebitda": f"{ebitda_now}.00", "netDebt": str(debt_now)},
        }
    )
    by_value = sg.stake_mark(
        {
            "referenceMark": str(mark),
            "flowsSinceReferenceMark": False,
            "reference": then,
            "current": {"ev": f"{ebitda_now * multiple}.00", "netDebt": str(debt_now)},
        }
    )
    assert by_multiple["value"] == by_value["value"]
    assert by_multiple["reason"] == by_value["reason"]
    assert (by_multiple["value"] is None) == (by_multiple["reason"] is not None)


@settings(max_examples=150, deadline=None)
@given(
    cents(1, 900_000_000),
    cents(1, 900_000_000),
    st.booleans(),
    cents(0, 90_000_000),
    cents(0, 90_000_000),
)
def test_the_mark_plus_the_change_is_the_value_and_the_net_of_flows_follows_from_it(
    suggested: Decimal, current: Decimal, previous: bool, paid_in: Decimal, paid_out: Decimal
) -> None:
    answer = sg.mark_comparison(
        {
            "suggested": str(suggested),
            "current": str(current),
            "currentIsPreviousQuarter": previous,
            "statement": {
                "beginningBalance": str(current),
                "contributionsInPeriod": str(paid_in),
                "distributionsInPeriod": str(paid_out),
                "tieToleranceUsd": "0",
            },
        },
        "0.1",
    )
    assert current + answer["change"] == suggested
    assert answer["variance"] is (previous and abs(answer["changePct"]) >= Decimal("0.1"))
    if previous:
        assert answer["netOfFlows"] == answer["change"] - paid_in + paid_out
    else:
        assert answer["netOfFlows"] is None and answer["netOfFlowsPct"] is None
    crossed = sg.cross_check(str(suggested), str(current), "0.1")
    assert crossed["difference"] == answer["change"]
    assert crossed["differencePct"] == answer["changePct"]


# ---- Which marks and flows count for a suggestion's quarter (docs/08 section 12) ----

QUARTER_ENDS = st.builds(
    lambda year, month: (
        date(year + month // 12, month % 12 + 1, 1) - timedelta(days=1)
    ).isoformat(),
    st.integers(2015, 2030),
    st.sampled_from([3, 6, 9, 12]),
)
MARK_STATES = st.sampled_from(["Locked", "Locked", "Draft", "Reopened", "OpsPrepared"])


def shifted(iso: str, days: int) -> str:
    return (date.fromisoformat(iso) + timedelta(days=days)).isoformat()


def cents_of(value: Fraction) -> Decimal:
    """An amount in whole cents, no more than the value given."""
    return Decimal(int(value * 100)) / Decimal(100)


@st.composite
def marks_near(draw: st.DrawFn, quarter_end: str) -> list[dict[str, Any]]:
    days = draw(st.lists(st.integers(-800, 120), max_size=6))
    return [
        {"id": f"m{n}", "periodEnd": shifted(quarter_end, d), "state": draw(MARK_STATES)}
        for n, d in enumerate(days)
    ]


@settings(max_examples=120, deadline=None)
@given(QUARTER_ENDS, st.integers(0, 40), st.integers(0, 40))
def test_a_date_within_the_tolerance_of_a_quarter_end_reports_for_it(
    quarter_end: str, tolerance: int, away: int
) -> None:
    assert marks.aligned_quarter_end(quarter_end, tolerance) == quarter_end
    for d in (shifted(quarter_end, away), shifted(quarter_end, -away)):
        # Forty days is nearer this quarter end than any other, so the tolerance alone decides.
        expected = quarter_end if away <= tolerance else d
        assert marks.aligned_quarter_end(d, tolerance) == expected


@settings(max_examples=120, deadline=None)
@given(st.data(), QUARTER_ENDS, st.integers(0, 10))
def test_the_reference_is_a_locked_mark_of_an_earlier_date_and_none_is_later(
    data: st.DataObject, quarter_end: str, tolerance: int
) -> None:
    rows = data.draw(marks_near(quarter_end))
    found = marks.latest_locked_before(rows, quarter_end, tolerance)
    earlier = [
        m
        for m in rows
        if m["state"] == "Locked"
        and marks.aligned_quarter_end(m["periodEnd"], tolerance) < quarter_end
    ]
    if found is None:
        assert earlier == []
        return
    assert found["mark"] in earlier
    assert all(m["periodEnd"] <= found["mark"]["periodEnd"] for m in earlier)
    assert found["ageQuarters"] >= 0
    # The previous quarter's mark is exactly one quarter old and reports for a quarter end.
    assert found["previousQuarter"] is (
        found["ageQuarters"] == 1 and marks.is_quarter_end(found["reportsFor"])
    )
    # A quarter that is marked is so by a Locked mark that is not an earlier one.
    later = [m for m in rows if m["state"] == "Locked" and m not in earlier]
    assert marks.locked_for_or_after(rows, quarter_end, tolerance) is (later != [])


@settings(max_examples=120, deadline=None)
@given(
    QUARTER_ENDS,
    st.lists(st.integers(-400, 400), max_size=5),
    st.integers(0, 300),
    st.integers(0, 300),
)
def test_a_window_of_flows_splits_into_two_that_share_no_date(
    quarter_end: str, days: list[int], first: int, second: int
) -> None:
    rows = [{"date": shifted(quarter_end, d)} for d in days]
    start = shifted(quarter_end, -first - second)
    middle = shifted(quarter_end, -second)
    whole = marks.has_flow_between(rows, start, quarter_end)
    assert whole is (
        marks.has_flow_between(rows, start, middle)
        or marks.has_flow_between(rows, middle, quarter_end)
    )
    assert marks.has_flow_between(rows, quarter_end, quarter_end) is False


@settings(max_examples=80, deadline=None)
@given(QUARTER_ENDS, st.integers(1, 40))
def test_quarters_count_back_one_at_a_time(quarter_end: str, steps: int) -> None:
    earlier = quarter_end
    for _ in range(steps):
        earlier = marks.previous_quarter_end(earlier)
    assert marks.quarters_between(earlier, quarter_end) == steps
    assert marks.quarters_between(quarter_end, earlier) == -steps


# ---- A value and its cash on one date (docs/08 section 2) ----

MARKED_ON = "2023-09-30"
READ_ON = "2023-12-22"


@st.composite
def dated_flows(draw: st.DrawFn, earliest: int, latest: int) -> list[dict[str, str]]:
    """Flows of every kind, a number of days from the day of the mark."""
    kinds = [*payments.PAID_IN, *payments.BESIDE, *payments.RECEIVED]
    items = st.tuples(st.integers(earliest, latest), st.sampled_from(kinds), cents(1, 3_000_000))
    return [
        {
            "date": shifted(MARKED_ON, day),
            "kind": kind,
            "amount": str(size if kind in payments.RECEIVED else -size),
        }
        for day, kind, size in draw(st.lists(items, max_size=5))
    ]


def read(
    flows: list[dict[str, str]], mark: Decimal, as_of: str = READ_ON, **facts: Any
) -> dict[str, Any]:
    """A held position with one Locked mark, on a day."""
    marks = [{"periodEnd": MARKED_ON, "state": "Locked", "fairValue": str(mark)}]
    return on_date.position_on_date(
        {"exitDate": None, "flows": flows, "marks": marks, "asOf": as_of, **facts}
    )


@settings(max_examples=60, deadline=None)
@given(
    cents(1_000_000, 40_000_000), dated_flows(-1200, 0), dated_flows(1, 83), cents(0, 60_000_000)
)
def test_cash_after_the_mark_is_no_gain_no_loss_and_no_other_irr(
    first: Decimal, before: list[dict[str, str]], after: list[dict[str, str]], mark: Decimal
) -> None:
    funded = {"date": "2020-01-15", "kind": "contribution", "amount": str(-first)}
    then = read([funded, *before], mark, MARKED_ON)
    now = read([funded, *before, *after], mark)
    left = Fraction(mark) + now["reported"]["paidInSince"] - now["reported"]["receivedSince"]
    # Never below zero, and used up exactly when more came back than the mark could hold.
    assert now["nav"] == max(left, Fraction(0))
    assert now["reported"]["usedUp"] == (left < 0)
    if left < 0:
        assert len(now["returnFlows"]) == len([funded, *before, *after])
        return

    def gain(p: dict[str, Any]) -> Fraction:
        return cast(Fraction, p["received"] + p["nav"] - p["paidIn"])

    assert gain(now) == gain(then)
    assert now["returnFlows"] == then["returnFlows"]
    assert xirr(now["returnFlows"]) == xirr(then["returnFlows"])


@settings(max_examples=80, deadline=None)
@given(
    cents(1, 40_000_000),
    st.fractions(min_value="0.2", max_value=5, max_denominator=20),
    st.integers(1, 83),
    st.booleans(),
)
def test_a_first_payment_is_in_the_mark_only_when_the_mark_was_given_for_it(
    mark: Decimal, share: Fraction, days: int, came_back: bool
) -> None:
    paid = cents_of(Fraction(mark) * share)
    assume(paid > 0)
    flows = [{"date": shifted(MARKED_ON, days), "kind": "contribution", "amount": str(-paid)}]
    if came_back:
        flows.append({"date": shifted(MARKED_ON, -10), "kind": "interest", "amount": "5.00"})
    # Within thirty days, of one size with it and with nothing moved before the mark: any other
    # mark rests on a payment that is not on record, and a mark of zero on none.
    of_one_size = mark <= 2 * paid and paid <= 2 * mark
    given_for_it = days <= 30 and of_one_size and not came_back
    account = read(flows, mark)
    assert account["nav"] == Fraction(mark) + (0 if given_for_it else Fraction(paid))
    assert account["payments"] == ("dated" if given_for_it else "missing")
    assert read(flows, Decimal("0"))["nav"] == Fraction(paid)


@settings(max_examples=60, deadline=None)
@given(
    st.integers(-60, 31),
    cents(1_000_000, 40_000_000),
    dated_flows(1, 83),
    cents(0, 40_000_000),
    st.lists(
        st.tuples(st.integers(-90, 83), st.sampled_from([*payments.PAID_IN, *payments.RECEIVED])),
        min_size=1,
        max_size=3,
    ),
)
def test_a_line_of_zero_moves_nothing(
    day: int,
    paid: Decimal,
    after: list[dict[str, str]],
    mark: Decimal,
    lines: list[tuple[int, str]],
) -> None:
    """No figure of a position reads a line of zero: not its date, and not its kind."""
    first = {"date": shifted(MARKED_ON, day), "kind": "contribution", "amount": str(-paid)}
    zeros = [{"date": shifted(MARKED_ON, d), "kind": kind, "amount": "0.00"} for d, kind in lines]
    assert read([*zeros, first, *after], mark) == read([first, *after], mark)


@settings(max_examples=40, deadline=None)
@given(
    st.integers(-30, 60),
    st.lists(
        st.tuples(cents(1_000_000, 40_000_000), st.sampled_from([730, 1095]), cents(0, 90_000)),
        min_size=2,
        max_size=4,
    ),
)
def test_positions_that_each_return_a_rate_return_it_together(
    pct: int, rows: list[tuple[Decimal, int, Decimal]]
) -> None:
    rate = Fraction(pct, 100)
    positions = []
    for paid, days, back in rows:
        # Whole years of 365 days, so each mark is exactly what the rate makes of the payment.
        marked_on = shifted("2021-03-31", days)
        worth = Fraction(paid) * (1 + rate) ** (days // 365)
        positions.append(
            on_date.position_on_date(
                {
                    "exitDate": None,
                    "asOf": "2024-06-30",
                    "flows": [
                        {"date": "2021-03-31", "kind": "contribution", "amount": str(-paid)},
                        {
                            "date": shifted(marked_on, 20),
                            "kind": "distribution",
                            "amount": str(back),
                        },
                    ],
                    "marks": [{"periodEnd": marked_on, "state": "Locked", "fairValue": str(worth)}],
                }
            )
        )
    assume(not any(p["reported"]["usedUp"] for p in positions))
    pool = on_date.pooled_figures(positions)
    assert abs(Fraction(pool["grossIrr"]) - rate) <= Fraction(1, 10**9)
    assert pool["nav"] == uw.travels(sum((p["nav"] for p in positions), Fraction(0)))


# ---- Totals stated without their dates (docs/08 section 18) ----


def said(as_of: str, paid_in: Any, back: Any, **more: Any) -> dict[str, Any]:
    """A statement as it travels: what it does not state is null."""

    def text(value: Any) -> str | None:
        return None if value is None else str(value)

    named = {"cost": None, "recallable": None, "unfunded": None, **more}
    return {
        "asOf": as_of,
        "source": named.pop("source", "capital_account"),
        "paidIn": text(paid_in),
        "distributions": text(back),
        **{key: text(value) for key, value in named.items()},
    }


@settings(max_examples=60, deadline=None)
@given(
    cents(1_000_000, 40_000_000),
    dated_flows(-1200, 83),
    cents(0, 60_000_000),
    st.sampled_from(["1", "1", "1.02", "0.98", "0.5"]),
)
def test_a_statement_the_record_holds_changes_no_figure(
    first: Decimal, more: list[dict[str, str]], mark: Decimal, of_it: str
) -> None:
    flows = [{"date": "2020-01-15", "kind": "contribution", "amount": str(-first)}, *more]
    alone = read(flows, mark)
    then = read(flows, mark, MARKED_ON)
    # What the record holds, 2% more than that or any less: the dated payments are the record.
    share = Fraction(of_it)
    paid, back = (cents_of(then[key] * share) for key in ("paidIn", "received"))
    assume(paid * Decimal("0.98") <= then["paidIn"] and back * Decimal("0.98") <= then["received"])
    # Short of a total, a payment that brings the record to it was counted ahead.
    for day in {f["date"] for f in flows if f["date"] > MARKED_ON}:
        by_then = payments.account(flows, payments.day(day))
        for total, ours in (
            (paid, by_then.paid_in),
            (paid, by_then.paid_in + by_then.beside),
            (back, by_then.received),
        ):
            assume(abs(ours - Fraction(total)) > payments.CLOSE * Fraction(total) or total == 0)
    beside = read(flows, mark, statements=[said(MARKED_ON, paid, back)])
    assert beside["stated"]["paidIn"] == Fraction(paid)
    assert {**beside, "stated": None} == {**alone, "stated": None}


@settings(max_examples=80, deadline=None)
@given(
    cents(20_000_000, 60_000_000),
    cents(20_000_000, 90_000_000),
    cents(1_000_000, 30_000_000),
    st.integers(2, 19),
    st.integers(1, payments.DAYS_AHEAD),
    st.booleans(),
)
def test_a_payment_smaller_than_the_leeway_that_a_statement_counted_is_in_the_value(
    paid: Decimal, back: Decimal, mark: Decimal, per_mille: int, days: int, call: bool
) -> None:
    """The record holds the statement before the payment as after it, and the value stays."""
    day = shifted(MARKED_ON, days)
    small = cents_of(Fraction(paid if call else back) * per_mille / 1000)
    flows = [
        {"date": "2020-01-15", "kind": "contribution", "amount": str(-paid)},
        {"date": "2022-06-30", "kind": "distribution", "amount": str(back)},
        {
            "date": day,
            "kind": "contribution" if call else "distribution",
            "amount": str(-small if call else small),
        },
    ]
    stated = said(MARKED_ON, paid + (small if call else 0), back + (0 if call else small))
    for as_of, counted_from in ((shifted(day, -1), MARKED_ON), ("2023-12-22", day)):
        account = read(flows, mark, as_of, statements=[stated])
        assert (account["payments"], account["nav"]) == ("dated", Fraction(mark))
        assert account["reported"]["countedFrom"] == counted_from


def test_a_small_payment_was_counted_only_where_it_brings_us_to_what_is_stated() -> None:
    def fund(back: int, *more: dict[str, str]) -> list[dict[str, str]]:
        return [
            {"date": "2016-09-30", "kind": "contribution", "amount": "-50000000"},
            {"date": "2021-09-30", "kind": "distribution", "amount": str(back)},
            *more,
        ]

    receipt = {"date": "2023-10-12", "kind": "distribution", "amount": "1500000"}
    call = {"date": "2023-10-05", "kind": "contribution", "amount": "-600000"}
    stated = [said(MARKED_ON, 50_000_000, 99_000_000)]
    worth = Decimal(12_000_000)
    for flows, nav, counted_from in (
        (fund(97_500_000, receipt), 12_000_000, "2023-10-12"),
        # A call it had not counted is added; no day has both, and as near as the leeway one does.
        (fund(97_500_000, call, receipt), 12_600_000, MARKED_ON),
        # Something else is short here: what the statement had counted nobody can say.
        (fund(97_200_000, receipt), 10_500_000, MARKED_ON),
    ):
        account = read(flows, worth, statements=stated)
        assert (account["payments"], account["nav"]) == ("dated", nav)
        assert account["reported"]["countedFrom"] == counted_from
    # Beside stated totals too: none of what came back is on record here.
    flows = [
        {"date": "2016-09-30", "kind": "contribution", "amount": "-49200000"},
        {"date": "2023-10-05", "kind": "contribution", "amount": "-800000"},
    ]
    account = read(flows, worth, statements=stated)
    assert (account["payments"], account["paidIn"], account["nav"]) == ("stated", 50_000_000, worth)


@settings(max_examples=60, deadline=None)
@given(
    cents(20_000_000, 40_000_000),
    cents(0, 20_000_000),
    cents(0, 60_000_000),
    dated_flows(31, 83),
    st.integers(0, 40),
)
def test_stated_totals_and_the_payments_since_are_the_multiple_and_no_rate(
    paid: Decimal, back: Decimal, mark: Decimal, after: list[dict[str, str]], behind: int
) -> None:
    # Nothing of what is stated is on record; the statement and the mark are of one day or two.
    day = shifted(MARKED_ON, behind)
    account = read(after, mark, statements=[said(day, paid, back)])
    since = [f for f in after if f["date"] > day]

    def total(kinds: tuple[str, ...]) -> Fraction:
        return sum((abs(Fraction(f["amount"])) for f in since if f["kind"] in kinds), Fraction(0))

    assert account["payments"] == "stated"
    assert account["paidIn"] == Fraction(paid) + total(payments.PAID_IN)
    assert account["received"] == Fraction(back) + total(payments.RECEIVED)
    pool = on_date.pooled_figures([account])
    assert (pool["grossIrr"], pool["irrFlag"]) == (None, "undated_flows")
    whole = (account["received"] + account["nav"]) / account["paidIn"]
    assert pool["grossMoic"] == uw.travels(whole)
    # What nobody states of the money back is unknown, never zero.
    silent = on_date.pooled_figures([read(after, mark, statements=[said(day, paid, None)])])
    assert (silent["distributions"], silent["dpi"], silent["grossMoic"]) == (None, None, None)
    assert silent["rvpi"] == uw.travels(account["nav"] / account["paidIn"])


@settings(max_examples=60, deadline=None)
@given(
    cents(5_000_000, 30_000_000),
    cents(1_000_000, 5_000_000),
    cents(5_000_000, 30_000_000),
    cents(20_000_000, 60_000_000),
    st.integers(1, 30),
    st.booleans(),
)
def test_a_payment_in_a_stated_total_is_counted_once(
    on_record: Decimal, ahead: Decimal, unseen: Decimal, mark: Decimal, days: int, call: bool
) -> None:
    """A statement counts a payment made days after it, and its other total is not on record."""
    day = shifted(MARKED_ON, days)
    kind, sign = ("contribution", -1) if call else ("distribution", 1)
    flows = [
        {"date": "2020-01-15", "kind": kind, "amount": str(sign * on_record)},
        {"date": day, "kind": kind, "amount": str(sign * ahead)},
    ]
    whole = on_record + ahead
    stated = said(MARKED_ON, whole, unseen) if call else said(MARKED_ON, unseen, whole)
    then = read(flows, mark, shifted(day, -1), statements=[stated])
    now = read(flows, mark, statements=[stated])
    assert (then["payments"], now["payments"]) == ("stated", "stated")
    assert now["paidIn" if call else "received"] == Fraction(whole)
    for key in ("paidIn", "received", "nav"):
        assert now[key] == then[key]


@settings(max_examples=80, deadline=None)
@given(
    st.one_of(st.just(Decimal(0)), cents(5_000_000, 30_000_000)),
    st.dictionaries(
        st.integers(1, payments.DAYS_AHEAD),
        st.tuples(st.booleans(), cents(1_000_000, 3_000_000)),
        min_size=1,
        max_size=3,
    ),
    cents(20_000_000, 60_000_000),
    st.sampled_from(["2023-06-30", MARKED_ON]),
)
def test_every_day_after_a_statement_reads_as_the_last_payment_it_counted_leaves_it(
    paid: Decimal, ahead: dict[int, tuple[bool, Decimal]], mark: Decimal, marked_on: str
) -> None:
    """None of the payments it counted is one of its own before the last of them is made."""
    # A value with no payment before it, by its day or in what is stated, is another matter.
    assume(paid > 0 or (marked_on == MARKED_ON and any(call for call, _ in ahead.values())))
    flows = [{"date": "2020-01-15", "kind": "contribution", "amount": str(-paid)}]
    for days, (call, size) in ahead.items():
        kind, amount = ("contribution", -size) if call else ("distribution", size)
        flows.append({"date": shifted(MARKED_ON, days), "kind": kind, "amount": str(amount)})
    calls = paid + sum(size for call, size in ahead.values() if call)
    back = sum(size for call, size in ahead.values() if not call)
    inp = {
        "exitDate": None,
        "flows": flows,
        "marks": [{"periodEnd": marked_on, "state": "Locked", "fairValue": str(mark)}],
        "statements": [said(MARKED_ON, calls, back)],
    }

    def on(days: int) -> dict[str, Any]:
        return on_date.position_on_date({**inp, "asOf": shifted(MARKED_ON, days)})

    made = on(max(ahead))
    assert (made["payments"], made["paidIn"], made["received"]) == ("dated", calls, back)
    for days in {0, *(n - 1 for n in ahead), *(n for n in ahead if n < max(ahead))}:
        before = on(days)
        assert before["payments"] == "stated"
        for key in ("paidIn", "received", "nav"):
            assert before[key] == made[key]


def test_first_calls_are_in_the_total_they_come_to_whatever_came_back_between_them() -> None:
    flows = [
        {"date": "2023-10-13", "kind": "contribution", "amount": "-20000000"},
        {"date": "2023-10-21", "kind": "distribution", "amount": "4500000"},
        {"date": "2023-10-25", "kind": "contribution", "amount": "-2700000"},
    ]
    for back, paid_in, nav in ((0, 22_700_000, 22_740_000), (100_000, 45_400_000, 45_440_000)):
        # Money back by the statement's day came of another call, and these are calls since.
        stated = said(MARKED_ON, 22_700_000, back)
        account = read(flows, Decimal(27_240_000), statements=[stated])
        assert (account["payments"], account["paidIn"], account["nav"]) == ("stated", paid_in, nav)


def test_a_total_is_open_beside_a_value_that_counts_a_payment_it_does_not() -> None:
    """The value is of a statement that counted it ahead, and the total is of somebody else."""
    start = {"date": "2020-01-15", "kind": "contribution", "amount": "-9000000"}
    coupon = {"date": "2022-09-30", "kind": "interest", "amount": "500000"}
    draw = {"date": "2023-10-20", "kind": "contribution", "amount": "-1000000"}
    receipt = {**draw, "kind": "distribution", "amount": "1000000"}
    by_statement = {"shownBy": "statement", "date": MARKED_ON}
    schedule = {"source": "schedule"}
    since = said("2023-10-05", 9_000_000, 0)
    for flows, statements, gap in (
        # A loan, whose schedule gives no more than what is left at cost.
        ([start, coupon, draw], [said(MARKED_ON, None, None, cost=10_000_000)], by_statement),
        ([start, draw], [said(MARKED_ON, 10_000_000, 0, **schedule), since], by_statement),
        ([start, receipt], [said(MARKED_ON, 9_000_000, 1_000_000, **schedule), since], None),
    ):
        before = read(flows, Decimal(14_000_000), "2023-10-12", statements=statements)
        assert (before["missing"], before["received"]) == (gap, None)
        assert before["paidIn"] == (9_000_000 if gap is None else None)
        assert before["nav"] == 14_000_000
        assert read(flows, Decimal(14_000_000), statements=statements)["missing"] is None


@settings(max_examples=80, deadline=None)
@given(
    cents(5_000_000, 30_000_000),
    cents(1_000_000, 5_000_000),
    cents(10_000_000, 60_000_000),
    st.integers(1, 30),
    st.sampled_from(["first call", "call", "receipt"]),
    st.booleans(),
    st.sampled_from(["one", "one beside a balance", "two"]),
    st.sampled_from(["nothing", "the same", "more than is on record"]),
    st.sampled_from(payments.SOURCES),
)
def test_a_value_holds_what_a_statement_of_its_day_counted_ahead(
    first: Decimal,
    size: Decimal,
    mark: Decimal,
    days: int,
    ahead: str,
    at_cost: bool,
    told: str,
    then_says: str,
    source: str,
) -> None:
    """The next statement comes before the next value, and the old value holds what it held."""
    call = ahead != "receipt"
    kind, sign = ("contribution", -1) if call else ("distribution", 1)
    if ahead == "first call":
        first = Decimal(0)
    flows = [
        {"date": "2020-01-15", "kind": "contribution", "amount": str(-first)},
        {"date": shifted(MARKED_ON, days), "kind": kind, "amount": str(sign * size)},
    ]
    paid, back = (first + size, Decimal(0)) if call else (first, size)
    # A schedule may leave out what was paid in. A statement of the same day may give no more than
    # a balance, or what the schedule leaves out.
    gives_back = told != "two" and not (at_cost and call)
    own = [
        said(
            MARKED_ON,
            None if at_cost else paid,
            back if gives_back else None,
            source="schedule",
            cost=paid if at_cost else None,
        ),
        *([] if told == "one" else [said(MARKED_ON, None, back if told == "two" else None)]),
    ]
    later = {
        "nothing": [],
        "the same": [said("2023-12-15", paid, back, source=source)],
        "more than is on record": [
            said("2023-12-15", paid if call else paid * 2, size if call else back, source=source)
        ],
    }[then_says]
    now = read(flows, mark, statements=[*own, *later])
    more = then_says.startswith("more")
    assert now["payments"] == ("stated" if more else "dated")
    # More of the other total moves the value from what anyone had said it was on its day.
    told_then = more and (not at_cost or (call and told == "two"))
    moved = Fraction(0) if not told_then else -Fraction(size) if call else Fraction(paid)
    assert now["nav"] == Fraction(mark) + moved


@settings(max_examples=80, deadline=None)
@given(
    cents(5_000_000, 30_000_000),
    cents(1_000_000, 5_000_000),
    cents(1_000_000, 5_000_000),
    cents(20_000_000, 60_000_000),
    st.lists(st.integers(1, 30), min_size=2, max_size=2, unique=True).map(sorted),
    st.booleans(),
    st.sampled_from(["stated", "silent", "at cost"]),
    st.sampled_from([None, *payments.SOURCES]),
)
def test_a_payment_made_before_the_one_counted_ahead_moves_the_value(
    first: Decimal,
    between: Decimal,
    size: Decimal,
    mark: Decimal,
    days: list[int],
    call: bool,
    other: str,
    then_says: str | None,
) -> None:
    """The value holds the later of the two and not the earlier one: no day has both, and no IRR."""
    signs = {"contribution": -1, "distribution": 1}
    kinds = ["distribution", "contribution"] if call else ["contribution", "distribution"]
    paid_ahead = [
        {"date": shifted(MARKED_ON, day), "kind": kind, "amount": str(signs[kind] * amount)}
        for day, kind, amount in zip(days, kinds, (between, size), strict=True)
    ]
    flows = [{"date": "2020-01-15", "kind": "contribution", "amount": str(-first)}, *paid_ahead]
    paid, back = (first + size, between) if call else (first + between, size)
    # What the statement of the day says of the payment made in between: that it was not made yet,
    # or nothing at all.
    told = first + size if call else first
    own = {
        "stated": said(MARKED_ON, told, 0 if call else size),
        "silent": said(MARKED_ON, told if call else None, None if call else size),
        "at cost": said(MARKED_ON, None, None if call else size, cost=told),
    }[other]
    later = [] if then_says is None else [said("2023-12-15", paid, back, source=then_says)]
    now = read(flows, mark, statements=[own, *later])
    worth = Fraction(mark) - Fraction(between) if call else Fraction(mark) + Fraction(between)
    assert (now["payments"], now["paidIn"], now["received"], now["nav"]) == (
        "stated",
        Fraction(paid),
        Fraction(back),
        worth,
    )


@settings(max_examples=60, deadline=None)
@given(
    cents(10_000_000, 40_000_000),
    cents(1_000_000, 9_000_000),
    cents(20_000_000, 60_000_000),
    st.integers(-19, 100),
    st.booleans(),
    cents(2_000_000, 9_000_000),
    cents(0, 9_000_000),
    st.booleans(),
)
def test_a_value_moves_by_what_the_source_said_both_times(
    paid: Decimal,
    back: Decimal,
    mark: Decimal,
    thousandths: int,
    in_fees: bool,
    more_paid: Decimal,
    more_back: Decimal,
    at_cost: bool,
) -> None:
    """Our own record may count fees apart or come a little short: the source's word is its own."""
    day = shifted(MARKED_ON, -92)

    def part(of: int) -> str:
        return str(cents_of(Fraction(paid) * of / 1000))

    calls = "940" if in_fees else str(1000 + thousandths)
    flows = [{"date": "2020-01-15", "kind": "contribution", "amount": f"-{part(int(calls))}"}]
    if in_fees:
        fees = part(60 + thousandths)
        flows.append({"date": "2021-03-31", "kind": "fee", "amount": f"-{fees}"})
    first = [said(day, paid, back)]
    if at_cost:
        # What came back by then is told by the statement of that day, which is silent on the rest.
        first = [said(shifted(day, -92), paid, 0), said(day, None, back, cost=paid)]
    last = said(MARKED_ON, paid + more_paid, back + more_back)
    inp = {"exitDate": None, "asOf": "2023-12-22", "flows": flows, "statements": [*first, last]}
    marks = [{"periodEnd": day, "state": "Locked", "fairValue": str(mark)}]
    now = on_date.position_on_date({**inp, "marks": marks})
    assert now["payments"] == "stated"
    since = (now["reported"]["paidInSince"], now["reported"]["receivedSince"])
    assert since == (Fraction(more_paid), Fraction(more_back))


@settings(max_examples=100, deadline=None)
@given(
    cents(10_000_000, 40_000_000),
    cents(0, 20_000_000),
    cents(40_000_000, 60_000_000),
    cents(2_000_000, 9_000_000),
    cents(2_000_000, 9_000_000),
    cents(1, 9_000_000),
    st.integers(-91, 83),
    st.sampled_from(["nobody else", "the same source, short of it", "the same source as well"]),
    st.sampled_from(["schedule", "capital_account"]),
)
def test_later_totals_are_set_against_the_last_word_on_them_by_the_day_of_the_value(
    paid: Decimal,
    back: Decimal,
    mark: Decimal,
    unseen: Decimal,
    more_back: Decimal,
    size: Decimal,
    days: int,
    beside: str,
    source: str,
) -> None:
    """What was gained by then stays what it was, whichever of the two sources speaks later."""
    june = shifted(MARKED_ON, -92)
    other = "capital_account" if source == "schedule" else "schedule"
    flows = [{"date": shifted(MARKED_ON, days), "kind": "contribution", "amount": str(-size)}]
    more_paid = unseen + (size if days <= 0 else 0)
    # Beside the word of the same source for that day, another count of it is not read.
    apart = Decimal(300_000) if beside == "the same source as well" else Decimal(0)
    statements = [
        said(MARKED_ON, paid + more_paid, back + more_back, source=source),
        said(june, paid + apart, back + apart, source=other),
    ]
    if beside == "the same source as well":
        statements.append(said(june, paid, back, source=source))
    elif beside == "the same source, short of it":
        statements.append(said(shifted(june, -92), paid * 2 / 5, 0, source=source))
    marks = [{"periodEnd": june, "state": "Locked", "fairValue": str(mark)}]
    inp = {"exitDate": None, "asOf": READ_ON, "flows": flows, "statements": statements}
    now = on_date.position_on_date({**inp, "marks": marks})
    assert now["payments"] == "stated"
    since = more_paid + (size if days > 0 else 0)
    assert now["reported"]["paidInSince"] == Fraction(since)
    gain = now["received"] + now["nav"] - now["paidIn"]
    assert gain == Fraction(mark) + Fraction(back) - Fraction(paid)


def test_two_sources_that_count_a_little_apart_move_a_value_by_what_is_on_record() -> None:
    """11.0m now, of which 1.0m is on record as paid in July: was it in the word of June?"""
    june = shifted(MARKED_ON, -92)
    flows = [{"date": "2023-07-20", "kind": "contribution", "amount": "-1000000"}]
    marks = [{"periodEnd": june, "state": "Locked", "fairValue": "12000000"}]
    for before, worth in (
        # Fees, or a rounded figure: within 2% only the payment on record moved.
        (9_950_000, 13_000_000),
        (10_100_000, 13_000_000),
        (8_000_000, 15_000_000),
        # As much or more had been said by then.
        (11_000_000, 12_000_000),
        (11_500_000, 12_000_000),
    ):
        statements = [said(MARKED_ON, 11_000_000, 0), said(june, before, 0, source="schedule")]
        inp = {"exitDate": None, "asOf": READ_ON, "flows": flows, "statements": statements}
        assert on_date.position_on_date({**inp, "marks": marks})["nav"] == worth


def test_a_first_call_the_source_had_counted_is_not_added_to_what_it_said() -> None:
    """Made ten days after the statement of June: by the day of either value 10.0m was paid in."""
    june = "2023-06-30"
    flows = [{"date": "2023-07-10", "kind": "contribution", "amount": "-10000000"}]
    statements = [said(june, 10_000_000, 0), said("2023-12-15", 10_000_000, 1_000_000)]
    inp = {"exitDate": None, "asOf": "2023-12-22", "flows": flows, "statements": statements}
    for marked_on in (june, MARKED_ON):
        marks = [{"periodEnd": marked_on, "state": "Locked", "fairValue": "12000000"}]
        assert on_date.position_on_date({**inp, "marks": marks})["nav"] == 11_000_000


@settings(max_examples=60, deadline=None)
@given(cents(1, 40_000_000), cents(1, 40_000_000), cents(1, 9_000_000), st.integers(31, 83))
def test_a_value_with_no_payment_before_it_has_no_multiple_in_any_pool(
    mark: Decimal, other: Decimal, later: Decimal, days: int
) -> None:
    call = {"date": shifted(MARKED_ON, days), "kind": "contribution", "amount": str(-later)}
    lone = read([call], mark)
    assert (lone["payments"], lone["paidIn"], lone["received"]) == ("missing", None, None)
    known = read(
        [{"date": "2020-01-15", "kind": "contribution", "amount": str(-other)}], Decimal("7")
    )
    pool = on_date.pooled_figures([lone, known])
    assert (pool["invested"], pool["grossMoic"], pool["irrFlag"]) == (
        None,
        None,
        "payments_missing",
    )
    assert pool["nav"] == uw.travels(lone["nav"] + known["nav"])
    # And the rest of the pool is what the page can still say.
    beside = on_date.coverage([lone, known])
    assert beside is not None
    assert (beside["withoutPayments"], beside["withoutValue"], beside["withoutDates"]) == (1, 0, 0)
    alone = on_date.pooled_figures([known])
    assert beside["multiplesOver"]["grossMoic"] == alone["grossMoic"]
    assert beside["irrOver"]["grossIrr"] == alone["grossIrr"]
    assert on_date.coverage([known]) is None


@settings(max_examples=60, deadline=None)
@given(
    cents(1, 40_000_000),
    st.booleans(),
    dated_flows(31, 80),
    cents(1, 90_000_000),
    st.sampled_from([None, "2023-10-20", READ_ON, "2024-01-05"]),
)
def test_nothing_later_brings_back_what_was_paid_before(
    first: Decimal,
    by_value: bool,
    later: list[dict[str, str]],
    latest: Decimal,
    sold: str | None,
) -> None:
    marks = [{"periodEnd": "2023-12-21", "state": "Locked", "fairValue": str(latest)}]
    flows = list(later)
    if by_value:
        marks.append({"periodEnd": MARKED_ON, "state": "Locked", "fairValue": str(first)})
    else:
        flows.append({"date": MARKED_ON, "kind": "interest", "amount": str(first)})
    inp = {"exitDate": sold, "flows": flows, "marks": marks, "asOf": READ_ON}
    account = on_date.position_on_date(inp)
    assert (account["payments"], account["paidIn"], account["received"]) == ("missing", None, None)
    stated = {**inp, "statements": [said(MARKED_ON, first, "0")]}
    assert on_date.position_on_date(stated)["payments"] != "missing"


@settings(max_examples=100, deadline=None)
@given(
    dated_flows(1, 83),
    st.lists(st.tuples(st.integers(1, 83), cents(0, 40_000_000)), max_size=2),
    st.none() | st.integers(1, 83).map(lambda days: shifted(MARKED_ON, days)),
)
def test_a_statement_that_nothing_was_paid_in_hides_no_gap_that_comes_after_it(
    later: list[dict[str, str]], values: list[tuple[int, Decimal]], sold: str | None
) -> None:
    """It answers up to its own day: what follows is read as if nobody had stated anything."""
    marks = [
        {"periodEnd": shifted(MARKED_ON, days), "state": "Locked", "fairValue": str(value)}
        for days, value in values
    ]
    inp = {"exitDate": sold, "flows": later, "marks": marks, "asOf": READ_ON}
    beside = on_date.position_on_date({**inp, "statements": [said(MARKED_ON, 0, 0)]})
    assert {**beside, "stated": None} == on_date.position_on_date(inp)


@settings(max_examples=100, deadline=None)
@given(cents(1_000_000, 20_000_000), cents(1_000_000, 60_000_000), st.integers(0, 400))
def test_before_the_first_statement_the_record_counts_only_where_it_holds_it(
    paid: Decimal, value: Decimal, percent: int
) -> None:
    """A statement of a later day says the same of the payments on an earlier one."""
    inp = {
        "exitDate": None,
        "flows": [{"date": "2023-03-15", "kind": "contribution", "amount": str(-paid)}],
        "marks": [{"periodEnd": "2023-06-30", "state": "Locked", "fairValue": str(value)}],
    }
    stated = (paid * percent / 100).quantize(Decimal("0.01"))
    later = [said(MARKED_ON, stated, None)]
    alone = on_date.position_on_date({**inp, "asOf": "2023-08-15"})
    early = on_date.position_on_date({**inp, "asOf": "2023-08-15", "statements": later})
    then = on_date.position_on_date({**inp, "asOf": MARKED_ON, "statements": later})
    assert early["payments"] == ("dated" if then["payments"] == "dated" else "missing")
    assert early["nav"] == alone["nav"]
    assert early["stated"] is None
    if early["payments"] == "dated":
        assert early == alone


def test_nothing_is_missing_while_each_total_of_the_first_statement_is_on_record() -> None:
    """Money back before the call it counted ahead: no day has both totals, and both are ours."""
    flows = [
        {"date": "2020-01-15", "kind": "contribution", "amount": "-9000000"},
        {"date": "2023-10-03", "kind": "distribution", "amount": "1500000"},
        {"date": "2023-10-05", "kind": "contribution", "amount": "-1000000"},
    ]
    marks = [{"periodEnd": "2023-06-30", "state": "Locked", "fairValue": "12000000"}]
    inp = {"exitDate": None, "flows": flows, "marks": marks, "asOf": "2023-08-01"}

    def beside(paid: int, back: int) -> dict[str, Any]:
        return on_date.position_on_date({**inp, "statements": [said(MARKED_ON, paid, back)]})

    assert beside(10_000_000, 0) == on_date.position_on_date(inp)
    assert beside(10_000_000, 3_000_000)["payments"] == "missing"
    assert beside(12_000_000, 0)["payments"] == "missing"


@given(st.integers(1_000_000, 20_000_000), st.integers(0, 400), st.booleans(), st.booleans())
def test_a_value_later_than_the_last_statement_may_hold_what_only_the_next_one_shows(
    paid: int, percent: int, on_record: bool, is_later: bool
) -> None:
    """A statement answers for what was paid by its day, and so for a value of that day alone."""
    june, july, asked = "2023-06-30", "2023-07-31", "2023-08-15"
    # Either the record holds the first statement, or its total counts and is twice what we have.
    known = paid if on_record else 2 * paid
    more = Fraction(paid * percent, 100)
    position = on_date.position_on_date(
        {
            "exitDate": None,
            "asOf": asked,
            "flows": [{"date": "2023-03-15", "kind": "contribution", "amount": str(-paid)}],
            "marks": [
                {"periodEnd": july if is_later else june, "state": "Locked", "fairValue": "9000000"}
            ],
            "statements": [said(june, known, None), said(MARKED_ON, cents_of(more), None)],
        }
    )
    short = more * Fraction(98, 100) > known
    basis = "dated" if on_record else "stated"
    assert position["payments"] == ("missing" if is_later and short else basis)
    assert position["nav"] == 9_000_000


def test_only_what_came_back_is_open_when_the_next_statement_says_no_more_was_paid_in() -> None:
    """Two statements that agree on what was paid in leave nothing to guess of it between them."""
    june, asked = said("2023-06-30", 10_000_000, 1_000_000), "2023-08-15"
    marks = [{"periodEnd": "2023-07-31", "state": "Locked", "fairValue": "14000000"}]
    inp = {"exitDate": None, "flows": [], "marks": marks, "asOf": asked}
    alone = on_date.position_on_date({**inp, "statements": [june]})
    next_one = said(MARKED_ON, 10_000_000, 4_000_000)
    position = on_date.position_on_date({**inp, "statements": [june, next_one]})
    assert alone["received"] == 1_000_000
    # And it is the next one that says so, no longer the one whose total stood there.
    short = {"paidIn": june["asOf"], "received": MARKED_ON}
    assert position == {**alone, "received": None, "shortOf": short}


def test_what_may_still_be_called_is_as_stated_while_the_next_statement_says_more_came_back() -> (
    None
):
    """What may be called again is open then, so our own payments no longer give what is left."""
    paid = [
        {"date": "2021-09-30", "kind": "contribution", "amount": "-10000000", "character": None},
        {"date": "2022-06-30", "kind": "recallable", "amount": "1000000", "character": None},
        {"date": "2023-08-04", "kind": "contribution", "amount": "-500000", "character": None},
    ]
    statements = [
        said("2023-06-30", 10_000_000, 1_000_000, unfunded="9000000"),
        said(MARKED_ON, 10_500_000, 4_000_000),
    ]

    def left(marked: str) -> dict[str, Any]:
        marks = [{"periodEnd": marked, "state": "Locked", "fairValue": "14000000"}]
        inp = {"commitment": "20000000", "flows": paid, "marks": marks, "statements": statements}
        return fund.commitment_account({**inp, "exitDate": None, "asOf": "2023-08-15"})

    # 9.0m as stated less the call since; 20 - 10.5 + 1 while every payment is on record.
    for marked, basis, unfunded in (
        ("2023-07-31", "stated", 8_500_000),
        ("2023-06-30", "dated", 10_500_000),
    ):
        account = left(marked)
        assert (account["payments"], account["unfunded"]) == (basis, unfunded)


def test_what_may_still_be_called_is_open_once_a_call_since_the_last_statement_is_missing() -> None:
    """What is missing was paid after the last word on it, so that word is overtaken."""
    june = said("2023-06-30", 10_000_000, 0, unfunded="10000000")
    paid = {"date": "2021-09-30", "kind": "contribution", "amount": "-10000000", "character": None}
    marks = [{"periodEnd": "2023-07-31", "state": "Locked", "fairValue": "14000000"}]
    inp = {"commitment": "20000000", "flows": [paid], "marks": marks, "exitDate": None}

    def left(later: dict[str, Any]) -> Any:
        account = fund.commitment_account(
            {**inp, "statements": [june, later], "asOf": "2023-08-15"}
        )
        assert (account["payments"], account["paidIn"]) == ("missing", None)
        return account["unfunded"]

    assert left(said(MARKED_ON, 14_000_000, 0, unfunded="6000000")) is None
    # So it is with more left at cost than had been paid in, unless that one says what is left too.
    assert left(said("2023-07-31", None, None, cost="14000000")) is None
    assert left(said("2023-07-31", None, None, cost="14000000", unfunded="6000000")) == 6_000_000


@settings(max_examples=100, deadline=None)
@given(
    cents(10_000_000, 40_000_000),
    cents(1_000_000, 9_000_000),
    st.sampled_from([0, 50, 100, 102, 103, 200]),
    st.sampled_from([0, 50, 100, 102, 103, 200]),
    st.sampled_from([None, "held", "short"]),
    st.sampled_from([READ_ON, "2023-08-15"]),
)
def test_a_statement_silent_on_what_was_paid_in_is_set_against_what_is_known(
    paid: Decimal, back: Decimal, left: int, returned: int, in_force: str | None, as_of: str
) -> None:
    """More left at cost than was paid in, or more returned than was received: something is missing.

    A statement the record holds, or falls short of, may tell what was paid in and received up to
    a day before it; and a statement of a later day shows it as well where none tells it by then.
    """
    flows = [
        {"date": "2021-01-15", "kind": "contribution", "amount": str(-paid)},
        {"date": "2022-06-30", "kind": "distribution", "amount": str(back)},
    ]
    before = {
        None: [],
        "held": [said("2023-06-30", paid, back)],
        "short": [said("2023-06-30", paid * 2, back * 2)],
    }[in_force]
    size = 2 if in_force == "short" else 1

    def of(total: Decimal, percent: int) -> Decimal:
        return (total * size * percent / 100).quantize(Decimal("0.01"))

    silent = said(MARKED_ON, None, of(back, returned) or None, cost=of(paid, left))
    alone = read(flows, Decimal("7"), as_of, statements=before)
    beside = read(flows, Decimal("7"), as_of, statements=[*before, silent])
    # A later day adds nothing to what somebody told by this one.
    speaks = in_force is None or as_of == READ_ON
    if speaks and left > 102:
        assert (beside["payments"], beside["paidIn"], beside["received"]) == ("missing", None, None)
        assert beside["missing"] == {"shownBy": "statement", "date": MARKED_ON}
    elif speaks and returned > 102 and in_force is None:
        assert beside["missing"] == {"shownBy": "statement", "date": MARKED_ON}
    elif speaks and returned > 102:
        assert (beside["payments"], beside["received"]) == ("stated", None)
        assert beside["paidIn"] == alone["paidIn"]
    else:
        assert beside == alone
    assert beside["nav"] == alone["nav"]


@settings(max_examples=100, deadline=None)
@given(
    cents(10_000_000, 30_000_000),
    cents(1_000_000, 5_000_000),
    st.integers(0, 100),
    cents(1_000_000, 9_000_000),
    st.integers(1, payments.DAYS_AHEAD),
    st.booleans(),
    st.booleans(),
)
def test_what_is_left_at_cost_after_a_return_holds_a_call_it_counted_ahead(
    paid: Decimal,
    back: Decimal,
    of_capital: int,
    call: Decimal,
    days: int,
    gives_back: bool,
    in_force: bool,
) -> None:
    """Less than went in is left, by some of what came back, and more than went in without it."""
    due = shifted(MARKED_ON, days)
    flows = [
        {"date": "2021-01-15", "kind": "contribution", "amount": str(-paid)},
        {"date": "2022-06-30", "kind": "distribution", "amount": str(back)},
        {"date": due, "kind": "contribution", "amount": str(-call)},
    ]
    left = (paid + call - back * of_capital / 100).quantize(Decimal("0.01"))
    assume(left * Decimal("0.98") > paid)
    statements = [said(MARKED_ON, None, back if gives_back else None, cost=left)]
    if in_force:
        statements.append(said("2023-06-30", paid, back))
    now = read(flows, Decimal(50_000_000), statements=statements)
    assert (now["payments"], now["missing"], now["nav"]) == ("dated", None, 50_000_000)
    before = read(flows, Decimal(50_000_000), shifted(due, -1), statements=statements)
    assert before["missing"] == {"shownBy": "statement", "date": MARKED_ON}
    assert before["nav"] == 50_000_000


def test_each_silent_statement_is_asked_what_it_has_left_at_cost() -> None:
    """It falls with each return, so what June had left shows more than what September has."""
    flows = [{"date": "2023-03-15", "kind": "contribution", "amount": "-2000000"}]
    fell = said(MARKED_ON, None, None, cost=1_500_000)
    for left, gap in (
        (8_000_000, {"shownBy": "statement", "date": "2023-06-30"}),
        (2_000_000, None),
    ):
        june = said("2023-06-30", None, None, cost=left)
        assert read(flows, Decimal(7), statements=[june, fell])["missing"] == gap


@settings(max_examples=60, deadline=None)
@given(
    cents(10_000_000, 40_000_000),
    cents(1_000_000, 9_000_000),
    st.integers(1, 45),
    st.sampled_from(["2023-06-30", MARKED_ON, "2023-12-31"]),
)
def test_what_came_back_is_open_while_another_statement_says_that_more_did(
    paid: Decimal, back: Decimal, days: int, told_on: str
) -> None:
    """The totals that count are silent on it: whoever is not is heard, before them or after."""
    call = {"date": "2021-01-15", "kind": "contribution", "amount": str(-paid)}
    late = {"date": shifted(told_on, days), "kind": "distribution", "amount": str(back)}
    silent = said(MARKED_ON, paid, None)
    told = said(told_on, paid if told_on > READ_ON else None, back, source="schedule")
    now = read([call, late], paid, statements=[silent, told])
    if days > payments.DAYS_AHEAD:
        assert (now["payments"], now["received"], now["paidIn"]) == ("stated", None, paid)
    else:
        assert now["payments"] == "dated"
        assert now["received"] == (Fraction(back) if late["date"] <= READ_ON else 0)
    in_time = [call, {**late, "date": told_on}]
    held = read(in_time, paid, statements=[silent, told])
    assert held == {**read(in_time, paid), "stated": held["stated"]}


def test_every_flow_on_one_date_has_no_rate() -> None:
    for amounts in (("-100", "100"), ("-100", "120"), ("-100", "-20"), ("0", "0")):
        found = xirr([(MARKED_ON, Decimal(a)) for a in amounts])
        assert (found.value, found.reason) == (None, "insufficient_flows")


# ---- What is still owed after a sale (docs/08 section 2, "After a sale", and rule 18.10) ----


def sold_on(
    exit_date: str, flows: list[dict[str, str]], marks: list[tuple[str, Any]], as_of: str, **f: Any
) -> dict[str, Any]:
    """A position sold on a day, read on another."""
    locked = [{"periodEnd": on, "state": "Locked", "fairValue": str(v)} for on, v in marks]
    return on_date.position_on_date(
        {"exitDate": exit_date, "flows": flows, "marks": locked, "asOf": as_of, **f}
    )


@settings(max_examples=80, deadline=None)
@given(
    cents(1_000_000, 40_000_000),
    dated_flows(-1200, 0),
    cents(1, 60_000_000),
    st.integers(1, 80),
    st.integers(0, 90),
)
def test_an_exit_date_alone_makes_no_gain_and_no_loss(
    first: Decimal, before: list[dict[str, str]], mark: Decimal, sold: int, later: int
) -> None:
    flows = [{"date": "2020-01-15", "kind": "contribution", "amount": str(-first)}, *before]
    exit_date, as_of = shifted(MARKED_ON, sold), shifted(MARKED_ON, sold + later)
    held = read(flows, mark, as_of)
    gone = sold_on(exit_date, flows, [(MARKED_ON, mark)], as_of)
    # For a quarter the last value stands, and nothing about the position is another figure.
    assert gone == held
    # After that nobody has said what the sale paid: no loss of the whole value, but no answer.
    late = sold_on(exit_date, flows, [(MARKED_ON, mark)], shifted(exit_date, 91))
    assert (late["nav"], late["payments"]) == (0, "missing")
    assert late["missing"] == {"shownBy": "sale", "date": exit_date}
    assert (late["paidIn"], late["received"]) == (held["paidIn"], None)
    # A value of zero says that nothing more comes: the payments on record are the whole story.
    settled = sold_on(exit_date, flows, [(MARKED_ON, mark), (exit_date, 0)], as_of)
    assert (settled["nav"], settled["payments"]) == (0, held["payments"])
    assert settled["received"] == held["received"]


@settings(max_examples=150, deadline=None)
@given(
    dated_flows(-900, 400),
    st.lists(st.tuples(st.integers(-900, 400), cents(0, 60_000_000)), max_size=3),
    cents(1_000_000, 40_000_000),
    st.integers(-200, 200),
    st.integers(0, 900),
)
def test_a_sale_that_nobody_is_seen_to_have_paid_for_leaves_what_was_paid_in_open(
    flows: list[dict[str, str]],
    values: list[tuple[int, Decimal]],
    first: Decimal,
    sold: int,
    later: int,
) -> None:
    exit_date, as_of = shifted(MARKED_ON, sold), shifted(MARKED_ON, sold + later)
    others = [f for f in flows if f["kind"] not in payments.PAID_IN or f["date"] > exit_date]
    marks = [(shifted(MARKED_ON, day), value) for day, value in values]
    bare = sold_on(exit_date, others, marks, as_of)
    assert (bare["payments"], bare["paidIn"]) == ("missing", None)
    assert bare["missing"]["date"] <= as_of
    # Once a payment into it before anything else is there, only the price can be missing.
    paid = {"date": "2020-01-15", "kind": "contribution", "amount": str(-first)}
    known = sold_on(exit_date, [paid, *others], marks, as_of)
    assert known["paidIn"] is not None
    assert known["missing"] is None or known["missing"]["shownBy"] == "sale"
    # Totals of the day of the sale that say nothing went in say that it was never paid for.
    never = sold_on(exit_date, [], [], as_of, statements=[said(exit_date, 0, 0)])
    assert (never["paidIn"], never["received"], never["missing"]) == (0, 0, None)


@settings(max_examples=120, deadline=None)
@given(
    cents(1_000_000, 40_000_000),
    cents(1_000_000, 60_000_000),
    st.integers(91, 1500),
    st.integers(1, 1500),
    st.integers(0, 1500),
)
def test_after_the_time_to_pay_a_sale_is_open_only_where_somebody_gives_a_day(
    first: Decimal, mark: Decimal, waited: int, later: int, earlier: int
) -> None:
    flows = [{"date": "2020-01-15", "kind": "contribution", "amount": str(-first)}]
    exit_date = shifted(MARKED_ON, 1)
    as_of, on = shifted(exit_date, waited), shifted(exit_date, waited + later)
    last = (MARKED_ON, mark)
    price = {"date": on, "kind": "distribution", "amount": str(mark)}
    # The day of a payment is known, and so is that of a value for what was owed.
    for paid_or_valued in (
        sold_on(exit_date, [*flows, price], [last], as_of),
        sold_on(exit_date, flows, [last, (on, mark)], as_of),
    ):
        assert (paid_or_valued["nav"], paid_or_valued["missing"]) == (Fraction(mark), None)
    # Zero says that nothing was to come, whenever it is given: it holds no value up until then.
    nothing = sold_on(exit_date, flows, [last, (on, 0)], as_of)
    assert (nothing["nav"], nothing["received"], nothing["missing"]) == (0, 0, None)
    # A total gives no day for the price. One before it that has not got it does, if it is given
    # once the time to pay is up.
    day_before = min(earlier, waited + later - 1)
    counted = said(on, first, mark)
    waiting = said(shifted(exit_date, day_before), first, 0)
    alone = sold_on(exit_date, flows, [last], as_of, statements=[counted])
    beside = sold_on(exit_date, flows, [last], as_of, statements=[waiting, counted])
    assert (alone["nav"], alone["payments"]) == (0, "missing")
    assert beside["nav"] == (Fraction(mark) if day_before > 90 else 0)


@settings(max_examples=80, deadline=None)
@given(
    cents(1_000_000, 40_000_000),
    cents(1_000_000, 60_000_000),
    st.fractions(min_value="0.1", max_value=3, max_denominator=20),
    st.integers(0, 80),
    st.integers(0, 60),
)
def test_a_price_that_came_settles_a_sale_and_money_held_back_counts_beside_it(
    first: Decimal, mark: Decimal, share: Fraction, sold: int, held_back: int
) -> None:
    exit_date = shifted(MARKED_ON, sold + 1)
    paid_out = shifted(exit_date, 12)
    price = cents_of(Fraction(mark) * share)
    assume(10 * Fraction(price) >= Fraction(mark))
    flows = [
        {"date": "2020-01-15", "kind": "contribution", "amount": str(-first)},
        {"date": paid_out, "kind": "distribution", "amount": str(price)},
    ]
    gone = sold_on(exit_date, flows, [(MARKED_ON, mark)], paid_out)
    assert (gone["nav"], gone["payments"], gone["missing"]) == (0, "dated", None)
    assert gone["received"] - gone["paidIn"] == Fraction(price) - Fraction(first)
    # What the buyer still holds back is given by a value after the money came, and only added.
    owed = cents_of(Fraction(mark) * held_back / 100)
    valued = shifted(paid_out, 5)
    escrow = sold_on(exit_date, flows, [(MARKED_ON, mark), (valued, owed)], shifted(valued, 400))
    assert (escrow["nav"], escrow["payments"]) == (Fraction(owed), "dated")
    assert (escrow["paidIn"], escrow["received"]) == (gone["paidIn"], gone["received"])


@settings(max_examples=60, deadline=None)
@given(
    cents(5_000_000, 40_000_000),
    cents(0, 9_000_000),
    cents(0, 5_000_000),
    cents(0, 9_000_000),
    dated_flows(31, 83),
    cents(1, 60_000_000),
)
def test_a_statement_of_a_period_says_what_one_at_its_start_would(
    paid: Decimal,
    back: Decimal,
    called: Decimal,
    received: Decimal,
    after: list[dict[str, str]],
    mark: Decimal,
) -> None:
    """Rule 18.5: the totals a quarter opened with are its closing ones less what moved in it."""
    closing, opened = paid + called, back + received
    whole = {"periodStart": "2023-10-01"}
    period = {
        **whole,
        "contributionsInPeriod": str(called),
        "distributionsInPeriod": str(received),
    }
    one = {**said("2023-12-15", closing, opened), **period}
    two = [said(MARKED_ON, paid, back), said("2023-12-15", closing, opened)]
    # Nothing of the quarter is on record but what is dated after the statement.
    since = [f for f in after if f["date"] > "2023-12-15"]
    assert read(since, mark, statements=[one]) == read(since, mark, statements=two)
    inp = {"exitDate": None, "flows": [], "marks": [], "statements": [one]}
    both = {**inp, "statements": two}
    expected = {
        "paidIn": uw.travels(Fraction(called)),
        "received": uw.travels(Fraction(received)),
        "hasMoved": called > 0 or received > 0,
    }
    for asked in (inp, both):
        assert on_date.moved_between(asked, MARKED_ON, "2023-12-15") == expected
    # The opening is a reading of its own day only to what looks for an earlier one: on its day no
    # statement is in force.
    assert read([], mark, MARKED_ON, statements=[one])["stated"] is None


@settings(max_examples=80, deadline=None)
@given(
    cents(1_000_000, 40_000_000),
    dated_flows(-400, 200),
    st.lists(st.integers(-380, 190), min_size=1, max_size=3, unique=True),
)
def test_what_moved_adds_up_over_the_days_between(
    first: Decimal, more: list[dict[str, str]], days: list[int]
) -> None:
    flows = [{"date": "2022-01-15", "kind": "contribution", "amount": str(-first)}, *more]
    inp = {"exitDate": None, "flows": flows, "marks": []}
    stops = [None, *(shifted(MARKED_ON, d) for d in sorted(days)), shifted(MARKED_ON, 201)]
    parts = [on_date.moved_between(inp, a, b or MARKED_ON) for a, b in pairwise(stops)]
    whole = on_date.moved_between(inp, None, shifted(MARKED_ON, 201))
    for amount in ("paidIn", "received"):
        assert sum((p[amount] for p in parts), Decimal(0)) == whole[amount]


# ---- Fund commitments (docs/08 section 13) ----

CHARACTERS = ["income", "return_of_capital", "realized_gain", "other"]


@st.composite
def fund_flow(draw: st.DrawFn) -> dict[str, Any]:
    """An approved flow of a commitment: a call or a fee paid, or a receipt whole or as a part."""
    kind = draw(
        st.sampled_from(["contribution", "contribution", "distribution", "recallable", "fee"])
    )
    received = kind in ("distribution", "recallable")
    size = draw(cents(1, 40_000_000))
    return {
        "date": shifted("2018-01-01", draw(st.integers(0, 2500))),
        "kind": kind,
        "amount": str(size if received else -size),
        "character": draw(st.sampled_from([None, *CHARACTERS])) if received else None,
    }


@settings(max_examples=200, deadline=None)
@given(st.lists(fund_flow(), min_size=1, max_size=14))
def test_the_five_character_sums_add_up_to_what_was_distributed(rows: list[dict[str, Any]]) -> None:
    account = fund.commitment_account(
        {
            "commitment": "50000000",
            "flows": rows,
            "asOf": "2026-12-31",
            "marks": None,
            "exitDate": None,
        }
    )
    parts = [
        account[key]
        for key in (
            "incomeToDate",
            "returnOfCapitalToDate",
            "realisedGainToDate",
            "otherToDate",
            "notSplitToDate",
        )
    ]
    # Money received with no call on record before it: some payments into it are missing, and with
    # them every figure they give (section 18).
    calls = [row["date"] for row in rows if row["kind"] == "contribution"]
    receipts = [row["date"] for row in rows if row["kind"] in payments.RECEIVED]
    if receipts and (not calls or min(calls) > min(receipts)):
        assert account["payments"] == "missing"
        assert [*parts, account["distributed"], account["paidIn"]] == [None] * 7
    else:
        assert account["payments"] == "dated"
        assert sum((Fraction(part) for part in parts), Fraction(0)) == Fraction(
            account["distributed"]
        )
    assert account["markReason"] == "no_position" and account["irrFlag"] == "no_valuation"


@settings(max_examples=150, deadline=None)
@given(
    st.lists(fund_flow(), min_size=0, max_size=8),
    st.integers(0, 8),
    st.text().filter(lambda text: text not in CHARACTERS),
    st.sampled_from(["distribution", "recallable"]),
)
def test_a_character_the_record_does_not_hold_refuses_the_account_and_the_yield(
    rows: list[dict[str, Any]], at: int, unknown: str, kind: str
) -> None:
    odd = {"date": "2019-06-28", "kind": kind, "amount": "1000.00", "character": unknown}
    with_odd = [*rows[:at], odd, *rows[at:]]
    with pytest.raises(fund.FundError):
        fund.commitment_account(
            {
                "commitment": "50000000",
                "flows": with_odd,
                "asOf": "2026-12-31",
                "marks": None,
                "exitDate": None,
            }
        )
    with pytest.raises(fund.FundError):
        fund.income_yield({"quarterEnd": "2026-12-31", "flows": with_odd, "marks": []}, 4, 7)


def test_the_characters_are_the_codes_of_the_record() -> None:
    # One spelling, in the taxonomy, in a notice's parts and here (docs/03).
    assert fund.CHARACTERS == ("income", "return_of_capital", "realized_gain", "other")
    with pytest.raises(fund.FundError):
        fund.distribution_parts(
            "120000",
            "120000",
            [{"character": "realised_gain", "amount": "120000", "recallable": "0"}],
        )


@settings(max_examples=150, deadline=None)
@given(
    st.lists(fund_flow(), min_size=1, max_size=10),
    cents(0, 40_000_000),
    st.integers(-400, 400),
)
def test_a_position_sold_by_the_date_is_worth_its_last_mark_for_a_quarter_or_nothing(
    rows: list[dict[str, Any]], last_mark: Decimal, days_after: int
) -> None:
    as_of = "2026-12-31"

    def account(exit_date: str | None) -> dict[str, Any]:
        mark = {"periodEnd": "2018-03-31", "state": "Locked", "fairValue": str(last_mark)}
        return fund.commitment_account(
            {
                "commitment": "50000000",
                "flows": rows,
                "asOf": as_of,
                "marks": [mark],
                "exitDate": exit_date,
            }
        )

    held, gone = account(None), account(shifted(as_of, days_after))
    # Held: the mark, whatever was called or came back since, and never below zero.
    assert held["navDate"] == "2018-03-31"
    assert Fraction(held["reported"]["amount"]) == Fraction(last_mark)
    at_stake = Fraction(last_mark) + Fraction(held["reported"]["paidInSince"])
    back = Fraction(held["reported"]["receivedSince"])
    assert Fraction(held["nav"]) == max(at_stake - back, Fraction(0))
    # No flow is dated from the sale on, so it is paid for once half of what was at stake came back.
    paid = 2 * back >= at_stake
    if days_after > 0 or (days_after >= -90 and not paid):
        # Not sold by the date, or not paid for yet: the last value stands and no figure is another.
        assert gone == held
        return
    # Paid for, or not heard of for a quarter: 0, with no date and no reason, whatever the mark was.
    assert Fraction(gone["nav"]) == 0
    assert (gone["navDate"], gone["reported"], gone["markReason"]) == (None, None, None)
    assert gone["irrFlag"] != "no_valuation"
    # A fee is not what was paid in: with no contribution nobody knows what the sale had cost.
    bought = any(row["kind"] in payments.PAID_IN for row in rows)
    assert gone["payments"] == (held["payments"] if paid and bought else "missing")
    if gone["payments"] == "missing":
        assert (gone["dpi"], gone["tvpi"], gone["irr"]) == (None, None, None)
    elif gone["tvpi"] is not None:
        assert gone["tvpi"] == gone["dpi"] and Fraction(gone["rvpi"]) == 0


@settings(max_examples=150, deadline=None)
@given(
    st.tuples(cents(0, 9_000_000), cents(0, 9_000_000), cents(0, 9_000_000), cents(0, 900_000)),
    st.integers(0, 3),
    st.integers(0, 3),
    st.integers(0, 100),
    cents(1_000_000, 60_000_000),
)
def test_moving_a_recallable_part_between_characters_moves_no_figure_of_the_account(
    amounts: tuple[Decimal, Decimal, Decimal, Decimal],
    holder: int,
    other: int,
    pct: int,
    called: Decimal,
) -> None:
    again = (min(amounts[holder], amounts[other]) * pct / 100).quantize(
        Decimal("0.01"), "ROUND_DOWN"
    )
    notice = sum(amounts, Decimal(0))

    def account_of(who: int) -> dict[str, Any]:
        parts = [
            {"character": c, "amount": str(amounts[n]), "recallable": str(again if n == who else 0)}
            for n, c in enumerate(CHARACTERS)
        ]
        booked = fund.distribution_parts(str(notice), str(notice), parts)
        assert booked["reason"] is None
        assert sum((Fraction(f["amount"]) for f in booked["flows"]), Fraction(0)) == notice
        assert all(Fraction(f["amount"]) > 0 and f["character"] for f in booked["flows"])
        rows = [
            {
                "date": "2023-02-01",
                "kind": "contribution",
                "amount": str(-called),
                "character": None,
            },
            *({"date": "2024-05-15", **f} for f in booked["flows"]),
        ]
        return fund.commitment_account(
            {
                "commitment": "75000000",
                "flows": rows,
                "asOf": "2024-12-31",
                "marks": [],
                "exitDate": None,
            }
        )

    one, moved = account_of(holder), account_of(other)
    for key in ("paidIn", "distributed", "recallable", "unfunded", "dpi"):
        assert moved[key] == one[key]
    assert Fraction(one["recallable"]) == Fraction(again)
    assert Fraction(one["unfunded"]) == Fraction(75_000_000) - Fraction(called) + Fraction(again)
    assert Fraction(one["distributed"]) == Fraction(notice)


@settings(max_examples=30, deadline=None)
@given(
    cents(5_000_000, 40_000_000),
    st.lists(
        st.tuples(
            st.integers(30, 1700),
            cents(10_000, 3_000_000),
            st.sampled_from(CHARACTERS),
            st.booleans(),
        ),
        max_size=5,
    ),
    cents(1_000_000, 50_000_000),
    cents(1_000_000, 50_000_000),
    st.integers(2, 900),
)
def test_scaling_every_flow_and_mark_leaves_the_ratios_of_a_commitment_where_they_were(
    called: Decimal,
    received: list[tuple[int, Decimal, str, bool]],
    opening: Decimal,
    closing: Decimal,
    k: int,
) -> None:
    def build(factor: int) -> tuple[dict[str, Any], dict[str, Any]]:
        rows: list[dict[str, Any]] = [
            {
                "date": "2020-03-02",
                "kind": "contribution",
                "amount": str(-called * factor),
                "character": None,
            }
        ]
        for day, size, character, again in received:
            rows.append(
                {
                    "date": shifted("2020-03-02", day),
                    "kind": "recallable" if again else "distribution",
                    "amount": str(size * factor),
                    "character": character,
                }
            )
        held = [
            {"periodEnd": "2023-12-31", "state": "Locked", "fairValue": str(opening * factor)},
            {"periodEnd": "2024-12-31", "state": "Locked", "fairValue": str(closing * factor)},
        ]
        account = fund.commitment_account(
            {
                "commitment": str(60_000_000 * factor),
                "flows": rows,
                "asOf": "2024-12-31",
                "marks": held,
                "exitDate": None,
            }
        )
        earned = fund.income_yield({"quarterEnd": "2024-12-31", "flows": rows, "marks": held}, 4, 7)
        return account, earned

    (plain, plain_yield), (scaled, scaled_yield) = build(1), build(k)
    for key in ("dpi", "rvpi", "tvpi", "irrFlag", "navDate", "markReason"):
        assert scaled[key] == plain[key]
    assert scaled_yield["value"] == plain_yield["value"]
    assert scaled_yield["reason"] is None
    assert (plain["irr"] is None) == (scaled["irr"] is None)
    if plain["irr"] is not None:
        assert abs(Decimal(plain["irr"]) - Decimal(scaled["irr"])) <= Decimal("1e-9")
    assert Fraction(scaled["unfunded"]) == Fraction(plain["unfunded"]) * k


@settings(max_examples=200, deadline=None)
@given(cents(1_000_000, 90_000_000), st.integers(0, 130), st.integers(-40_000_000, 40_000_000))
def test_the_percentage_apart_carries_the_sign_of_the_difference(
    commitment: Decimal, called_pct: int, apart_cents: int
) -> None:
    # Called up to 130% of the commitment: our unfunded runs from above zero to below it.
    paid_in = (commitment * called_pct / 100).quantize(Decimal("0.01"))
    ours = commitment - paid_in
    stated = ours + Decimal(apart_cents) / 100
    check = fund.account_checks(
        {
            "beginningBalance": None,
            "contributionsToDate": None,
            "distributionsToDate": None,
            "unfunded": str(stated),
            "share": None,
        },
        {
            "commitment": str(commitment),
            "paidIn": str(paid_in),
            "distributed": "0",
            "recallable": "0",
            "priorClose": None,
        },
        "1",
        "0.02",
    )["unfunded"]
    difference = Fraction(check["difference"])
    assert difference == Fraction(stated) - Fraction(ours)
    if ours == 0:
        assert check["differencePct"] is None
    else:
        pct = Fraction(check["differencePct"])
        # Ten places can round a small share to nothing; it never points the other way.
        assert pct == 0 or (pct < 0) == (difference < 0)


UNIT_DOLLARS = {"USD": 1, "USD_K": 1_000, "USD_M": 1_000_000, "USD_B": 1_000_000_000}
# The places a statement prints in each unit: cents, whole thousands, two places, four places.
UNIT_PLACES = {"USD": "0.01", "USD_K": "1", "USD_M": "0.01", "USD_B": "0.0001"}
TIE_SETTINGS = {
    "rollForwardToleranceUsd": "1",
    "tieToleranceByUnit": {"USD_K": "2500", "USD_M": "25000", "USD_B": "25000000"},
}


@settings(max_examples=300, deadline=None)
@given(
    st.sampled_from(sorted(UNIT_DOLLARS)),
    cents(10_000_000, 900_000_000),
    st.integers(0, 100),
    st.integers(0, 100),
    st.integers(0, 100),
    cents(0, 900_000_000),
    st.one_of(st.none(), st.integers(1, 10_000)),
)
def test_a_statement_that_states_our_record_agrees_on_every_check_in_every_unit(
    unit: str,
    commitment: Decimal,
    called_pct: int,
    back_pct: int,
    again_pct: int,
    prior_close: Decimal,
    share_bp: int | None,
) -> None:
    cent = Decimal("0.01")
    paid_in = (commitment * called_pct / 100).quantize(cent)
    distributed = (paid_in * back_pct / 100).quantize(cent)
    again = (distributed * again_pct / 100).quantize(cent)
    our_unfunded = commitment - paid_in + again
    share = None if share_bp is None else Fraction(share_bp, 10_000)

    def stated(ours: Decimal) -> str:
        """Our figure as the statement prints it: the whole vehicle's, rounded in its unit."""
        whole = Fraction(ours) if share is None else Fraction(ours) / share
        in_unit = whole / UNIT_DOLLARS[unit]
        step = Fraction(UNIT_PLACES[unit])
        printed = Fraction(int(in_unit / step + Fraction(1, 2))) * step
        dollars = printed * UNIT_DOLLARS[unit]
        return str(Decimal(dollars.numerator) / Decimal(dollars.denominator))

    checks = fund.account_checks(
        {
            "beginningBalance": stated(prior_close),
            "contributionsToDate": stated(paid_in),
            "distributionsToDate": stated(distributed),
            "unfunded": stated(our_unfunded),
            "share": None if share is None else str(Decimal(share_bp or 0) / Decimal(10_000)),
        },
        {
            "commitment": str(commitment),
            "paidIn": str(paid_in),
            "distributed": str(distributed),
            "recallable": str(again),
            "priorClose": str(prior_close),
        },
        str(sg.tie_tolerance([unit], TIE_SETTINGS)),
        "0.02",
    )
    assert checks["notChecked"] is None
    assert checks["opensAtPriorClose"]["agrees"] is True
    assert checks["distributionsToDate"]["agrees"] is True
    assert checks["unfunded"]["agrees"] is True
    assert Fraction(checks["unfunded"]["record"]) == Fraction(our_unfunded)
    assert checks["returnedCapital"] is None


RATIOS = st.integers(0, 30_000).map(lambda n: str(Decimal(n) / Decimal(10_000)))


@settings(max_examples=200, deadline=None)
@given(
    RATIOS,
    RATIOS,
    st.sampled_from(["our_account", "whole_fund", None]),
    st.sampled_from(["gross_of_recallables", "net_of_recallables", None]),
    st.sampled_from(["0", "125000.00", None]),
)
def test_a_pair_is_flagged_only_when_it_may_be_compared_and_is_beyond_the_tolerance(
    mine: str, theirs: str, scope: str | None, basis: str | None, again: str | None
) -> None:
    beside = fund.reported_beside_ours(
        {"tvpi": mine, "dpi": None, "irr": mine, "recallable": again},
        {
            "netTvpi": theirs,
            "netDpi": theirs,
            "netIrr": theirs,
            "performanceScope": scope,
            "recallablesBasis": basis,
        },
        {"multiple": "0.02", "irr": "0.01"},
    )
    apart = Fraction(mine) - Fraction(theirs)
    assert Fraction(beside["tvpi"]["difference"]) == apart
    assert beside["irr"]["comparable"] is (scope == "our_account")
    assert beside["tvpi"]["comparable"] is (
        scope == "our_account" and (basis == "gross_of_recallables" or again == "0")
    )
    for key, edge in (("tvpi", Fraction(2, 100)), ("irr", Fraction(1, 100))):
        expected = abs(apart) >= edge if beside[key]["comparable"] else None
        assert beside[key]["differs"] is expected
        assert (beside[key]["reason"] is None) is beside[key]["comparable"]
    assert beside["dpi"]["difference"] is None and beside["dpi"]["differs"] is None


@settings(max_examples=200, deadline=None)
@given(
    QUARTER_ENDS,
    st.integers(0, 6),
    st.integers(-90_000, 90_000),
    st.integers(-90_000, 90_000),
    st.sampled_from(["at_cost", "at_fair_value", None]),
    st.sampled_from(["at_cost", "at_fair_value", None]),
)
def test_a_reported_figure_changes_only_against_the_quarter_before_on_one_basis(
    quarter_end: str, back: int, before: int, after: int, prior_basis: str | None, basis: str | None
) -> None:
    earlier = quarter_end
    for _ in range(back):
        earlier = marks.previous_quarter_end(earlier)
    was, now = Decimal(before) / Decimal(10_000), Decimal(after) / Decimal(10_000)
    answer = fund.reported_change(
        {"periodEnd": quarter_end, "value": str(now), "basis": basis, "definition": None},
        {"periodEnd": earlier, "value": str(was), "basis": prior_basis, "definition": None},
    )
    if basis != prior_basis:
        assert answer == {"change": None, "reason": "series_break"}
    elif back != 1:
        assert answer == {"change": None, "reason": "no_prior_quarter"}
    else:
        assert answer["reason"] is None
        assert Fraction(answer["change"]) + Fraction(was) == Fraction(now)


@settings(max_examples=200, deadline=None)
@given(cents(1, 900_000_000), cents(0, 900_000_000), cents(0, 90_000_000), cents(0, 90_000_000))
def test_net_of_cash_a_still_quarter_is_the_plain_change_and_cash_alone_is_no_gain(
    begin: Decimal, end: Decimal, paid_in: Decimal, paid_out: Decimal
) -> None:
    still = fund.net_value_change(
        {"end": str(end), "begin": str(begin), "contributions": "0", "distributions": "0"}
    )
    assert still["change"] == sg.travels(Fraction(end - begin) / Fraction(begin))
    flat = fund.net_value_change(
        {
            "end": str(begin + paid_in - paid_out),
            "begin": str(begin),
            "contributions": str(paid_in),
            "distributions": str(paid_out),
        }
    )
    assert Fraction(flat["gainLoss"]) == 0 and Fraction(flat["change"]) == 0


# ---- Pacing and exposure targets (docs/08 section 14) ----


@st.composite
def pacing_commitments(draw: st.DrawFn) -> list[dict[str, Any]]:
    return [
        {
            "vintage": draw(st.one_of(st.none(), st.integers(2010, 2016))),
            "amount": str(draw(cents(0, 90_000_000))),
            "currency": draw(st.sampled_from(["USD", "USD", "USD", "EUR"])),
        }
        for _ in range(draw(st.integers(0, 8)))
    ]


@st.composite
def exposure_lines(draw: st.DrawFn) -> list[dict[str, Any]]:
    amounts = draw(st.lists(st.one_of(st.none(), cents(0, 900_000_000)), max_size=9))
    return [
        {
            "key": f"bucket.{n}",
            "amount": None if amount is None else str(amount),
            "unplaced": draw(st.sampled_from([False, False, False, True])),
        }
        for n, amount in enumerate(amounts)
    ]


@st.composite
def exposure_ranges(draw: st.DrawFn) -> dict[str, dict[str, str | None]]:
    ranges: dict[str, dict[str, str | None]] = {}
    for n in draw(st.sets(st.integers(0, 11))):
        low, high = sorted(draw(st.tuples(st.integers(0, 10_000), st.integers(0, 10_000))))
        which = draw(st.sampled_from(["both", "low", "high"]))
        ranges[f"bucket.{n}"] = {
            "low": None if which == "high" else str(Decimal(low) / Decimal(10_000)),
            "high": None if which == "low" else str(Decimal(high) / Decimal(10_000)),
        }
    return ranges


@given(pacing_commitments())
def test_a_plan_of_zero_is_not_calculable_and_the_difference_still_stands(
    commitments: list[dict[str, Any]],
) -> None:
    answer = pacing.pacing_by_vintage(
        {
            "currency": "USD",
            "commitments": commitments,
            "plan": {"currency": "USD", "years": {"2012": "0", "2014": "0.00"}},
        }
    )
    for year in answer["years"]:
        if year["year"] in (2012, 2014):
            assert year["shareOfPlan"] is None and year["reason"] == "zero_plan"
            assert year["planned"] == 0 and year["difference"] == year["committed"]
    total = answer["total"]
    assert total["plannedYears"] == 2 and total["shareOfPlan"] is None
    assert total["reason"] == "zero_plan" and total["difference"] == total["committed"]


@given(pacing_commitments(), st.randoms(use_true_random=False))
def test_pacing_does_not_depend_on_the_order_it_is_given_in(
    commitments: list[dict[str, Any]], rng: Any
) -> None:
    years = {"2011": "30000000.00", "2013": "0", "2015": "12500000.50", "2019": "1.00"}
    asked = {
        "currency": "USD",
        "commitments": commitments,
        "plan": {"currency": "USD", "years": years},
    }
    shuffled = list(commitments)
    rng.shuffle(shuffled)
    keys = list(years)
    rng.shuffle(keys)
    turned = {
        "currency": "USD",
        "commitments": shuffled,
        "plan": {"currency": "USD", "years": {key: years[key] for key in keys}},
    }
    first = pacing.pacing_by_vintage(asked)
    assert pacing.pacing_by_vintage(turned) == first
    # Nothing is lost or counted twice: the years add up to every placed commitment.
    placed = sum(
        (
            Fraction(c["amount"])
            for c in commitments
            if c["currency"] == "USD" and c["vintage"] is not None
        ),
        Fraction(0),
    )
    assert sum((Fraction(y["committed"]) for y in first["years"]), Fraction(0)) == placed
    assert Fraction(first["committedAllYears"]) == placed


@given(exposure_lines(), exposure_ranges(), st.randoms(use_true_random=False))
# A ceiling of zero is a ceiling: all that is held there is above it.
@example(
    [{"key": "bucket.0", "amount": "0.01", "unplaced": False}],
    {"bucket.0": {"low": "0", "high": "0"}},
    random.Random(0),  # noqa: S311 (an order to shuffle by, not a secret)
)
def test_shares_of_one_base_sum_to_one_whatever_the_order(
    lines: list[dict[str, Any]], ranges: dict[str, dict[str, str | None]], rng: Any
) -> None:
    answer = pacing.exposure_against_ranges(lines, ranges)
    shuffled = list(lines)
    rng.shuffle(shuffled)
    keys = list(ranges)
    rng.shuffle(keys)
    assert pacing.exposure_against_ranges(shuffled, {k: ranges[k] for k in keys}) == answer
    shares = [Fraction(line["share"]) for line in answer["lines"] if line["share"] is not None]
    if not any(line["amount"] is not None and Fraction(line["amount"]) > 0 for line in lines):
        assert shares == []
        return
    # Each share is rounded half up to ten places, so each is at most half a place out.
    assert abs(sum(shares, Fraction(0)) - 1) <= Fraction(5, 10**11) * len(shares)
    # A share is anything from none of what has no bucket on record to all of it, and a status
    # says what holds from one end to the other.
    apart = {line["key"] for line in lines if line["unplaced"]}
    free = sum((Fraction(line["amount"] or 0) for line in lines if line["unplaced"]), Fraction(0))
    whole = Fraction(answer["base"])
    outside = 0
    for line in answer["lines"]:
        if line["status"] is None:
            assert line["reason"] is not None
            continue
        least = Fraction(line["share"])
        most = least if line["key"] in apart else (Fraction(line["amount"]) + free) / whole
        slack = Fraction(5, 10**11)
        low = Fraction(line["low"] or 0)
        high = Fraction(1) if line["high"] is None else Fraction(line["high"])
        if line["status"] == "below":
            assert most < low + slack
        elif line["status"] == "above":
            assert least > high
        else:
            assert low <= least and most <= high + slack
        outside += line["status"] != "within"
    assert answer["outOfRange"] == outside


# ---- Securities held in a company and their rights (docs/08 section 15) ----

_QUARTER_ENDS = ("03-31", "06-30", "09-30", "12-31")
_RATES = st.integers(0, 2500).map(lambda points: Fraction(points, 10_000))


def _quarter_end(quarters: int) -> str:
    """The quarter end a number of quarters after 2019-12-31."""
    year, quarter = divmod(quarters - 1, 4)
    return "2019-12-31" if quarters == 0 else f"{2020 + year}-{_QUARTER_ENDS[quarter]}"


def _accreting(base: Decimal, rate: Fraction, as_of: str, cut: str | None = None) -> dict[str, Any]:
    """A class that accretes each quarter from 2019-12-31, restated on a date when one is given."""
    terms = {
        "base": str(base),
        "dividendRate": str(Decimal(rate.numerator) / Decimal(rate.denominator)),
        "dividendForm": securities.ACCRETE,
        "compounding": "compounding.quarterly",
        "dayCount": "day_count.actual_365",
        "accrualStartDate": "2019-12-31",
        "firstCompoundingDate": "2020-03-31",
    }
    starts = ["2019-12-31"] if cut is None else ["2019-12-31", cut]
    return {
        "asOf": as_of,
        "versions": [
            securities.recorded({"effectiveFrom": start, **terms}, securities.ACCRUAL_KEYS)
            for start in starts
        ],
        "events": [],
    }


@settings(max_examples=150, deadline=None)
@given(cents(1, 5_000), _RATES, st.integers(0, 28))
def test_whole_periods_accrete_as_the_roll_of_capitalized_interest_does(
    base: Decimal, rate: Fraction, quarters: int
) -> None:
    answer = securities.security_accrual(_accreting(base, rate, _quarter_end(quarters)))
    # The loan rule's own roll, one call a quarter, in the context every Decimal twin works in.
    with localcontext(CTX):
        rolled = base
        for _ in range(quarters):
            rolled = credit.capitalize_pik(
                rolled, Decimal(rate.numerator) / Decimal(rate.denominator), "quarterly"
            )
    assert sg.travels(answer["accreted"]) == sg.travels(Fraction(rolled))
    assert answer["accrued"] == answer["accreted"] - Fraction(base)
    assert answer["accreted"] == Fraction(base) * (1 + rate / 4) ** quarters
    assert (answer["unpaid"], answer["unissued"], answer["reason"]) == (0, 0, None)


@settings(max_examples=150, deadline=None)
@given(cents(1, 5_000), _RATES, st.integers(0, 2600), st.integers(0, 400))
def test_an_accreted_amount_starts_at_its_base_and_never_falls(
    base: Decimal, rate: Fraction, days: int, more: int
) -> None:
    start = date(2019, 12, 31)
    first = securities.security_accrual(
        _accreting(base, rate, (start + timedelta(days=days)).isoformat())
    )
    later = securities.security_accrual(
        _accreting(base, rate, (start + timedelta(days=days + more)).isoformat())
    )
    assert Fraction(base) <= first["accreted"] <= later["accreted"]
    if rate == 0:
        assert later["accreted"] == Fraction(base)
        assert later["accrued"] == 0


@settings(max_examples=150, deadline=None)
@given(cents(1, 5_000), _RATES, st.integers(1, 2600), st.integers(1, 2600))
def test_a_version_that_changes_no_term_moves_no_figure(
    base: Decimal, rate: Fraction, days: int, cut: int
) -> None:
    start = date(2019, 12, 31)
    as_of = (start + timedelta(days=days)).isoformat()
    restated = _accreting(base, rate, as_of, (start + timedelta(days=cut)).isoformat())
    assert securities.security_accrual(restated) == securities.security_accrual(
        _accreting(base, rate, as_of)
    )


@settings(max_examples=200, deadline=None)
@given(
    st.integers(1, 9_000_000),
    cents(1, 5_000),
    _RATES,
    st.integers(1, 12),
    cents(1, 5_000),
    st.sampled_from(
        [securities.ROUND_DOWN_CASH, securities.ROUND_HALF_UP, securities.KEEP_FRACTIONS]
    ),
    st.integers(0, 8),
)
def test_shares_paid_as_a_dividend_follow_the_rule_for_a_part_of_a_share(
    held: int, base: Decimal, rate: Fraction, months: int, price: Decimal, rule: str, places: int
) -> None:
    answer = securities.pik_share_dividend(
        {
            "held": str(held),
            "base": str(base),
            "dividendRate": str(Decimal(rate.numerator) / Decimal(rate.denominator)),
            "fraction": {"numerator": str(months), "denominator": "12"},
            "pikIssuePrice": str(price),
            "fractionalShareRule": rule,
            "fractionalPlaces": places,
        }
    )
    exact, issued, cash = answer["exact"], answer["issued"], answer["cashInLieu"]
    assert answer["amount"] == held * Fraction(base) * rate * months / 12
    assert exact * Fraction(price) == answer["amount"]
    unit = Fraction(1, 10**places)
    if rule == securities.KEEP_FRACTIONS:
        assert (issued, cash) == (exact, 0)
    elif rule == securities.ROUND_HALF_UP:
        assert abs(issued - exact) <= unit / 2 and cash == 0
    else:
        # Nothing is issued beyond what was earned, and the cash is what was left, to the cent.
        assert 0 <= exact - issued < unit
        assert abs(issued * Fraction(price) + cash - answer["amount"]) <= Fraction(1, 200)
    if rate == 0:
        assert (answer["amount"], issued, cash) == (0, 0, 0)


@settings(max_examples=200, deadline=None)
@given(cents(1, 500), cents(1, 500), st.integers(0, 9_000_000))
def test_a_conversion_ratio_is_its_numerator_over_its_price(
    issue_price: Decimal, conversion_price: Decimal, shares: int
) -> None:
    answer = securities.conversion_ratio(
        {
            "asOf": "2026-09-30",
            "versions": [
                securities.recorded(
                    {
                        "effectiveFrom": "2024-12-31",
                        "originalIssuePrice": str(issue_price),
                        "preferenceBase": securities.ISSUE_PRICE,
                        "dividendRate": "0",
                        "conversionPrice": str(conversion_price),
                        "conversionNumerator": securities.NUMERATOR_ISSUE_PRICE,
                    },
                    securities.CONVERSION_KEYS,
                )
            ],
            "events": [],
            "targetSecurityType": securities.COMMON,
        }
    )
    assert answer["reason"] is None
    assert answer["ratio"] * Fraction(conversion_price) == Fraction(issue_price)
    converted = securities.as_converted_shares(str(shares), answer["ratio"])
    assert converted * Fraction(conversion_price) == shares * Fraction(issue_price)
    if issue_price == conversion_price:
        assert securities.conversion_ratio_words(answer["ratio"]) == "1:1"


@settings(max_examples=250, deadline=None)
@given(
    cents(1, 500),
    cents(0, 600),
    st.integers(0, 5_000_000),
    st.integers(1, 9_000_000),
    st.integers(0, 2_000_000),
    st.booleans(),
    st.one_of(st.none(), st.integers(2, 10)),
)
def test_a_proposed_conversion_price_never_rises_and_a_ratchet_is_the_lowest(
    before: Decimal,
    issue_price: Decimal,
    issued: int,
    common: int,
    options: int,
    counts_options: bool,
    places: int | None,
) -> None:
    def proposed(kind: str) -> dict[str, Any]:
        return securities.anti_dilution_adjustment(
            {
                "conversionPrice": str(before),
                "numerator": str(before),
                "issue": {"shares": str(issued), "price": str(issue_price)},
                "antiDilution": kind,
                "antiDilutionCountsPreferred": False,
                "antiDilutionCountsOptions": counts_options,
                "antiDilutionCountsPool": False,
                "antiDilutionCountsWarrants": False,
                "commonOutstanding": str(common),
                "preferredAsConverted": None,
                "optionsOutstanding": str(options),
                "unissuedPool": None,
                "warrantsOutstanding": None,
                "conversionPricePlaces": places,
            }
        )

    none = proposed(securities.NO_PROTECTION)
    assert (none["priceAfter"], none["adjusted"]) == (Fraction(before), False)
    average, ratchet = proposed(securities.WEIGHTED_AVERAGE), proposed(securities.FULL_RATCHET)
    if issued == 0 or issue_price >= before:
        for answer in (average, ratchet):
            assert (answer["priceAfter"], answer["adjusted"]) == (Fraction(before), False)
        return
    if issue_price == 0:
        assert ratchet["reason"] == securities.NOT_MODELED and ratchet["priceAfter"] is None
    else:
        assert ratchet["priceAfter"] == Fraction(issue_price) and ratchet["adjusted"] is True
    if average["reason"] is not None:
        # A price that rounds to nothing at its place prices nothing.
        assert average["reason"] == securities.NOT_MODELED
        return
    half_a_unit = Fraction(5, 10 ** ((10 if places is None else places) + 1))
    assert Fraction(issue_price) - half_a_unit <= average["priceAfter"] <= Fraction(before)
    assert average["countedBefore"] == common + (options if counts_options else 0)
    assert average["ratio"] * average["priceAfter"] == Fraction(before)
    assert average["ratio"] >= 1


# ---- Shares on a date, ownership and cost (docs/08 rules 15.5, 15.6 and 15.10) ----

_AS_OF = "2026-09-30"
_TABLE_DATE = "2025-12-31"
_HELD = st.integers(1, 5_000_000 * 10**8).map(lambda n: Fraction(n, 10**8))
_FACTORS = st.integers(1, 12).map(Fraction)
_DAYS = st.integers(1, 270).map(lambda n: (date(2025, 12, 31) + timedelta(days=n)).isoformat())


def _capital_event(
    key: str, when: str, kind: str, class_id: str | None, **more: Any
) -> dict[str, Any]:
    return {
        "key": key,
        "eventDate": when,
        "eventKind": f"capital_event_kind.{kind}",
        "classId": class_id,
        **more,
    }


def _cap_table(
    lines: dict[str, Fraction], pool: Fraction | None, as_of: str = _TABLE_DATE
) -> dict[str, Any]:
    return {
        "asOfDate": as_of,
        "isComplete": True,
        "reservedUnissuedOptions": pool,
        "lines": [{"classId": class_id, "outstanding": n} for class_id, n in lines.items()],
    }


def _movement(
    key: str,
    when: str,
    kind: str,
    class_id: str,
    shares: Fraction,
    cost: Fraction,
    via: str = securities.DIRECT,
) -> dict[str, Any]:
    return {
        "key": key,
        "classId": class_id,
        "movementDate": when,
        "movementKind": f"movement_kind.{kind}",
        "heldVia": via,
        "shares": shares,
        "cost": cost,
    }


def _counts(answer: dict[str, Any]) -> dict[str, Fraction]:
    return {row["classId"]: row["outstanding"] for row in answer["classes"]}


@settings(max_examples=60, deadline=None)
@given(_HELD, _HELD, _HELD, _HELD, _DAYS, _DAYS, _FACTORS, _FACTORS)
def test_a_table_rolls_to_itself_through_events_that_undo_each_other(
    common: Fraction,
    preferred: Fraction,
    pool: Fraction,
    shares: Fraction,
    first: str,
    second: str,
    split_from: Fraction,
    split_to: Fraction,
) -> None:
    lines = {"common": common, "preferred": preferred}

    def rolled(events: list[dict[str, Any]]) -> dict[str, Any]:
        return securities.shares_outstanding(
            {"asOf": _AS_OF, "tables": [_cap_table(lines, pool)], "events": events}
        )

    # No events gives the table.
    still = rolled([])
    assert (_counts(still), still["pool"], still["findings"]) == (lines, pool, [])
    # An issue and a cancellation of the same count give the table, whichever comes first.
    undone = rolled(
        [
            _capital_event("issue", first, "issuance", "common", shares=shares),
            _capital_event("cancel", second, "cancellation", "common", shares=-shares),
        ]
    )
    assert _counts(undone) == lines
    # A split and its inverse give the table.
    there = _capital_event(
        "split", first, "split", "common", splitFrom=split_from, splitTo=split_to, sequence=1
    )
    back = _capital_event(
        "back", first, "split", "common", splitFrom=split_to, splitTo=split_from, sequence=2
    )
    assert _counts(rolled([there, back])) == lines
    assert _counts(rolled([there]))["common"] == common * split_to / split_from


_STACK_EVENTS = [
    _capital_event("issue-c", "2026-02-15", "issuance", "series-c", shares="200000"),
    _capital_event("grant", "2026-03-01", "option_grant", "options", shares="100000"),
    _capital_event(
        "exercise",
        "2026-05-01",
        "option_exercise",
        "options",
        shares="-10000",
        counterClassId="common",
        counterShares="10000",
    ),
    _capital_event("split", "2026-05-01", "split", "common", splitFrom="1", splitTo="2"),
    _capital_event("pool", "2026-05-01", "pool_change", None, poolAfter="75000"),
]


@settings(max_examples=40, deadline=None)
@given(st.permutations(_STACK_EVENTS))
def test_the_order_events_arrive_in_changes_no_count(shuffled: list[dict[str, Any]]) -> None:
    tables = [_cap_table({"common": Fraction(990_000), "options": Fraction(160_000)}, None)]
    answer = securities.shares_outstanding({"asOf": _AS_OF, "tables": tables, "events": shuffled})
    # The exercise comes before the split of its date: (990,000 + 10,000) x 2. The pool the
    # table does not state is known again once the company's notice states it.
    assert _counts(answer) == {"common": 2_000_000, "options": 250_000, "series-c": 200_000}
    assert (answer["pool"], answer["poolMissing"], answer["reason"]) == (75_000, [], None)


@settings(max_examples=60, deadline=None)
@given(_HELD, _HELD, _HELD, _HELD, st.integers(0, 3))
def test_a_rolled_table_ties_to_itself_and_a_difference_is_reported_by_its_class(
    common: Fraction, preferred: Fraction, issued: Fraction, off: Fraction, tolerance: int
) -> None:
    tables = [_cap_table({"common": common, "preferred": preferred}, Fraction(1000))]
    events = [_capital_event("issue", "2026-03-31", "issuance", "preferred", shares=issued)]
    stated = _counts(
        securities.shares_outstanding({"asOf": _AS_OF, "tables": tables, "events": events})
    )

    def tie(lines: dict[str, Fraction]) -> dict[str, Any]:
        return securities.table_tie_out(
            {
                "staged": _cap_table(lines, Fraction(1000), _AS_OF),
                "toleranceShares": str(tolerance),
                "tables": tables,
                "events": events,
            }
        )

    assert tie(stated)["ties"] is True
    differs = tie({**stated, "common": common + off})
    # A count is set against the tolerance at the eight places a record holds it with.
    beyond = off > tolerance
    assert differs["ties"] is not beyond
    assert [row["classId"] for row in differs["differences"]] == (["common"] if beyond else [])
    if beyond:
        assert differs["differences"][0]["difference"] == off
    assert (differs["poolDifference"], differs["poolCompared"]) == (None, True)


@settings(max_examples=60, deadline=None)
@given(
    st.lists(st.tuples(st.booleans(), _HELD, st.booleans(), _DAYS), min_size=1, max_size=8),
    st.integers(1, 10**8),
)
def test_no_holding_is_below_zero_without_a_finding_and_look_through_is_a_part(
    moves: list[tuple[bool, Fraction, bool, str]], part: int
) -> None:
    movements = [
        _movement(
            f"m-{n}",
            when,
            "purchase" if buys else "sale",
            "common",
            shares if buys else -shares,
            Fraction(0),
            securities.VEHICLE if via_vehicle else securities.DIRECT,
        )
        for n, (buys, shares, via_vehicle, when) in enumerate(moves)
    ]
    holdings = securities.holdings_on_date(
        {
            "asOf": _AS_OF,
            "movements": movements,
            "vehicleInterests": [
                {"asOfDate": _TABLE_DATE, "shareOfVehicle": Fraction(part, 10**8)}
            ],
        }
    )
    (row,) = holdings["classes"]
    found = [finding["shares"] for finding in securities.holding_findings(holdings, None)]
    assert found == [held for held in (row["direct"], row["viaVehicle"]) if held < 0]
    # Our part of what the vehicle holds is never more of it than the vehicle's own.
    assert abs(row["lookThrough"]) <= abs(row["viaVehicle"])
    assert row["held"] == row["direct"] + row["lookThrough"]
    # With no share of the vehicle on record, what is held through it is not known.
    alone = securities.holdings_on_date(
        {"asOf": _AS_OF, "movements": movements, "vehicleInterests": []}
    )
    through = any(via_vehicle for _, _, via_vehicle, _ in moves)
    assert alone["reason"] == (securities.NO_VEHICLE_SHARE if through else None)
    assert (alone["classes"][0]["held"] is None) is through


def _plain(start: str, over: str | None = None) -> dict[str, Any]:
    return securities.recorded(
        {"effectiveFrom": start, "underlyingClassId": over}, securities.OWNERSHIP_KEYS
    )


def _converting(start: str, price: Fraction, issue: Fraction) -> dict[str, Any]:
    return securities.recorded(
        {
            "effectiveFrom": start,
            "originalIssuePrice": issue,
            "preferenceBase": securities.ISSUE_PRICE,
            "dividendRate": "0",
            "conversionPrice": price,
            "conversionNumerator": securities.NUMERATOR_ISSUE_PRICE,
            "convertible": True,
            "underlyingClassId": "common",
        },
        securities.OWNERSHIP_KEYS,
    )


@st.composite
def _stacks(draw: st.DrawFn) -> dict[str, Any]:
    """A stack with whole counts, a preferred class at any ratio, and a holding inside each."""
    counts = {
        "common": draw(st.integers(1, 5_000_000)),
        "preferred": draw(st.integers(0, 1_000_000)),
        "options": draw(st.integers(0, 500_000)),
    }
    price, issue = (Fraction(draw(st.integers(1, 5_000)), 100) for _ in range(2))
    held = {class_id: n * draw(st.integers(0, 1000)) // 1000 for class_id, n in counts.items()}
    return {
        "asOf": _AS_OF,
        "classes": [
            {"id": "common", "securityType": securities.COMMON, "versions": [_plain("2020-01-31")]},
            {
                "id": "preferred",
                "securityType": securities.PREFERRED,
                "versions": [_converting("2024-01-31", price, issue)],
            },
            {
                "id": "options",
                "securityType": "security_type.option",
                "versions": [_plain("2024-01-31", "common")],
            },
        ],
        "tables": [
            _cap_table(
                {class_id: Fraction(n) for class_id, n in counts.items()},
                Fraction(draw(st.integers(0, 500_000))),
            )
        ],
        "events": [],
        "movements": [
            _movement(
                f"buy-{class_id}", "2026-01-31", "purchase", class_id, Fraction(n), Fraction(0)
            )
            for class_id, n in held.items()
            if n > 0
        ],
        "vehicleInterests": [],
    }


@settings(max_examples=60, deadline=None)
@given(_stacks(), st.integers(1, 500_000), st.integers(0, 1000))
def test_ownership_is_a_fraction_and_the_pool_only_ever_dilutes(
    stack: dict[str, Any], more: int, thousandths: int
) -> None:
    before = securities.ownership_on_date(stack)
    assert before["findings"] == []
    for measure in (before["asConverted"], before["fullyDiluted"]):
        assert measure["reason"] is None
        assert 0 <= measure["ownership"] <= 1
    assert before["fullyDiluted"]["total"] >= before["asConverted"]["total"]
    pool: Fraction = before["pool"]

    def after(event: dict[str, Any]) -> dict[str, Any]:
        return securities.ownership_on_date({**stack, "events": [event]})

    # Adding to the pool never raises ownership, and leaves the as-converted fraction.
    larger = after(_capital_event("pool", "2026-06-30", "pool_change", None, poolAfter=pool + more))
    assert larger["fullyDiluted"]["ownership"] <= before["fullyDiluted"]["ownership"]
    assert larger["asConverted"] == before["asConverted"]
    # A grant from the pool leaves fully diluted unchanged.
    shares = pool * thousandths // 1000
    granted = after(
        _capital_event("grant", "2026-06-30", "option_grant", "options", shares=Fraction(shares))
    )
    assert granted["fullyDiluted"]["total"] == before["fullyDiluted"]["total"]
    assert granted["asConverted"]["total"] == before["asConverted"]["total"]
    assert granted["pool"] == pool - shares


@settings(max_examples=60, deadline=None)
@given(_stacks(), _FACTORS, _FACTORS)
def test_a_split_of_common_its_options_and_the_pool_leaves_both_fractions(
    stack: dict[str, Any], split_from: Fraction, split_to: Fraction
) -> None:
    before = securities.ownership_on_date(stack)
    ours = {row["classId"]: row["ours"] for row in before["classes"]}
    by = {"splitFrom": split_from, "splitTo": split_to}
    events = [
        _capital_event("split-common", "2026-06-30", "split", "common", **by),
        _capital_event("split-options", "2026-06-30", "split", "options", **by),
        _capital_event(
            "pool",
            "2026-06-30",
            "pool_change",
            None,
            poolAfter=before["pool"] * split_to / split_from,
        ),
    ]
    assert securities.split_findings({"classes": stack["classes"], "events": events}) == []
    # A split of options with no split of the class they are over is a finding of its own, and a
    # split of common alone names the options over it.
    alone = securities.split_findings({"classes": stack["classes"], "events": events[:1]})
    assert [(row["code"], row["classId"], row["eventKey"]) for row in alone] == [
        ("split_without_companion", "options", "split-common")
    ]
    # Our own split is one of our movements: the holding is a sum, never restated.
    split_movements = [
        _movement(
            f"split-{class_id}",
            "2026-06-30",
            "split",
            class_id,
            ours[class_id] * split_to / split_from - ours[class_id],
            Fraction(0),
        )
        for class_id in ("common", "options")
        if ours[class_id] != 0 and split_from != split_to
    ]
    after = securities.ownership_on_date(
        {**stack, "events": events, "movements": [*stack["movements"], *split_movements]}
    )
    assert after["findings"] == []
    assert after["asConverted"]["ownership"] == before["asConverted"]["ownership"]
    assert after["fullyDiluted"]["ownership"] == before["fullyDiluted"]["ownership"]


_PURCHASES = st.lists(
    st.tuples(st.integers(1, 100_000), cents(1, 5_000_000), _DAYS), min_size=1, max_size=5
)


def _cost(
    rows: list[tuple[int, Decimal, str]],
    more: list[dict[str, Any]] | None = None,
    events: list[dict[str, Any]] | None = None,
) -> dict[str, Any]:
    return securities.cost_per_share(
        {
            "asOf": _AS_OF,
            "classId": "series",
            "movements": [
                *(
                    _movement(
                        f"buy-{n}", when, "purchase", "series", Fraction(shares), Fraction(cost)
                    )
                    for n, (shares, cost, when) in enumerate(rows)
                ),
                *(more or []),
            ],
            "events": events or [],
            "vehicleInterests": [],
            "valuePerShare": {"value": "10", "reason": None},
        }
    )


@settings(max_examples=60, deadline=None)
@given(_PURCHASES, st.integers(1, 50_000), _FACTORS, _FACTORS)
def test_an_average_cost_times_the_shares_held_is_the_cost_through_dividends_and_splits(
    rows: list[tuple[int, Decimal, str]], paid: int, split_from: Fraction, split_to: Fraction
) -> None:
    before = _cost(rows)
    assert before["averageCost"] * before["held"] == before["cost"]
    assert before["cost"] == sum((Fraction(cost) for _, cost, _ in rows), Fraction(0))
    assert before["valueToCost"] * before["averageCost"] == 10
    # Shares paid as a dividend cost nothing, so they never raise the average.
    with_dividend = _cost(
        rows, [_movement("pik", _AS_OF, "pik_shares", "series", Fraction(paid), Fraction(0))]
    )
    assert with_dividend["averageCost"] <= before["averageCost"]
    assert with_dividend["cost"] == before["cost"]
    # A split leaves the cost and divides the price of every purchase before it.
    grown = before["held"] * split_to / split_from - before["held"]
    after = _cost(
        rows,
        [_movement("split", _AS_OF, "split", "series", grown, Fraction(0))] if grown else [],
        [
            _capital_event(
                "split", _AS_OF, "split", "series", splitFrom=split_from, splitTo=split_to
            )
        ],
    )
    assert (after["cost"], after["reason"]) == (before["cost"], None)
    assert after["averageCost"] == before["averageCost"] * split_from / split_to
    for was, now in zip(before["purchases"], after["purchases"], strict=True):
        assert now["pricePaid"] == was["pricePaid"]
        assert now["restatedPrice"] == was["pricePaid"] * split_from / split_to
        assert now["restatedShares"] == was["shares"] * split_to / split_from
    # A purchase that was sold in full holds nothing, and nothing is averaged.
    sold = _cost(
        rows,
        [_movement("sale", _AS_OF, "sale", "series", -before["held"], -before["cost"])],
    )
    assert (sold["reason"], sold["averageCost"], sold["valueToCost"]) == (
        securities.NO_SHARES_HELD,
        None,
        None,
    )


@settings(max_examples=40, deadline=None)
@given(_FACTORS, _FACTORS)
def test_a_split_and_its_inverse_give_the_terms_back(
    split_from: Fraction, split_to: Fraction
) -> None:
    def splits(class_id: str) -> list[dict[str, Any]]:
        return [
            _capital_event(
                "split", "2026-03-31", "split", class_id, splitFrom=split_from, splitTo=split_to
            ),
            _capital_event(
                "back", "2026-06-30", "split", class_id, splitFrom=split_to, splitTo=split_from
            ),
        ]

    versions = [
        {"effectiveFrom": "2024-01-31", "originalIssuePrice": "25.00", "conversionPrice": "12.50"},
        {"effectiveFrom": "2026-08-31", "originalIssuePrice": "7.00", "conversionPrice": "3.00"},
    ]
    answer = securities.restated_for_splits(
        {
            "asOf": _AS_OF,
            "versions": versions,
            "events": splits("series"),
            "underlyingEvents": splits("common"),
        }
    )
    assert [version["originalIssuePrice"] for version in answer["versions"]] == [25, 7]
    assert [version["conversionPrice"] for version in answer["versions"]] == [Fraction("12.5"), 3]
    # One split alone restates what was stated before it, and leaves what was stated after it.
    once = securities.restated_for_splits(
        {
            "asOf": _AS_OF,
            "versions": versions,
            "events": splits("series")[:1],
            "underlyingEvents": splits("common")[:1],
        }
    )
    by = split_from / split_to
    assert [version["originalIssuePrice"] for version in once["versions"]] == [25 * by, 7]
    assert [version["conversionPrice"] for version in once["versions"]] == [
        Fraction("12.5") * by,
        3,
    ]


# ---- The waterfall at one company value (docs/08 rule 15.7) ----

_NO_PART, _FULL_PART, _CAPPED_PART = (
    securities.NO_PARTICIPATION,
    securities.FULL_PARTICIPATION,
    securities.CAPPED_PARTICIPATION,
)
_CENTS = st.integers(0, 9_000).map(lambda n: Fraction(n, 100))
# Ratios no decimal holds among them: the twin shares by the exact fraction.
_RATIOS = st.sampled_from(
    [Fraction(1), Fraction(2), Fraction(1, 2), Fraction(3, 2), Fraction(4, 3), Fraction(10, 7)]
)


def _prepared(class_id: str, role: str, units: int, ours: int, **more: Any) -> dict[str, Any]:
    return {
        "classId": class_id,
        "securityType": None,
        "role": role,
        "units": Fraction(units),
        "ours": Fraction(units * ours, 1000),
        "rank": None,
        "claim": None,
        "participation": None,
        "capBasis": None,
        "cap": None,
        "ratio": None,
        "convertible": False,
        "kept": None,
        "strike": None,
        **more,
    }


@st.composite
def _waterfalls(draw: st.DrawFn) -> list[dict[str, Any]]:
    """Common shares, up to five claims of every kind and up to two classes over a threshold."""
    part = st.integers(0, 1000)
    classes = [
        _prepared("common", securities.RESIDUAL, draw(st.integers(1, 3_000_000)), draw(part))
    ]
    for n in range(draw(st.integers(0, 5))):
        participation = draw(st.sampled_from([_NO_PART, _FULL_PART, _CAPPED_PART]))
        capped = participation == _CAPPED_PART
        convertible = draw(st.booleans())
        # Most classes keep nothing when they convert; some keep more than their whole claim.
        kept = draw(st.one_of(st.just(Fraction(0)), st.just(Fraction(0)), _CENTS))
        classes.append(
            _prepared(
                f"p{n}",
                securities.CLAIM,
                draw(st.integers(1, 800_000)),
                draw(part),
                rank=draw(st.integers(1, 3)),
                claim=draw(_CENTS.map(lambda owed: owed / 2)),
                participation=participation,
                capBasis=draw(st.sampled_from(securities._CAP_BASES)) if capped else None,
                cap=draw(_CENTS) if capped else None,
                ratio=draw(_RATIOS) if convertible or participation != _NO_PART else None,
                convertible=convertible,
                kept=kept if convertible else None,
            )
        )
    for n in range(draw(st.integers(0, 2))):
        classes.append(
            _prepared(
                f"o{n}",
                securities.THRESHOLD,
                draw(st.integers(1, 400_000)),
                draw(part),
                strike=draw(_CENTS.map(lambda strike: strike / 2)),
            )
        )
    return classes


def _owed(classes: list[dict[str, Any]]) -> Fraction:
    """What a stack claims when nothing has converted."""
    return sum((cls["units"] * (cls["claim"] or 0) for cls in classes), Fraction(0))


@st.composite
def _valued(draw: st.DrawFn) -> tuple[list[dict[str, Any]], Fraction]:
    """A stack and a company value: any amount, or a part or a multiple of what it claims."""
    classes = draw(_waterfalls())
    value = draw(
        st.one_of(
            st.integers(0, 9_000_000_000).map(lambda n: Fraction(n, 100)),
            st.integers(0, 4000).map(lambda n: _owed(classes) * n / 1000),
        )
    )
    return classes, value


def _fall(classes: list[dict[str, Any]], value: Fraction) -> dict[str, Any]:
    return securities.allocate_waterfall({"value": value, "classes": classes})


def _paid(answer: dict[str, Any]) -> dict[str, Fraction]:
    return {row["classId"]: row["payout"] for row in answer["classes"]}


def _decided(classes: list[dict[str, Any]], chosen: set[str]) -> list[dict[str, Any]]:
    """The stack with every conversion decided: a class in the set is the claim it keeps sharing
    in full, which is what a converted class is to an allocation, and no class may convert."""
    decided = []
    for cls in classes:
        if cls["role"] != securities.CLAIM:
            decided.append(cls)
        elif cls["classId"] in chosen:
            converted = {"claim": cls["kept"] or Fraction(0), "participation": _FULL_PART}
            decided.append(
                {**cls, **converted, "capBasis": None, "cap": None, "convertible": False}
            )
        else:
            decided.append({**cls, "convertible": False, "kept": None})
    return decided


def _stable(classes: list[dict[str, Any]], value: Fraction, chosen: set[str]) -> bool:
    """Whether no class that can convert is paid more by switching alone."""
    base = _paid(_fall(_decided(classes, chosen), value))
    return all(
        _paid(_fall(_decided(classes, chosen ^ {cls["classId"]}), value))[cls["classId"]]
        <= base[cls["classId"]]
        for cls in classes
        if cls["convertible"]
    )


@settings(max_examples=200, deadline=None)
@given(_valued(), st.integers(0, 5_000_000_000))
def test_a_waterfall_pays_every_dollar_and_no_class_less_at_a_higher_value(
    stack: tuple[list[dict[str, Any]], Fraction], more: int
) -> None:
    classes, value = stack
    answer = _fall(classes, value)
    rows = answer["classes"]
    # (1) Every dollar of the value is paid out, and ours is our part of each class.
    assert answer["reason"] is None
    assert sum(_paid(answer).values()) == value
    assert sum(row["claimPaid"] for row in rows) + answer["residual"] == value
    assert answer["ourPayout"] == sum(row["payout"] * row["ours"] / row["units"] for row in rows)
    # (2) No class is paid less at a higher value, and the price never falls.
    higher = _fall(classes, value + Fraction(more, 100))
    before = _paid(answer)
    assert all(payout >= before[class_id] for class_id, payout in _paid(higher).items())
    assert higher["price"] >= answer["price"]
    # (8) A unit over a threshold takes the price above it, and a common share the price.
    for row in rows:
        if row["role"] == securities.RESIDUAL:
            assert row["perUnit"] == answer["price"]
        if row["role"] == securities.THRESHOLD:
            assert row["perUnit"] == max(answer["price"] - row["strike"], 0)
            assert row["claimPaid"] == 0
    # (9) A value of nothing pays nothing, and converts only what is converted at every value.
    nothing = _fall(classes, Fraction(0))
    assert nothing["price"] == 0 and nothing["ourPayout"] == 0
    assert all(row["payout"] == 0 for row in nothing["classes"])
    assert sorted(nothing["converted"]) == sorted(
        cls["classId"] for cls in classes if cls["convertible"] and cls["kept"] > cls["claim"]
    )


@settings(max_examples=200, deadline=None)
@given(_valued())
def test_no_class_gains_by_switching_alone_and_every_equilibrium_pays_what_the_rule_pays(
    stack: tuple[list[dict[str, Any]], Fraction],
) -> None:
    classes, value = stack
    answer = _fall(classes, value)
    rule = _paid(answer)
    chosen = set(answer["converted"])
    # (3) The conversions the rule finds are an allocation nobody leaves alone.
    assert _paid(_fall(_decided(classes, chosen), value)) == rule
    assert all(row["converted"] == (row["classId"] in chosen) for row in answer["classes"])
    assert _stable(classes, value, chosen)
    # (4) Every equilibrium found by trying all choices pays exactly what the rule pays.
    choosers = [cls["classId"] for cls in classes if cls["convertible"]]
    assert len(choosers) <= 5
    for choice in range(2 ** len(choosers)):
        other = {class_id for n, class_id in enumerate(choosers) if choice >> n & 1}
        if _stable(classes, value, other):
            assert _paid(_fall(_decided(classes, other), value)) == rule


@settings(max_examples=200, deadline=None)
@given(_valued())
def test_caps_hold_and_a_rank_is_paid_in_proportion_once_every_senior_rank_is_whole(
    stack: tuple[list[dict[str, Any]], Fraction],
) -> None:
    classes, value = stack
    answer = _fall(classes, value)
    by_id = {cls["classId"]: cls for cls in classes}
    claims = []
    for row in answer["classes"]:
        cls = by_id[row["classId"]]
        if row["role"] != securities.CLAIM:
            continue
        # (5) A capped class that has not converted is never paid above its cap.
        if cls["participation"] == _CAPPED_PART and not row["converted"]:
            if cls["capBasis"] == securities.CAP_ON_TOTAL:
                # A cap below the claim leaves the claim: the class takes no part of the residual.
                assert row["perUnit"] <= max(cls["cap"], cls["claim"])
            else:
                assert row["shared"] <= cls["cap"] * row["units"]
        owed = row["units"] * (cls["kept"] if row["converted"] else cls["claim"])
        claims.append((row["rank"], row["claimPaid"], owed))
    for rank, paid, owed in claims:
        assert paid <= owed
        for other_rank, other_paid, other_owed in claims:
            if other_rank == rank:
                # (6) Side by side: each is paid the same part of what it claims.
                assert paid * other_owed == other_paid * owed
            elif other_rank < rank and paid > 0:
                # (7) No rank is paid before every senior rank is whole.
                assert other_paid == other_owed
    # The residual is shared only once every claim is whole.
    if answer["residual"] > 0:
        assert all(paid == owed for _, paid, owed in claims)


@settings(max_examples=200, deadline=None)
@given(_waterfalls(), st.integers(0, 2000))
def test_a_claim_total_is_its_units_times_its_claim_and_paid_whole_once_every_claim_can_be(
    classes: list[dict[str, Any]], more: int
) -> None:
    # (10) All the claims can come to: each class at its claim or, converted, at what it keeps.
    most = sum(
        (cls["units"] * max(cls["claim"] or 0, cls["kept"] or 0) for cls in classes), Fraction(0)
    )
    answer = _fall(classes, most * (1000 + more) / 1000)
    rows = {row["classId"]: row for row in answer["classes"]}
    for cls in classes:
        total = securities.claim_total(cls)
        if cls["role"] != securities.CLAIM:
            # A class that is no claim has no total.
            assert total is None
            continue
        assert total == cls["units"] * cls["claim"]
        if not rows[cls["classId"]]["converted"]:
            assert rows[cls["classId"]]["claimPaid"] == total


@settings(max_examples=200, deadline=None)
@given(
    st.integers(1, 3_000_000),
    st.lists(
        st.tuples(
            st.integers(1, 800_000),
            _CENTS.filter(lambda owed: owed > 0),
            _RATIOS,
            st.integers(1, 2),
        ),
        min_size=1,
        max_size=4,
    ),
    st.integers(0, 400_000),
    _CENTS,
    st.integers(0, 3),
)
def test_a_class_exactly_at_its_threshold_does_not_convert_and_nobody_is_paid_differently(
    shares: int,
    series: list[tuple[int, Fraction, Fraction, int]],
    options: int,
    strike: Fraction,
    at: int,
) -> None:
    classes = [_prepared("common", securities.RESIDUAL, shares, 0)]
    for n, (units, owed, ratio, rank) in enumerate(series):
        classes.append(
            _prepared(
                f"p{n}",
                securities.CLAIM,
                units,
                0,
                rank=rank,
                claim=owed,
                participation=_NO_PART,
                ratio=ratio,
                convertible=True,
                kept=Fraction(0),
            )
        )
    if options:
        classes.append(_prepared("options", securities.THRESHOLD, options, 0, strike=strike))
    rung = classes[1 + at % len(series)]
    threshold = rung["claim"] / rung["ratio"]
    # The value at which the price is exactly the threshold: the classes with a lower one have
    # converted and every other claim is whole.
    lower = [c for c in classes[1 : 1 + len(series)] if c["claim"] / c["ratio"] < threshold]
    whole = [c for c in classes[1 : 1 + len(series)] if c["claim"] / c["ratio"] >= threshold]
    tie = (
        sum((c["units"] * c["claim"] for c in whole), Fraction(0))
        + (shares + sum((c["units"] * c["ratio"] for c in lower), Fraction(0))) * threshold
        + options * max(threshold - strike, 0)
    )
    answer = _fall(classes, tie)
    assert answer["price"] == threshold
    assert sorted(answer["converted"]) == sorted(c["classId"] for c in lower)
    # Converting at the threshold changes nobody's payout.
    switched = _fall(_decided(classes, set(answer["converted"]) | {rung["classId"]}), tie)
    assert _paid(switched) == _paid(answer)
    # A cent above it the class converts, and every class with the same threshold beside it.
    above = _fall(classes, tie + Fraction(1, 100))
    assert rung["classId"] in above["converted"]
    assert above["price"] > threshold


# ---- The payoff curve and the mark (docs/08 rules 15.8 and 15.9) ----

_REACHES = st.sampled_from([Fraction(1, 2), Fraction(1, 10), Fraction(1), Fraction(5, 2)])
_HALF = Fraction(1, 2)


def _curve(classes: list[dict[str, Any]], reach: Fraction = _HALF) -> list[dict[str, Any]]:
    answer = securities.payoff_curve({"classes": classes, "reach": reach})
    assert answer["reason"] is None and answer["oursReason"] is None
    points: list[dict[str, Any]] = answer["points"]
    return points


def _by_class(point: dict[str, Any]) -> dict[str, Fraction]:
    return {row["classId"]: row["payout"] for row in point["classes"]}


@settings(max_examples=200, deadline=None)
@given(_waterfalls(), _REACHES)
def test_a_payoff_curve_lists_each_breakpoint_once_and_gives_back_the_waterfall_at_each(
    classes: list[dict[str, Any]], reach: Fraction
) -> None:
    points = _curve(classes, reach)
    # The breakpoints, each listed once, strictly increase from zero.
    values = [point["value"] for point in points]
    assert values[0] == 0 and points[0]["changes"][0]["code"] == securities.START
    assert all(low < high for low, high in pairwise(values))
    # One point past the last, the reach beyond it; a last breakpoint of zero is listed once.
    ends = [change["code"] for change in points[-1]["changes"]] == [securities.END]
    knots = points[:-1] if ends else points
    assert ends == (knots[-1]["value"] > 0)
    if ends:
        assert points[-1]["value"] == (1 + reach) * knots[-1]["value"]
    # The reach moves the end point alone.
    other = _curve(classes, Fraction(3))
    assert (other[:-1] if ends else other) == knots
    for point in points:
        # Rule 15.7 at each V(P) gives back P, the conversions and every payout.
        answer = _fall(classes, point["value"])
        assert answer["price"] == point["price"]
        assert _paid(answer) == _by_class(point)
        assert answer["ourPayout"] == point["ourPayout"]
        assert set(answer["converted"]) == {
            row["classId"] for row in point["classes"] if row["converted"]
        }
        assert sum(_by_class(point).values()) == point["value"]
    for low, high in pairwise(points):
        # Our curve never falls, and no class is paid less at a later point.
        assert high["ourPayout"] >= low["ourPayout"]
        before = _by_class(low)
        assert all(payout >= before[class_id] for class_id, payout in _by_class(high).items())


@settings(max_examples=150, deadline=None)
@given(_waterfalls(), _REACHES)
def test_every_payout_is_linear_between_two_points_of_a_payoff_curve(
    classes: list[dict[str, Any]], reach: Fraction
) -> None:
    points = _curve(classes, reach)
    for low, high in pairwise(points):
        # Exact at three points inside every segment.
        for quarters in (1, 2, 3):
            part = Fraction(quarters, 4)

            def drawn(start: Fraction, end: Fraction, part: Fraction = part) -> Fraction:
                return start + part * (end - start)

            answer = _fall(classes, drawn(low["value"], high["value"]))
            assert answer["price"] == drawn(low["price"], high["price"])
            assert answer["ourPayout"] == drawn(low["ourPayout"], high["ourPayout"])
            before, after = _by_class(low), _by_class(high)
            assert _paid(answer) == {
                class_id: drawn(before[class_id], after[class_id]) for class_id in before
            }


def _implied(classes: list[dict[str, Any]], mark: Fraction) -> dict[str, Any]:
    return securities.implied_company_value({"classes": classes, "mark": mark})


@st.composite
def _marked(draw: st.DrawFn) -> tuple[list[dict[str, Any]], Fraction]:
    """A stack with a mark, recorded to the cent as a Locked mark is: any amount, our payout at
    a company value, or our payout at one of the curve's own points, where a level begins."""
    classes = draw(_waterfalls())
    mark = draw(
        st.one_of(
            st.integers(0, 4_000_000_000).map(lambda n: Fraction(n, 100)),
            st.integers(0, 9_000_000_000).map(
                lambda n: cast(Fraction, _fall(classes, Fraction(n, 100))["ourPayout"])
            ),
            st.sampled_from([point["ourPayout"] for point in _curve(classes)]),
        )
    )
    return classes, sg.half_up(mark, 2)


@settings(max_examples=200, deadline=None)
@given(_marked(), st.integers(1, 999), st.integers(0, 500_000_000))
def test_our_payout_at_the_implied_value_is_the_mark_and_the_value_never_falls_as_the_mark_rises(
    stack: tuple[list[dict[str, Any]], Fraction], part: int, more: int
) -> None:
    classes, mark = stack
    answer = _implied(classes, mark)
    higher = _implied(classes, mark + Fraction(more, 100))
    value = answer["impliedValue"]
    if value is None:
        # No company value pays it: our payout past every breakpoint stays below the mark, and
        # a higher mark is above it too.
        assert answer["reason"] == securities.MARK_ABOVE_PAYOFF
        assert _fall(classes, Fraction(10**15))["ourPayout"] < mark
        assert higher["impliedValue"] is None
        return
    assert answer["reason"] is None
    paid = _fall(classes, value)["ourPayout"]
    if answer["upperEnd"] is None and not answer["endless"]:
        # One value: exact on its segment.
        assert paid == mark
    else:
        # A level stretch: the level is the mark at the cent, from one end to the other.
        assert sg.half_up(paid, 2) == mark
        far = value + 10**15 if answer["endless"] else answer["upperEnd"]
        assert far > value and _fall(classes, far)["ourPayout"] == paid
    # The lowest such value: any value below it pays our holding less.
    if value > 0:
        assert _fall(classes, value * part / 1000)["ourPayout"] < paid
    # The implied value never falls as the mark, recorded to the cent, rises.
    if higher["impliedValue"] is not None:
        assert higher["impliedValue"] >= value


@settings(max_examples=150, deadline=None)
@given(_waterfalls())
def test_a_mark_that_is_the_cent_of_a_level_of_our_curve_is_read_on_a_level_stretch(
    classes: list[dict[str, Any]],
) -> None:
    # The stack as drawn, and the same stack with our holding in one class with a claim alone, a
    # seventh of the class: its whole claim is then a level of our curve that no cent holds.
    alone = [
        [
            {**cls, "ours": cls["units"] / 7 if cls["classId"] == held["classId"] else Fraction(0)}
            for cls in classes
        ]
        for held in classes
        if held["role"] == securities.CLAIM
    ]
    for stack in [classes, *alone]:
        for low, high in pairwise(_curve(stack)):
            if high["ourPayout"] != low["ourPayout"]:
                continue
            level = low["ourPayout"]
            if sg.half_up(level, 2) == 0:
                # A mark of zero is read at a company value of zero (below), not on a level.
                continue
            answer = _implied(stack, sg.half_up(level, 2))
            assert answer["reason"] is None
            assert answer["upperEnd"] is not None or answer["endless"]
            assert answer["impliedValue"] <= low["value"]
            paid = _fall(stack, answer["impliedValue"])["ourPayout"]
            assert sg.half_up(paid, 2) == sg.half_up(level, 2)
    # A mark of zero is paid at a company value of zero, and a holding of nothing by any value.
    assert _implied(classes, Fraction(0))["impliedValue"] == 0
    none = [{**cls, "ours": Fraction(0)} for cls in classes]
    assert _implied(none, Fraction(0)) == {
        "impliedValue": Fraction(0),
        "upperEnd": None,
        "endless": True,
        "reason": None,
    }
    assert _implied(none, Fraction(1, 100))["reason"] == securities.MARK_ABOVE_PAYOFF


# ---- A sale recorded by a person (docs/08 section 27) ----


@st.composite
def sales(draw: st.DrawFn) -> dict[str, Any]:
    """A position bought long before its sale, with money around the day and a value before it."""
    sold = date(2025, 5, 12)
    paid = draw(cents(1_000_000, 40_000_000))
    around = draw(st.lists(st.tuples(st.integers(-60, 200), cents(1, 9_000_000)), max_size=3))
    price = draw(st.one_of(st.none(), cents(0, 60_000_000)))
    return {
        "soldOn": sold.isoformat(),
        "flows": [
            {"date": "2020-02-03", "kind": "contribution", "amount": str(-paid)},
            *(
                {
                    "date": (sold + timedelta(days=days)).isoformat(),
                    "kind": "distribution",
                    "amount": str(size),
                }
                for days, size in around
            ),
        ],
        "marks": [
            {
                "periodEnd": "2025-03-31",
                "state": "Locked",
                "fairValue": str(draw(cents(0, 40_000_000))),
            }
        ],
        "statements": [],
        "received": None
        if price is None
        else {
            "date": (sold + timedelta(days=draw(st.integers(0, 60)))).isoformat(),
            "amount": str(price),
        },
        "toCome": str(draw(st.one_of(st.just(Decimal("0.00")), cents(1, 9_000_000)))),
    }


@given(sales(), st.integers(0, 400))
def test_the_value_kept_for_a_sale_is_what_the_buyer_owes_on_every_day_after_it(
    asked: dict[str, Any], days: int
) -> None:
    answer = sale.sale_of_all(asked)
    flows = [
        *asked["flows"],
        *([] if asked["received"] is None else [{**asked["received"], "kind": "distribution"}]),
    ]
    kept = (
        []
        if answer["value"] is None
        else [
            {
                "periodEnd": asked["soldOn"],
                "state": "Locked",
                "fairValue": str(answer["value"]),
            }
        ]
    )
    day = (date.fromisoformat(asked["soldOn"]) + timedelta(days=days)).isoformat()
    worth = on_date.position_on_date(
        {
            "flows": flows,
            "marks": [*asked["marks"], *kept],
            "statements": [],
            "asOf": day,
            "exitDate": asked["soldOn"],
        }
    )
    paid_later = sum((Fraction(f["amount"]) for f in flows if f["date"] > day), Fraction(0))
    owed = Fraction(asked["toCome"]) + paid_later
    assert worth["nav"] == owed


@given(cents(0, 90_000_000), st.integers(1, 9_999), cents(0, 90_000_000), cents(0, 9_000_000))
def test_a_part_and_what_is_left_are_the_cost_that_was_held(
    held: Decimal, share: int, received: Decimal, to_come: Decimal
) -> None:
    asked = {
        "costHeld": str(held),
        "shareSold": str(Decimal(share) / Decimal(10_000)),
        "received": str(received),
        "toCome": str(to_come),
    }
    offered = sale.part_sold({**asked, "costSold": "0"})["costOffered"]
    taken = sale.part_sold({**asked, "costSold": str(offered)})
    assert Fraction(taken["costLeft"]) + Fraction(offered) == Fraction(held)
    assert Fraction(taken["gain"]) + Fraction(offered) == Fraction(received) + Fraction(to_come)
    together = sale.parts_sold_together([{**asked, "costSold": str(offered)}] * 2)
    assert together["gain"] == 2 * taken["gain"] and together["multiple"] == taken["multiple"]


# ---- Our part of what a fund holds (docs/08 rule 27.3) ----


@given(
    st.lists(cents(1, 90_000_000), min_size=1, max_size=4),
    cents(0, 3_000_000_000),
    st.lists(cents(0, 900_000_000), min_size=1, max_size=5),
)
def test_our_parts_of_a_funds_companies_are_our_part_of_all_of_them(
    ours: list[Decimal], others: Decimal, values: list[Decimal]
) -> None:
    def part(value: Decimal, commitments: list[Decimal] = ours) -> Fraction:
        answer = through_fund.part_through_fund(
            {
                "commitments": [{"amount": str(c), "currency": "USD"} for c in commitments],
                "finalSize": str(sum(ours, others)),
                "currency": "USD",
                "stated": {"asOf": "2025-12-31", "value": str(value), "cost": None},
                "fundStatedOn": "2025-12-31",
            }
        )
        assert answer["reason"] is None
        return Fraction(answer["value"])

    everything = sum(values, Decimal("0.00"))
    whole = part(everything)
    assert 0 <= whole <= Fraction(everything)
    # Each part is rounded once, in the tenth place, so several of them can be apart by as many.
    loose = Fraction(1, 10**9)
    assert abs(sum((part(value) for value in values), Fraction(0)) - whole) <= loose
    assert abs(sum((part(everything, [one]) for one in ours), Fraction(0)) - whole) <= loose


# ---- docs/08 27.4: what a vehicle has left to invest ----

_money = cents(0, 90_000_000)
_paid_or_back = st.lists(
    st.builds(
        lambda days, kind, amount: {
            "date": (date(2024, 1, 1) + timedelta(days=days)).isoformat(),
            "kind": kind,
            "amount": f"-{amount}" if kind in ("contribution", "fee") else str(amount),
        },
        days=st.integers(0, 700),
        kind=st.sampled_from(["contribution", "contribution", "recallable", "distribution", "fee"]),
        amount=_money,
    ),
    max_size=8,
)


def _held(flows: list[dict[str, str]], got: Decimal | None, called: str = "0.00") -> dict[str, Any]:
    return {
        "paid": {"by": "payments", "flows": flows},
        "committed": None if got is None else str(got),
        "open": None,
        "atCost": None,
        "called": called,
        "isSold": False,
    }


@given(_paid_or_back, st.none() | _money, _money, _money)
def test_money_that_came_back_and_was_called_again_is_taken_once(
    flows: list[dict[str, str]], got: Decimal | None, amount: Decimal, more: Decimal
) -> None:
    before = capital.investment_takes(_held(flows, got))
    back = [*flows, {"date": "2026-01-31", "kind": "recallable", "amount": str(amount)}]
    again = [*back, {"date": "2026-02-28", "kind": "contribution", "amount": f"-{amount}"}]
    assert capital.investment_takes(_held(back, got))["takes"] == before["takes"]
    assert capital.investment_takes(_held(again, got))["takes"] == before["takes"]
    # What is called on top of what is still promised is the only thing that takes more.
    asked = capital.investment_takes(_held(back, got, str(more)))
    promised = Fraction(capital.investment_takes(_held(back, got))["promised"])
    beyond = max(Fraction(more) - promised, Fraction(0))
    assert Fraction(asked["takes"]) == Fraction(before["takes"]) + beyond


@given(_paid_or_back, st.none() | _money, st.none() | _money, _money)
def test_a_call_that_is_paid_moves_from_one_line_to_another(
    flows: list[dict[str, str]], got: Decimal | None, still: Decimal | None, called: Decimal
) -> None:
    asked = {**_held(flows, got, str(called)), "open": None if still is None else str(still)}
    before = capital.investment_takes(asked)
    paid = [*flows, {"date": "2026-01-31", "kind": "contribution", "amount": f"-{called}"}]
    rest = None if still is None else str(still - called)
    after = capital.investment_takes({**_held(paid, got), "open": rest})
    assert after["takes"] == before["takes"]
    assert Fraction(after["paidIn"]) == Fraction(before["paidIn"]) + Fraction(called)


@given(
    st.lists(_money, min_size=1, max_size=3),
    st.lists(st.tuples(_paid_or_back, st.none() | _money), max_size=3),
    st.lists(st.tuples(_money, st.none() | _paid_or_back), max_size=3),
    st.lists(_money, max_size=2),
    st.none() | _money,
)
def test_what_is_left_and_what_is_taken_come_to_what_the_clients_committed(
    clients: list[Decimal],
    investments: list[tuple[list[dict[str, str]], Decimal | None]],
    funds: list[tuple[Decimal, list[dict[str, str]] | None]],
    deals: list[Decimal],
    reserve: Decimal | None,
) -> None:
    answer = capital.capital_left(
        {
            "asOf": "2026-06-30",
            "clients": [{"amount": str(c), "date": "2023-12-31", "share": None} for c in clients],
            "investments": [_held(flows, got) for flows, got in investments],
            "commitments": [
                {
                    "amount": str(amount),
                    "paid": None if flows is None else {"by": "payments", "flows": flows},
                    "unfunded": None,
                    "isSold": False,
                }
                for amount, flows in funds
            ],
            "deals": [str(deal) for deal in deals],
            "reserve": None if reserve is None else str(reserve),
        }
    )
    whole = Fraction(sum(clients, Decimal(0)))
    assert Fraction(answer["left"]) + Fraction(answer["taken"]) == whole
    # One nobody knows the payments of counts whole, and stands apart from what is still to be paid.
    whole_ones = sum((amount for amount, flows in funds if flows is None), Decimal(0))
    assert Fraction(answer["countedWhole"]) == Fraction(whole_ones)
    parts = ("paidIn", "fees", "promised", "countedWhole", "deals")
    taken = sum((Fraction(answer[part]) for part in parts), Fraction(reserve or 0))
    assert Fraction(answer["taken"]) == taken - Fraction(answer["cameBack"])


# ---- docs/08 27.5: limits ----

_amounts = st.lists(cents(0, 20_000_000), max_size=3)
_part_of_all = st.integers(1, 10_000).map(lambda points: str(Decimal(points) / 10_000))


def _against(
    lines: list[list[Decimal]], unplaced: list[Decimal], base: Decimal, limit: str
) -> dict[str, dict[str, Any]]:
    answer = limits.against_limit(
        {
            "limit": limit,
            "nearAt": "0.9",
            "base": str(base),
            "lines": [
                {"key": f"line-{n}", "amounts": [str(amount) for amount in amounts]}
                for n, amounts in enumerate(lines)
            ],
            "unplaced": [str(amount) for amount in unplaced],
        }
    )
    return {"": answer} | {line["key"]: line for line in answer["lines"]}


@given(st.lists(_amounts, min_size=1, max_size=4), _amounts, cents(1, 90_000_000), _part_of_all)
def test_a_standing_against_a_limit_holds_wherever_the_amounts_without_a_place_belong(
    lines: list[list[Decimal]], unplaced: list[Decimal], base: Decimal, limit: str
) -> None:
    said = _against(lines, unplaced, base, limit)
    for n in range(len(lines)):
        placed = [[*line, *unplaced] if at == n else line for at, line in enumerate(lines)]
        key = f"line-{n}"
        least = _against(lines, [], base, limit)[key]["standing"]
        most = _against(placed, [], base, limit)[key]["standing"]
        line = said[key]
        assert line["reason"] == (None if least == most else "unplaced")
        assert line["standing"] == (None if least != most and least == "within" else least)


@given(st.lists(_amounts, min_size=1, max_size=4), cents(1, 90_000_000), _part_of_all)
def test_a_limit_is_over_only_above_what_it_allows(
    lines: list[list[Decimal]], base: Decimal, limit: str
) -> None:
    said = _against(lines, [], base, limit)
    allowed = Fraction(base) * Fraction(limit)
    worst = "within"
    for n, amounts in enumerate(lines):
        whole = Fraction(sum(amounts, Decimal(0)))
        line = said[f"line-{n}"]
        assert Fraction(line["room"]) + whole == allowed
        expected = "over" if whole > allowed else "near" if whole * 10 >= allowed * 9 else "within"
        assert line["standing"] == expected
        worst = max(worst, expected, key=["within", "near", "over"].index)
    assert said[""]["standing"] == worst
