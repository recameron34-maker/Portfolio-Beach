import json

import quarter
import surveillance as sv
from finance_views import dollars, figures
from portfolio import BASE_BOOK
from views import BASE, ROLES, h, page, table

NAMES = {p.id: p.name for p in BASE_BOOK}
MONITOR = BASE + "/surveillance"
REPORT = BASE + "/reports"


def evidence_tables(evidence):
    rows = ([f"{v:,}" if type(v) is int else v for v in row] for row in evidence["rows"])
    return (f'<h3>{h(evidence["source"])}</h3>' + table(evidence["columns"], rows)
            + f'<h3>Governing terms</h3><p>{h(evidence["rule"])}</p>')


def monitoring(db, role, key="", message=""):
    body = '<p class="kicker">September 2026 · Synthetic close</p><h1>Holding surveillance</h1>'
    if message:
        body += f'<p role="alert">{h(message)}</p>'
    if not key:
        records = [sv.latest(db, k) for k in sv.CASES]
        confirmed = sum(r["state"] == "Confirmed" for r in records)
        queries = sum(r["state"] == "Query open" for r in records)
        body += figures([("Assigned checks", len(records)), ("Confirmed", confirmed), ("Open queries", queries)])
        body += '<div class="scroll"><table><thead><tr><th>Holding</th><th>Check</th><th>Assigned team</th><th>Review</th></tr></thead><tbody>'
        for (ident, case), row in zip(sv.CASES.items(), records):
            body += (f'<tr><td><a href="{MONITOR}?case={ident}">{h(NAMES[ident])}</a><br><small>{ident}</small></td>'
                     f'<td>{case["title"]}</td><td>{ROLES[case["role"]]}</td><td>{h(row["state"])}</td></tr>')
        return page("Holding surveillance", body + "</tbody></table></div>", role, "surveillance")
    if key not in sv.CASES:
        raise KeyError(key)
    case = sv.CASES[key]
    last = sv.latest(db, key)
    # A signed check continues to display its original source rows and terms.
    signed = last["state"] == "Confirmed"
    evidence = json.loads(last["evidence"]) if signed else case
    finding = evidence["finding"] if signed else sv.calculate(key).finding
    body += (f'<p><a href="{MONITOR}">All surveillance checks</a></p><h2>{h(NAMES[key])}</h2>'
             f'<p>{key} · {case["title"]} · {ROLES[case["role"]]}</p>'
             f'<div class="meta"><b>{h(finding)}</b><span class="state">{h(last["state"])}</span></div>'
             '<section id="source" class="band"><h2>Source records</h2>' + evidence_tables(evidence) + '</section>')
    if signed:
        body += (f'<h2>Verified calculation</h2><p><strong>{h(evidence["value"])}{h(evidence["unit"])}</strong> · '
                 f'{h(evidence["detail"])}</p>')
    elif role in {case["role"], sv.team_role(key)}:
        body += f'''<section class="band"><h2>Record your check</h2><form method="post" action="{MONITOR}">
<input type="hidden" name="case" value="{key}"><input type="hidden" name="revision" value="{last["id"]}">
<label>{h(case["question"])}<input name="answer" inputmode="text" maxlength="32" autocomplete="off"></label>
<label>Review note<textarea name="note" rows="2" maxlength="1000" required></textarea></label>
<p>Recalculate from the source records. You can leave the result blank to open a data query.</p>
<button name="action" value="confirm">Confirm calculation</button>
<button class="secondary" name="action" value="query">Raise data query</button></form></section>'''
    history = db.execute("SELECT at,actor,state,note FROM surveillance_events WHERE holding=? ORDER BY id DESC", (key,)).fetchall()
    if history:
        body += '<h2>Review history</h2>' + table(("UTC", "Reviewer", "Decision", "Note"), history)
    return page(case["title"], body, role, "surveillance")


