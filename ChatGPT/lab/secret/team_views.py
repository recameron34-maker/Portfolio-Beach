"""Directory and intake surfaces for the six proposed team portals."""
import json

import feeds
import portal
import surveillance
from finance_views import dollars, figures
from portfolio import CLASSES, holdings
from views import BASE, h, page, table

DIRECTORY = BASE + "/teams"


def visible(role, key):
    return role in {"sponsor", "cfo"} or role == "team-" + key or (role == "operations" and key == "pe")


def source_label(origin):
    if origin is None:
        return "Awaiting first approval"
    return origin["source"] + (f' #{origin["batch"]}' if origin["batch"] else "")


def directory(db, role):
    book = holdings(db)
    body = '<p class="kicker">Portfolio Beach Lab · September 2026</p><h1>Team portals</h1>'
    body += '<p>Each team owns its intake and review work. Its approved positions feed the company-wide CFO book.</p>'
    keys = [k for k in feeds.TEAMS if visible(role, k)]
    origins = {k: feeds.provenance(db, k) for k in keys}
    visible_book = [p for p in book if p.asset_class in origins]
    reporting = {p.asset_class for p in visible_book}
    body += figures([("Team workspaces", len(keys)), ("Classes reporting", len(reporting)),
                     ("Approved team feeds", sum(bool(origin and origin["batch"]) for origin in origins.values())),
                     ("Reported fair value", dollars(sum(p.fair_value for p in visible_book)) if visible_book else "Pending")])
    body += '<div class="scroll"><table><thead><tr><th>Team workspace</th><th>Reporting class</th><th>Source in CFO book</th><th class="numcell">Holdings</th><th class="numcell">Fair value (USD)</th></tr></thead><tbody>'
    for key in keys:
        rows = [p for p in visible_book if p.asset_class == key]
        value = dollars(sum(p.fair_value for p in rows)) if rows else "Pending"
        body += (f'<tr><td><a href="{DIRECTORY}/{key}">{feeds.TEAMS[key]}</a></td><td>{CLASSES[key]}</td>'
                 f'<td>{h(source_label(origins[key]))}</td><td class="numcell">{len(rows)}</td><td class="numcell">{value}</td></tr>')
    return page("Team portals", body + '</tbody></table></div>', role, "teams")


def workspace(db, role, key, message="", entered=None):
    origin = feeds.provenance(db, key)
    book = [p for p in holdings(db) if p.asset_class == key]
    value = sum(p.fair_value for p in book)
    cost = sum(p.cost for p in book)
    body = (f'<p><a href="{DIRECTORY}">Team portals</a> / {CLASSES[key]}</p><h1>{feeds.TEAMS[key]}</h1>'
            '<p>30 September 2026 · Direct holdings · USD</p>')
    if message:
        body += f'<p role="alert">{h(message)}</p>'
    body += figures([("Reported fair value", dollars(value) if book else "Pending"),
                    ("Reported cost", dollars(cost) if book else "Pending"), ("Holdings in CFO book", len(book))])
    body += f'<h2>Current contribution</h2><p>{h(source_label(origin))}'
    if origin and origin["reviewer"]:
        body += f' · Approved by {h(origin["reviewer"])} · {h(origin["at"])} UTC'
    body += '</p>'
    if book:
        body += table(("Holding ID", "Holding", "Cost (USD)", "Fair value (USD)", "Valuation source"),
                      [(p.id, p.name, dollars(p.cost), dollars(p.fair_value), p.source) for p in book])
    if role in {"sponsor", "cfo"}:
        body += f'<p><a href="{BASE}/positions?class={key}#holdings">View in CFO book</a></p>'
    if role == "cfo":
        return page(feeds.TEAMS[key], body, role, "teams")
    if key == "pe":
        pending = portal.pending(db)
        body += '<section class="band"><h2>Portal intake</h2>'
        body += '<p>A staged extract is awaiting sponsor review.</p>' if pending else '<p>Read the synthetic Dataverse extract and stage its reconciled positions.</p>'
        body += f'<a href="{BASE}/pe-portal">Open PE connector rehearsal</a></section>'
        return page(feeds.TEAMS[key], body, role, "teams")
    for position in book:
        if position.id in surveillance.CASES:
            body += f'<p><a href="{BASE}/surveillance?case={position.id}">Review {h(surveillance.CASES[position.id]["title"].lower())}</a></p>'
    current = feeds.latest(db, key)
    base_form = (f'<form method="post" action="{DIRECTORY}/{key}"><input type="hidden" name="revision" '
                 f'value="{feeds.revision(db, key)}">')
    if current and current["state"] == "Staged":
        body += f'<section class="band"><h2>Staged feed #{current["id"]}</h2><p>Prepared by {h(current["staged_by"])} · {h(current["staged_at"])} UTC</p>'
        previous = {p.id: p.fair_value for p in book}
        body += table(("Holding", "Cost (USD)", "Proposed fair value", "Change from book"),
                      [(p["name"], dollars(p["cost"]), dollars(p["fair_value"]), dollars(p["fair_value"] - previous[p["id"]]))
                       for p in json.loads(current["positions"])])
        body += f'<p>Source controls · {dollars(current["cost_control"])} cost · {dollars(current["value_control"])} fair value</p><blockquote>{h(current["stage_note"])}</blockquote>'
        if role == "sponsor":
            body += base_form + '''<label>Feed decision note<textarea name="note" maxlength="800" required></textarea></label>
<button name="action" value="approve">Approve team feed</button><button class="secondary" name="action" value="return">Return team feed</button></form>'''
        body += '</section>'
    elif role == "team-" + key:
        fields = entered or {}
        body += '<section class="band"><h2>Submit position feed</h2><p>Use the full synthetic roster. Enter whole USD and reconcile the two totals to the source schedule.</p>'
        body += base_form + f'''<label>Position CSV<textarea name="csv" rows="{len(book)+2}" required>{h(fields.get("csv", feeds.template(db, key)))}</textarea></label>
<div class="baselines"><label>Source cost control (USD)<input name="cost_control" inputmode="numeric" value="{h(fields.get("cost_control", cost))}" required></label>
<label>Source fair value control (USD)<input name="value_control" inputmode="numeric" value="{h(fields.get("value_control", value))}" required></label></div>
<label>Source note<textarea name="note" maxlength="800" required>{h(fields.get("note", ""))}</textarea></label>
<button name="action" value="stage">Stage team feed</button></form></section>'''
    history = db.execute("""SELECT id,state,staged_by,stage_note,decided_by,decision_note FROM team_batches
                         WHERE asset_class=? AND period=? ORDER BY id DESC""", (key, feeds.AS_OF)).fetchall()
    if history:
        body += '<h2>Submission history</h2>' + table(("Batch","State","Preparer","Source note","Reviewer","Decision note"),
                                                      ([v or "" for v in r] for r in history))
    return page(feeds.TEAMS[key], body, role, "teams")
