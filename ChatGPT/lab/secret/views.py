import json
from datetime import datetime, timezone
from html import escape

from feeds import TEAMS
from theme import BASE_CSS, CSS
from pilots import BOOK, CUSTODY, DEVELOPMENTS, DISCLOSURES, PERIODS, PILOTS, credit_claims, pilot_items, trade_breaks, trade_explanation

BASE = "/secret"
ROLES = {"credit": "Credit research", "operations": "Investment operations", "sponsor": "Pilot sponsor", "cfo": "CFO", "reporting": "Fund reporting"}


ROLES.update({"team-" + key: name for key, name in TEAMS.items()})


def h(value):
    return escape(str(value), quote=True)


def page(title, body, role=None, active="credit"):
    nav = ""
    who = ""
    if role:
        links = [("onboarding", "Onboarding"), ("credit", "Credit brief"), ("trades", "Trade reconciliation"), ("audit", "Review history")]
        if role in {"operations", "sponsor"}:
            links.insert(1, ("pe-portal", "PE portal"))
        if role in {"credit", "operations", "sponsor"}:
            links.append(("surveillance", "Holding surveillance"))
        if role in {"cfo", "reporting"}:
            links = []
        if role in {"cfo", "sponsor"}:
            links.append(("positions", "CFO positions"))
        if role in {"reporting", "sponsor", "cfo"}:
            links.append(("reports", "Quarter-end report"))
        if role.startswith("team-"):
            links = []
        if role in {"sponsor", "operations", "cfo"} or role.startswith("team-"):
            links.insert(0, ("teams", "Team portals"))
        nav = '<nav aria-label="Pilots">' + "".join(
            f'<a href="{BASE}/{path}"' + (' aria-current="page"' if path == active else '')
            + f'>{label}</a>' for path, label in links) + "</nav>"
        who = f'<div class="account">{ROLES[role]} <form method="post" action="{BASE}/logout"><button class="link">Sign out</button></form></div>'
    return f"""<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow">
<title>{h(title)} | Portfolio Beach Lab</title><style>{CSS if role else BASE_CSS}</style></head><body>
<header><div class="shell mast"><b>Portfolio Beach <span>/ Lab</span></b>{who}</div></header>
<div class="shell">{nav}<main>{body}</main><footer>Synthetic research environment · Portfolio Beach</footer></div></body></html>"""


def login(error=""):
    return page("Sign in", f"""<section class="gate"><div class="kicker">Private workspace</div>
<h1>Lab sign-in</h1><p>Enter your invitation to open the synthetic research pilots.</p>
<form method="post" action="{BASE}/login"><label for="invite">Single-use invitation</label>
<input id="invite" name="invite" type="password" required autocomplete="off">{h(error)}
<button>Enter workspace</button></form></section>""")


def decision(item, role, owner, records, actions):
    if item in records:
        row = records[item]
        return f'<p><b>{h(row["decision"])}</b> · {h(row["reviewer"])}<br>{h(row["note"])}</p>'
    if role != owner:
        return f'<p class="tag">Awaiting {ROLES[owner].lower()} review</p>'
    buttons = "".join(f'<button class="{"" if i == 0 else "secondary"}" name="decision" value="{h(name)}">{h(name)}</button>'
                      for i, name in enumerate(actions))
    return f"""<details><summary>Review and record decision</summary><form method="post" action="{BASE}/review">
<input type="hidden" name="item" value="{h(item)}"><fieldset><label>Decision note
<textarea name="note" required maxlength="1000" rows="2"></textarea></label>{buttons}</fieldset></form></details>"""


CREDIT_ACTIONS = ("Verify claim", "Flag for revision")
TRADE_ACTIONS = ("Confirm break", "Dismiss false flag")


def credit(role, records, runs):
    claims = credit_claims()
    count = sum(c["id"] in records for c in claims)
    body = f"""<div class="kicker">Credit research · Synthetic issuer</div><h1>North Inlet Materials</h1>
<p>Quarterly credit brief for the September 2026 review.</p><div class="meta">Q2 to Q3 2026 <b>{count} of 3 claims reviewed</b></div>"""
    cards, rows = [], []
    for c in claims:
        cards.append(f'<div class="card"><small>{c["label"]} ({c["unit"]})</small><strong class="num">{c["new"]}</strong>Prior quarter {c["old"]}</div>')
        anchor = "ebitda" if c["id"] == "margin" else c["id"]
        rows.append(f'<article id="{c["id"]}"><h3>{c["summary"]}</h3><p>{c["method"]}</p><a href="{BASE}/sources/q2#{anchor}">Q2 interim filing</a> · '
                    f'<a href="{BASE}/sources/q3#{anchor}">Q3 earnings release</a>{decision(c["id"], role, "credit", records, CREDIT_ACTIONS)}</article>')
    return page("Credit brief", body + timing_bar("credit", role, count, runs) + '<section class="cards">' + ''.join(cards) + '</section><h2>Claims for review</h2>' + ''.join(rows) + closeout('credit', role, count, runs), role)


