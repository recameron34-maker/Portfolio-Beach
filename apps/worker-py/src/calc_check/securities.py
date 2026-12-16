"""Securities held in a company: rules 15.1 to 15.4 of docs/08 section 15, in exact fractions.

What a class of shares has accrued and what it is owed first in a sale (15.1), a dividend paid in
shares (15.2), the conversion ratio (15.3) and the price an anti-dilution clause proposes (15.4).
Every figure is a fraction, rounded only where its rule rounds (shares to a class's places, cash
in lieu to the cent, an adjusted price to its place) and where it travels. A power to a part of a
year has no fraction, so the minimum return is worked to sixty digits. Nothing here shares code
with the TypeScript library, and nothing is assumed: a term the record does not hold gives no
figure, and the answer names the term.
"""

from __future__ import annotations

import calendar
from dataclasses import dataclass, field
from decimal import Decimal, localcontext
from fractions import Fraction
from typing import Any

from calc_check.dates import add_months, parse
from calc_check.suggestion import cents, half_up, travels

Row = dict[str, Any]

COMMON = "security_type.common"

SIMPLE = "compounding.none"
_MONTHS = {
    "compounding.monthly": 1,
    "compounding.quarterly": 3,
    "compounding.semiannual": 6,
    "compounding.annual": 12,
}
_BASIS = {"day_count.actual_365": 365, "day_count.actual_360": 360, "day_count.thirty_360": 360}

CASH = "dividend_form.cash"
ACCRETE = "dividend_form.pik_accrete"
SHARES = "dividend_form.pik_shares"
ELECTION = "dividend_form.election"
_PAID_FORMS = (CASH, ACCRETE, SHARES)

ISSUE_PRICE = "preference_base.issue_price"
ISSUE_PRICE_AND_ACCRUED = "preference_base.issue_price_and_accrued"
STATED_AMOUNT = "preference_base.stated_amount"

ROUND_DOWN_CASH = "fractional_rule.round_down_cash"
ROUND_HALF_UP = "fractional_rule.round_half_up"
KEEP_FRACTIONS = "fractional_rule.keep_fractions"

NO_PROTECTION = "anti_dilution.none"
FULL_RATCHET = "anti_dilution.full_ratchet"
WEIGHTED_AVERAGE = "anti_dilution.weighted_average"

FORFEITED = "accrued_on_conversion.forfeited"
CONVERTS = "accrued_on_conversion.converts"
PAID_ON_CONVERSION = "accrued_on_conversion.paid"

NUMERATOR_ISSUE_PRICE = "conversion_numerator.issue_price"
NUMERATOR_STATED_AMOUNT = "conversion_numerator.stated_amount"

ISSUANCE = "capital_event_kind.issuance"
PIK_ISSUE = "capital_event_kind.pik_shares"
DECLARED = "capital_event_kind.dividend_declared"
PAID = "capital_event_kind.dividend_paid"
ELECTED = "capital_event_kind.dividend_election"
ADJUSTMENT = "capital_event_kind.anti_dilution_adjustment"
EVENT_KINDS = frozenset(
    f"capital_event_kind.{kind}"
    for kind in (
        "issuance",
        "pik_shares",
        "dividend_declared",
        "dividend_paid",
        "conversion",
        "split",
        "anti_dilution_adjustment",
        "redemption",
        "repurchase",
        "cancellation",
        "transfer",
        "option_grant",
        "option_exercise",
        "option_expiry",
        "option_forfeiture",
        "pool_change",
        "dividend_election",
        "unexplained_difference",
    )
)

# The terms a rule may name as missing, in the order an answer lists them.
TERMS = (
    "terms",
    "base",
    "preferenceBase",
    "originalIssuePrice",
    "preferenceStatedAmount",
    "dividendRate",
    "dividendForm",
    "compounding",
    "dayCount",
    "accrualStartDate",
    "firstCompoundingDate",
    "dividendCumulative",
    "dividendElectionDefault",
    "dividendPerShare",
    "election",
    "preferenceMultiple",
    "accruedInPreference",
    "firstIssue",
    "pikIssuePrice",
    "fractionalShareRule",
    "fractionalPlaces",
    "conversionPrice",
    "conversionRatioStated",
    "conversionNumerator",
    "underlyingClassId",
    "accruedOnConversion",
    "newConversionPrice",
    "antiDilution",
    "antiDilutionCountsPreferred",
    "antiDilutionCountsOptions",
    "antiDilutionCountsPool",
    "antiDilutionCountsWarrants",
    "commonOutstanding",
    "preferredAsConverted",
    "optionsOutstanding",
    "unissuedPool",
    "warrantsOutstanding",
)

TERM_MISSING = "term_missing"
NOT_MODELED = "instrument_not_modeled"
MINIMUM_AFTER_CASH = "minimum_after_cash"

