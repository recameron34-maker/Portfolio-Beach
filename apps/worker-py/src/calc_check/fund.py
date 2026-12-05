"""Fund commitments of docs/08 section 13 (rules 13.1 to 13.5, 13.7 and 13.9), in exact fractions.

What we hold in a fund an outside manager runs, from our own approved cash flows and Locked marks,
and how the manager's figures and statements sit beside it. Sums, quotients and comparisons are
worked out as fractions and rounded once, half up, where a figure travels; the IRR is this
package's own XIRR. Nothing here shares code with the TypeScript library.
"""

from __future__ import annotations

import re
from datetime import date
from decimal import Decimal
from fractions import Fraction
from typing import Any

from calc_check import marks as mk
from calc_check.irr import xirr
from calc_check.suggestion import cents, travels

Row = dict[str, Any]

# The order the parts of a notice are booked and listed in: the codes the record holds, to the
# letter (the gain is spelled realized_gain there; the name of its sum keeps the other spelling).
CHARACTERS = ("income", "return_of_capital", "realized_gain", "other")
_SUM_KEYS = {
    "income": "incomeToDate",
    "return_of_capital": "returnOfCapitalToDate",
    "realized_gain": "realisedGainToDate",
    "other": "otherToDate",
}
# What a flow of each kind is to us: paid out, received, or neither a call nor a receipt.
_OUTFLOWS = ("contribution", "fee", "expense")
_RECEIVED = ("distribution", "recallable", "interest", "principal")
RETURNED_CAPITAL = "agrees_net_of_returned_capital"


class FundError(ValueError):
    def __init__(self, message: str, code: str = "invalid_fund_input") -> None:
        super().__init__(message)
        self.code = code


def _held(value: Fraction) -> Fraction:
    """A figure at the ten places it travels with, as a fraction."""
    travelled = travels(value)
    assert travelled is not None
    return Fraction(travelled)


def _not_negative(raw: str, what: str) -> Fraction:
    value = Fraction(raw)
    if value < 0:
        raise FundError(f"{what} cannot be below zero")
    return value


def _size(raw: str) -> Fraction:
    """The size of a stored flow: a call is stored below zero, a receipt above."""
    return abs(Fraction(raw))


def _known_characters(flows: list[Row]) -> None:
    """Refuses a flow whose character is neither missing nor one of the four codes."""
    for flow in flows:
        if flow["character"] is not None and flow["character"] not in CHARACTERS:
            raise FundError(f"not a character of a distribution: {flow['character']}")


# ---- 13.1 ----


def distribution_parts(notice_amount: str, funded_amount: str, parts: list[Row] | None) -> Row:
    """The cash flows a funded distribution notice is booked as, and why its parts were not used."""
    notice = cents(_not_negative(notice_amount, "the notice amount"))
    funded = cents(_not_negative(funded_amount, "the funded amount"))
    whole = [{"kind": "distribution", "amount": travels(funded), "character": None}]
    if not parts:
        return {"flows": whole, "reason": None}
    stated: dict[str, tuple[Fraction, Fraction]] = {}
    for part in parts:
        character = part["character"]
        if character not in CHARACTERS:
            raise FundError(f"not a character of a distribution: {character}")
        if character in stated:
            raise FundError(f"{character} is listed twice")
        amount = cents(_not_negative(part["amount"], "a part of a distribution"))
        again = cents(_not_negative(part["recallable"], "the recallable amount of a part"))
        if again > amount:
            raise FundError("a part cannot be called again beyond its amount")
        stated[character] = (amount, again)
    if sum((amount for amount, _ in stated.values()), Fraction(0)) != notice:
        return {"flows": [], "reason": "parts_do_not_sum"}
    if funded != notice:
        return {"flows": whole, "reason": "funded_differs_from_notice"}
    flows: list[Row] = []
    for character in CHARACTERS:
        if character not in stated:
            continue
        amount, again = stated[character]
        if amount - again > 0:
            flows.append(
                {"kind": "distribution", "amount": travels(amount - again), "character": character}
            )
        if again > 0:
            flows.append({"kind": "recallable", "amount": travels(again), "character": character})
    return {"flows": flows, "reason": None}