def report_body(data):
    book, classes = data["positions"], data["allocation"]
    body = figures([("Reported fair value", dollars(data["fair_value"])), ("Cost", dollars(data["cost"])),
                   ("Holdings", len(book)), ("Classes reporting", sum(r["count"] > 0 for r in classes))])
    body += ('<h2>Quarter-end commentary</h2>'
             f'<p>The September close records {len(book)} direct holdings at {dollars(data["fair_value"])} fair value '
             f'against {dollars(data["cost"])} of cost. The difference is {dollars(data["fair_value"] - data["cost"])}.</p>')
    body += '<h2>Reconciliation to the close schedule</h2>' + table(
        ("Reporting class", "Holdings", "Cost (USD)", "Fair value (USD)"),
        [(r["label"], r["count"], dollars(r["cost"]), dollars(r["fair_value"])) for r in classes])
    body += '<details><summary>Team contributions and approval history</summary>' + table(
        ("Team", "Published source", "Version", "Reviewer", "UTC"),
        [(src["team"], src["source"], src["batch"] or "Baseline", src["reviewer"] or "", src["at"] or "")
         for src in data["sources"].values() if src]) + '</details>'
    body += '<h2>Surveillance findings</h2>'
    for check in data["checks"]:
        ev = check["evidence"]
        body += (f'<details><summary>{h(check["holding"])} · {h(ev["finding"])} · {h(ev["value"])}{h(ev["unit"])}</summary>'
                 f'<p>{h(ev["detail"])}</p>' + evidence_tables(ev) + f'<p>Confirmed by {h(check["actor"])} · '
                 f'{h(check["at"])} UTC</p><blockquote>{h(check["note"])}</blockquote></details>')
    body += '<details><summary>Position values and valuation sources</summary>' + table(
        ("Holding", "Vehicle", "Cost (USD)", "Fair value (USD)", "Valuation source"),
        [(p["name"], p["vehicle"], dollars(p["cost"]), dollars(p["fair_value"]), p["source"]) for p in book]) + '</details>'
    pe = data["pe_approval"]
    if pe:
        body += f'<p>PE extract #{pe["id"]} approved by {h(pe["approved_by"])} · {h(pe["approved_at"])} UTC.</p>'
    return body


def reporting(db, role, message=""):
    row = quarter.report(db, role)
    body = '<p class="kicker">Fund reporting · 30 September 2026 · USD</p><h1>Quarter-end report</h1>'
    if message:
        body += f'<p role="alert">{h(message)}</p>'
    if not row and role == "cfo":
        return page("Quarter-end report", body + '<p>The September report will appear here after sponsor release.</p>', role, "reports")
    if row:
        body += f'<p class="meta"><b>Version {row["id"]}</b><span class="state">{h(row["state"])}</span></p>'
        body += report_body(json.loads(row["snapshot"]))
        body += f'<h2>Preparation note</h2><p>{h(row["preparation_note"])} · {h(row["preparer"])} · {h(row["prepared_at"])} UTC</p>'
        if row["reviewer"]:
            body += f'<h2>Sponsor decision</h2><p>{h(row["decision_note"])} · {h(row["reviewer"])} · {h(row["reviewed_at"])} UTC</p>'
        if row["state"] == "Released":
            body += f'<p><a class="cta" href="{REPORT}/positions.csv">Download released positions (CSV)</a></p>'
    form = f'<form method="post" action="{REPORT}"><input type="hidden" name="revision" value="{quarter.revision(db)}">'
    if not row or row["state"] == "Returned":
        data, blockers = quarter.close_data(db)
        body += '<section class="band"><h2>Prepare the September close</h2>'
        if blockers:
            body += '<p>Outstanding close controls</p><ul>' + ''.join(f'<li>{h(item)}</li>' for item in blockers) + '</ul>'
            if role == "sponsor":
                body += f'<p><a href="{BASE}/pe-portal">PE intake</a> · <a href="{MONITOR}">Holding surveillance</a></p>'
        else:
            if row:
                body += '<details><summary>Reconciled figures for the next version</summary>' + report_body(data) + '</details>'
            else:
                body += report_body(data)
            if role == "reporting":
                body += form + '''<label>Preparation note<textarea name="note" rows="2" maxlength="1000" required></textarea></label>
<button name="action" value="submit">Submit report to sponsor</button></form>'''
            else:
                body += '<p>All controls reconciled. Fund reporting can submit the close.</p>'
        body += '</section>'
    elif row["state"] == "Submitted" and role == "sponsor":
        body += '<section class="band"><h2>Review the report</h2>' + form + '''<label>Sponsor decision note
<textarea name="note" rows="2" maxlength="1000" required></textarea></label>
<button name="action" value="release">Release report to CFO</button>
<button class="secondary" name="action" value="return">Return for revision</button></form></section>'''
    if role != "cfo":
        previous = db.execute("SELECT id,state,preparer,preparation_note,reviewer,decision_note FROM close_reports WHERE period=? ORDER BY id DESC",
                              (quarter.AS_OF,)).fetchall()
        if previous:
            body += '<h2>Version history</h2>' + table(("Version","State","Prepared by","Preparation note","Reviewer","Decision note"),
                                                      ([v if v is not None else "" for v in r] for r in previous))
    return page("Quarter-end report", body, role, "reports")