ZERO = Fraction(0)


class SecuritiesError(ValueError):
    def __init__(self, message: str, code: str = "invalid_securities_input") -> None:
        super().__init__(message)
        self.code = code


def _listed(missing: set[str]) -> list[str]:
    return [term for term in TERMS if term in missing]


def _amount(raw: str | Fraction | None, what: str) -> Fraction | None:
    """A figure of the record, never below zero; nothing stays nothing."""
    if raw is None:
        return None
    value = Fraction(raw)
    if value < 0:
        raise SecuritiesError(f"{what} cannot be below zero")
    return value


def _divisor(raw: str | Fraction | None, what: str) -> Fraction | None:
    """A price a rule divides by: above zero."""
    value = _amount(raw, what)
    if value is not None and value == 0:
        raise SecuritiesError(f"{what} must be above zero")
    return value


def _code(raw: str | None, among: Any, what: str) -> str | None:
    if raw is not None and raw not in among:
        raise SecuritiesError(f"not a code of {what}: {raw}")
    return raw


def _day(raw: str | None) -> str | None:
    """A date of the record, on the calendar; nothing stays nothing."""
    if raw is not None:
        parse(raw)
    return raw


def _places(raw: object, most: int, what: str) -> int | None:
    if raw is None:
        return None
    if not isinstance(raw, int) or isinstance(raw, bool) or not 0 <= raw <= most:
        raise SecuritiesError(f"{what} must be a whole number from 0 to {most}")
    return raw


def as_it_travels(answer: Any) -> Any:
    """An answer as it travels: every figure at ten places, everything else as it is."""
    if isinstance(answer, Fraction):
        return travels(answer)
    if isinstance(answer, dict):
        return {key: as_it_travels(value) for key, value in answer.items()}
    if isinstance(answer, list):
        return [as_it_travels(value) for value in answer]
    return answer


# ---- Dates: the day counts and the compounding dates of rule 15.1 ----


def _is_month_end(iso: str) -> bool:
    day = parse(iso)
    return day.day == calendar.monthrange(day.year, day.month)[1]


def _stepped(iso: str, months: int, to_month_end: bool) -> str:
    """A date a number of months on, moved back to the last day of a shorter month."""
    moved = add_months(iso, months)
    if not to_month_end:
        return moved
    day = parse(moved)
    return day.replace(day=calendar.monthrange(day.year, day.month)[1]).isoformat()


def _counted_days(day_count: str, start: str, end: str) -> int:
    """The numerator of a year fraction: the days from one date to another by the day count."""
    a, b = parse(start), parse(end)
    if day_count != "day_count.thirty_360":
        return (b - a).days
    first = min(a.day, 30)
    second = 30 if b.day == 31 and first == 30 else b.day
    return 360 * (b.year - a.year) + 30 * (b.month - a.month) + (second - first)


# ---- 15.1 Accrual, the accreted amount and the preference ----


@dataclass
class _Terms:
    """The dividend terms of one version, with the base its accrual grows from."""

    effective_from: str
    base: Fraction | None
    base_term: str
    rate: Fraction | None
    form: str | None
    default: str | None
    cumulative: bool | None
    compounding: str | None
    day_count: str | None
    start: str | None
    first: str | None


@dataclass
class _Schedule:
    start: str
    compounding: str
    day_count: str
    first: str | None


@dataclass
class _Walk:
    """What the accrual of a class comes to, or why it comes to nothing."""

    missing: set[str] = field(default_factory=set)
    not_modeled: bool = False
    base: Fraction = ZERO
    accreted: Fraction = ZERO
    unpaid: Fraction = ZERO
    unissued: Fraction = ZERO
    # The places, in the events read, of those dated in a cumulative cash part of a period.
    cash_events: set[int] = field(default_factory=set)

    @property
    def accrued(self) -> Fraction:
        return self.accreted - self.base + self.unpaid + self.unissued


def _dividend_terms(raw: Row, base: Fraction | None, base_term: str) -> _Terms:
    default = _code(raw["dividendElectionDefault"], _PAID_FORMS, "an election's default")
    return _Terms(
        effective_from=raw["effectiveFrom"],
        base=base,
        base_term=base_term,
        rate=_amount(raw["dividendRate"], "a dividend rate"),
        form=_code(raw["dividendForm"], (*_PAID_FORMS, ELECTION), "dividend_form"),
        default=default,
        cumulative=raw["dividendCumulative"],
        compounding=_code(raw["compounding"], (SIMPLE, *_MONTHS), "compounding"),
        day_count=_code(raw["dayCount"], _BASIS, "day_count"),
        start=_day(raw["accrualStartDate"]),
        first=_day(raw["firstCompoundingDate"]),
    )


