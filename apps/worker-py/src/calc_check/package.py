"""A reporting package's lines and its QA rules (docs/08 section 7), worked out a second time.

The report engine (packages/report-engine) builds a package's snapshot from Locked marks and
approved flows and runs the release gate's rules over it. This is an implementation of its own,
on calendar dates and Decimal, of the rules as docs/08 section 7 states them, so the engine's
golden file (fixture 51) is trusted only where two implementations agree on it. It reads what it
is given and returns what the rules answer; it checks a figure, never makes one for a page.
"""

from __future__ import annotations

import re
from datetime import date
from decimal import ROUND_HALF_UP, Decimal
from typing import Any

from calc_check.dates import add_months
from calc_check.irr import xirr
from calc_check.marks import aligned_quarter_end, is_quarter_end

STALE = "stale_valuation"
DECIMAL = re.compile(r"^-?\d+(?:\.\d+)?$")
ZERO = Decimal(0)
CENT = Decimal("0.01")
PLACES = Decimal("0.0000000001")


def _text(value: Decimal | None) -> str | None:
    """A figure as it travels: ten places, half up, no trailing zeros, never a negative zero."""
    if value is None:
        return None
    held = value.quantize(PLACES, rounding=ROUND_HALF_UP)
    if held == 0:
        return "0"
    out = format(held, "f")
    if "." in out:
        out = out.rstrip("0").rstrip(".")
    return out


