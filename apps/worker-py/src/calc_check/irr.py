"""XIRR per docs/08 section 3, implemented independently of packages/calc."""

from __future__ import annotations

from dataclasses import dataclass
from decimal import Decimal, localcontext
from math import pow as fpow

from calc_check import CTX
from calc_check.dates import days_between

Flow = tuple[str, Decimal]

LO = Decimal("-0.9999")
HI = Decimal("100")


@dataclass(frozen=True)
class IrrResult:
    value: Decimal | None
    reason: str | None
    short_period: bool


def _sorted(flows: list[Flow]) -> list[Flow]:
    return sorted(flows, key=lambda f: f[0])


def _years(flows: list[Flow], basis: Decimal) -> list[Decimal]:
    first = flows[0][0]
    return [Decimal(days_between(first, d)) / basis for d, _ in flows]


def _moving(flows: list[Flow]) -> list[Flow]:
    """The flows added up by day, without the days that come to nothing.

    Such a day moves no rate, and years counted from one long before the money would let the value
    fade at a high rate until it passed for zero. The sums are exact: what rounding left of such a
    day would count as money.
    """
    days: dict[str, Decimal] = {}
    with localcontext(prec=120):
        for d, a in flows:
            days[d] = days.get(d, Decimal(0)) + a
    return [(d, a) for d, a in days.items() if a != 0]


def npv(flows: list[Flow], rate: Decimal, basis: Decimal = Decimal(365)) -> Decimal:
    flows = _sorted(flows)
    if not flows:
        return Decimal(0)
    with localcontext(CTX):
        return _npv(flows, _years(flows, basis), rate)


def _npv(flows: list[Flow], years: list[Decimal], rate: Decimal) -> Decimal:
    ln_base = (Decimal(1) + rate).ln()
    return sum(
        (a * (-(t * ln_base)).exp() for (_, a), t in zip(flows, years, strict=True)),
        Decimal(0),
    )


def _dnpv(flows: list[Flow], years: list[Decimal], rate: Decimal) -> Decimal:
    ln_base = (Decimal(1) + rate).ln()
    return sum(
        (-t * a * (-((t + 1) * ln_base)).exp() for (_, a), t in zip(flows, years, strict=True)),
        Decimal(0),
    )


def _both_signs(flows: list[Flow]) -> bool:
    return any(a < 0 for _, a in flows) and any(a > 0 for _, a in flows)


def _sign_changes(amounts: list[Decimal]) -> int:
    changes = 0
    last = 0
    for a in amounts:
        if a == 0:
            continue
        sign = -1 if a < 0 else 1
        if last != 0 and sign != last:
            changes += 1
        last = sign
    return changes


def _scan(flows: list[Flow], years: list[Decimal]) -> list[tuple[Decimal, Decimal]]:
    """Float scan for sign changes of NPV; brackets are then solved in Decimal.

    Where the value is so near zero that rounding could have turned its sign, Decimal tells it. A
    rate that is itself a root has none, and the next one decides.
    """
    amounts = [float(a) for _, a in flows]
    ts = [float(t) for t in years]
    points = [-0.9999 + i * 0.001 for i in range(3001)]
    r = 2.25
    while r <= 100:
        points.append(r)
        r += 0.25
    out: list[tuple[Decimal, Decimal]] = []
    prev: tuple[Decimal, bool] | None = None
    for p in points:
        rate = Decimal(f"{p:.6f}")
        terms = [a * fpow(1 + p, -t) for a, t in zip(amounts, ts, strict=True)]
        v, gross = Decimal(sum(terms)), Decimal(sum(map(abs, terms)))
        if abs(v) <= Decimal("1e-10") * gross:
            v = _npv(flows, years, rate)
            # What is left beyond thirty of the 34 digits is rounding.
            if abs(v) <= Decimal("1e-30") * gross:
                continue
        if prev is not None and prev[1] != (v < 0):
            out.append((prev[0], rate))
        prev = (rate, v < 0)
    return out


def _bisect(
    flows: list[Flow], years: list[Decimal], lo: Decimal, hi: Decimal, tol: Decimal
) -> Decimal | None:
    flo = _npv(flows, years, lo)
    a, b = lo, hi
    for _ in range(400):
        mid = (a + b) / 2
        fm = _npv(flows, years, mid)
        # The tolerance alone ends nothing: where the value is flat, a tenth of a point meets it.
        if b - a < (Decimal("1e-12") if abs(fm) <= tol else Decimal("1e-18")):
            return mid
        if (fm < 0) == (flo < 0):
            a, flo = mid, fm
        else:
            b = mid
    return None


def xirr(
    flows: list[Flow],
    *,
    basis: Decimal = Decimal(365),
    guess: Decimal = Decimal("0.1"),
    tol: Decimal = Decimal("1e-10"),
    max_iterations: int = 200,
) -> IrrResult:
    flows = _sorted(flows)
    if len(flows) < 2:
        return IrrResult(None, "insufficient_flows", False)
    # On one date every rate discounts alike: it fits none of the flows or it fits them all.
    if flows[0][0] == flows[-1][0]:
        return IrrResult(None, "insufficient_flows", False)
    short = days_between(flows[0][0], flows[-1][0]) < 365
    if not _both_signs(flows):
        return IrrResult(None, "same_sign", short)

    with localcontext(CTX):
        flows = _moving(flows)
        if not _both_signs(flows):
            return IrrResult(None, "no_root", short)
        amounts = [a for _, a in flows]
        years = _years(flows, basis)

        if _sign_changes(amounts) > 1:
            brackets = _scan(flows, years)
            if len(brackets) > 1:
                return IrrResult(None, "multiple_irr", short)
            if not brackets:
                return IrrResult(None, "no_root", short)
            v = _bisect(flows, years, brackets[0][0], brackets[0][1], tol)
            return IrrResult(v, None if v is not None else "no_convergence", short)

        rate = guess
        for _ in range(max_iterations):
            fv = _npv(flows, years, rate)
            if abs(fv) <= tol:
                return IrrResult(rate, None, short)
            d = _dnpv(flows, years, rate)
            if d == 0:
                break
            nxt = rate - fv / d
            if nxt <= LO or nxt > HI:
                break
            if abs(nxt - rate) < Decimal("1e-18"):
                rate = nxt
                if abs(_npv(flows, years, rate)) <= tol:
                    return IrrResult(rate, None, short)
                break
            rate = nxt

        if (_npv(flows, years, LO) < 0) != (_npv(flows, years, HI) < 0):
            v = _bisect(flows, years, LO, HI, tol)
            return IrrResult(v, None if v is not None else "no_convergence", short)
        brackets = _scan(flows, years)
        if len(brackets) > 1:
            return IrrResult(None, "multiple_irr", short)
        if not brackets:
            return IrrResult(None, "no_root", short)
        v = _bisect(flows, years, brackets[0][0], brackets[0][1], tol)
        return IrrResult(v, None if v is not None else "no_convergence", short)