def _in_effect(versions: list[Row], as_of: str) -> list[Row]:
    """The versions of a class in effect on a date, earliest first; one version a date."""
    dates = [version["effectiveFrom"] for version in versions]
    for day in (*dates, as_of):
        parse(day)
    if len(set(dates)) != len(dates):
        raise SecuritiesError("two versions take effect on one date")
    return sorted(
        (version for version in versions if version["effectiveFrom"] <= as_of),
        key=lambda version: version["effectiveFrom"],
    )


def _read(events: list[Row], as_of: str) -> list[Row]:
    """The events dated on or before a date, in the order the record gives them."""
    for event in events:
        parse(event["eventDate"])
        _code(event["eventKind"], EVENT_KINDS, "capital_event_kind")
        _amount(event.get("dividendPerShare"), "a dividend per share")
        _divisor(event.get("newConversionPrice"), "a conversion price")
    return sorted(
        (event for event in events if event["eventDate"] <= as_of),
        key=lambda event: (
            event["eventDate"],
            event.get("sequence") is None,
            event.get("sequence") or 0,
            event["key"],
        ),
    )


def _form_terms(terms: _Terms, missing: set[str]) -> None:
    if terms.form is None:
        missing.add("dividendForm")
        return
    if terms.form == ELECTION and terms.default is None:
        missing.add("dividendElectionDefault")
    if terms.form != ACCRETE and terms.cumulative is None:
        missing.add("dividendCumulative")


def _periods(schedule: _Schedule, end: str, holds_start: bool) -> list[tuple[str, str, str, str]]:
    """The periods of a schedule up to a date: each one's start, end, nominal end and kind."""
    begin = schedule.start
    if schedule.compounding == SIMPLE:
        return [(begin, end, end, "simple")] if end > begin or holds_start else []
    assert schedule.first is not None
    months = _MONTHS[schedule.compounding]
    one_on = _stepped(begin, months, _is_month_end(begin))
    first_kind = "regular" if schedule.first == one_on else "irregular"
    month_end = _is_month_end(schedule.first)
    periods: list[tuple[str, str, str, str]] = []
    number = 0
    while True:
        nominal = _stepped(schedule.first, months * number, month_end)
        to = min(nominal, end)
        if to > begin or (holds_start and number == 0):
            periods.append((begin, to, nominal, first_kind if number == 0 else "regular"))
        if nominal >= end:
            return periods
        begin = nominal
        number += 1


