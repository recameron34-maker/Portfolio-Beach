"""Fund commitments of docs/08 section 13 (rules 13.1 to 13.5, 13.7 and 13.9), in exact fractions.

What we hold in a fund an outside manager runs, from our own approved cash flows and Locked marks,
and how the manager's figures and statements sit beside it. Sums, quotients and comparisons are
worked out as fractions and rounded once, half up, where a figure travels; the IRR is this
package's own XIRR. Nothing here shares code with the TypeScript library.
"""

from __future__ import annotations

import re
from datetime import date
from fractions import Fraction
from typing import Any

from calc_check import marks as mk
from calc_check import on_date, payments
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


def _open_to_call(inp: Row, held: Row, known: bool) -> Fraction | None:
    """What may still be called: off our own account while it is whole, else as somebody says.

    Where payments are missing, or none are `known`, a statement may still say what is open. Beside
    totals that count, what is missing was paid after them: then only whoever shows it, or somebody
    later, can still say what is left.
    """
    until, statements = date.fromisoformat(inp["asOf"]), inp.get("statements") or []

    def since(paid_to: str, back_to: str) -> tuple[Fraction, Fraction]:
        called = payments.account(inp["flows"], until, after=date.fromisoformat(paid_to))
        back = payments.account(inp["flows"], until, after=date.fromisoformat(back_to))
        return called.paid_in, back.again

    gap = held["missing"]
    # While only the price of a sale was never seen, what was paid in is known all the same.
    if held["paidIn"] is None or not known:
        last = payments.latest([s for s in statements if s["unfunded"] is not None], until)
        overtaken = gap is not None and held["stated"] is not None
        if last is None or (overtaken and last["asOf"] < gap["date"]):
            return None
        called, again = since(last["asOf"], last["asOf"])
        return Fraction(last["unfunded"]) - called + again
    ours = payments.totals(inp["flows"], statements, inp["asOf"])
    said = ours["statement"]
    # Short of what came back is short of what may be called again, whoever shows it.
    whole = ours["basis"] == "dated" and held["received"] is not None
    if not whole and said is not None and said["unfunded"] is not None:
        # Off the day each total holds our payments up to, a call it counted ahead among them.
        called, again = since(*(ours["addedAfter"] or (ours["heldFrom"], ours["heldFrom"])))
        return Fraction(said["unfunded"]) - called + again
    again = ours["recallable"]
    if again is None:
        again = since(*ours["addedAfter"])[1]
    return Fraction(inp["commitment"]) - Fraction(ours["paidIn"]) + Fraction(again)


def commitment_account(inp: Row) -> Row:
    """Rule 13.2: our figures on a commitment at a date, from its flows, what is stated of them
    (section 18) and its position's marks."""
    _known_characters(inp["flows"])
    limit = date.fromisoformat(inp["asOf"])
    # Only a position can be sold: with no marks to it there is none.
    sold = None if inp["marks"] is None else inp["exitDate"]
    flows = [f for f in inp["flows"] if date.fromisoformat(f["date"]) <= limit]
    ours = on_date.position_on_date({**inp, "marks": inp["marks"] or [], "exitDate": sold})
    nav, reported = ours["nav"], ours["reported"]
    alone = on_date.pooled_figures([ours])
    # Nothing on record and nothing stated is nothing known, never a zero.
    known = bool(flows) or ours["stated"] is not None
    distributed = ours["received"] if known else None
    out: Row = {
        "paidIn": travels(ours["paidIn"]) if known else None,
        "distributed": travels(distributed),
        "recallable": travels(ours["recallable"]) if known else None,
        "unfunded": travels(_open_to_call(inp, ours, known)),
        **dict.fromkeys([*_SUM_KEYS.values(), "notSplitToDate"]),
        "nav": travels(nav),
        "navDate": None if reported is None else reported["date"],
        "markReason": "no_position"
        if inp["marks"] is None
        else ("no_locked_mark" if nav is None else None),
        "reported": on_date.reported_as_it_travels(reported),
        "dpi": alone["dpi"],
        "rvpi": alone["rvpi"],
        "tvpi": alone["tvpi"],
        "irr": alone["grossIrr"],
        "irrFlag": alone["irrFlag"],
        "payments": ours["payments"],
        "stated": on_date.stated_as_it_travels(ours["stated"]),
    }
    if distributed is None:
        return out
    # A total somebody states was never split: only what came after it has a character.
    split_after = date.min
    if ours["addedAfter"] is not None:
        split_after = date.fromisoformat(ours["addedAfter"][1])
    received = [
        f
        for f in flows
        if f["kind"] in payments.RECEIVED and date.fromisoformat(f["date"]) > split_after
    ]
    told = Fraction(0)
    for character, key in _SUM_KEYS.items():
        part = sum((_size(f["amount"]) for f in received if f["character"] == character), 0)
        out[key] = travels(Fraction(part))
        told += part
    out["notSplitToDate"] = travels(distributed - told)
    return out


def stated_answers(inp: Row) -> Row:
    """Positions, pools and commitments with totals stated beside their payments (section 18)."""
    return {
        **on_date.answers(inp, stated=True),
        "accounts": [commitment_account(account) for account in inp["accounts"]],
    }


def after_a_sale_answers(inp: Row) -> Row:
    """The same over positions that were sold, and what moved between two days (rule 18.10)."""
    return {
        **stated_answers(inp),
        "moves": [
            on_date.moved_between(inp["positions"][m["position"]], m["from"], m["to"])
            for m in inp["moves"]
        ],
    }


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
        if f["kind"] in payments.RECEIVED and first < date.fromisoformat(f["date"]) <= last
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