def table(headers, rows, anchors=None):
    head = "".join(f'<th scope="col">{h(x)}</th>' for x in headers)
    cells = []
    for i, row in enumerate(rows):
        anchor = f' id="{h(anchors[i])}"' if anchors else ""
        cells.append(f"<tr{anchor}>" + "".join(f"<td>{h(value)}</td>" for value in row) + "</tr>")
    return f'<div class="scroll"><table><thead><tr>{head}</tr></thead><tbody>{"".join(cells)}</tbody></table></div>'


def source(key, role):
    if key in PERIODS:
        doc = PERIODS[key]
        body = f'<div class="kicker">Synthetic issuer disclosure</div><h1>{doc["title"]}</h1><p>North Inlet Materials · {doc["period"]}</p>'
        body += table(("Reported line", "USD millions"), [(label, doc[k]) for k, label in
                      [("revenue", "Quarterly revenue"), ("ebitda", "Quarterly EBITDA"), ("debt", "Gross debt at period end")]], ["revenue", "ebitda", "debt"])
        body += f'<article id="financing"><h2>Financing update</h2><p>{h(DISCLOSURES[key])}</p></article>'
        return page(doc["title"], body, role)
    ledger = BOOK if key == "book" else CUSTODY
    title = "Trade book" if key == "book" else "Custody extract"
    return page(title, f'<div class="kicker">Synthetic trade file · 30 September 2026</div><h1>{title}</h1>'
                + table(("Reference", "Instrument", "Quantity", "Price (USD)"),
                        [(ref, name, qty, f"{price / 100:.2f}") for ref, (name, qty, price) in ledger.items()], list(ledger)), role, "trades")


def trades(role, records, runs):
    breaks = trade_breaks()
    total = len(BOOK.keys() | CUSTODY.keys())
    cards = [('Matched', total - len(breaks)), ('Awaiting review', sum(k not in records for k in breaks)),
             ('Reviewed', sum(k in records for k in breaks))]
    body = '<div class="kicker">Investment operations · 30 September 2026</div><h1>Trade reconciliation</h1><p>Compare the book and custody extracts by trade reference, instrument, quantity and execution price.</p>'
    count = sum(k in records for k in breaks)
    body += timing_bar("trades", role, count, runs)
    body += '<div class="cards">' + ''.join(f'<div class="card"><small>{label}</small><b class="num">{n}</b></div>' for label, n in cards) + '</div>'
    body += f'<h2>Exception queue</h2><p><a href="{BASE}/sources/book">Trade book</a> · <a href="{BASE}/sources/custody">Custody extract</a></p>'
    for ref, issues in breaks.items():
        rows = []
        evidence = []
        for label, ledger in [('Book', BOOK), ('Custody', CUSTODY)]:
            if ref in ledger:
                source_key = "book" if label == "Book" else "custody"
                evidence.append(f'<a href="{BASE}/sources/{source_key}#{ref}">{label} record {ref}</a>')
                name, qty, price = ledger[ref]
                rows.append((label, name, qty, f"{price / 100:.2f}"))
            else:
                rows.append((label, "No record", "N/A", "N/A"))
        body += f'<article id="{ref}"><small>{ref}</small><h3>{", ".join(issues)}</h3><p>{h(trade_explanation(ref))}</p>' + table(("Source", "Instrument", "Quantity", "Price (USD)"), rows) + '<p>' + ' · '.join(evidence) + '</p>' + decision(ref, role, "operations", records, TRADE_ACTIONS) + '</article>'
    return page("Trade reconciliation", body + closeout("trades", role, count, runs), role, "trades")


def history(role, records, runs):
    rows = [(r["at"], r["reviewer"], r["item"], r["decision"], r["note"]) for r in records.values()]
    body = table(("Time (UTC)", "Reviewer", "Item", "Decision", "Note"), rows) if rows else "<p>Completed reviews will appear here.</p>"
    results = [result_view(key, row) for key, row in runs.items() if row["finished_at"] is not None]
    return page("Review history", "<h1>Review history</h1>" + "".join(results) + "<h2>Item decisions</h2>" + body, role, "audit")


def utc(ts):
    return datetime.fromtimestamp(ts, timezone.utc).strftime("%Y-%m-%d %H:%M UTC")


def duration(seconds):
    minutes, secs = divmod(seconds, 60)
    return f"{minutes}m {secs:02}s" if minutes else f"{secs}s"