def _walk(versions: list[_Terms], events: list[Row], as_of: str) -> _Walk:
    """Rule 15.1's two running amounts, period by period, over the versions in effect."""
    walk = _Walk()
    if not versions:
        walk.missing.add("terms")
        return walk
    if any(version.rate is None for version in versions):
        walk.missing.add("dividendRate")
        return walk
    accruing = [n for n, version in enumerate(versions) if version.rate]
    if not accruing:
        # No dividend is a recorded rate of zero: the base stands and nothing else is read.
        current = versions[-1]
        if current.base is None:
            walk.missing.add(current.base_term)
        else:
            walk.base = walk.accreted = current.base
        return walk

    anchor = versions[accruing[0]]
    later = versions[accruing[0] + 1 :]
    missing = walk.missing
    if anchor.base is None:
        missing.add(anchor.base_term)
    _form_terms(anchor, missing)
    for term, value in (
        ("compounding", anchor.compounding),
        ("dayCount", anchor.day_count),
        ("accrualStartDate", anchor.start),
    ):
        if value is None:
            missing.add(term)
    compounds = anchor.compounding not in (None, SIMPLE)
    if compounds and (
        anchor.first is None or (anchor.start is not None and anchor.first <= anchor.start)
    ):
        missing.add("firstCompoundingDate")
    schedules: list[_Schedule] = []
    if anchor.compounding and anchor.day_count and anchor.start:
        schedules.append(
            _Schedule(anchor.start, anchor.compounding, anchor.day_count, anchor.first)
        )
    for version in later:
        if not version.rate:
            continue
        _form_terms(version, missing)
        if version.compounding is None:
            missing.add("compounding")
        if version.day_count is None:
            missing.add("dayCount")
        if not schedules or version.compounding is None or version.day_count is None:
            continue
        current_schedule = schedules[-1]
        same = (version.compounding, version.day_count) == (
            current_schedule.compounding,
            current_schedule.day_count,
        )
        if same:
            continue
        # A change of compounding or day count closes the schedule on the effective date.
        begin = max(version.effective_from, schedules[0].start)
        if version.compounding != SIMPLE and (version.first is None or version.first <= begin):
            missing.add("firstCompoundingDate")
        if begin == current_schedule.start:
            schedules.pop()
        schedules.append(_Schedule(begin, version.compounding, version.day_count, version.first))
    if missing:
        return walk

    assert anchor.base is not None and anchor.start is not None
    base, start = anchor.base, anchor.start
    walk.base = walk.accreted = base
    if as_of < start:
        return walk

    def terms_at(day: str) -> _Terms:
        found = anchor
        for version in later:
            if version.effective_from <= day:
                found = version
        return found

    issues = [event["eventDate"] for event in events if event["eventKind"] == PIK_ISSUE]
    last_issue = max(issues) if issues else None
    accreted, unpaid, unissued = base, ZERO, ZERO
    for number, schedule in enumerate(schedules):
        end = schedules[number + 1].start if number + 1 < len(schedules) else as_of
        per_year = None if schedule.compounding == SIMPLE else 12 // _MONTHS[schedule.compounding]
        basis = _BASIS[schedule.day_count]
        for begin, to, nominal, kind in _periods(schedule, end, number == 0):
            holds_start = number == 0 and begin == start

            def held(day: str, after: str, upto: str, first: bool = holds_start) -> bool:
                return after < day <= upto or (first and day == after)

            inside = [n for n, event in enumerate(events) if held(event["eventDate"], begin, to)]
            cuts = [v.effective_from for v in later if begin < v.effective_from < to]
            edges = [begin, *cuts, to]
            parts = [(edges[n], edges[n + 1], terms_at(edges[n])) for n in range(len(edges) - 1)]

            elected: str | None = None
            if any(terms.form == ELECTION and terms.rate for _, _, terms in parts):
                made = [events[n] for n in inside if events[n]["eventKind"] == ELECTED]
                if made:
                    if kind == "simple":
                        walk.not_modeled = True
                    choice = made[-1].get("election")
                    if choice in _PAID_FORMS:
                        elected = choice
                    else:
                        missing.add("election")

            def measure(day: str, begin: str = begin, schedule: _Schedule = schedule) -> int:
                return _counted_days(schedule.day_count, begin, day)

            to_accreted = to_unpaid = to_shares = ZERO
            for part_from, part_to, terms in parts:
                assert terms.rate is not None
                if not terms.rate:
                    continue
                span = measure(part_to) - measure(part_from)
                if kind == "regular":
                    assert per_year is not None
                    growth = terms.rate / per_year * Fraction(span, measure(nominal))
                else:
                    growth = terms.rate * Fraction(span, basis)
                form = terms.form
                if form == ELECTION:
                    form = elected or terms.default
                if form == ACCRETE:
                    to_accreted += growth
                elif form == CASH and terms.cumulative:
                    to_unpaid += growth
                    first_part = holds_start and part_from == begin
                    walk.cash_events.update(
                        n
                        for n in inside
                        if held(events[n]["eventDate"], part_from, part_to, first_part)
                    )
                elif form == SHARES and terms.cumulative:
                    to_shares += growth

            earning = accreted + unpaid
            accreted += earning * to_accreted
            unpaid += earning * to_unpaid
            if to_shares:
                if kind == "simple":
                    # No period says which part of the accrual an issue of shares covered.
                    if any(events[n]["eventKind"] == PIK_ISSUE for n in inside):
                        walk.not_modeled = True
                    unissued += base * to_shares
                elif (to == as_of and to < nominal) or last_issue is None or to > last_issue:
                    unissued += base * to_shares
            paid = ZERO
            for n in inside:
                if events[n]["eventKind"] != PAID:
                    continue
                amount = _amount(events[n].get("dividendPerShare"), "a dividend per share")
                if amount is None:
                    missing.add("dividendPerShare")
                else:
                    paid += amount
            unpaid = max(unpaid - paid, ZERO)
    walk.accreted, walk.unpaid, walk.unissued = accreted, unpaid, unissued
    return walk


def _accrual_answer(walk: _Walk) -> Row:
    reason = TERM_MISSING if walk.missing else NOT_MODELED if walk.not_modeled else None
    there = reason is None
    return {
        "accreted": walk.accreted if there else None,
        "accrued": walk.accrued if there else None,
        "unpaid": walk.unpaid if there else None,
        "unissued": walk.unissued if there else None,
        "reason": reason,
        "missing": _listed(walk.missing),
    }


def security_accrual(inp: Row) -> Row:
    """Rule 15.1 on a base the caller states: the accreted and the accrued amount per share."""
    as_of = inp["asOf"]
    versions = [
        _dividend_terms(raw, _amount(raw["base"], "a base"), "base")
        for raw in _in_effect(inp["versions"], as_of)
    ]
    return _accrual_answer(_walk(versions, _read(inp["events"], as_of), as_of))