# ---- 13.2 ----


def _latest_locked(marks: list[Row], as_of: str) -> Row | None:
    """The latest Locked mark dated on or before a day; of two with one date, the first listed."""
    limit = date.fromisoformat(as_of)
    best: Row | None = None
    for mark in marks:
        if mark["state"] != "Locked" or date.fromisoformat(mark["periodEnd"]) > limit:
            continue
        if best is None or date.fromisoformat(mark["periodEnd"]) > date.fromisoformat(
            best["periodEnd"]
        ):
            best = mark
    return best


def _irr(
    flows: list[Row], nav: Fraction | None, as_of: str, held: bool
) -> tuple[Fraction | None, str | None]:
    """The IRR over the flows, with the mark as the last one while the position is held, and its
    flag (docs/08 section 3). A realized position ended with its cash: no mark is added."""
    if nav is None:
        return None, "no_valuation"
    signed = [
        (f["date"], Decimal(f["amount"]).copy_abs() * (-1 if f["kind"] in _OUTFLOWS else 1))
        for f in flows
    ]
    if held:
        signed.append((as_of, Decimal(nav.numerator) / Decimal(nav.denominator)))
    if len(signed) < 2:
        return None, "insufficient_flows"
    found = xirr(signed)
    if found.value is None:
        return None, found.reason
    return Fraction(found.value), "short_period" if found.short_period else None


def commitment_account(inp: Row) -> Row:
    """Rule 13.2: our figures on a commitment at a date, from its flows and its position's mark."""
    _known_characters(inp["flows"])
    as_of = inp["asOf"]
    limit = date.fromisoformat(as_of)
    # A position realized on or before the day holds nothing: 0, never its last mark.
    gone = inp["exitDate"]
    realized = inp["marks"] is not None and gone is not None and date.fromisoformat(gone) <= limit
    mark = None if inp["marks"] is None or realized else _latest_locked(inp["marks"], as_of)
    nav = Fraction(0) if realized else (None if mark is None else Fraction(mark["fairValue"]))
    flows = [f for f in inp["flows"] if date.fromisoformat(f["date"]) <= limit]
    rate, flag = _irr(flows, nav, as_of, held=mark is not None)
    out: Row = {
        "paidIn": None,
        "distributed": None,
        "recallable": None,
        "unfunded": None,
        "incomeToDate": None,
        "returnOfCapitalToDate": None,
        "realisedGainToDate": None,
        "otherToDate": None,
        "notSplitToDate": None,
        "nav": travels(nav),
        "navDate": None if mark is None else mark["periodEnd"],
        "markReason": "no_position"
        if inp["marks"] is None
        else ("no_locked_mark" if mark is None and not realized else None),
        "dpi": None,
        "rvpi": None,
        "tvpi": None,
        "irr": None,
        "irrFlag": flag,
    }
    if not flows:
        return out
    paid_in = sum((_size(f["amount"]) for f in flows if f["kind"] == "contribution"), Fraction(0))
    received = [f for f in flows if f["kind"] in _RECEIVED]
    distributed = sum((_size(f["amount"]) for f in received), Fraction(0))
    again = sum((_size(f["amount"]) for f in flows if f["kind"] == "recallable"), Fraction(0))
    out["paidIn"] = travels(paid_in)
    out["distributed"] = travels(distributed)
    out["recallable"] = travels(again)
    out["unfunded"] = travels(Fraction(inp["commitment"]) - paid_in + again)
    for character, key in _SUM_KEYS.items():
        out[key] = travels(
            sum((_size(f["amount"]) for f in received if f["character"] == character), Fraction(0))
        )
    out["notSplitToDate"] = travels(
        sum((_size(f["amount"]) for f in received if f["character"] is None), Fraction(0))
    )
    if paid_in != 0:
        out["dpi"] = travels(distributed / paid_in)
        if nav is not None:
            out["rvpi"] = travels(nav / paid_in)
            out["tvpi"] = travels((distributed + nav) / paid_in)
    out["irr"] = travels(rate)
    return out


# ---- 13.3 ----


