"""Compares results produced by packages/calc (TypeScript) with this implementation.

Usage: python -m calc_check.cross_check <cases.json>
The cases file is written by `node packages/calc/dist/cross-check/generate.js`.
"""

from __future__ import annotations

import json
import sys
from decimal import Decimal, localcontext
from fractions import Fraction
from pathlib import Path
from typing import Any, cast

from calc_check import (
    CTX,
    capital,
    credit,
    fit,
    fund,
    limits,
    marks,
    multiples,
    pacing,
    pme,
    rollup,
    sale,
    securities,
)
from calc_check import attribution as attr
from calc_check import bridge as vc
from calc_check import on_date as od
from calc_check import suggestion as sg
from calc_check import through_fund as tf
from calc_check import underwriting as uw
from calc_check.irr import xirr


def _dec(v: str | None) -> Decimal | None:
    return None if v is None else Decimal(v)


def _agree(a: Decimal | None, b: Decimal | None, tol: Decimal) -> bool:
    if a is None or b is None:
        return a is None and b is None
    scale = max(Decimal(1), abs(a), abs(b))
    return abs(a - b) <= tol * scale


def check_case(case: dict[str, Any]) -> list[str]:
    kind = case["kind"]
    inp = case["input"]
    ts = case["result"]
    tol = Decimal(case["tolerance"])
    problems: list[str] = []
    if kind == "xirr":
        flows = [(f["date"], Decimal(f["amount"])) for f in inp["flows"]]
        r = xirr(flows)
        if r.reason != ts["reason"]:
            problems.append(f"reason {r.reason} vs ts {ts['reason']}")
        if not _agree(r.value, _dec(ts["value"]), tol):
            problems.append(f"irr {r.value} vs ts {ts['value']}")
    elif kind == "multiples":
        d, n, c = (Decimal(inp[k]) for k in ("distributions", "nav", "contributions"))
        for name, mine in (
            ("dpi", multiples.dpi(d, c)),
            ("rvpi", multiples.rvpi(n, c)),
            ("tvpi", multiples.tvpi(d, n, c)),
        ):
            if not _agree(mine, _dec(ts[name]), tol):
                problems.append(f"{name} {mine} vs ts {ts[name]}")
    elif kind == "value_change":
        change = multiples.value_change(Decimal(inp["current"]), Decimal(inp["prior"]))
        if not _agree(change, _dec(ts["value"]), tol):
            problems.append(f"valueChange {change} vs ts {ts['value']}")
    elif kind == "ytm":
        value, _irr, _flows, par = credit.yield_to_maturity(
            inp["asOf"],
            Decimal(inp["fairValue"]),
            Decimal(inp["par"]),
            Decimal(inp["cashCoupon"]),
            Decimal(inp["pikCoupon"]),
            inp["maturity"],
            inp["frequency"],
        )
        if not _agree(value, _dec(ts["value"]), tol):
            problems.append(f"ytm {value} vs ts {ts['value']}")
        if not _agree(par, _dec(ts["parAtMaturity"]), tol):
            problems.append(f"par {par} vs ts {ts['parAtMaturity']}")
    elif kind == "attribution":
        parts = attr.attribution(
            {k: Decimal(v) for k, v in inp["entry"].items()},
            {k: Decimal(v) for k, v in inp["current"].items()},
        )
        if (parts is None) != (ts["total"] is None):
            problems.append("null mismatch")
        elif parts is not None:
            for key in (
                "revenueGrowth",
                "marginChange",
                "multipleChange",
                "netDebtChange",
                "total",
            ):
                if not _agree(parts[key], _dec(ts[key]), tol):
                    problems.append(f"{key} {parts[key]} vs ts {ts[key]}")
    elif kind == "pme":
        flows = [(f["date"], Decimal(f["amount"])) for f in inp["flows"]]
        index = [(p["date"], Decimal(p["level"])) for p in inp["index"]]
        ks = pme.ks_pme(flows, Decimal(inp["nav"]), inp["navDate"], index)
        alpha, _ = pme.direct_alpha(flows, Decimal(inp["nav"]), inp["navDate"], index)
        if not _agree(ks, _dec(ts["ksPme"]), tol):
            problems.append(f"ksPme {ks} vs ts {ts['ksPme']}")
        if not _agree(alpha, _dec(ts["directAlpha"]), tol):
            problems.append(f"directAlpha {alpha} vs ts {ts['directAlpha']}")
    elif kind == "bridge":
        problems.extend(_check_bridge(inp, ts, tol))
    elif kind == "since_entry":
        measures = vc.since_entry(_figures(inp["entry"]), _figures(inp["current"]))
        for key, theirs in ts.items():
            if not _agree(measures[key], _dec(theirs), tol):
                problems.append(f"{key} {measures[key]} vs ts {theirs}")
    elif kind == "bands":
        edges = [Decimal(e) for e in inp["edges"]]
        if vc.band_labels(edges) != ts["labels"]:
            problems.append(f"labels {vc.band_labels(edges)} vs ts {ts['labels']}")
        indexes = [vc.band_index(Decimal(v), edges) for v in inp["values"]]
        if indexes != ts["indexes"]:
            problems.append(f"indexes {indexes} vs ts {ts['indexes']}")
        average = vc.weighted_average(
            [(Decimal(i["weight"]), Decimal(i["value"])) for i in inp["weighted"]]
        )
        if not _agree(average, _dec(ts["weightedAverage"]), tol):
            problems.append(f"weightedAverage {average} vs ts {ts['weightedAverage']}")
    elif kind == "rollup":
        bands = {
            name: rollup.cohort_bands(edges, vc.band_labels(edges))
            for name, edges in (
                ("byEntryMultiple", [Decimal(e) for e in inp["edges"]["multiple"]]),
                ("byEntryLeverage", [Decimal(e) for e in inp["edges"]["leverage"]]),
            )
        }
        rolled = rollup.rollup(inp["positions"], bands)
        problems.extend(rollup.differences(rolled, ts, tol))
        # The parts as they travel are the gain exactly: no tolerance (docs/08 section 8).
        book = ts["portfolio"]
        if book["gainByDriver"] is not None:
            summed = sum((Fraction(book["gainByDriver"][k]) for k in rollup.PARTS), Fraction(0))
            if summed != Fraction(book["gain"]):
                problems.append("ts portfolio parts do not sum to the gain")
    elif kind == "fit":
        scores = fit.deal_fit(inp["inputs"], inp["thresholds"])
        for key in fit.MEASURES:
            if not _agree(scores[key], _dec(ts["scores"][key]), tol):
                problems.append(f"{key} {scores[key]} vs ts {ts['scores'][key]}")
        typical = fit.median([Decimal(v) for v in inp["positions"]])
        if not _agree(typical, _dec(ts["median"]), tol):
            problems.append(f"median {typical} vs ts {ts['median']}")
    elif kind == "plan":
        plan_rows = uw.plan_metrics(inp["points"], inp["quarter"], inp["onPlanTolerance"])
        problems.extend(uw.differences(plan_rows, ts["metrics"], "metrics"))
        if uw.headline(plan_rows) != ts["headline"]:
            problems.append(f"headline {uw.headline(plan_rows)} vs ts {ts['headline']}")
    elif kind == "underwriting":
        answer = uw.comparison(inp["case"], inp["inputs"], inp["tolerances"])
        problems.extend(uw.differences(answer, ts, "comparison"))
    elif kind == "statement_mark":
        settings = inp["settings"]
        edge = sg.tie_tolerance(inp["units"], settings)
        problems.extend(uw.differences(sg.travels(edge), ts["tieToleranceUsd"], "tie tolerance"))
        mark = sg.statement_mark(
            inp["lines"], inp["record"], str(edge), settings["contributionsTolerancePct"]
        )
        problems.extend(uw.differences(mark, ts["mark"], "mark"))
    elif kind == "report_mark":
        # A report with an enterprise value for the new quarter is rule 12.2; one without, 12.3.
        rule = sg.held_multiple_mark if inp["current"]["ev"] is None else sg.stake_mark
        problems.extend(uw.differences(rule(inp), ts, "mark"))
    elif kind == "mark_comparison":
        flag = inp["varianceFlag"]
        compared = sg.mark_comparison(inp["comparison"], flag)
        problems.extend(uw.differences(compared, ts["comparison"], "comparison"))
        crossed = sg.cross_check(inp["other"], inp["comparison"]["suggested"], flag)
        problems.extend(uw.differences(crossed, ts["crossCheck"], "crossCheck"))
    elif kind == "reference_marks":
        standing = marks.reference_answer(
            inp["marks"], inp["flows"], inp["quarterEnd"], inp["toleranceDays"]
        )
        problems.extend(uw.differences(standing, ts["answer"], "reference"))
        before = marks.previous_quarter_end(inp["quarterEnd"])
        problems.extend(uw.differences(before, ts["previousQuarterEnd"], "previousQuarterEnd"))
        apart = marks.quarters_between(inp["from"], inp["quarterEnd"])
        problems.extend(uw.differences(apart, ts["quartersFrom"], "quartersFrom"))
    elif kind == "distribution_parts":
        booked = fund.distribution_parts(inp["noticeAmount"], inp["fundedAmount"], inp["parts"])
        problems.extend(uw.differences(booked, ts, "flows"))
    elif kind == "position_on_date":
        problems.extend(uw.differences(od.answers(inp), ts, "on date"))
    elif kind == "stated_totals":
        problems.extend(uw.differences(fund.stated_answers(inp), ts, "stated"))
    elif kind == "after_a_sale":
        problems.extend(uw.differences(fund.after_a_sale_answers(inp), ts, "after a sale"))
    elif kind == "fund_account":
        # The IRR travels at ten places like every other figure and is compared to the last one.
        problems.extend(uw.differences(fund.commitment_account(inp), ts["account"], "account"))
        earned = fund.income_yield(inp, inp["windowQuarters"], inp["toleranceDays"])
        problems.extend(uw.differences(earned, ts["incomeYield"], "incomeYield"))
    elif kind == "reported_beside":
        beside = fund.reported_beside_ours(inp["ours"], inp["reported"], inp["tolerance"])
        problems.extend(uw.differences(beside, ts, "beside"))
    elif kind == "account_checks":
        settings = inp["settings"]
        edge = sg.tie_tolerance(inp["units"], settings)
        problems.extend(uw.differences(sg.travels(edge), ts["tieToleranceUsd"], "tie tolerance"))
        checks = fund.account_checks(
            inp["statement"], inp["record"], str(edge), settings["contributionsTolerancePct"]
        )
        problems.extend(uw.differences(checks, ts["checks"], "checks"))
    elif kind == "fund_changes":
        moved = fund.reported_change(inp["current"], inp["prior"])
        problems.extend(uw.differences(moved, ts["change"], "change"))
        problems.extend(uw.differences(fund.net_value_change(inp["net"]), ts["net"], "net"))
    elif kind == "pacing":
        paced = pacing.pacing_by_vintage(inp["pacing"])
        problems.extend(uw.differences(paced, ts["pacing"], "pacing"))
        exposed = pacing.exposure_against_ranges(inp["lines"], inp["ranges"])
        problems.extend(uw.differences(exposed, ts["exposure"], "exposure"))
    elif kind == "sale":
        problems.extend(uw.differences(sale.sale_of_all(inp["sale"]), ts["sale"], "sale"))
        problems.extend(uw.differences(sale.cost_held_on(inp["held"]), ts["held"], "held"))
        sold = [sale.part_sold(part) for part in inp["parts"]]
        problems.extend(uw.differences(sold, ts["parts"], "parts"))
        together = sale.parts_sold_together(inp["parts"])
        problems.extend(uw.differences(together, ts["together"], "together"))
    elif kind == "through_fund":
        ours = [tf.part_through_fund(company) for company in inp["companies"]]
        problems.extend(uw.differences(ours, ts["companies"], "companies"))
    elif kind == "capital":
        ours = [capital.capital_left(vehicle) for vehicle in inp["vehicles"]]
        problems.extend(uw.differences(ours, ts["vehicles"], "vehicles"))
        held = [capital.investment_takes(row) for row in inp["vehicles"][0]["investments"]]
        problems.extend(uw.differences(held, ts["investments"], "investments"))
        funds = [capital.commitment_takes(row) for row in inp["vehicles"][0]["commitments"]]
        problems.extend(uw.differences(funds, ts["commitments"], "commitments"))
    elif kind == "limits":
        ours = [limits.against_limit(limit) for limit in inp["limits"]]
        problems.extend(uw.differences(ours, ts["limits"], "limits"))
        counts = [limits.investment_counts(row) for row in inp["investments"]]
        problems.extend(uw.differences(counts, ts["investments"], "investments"))
        whole = [limits.commitment_counts(row) for row in inp["commitments"]]
        problems.extend(uw.differences(whole, ts["commitments"], "commitments"))
    elif kind == "accrual":
        problems.extend(uw.differences(securities.accrual_case(inp), ts, "accrual"))
    elif kind == "pik_shares":
        problems.extend(uw.differences(securities.pik_case(inp), ts, "pik_shares"))
    elif kind == "anti_dilution":
        for name in ("conversion", "antiDilution"):
            converted = securities.conversion_case(inp[name])
            problems.extend(uw.differences(converted, ts[name], name))
    elif kind == "waterfall":
        for at, allocation in enumerate(inp["allocations"]):
            answered = securities.waterfall_case(allocation)
            problems.extend(uw.differences(answered, ts["allocations"][at], f"allocations[{at}]"))
        for at, row in enumerate(inp["claimTotals"]):
            answered = securities.waterfall_case(row)
            problems.extend(uw.differences(answered, ts["claimTotals"][at], f"claimTotals[{at}]"))
        on_date = securities.waterfall_case(inp["onDate"])
        problems.extend(uw.differences(on_date, ts["onDate"], "onDate"))
    elif kind == "payoff_and_mark":
        for name in ("curve", "curveOnDate"):
            problems.extend(uw.differences(securities.payoff_case(inp[name]), ts[name], name))
        for at, implied in enumerate(inp["implied"]):
            answered = securities.mark_case(implied)
            problems.extend(uw.differences(answered, ts["implied"][at], f"implied[{at}]"))
        problems.extend(uw.differences(securities.mark_case(inp["mark"]), ts["mark"], "mark"))
    else:
        problems.append(f"unknown kind {kind}")
    return problems