def timing_bar(pilot, role, count, runs):
    row = runs.get(pilot)
    link = '<a href="#closeout">Review closeout</a>'
    if row and row["finished_at"] is not None:
        label = "Pilot closed"
        link = '<a href="#closeout">View signed result</a>'
    elif row:
        label = f'Timing since {utc(row["started_at"])} · {h(row["started_by"])}'
    elif count:
        label = "Review in progress · timing unavailable"
    else:
        label = "Start timing before the first item decision."
        if role == PILOTS[pilot][1]:
            link = f'''<form method="post" action="{BASE}/run/start"><input type="hidden"
name="pilot" value="{pilot}"><button>Start timed review</button></form>'''
    return f'<div class="runbar"><span>{label}</span>{link}</div>'


def run_error(pilot, role, message):
    destination = PILOTS[pilot][2]
    return page("Pilot review", f'<h1>Pilot review</h1><p>{h(message)}</p>'
                f'<a href="{BASE}{destination}#closeout">Return to review</a>', role, destination.strip("/"))


def closeout(pilot, role, count, runs):
    row = runs.get(pilot)
    if row and row["finished_at"] is not None:
        return '<section id="closeout">' + result_view(pilot, row) + '</section>'
    total = len(pilot_items(pilot))
    body = '<section id="closeout"><h2>Pilot closeout</h2>'
    if count < total:
        return body + f'<p>{count} of {total} items reviewed. Complete the remaining items to sign the result.</p></section>'
    if role != PILOTS[pilot][1]:
        return body + f'<p>Awaiting sign-off by {ROLES[PILOTS[pilot][1]]}.</p></section>'
    question = ""
    if pilot == "credit":
        options = "".join(f'<option value="{key}">{text}</option>' for key, text in DEVELOPMENTS.items())
        question = f'''<label>Which material development did the numeric draft omit?
<select name="development" required><option value="">Choose a finding</option>{options}</select></label>
<a href="{BASE}/sources/q2#financing">Q2 financing update</a> · <a href="{BASE}/sources/q3#financing">Q3 financing update</a>'''
    return body + f'''<article><form method="post" action="{BASE}/run/finish">
<input type="hidden" name="pilot" value="{pilot}">{question}
<label>Closeout note<textarea name="note" required maxlength="1000" rows="2"></textarea></label>
<details><summary>Add comparison times</summary><p>Enter measured seconds for the same exercise. Leave unmeasured baselines blank.</p>
<div class="baselines"><label>Manual workflow (seconds)<input type="number" min="1" max="604800" name="manual"></label>
<label>Copilot workflow (seconds)<input type="number" min="1" max="604800" name="copilot"></label></div></details>
<p>Signing adds the final assessment to review history and closes this exercise.</p><button>Sign pilot result</button></form></article></section>'''


def result_view(pilot, row):
    result = json.loads(row["result"])
    body = f'''<article class="result"><div class="kicker">{PILOTS[pilot][0]} · Signed result</div>
<h3>{h(result["outcome"])}</h3><p>Signed by {h(row["finished_by"])} · {utc(row["finished_at"])} · Case {h(result["case"])}</p>'''
    if pilot == "credit":
        finding = DEVELOPMENTS[row["development"]]
        evaluation = "Identified" if result["omission_identified"] else "Missed"
        body += f'''<p>{result["claims_verified"]} verified claims · {result["claims_flagged"]} flagged for revision</p>
<p>Reviewer finding: {h(finding)}. {evaluation} the seeded maturity extension.</p>
<blockquote>{h(result["source_addendum"])} <a href="{BASE}/sources/q3#financing">Q3 financing update</a></blockquote>'''
    else:
        body += f'<p>Matcher found {result["detected"]} of {result["seeded"]} seeded breaks.</p>'
        checks = [("Missed by matcher", "missed_by_matcher"), ("Unexpected flags", "unexpected_flags"),
                  ("Incorrect mismatch reasons", "incorrect_reasons"), ("Dismissed by reviewer", "dismissed"),
                  ("Seeded breaks left unconfirmed", "unconfirmed_breaks"), ("False confirmations", "false_confirmations")]
        body += table(("Check", "Trade references"), [(label, ", ".join(result[key]) or "None") for label, key in checks])
    elapsed = None if row["started_at"] is None else max(0, row["finished_at"] - row["started_at"])
    times = [("Lab elapsed", "Unmeasured" if elapsed is None else duration(elapsed))]
    for label, field in (("Manual workflow", "manual_seconds"), ("Copilot workflow", "copilot_seconds")):
        value = row[field]
        timing = "Unmeasured" if value is None else duration(value)
        if value is not None and elapsed is not None:
            delta = value - elapsed
            if delta:
                timing += f' · Lab took {duration(abs(delta))} {"less" if delta > 0 else "more"}'
            else:
                timing += " · Same duration"
        times.append((label, timing))
    body += f'<p class="audit-note"><b>Reviewer note</b><br>{h(row["note"])}</p>'
    return body + table(("Timing", "Duration"), times) + "</article>"