def _locked_for(marks: list[Row], quarter_end: str, tolerance_days: int) -> Row | None:
    """The latest Locked mark that reports for a quarter end; of two with one date, the first."""
    best: Row | None = None
    for mark in marks:
        if mark["state"] != "Locked":
            continue
        if mk.aligned_quarter_end(mark["periodEnd"], tolerance_days) != quarter_end:
            continue
        if best is None or date.fromisoformat(mark["periodEnd"]) > date.fromisoformat(
            best["periodEnd"]
        ):
            best = mark
    return best


def income_yield(inp: Row, window_quarters: int, tolerance_days: int) -> Row:
    """Rule 13.3: income received in the window over the average of the two marks around it."""
    if isinstance(window_quarters, bool) or window_quarters < 1:
        raise FundError("the yield window must be a whole number of quarters, one or more")
    _known_characters(inp["flows"])
    end = inp["quarterEnd"]
    start = end
    for _ in range(window_quarters):
        start = mk.previous_quarter_end(start)
    marks = inp["marks"] or []
    closing = _locked_for(marks, end, tolerance_days)
    opening = _locked_for(marks, start, tolerance_days)
    out: Row = {
        "value": None,
        "reason": None,
        "income": None,
        "openingBalance": None,
        "closingBalance": None,
    }
    if closing is None:
        out["reason"] = "no_closing_mark"
        return out
    out["closingBalance"] = travels(Fraction(closing["fairValue"]))
    if opening is None:
        out["reason"] = "no_opening_mark"
        return out
    out["openingBalance"] = travels(Fraction(opening["fairValue"]))
    first, last = date.fromisoformat(start), date.fromisoformat(end)
    inside = [
        f
        for f in inp["flows"]
        if f["kind"] in _RECEIVED and first < date.fromisoformat(f["date"]) <= last
    ]
    if any(f["character"] is None for f in inside):
        out["reason"] = "parts_missing"
        return out
    income = sum((_size(f["amount"]) for f in inside if f["character"] == "income"), Fraction(0))
    out["income"] = travels(income)
    average = (Fraction(opening["fairValue"]) + Fraction(closing["fairValue"])) / 2
    if average <= 0:
        out["reason"] = "non_positive_balance"
        return out
    out["value"] = travels(income / average)
    return out


# ---- 13.4 ----


def _pair(mine: str | None, theirs: str | None, reason: str | None, edge: Fraction) -> Row:
    apart = None if mine is None or theirs is None else _held(Fraction(mine) - Fraction(theirs))
    return {
        "ours": None if mine is None else travels(Fraction(mine)),
        "reported": None if theirs is None else travels(Fraction(theirs)),
        "difference": travels(apart),
        "comparable": reason is None,
        "differs": None if reason is not None or apart is None else abs(apart) >= edge,
        "reason": reason,
    }


def reported_beside_ours(ours: Row, reported: Row, tolerance: Row) -> Row:
    """Rule 13.4: the manager's net TVPI, DPI and IRR beside ours, each comparable or not."""
    multiple_edge = _not_negative(tolerance["multiple"], "the tolerance of a multiple")
    irr_edge = _not_negative(tolerance["irr"], "the tolerance of an IRR")
    scope = reported["performanceScope"]
    whose = (
        "whole_fund" if scope == "whole_fund" else ("scope_not_stated" if scope is None else None)
    )
    basis = reported["recallablesBasis"]
    holds_none = ours["recallable"] is not None and Fraction(ours["recallable"]) == 0
    how: str | None = None
    if not holds_none and basis != "gross_of_recallables":
        how = "recallables_basis_not_stated" if basis is None else "net_of_recallables"
    multiple_reason = whose if whose is not None else how
    return {
        "tvpi": _pair(ours["tvpi"], reported["netTvpi"], multiple_reason, multiple_edge),
        "dpi": _pair(ours["dpi"], reported["netDpi"], multiple_reason, multiple_edge),
        "irr": _pair(ours["irr"], reported["netIrr"], whose, irr_edge),
    }


# ---- 13.5 ----


