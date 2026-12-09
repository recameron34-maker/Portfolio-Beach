"""Synthetic pilot inputs and deterministic draft rules. Figures in USD millions."""

PERIODS = {
    "q2": {"title": "Q2 interim filing", "period": "30 June 2026", "revenue": 84, "ebitda": 14, "debt": 98},
    "q3": {"title": "Q3 earnings release", "period": "30 September 2026", "revenue": 90, "ebitda": 12, "debt": 105},
}



def credit_claims():
    prior, current = PERIODS.values()
    claims = []
    for key, label, unit in [("revenue", "Revenue", "$m"), ("debt", "Gross debt", "$m"),
                             ("margin", "EBITDA margin", "%")]:
        if key == "margin":
            old = 100 * prior["ebitda"] / prior["revenue"]
            new = 100 * current["ebitda"] / current["revenue"]
            equation = "EBITDA divided by revenue, multiplied by 100."
        else:
            old, new = prior[key], current[key]
            equation = "Reported balance in USD millions." if key == "debt" else "Quarterly revenue in USD millions."
        change_unit = " percentage points" if key == "margin" else " million USD"
        direction = "rose" if new > old else "fell"
        claims.append(dict(id=key, label=label, old=f"{old:g}" if key != "margin" else f"{old:.1f}",
                           new=f"{new:g}" if key != "margin" else f"{new:.1f}", unit=unit,
                           summary=f"{label} {direction} by {abs(new - old):.1f}{change_unit}.",
                           method=equation))
    return claims


# Two independently specified synthetic extracts. Prices are cents per share.
BOOK = {
    "LB-1041": ("Alder", 2500, 9810),
    "LB-1042": ("Birch", 1800, 10020),
    "LB-1043": ("Cedar", 4000, 9950),
    "LB-1044": ("Dune", 900, 10100),
}
CUSTODY = {
    "LB-1041": ("Alder", 2500, 9810),
    "LB-1042": ("Birch", 1600, 10020),
    "LB-1043": ("Cedar", 4000, 9925),
    "LB-1045": ("Elm", 1200, 9700),
}


def trade_breaks(book=BOOK, custody=CUSTODY):
    breaks = {}
    for ref in sorted(book.keys() | custody.keys()):
        if ref not in book:
            breaks[ref] = ["Missing from book"]
        elif ref not in custody:
            breaks[ref] = ["Missing from custody"]
        else:
            fields = ("Instrument", "Quantity", "Price")
            differences = [name for name, a, b in zip(fields, book[ref], custody[ref]) if a != b]
            if differences:
                breaks[ref] = [f"{name} mismatch" for name in differences]
    return breaks


# Independent answer key for the September case. Never derived from the matcher.
EXPECTED_BREAKS = {
    "LB-1042": ["Quantity mismatch"], "LB-1043": ["Price mismatch"],
    "LB-1044": ["Missing from custody"], "LB-1045": ["Missing from book"],
}
DEVELOPMENTS = {
    "maturity": "A change to the revolving facility maturity",
    "buyback": "A new share repurchase authorization",
    "none": "No additional material development",
}
DISCLOSURES = {
    "q2": "At 30 June the revolving facility was scheduled to mature in June 2027.",
    "q3": "On 18 September the issuer signed an amendment extending the revolving facility maturity from June 2027 to June 2029.",
}
CASE_VERSION = "2026-Q3 / 1"
PILOTS = {
    "credit": ("Credit brief", "credit", "/credit"),
    "trades": ("Trade reconciliation", "operations", "/trades"),
}


def pilot_items(pilot):
    if pilot == "credit":
        return [claim["id"] for claim in credit_claims()]
    return list(trade_breaks())


def assessment(pilot, records, development):
    if pilot == "credit":
        flagged = sum(records[item]["decision"] == "Flag for revision" for item in pilot_items(pilot))
        found = development == "maturity"
        return {
            "case": CASE_VERSION,
            "outcome": "Brief needs revision" if flagged or not found else "Verified with source addendum",
            "claims_verified": len(pilot_items(pilot)) - flagged,
            "claims_flagged": flagged,
            "omission_identified": found,
            "source_addendum": DISCLOSURES["q3"],
        }
    generated = trade_breaks()
    expected = set(EXPECTED_BREAKS)
    confirmed = {ref for ref in generated if records[ref]["decision"] == "Confirm break"}
    return {
        "case": CASE_VERSION,
        "outcome": "Queue agrees with seeded answer" if confirmed == expected and generated == EXPECTED_BREAKS
                   else "Reconciliation needs investigation",
        "seeded": len(expected), "detected": len(expected.intersection(generated)),
        "missed_by_matcher": sorted(expected.difference(generated)),
        "unexpected_flags": sorted(set(generated).difference(expected)),
        "incorrect_reasons": sorted(ref for ref in expected.intersection(generated) if generated[ref] != EXPECTED_BREAKS[ref]),
        "false_confirmations": sorted(confirmed - expected),
        "unconfirmed_breaks": sorted(expected - confirmed),
        "dismissed": sorted(set(generated) - confirmed),
    }


def trade_explanation(ref):
    if ref not in BOOK:
        return "Custody reported this reference. The trade book has no corresponding entry."
    if ref not in CUSTODY:
        return "The trade book lists this reference. Custody has no corresponding entry."
    name, qty, cents = BOOK[ref]
    other_name, other_qty, other_cents = CUSTODY[ref]
    details = []
    if name != other_name:
        details.append(f"The book identifies {name} and custody identifies {other_name}.")
    if qty != other_qty:
        details.append(f"The book shows {abs(qty - other_qty):,} {'more' if qty > other_qty else 'fewer'} shares than custody.")
    if cents != other_cents:
        details.append(f"The book price is ${abs(cents - other_cents) / 100:.2f} {'above' if cents > other_cents else 'below'} custody per share.")
    return " ".join(details)
