"""Securities held in a company: rules 15.1 to 15.7 and 15.10 of docs/08 section 15, in exact
fractions.

What a class of shares has accrued and what it is owed first in a sale (15.1), a dividend paid in
shares (15.2), the conversion ratio (15.3), the price an anti-dilution clause proposes (15.4), the
shares outstanding and ours on a date (15.5), ownership (15.6), the waterfall at one company
value (15.7) and cost per share (15.10). Every figure is a fraction, rounded only where its rule
rounds (shares to a class's places, cash in lieu to the cent, an adjusted price to its place) and
where it travels; a count is set against zero, another count or a tolerance at the eight places
a count is recorded with. A power to a part of a year has no fraction, so the minimum return is
worked to sixty digits. Nothing here shares code with the TypeScript library, and nothing is
assumed: a term the record does not hold gives no figure, and the answer names the term.
"""

from __future__ import annotations

import calendar
from collections.abc import Callable
from dataclasses import dataclass, field
from decimal import Decimal, localcontext
from fractions import Fraction
from itertools import pairwise
from typing import Any

from calc_check.dates import add_months, parse
from calc_check.suggestion import cents, half_up, travels

Row = dict[str, Any]

COMMON = "security_type.common"
PREFERRED = "security_type.preferred"
LOAN_NOTE = "security_type.shareholder_loan_note"
OTHER = "security_type.other"
PROFITS_INTEREST = "security_type.profits_interest"
SECURITY_TYPES = frozenset(
    f"security_type.{kind}"
    for kind in (
        "common",
        "preferred",
        "shareholder_loan_note",
        "convertible_note",
        "safe",
        "warrant",
        "option",
        "profits_interest",
        "other",
    )
)
# The kinds counted one a unit when fully diluted: each is over the class its terms name.
_UNITS_OVER_A_CLASS = frozenset(
    f"security_type.{kind}" for kind in ("warrant", "option", "profits_interest")
)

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
SPLIT = "capital_event_kind.split"
CONVERSION = "capital_event_kind.conversion"
GRANT = "capital_event_kind.option_grant"
EXERCISE = "capital_event_kind.option_exercise"
EXPIRY = "capital_event_kind.option_expiry"
FORFEITURE = "capital_event_kind.option_forfeiture"
POOL_CHANGE = "capital_event_kind.pool_change"
# The kinds that change a count, in the order rule 15.5 applies the events of one date; a split
# multiplies its class's count and the others add the change they record.
_COUNT_ORDER = tuple(
    f"capital_event_kind.{kind}"
    for kind in (
        "issuance",
        "option_grant",
        "pik_shares",
        "option_exercise",
        "conversion",
        "split",
        "redemption",
        "repurchase",
        "cancellation",
        "option_expiry",
        "option_forfeiture",
        "unexplained_difference",
    )
)
_COUNT_KINDS = frozenset(_COUNT_ORDER) - {SPLIT}
# The kinds that change no count follow, in the order of the taxonomy.
_KIND_ORDER = (
    *_COUNT_ORDER,
    *(
        f"capital_event_kind.{kind}"
        for kind in (
            "dividend_declared",
            "dividend_paid",
            "anti_dilution_adjustment",
            "transfer",
            "pool_change",
            "dividend_election",
        )
    ),
)
EVENT_KINDS = frozenset(_KIND_ORDER)

PURCHASE = "movement_kind.purchase"
MOVEMENT_KINDS = frozenset(
    f"movement_kind.{kind}"
    for kind in (
        "purchase",
        "pik_shares",
        "conversion_in",
        "conversion_out",
        "split",
        "exercise_in",
        "exercise_out",
        "transfer_in",
        "transfer_out",
        "sale",
        "redemption",
        "cancellation",
    )
)
DIRECT = "held_via.direct"
VEHICLE = "held_via.vehicle"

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
    "convertible",
    "reservedUnissuedOptions",
    "poolAfter",
    "shares",
    "counterClassId",
    "counterShares",
    "splitFrom",
    "splitTo",
    "seniorityRank",
    "participation",
    "participationCapMultiple",
    "participationCapBasis",
    "exercisePrice",
    "participationThreshold",
    "saleRepaymentMultiple",
)

TERM_MISSING = "term_missing"
NOT_MODELED = "instrument_not_modeled"
MINIMUM_AFTER_CASH = "minimum_after_cash"
STACK_INCOMPLETE = "stack_incomplete"
NO_VEHICLE_SHARE = "no_vehicle_share"
RIGHT_NOT_MODELED = "right_not_modeled"
NO_RESIDUAL_HOLDER = "no_residual_holder"
NO_SHARES_HELD = "no_shares_held"
NO_COST = "no_cost"