def account_checks(statement: Row, record: Row, tie_tolerance_usd: str, pct_tolerance: str) -> Row:
    """Rule 13.5: a capital account statement against our record of the commitment."""
    tie = _not_negative(tie_tolerance_usd, "the tie tolerance")
    edge = _not_negative(pct_tolerance, "the tolerance against the record")
    paid_in = _not_negative(record["paidIn"], "the contributions on record")
    distributed = _not_negative(record["distributed"], "the distributions on record")
    again = _not_negative(record["recallable"], "the recallable amount on record")
    our_unfunded = Fraction(record["commitment"]) - paid_in + again
    share = Fraction(1) if statement["share"] is None else Fraction(statement["share"])
    if not 0 < share <= 1:
        return {
            "notChecked": "share_out_of_range",
            "opensAtPriorClose": None,
            "distributionsToDate": None,
            "unfunded": None,
            "returnedCapital": None,
        }

    def ours(key: str) -> Fraction | None:
        line = statement[key]
        return None if line is None else cents(Fraction(line) * share)

    def against(key: str, mine: Fraction) -> Row | None:
        theirs = ours(key)
        if theirs is None:
            return None
        apart = theirs - mine
        # Over the size of our figure: the sign is the difference's, also when ours is below zero.
        pct = None if mine == 0 else _held(apart / abs(mine))
        return {
            "statement": travels(theirs),
            "record": travels(mine),
            "difference": travels(apart),
            "differencePct": travels(pct),
            "agrees": (pct is not None and abs(pct) <= edge) or abs(apart) <= tie,
        }

    opens: Row | None = None
    begins = ours("beginningBalance")
    if begins is not None and record["priorClose"] is not None:
        prior = Fraction(record["priorClose"])
        opens = {
            "statement": travels(begins),
            "priorClose": travels(prior),
            "difference": travels(begins - prior),
            "agrees": abs(begins - prior) <= tie,
        }

    returned: Row | None = None
    their_paid_in, their_distributed = ours("contributionsToDate"), ours("distributionsToDate")
    if their_paid_in is not None and their_distributed is not None:
        short_in = paid_in - their_paid_in
        short_out = distributed - their_distributed
        # Short by more than a unit's rounding explains, on both lines.
        both_short = short_in > tie and short_out > tie
        if (
            both_short
            and abs(short_in - short_out) <= tie
            and max(short_in, short_out) <= again + tie
        ):
            returned = {"answer": RETURNED_CAPITAL, "amount": travels(short_in)}

    return {
        "notChecked": None,
        "opensAtPriorClose": opens,
        "distributionsToDate": against("distributionsToDate", distributed),
        "unfunded": against("unfunded", our_unfunded),
        "returnedCapital": returned,
    }


# ---- 13.7 ----

_BLANKS = re.compile("[ \t\n\r\f\v\u00a0]+")


def _wording(text: str) -> str:
    """A definition as two quarters are compared on it: blanks collapsed and trimmed, lower case."""
    return _BLANKS.sub(" ", text).strip(" ").lower()


def reported_change(current: Row, prior: Row | None) -> Row:
    """Rule 13.7: current less prior for one reported figure, or why the two are not one series."""
    if prior is None:
        return {"change": None, "reason": "no_prior_quarter"}
    reworded = (
        current["definition"] is not None
        and prior["definition"] is not None
        and _wording(current["definition"]) != _wording(prior["definition"])
    )
    if current["basis"] != prior["basis"] or reworded:
        return {"change": None, "reason": "series_break"}
    if mk.quarters_between(prior["periodEnd"], current["periodEnd"]) != 1:
        return {"change": None, "reason": "no_prior_quarter"}
    return {
        "change": travels(Fraction(current["value"]) - Fraction(prior["value"])),
        "reason": None,
    }


# ---- 13.9 ----


def net_value_change(inp: Row) -> Row:
    """Rule 13.9: the quarter's change in a fund position's value, net of the cash that moved."""
    if inp["end"] is None or inp["begin"] is None:
        return {"gainLoss": None, "change": None}
    paid_in = _not_negative(inp["contributions"], "the contributions of the quarter")
    paid_out = _not_negative(inp["distributions"], "the distributions of the quarter")
    begin = Fraction(inp["begin"])
    gain = Fraction(inp["end"]) - begin - paid_in + paid_out
    return {"gainLoss": travels(gain), "change": None if begin == 0 else travels(gain / begin)}