def _quarter_end_containing(iso: str) -> str:
    d = date.fromisoformat(iso)
    month = ((d.month - 1) // 3) * 3 + 3
    ends = {3: 31, 6: 30, 9: 30, 12: 31}
    return date(d.year, month, ends[month]).isoformat()


def quarter_start(period_end: str) -> str:
    """The quarter end before the one a package's period ends on."""
    return _quarter_end_containing(add_months(period_end, -3))


def _mark_of(
    marks: list[dict[str, Any]], quarter_end: str, tolerance: int
) -> dict[str, Any] | None:
    """The latest dated mark that reports for a quarter end; the first listed on equal dates."""
    best: dict[str, Any] | None = None
    for mark in marks:
        if aligned_quarter_end(mark["periodEnd"], tolerance) != quarter_end:
            continue
        if best is None or mark["periodEnd"] > best["periodEnd"]:
            best = mark
    return best


def _flows(flows: list[dict[str, str]], after: str, on_or_before: str) -> list[dict[str, str]]:
    return [f for f in flows if after < f["date"] <= on_or_before]


def _sums(flows: list[dict[str, str]]) -> tuple[Decimal, Decimal]:
    """Paid in, and received (distributions, interest, principal, recallable), each by size."""
    paid = ZERO
    received = ZERO
    for flow in flows:
        size = abs(Decimal(flow["amount"]))
        if flow["kind"] == "contribution":
            paid += size
        elif flow["kind"] in ("distribution", "interest", "principal", "recallable"):
            received += size
    return paid, received


def line_of(position: dict[str, Any], period_end: str, tolerance: int) -> dict[str, Any]:
    start = quarter_start(period_end)
    entered = position["entryDate"] > start
    marks = position["marks"]
    start_mark = _mark_of(marks, start, tolerance)
    own = _mark_of(marks, period_end, tolerance)
    recorded = None if start_mark is None else Decimal(start_mark["nav"])
    begin = None if entered else recorded
    window_from = start if start_mark is None or entered else start_mark["periodEnd"]
    window_to = period_end if own is None else own["periodEnd"]
    in_quarter = _flows(position["flows"], window_from, window_to)
    paid, received = _sums(in_quarter)

    end: Decimal | None = None
    reports_for: str | None = None
    mark_date: str | None = None
    if own is not None:
        end, reports_for, mark_date = Decimal(own["nav"]), period_end, own["periodEnd"]
    elif position["exitDate"] is not None and position["exitDate"] <= period_end:
        end, reports_for = ZERO, period_end
    else:
        earlier = [m for m in marks if aligned_quarter_end(m["periodEnd"], tolerance) < period_end]
        if earlier:
            last = earlier[0]
            for m in earlier[1:]:
                if m["periodEnd"] > last["periodEnd"]:
                    last = m
            since_paid, since_received = _sums(
                _flows(position["flows"], last["periodEnd"], period_end)
            )
            end = Decimal(last["nav"]) + since_paid - since_received
            reports_for = aligned_quarter_end(last["periodEnd"], tolerance)
            mark_date = last["periodEnd"]

    base = ZERO if entered else begin
    gain = None if end is None or base is None else end - base - paid + received
    dates: list[str] = []
    if mark_date is not None:
        dates.append(mark_date)
    elif reports_for is not None:
        dates.append(reports_for)
    if start_mark is not None and not entered:
        dates.append(start_mark["periodEnd"])
    dates.extend(f["date"] for f in in_quarter)
    return {
        "ref": position["ref"],
        "enteredInPeriod": entered,
        "beginNav": _text(begin),
        "contributions": _text(paid),
        "distributions": _text(received),
        "gainLoss": _text(gain),
        "endNav": _text(end),
        "endNavPeriodEnd": reports_for,
        "endNavMarkDate": mark_date,
        "recordedQuarterStartNav": _text(recorded),
        "latestFigureDate": max(dates) if dates else None,
    }


def movers(lines: list[dict[str, Any]], count: int) -> list[str]:
    """Largest relative change of the NAV by size first, ties by position number."""
    sized: list[tuple[Decimal, str]] = []
    for line in lines:
        if line["enteredInPeriod"] or line["beginNav"] is None or line["endNav"] is None:
            continue
        if not DECIMAL.match(line["beginNav"]) or not DECIMAL.match(line["endNav"]):
            continue
        begin = Decimal(line["beginNav"])
        if begin == 0:
            continue
        sized.append((abs((Decimal(line["endNav"]) - begin) / begin), line["ref"]))
    sized.sort(key=lambda s: (-s[0], s[1]))
    return [ref for _size, ref in sized[: max(0, count)]]


def snapshot(request: dict[str, Any]) -> dict[str, Any]:
    """The lines, movers, footnotes and client lines of one package."""
    period_end = request["periodEnd"]
    if not is_quarter_end(period_end):
        raise ValueError(f"not a quarter end: {period_end}")
    start = quarter_start(period_end)
    tolerance = int(request["toleranceDays"])
    held = sorted(
        (
            p
            for p in request["positions"]
            if p["entryDate"] <= period_end and (p["exitDate"] is None or p["exitDate"] > start)
        ),
        key=lambda p: p["ref"],
    )
    lines = [line_of(p, period_end, tolerance) for p in held]
    vehicle = {p["ref"]: p["vehicleRef"] for p in held}
    client_lines = [
        {
            "clientRef": share["clientRef"],
            "ref": line["ref"],
            "ownershipPct": share["ownershipPct"],
            "nav": _text(
                (Decimal(line["endNav"]) * Decimal(share["ownershipPct"])).quantize(
                    CENT, rounding=ROUND_HALF_UP
                )
            ),
        }
        for share in request["shares"]
        for line in lines
        if line["endNav"] is not None and vehicle[line["ref"]] == share["vehicleRef"]
    ]
    return {
        "lines": lines,
        "movers": movers(lines, int(request["moversCount"])),
        "footnotes": [
            {"ref": line["ref"], "code": STALE}
            for line in lines
            if line["endNav"] is not None
            and line["endNavPeriodEnd"] is not None
            and line["endNavPeriodEnd"] < period_end
        ],
        "clientLines": client_lines,
    }


# ---------------------------------------------------------------------------------------------
# The rules. Each finding is (rule, entity, passed, expected, actual); the sentence a reviewer
# reads is the engine's and is not compared here.


def _bad(*raws: str | None) -> bool:
    """Whether any figure given is there and is not a decimal."""
    return any(raw is not None and not DECIMAL.match(raw) for raw in raws)


def _dec(raw: str | None) -> Decimal | None:
    return None if raw is None else Decimal(raw)


def _finding(
    rule: str, entity: str, passed: bool, expected: str | None = None, actual: str | None = None
) -> dict[str, Any]:
    return {
        "rule": rule,
        "entityRef": entity,
        "passed": passed,
        "expected": expected,
        "actual": actual,
    }


def _terms(line: dict[str, Any]) -> list[Decimal] | None:
    """Begin, paid in, received, gain and end of a line; None when one is missing or unreadable."""
    begin = line["beginNav"]
    if line["enteredInPeriod"] and begin is None:
        begin = "0"
    raw = [begin, line["contributions"], line["distributions"], line["gainLoss"], line["endNav"]]
    if any(r is None for r in raw) or _bad(*raw):
        return None
    return [Decimal(r) for r in raw]


def run_rules(
    snap: dict[str, Any], settings: dict[str, Any], overrides: dict[str, Any] | None = None
) -> list[dict[str, Any]]:
    tol = Decimal(str(settings["toleranceUsd"]))
    out: list[dict[str, Any]] = []
    add = out.append
    period_end = snap["periodEnd"]
    as_of = snap["asOf"]
    lines = snap["lines"]

    def stale(line: dict[str, Any]) -> bool:
        return line["endNav"] is not None and (
            line["endNavPeriodEnd"] is None or line["endNavPeriodEnd"] < period_end
        )

    footnoted = {f["ref"] for f in snap["footnotes"] if f["code"] == STALE}

    for line in lines:
        if _bad(line["endNav"]):
            add(_finding("QA-RDY-01", line["ref"], False, None, line["endNav"]))
        elif line["endNav"] is None:
            add(_finding("QA-RDY-01", line["ref"], False))
        else:
            add(_finding("QA-RDY-01", line["ref"], True, None, _text(_dec(line["endNav"]))))

    for line in lines:
        ok = not stale(line) or line["ref"] in footnoted
        add(_finding("QA-STALE-01", line["ref"], ok, period_end, line["endNavPeriodEnd"]))

    add(_finding("QA-ASOF-01", "package", period_end <= as_of, as_of, period_end))
    for line in lines:
        latest = line["latestFigureDate"]
        ok = latest is not None and latest <= as_of
        add(_finding("QA-ASOF-01", line["ref"], ok, as_of, latest))

    for line in lines:
        ref = line["ref"]
        if _bad(line["beginNav"], line["recordedQuarterStartNav"]):
            add(_finding("QA-QTD-01", ref, False, None, line["beginNav"]))
            continue
        begin = _dec(line["beginNav"])
        recorded = _dec(line["recordedQuarterStartNav"])
        if line["enteredInPeriod"]:
            add(_finding("QA-QTD-01", ref, begin is None or begin == 0, "0", _text(begin)))
        elif recorded is None:
            add(_finding("QA-QTD-01", ref, False, None, _text(begin)))
        elif begin is None:
            add(_finding("QA-QTD-01", ref, False, _text(recorded)))
        else:
            ok = abs(begin - recorded) <= tol
            add(_finding("QA-QTD-01", ref, ok, _text(recorded), _text(begin)))

    for line in lines:
        t = _terms(line)
        if t is None:
            add(_finding("QA-RF-01", line["ref"], False))
            continue
        begin, paid, received, gain, end = t
        rolled = begin + paid - received + gain
        add(_finding("QA-RF-01", line["ref"], abs(end - rolled) <= tol, _text(rolled), _text(end)))

    for line in lines:
        t = _terms(line)
        if t is None:
            add(_finding("QA-SIGN-01", line["ref"], False))
            continue
        begin, paid, received, gain, end = t
        if paid < 0 or received < 0:
            add(_finding("QA-SIGN-01", line["ref"], False))
            continue
        implied = end - begin - paid + received
        ok = abs(implied) <= tol or abs(gain) <= tol or (implied < 0) == (gain < 0)
        add(_finding("QA-SIGN-01", line["ref"], ok, _text(implied), _text(gain)))

    prior = snap["priorRelease"]
    if prior is None:
        add(_finding("QA-TIE-01", "package", True))
    else:
        for line in lines:
            ref = line["ref"]
            if line["enteredInPeriod"]:
                add(_finding("QA-TIE-01", ref, True))
                continue
            explained = prior["explanations"].get(ref, "").strip() != ""
            last_raw = prior["endNav"].get(ref)
            if _bad(line["beginNav"], last_raw):
                add(_finding("QA-TIE-01", ref, False))
                continue
            begin = _dec(line["beginNav"])
            last = _dec(last_raw)
            if begin is None or last is None:
                add(_finding("QA-TIE-01", ref, explained, _text(last), _text(begin)))
            else:
                ok = abs(begin - last) <= tol or explained
                add(_finding("QA-TIE-01", ref, ok, _text(last), _text(begin)))

    ranked = movers(lines, int(settings["moversCount"]))
    shown = snap["movers"]
    add(_finding("QA-MOV-01", "package", ranked == shown, ", ".join(ranked), ", ".join(shown)))
    key = "|".join(ranked)
    for blurb in snap["commentary"]:
        add(_finding("QA-MOV-01", blurb["ref"], blurb["moversKey"] == key, key, blurb["moversKey"]))

    status = snap["status"]
    if status is None:
        add(_finding("QA-LBL-01", "status", False))
    elif status == "final" and any(stale(line) for line in lines):
        add(_finding("QA-LBL-01", "status", False, "preliminary", "final"))
    else:
        add(_finding("QA-LBL-01", "status", True, None, status))
    if snap["basis"] is None:
        add(_finding("QA-LBL-01", "basis", False))
    else:
        add(_finding("QA-LBL-01", "basis", True, None, snap["basis"]))

    by_ref = {line["ref"]: line for line in lines}
    for client in snap["clientLines"]:
        entity = f"{client['clientRef']}:{client['ref']}"
        held = by_ref.get(client["ref"])
        if held is None:
            add(_finding("QA-CLI-01", entity, False))
            continue
        if (
            _bad(held["endNav"], client["ownershipPct"], client["nav"])
            or client["ownershipPct"] is None
            or client["nav"] is None
        ):
            add(_finding("QA-CLI-01", entity, False))
            continue
        nav = Decimal(client["nav"])
        position_end = _dec(held["endNav"])
        if position_end is None:
            add(_finding("QA-CLI-01", entity, False, None, _text(nav)))
        else:
            want = (position_end * Decimal(client["ownershipPct"])).quantize(
                CENT, rounding=ROUND_HALF_UP
            )
            add(_finding("QA-CLI-01", entity, abs(nav - want) <= tol, _text(want), _text(nav)))

    found = overrides or {"live": [], "marks": {}, "companies": {}}
    if not found["live"]:
        add(_finding("QA-OVR-01", "package", True))
    for override in found["live"]:
        kind, _, ref = override["elementId"].partition(":")
        value = override["value"]
        line = by_ref.get(ref)
        if line is None:
            add(_finding("QA-OVR-01", ref, False, value))
            continue
        realization = line.get("realization")
        shown_value = None if realization is None else realization["value"]
        if value not in found["marks"].get(kind, []):
            add(_finding("QA-OVR-01", ref, False, value, shown_value))
        else:
            ok = (
                realization is not None
                and realization["source"] == "override"
                and shown_value == value
            )
            add(_finding("QA-OVR-01", ref, ok, value, shown_value))

    out.extend(check_totals(snap))
    return out


# ---------------------------------------------------------------------------------------------
# Totals and since-inception figures (docs/08 section 17), worked out a second time.

COLUMNS = ("beginNav", "contributions", "distributions", "gainLoss", "endNav")
RECEIVED = ("distribution", "interest", "principal", "recallable")
KINDS = ("contribution", "fee", "expense", *RECEIVED)


class PackageError(ValueError):
    """An input the rules of section 17 refuse."""

    def __init__(self, message: str) -> None:
        super().__init__(message)
        self.code = "invalid_package_input"


def _figure(raw: Any) -> Decimal | None:
    if raw is None:
        return None
    if not isinstance(raw, str) or not DECIMAL.match(raw):
        raise PackageError(f"not a decimal figure: {raw!r}")
    return Decimal(raw)


def _unique(refs: list[str]) -> None:
    if len(set(refs)) != len(refs):
        raise PackageError("a position number is given twice")


def _column_totals(lines: list[dict[str, Any]]) -> dict[str, Any]:
    out: dict[str, Any] = {}
    for column in COLUMNS:
        total = ZERO
        missing: list[str] = []
        for line in lines:
            value = _figure(line[column])
            if value is None and column == "beginNav" and line["enteredInPeriod"]:
                value = ZERO
            if value is None:
                missing.append(line["ref"])
            else:
                total += value
        out[column] = {"value": None if missing else _text(total), "missing": sorted(missing)}
    return out


def package_totals(lines: list[dict[str, Any]]) -> dict[str, Any]:
    """17.1: each column's total over the package and over each of its vehicles."""
    _unique([line["ref"] for line in lines])
    vehicles = sorted({line["vehicleRef"] for line in lines})
    return {
        "overall": _column_totals(lines),
        "vehicles": [
            {
                "vehicleRef": v,
                "totals": _column_totals([line for line in lines if line["vehicleRef"] == v]),
            }
            for v in vehicles
        ],
    }


def client_share_total(lines: list[dict[str, Any]]) -> dict[str, Any]:
    """17.3: the sum of the stored client lines, missing when one is."""
    _unique([line["ref"] for line in lines])
    total = ZERO
    missing: list[str] = []
    for line in lines:
        value = _figure(line["nav"])
        if value is None:
            missing.append(line["ref"])
        else:
            total += value
    return {"value": None if missing else _text(total), "missing": sorted(missing)}


def _pooled(lines: list[dict[str, Any]], period_end: str) -> dict[str, Any]:
    _unique([line["ref"] for line in lines])
    invested = ZERO
    received = ZERO
    signed: list[tuple[str, Decimal]] = []
    end = ZERO
    missing: list[str] = []
    for line in lines:
        nav = _figure(line["endNav"])
        if nav is None:
            missing.append(line["ref"])
        else:
            end += nav
        for flow in line["flows"]:
            if flow["kind"] not in KINDS:
                raise PackageError(f"a flow of an unknown kind: {flow['kind']!r}")
            size = abs(cast_figure(flow["amount"]))
            if flow["date"] > period_end:
                continue
            if flow["kind"] == "contribution":
                invested += size
                signed.append((flow["date"], -size))
            elif flow["kind"] in RECEIVED:
                received += size
                signed.append((flow["date"], size))
    if missing:
        return {
            "invested": _text(invested),
            "distributions": _text(received),
            "totalValue": None,
            "grossMoic": None,
            "moicReason": "no_end_nav",
            "grossIrr": None,
            "irrFlag": "no_valuation",
            "missing": sorted(missing),
        }
    total_value = received + end
    if end != 0:
        signed.append((period_end, end))
    rate: Decimal | None = None
    if len(signed) < 2:
        flag: str | None = "insufficient_flows"
    else:
        result = xirr(signed)
        if result.value is None:
            flag = result.reason
        else:
            rate = result.value
            flag = "short_period" if result.short_period else None
    return {
        "invested": _text(invested),
        "distributions": _text(received),
        "totalValue": _text(total_value),
        "grossMoic": None if invested == 0 else _text(total_value / invested),
        "moicReason": "nothing_invested" if invested == 0 else None,
        "grossIrr": _text(rate),
        "irrFlag": flag,
        "missing": [],
    }


def cast_figure(raw: Any) -> Decimal:
    value = _figure(raw)
    if value is None:
        raise PackageError("a flow has no amount")
    return value


def since_inception(line: dict[str, Any], period_end: str) -> dict[str, Any]:
    """17.4: what one line has made since its first flow, to the period end."""
    return _pooled([line], period_end)


def since_inception_total(lines: list[dict[str, Any]], period_end: str) -> dict[str, Any]:
    """17.5: the same over every line of a package, the flows pooled."""
    return _pooled(lines, period_end)


# ---------------------------------------------------------------------------------------------
# QA-TOT-01 (docs/08 section 7): the totals a content records are the sums of its stored lines.


def _same(a: dict[str, Any], b: dict[str, Any]) -> bool:
    return bool(a["value"] == b["value"] and list(a["missing"]) == list(b["missing"]))


def _client_entries(snap: dict[str, Any], client_ref: str) -> list[dict[str, Any]]:
    """Each line's client NAV: its client line, the exact sum of two, or None."""
    out: list[dict[str, Any]] = []
    for line in snap["lines"]:
        mine = [
            c["nav"]
            for c in snap["clientLines"]
            if c["clientRef"] == client_ref and c["ref"] == line["ref"]
        ]
        if not mine:
            out.append({"ref": line["ref"], "nav": None})
        elif len(mine) == 1 or _bad(*mine):
            out.append({"ref": line["ref"], "nav": mine[0]})
        else:
            out.append({"ref": line["ref"], "nav": _text(sum((Decimal(n) for n in mine), ZERO))})
    return out


def check_totals(snap: dict[str, Any]) -> list[dict[str, Any]]:
    """Every stored total equals the sum of its stored lines, and is missing exactly when one is."""
    rule = "QA-TOT-01"
    totals = snap.get("totals")
    since = snap.get("sinceInception")
    if totals is None and since is None:
        return []
    if totals is None or since is None:
        return [_finding(rule, "package", False)]
    out: list[dict[str, Any]] = []
    refs = [line["ref"] for line in snap["lines"]]
    try:
        vehicle_of: dict[str, str] = {}
        partition = True
        for vehicle in totals["vehicles"]:
            for ref in vehicle["refs"]:
                if ref in vehicle_of or ref not in refs:
                    partition = False
                vehicle_of[ref] = vehicle["vehicleRef"]
        if not partition or len(vehicle_of) != len(refs):
            out.append(
                _finding(rule, "total:vehicles", False, str(len(refs)), str(len(vehicle_of)))
            )
        else:
            worked = package_totals(
                [{**line, "vehicleRef": vehicle_of[line["ref"]]} for line in snap["lines"]]
            )
            for column in COLUMNS:
                want = worked["overall"][column]
                have = totals["overall"][column]
                if not _same(want, have):
                    out.append(
                        _finding(rule, f"total:{column}", False, want["value"], have["value"])
                    )
            by_vehicle = {v["vehicleRef"]: v["totals"] for v in worked["vehicles"]}
            for vehicle in totals["vehicles"]:
                for column in COLUMNS:
                    have = vehicle["totals"][column]
                    want = by_vehicle.get(vehicle["vehicleRef"], {}).get(
                        column, {"value": None, "missing": []}
                    )
                    if not _same(want, have):
                        entity = f"vehicle:{vehicle['vehicleRef']}:{column}"
                        out.append(_finding(rule, entity, False, want["value"], have["value"]))
        stored_share = totals["clientShare"]
        share = client_share_total(_client_entries(snap, stored_share["clientRef"]))
        if not _same(share, stored_share):
            out.append(
                _finding(rule, "total:clientShare", False, share["value"], stored_share["value"])
            )
        since_refs = [line["ref"] for line in since["lines"]]
        if since_refs != refs:
            out.append(
                _finding(
                    rule, "total:sinceInception", False, str(len(refs)), str(len(since_refs))
                )
            )
        else:
            for field in ("invested", "distributions"):
                want_sum = _text(sum((cast_figure(line[field]) for line in since["lines"]), ZERO))
                if want_sum != since["total"][field]:
                    out.append(
                        _finding(
                            rule,
                            f"total:{field}SinceInception",
                            False,
                            want_sum,
                            since["total"][field],
                        )
                    )
            lacking = sorted(line["ref"] for line in since["lines"] if line["totalValue"] is None)
            want_total = (
                {"value": None, "missing": lacking}
                if lacking
                else {
                    "value": _text(
                        sum((cast_figure(line["totalValue"]) for line in since["lines"]), ZERO)
                    ),
                    "missing": [],
                }
            )
            have_total = {"value": since["total"]["totalValue"], "missing": since["total"]["missing"]}
            if not _same(want_total, have_total):
                out.append(
                    _finding(
                        rule, "total:totalValue", False, want_total["value"], have_total["value"]
                    )
                )
    except PackageError:
        out.append(_finding(rule, "package", False))
    if not out:
        out.append(_finding(rule, "package", True))
    return out