def _class_terms(raw: Row) -> _Terms:
    """The dividend terms of a class version: its base is the stated amount or the issue price."""
    kind = _code(
        raw["preferenceBase"],
        (ISSUE_PRICE, ISSUE_PRICE_AND_ACCRUED, STATED_AMOUNT),
        "preference_base",
    )
    if kind is None:
        return _dividend_terms(raw, None, "preferenceBase")
    if kind == STATED_AMOUNT:
        stated = _amount(raw["preferenceStatedAmount"], "a stated amount")
        return _dividend_terms(raw, stated, "preferenceStatedAmount")
    issue_price = _amount(raw["originalIssuePrice"], "an issue price")
    return _dividend_terms(raw, issue_price, "originalIssuePrice")


def _compounded(rate: Fraction, days: int) -> Fraction:
    """(1 + rate) to the power of days / 365: exact over whole years, to sixty digits otherwise."""
    years, rest = divmod(days, 365)
    if rest == 0:
        return (1 + rate) ** years
    with localcontext() as context:
        context.prec = 60
        grown = (1 + Decimal(rate.numerator) / Decimal(rate.denominator)) ** (
            Decimal(days) / Decimal(365)
        )
    return Fraction(grown)


def security_preference(inp: Row) -> Row:
    """Rule 15.1 for a class as the record holds it: its accrual and its preference per share."""
    as_of = inp["asOf"]
    raw_versions = _in_effect(inp["versions"], as_of)
    events = _read(inp["events"], as_of)
    walk = _walk([_class_terms(raw) for raw in raw_versions], events, as_of)
    answer: Row = {
        "value": None,
        "unfloored": None,
        "accruedCounted": None,
        "declaredUnpaid": None,
        "minimumMultipleAmount": None,
        "minimumReturnAmount": None,
        "reason": None,
        "missing": [],
        "accrual": _accrual_answer(walk),
    }

    def without(reason: str, missing: set[str]) -> Row:
        return {**answer, "reason": reason, "missing": _listed(missing)}

    if not raw_versions:
        return without(TERM_MISSING, {"terms"})
    current = raw_versions[-1]
    missing: set[str] = set()
    multiple = _amount(current["preferenceMultiple"], "a preference multiple")
    kind = current["preferenceBase"]
    issue_price = _amount(current["originalIssuePrice"], "an issue price")
    stated = _amount(current["preferenceStatedAmount"], "a stated amount")
    floor_multiple = _amount(current["minimumMultiple"], "a minimum multiple")
    floor_rate = _amount(current["minimumReturnRate"], "a minimum return")
    floored = floor_multiple is not None or floor_rate is not None
    if multiple is None:
        missing.add("preferenceMultiple")
    if kind is None:
        missing.add("preferenceBase")
    elif kind == STATED_AMOUNT and stated is None:
        missing.add("preferenceStatedAmount")
    if (floored or kind in (ISSUE_PRICE, ISSUE_PRICE_AND_ACCRUED)) and issue_price is None:
        missing.add("originalIssuePrice")
    issued = [event["eventDate"] for event in events if event["eventKind"] == ISSUANCE]
    if floor_rate is not None and not issued:
        missing.add("firstIssue")
    rates = [_amount(raw["dividendRate"], "a dividend rate") for raw in raw_versions]
    counts = False
    if any(rate is None or rate > 0 for rate in rates):
        # A class that may have accrued must say whether what it accrued is paid first.
        if current["accruedInPreference"] is None:
            missing.add("accruedInPreference")
        counts = current["accruedInPreference"] is True
    if counts:
        missing |= walk.missing
    declared = paid = paid_in_all = ZERO
    for n, event in enumerate(events):
        if event["eventKind"] not in (DECLARED, PAID):
            continue
        amount = _amount(event.get("dividendPerShare"), "a dividend per share")
        if amount is None:
            missing.add("dividendPerShare")
            continue
        if event["eventKind"] == PAID:
            paid_in_all += amount
        if counts and n in walk.cash_events:
            # The unpaid balance of a cumulative cash dividend already holds these.
            continue
        if event["eventKind"] == DECLARED:
            declared += amount
        else:
            paid += amount
    if missing:
        return without(TERM_MISSING, missing)
    if counts and walk.not_modeled:
        return without(NOT_MODELED, set())
    if floored and paid_in_all > 0:
        return without(MINIMUM_AFTER_CASH, set())

    assert multiple is not None
    accrued = walk.accrued if counts else ZERO
    if kind == STATED_AMOUNT:
        assert stated is not None
        core = multiple * stated + accrued
    elif kind == ISSUE_PRICE_AND_ACCRUED:
        assert issue_price is not None
        core = multiple * (issue_price + accrued)
    else:
        assert issue_price is not None
        core = multiple * issue_price + accrued
    declared_unpaid = max(declared - paid, ZERO)
    unfloored = core + declared_unpaid
    floors: list[Fraction] = []
    by_multiple = by_return = None
    if floor_multiple is not None:
        assert issue_price is not None
        by_multiple = floor_multiple * issue_price
        floors.append(by_multiple)
    if floor_rate is not None:
        assert issue_price is not None
        days = (parse(as_of) - parse(min(issued))).days
        by_return = issue_price * _compounded(floor_rate, days)
        floors.append(by_return)
    return {
        **answer,
        "value": max([unfloored, *floors]),
        "unfloored": unfloored,
        "accruedCounted": accrued,
        "declaredUnpaid": declared_unpaid,
        "minimumMultipleAmount": by_multiple,
        "minimumReturnAmount": by_return,
    }