ZERO = Fraction(0)
# The places a count is recorded with, and the most a fractional rule keeps (15.2): a split can
# leave a part of a share no table and no event can state, and it is no difference.
_COUNT_PLACES = 8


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
    """The events dated on or before a date, in the order of rule 15.5: by date, then by the
    sequence the documents give (events without one last), then by kind, then by record key."""
    for event in events:
        parse(event["eventDate"])
        if event["eventKind"] not in EVENT_KINDS:
            raise SecuritiesError(f"not a code of capital_event_kind: {event['eventKind']}")
        _amount(event.get("dividendPerShare"), "a dividend per share")
        _divisor(event.get("newConversionPrice"), "a conversion price")
        _amount(event.get("poolAfter"), "an unissued pool")
        _factors(event)
    return sorted(
        (event for event in events if event["eventDate"] <= as_of),
        key=lambda event: (
            event["eventDate"],
            event.get("sequence") is None,
            event.get("sequence") or 0,
            _KIND_ORDER.index(event["eventKind"]),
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


# ---- 15.5 Shares outstanding and holdings on a date ----


def _signed(raw: str | Fraction | None) -> Fraction | None:
    """A change the record states with its sign; nothing stays nothing."""
    return None if raw is None else Fraction(raw)


def _factors(event: Row) -> tuple[Fraction, Fraction] | None:
    """The factors of a split, from and to; both or neither."""
    split_from = _divisor(event.get("splitFrom"), "a split factor")
    split_to = _divisor(event.get("splitTo"), "a split factor")
    if split_from is None or split_to is None:
        if split_from is not None or split_to is not None:
            raise SecuritiesError("a split records both its factors or neither")
        return None
    return split_from, split_to


def _lacks(found: dict[tuple[str, str], set[str]]) -> list[Row]:
    """What records lack, in one order: the table, then events, then classes, each by its key."""
    order = {"table": 0, "event": 1, "class": 2}
    return [
        {"record": record, "key": key, "terms": _listed(terms)}
        for (record, key), terms in sorted(
            found.items(), key=lambda item: (order[item[0][0]], item[0][1])
        )
    ]


def _finding(
    code: str, class_id: str | None, shares: Fraction | None, event_key: str | None = None
) -> Row:
    return {"code": code, "classId": class_id, "eventKey": event_key, "shares": shares}


def _capital_events(events: list[Row], as_of: str) -> list[Row]:
    """The events of a company's stack on or before a date, in the order of rule 15.5."""
    for event in events:
        if event.get("classId") is None and event["eventKind"] != POOL_CHANGE:
            raise SecuritiesError("an event names its class unless it is a pool change")
    return _read(events, as_of)


def _table(raw: Row) -> Row:
    """A capitalization table as the record holds it: its counts by class and its pool."""
    parse(raw["asOfDate"])
    if not isinstance(raw["isComplete"], bool):
        raise SecuritiesError("a table is complete or partial")
    counts: dict[str, Fraction] = {}
    for line in raw["lines"]:
        count = _amount(line["outstanding"], "shares outstanding")
        if count is None or line["classId"] in counts:
            raise SecuritiesError("a table lists a class once, with its count")
        counts[line["classId"]] = count
    return {
        "asOfDate": raw["asOfDate"],
        "isComplete": raw["isComplete"],
        "pool": _amount(raw["reservedUnissuedOptions"], "an unissued pool"),
        "counts": counts,
    }


def _tables(raw: list[Row]) -> list[Row]:
    """The Current tables of a position, earliest first; one table a date."""
    tables = sorted((_table(table) for table in raw), key=lambda table: table["asOfDate"])
    dates = [table["asOfDate"] for table in tables]
    if len(set(dates)) != len(dates):
        raise SecuritiesError("two tables are dated one day")
    return tables


def _rolled(table: Row, events: list[Row]) -> Row:
    """A table rolled forward by the events after its date (the events are already up to a date)."""
    counts: dict[str, Fraction] = dict(table["counts"])
    complete: bool = table["isComplete"]
    pool: Fraction | None = table["pool"]
    pool_lacks: dict[tuple[str, str], set[str]] = (
        {} if pool is not None else {("table", table["asOfDate"]): {"reservedUnissuedOptions"}}
    )
    lacks: dict[tuple[str, str], set[str]] = {}

    def change(class_id: str, by: Fraction) -> None:
        # A partial table gives a count only for the classes it lists.
        if complete or class_id in counts:
            counts[class_id] = counts.get(class_id, ZERO) + by

    for event in events:
        if event["eventDate"] <= table["asOfDate"]:
            continue
        kind, key = event["eventKind"], event["key"]
        # Every kind but a pool change names its class (the events were read as a stack's).
        class_id: str = event.get("classId") or ""
        if kind == SPLIT:
            factors = _factors(event)
            if factors is None:
                lacks.setdefault(("event", key), set()).update({"splitFrom", "splitTo"})
            elif complete or class_id in counts:
                counts[class_id] = counts.get(class_id, ZERO) * factors[1] / factors[0]
        elif kind in _COUNT_KINDS:
            shares = _signed(event.get("shares"))
            if shares is None:
                lacks.setdefault(("event", key), set()).add("shares")
            else:
                change(class_id, shares)
            counter = event.get("counterClassId")
            if kind == CONVERSION and counter is None:
                lacks.setdefault(("event", key), set()).add("counterClassId")
            if kind in (CONVERSION, EXERCISE) and counter is not None:
                received = _signed(event.get("counterShares"))
                if received is None:
                    lacks.setdefault(("event", key), set()).add("counterShares")
                else:
                    change(counter, received)
            if kind == GRANT and pool is not None and shares is not None:
                pool -= shares
        if kind in (EXPIRY, FORFEITURE, POOL_CHANGE):
            # The pool is a level the company's notice states: unknown until one states it.
            pool = _amount(event.get("poolAfter"), "an unissued pool")
            pool_lacks = {} if pool is not None else {("event", key): {"poolAfter"}}

    if lacks:
        return {
            "tableDate": table["asOfDate"],
            "complete": complete,
            "classes": [],
            "pool": None,
            "reason": TERM_MISSING,
            "missing": _lacks(lacks),
            "poolMissing": [],
            "findings": [],
        }
    findings = [
        _finding("class_below_zero", class_id, count)
        for class_id, count in sorted(counts.items())
        if half_up(count, _COUNT_PLACES) < 0
    ]
    if pool is not None and half_up(pool, _COUNT_PLACES) < 0:
        findings.append(_finding("pool_below_zero", None, pool))
    return {
        "tableDate": table["asOfDate"],
        "complete": complete,
        "classes": [
            {"classId": class_id, "outstanding": count}
            for class_id, count in sorted(counts.items())
        ],
        "pool": pool,
        "reason": None,
        "missing": [],
        "poolMissing": _lacks(pool_lacks),
        "findings": findings,
    }


_NO_TABLE: Row = {
    "tableDate": None,
    "complete": None,
    "classes": [],
    "pool": None,
    "reason": STACK_INCOMPLETE,
    "missing": [],
    "poolMissing": [],
    "findings": [],
}


def shares_outstanding(inp: Row) -> Row:
    """Rule 15.5: the latest table on or before a date, rolled forward by the events after it."""
    as_of = inp["asOf"]
    parse(as_of)
    tables = [table for table in _tables(inp["tables"]) if table["asOfDate"] <= as_of]
    events = _capital_events(inp["events"], as_of)
    if not tables:
        return dict(_NO_TABLE)
    return _rolled(tables[-1], events)


def table_tie_out(inp: Row) -> Row:
    """Rule 15.5's tie-out: a staged table against the table before it, rolled to its date."""
    staged = _table(inp["staged"])
    tolerance = _amount(inp["toleranceShares"], "a tolerance")
    if tolerance is None:
        raise SecuritiesError("the tie-out needs its tolerance")
    earlier = [table for table in _tables(inp["tables"]) if table["asOfDate"] < staged["asOfDate"]]
    events = _capital_events(inp["events"], staged["asOfDate"])
    answer: Row = {
        "previousDate": None,
        "ties": None,
        "differences": [],
        "poolDifference": None,
        "notCompared": [],
        "poolCompared": False,
        "reason": STACK_INCOMPLETE,
        "missing": [],
    }
    if not earlier:
        return answer
    previous = earlier[-1]
    rolled = _rolled(previous, events)
    answer["previousDate"] = previous["asOfDate"]
    if rolled["reason"] is not None:
        return {**answer, "reason": rolled["reason"], "missing": rolled["missing"]}
    before = {row["classId"]: row["outstanding"] for row in rolled["classes"]}
    stated: dict[str, Fraction] = staged["counts"]
    differences: list[Row] = []
    not_compared: list[str] = []
    for class_id in sorted({*before, *stated}):
        was = before.get(class_id, ZERO if previous["isComplete"] else None)
        now = stated.get(class_id, ZERO if staged["isComplete"] else None)
        if was is None or now is None:
            not_compared.append(class_id)
            continue
        difference = half_up(now - was, _COUNT_PLACES)
        if abs(difference) > tolerance:
            differences.append(
                {"classId": class_id, "rolled": was, "stated": now, "difference": difference}
            )
    pool_difference: Row | None = None
    compared = rolled["pool"] is not None and staged["pool"] is not None
    if compared:
        difference = half_up(staged["pool"] - rolled["pool"], _COUNT_PLACES)
        if abs(difference) > tolerance:
            pool_difference = {
                "rolled": rolled["pool"],
                "stated": staged["pool"],
                "difference": difference,
            }
    return {
        **answer,
        "ties": not differences and pool_difference is None,
        "differences": differences,
        "poolDifference": pool_difference,
        "notCompared": not_compared,
        "poolCompared": compared,
        "reason": None,
    }


@dataclass
class _Held:
    """Our movements of one class to a date: held directly, and by the vehicle we hold through."""

    direct: Fraction = ZERO
    direct_cost: Fraction = ZERO
    vehicle: Fraction = ZERO
    vehicle_cost: Fraction = ZERO
    through_vehicle: bool = False


def _movements(movements: list[Row], as_of: str) -> list[Row]:
    """Our Current movements on or before a date, by date and then record key."""
    for movement in movements:
        parse(movement["movementDate"])
        _code(movement["movementKind"], MOVEMENT_KINDS, "movement_kind")
        _code(movement["heldVia"], (DIRECT, VEHICLE), "held_via")
        if movement["heldVia"] is None or movement["movementKind"] is None:
            raise SecuritiesError("a movement states its kind and how it is held")
        shares = _signed(movement["shares"])
        if shares is None or shares == 0 or _signed(movement["cost"]) is None:
            raise SecuritiesError("a movement states its shares, which are not zero, and its cost")
    return sorted(
        (movement for movement in movements if movement["movementDate"] <= as_of),
        key=lambda movement: (movement["movementDate"], movement["key"]),
    )


def _tally(movements: list[Row]) -> dict[str, _Held]:
    held: dict[str, _Held] = {}
    for movement in movements:
        mine = held.setdefault(movement["classId"], _Held())
        shares, cost = Fraction(movement["shares"]), Fraction(movement["cost"])
        if movement["heldVia"] == VEHICLE:
            mine.vehicle += shares
            mine.vehicle_cost += cost
            mine.through_vehicle = True
        else:
            mine.direct += shares
            mine.direct_cost += cost
    return held


def _share_of_vehicle(interests: list[Row], as_of: str) -> tuple[Fraction, str] | None:
    """The latest Current share of the vehicle on or before a date, with its date."""
    dates = [interest["asOfDate"] for interest in interests]
    for day in dates:
        parse(day)
    if len(set(dates)) != len(dates):
        raise SecuritiesError("two shares of the vehicle are dated one day")
    for interest in interests:
        share = _amount(interest["shareOfVehicle"], "a share of the vehicle")
        if share is None or not 0 < share <= 1:
            raise SecuritiesError("a share of the vehicle is above 0 and at most 1")
    known = sorted(
        (interest for interest in interests if interest["asOfDate"] <= as_of),
        key=lambda interest: interest["asOfDate"],
    )
    return (Fraction(known[-1]["shareOfVehicle"]), known[-1]["asOfDate"]) if known else None


def holdings_on_date(inp: Row) -> Row:
    """Rule 15.5: our shares by class on a date, held directly and by look-through."""
    as_of = inp["asOf"]
    parse(as_of)
    held = _tally(_movements(inp["movements"], as_of))
    share = _share_of_vehicle(inp["vehicleInterests"], as_of)
    classes: list[Row] = []
    for class_id, mine in sorted(held.items()):
        look_through: Fraction | None = ZERO
        if mine.through_vehicle:
            look_through = None if share is None else mine.vehicle * share[0]
        classes.append(
            {
                "classId": class_id,
                "direct": mine.direct,
                "viaVehicle": mine.vehicle,
                "lookThrough": look_through,
                "held": None if look_through is None else mine.direct + look_through,
            }
        )
    lacking = any(row["held"] is None for row in classes)
    return {
        "classes": classes,
        "shareOfVehicle": None if share is None else share[0],
        "shareDate": None if share is None else share[1],
        "reason": NO_VEHICLE_SHARE if lacking else None,
    }


def holding_findings(holdings: Row, outstanding: Row | None) -> list[Row]:
    """A holding below zero, and one above what its class has outstanding (rule 15.5)."""
    findings: list[Row] = []
    counts: dict[str, Fraction] | None = None
    complete = False
    if outstanding is not None and outstanding["reason"] is None:
        counts = {row["classId"]: row["outstanding"] for row in outstanding["classes"]}
        complete = outstanding["complete"]
    for row in holdings["classes"]:
        for shares in (row["direct"], row["viaVehicle"]):
            if half_up(shares, _COUNT_PLACES) < 0:
                findings.append(_finding("holding_below_zero", row["classId"], shares))
        if counts is None:
            continue
        count = counts.get(row["classId"], ZERO if complete else None)
        # Ours and the vehicle's are each a holder's count on the register.
        registered = row["direct"] + row["viaVehicle"]
        if count is not None and half_up(registered - count, _COUNT_PLACES) > 0:
            findings.append(_finding("holding_above_outstanding", row["classId"], registered))
    return findings


def _splits(events: list[Row], as_of: str) -> tuple[list[tuple[str, Fraction]], list[Row]]:
    """The splits of a class on or before a date: each one's date and what a per-share amount is
    multiplied by (split_from / split_to), and the splits that state no factors."""
    found: list[tuple[str, Fraction]] = []
    lacking: list[Row] = []
    for event in _read(events, as_of):
        if event["eventKind"] != SPLIT:
            continue
        factors = _factors(event)
        if factors is None:
            lacking.append(event)
        else:
            found.append((event["eventDate"], factors[0] / factors[1]))
    return found, lacking


def _since(splits: list[tuple[str, Fraction]], dated: str) -> Fraction:
    """What a per-share figure dated a day is multiplied by: every split after that day."""
    factor = Fraction(1)
    for day, by in splits:
        if dated < day:
            factor *= by
    return factor


_OWN_PER_SHARE = (
    "originalIssuePrice",
    "preferenceStatedAmount",
    "pikIssuePrice",
    "exercisePrice",
    "participationThreshold",
)


def restated_for_splits(inp: Row) -> Row:
    """Rule 15.5: the per-share terms and event figures of a class, restated for the splits on or
    before a date. A class's own splits restate its per-share amounts and its stated ratio; the
    splits of the class it converts into restate its conversion prices and its stated ratio."""
    as_of = inp["asOf"]
    parse(as_of)
    own, own_lacking = _splits(inp["events"], as_of)
    under, under_lacking = _splits(inp["underlyingEvents"], as_of)
    if own_lacking or under_lacking:
        lacks: dict[tuple[str, str], set[str]] = {
            ("event", event["key"]): {"splitFrom", "splitTo"}
            for event in (*own_lacking, *under_lacking)
        }
        return {"versions": None, "events": None, "missing": _lacks(lacks)}

    def scaled(row: Row, key: str, what: str, by: Fraction, divides: bool = False) -> None:
        value = (_divisor if divides else _amount)(row.get(key), what)
        if value is not None:
            row[key] = value * by

    versions: list[Row] = []
    for raw in inp["versions"]:
        version = dict(raw)
        parse(version["effectiveFrom"])
        mine = _since(own, version["effectiveFrom"])
        theirs = _since(under, version["effectiveFrom"])
        for key in _OWN_PER_SHARE:
            scaled(version, key, "a per-share amount", mine)
        scaled(version, "conversionRatioStated", "a stated conversion ratio", mine / theirs, True)
        scaled(version, "conversionPrice", "a conversion price", theirs, True)
        scaled(version, "saleConversionPrice", "a sale conversion price", theirs, True)
        versions.append(version)
    events: list[Row] = []
    for raw in inp["events"]:
        event = dict(raw)
        scaled(event, "dividendPerShare", "a dividend per share", _since(own, event["eventDate"]))
        scaled(
            event,
            "newConversionPrice",
            "a conversion price",
            _since(under, event["eventDate"]),
            True,
        )
        events.append(event)
    return {"versions": versions, "events": events, "missing": []}


def _classes(raw: list[Row]) -> dict[str, Row]:
    """The classes of a stack by id; each of a type of its domain, once."""
    classes: dict[str, Row] = {}
    for cls in raw:
        if cls["securityType"] not in SECURITY_TYPES:
            raise SecuritiesError(f"not a code of security_type: {cls['securityType']}")
        if cls["id"] in classes:
            raise SecuritiesError("a class is on record once")
        classes[cls["id"]] = cls
    return classes


def _on_record(classes: dict[str, Row], *names: str | None) -> None:
    for name in names:
        if name is not None and name not in classes:
            raise SecuritiesError("a record names a class that is not on record")


def _stack_on_record(inp: Row, classes: dict[str, Row]) -> None:
    """Every class a table, an event, a movement or a version of a stack names is on record."""
    for table in inp["tables"]:
        _on_record(classes, *(line["classId"] for line in table["lines"]))
    for event in inp["events"]:
        _on_record(classes, event.get("classId"), event.get("counterClassId"))
    _on_record(classes, *(movement["classId"] for movement in inp["movements"]))
    for cls in classes.values():
        _on_record(classes, *(version["underlyingClassId"] for version in cls["versions"]))


def split_findings(inp: Row) -> list[Row]:
    """Rule 15.5: a split of a class without the same split of an option, a warrant or a profits
    interest over it. The class a version names on the split's date is the one it is over."""
    classes = _classes(inp["classes"])
    events = _capital_events(inp["events"], "9999-12-31")
    splits = [event for event in events if event["eventKind"] == SPLIT]
    findings: list[Row] = []
    for split in splits:
        factors = _factors(split)
        if factors is None:
            continue
        for class_id, cls in sorted(classes.items()):
            if cls["securityType"] not in _UNITS_OVER_A_CLASS:
                continue
            versions = _in_effect(cls["versions"], split["eventDate"])
            if not versions or versions[-1]["underlyingClassId"] != split["classId"]:
                continue
            matched = any(
                other["classId"] == class_id
                and other["eventDate"] == split["eventDate"]
                and (theirs := _factors(other)) is not None
                and theirs[1] / theirs[0] == factors[1] / factors[0]
                for other in splits
            )
            if not matched:
                findings.append(_finding("split_without_companion", class_id, None, split["key"]))
    return findings


# ---- 15.6 Fully diluted shares and ownership ----


def _measure(reason: str | None, units: list[Fraction], ours: list[Fraction | None]) -> Row:
    """One ownership measure: its total, our units and our fraction, or the first reason."""
    if reason is not None:
        return {"total": None, "ours": None, "ownership": None, "reason": reason}
    total = sum(units, ZERO)
    mine = ZERO
    for count in ours:
        if count is None:
            return {"total": total, "ours": None, "ownership": None, "reason": NO_VEHICLE_SHARE}
        mine += count
    return {"total": total, "ours": mine, "ownership": mine / total, "reason": None}


def ownership_on_date(inp: Row) -> Row:
    """Rule 15.6: the as-converted and fully diluted totals of a stack and our two fractions."""
    as_of = inp["asOf"]
    classes = _classes(inp["classes"])
    outstanding = shares_outstanding(inp)
    holdings = holdings_on_date(inp)
    _stack_on_record(inp, classes)
    held = {row["classId"]: row["held"] for row in holdings["classes"]}

    def events_of(class_id: str) -> list[Row]:
        return [event for event in inp["events"] if event.get("classId") == class_id]

    # What the as-converted measure lacks, and what the fully diluted one lacks beyond it.
    lacks: dict[tuple[str, str], set[str]] = {}
    diluted_lacks: dict[tuple[str, str], set[str]] = {}
    not_modeled: set[str] = set()
    diluted_not_modeled: set[str] = set()
    for lacking in outstanding["missing"]:
        lacks.setdefault((lacking["record"], lacking["key"]), set()).update(lacking["terms"])
    for lacking in outstanding["poolMissing"]:
        diluted_lacks.setdefault((lacking["record"], lacking["key"]), set()).update(
            lacking["terms"]
        )

    rows: list[Row] = []
    common = ZERO
    for line in outstanding["classes"]:
        class_id, count = line["classId"], line["outstanding"]
        cls = classes[class_id]
        kind = cls["securityType"]
        # Common shares a unit counts as when converted, and what it adds when fully diluted.
        converted: Fraction | None = ZERO
        beyond: Fraction | None = ZERO
        ratio: Fraction | None = None
        if half_up(count, _COUNT_PLACES) <= 0 or kind == LOAN_NOTE:
            # A class with no units outstanding is left out, and its terms are not needed.
            pass
        elif kind == COMMON:
            converted = Fraction(1)
            common += count
        elif kind == OTHER:
            not_modeled.add(class_id)
            converted = None
        elif kind in _UNITS_OVER_A_CLASS:
            beyond = None
            versions = _in_effect(cls["versions"], as_of)
            target = versions[-1]["underlyingClassId"] if versions else None
            if not versions:
                diluted_lacks.setdefault(("class", class_id), set()).add("terms")
            elif target is None:
                diluted_lacks.setdefault(("class", class_id), set()).add("underlyingClassId")
            elif classes[target]["securityType"] != COMMON:
                diluted_not_modeled.add(class_id)
            else:
                beyond = Fraction(1)
        else:
            converted, terms, lacking_events, unmodeled = _per_unit(cls, classes, events_of, as_of)
            if terms:
                lacks.setdefault(("class", class_id), set()).update(terms)
            for lacking in lacking_events:
                lacks.setdefault((lacking["record"], lacking["key"]), set()).update(
                    lacking["terms"]
                )
            if unmodeled:
                not_modeled.add(class_id)
            ratio = converted or None
        ours = held.get(class_id, ZERO)
        rows.append(
            {
                "classId": class_id,
                "securityType": kind,
                "outstanding": count,
                "ratio": ratio,
                "asConverted": None if converted is None else count * converted,
                "fullyDiluted": None
                if converted is None or beyond is None
                else count * (converted + beyond),
                "ours": ours,
                "perUnit": (converted, beyond),
            }
        )

    pool = outstanding["pool"]
    if pool is not None and half_up(pool, _COUNT_PLACES) < 0:
        # A pool rolled below zero: the change that enlarged it is not on record.
        diluted_lacks.setdefault(("table", outstanding["tableDate"]), set()).add("poolAfter")
    incomplete = (
        outstanding["reason"] == STACK_INCOMPLETE
        or outstanding["complete"] is False
        or any(finding["code"] == "class_below_zero" for finding in outstanding["findings"])
    )

    def first(lacking: bool, unmodeled: bool) -> str | None:
        if incomplete:
            return STACK_INCOMPLETE
        if lacking:
            return TERM_MISSING
        if unmodeled:
            return NOT_MODELED
        return NO_RESIDUAL_HOLDER if common == 0 else None

    def ours_in(row: Row, per_unit: Fraction | None) -> Fraction | None:
        """Our units of a class in a measure; a class that counts for nothing needs no holding."""
        if not per_unit:
            return ZERO
        return None if row["ours"] is None else row["ours"] * per_unit

    reason = first(bool(lacks), bool(not_modeled))
    diluted_reason = first(
        bool(lacks) or bool(diluted_lacks) or pool is None,
        bool(not_modeled) or bool(diluted_not_modeled),
    )
    as_converted = _measure(
        reason,
        [row["asConverted"] for row in rows] if reason is None else [],
        [ours_in(row, row["perUnit"][0]) for row in rows],
    )
    fully_diluted = _measure(
        diluted_reason,
        [*(row["fullyDiluted"] for row in rows), pool] if diluted_reason is None else [],
        [ours_in(row, part) for row in rows for part in row["perUnit"]],
    )
    merged: dict[tuple[str, str], set[str]] = {}
    for source in (lacks, diluted_lacks):
        for key, terms in source.items():
            merged.setdefault(key, set()).update(terms)
    return {
        "tableDate": outstanding["tableDate"],
        "classes": [{key: value for key, value in row.items() if key != "perUnit"} for row in rows],
        "pool": pool,
        "asConverted": as_converted,
        "fullyDiluted": fully_diluted,
        "missing": _lacks(merged),
        "notModeled": sorted(not_modeled | diluted_not_modeled),
        "findings": [*outstanding["findings"], *holding_findings(holdings, outstanding)],
    }


def _per_unit(
    cls: Row, classes: dict[str, Row], events_of: Callable[[str], list[Row]], as_of: str
) -> tuple[Fraction | None, set[str], list[Row], bool]:
    """Common shares per unit of a preferred class, a convertible note or a SAFE on a date: zero
    for a class that does not convert, rule 15.3 for one that does, and for a note or a SAFE its
    unit of face amount and what it has accrued over its sale conversion price (rule 15.7).

    Beside the count: the terms the class lacks, the splits that state no factors, and whether
    the class is of a kind the rules do not model.
    """
    kind = cls["securityType"]
    versions = _in_effect(cls["versions"], as_of)
    if not versions:
        return None, {"terms"}, [], False
    current = versions[-1]
    target = current["underlyingClassId"]
    target_type = None if target is None else classes[target]["securityType"]
    if current["convertible"] is None:
        return None, {"convertible"}, [], False
    if current["convertible"] is False:
        return ZERO, set(), [], False
    if kind != PREFERRED and current["saleConversionPrice"] is None:
        return None, set(), [], True
    restated = restated_for_splits(
        {
            "asOf": as_of,
            "versions": cls["versions"],
            "events": events_of(cls["id"]),
            "underlyingEvents": [] if target is None else events_of(target),
        }
    )
    if restated["versions"] is None:
        return None, set(), restated["missing"], False
    if kind == PREFERRED:
        answer = conversion_ratio(
            {
                "asOf": as_of,
                "versions": restated["versions"],
                "events": restated["events"],
                "targetSecurityType": target_type,
            }
        )
        return answer["ratio"], set(answer["missing"]), [], answer["reason"] == NOT_MODELED
    accrual = security_accrual(
        {
            "asOf": as_of,
            "versions": [{**version, "base": "1"} for version in restated["versions"]],
            "events": restated["events"],
        }
    )
    terms = set(accrual["missing"])
    if target is None:
        terms.add("underlyingClassId")
    if terms:
        return None, terms, [], False
    if accrual["reason"] == NOT_MODELED or target_type != COMMON:
        return None, set(), [], True
    price = _divisor(
        _in_effect(restated["versions"], as_of)[-1]["saleConversionPrice"],
        "a sale conversion price",
    )
    assert price is not None
    return (1 + accrual["accrued"]) / price, set(), [], False


# ---- 15.7 The waterfall at one company value ----

CLAIM = "claim"
RESIDUAL = "residual"
THRESHOLD = "threshold"
NO_PARTICIPATION = "participation.none"
FULL_PARTICIPATION = "participation.full"
CAPPED_PARTICIPATION = "participation.capped"
_PARTICIPATION = (NO_PARTICIPATION, FULL_PARTICIPATION, CAPPED_PARTICIPATION)
CAP_ON_TOTAL = "cap_basis.total"
CAP_ON_PARTICIPATION = "cap_basis.participation_only"
_CAP_BASES = (CAP_ON_TOTAL, CAP_ON_PARTICIPATION)

# One who shares the residual: a weight, the price it starts at and the price it stops at.
_Part = tuple[Fraction, Fraction, Fraction | None]


@dataclass
class _Layer:
    """One class of a stack as the allocation reads it: its units and its amounts per unit."""

    class_id: str
    security_type: str | None
    role: str
    units: Fraction
    ours: Fraction | None
    rank: int | None = None
    claim: Fraction = ZERO
    participation: str = NO_PARTICIPATION
    # What a capped class may take beyond its claim; nothing for a class with no cap.
    headroom: Fraction | None = None
    ratio: Fraction | None = None
    convertible: bool = False
    kept: Fraction = ZERO
    strike: Fraction = ZERO

    @property
    def always_converted(self) -> bool:
        """Converted at every value: what it keeps when converted is more than its whole claim."""
        return self.convertible and self.kept > self.claim

    @property
    def threshold(self) -> Fraction | None:
        """The price above which the class converts; nothing for a class that never converts
        (it does not convert, or it shares in full and gives up a claim to do it) and for one
        converted at every value."""
        if not self.convertible or self.always_converted or self.ratio is None:
            return None
        if self.participation == FULL_PARTICIPATION:
            return None
        return (self.claim + (self.headroom or ZERO) - self.kept) / self.ratio

    @property
    def stops_at(self) -> Fraction | None:
        """The price at which a capped class stops sharing while it is not converted."""
        if self.headroom is None or self.ratio is None:
            return None
        return self.headroom / self.ratio


def _rank(raw: object) -> int | None:
    if raw is None:
        return None
    if not isinstance(raw, int) or isinstance(raw, bool) or raw < 1:
        raise SecuritiesError("a rank is a whole number from 1")
    return raw


def _layer(raw: Row) -> _Layer:
    """A class of a prepared stack; what a role needs is stated, and no figure is below zero."""
    role = _code(raw["role"], (CLAIM, RESIDUAL, THRESHOLD), "the roles of a waterfall")
    units = _amount(raw["units"], "units outstanding")
    if role is None or units is None:
        raise SecuritiesError("a class of a waterfall states its role and its units")
    layer = _Layer(raw["classId"], raw["securityType"], role, units, _signed(raw["ours"]))
    if role == RESIDUAL:
        return layer
    if role == THRESHOLD:
        strike = _amount(raw["strike"], "a threshold")
        if strike is None:
            raise SecuritiesError("a class that takes what is above a threshold states it")
        layer.strike = strike
        return layer
    rank = _rank(raw["rank"])
    claim = _amount(raw["claim"], "a claim")
    participation = _code(raw["participation"], _PARTICIPATION, "participation")
    convertible = raw["convertible"]
    if rank is None or claim is None or participation is None or not isinstance(convertible, bool):
        raise SecuritiesError(
            "a claim states its rank, its amount, its participation and whether it converts"
        )
    ratio = _divisor(raw["ratio"], "a ratio")
    if ratio is None and (convertible or participation != NO_PARTICIPATION):
        raise SecuritiesError("a class that converts or participates states its ratio")
    if participation == CAPPED_PARTICIPATION:
        cap = _amount(raw["cap"], "a cap")
        basis = _code(raw["capBasis"], _CAP_BASES, "cap_basis")
        if cap is None or basis is None:
            raise SecuritiesError("a capped class states its cap and what the cap is on")
        layer.headroom = max(cap - claim, ZERO) if basis == CAP_ON_TOTAL else cap
    layer.rank, layer.claim, layer.participation = rank, claim, participation
    layer.ratio, layer.convertible = ratio, convertible
    layer.kept = _amount(raw["kept"], "an amount kept on conversion") or ZERO
    return layer


def _claims_paid(
    value: Fraction, layers: list[_Layer], converted: set[str]
) -> tuple[list[Fraction], Fraction]:
    """Step 1 of an allocation: what each class is paid on its claim, rank by rank, and the
    residual. A converted class claims only what it keeps; a rank that cannot be paid in full is
    paid in proportion to the amounts claimed."""
    claims = [
        ZERO
        if layer.role != CLAIM
        else layer.units * (layer.kept if layer.class_id in converted else layer.claim)
        for layer in layers
    ]
    paid = [ZERO] * len(layers)
    left = value
    for rank in sorted({layer.rank or 0 for layer in layers if layer.role == CLAIM}):
        members = [
            n for n, layer in enumerate(layers) if layer.role == CLAIM and layer.rank == rank
        ]
        total = sum((claims[n] for n in members), ZERO)
        if total <= left:
            for n in members:
                paid[n] = claims[n]
            left -= total
        else:
            for n in members:
                paid[n] = claims[n] * left / total
            left = ZERO
    return paid, left


def _parts(layers: list[_Layer], converted: set[str]) -> list[_Part | None]:
    """Step 2's participants, class by class: nothing for a class that takes its claim alone."""
    parts: list[_Part | None] = []
    for layer in layers:
        if layer.role == RESIDUAL:
            parts.append((layer.units, ZERO, None))
        elif layer.role == THRESHOLD:
            parts.append((layer.units, layer.strike, None))
        elif layer.ratio is None or (
            layer.class_id not in converted and layer.participation == NO_PARTICIPATION
        ):
            parts.append(None)
        elif layer.class_id in converted or layer.participation == FULL_PARTICIPATION:
            parts.append((layer.units * layer.ratio, ZERO, None))
        else:
            parts.append((layer.units * layer.ratio, ZERO, layer.stops_at))
    return parts


def _share(part: _Part | None, price: Fraction) -> Fraction:
    """What one participant takes at a price: its weight on the price above where it starts,
    up to where it stops."""
    if part is None:
        return ZERO
    weight, start, stop = part
    reach = price if stop is None else min(price, stop)
    return weight * max(reach - start, ZERO)


def _price(parts: list[_Part | None], residual: Fraction) -> Fraction:
    """The price per common share at which the participants take the residual: walk the
    segments between the kinks up from zero and solve on the first one whose end reaches it."""
    if residual == 0:
        return ZERO
    sharing = [part for part in parts if part is not None]
    kinks = sorted(
        {start for _, start, _ in sharing if start > 0}
        | {stop for _, _, stop in sharing if stop is not None and stop > 0}
    )
    taken = low = ZERO
    for kink in kinks:
        slope = sum(
            (
                weight
                for weight, start, stop in sharing
                if start <= low and (stop is None or stop > low)
            ),
            ZERO,
        )
        reach = taken + slope * (kink - low)
        if reach >= residual:
            return low + (residual - taken) / slope
        taken, low = reach, kink
    # Past the last kink every participant without a cap shares, the common shares among them.
    slope = sum((weight for weight, _, stop in sharing if stop is None), ZERO)
    return low + (residual - taken) / slope


def _allocated(
    value: Fraction, layers: list[_Layer], converted: set[str]
) -> tuple[Fraction, Fraction, list[Fraction], list[Fraction]]:
    """An allocation for a set of converted classes: the price, the residual, and what each
    class is paid on its claim and takes of the residual."""
    paid, residual = _claims_paid(value, layers, converted)
    parts = _parts(layers, converted)
    price = _price(parts, residual)
    return price, residual, paid, [_share(part, price) for part in parts]


_NO_ALLOCATION: Row = {
    "price": None,
    "residual": None,
    "converted": [],
    "classes": [],
    "ourPayout": None,
    "oursReason": None,
}


def _layers(classes: list[Row]) -> list[_Layer]:
    """The classes of a prepared stack that have units outstanding, each in it once."""
    layers: list[_Layer] = []
    seen: set[str] = set()
    for raw in classes:
        if raw["classId"] in seen:
            raise SecuritiesError("a class is in a waterfall once")
        seen.add(raw["classId"])
        layer = _layer(raw)
        # A class with no units outstanding is left out.
        if layer.units > 0:
            layers.append(layer)
    return layers


def allocate_waterfall(inp: Row) -> Row:
    """Rule 15.7 on a prepared stack: who converts at a company value, the price per common
    share, and what each class and our holding are paid."""
    value = _amount(inp["value"], "a company value")
    if value is None:
        raise SecuritiesError("a waterfall states the company value")
    layers = _layers(inp["classes"])
    if not any(layer.role == RESIDUAL for layer in layers):
        return {**_NO_ALLOCATION, "reason": NO_RESIDUAL_HOLDER}

    always = sorted(
        (layer for layer in layers if layer.always_converted),
        key=lambda layer: (layer.rank or 0, layer.class_id),
    )
    converted = [layer.class_id for layer in always]
    candidates = sorted(
        (threshold, layer.rank or 0, layer.class_id)
        for layer in layers
        if (threshold := layer.threshold) is not None
    )
    for threshold, _, class_id in candidates:
        # A class exactly at its threshold does not convert, and no later one does.
        if _allocated(value, layers, set(converted))[0] <= threshold:
            break
        converted.append(class_id)
    price, residual, paid, shared = _allocated(value, layers, set(converted))

    rows: list[Row] = []
    ours_total: Fraction | None = ZERO
    for layer, claim_paid, share in zip(layers, paid, shared, strict=True):
        payout = claim_paid + share
        ours = None if layer.ours is None else payout * layer.ours / layer.units
        ours_total = None if ours is None or ours_total is None else ours_total + ours
        is_claim = layer.role == CLAIM
        rows.append(
            {
                "classId": layer.class_id,
                "securityType": layer.security_type,
                "role": layer.role,
                "units": layer.units,
                "rank": layer.rank,
                "claim": layer.claim if is_claim else None,
                "ratio": layer.ratio,
                "strike": layer.strike if layer.role == THRESHOLD else None,
                "convertsAbove": layer.threshold,
                "sharesUpTo": layer.stops_at,
                "converted": layer.class_id in converted,
                "claimPaid": claim_paid,
                "shared": share,
                "payout": payout,
                "perUnit": payout / layer.units,
                "ours": layer.ours,
                "ourPayout": ours,
            }
        )
    return {
        "price": price,
        "residual": residual,
        "converted": converted,
        "classes": rows,
        "ourPayout": ours_total,
        "oursReason": NO_VEHICLE_SHARE if ours_total is None else None,
        "reason": None,
    }


def claim_total(raw: Row) -> Fraction | None:
    """A claim's total: what one class of a prepared stack is owed in all before the residual is
    shared, its units times its claim a unit; nothing for a class that is no claim, whatever
    claim it states, as the allocation reads it."""
    role = _code(raw["role"], (CLAIM, RESIDUAL, THRESHOLD), "the roles of a waterfall")
    units = _amount(raw["units"], "units outstanding")
    if role is None or units is None:
        raise SecuritiesError("a class of a waterfall states its role and its units")
    if role != CLAIM:
        return None
    claim = _amount(raw["claim"], "a claim")
    if claim is None:
        raise SecuritiesError("a claim states its amount")
    return units * claim


@dataclass
class _Gaps:
    """What keeps a stack from a waterfall: the terms records lack and the classes no rule
    models."""

    lacks: dict[tuple[str, str], set[str]] = field(default_factory=dict)
    not_modeled: set[str] = field(default_factory=set)

    def lack(self, class_id: str, *terms: str) -> None:
        if terms:
            self.lacks.setdefault(("class", class_id), set()).update(terms)

    def merge(self, lacking: list[Row]) -> None:
        for found in lacking:
            self.lacks.setdefault((found["record"], found["key"]), set()).update(found["terms"])


def _strike(
    cls: Row,
    classes: dict[str, Row],
    events_of: Callable[[str], list[Row]],
    as_of: str,
    gaps: _Gaps,
) -> Fraction | None:
    """What an option, a warrant or a profits interest takes the price above: its exercise
    price, or for a profits interest its threshold less what the class it shares with was paid
    a unit after the profits interest was first issued, never below zero."""
    class_id = cls["id"]
    versions = _in_effect(cls["versions"], as_of)
    if not versions:
        gaps.lack(class_id, "terms")
        return None
    restated = restated_for_splits(
        {
            "asOf": as_of,
            "versions": cls["versions"],
            "events": events_of(class_id),
            "underlyingEvents": [],
        }
    )
    if restated["versions"] is None:
        gaps.merge(restated["missing"])
        return None
    current = _in_effect(restated["versions"], as_of)[-1]
    profits = cls["securityType"] == PROFITS_INTEREST
    term = "participationThreshold" if profits else "exercisePrice"
    stated = _amount(current[term], "a threshold")
    target = current["underlyingClassId"]
    if stated is None:
        gaps.lack(class_id, term)
    if target is None:
        gaps.lack(class_id, "underlyingClassId")
        return None
    if classes[target]["securityType"] != COMMON:
        gaps.not_modeled.add(class_id)
        return None
    if stated is None or not profits:
        return stated
    theirs = restated_for_splits(
        {"asOf": as_of, "versions": [], "events": events_of(target), "underlyingEvents": []}
    )
    if theirs["events"] is None:
        gaps.merge(theirs["missing"])
        return None
    paid = [event for event in _read(theirs["events"], as_of) if event["eventKind"] == PAID]
    if not paid:
        return stated
    issued = [
        event["eventDate"]
        for event in _read(events_of(class_id), as_of)
        if event["eventKind"] in (ISSUANCE, GRANT)
    ]
    if not issued:
        gaps.lack(class_id, "firstIssue")
        return None
    distributed: Fraction | None = ZERO
    for event in paid:
        if event["eventDate"] <= min(issued):
            continue
        amount = _amount(event.get("dividendPerShare"), "a dividend per share")
        if amount is None:
            gaps.merge([{"record": "event", "key": event["key"], "terms": ["dividendPerShare"]}])
            distributed = None
        elif distributed is not None:
            distributed += amount
    return None if distributed is None else max(stated - distributed, ZERO)


def _claim(
    cls: Row,
    classes: dict[str, Row],
    events_of: Callable[[str], list[Row]],
    as_of: str,
    gaps: _Gaps,
    row: Row,
) -> None:
    """A loan note, a preferred class, a convertible note or a SAFE as the allocation reads it:
    its rank, its claim a unit, how it participates and what it converts into."""
    class_id, kind = cls["id"], cls["securityType"]
    versions = _in_effect(cls["versions"], as_of)
    if not versions:
        gaps.lack(class_id, "terms")
        return
    target = versions[-1]["underlyingClassId"]
    restated = restated_for_splits(
        {
            "asOf": as_of,
            "versions": cls["versions"],
            "events": events_of(class_id),
            "underlyingEvents": [] if target is None else events_of(target),
        }
    )
    if restated["versions"] is None:
        gaps.merge(restated["missing"])
        return
    current = _in_effect(restated["versions"], as_of)[-1]
    row["rank"] = _rank(current["seniorityRank"])
    if row["rank"] is None:
        gaps.lack(class_id, "seniorityRank")
    participation = _code(current["participation"], _PARTICIPATION, "participation")
    convertible = current["convertible"]
    stated_terms = {"asOf": as_of, "events": restated["events"]}

    def converts() -> None:
        ratio, terms, lacking_events, unmodeled = _per_unit(cls, classes, events_of, as_of)
        gaps.lack(class_id, *terms)
        gaps.merge(lacking_events)
        if unmodeled or ratio == 0:
            # A unit that converts into nothing is no conversion a rule models.
            gaps.not_modeled.add(class_id)
        elif ratio is not None:
            row["ratio"], row["convertible"] = ratio, True

    if kind != PREFERRED:
        multiple = _divisor(current["saleRepaymentMultiple"], "a sale repayment multiple")
        if multiple is None:
            gaps.lack(class_id, "saleRepaymentMultiple")
        # A note and a SAFE are counted in units of face amount: the base of the accrual is 1.
        accrual = security_accrual(
            {**stated_terms, "versions": [{**v, "base": "1"} for v in restated["versions"]]}
        )
        gaps.lack(class_id, *accrual["missing"])
        if accrual["reason"] == NOT_MODELED or participation not in (None, NO_PARTICIPATION):
            gaps.not_modeled.add(class_id)
        elif accrual["reason"] is None and multiple is not None:
            row["claim"] = (1 + accrual["accrued"]) * multiple
        row["participation"] = NO_PARTICIPATION
        if kind != LOAN_NOTE:
            if convertible is None:
                gaps.lack(class_id, "convertible")
            elif convertible:
                converts()
        return

    preference = security_preference({**stated_terms, "versions": restated["versions"]})
    if preference["reason"] == TERM_MISSING:
        gaps.lack(class_id, *preference["missing"])
    elif preference["reason"] is not None:
        # An accrual no rule models, or a minimum return after cash was paid.
        gaps.not_modeled.add(class_id)
    row["claim"] = preference["value"]
    row["participation"] = participation
    if participation is None:
        gaps.lack(class_id, "participation")
    elif participation == CAPPED_PARTICIPATION:
        multiple = _divisor(current["participationCapMultiple"], "a cap multiple")
        basis = _code(current["participationCapBasis"], _CAP_BASES, "cap_basis")
        issue_price = _amount(current["originalIssuePrice"], "an issue price")
        for term, there in (
            ("participationCapMultiple", multiple),
            ("participationCapBasis", basis),
            ("originalIssuePrice", issue_price),
        ):
            if there is None:
                gaps.lack(class_id, term)
        if multiple is not None and issue_price is not None:
            row["capBasis"], row["cap"] = basis, multiple * issue_price
            if basis == CAP_ON_TOTAL and preference["value"] is not None:
                # A cap on the total counts the dividends the preference counts.
                row["cap"] += preference["accruedCounted"] + preference["declaredUnpaid"]
    if convertible is None:
        gaps.lack(class_id, "convertible")
    elif convertible:
        converts()
        if current["accruedOnConversion"] == PAID_ON_CONVERSION:
            accrual = preference["accrual"]
            gaps.lack(class_id, *accrual["missing"])
            if accrual["reason"] == NOT_MODELED:
                gaps.not_modeled.add(class_id)
            elif accrual["reason"] is None:
                row["kept"] = accrual["accrued"]
    elif participation in (FULL_PARTICIPATION, CAPPED_PARTICIPATION):
        # A class that shares without converting shares at the ratio its documents state.
        ratio = _divisor(current["conversionRatioStated"], "a stated conversion ratio")
        if ratio is None:
            gaps.lack(class_id, "conversionRatioStated")
        if target is None:
            gaps.lack(class_id, "underlyingClassId")
        elif classes[target]["securityType"] != COMMON:
            gaps.not_modeled.add(class_id)
        else:
            row["ratio"] = ratio


def waterfall_stack(inp: Row) -> Row:
    """Rule 15.7's stack on a date: every class with units outstanding as the allocation reads
    it, with our units, or the first reason the stack gives no waterfall."""
    as_of = inp["asOf"]
    classes = _classes(inp["classes"])
    outstanding = shares_outstanding(inp)
    holdings = holdings_on_date(inp)
    _stack_on_record(inp, classes)
    held = {row["classId"]: row["held"] for row in holdings["classes"]}

    def events_of(class_id: str) -> list[Row]:
        return [event for event in inp["events"] if event.get("classId") == class_id]

    gaps = _Gaps()
    gaps.merge(outstanding["missing"])
    rights: set[str] = set()
    rows: list[Row] = []
    for line in outstanding["classes"]:
        class_id, count = line["classId"], line["outstanding"]
        if half_up(count, _COUNT_PLACES) <= 0:
            # A class with no units outstanding is left out, and its terms are not needed.
            continue
        cls = classes[class_id]
        kind = cls["securityType"]
        row: Row = {
            "classId": class_id,
            "securityType": kind,
            "role": CLAIM,
            "units": count,
            "ours": held.get(class_id, ZERO),
            "rank": None,
            "claim": None,
            "participation": None,
            "capBasis": None,
            "cap": None,
            "ratio": None,
            "convertible": False,
            "kept": None,
            "strike": None,
        }
        versions = _in_effect(cls["versions"], as_of)
        for right in (versions[-1]["rights"] if versions else None) or []:
            if not isinstance(right["affectsWaterfall"], bool):
                raise SecuritiesError("a right states whether it changes the waterfall")
            if right["affectsWaterfall"]:
                rights.add(class_id)
        if kind == COMMON:
            row["role"] = RESIDUAL
        elif kind == OTHER:
            gaps.not_modeled.add(class_id)
        elif kind in _UNITS_OVER_A_CLASS:
            row["role"] = THRESHOLD
            row["strike"] = _strike(cls, classes, events_of, as_of, gaps)
        else:
            _claim(cls, classes, events_of, as_of, gaps, row)
        rows.append(row)

    incomplete = (
        outstanding["reason"] == STACK_INCOMPLETE
        or outstanding["complete"] is False
        or any(finding["code"] == "class_below_zero" for finding in outstanding["findings"])
    )
    reason: str | None = None
    if incomplete:
        reason = STACK_INCOMPLETE
    elif gaps.lacks:
        reason = TERM_MISSING
    elif gaps.not_modeled:
        reason = NOT_MODELED
    elif rights:
        reason = RIGHT_NOT_MODELED
    elif not any(row["role"] == RESIDUAL for row in rows):
        reason = NO_RESIDUAL_HOLDER
    return {
        "tableDate": outstanding["tableDate"],
        "classes": rows if reason is None else [],
        "reason": reason,
        "missing": _lacks(gaps.lacks),
        "notModeled": sorted(gaps.not_modeled),
        "rightsNotModeled": sorted(rights),
        "findings": [*outstanding["findings"], *holding_findings(holdings, outstanding)],
    }


def waterfall_on_date(inp: Row) -> Row:
    """Rule 15.7 for a company as the record holds it: the stack on a date, allocated at one
    company value. A stack that gives no waterfall gives no part of one."""
    value = _amount(inp["value"], "a company value")
    if value is None:
        raise SecuritiesError("a waterfall states the company value")
    stack = waterfall_stack(inp)
    beside = {key: stack[key] for key in ("missing", "notModeled", "rightsNotModeled", "findings")}
    if stack["reason"] is not None:
        return {
            "tableDate": stack["tableDate"],
            "value": value,
            **_NO_ALLOCATION,
            "reason": stack["reason"],
            **beside,
        }
    allocation = allocate_waterfall({"value": value, "classes": stack["classes"]})
    return {"tableDate": stack["tableDate"], "value": value, **allocation, **beside}


# ---- 15.8 The payoff curve ----

START = "start"
RANK_WHOLE = "rank_whole"
RESIDUAL_STARTS = "residual_starts"
TAKES_ABOVE = "takes_above"
CAP_REACHED = "cap_reached"
CONVERTS_ABOVE = "converts_above"
END = "end"


@dataclass
class _Knot:
    """One breakpoint of a stack: the company value, the price per common share there, the
    classes converted, what each class is paid and what changes."""

    value: Fraction
    price: Fraction
    converted: set[str]
    payouts: list[Fraction]
    changes: list[Row]


def _change(code: str, class_id: str | None = None, rank: int | None = None) -> Row:
    return {"code": code, "classId": class_id, "rank": rank}


def _converted_at(layers: list[_Layer], price: Fraction) -> set[str]:
    """The classes converted at a price: those converted at every value, and each candidate
    whose threshold is below the price (one exactly at its threshold has not converted)."""
    return {
        layer.class_id
        for layer in layers
        if layer.always_converted
        or ((threshold := layer.threshold) is not None and threshold < price)
    }


def _paid_at(layers: list[_Layer], price: Fraction) -> _Knot:
    """V(P) of rule 15.8: every claim whole (a converted class claims what it keeps) and the
    participants' take at the price, class by class."""
    converted = _converted_at(layers, price)
    payouts = [
        (
            layer.units * (layer.kept if layer.class_id in converted else layer.claim)
            if layer.role == CLAIM
            else ZERO
        )
        + _share(part, price)
        for layer, part in zip(layers, _parts(layers, converted), strict=True)
    ]
    return _Knot(sum(payouts, ZERO), price, converted, payouts, [])


def _breakpoints(layers: list[_Layer]) -> list[_Knot]:
    """The breakpoints of a stack with a residual holder, each value once and increasing: zero,
    each rank whole with nothing converted but a class converted at every value, and V(P) at
    zero, every strike, every cap reached and every conversion threshold."""
    always = {layer.class_id for layer in layers if layer.always_converted}
    knots = [_Knot(ZERO, ZERO, always, [ZERO] * len(layers), [_change(START)])]

    def place(knot: _Knot, changes: list[Row]) -> None:
        if knot.value == knots[-1].value:
            knots[-1].changes.extend(changes)
        else:
            knot.changes = changes
            knots.append(knot)

    total = ZERO
    for rank in sorted({layer.rank or 0 for layer in layers if layer.role == CLAIM}):
        total += sum(
            (
                layer.units * (layer.kept if layer.class_id in always else layer.claim)
                for layer in layers
                if layer.role == CLAIM and layer.rank == rank
            ),
            ZERO,
        )
        paid, _ = _claims_paid(total, layers, always)
        place(_Knot(total, ZERO, always, paid, []), [_change(RANK_WHOLE, rank=rank)])

    kinks: dict[Fraction, list[Row]] = {ZERO: [_change(RESIDUAL_STARTS)]}

    def kink(code: str, layer: _Layer, price: Fraction | None) -> None:
        if price is not None:
            kinks.setdefault(price, []).append(_change(code, layer.class_id))

    for layer in layers:
        kink(TAKES_ABOVE, layer, layer.strike if layer.role == THRESHOLD else None)
    for layer in layers:
        kink(CAP_REACHED, layer, None if layer.always_converted else layer.stops_at)
    for layer in layers:
        kink(CONVERTS_ABOVE, layer, layer.threshold)
    for price in sorted(kinks):
        place(_paid_at(layers, price), kinks[price])
    return knots


def _ours(layers: list[_Layer], payouts: list[Fraction]) -> list[Fraction | None]:
    """Our part of each class's payout: its payout times our units over the class's units."""
    return [
        None if layer.ours is None else payout * layer.ours / layer.units
        for layer, payout in zip(layers, payouts, strict=True)
    ]


def _total(parts: list[Fraction | None]) -> Fraction | None:
    """Our total, which has no figure when a class's part has none."""
    total = ZERO
    for part in parts:
        if part is None:
            return None
        total += part
    return total


def payoff_curve(inp: Row) -> Row:
    """Rule 15.8 on a prepared stack: every company value where a payout changes slope, with
    each class's payout and our holding's there, and one point past the last."""
    reach = _divisor(inp["reach"], "the reach of a payoff curve")
    if reach is None:
        raise SecuritiesError("a payoff curve states its reach")
    layers = _layers(inp["classes"])
    if not any(layer.role == RESIDUAL for layer in layers):
        return {"points": [], "oursReason": None, "reason": NO_RESIDUAL_HOLDER}
    knots = _breakpoints(layers)
    last = knots[-1]
    if last.value > 0:
        # Past the last breakpoint every payout is linear in the price, and so is the value.
        step = _paid_at(layers, last.price + 1).value - last.value
        value = (1 + reach) * last.value
        end = _paid_at(layers, last.price + (value - last.value) / step)
        end.changes = [_change(END)]
        knots.append(end)
    points: list[Row] = []
    for knot in knots:
        ours = _ours(layers, knot.payouts)
        points.append(
            {
                "value": knot.value,
                "price": knot.price,
                "changes": knot.changes,
                "classes": [
                    {
                        "classId": layer.class_id,
                        "converted": layer.class_id in knot.converted,
                        "payout": payout,
                        "perUnit": payout / layer.units,
                        "ourPayout": mine,
                    }
                    for layer, payout, mine in zip(layers, knot.payouts, ours, strict=True)
                ],
                "ourPayout": _total(ours),
            }
        )
    lacking = any(layer.ours is None for layer in layers)
    return {
        "points": points,
        "oursReason": NO_VEHICLE_SHARE if lacking else None,
        "reason": None,
    }


def payoff_curve_on_date(inp: Row) -> Row:
    """Rule 15.8 for a company as the record holds it: the curve of the stack on a date. A stack
    that gives no waterfall gives no part of a curve."""
    if _divisor(inp["reach"], "the reach of a payoff curve") is None:
        raise SecuritiesError("a payoff curve states its reach")
    stack = waterfall_stack(inp)
    beside = {key: stack[key] for key in ("missing", "notModeled", "rightsNotModeled", "findings")}
    if stack["reason"] is not None:
        curve: Row = {"points": [], "oursReason": None, "reason": stack["reason"]}
    else:
        curve = payoff_curve({"classes": stack["classes"], "reach": inp["reach"]})
    return {"tableDate": stack["tableDate"], **curve, **beside}


# ---- 15.9 The mark: implied company value, value per share and the tie-out ----

NO_LOCKED_MARK = "no_locked_mark"
MARK_ABOVE_PAYOFF = "mark_above_payoff"
NO_REPORTED_VALUE = "no_reported_value"

_NO_IMPLIED_VALUE: Row = {"impliedValue": None, "upperEnd": None, "endless": False}


def _implied(
    knots: list[tuple[Fraction, Fraction]], slope: Fraction, mark: Fraction
) -> tuple[Fraction, Fraction | None, bool] | None:
    """Where our payout is the mark, from the breakpoints (company value, our payout) and what
    our payout gains a dollar of company value past the last: the lower end, the upper end of a
    level stretch that ends, and whether the stretch never ends. Nothing when no value pays it."""
    # A mark of zero is paid at a company value of zero, where nothing is paid: the stretch from
    # it when our payout stays nothing, never a later level that only rounds to nothing.
    if mark == 0:
        last = 0
        while last + 1 < len(knots) and knots[last + 1][1] == knots[0][1]:
            last += 1
        endless = last == len(knots) - 1 and slope == 0
        return knots[0][0], None if endless or last == 0 else knots[last][0], endless
    # A mark is recorded to the cent: a level stretch is read as marked when its level is the
    # mark, exactly or once rounded to the cent.
    first = 0
    while first < len(knots):
        level = knots[first][1]
        last = first
        while last + 1 < len(knots) and knots[last + 1][1] == level:
            last += 1
        endless = last == len(knots) - 1 and slope == 0
        if (last > first or endless) and (level == mark or half_up(level, 2) == mark):
            return knots[first][0], None if endless else knots[last][0], endless
        first = last + 1
    # Otherwise the lowest value where it equals the mark, exact on its segment.
    for (low, paid), (high, more) in pairwise(knots):
        if paid == mark:
            return low, None, False
        if (paid - mark) * (more - mark) < 0:
            return low + (mark - paid) * (high - low) / (more - paid), None, False
    low, paid = knots[-1]
    if paid == mark:
        return low, None, False
    if slope != 0 and (mark - paid) / slope > 0:
        # The last segment, extended without limit.
        return low + (mark - paid) / slope, None, False
    return None


def implied_company_value(inp: Row) -> Row:
    """Rule 15.9 on a prepared stack: the lowest company value at which our holding is paid the
    mark, and the range when our payout is level there."""
    mark = _amount(inp["mark"], "a mark")
    if mark is None:
        raise SecuritiesError("an implied company value states the mark")
    layers = _layers(inp["classes"])
    if not any(layer.role == RESIDUAL for layer in layers):
        return {**_NO_IMPLIED_VALUE, "reason": NO_RESIDUAL_HOLDER}
    if any(layer.ours is None for layer in layers):
        return {**_NO_IMPLIED_VALUE, "reason": NO_VEHICLE_SHARE}
    knots = _breakpoints(layers)

    def ours(knot: _Knot) -> Fraction:
        return sum((part or ZERO for part in _ours(layers, knot.payouts)), ZERO)

    last = knots[-1]
    beyond = _paid_at(layers, last.price + 1)
    slope = (ours(beyond) - ours(last)) / (beyond.value - last.value)
    found = _implied([(knot.value, ours(knot)) for knot in knots], slope, mark)
    if found is None:
        return {**_NO_IMPLIED_VALUE, "reason": MARK_ABOVE_PAYOFF}
    return {"impliedValue": found[0], "upperEnd": found[1], "endless": found[2], "reason": None}


def reported_company_value(
    ev: str | Fraction | None, net_debt: str | Fraction | None
) -> Fraction | None:
    """The sponsor's reported company value: enterprise value less net debt, never below zero;
    nothing when either is not recorded (net debt not recorded is never read as zero)."""
    value, debt = _signed(ev), _signed(net_debt)
    return None if value is None or debt is None else max(value - debt, ZERO)


def mark_on_date(inp: Row) -> Row:
    """Rule 15.9 for a company as the record holds it: the company value a Locked mark implies,
    the waterfall there, and the mark against the waterfall at the reported company value."""
    mark = _amount(inp["mark"], "a mark")
    share = _amount(inp["tolerancePct"], "a tolerance")
    floor = _amount(inp["toleranceUsd"], "a tolerance")
    if share is None or floor is None:
        raise SecuritiesError("a tie-out states both tolerances")
    reported = reported_company_value(inp["ev"], inp["netDebt"])
    stack = waterfall_stack(inp)
    held = [row["held"] for row in holdings_on_date(inp)["classes"]]
    answer: Row = {
        "tableDate": stack["tableDate"],
        "mark": mark,
        **_NO_IMPLIED_VALUE,
        "atImplied": None,
        "atUpperEnd": None,
        "reason": None,
        "reportedValue": reported,
        "atReported": None,
        "difference": None,
        "differenceOfMark": None,
        "tolerance": None,
        "ties": None,
        "tieOutReason": None,
        **{key: stack[key] for key in ("missing", "notModeled", "rightsNotModeled", "findings")},
    }
    reason: str | None = None
    if mark is None:
        reason = NO_LOCKED_MARK
    elif all(units is not None and half_up(units, _COUNT_PLACES) <= 0 for units in held):
        # No unit of any class is ours: the mark has no holding to be read against.
        reason = NO_SHARES_HELD
    elif stack["reason"] is not None:
        reason = stack["reason"]
    elif any(row["ours"] is None for row in stack["classes"]):
        reason = NO_VEHICLE_SHARE
    if reason is not None or mark is None:
        return {**answer, "reason": reason, "tieOutReason": reason}

    def at(value: Fraction) -> Row:
        return allocate_waterfall({"value": value, "classes": stack["classes"]})

    implied = implied_company_value({"classes": stack["classes"], "mark": mark})
    answer.update(implied)
    if implied["reason"] is None:
        answer["atImplied"] = at(implied["impliedValue"])
        if implied["upperEnd"] is not None:
            answer["atUpperEnd"] = at(implied["upperEnd"])
    if reported is None:
        return {**answer, "tieOutReason": NO_REPORTED_VALUE}
    paid = at(reported)
    difference = paid["ourPayout"] - mark
    tolerance = max(share * mark, floor)
    return {
        **answer,
        "atReported": paid,
        "difference": difference,
        "differenceOfMark": None if mark == 0 else difference / mark,
        "tolerance": tolerance,
        "ties": abs(difference) <= tolerance,
    }


# ---- 15.10 Cost per share and value to cost ----


def cost_per_share(inp: Row) -> Row:
    """Rule 15.10: what each purchase of a class cost a share, the average cost of a share held
    and the value of a share at the mark over it."""
    as_of, class_id = inp["asOf"], inp["classId"]
    parse(as_of)
    movements = [
        movement
        for movement in _movements(inp["movements"], as_of)
        if movement["classId"] == class_id
    ]
    own_events = [event for event in inp["events"] if event.get("classId") == class_id]
    _capital_events(inp["events"], as_of)
    splits, lacking = _splits(own_events, as_of)
    share = _share_of_vehicle(inp["vehicleInterests"], as_of)
    value = _amount(inp["valuePerShare"]["value"], "a value per share")
    value_reason: str | None = inp["valuePerShare"]["reason"]
    if (value is None) == (value_reason is None):
        raise SecuritiesError("a value per share, or the reason there is none")

    purchases: list[Row] = []
    for movement in movements:
        if movement["movementKind"] != PURCHASE:
            continue
        shares, cost = Fraction(movement["shares"]), Fraction(movement["cost"])
        # What a share count is multiplied by: every split after the purchase.
        factor = None if lacking else 1 / _since(splits, movement["movementDate"])
        purchases.append(
            {
                "key": movement["key"],
                "movementDate": movement["movementDate"],
                "heldVia": movement["heldVia"],
                "shares": shares,
                "cost": cost,
                "pricePaid": cost / shares,
                "splitFactor": factor,
                "restatedShares": None if factor is None else shares * factor,
                "restatedPrice": None if factor is None else cost / (shares * factor),
            }
        )
    mine = _tally(movements).get(class_id, _Held())
    answer: Row = {
        "purchases": purchases,
        "held": None,
        "cost": None,
        "averageCost": None,
        "valueToCost": None,
        "reason": None,
        "valueToCostReason": None,
        "missing": _lacks({("event", event["key"]): {"splitFrom", "splitTo"} for event in lacking}),
    }
    if mine.through_vehicle and share is None:
        return {**answer, "reason": NO_VEHICLE_SHARE, "valueToCostReason": NO_VEHICLE_SHARE}
    part = share[0] if share is not None else ZERO
    held = mine.direct + mine.vehicle * part
    cost = mine.direct_cost + mine.vehicle_cost * part
    answer = {**answer, "held": held, "cost": cost}
    if half_up(held, _COUNT_PLACES) <= 0:
        return {**answer, "reason": NO_SHARES_HELD, "valueToCostReason": NO_SHARES_HELD}
    average = cost / held
    answer = {**answer, "averageCost": average}
    if half_up(average, 10) <= 0:
        return {**answer, "valueToCostReason": NO_COST}
    if value is None:
        return {**answer, "valueToCostReason": value_reason}
    return {**answer, "valueToCost": value / average}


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

OWNERSHIP_KEYS = (*CONVERSION_KEYS, "convertible", "underlyingClassId", "saleConversionPrice")
WATERFALL_KEYS = (
    *OWNERSHIP_KEYS,
    "preferenceMultiple",
    "accruedInPreference",
    "minimumMultiple",
    "minimumReturnRate",
    "seniorityRank",
    "participation",
    "participationCapMultiple",
    "participationCapBasis",
    "exercisePrice",
    "participationThreshold",
    "saleRepaymentMultiple",
    "rights",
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


_ADDED = {"moreEvents": "events", "moreMovements": "movements"}


def stated(case: Row, records: dict[str, Row]) -> Row:
    """A case as it states a company's record. A golden file may name its records once: a case
    then names the record it starts from and states only what differs. A list it states replaces
    the record's; "moreEvents" and "moreMovements" follow the record's own; and a class under
    "changedClasses" takes the place of the record's class of the same id, or is added."""
    if "record" not in case:
        return case
    full = {**records[case["record"]]}
    for key, value in case.items():
        if key == "changedClasses":
            changed = {cls["id"]: cls for cls in value}
            kept = [changed.pop(cls["id"], cls) for cls in full["classes"]]
            full["classes"] = [*kept, *changed.values()]
        elif key in _ADDED:
            full[_ADDED[key]] = [*full[_ADDED[key]], *value]
        elif key != "record":
            full[key] = value
    return full


def _stack(case: Row, keys: tuple[str, ...]) -> Row:
    """A case that states a company's records: each version with the terms it records."""
    classes = [
        {**cls, "versions": [recorded(version, keys) for version in cls["versions"]]}
        for cls in case["classes"]
    ]
    return {**case, "classes": classes}


def shares_case(case: Row) -> Any:
    """A case of rule 15.5: the counts, the tie-out, our holding, the terms restated for splits
    or the splits staged without their companions."""
    rule = case["rule"]
    if rule == "outstanding":
        return as_it_travels(shares_outstanding(case))
    if rule == "tie_out":
        return as_it_travels(table_tie_out(case))
    if rule == "holdings":
        holdings = holdings_on_date(case)
        outstanding = None if case["tables"] is None else shares_outstanding(case)
        return as_it_travels({**holdings, "findings": holding_findings(holdings, outstanding)})
    if rule == "restated":
        return as_it_travels(restated_for_splits(case))
    if rule == "split_findings":
        return as_it_travels(split_findings(_stack(case, ("underlyingClassId",))))
    raise ValueError(f"a case of rule 15.5 names an unknown rule: {rule}")


def ownership_case(case: Row) -> Row:
    """A case of rule 15.6: a company's records on a date."""
    answer: Row = as_it_travels(ownership_on_date(_stack(case, OWNERSHIP_KEYS)))
    return answer


def cost_case(case: Row) -> Row:
    """A case of rule 15.10: our movements of one class on a date."""
    answer: Row = as_it_travels(cost_per_share(case))
    return answer


def waterfall_case(case: Row) -> Any:
    """A case of rule 15.7: a prepared stack at a company value (rule "allocation"), one class
    of a prepared stack and its claim's total (rule "claim_total"), or a company's records on a
    date at each of the values the case states."""
    if case["rule"] == "allocation":
        return as_it_travels(allocate_waterfall(case))
    if case["rule"] == "claim_total":
        return {"claimTotal": as_it_travels(claim_total(case))}
    if case["rule"] != "waterfall":
        raise ValueError(f"a case of rule 15.7 names an unknown rule: {case['rule']}")
    stack = _stack(case, WATERFALL_KEYS)
    return [as_it_travels(waterfall_on_date({**stack, "value": value})) for value in case["values"]]


def payoff_case(case: Row) -> Row:
    """A case of rule 15.8: a prepared stack (rule "prepared"), or a company's records on a
    date (rule "curve")."""
    if case["rule"] == "prepared":
        prepared: Row = as_it_travels(payoff_curve(case))
        return prepared
    if case["rule"] != "curve":
        raise ValueError(f"a case of rule 15.8 names an unknown rule: {case['rule']}")
    answer: Row = as_it_travels(payoff_curve_on_date(_stack(case, WATERFALL_KEYS)))
    return answer


def mark_case(case: Row) -> Row:
    """A case of rule 15.9: a prepared stack and a mark (rule "implied"), an enterprise value
    and a net debt (rule "reported"), or a company's records on a date with the mark, the
    reported figures and the tolerances (rule "mark")."""
    rule = case["rule"]
    if rule == "implied":
        implied: Row = as_it_travels(implied_company_value(case))
        return implied
    if rule == "reported":
        reported = reported_company_value(case["ev"], case["netDebt"])
        return {"reportedValue": as_it_travels(reported)}
    if rule != "mark":
        raise ValueError(f"a case of rule 15.9 names an unknown rule: {rule}")
    answer: Row = as_it_travels(mark_on_date(_stack(case, WATERFALL_KEYS)))
    return answer