def _figures(raw: dict[str, str | None]) -> dict[str, Decimal | None]:
    return {k: _dec(v) for k, v in raw.items()}


DRIVERS = ("ebitdaGrowth", "multipleExpansion", "debtPaydown")


def _check_bridge(inp: dict[str, Any], ts: dict[str, Any], tol: Decimal) -> list[str]:
    """The EBITDA bridge and our gain split by it, part by part, and the exact sums."""
    problems: list[str] = []
    mine = vc.bridge(_figures(inp["entry"]), _figures(inp["current"]))
    theirs = ts["bridge"]
    if (mine is None) != (theirs is None):
        return ["bridge null mismatch"]
    if (ts["reason"] == "non_positive_ebitda") != (mine is None):
        problems.append(f"reason {ts['reason']} with bridge {mine}")
    gain = vc.total_gain(
        Decimal(inp["distributions"]), Decimal(inp["nav"]), Decimal(inp["invested"])
    )
    if not _agree(gain, _dec(ts["gain"]), tol):
        problems.append(f"gain {gain} vs ts {ts['gain']}")
    if mine is None:
        if ts["split"] is not None:
            problems.append("split without a bridge")
        return problems
    for key in (
        "equityAtEntry",
        "equityCurrent",
        *DRIVERS,
        "total",
        "revenueGrowth",
        "marginChange",
    ):
        if not _agree(cast(Decimal | None, mine[key]), _dec(theirs[key]), tol):
            problems.append(f"{key} {mine[key]} vs ts {theirs[key]}")
    with localcontext(CTX):
        if sum((Decimal(theirs[k]) for k in DRIVERS), Decimal(0)) != Decimal(theirs["total"]):
            problems.append("ts drivers do not sum to the total")
    my_shares = cast(dict[str, Decimal] | None, mine["shares"])
    if (my_shares is None) != (theirs["shares"] is None):
        problems.append("shares null mismatch")
    elif my_shares is not None:
        for key in DRIVERS:
            if not _agree(my_shares[key], _dec(theirs["shares"][key]), tol):
                problems.append(f"share {key} {my_shares[key]} vs ts {theirs['shares'][key]}")
    split = vc.gain_by_driver(
        gain,
        Decimal(inp["invested"]),
        cast(Decimal, mine["equityAtEntry"]),
        cast(Decimal, mine["ebitdaGrowth"]),
        cast(Decimal, mine["multipleExpansion"]),
        cast(Decimal, mine["debtPaydown"]),
        cast(Decimal | None, mine["revenueGrowth"]),
    )
    if isinstance(split, str):
        if ts["split"] is not None or ts["splitReason"] != split:
            problems.append(f"split reason {split} vs ts {ts['splitReason']} {ts['split']}")
        return problems
    if ts["split"] is None:
        return [*problems, f"split null mismatch (ts reason {ts['splitReason']})"]
    for key in ("stake", *DRIVERS, "other", "revenueGrowth", "marginChange"):
        if not _agree(split[key], _dec(ts["split"][key]), tol):
            problems.append(f"split {key} {split[key]} vs ts {ts['split'][key]}")
    # The four parts are the gain exactly, whatever the stake (docs/08 section 8).
    parts = sum((Fraction(ts["split"][k]) for k in (*DRIVERS, "other")), Fraction(0))
    if parts != Fraction(ts["gain"]):
        problems.append("ts split does not sum to the gain")
    return problems


def main(argv: list[str]) -> int:
    if len(argv) != 2:
        print("usage: python -m calc_check.cross_check <cases.json>")
        return 2
    data = cast(dict[str, Any], json.loads(Path(argv[1]).read_text()))
    cases = cast(list[dict[str, Any]], data["cases"])
    failures = 0
    by_kind: dict[str, int] = {}
    for case in cases:
        by_kind[case["kind"]] = by_kind.get(case["kind"], 0) + 1
        problems = check_case(case)
        if problems:
            failures += 1
            print(f"MISMATCH {case['kind']}#{case['id']}: {'; '.join(problems)}")
    summary = ", ".join(f"{k}={v}" for k, v in sorted(by_kind.items()))
    print(
        f"cross-check: {len(cases)} cases ({summary}), calc version {data['calcVersion']}, "
        f"seed {data['seed']}: {failures} mismatches"
    )
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