# ---- 15.2 Dividends paid in shares ----


def _rounded_down(value: Fraction, places: int) -> Fraction:
    scale = 10**places
    return Fraction((value * scale).numerator // (value * scale).denominator, scale)


def pik_share_dividend(inp: Row) -> Row:
    """Rule 15.2: the shares one holding is issued for a period, and the cash in lieu."""
    held = _amount(inp["held"], "shares held")
    assert held is not None
    part = Fraction(inp["fraction"]["numerator"])
    whole = Fraction(inp["fraction"]["denominator"])
    if part < 0 or whole <= 0:
        raise SecuritiesError("the fraction of a period needs a part of zero or more of a whole")
    base = _amount(inp["base"], "a base")
    rate = _amount(inp["dividendRate"], "a dividend rate")
    price = _divisor(inp["pikIssuePrice"], "a PIK issue price")
    rule = _code(
        inp["fractionalShareRule"],
        (ROUND_DOWN_CASH, ROUND_HALF_UP, KEEP_FRACTIONS),
        "fractional_rule",
    )
    places = _places(inp["fractionalPlaces"], 8, "the places of a fractional rule")

    def answer(figures: tuple[Fraction, ...] | None, missing: set[str]) -> Row:
        amount, exact, issued, cash = figures or (None, None, None, None)
        return {
            "amount": amount,
            "exact": exact,
            "issued": issued,
            "cashInLieu": cash,
            "reason": TERM_MISSING if missing else None,
            "missing": _listed(missing),
        }

    if rate is None:
        return answer(None, {"dividendRate"})
    if rate == 0:
        # A rate of zero issues nothing, whatever else is recorded.
        return answer((ZERO, ZERO, ZERO, ZERO), set())
    missing: set[str] = set()
    if base is None:
        missing.add("base")
    if price is None:
        missing.add("pikIssuePrice")
    if rule is None:
        missing.add("fractionalShareRule")
    elif rule != KEEP_FRACTIONS and places is None:
        missing.add("fractionalPlaces")
    if missing:
        return answer(None, missing)
    assert base is not None and price is not None
    amount = held * base * rate * part / whole
    exact = amount / price
    if rule == KEEP_FRACTIONS:
        return answer((amount, exact, exact, ZERO), set())
    assert places is not None
    if rule == ROUND_HALF_UP:
        return answer((amount, exact, half_up(exact, places), ZERO), set())
    issued = _rounded_down(exact, places)
    return answer((amount, exact, issued, cents((exact - issued) * price)), set())


# ---- 15.3 Conversion ratio and as-converted shares ----


def conversion_ratio(inp: Row) -> Row:
    """Rule 15.3: common shares per share on a date, from a price or as the documents state it."""
    as_of = inp["asOf"]
    raw_versions = _in_effect(inp["versions"], as_of)
    events = _read(inp["events"], as_of)
    target = inp["targetSecurityType"]

    def answer(
        ratio: Fraction | None,
        price: Fraction | None,
        numerator: Fraction | None,
        stated: bool | None,
        reason: str | None,
        missing: set[str],
    ) -> Row:
        return {
            "ratio": ratio,
            "price": price,
            "numerator": numerator,
            "stated": stated,
            "reason": reason,
            "missing": _listed(missing),
        }

    if not raw_versions:
        return answer(None, None, None, None, TERM_MISSING, {"terms"})
    current = raw_versions[-1]
    price = _divisor(current["conversionPrice"], "a conversion price")
    stated = _divisor(current["conversionRatioStated"], "a stated conversion ratio")
    if price is not None and stated is not None:
        raise SecuritiesError("a class records a conversion price or a stated ratio, never both")
    treatment = _code(
        current["accruedOnConversion"],
        (FORFEITED, CONVERTS, PAID_ON_CONVERSION),
        "accrued_on_conversion",
    )
    kind = _code(
        current["conversionNumerator"],
        (NUMERATOR_ISSUE_PRICE, NUMERATOR_STATED_AMOUNT),
        "conversion_numerator",
    )
    issue_price = _amount(current["originalIssuePrice"], "an issue price")
    stated_amount = _amount(current["preferenceStatedAmount"], "a stated amount")
    rates = [_amount(raw["dividendRate"], "a dividend rate") for raw in raw_versions]
    adjustments = [event for event in events if event["eventKind"] == ADJUSTMENT]
    # The latest adjustment states the price unless a later version of the terms restates it.
    adjusted = bool(adjustments) and adjustments[-1]["eventDate"] >= current["effectiveFrom"]

    missing: set[str] = set()
    if price is None and stated is None:
        missing.add("conversionPrice")
    if target is None:
        missing.add("underlyingClassId")
    if treatment is None:
        if any(rate is None for rate in rates):
            missing.add("dividendRate")
        if any(rate for rate in rates):
            missing.add("accruedOnConversion")
    converts = treatment == CONVERTS
    numerator: Fraction | None = None
    not_modeled = False
    if stated is not None:
        if adjusted:
            missing.add("conversionRatioStated")
        if converts:
            missing.add("conversionPrice")
    if price is not None:
        if adjusted:
            price = _divisor(adjustments[-1].get("newConversionPrice"), "a conversion price")
            if price is None:
                missing.add("newConversionPrice")
        if kind is None:
            missing.add("conversionNumerator")
        elif kind == NUMERATOR_ISSUE_PRICE:
            numerator = issue_price
            if numerator is None:
                missing.add("originalIssuePrice")
        else:
            numerator = stated_amount
            if numerator is None:
                missing.add("preferenceStatedAmount")
        if converts:
            if any(rate is None for rate in rates):
                missing.add("dividendRate")
            elif any(rates):
                walk = _walk([_class_terms(raw) for raw in raw_versions], events, as_of)
                missing |= walk.missing
                not_modeled = walk.not_modeled
                if numerator is not None and not walk.missing:
                    numerator += walk.accrued
    if missing:
        return answer(None, None, None, None, TERM_MISSING, missing)
    if target != COMMON or not_modeled:
        return answer(None, None, None, None, NOT_MODELED, set())
    if stated is not None:
        return answer(stated, None, None, True, None, set())
    assert price is not None and numerator is not None
    return answer(numerator / price, price, numerator, False, None, set())


def as_converted_shares(shares: str, ratio: Fraction) -> Fraction:
    count = _amount(shares, "a share count")
    assert count is not None
    return count * ratio


def conversion_ratio_words(ratio: Fraction) -> str:
    """A ratio as a page prints it: "2:1" when whole at ten places, else to four decimals."""
    held = half_up(ratio, 10)
    if held.denominator == 1:
        return f"{held.numerator}:1"
    shown = half_up(held, 4)
    whole, part = divmod(shown.numerator * (10**4 // shown.denominator), 10**4)
    return f"{whole}.{part:04d}:1"


# ---- 15.4 Anti-dilution adjustment ----

_COUNTS = (
    ("commonOutstanding", None),
    ("preferredAsConverted", "antiDilutionCountsPreferred"),
    ("optionsOutstanding", "antiDilutionCountsOptions"),
    ("unissuedPool", "antiDilutionCountsPool"),
    ("warrantsOutstanding", "antiDilutionCountsWarrants"),
)


def anti_dilution_adjustment(inp: Row) -> Row:
    """Rule 15.4: the conversion price a class's protection proposes after an issue."""
    before = _divisor(inp["conversionPrice"], "a conversion price")
    numerator = _amount(inp["numerator"], "a conversion numerator")
    issued = _amount(inp["issue"]["shares"], "the shares of an issue")
    issue_price = _amount(inp["issue"]["price"], "the price of an issue")
    assert issued is not None and issue_price is not None
    kind = _code(
        inp["antiDilution"], (NO_PROTECTION, FULL_RATCHET, WEIGHTED_AVERAGE), "anti_dilution"
    )
    places = _places(inp["conversionPricePlaces"], 10, "the place of a conversion price")
    counts = {name: _amount(inp[name], "a share count") for name, _ in _COUNTS}

    def answer(
        price: Fraction | None,
        counted: Fraction | None,
        reason: str | None,
        missing: set[str],
    ) -> Row:
        there = price is not None and numerator is not None and before is not None
        return {
            "priceAfter": price,
            "ratio": numerator / price if price is not None and numerator is not None else None,
            "adjusted": price != before if there else None,
            "countedBefore": counted,
            "reason": reason,
            "missing": _listed(missing),
        }

    missing: set[str] = set()
    if before is None:
        missing.add("conversionPrice")
    if numerator is None:
        missing.add("conversionNumerator")
    if kind is None:
        missing.add("antiDilution")
    if missing:
        return answer(None, None, TERM_MISSING, missing)
    assert before is not None
    if kind == NO_PROTECTION or issued == 0 or issue_price >= before:
        return answer(before, None, None, set())
    counted: Fraction | None = None
    if kind == FULL_RATCHET:
        after = issue_price
    else:
        total = ZERO
        for name, flag in _COUNTS:
            if flag is not None and inp[flag] is None:
                missing.add(flag)
            elif flag is None or inp[flag]:
                count = counts[name]
                if count is None:
                    missing.add(name)
                else:
                    total += count
        if missing:
            return answer(None, None, TERM_MISSING, missing)
        counted = total
        exact = (before * total + issued * issue_price) / (total + issued)
        after = half_up(exact, 10 if places is None else places)
    if after == 0:
        # A price of nothing divides nothing: shares issued for nothing are not an issue this
        # rule prices.
        return answer(None, None, NOT_MODELED, set())
    return answer(after, counted, None, set())


# ---- Cases: one case of a golden file or of the cross-check, answered as it travels ----

_DIVIDEND_KEYS = (
    "dividendRate",
    "dividendForm",
    "dividendElectionDefault",
    "dividendCumulative",
    "compounding",
    "dayCount",
    "accrualStartDate",
    "firstCompoundingDate",
)
_CLASS_BASE_KEYS = ("originalIssuePrice", "preferenceBase", "preferenceStatedAmount")
ACCRUAL_KEYS = ("base", *_DIVIDEND_KEYS)
PREFERENCE_KEYS = (
    *_CLASS_BASE_KEYS,
    "preferenceMultiple",
    "accruedInPreference",
    "minimumMultiple",
    "minimumReturnRate",
    *_DIVIDEND_KEYS,
)
CONVERSION_KEYS = (
    *_CLASS_BASE_KEYS,
    *_DIVIDEND_KEYS,
    "conversionPrice",
    "conversionRatioStated",
    "conversionNumerator",
    "accruedOnConversion",
)


def recorded(version: Row, keys: tuple[str, ...]) -> Row:
    """A version as a case states it: a term it does not state is not recorded.

    A key no rule knows is a mistake in the case, never a term quietly left out.
    """
    unknown = sorted(set(version) - {"effectiveFrom", *keys})
    if unknown:
        raise ValueError(f"a case states an unknown term: {unknown}")
    return {**dict.fromkeys(keys), **version}


def accrual_case(case: Row) -> Row:
    """A case of rule 15.1: on a stated base (rule "accrual") or a class as recorded."""
    on_a_base = case["rule"] == "accrual"
    keys = ACCRUAL_KEYS if on_a_base else PREFERENCE_KEYS
    inp = {
        "asOf": case["asOf"],
        "versions": [recorded(version, keys) for version in case["versions"]],
        "events": case["events"],
    }
    answer: Row = as_it_travels(security_accrual(inp) if on_a_base else security_preference(inp))
    return answer


def pik_case(case: Row) -> Row:
    """A case of rule 15.2: one period, or several, each paid on the holding the last one left."""
    terms = {key: value for key, value in case.items() if key not in ("name", "repeat")}
    if case.get("repeat") is None:
        one: Row = as_it_travels(pik_share_dividend(terms))
        return one
    held = _amount(terms["held"], "shares held")
    assert held is not None
    cash = ZERO
    issued: list[Fraction] = []
    for _ in range(case["repeat"]):
        # The holding stays exact from one period to the next.
        answer = pik_share_dividend({**terms, "held": held})
        issued.append(answer["issued"])
        cash += answer["cashInLieu"]
        held += answer["issued"]
    chain: Row = as_it_travels({"issued": issued, "held": held, "cashInLieu": cash})
    return chain


def conversion_case(case: Row) -> Row:
    """A case of rule 15.3 (rule "conversion") or 15.4, with the ratio as a page prints it."""
    if case["rule"] != "conversion":
        terms = {key: value for key, value in case.items() if key not in ("name", "rule")}
        proposed = anti_dilution_adjustment(terms)
        ratio = proposed["ratio"]
        words = None if ratio is None else conversion_ratio_words(ratio)
        after: Row = as_it_travels({**proposed, "words": words})
        return after
    answer = conversion_ratio(
        {
            "asOf": case["asOf"],
            "versions": [recorded(version, CONVERSION_KEYS) for version in case["versions"]],
            "events": case["events"],
            "targetSecurityType": case["targetSecurityType"],
        }
    )
    ratio, shares = answer["ratio"], case["shares"]
    converted: Row = as_it_travels(
        {
            **answer,
            "words": None if ratio is None else conversion_ratio_words(ratio),
            "asConverted": None
            if ratio is None or shares is None
            else as_converted_shares(shares, ratio),
        }
    )
    return converted
