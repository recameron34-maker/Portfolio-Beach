import json
from urllib.parse import quote

import feeds
import portal
from portfolio import AS_OF, CLASSES, FIELD_MAP, holdings
from views import BASE, h, page, table


def form(version, action, label, service=None, inside=""):
    hidden = {"revision": version, "action": action}
    if service:
        hidden["service"] = service
    inputs = "".join(f'<input type="hidden" name="{key}" value="{h(val)}">' for key, val in hidden.items())
    return f'<form method="post" action="{BASE}/pe-portal">{inputs}{inside}<button>{h(label)}</button></form>'


def routing_guide():
    return f'''<section class="band" id="after-approval"><h2>After approval · Microsoft setup</h2>
<p>Use an approved test environment, a synthetic holding with a known value, and separate operator and reviewer accounts. Record the environment, app, allowed client, table, permitted actions and expected result with the approver.</p>
<details><summary>1. Connect Dataverse for the first read</summary>
<ol><li>In Power Platform admin center, open Manage → Environments → the approved test environment → Settings → Product → Features → Dataverse Model Context Protocol. An administrator checks the environment setting and enables the intended client under Advanced Settings.</li>
<li>Select the test environment in Power Apps and open the approved agent in Copilot Studio. Under Tools choose Add tool → Model Context Protocol → Dataverse MCP Server → Add to agent. Connect as the approved test user. For a supported desktop MCP client, follow Microsoft’s local proxy guide, including tenant consent and the allowed Dataverse CLI client.</li>
<li>Open Edit on the server tool to inspect its allowed tools. In Test your agent, use metadata search and describe to identify the approved table and columns. Request a read-only SELECT through read_query for the one synthetic holding. For example, ask: “Using the approved demo holdings table, show the ID, reporting date, currency and fair value for synthetic holding PE-101.” Substitute the actual approved test table and record. Compare the response with the control record. Confirm the test user can read only the intended scope.</li></ol>
<p><a href="https://learn.microsoft.com/power-apps/maker/data-platform/data-platform-mcp-disable">Environment and client settings</a> ·
<a href="https://learn.microsoft.com/power-apps/maker/data-platform/data-platform-mcp-copilot-studio">Copilot Studio connection</a> ·
<a href="https://learn.microsoft.com/power-apps/maker/data-platform/data-platform-mcp-other-clients">Other clients</a> ·
<a href="https://learn.microsoft.com/power-apps/maker/data-platform/data-platform-mcp">Dataverse tools</a></p></details>
<details><summary>2. Add a Power Apps review handoff</summary>
<p>For the model-driven app agent-feed preview, use the approved test agent in Copilot Studio. Choose Add tool → Power Apps MCP Server → Add and configure. Confirm the app’s agent feed is configured, the reviewer has the required roles, and the selected connection identity is approved. Confirm licence and preview availability with the environment owner.</p>
<p>Discover the tools first. When a test feed write is approved, instruct the test agent to use request_assistance for a synthetic holding discrepancy. Check that the designated reviewer sees a task in Needs Attention and can complete it. Save and publish only to the approved test audience when ready.</p>
<p><a href="https://learn.microsoft.com/power-apps/maker/model-driven-apps/power-apps-mcp-server">Microsoft’s Power Apps MCP setup and tools</a> ·
<a href="https://learn.microsoft.com/power-apps/user/supervise-agents-with-agent-feed">Agent feed review</a></p></details>
<details><summary>3. Disconnect and verify</summary>
<p>Remove the test agent’s tool connection and withdraw its specific client grant where appropriate. Reconnect as the test user and verify the read or handoff is unavailable. Check with the environment owner before changing a shared environment-wide setting.</p></details></section>'''


def pe_page(db, role, message=""):
    version = portal.revision(db)
    connections = {r["service"]: r for r in db.execute("SELECT * FROM pe_connections")}
    body = '<h1>PE portal onboarding</h1><p>September 2026 · Synthetic test environment · USD</p>'
    body += f'<p><a href="#after-approval">How to connect Microsoft tools after approval</a></p>'
    if message:
        body += f'<p role="alert">{h(message)}</p>'
    body += '<section><h2>Connector rehearsal</h2><p>These controls start local MCP fixtures. Operations tests and stages the extract. A sponsor approves its inclusion in the positions book.</p>'
    for key, label in portal.SERVICES.items():
        row = connections[key]
        status = "Test passed" if row["ready"] else "On" if row["enabled"] else "Off"
        body += f'<article><div class="headrow"><h3>{label}</h3><span class="state {"enabled" if row["ready"] else ""}">{status}</span></div>'
        body += '<p>' + ("Read the PE holdings extract and compare it with the quarter-end close controls." if key == "dataverse"
                         else "Discover the review tool and rehearse a handoff to the model-driven app’s agent feed.") + '</p>'
        if row["enabled"]:
            body += f'<p>Last check · {h(row["detail"])}</p>'
        if role in {"operations", "team-pe"}:
            toggle = "disable" if row["enabled"] else "enable"
            body += '<div class="filters">' + form(version, toggle, ("Turn off " if row["enabled"] else "Turn on ") + label, key)
            if row["enabled"]:
                scenarios = portal.SCENARIOS if key == "dataverse" else ("ok", "denied")
                options = "".join(f'<option value="{k}"' + (" selected" if row["scenario"] == k else "") + f'>{portal.SCENARIOS[k]}</option>' for k in scenarios)
                body += form(version, "test", f"Test {label}", key, f'<label>{label} test case <select name="scenario">{options}</select></label>')
            body += '</div>'
        body += '</article>'
    body += '</section><section class="band"><h2>September PE extract</h2><p>Close controls · 3 positions · $26,000,000 cost · $28,800,000 fair value. Retesting or switching off Dataverse withdraws any unapproved extract.</p>'
    batch = portal.pending(db)
    approved = db.execute("SELECT * FROM pe_batches WHERE approved_by IS NOT NULL ORDER BY id DESC LIMIT 1").fetchone()
    feedback = db.execute("SELECT * FROM pe_returns ORDER BY batch_id DESC LIMIT 1").fetchone()
    if feedback and not approved:
        body += f'<blockquote><b>Sponsor feedback on extract #{feedback["batch_id"]}</b><br>{h(feedback["note"])} · {h(feedback["actor"])}</blockquote>'
    if batch or approved:
        shown = batch or approved
        rows = json.loads(shown["positions"])
        body += table(("Holding", "Vehicle", "Cost (USD)", "Fair value (USD)"), [(p["name"], p["vehicle"], f'{p["cost"]:,}', f'{p["fair_value"]:,}') for p in rows])
        body += f'<p>Staged by {h(shown["staged_by"])} · {h(shown["staged_at"])} UTC</p>'
        if shown["handoff"]:
            body += '<p>Power Apps rehearsal · ' + ('Task sent to Needs Attention.' if batch else 'Review completed locally.') + '</p>'
    if batch:
        if role in {"operations", "team-pe"} and connections["powerapps"]["ready"] and not batch["handoff"]:
            body += form(version,"handoff","Send simulated review task")
        if role == "sponsor":
            body += form(version,"approve","Approve for CFO view")
            body += '<details><summary>Return extract for changes</summary>' + form(version, "return", "Return extract",
                    inside='<label>Reason for return<textarea name="note" rows="2" required maxlength="1000"></textarea></label>') + '</details>'
        else:
            body += '<p>Awaiting sponsor approval.</p>'
    elif approved:
        body += f'<p>Approved by {h(approved["approved_by"])} · {h(approved["approved_at"])} UTC</p>'
    elif role in {"operations", "team-pe"} and connections["dataverse"]["ready"]:
        body += form(version,"stage","Stage PE holdings")
    else:
        body += '<p>Awaiting a tested Dataverse connection and a staged extract.</p>'
    body += '<details><summary>Portal field mapping</summary>' + table(("Source column","Reporting field"), [(v,k.replace("_"," ")) for k,v in FIELD_MAP.items()]) + '</details></section>'
    body += routing_guide()
    events = db.execute("SELECT at,actor,detail FROM pe_events ORDER BY id DESC LIMIT 20").fetchall()
    if events:
        body += '<section class="band"><h2>Recent intake activity</h2>' + table(("UTC","Reviewer","Event"),events) + '</section>'
    return page("PE portal onboarding", body, role, "pe-portal")


def dollars(value):
    return f"${value:,}" if value >= 0 else f"(${-value:,})"


def figures(pairs):
    return '<dl class="cards">' + ''.join(f'<div class="card"><dt>{h(label)}</dt><dd class="num">{h(val)}</dd></div>' for label,val in pairs) + '</dl>'


def cfo_page(db, role, category="", ident=""):
    book = holdings(db)
    if category and category not in CLASSES:
        raise KeyError(category)
    if ident:
        position = next((p for p in book if p.id == ident), None)
        if position is None:
            raise KeyError(ident)
        return position_page(db, role, position)
    included = {p.asset_class for p in book}
    total = sum(p.fair_value for p in book)
    body = '<h1>Positions across asset classes</h1><p>30 September 2026 · Direct holdings · USD · Synthetic quarter-end close</p>'
    body += figures([("Reported fair value", dollars(total)), ("Reported cost", dollars(sum(p.cost for p in book))),
                     ("Holdings",len(book)), ("Classes reporting",f"{len(included)} of {len(CLASSES)}")])
    body += '<h2>Allocation by reporting class</h2><p>Each direct holding contributes once. Weights use reported fair value. The six pilot categories follow the Lab plan and await confirmation against the official reporting taxonomy.</p>'
    body += '<div class="scroll"><table><thead><tr><th>Asset class</th><th>Source coverage</th><th class="numcell">Holdings</th><th class="numcell">Fair value (USD)</th><th class="numcell">Weight</th></tr></thead><tbody>'
    for key, label in CLASSES.items():
        rows = [p for p in book if p.asset_class == key]
        value = sum(p.fair_value for p in rows)
        origin = feeds.provenance(db, key)
        source = "Awaiting approved PE extract" if origin is None else origin["source"]
        if origin and origin["batch"]:
            source += f' #{origin["batch"]}'
        weight = f"{100 * value / total:.1f}%" if rows and total else "-"
        body += f'<tr><td><a href="?class={key}#holdings">{label}</a></td><td>{source}</td><td class="numcell">{len(rows)}</td><td class="numcell">{dollars(value) if rows else "-"}</td><td class="numcell">{weight}</td></tr>'
    body += f'</tbody><tfoot><tr><th>Reported total</th><td></td><td class="numcell">{len(book)}</td><td class="numcell">{dollars(total)}</td><td class="numcell">100%</td></tr></tfoot></table></div>'
    shown = [p for p in book if not category or p.asset_class == category]
    body += f'<section id="holdings" class="band"><div class="headrow"><h2>{h(CLASSES.get(category,"All holdings"))}</h2>'
    if category:
        body += '<a href="?">Show all holdings</a>'
    body += '</div>'
    if shown:
        body += '<div class="scroll"><table><thead><tr><th>Position</th><th>Vehicle</th><th class="numcell">Cost (USD)</th><th class="numcell">Fair value (USD)</th></tr></thead><tbody>'
        for p in shown:
            body += f'<tr><td><a href="?holding={quote(p.id)}">{h(p.name)}</a><br><small>{h(p.id)}</small></td><td>{h(p.vehicle)}</td><td class="numcell">{dollars(p.cost)}</td><td class="numcell">{dollars(p.fair_value)}</td></tr>'
        body += '</tbody></table></div>'
    else:
        body += '<p>The approved book has no holdings for this class. PE appears after sponsor approval.</p>'
    return page("CFO positions",body+"</section>",role,"positions")


def position_page(db, role, p):
    body = f'<p><a href="{BASE}/positions">CFO positions</a> / <a href="?class={p.asset_class}#holdings">{CLASSES[p.asset_class]}</a></p><h1>{h(p.name)}</h1><p>{h(p.id)} · {h(p.vehicle)} · {AS_OF}</p>'
    body += figures([("Cost",dollars(p.cost)), ("Fair value",dollars(p.fair_value)), ("Value less cost",dollars(p.fair_value-p.cost))])
    body += f'<h2>Valuation source</h2><p>{h(p.source)} · USD</p>'
    origin = feeds.provenance(db, p.asset_class)
    body += f'<p>Team workspace · <a href="{BASE}/teams/{p.asset_class}">{h(origin["team"])}</a></p>'
    if origin["reviewer"]:
        body += f'<p>{h(origin["source"])} #{origin["batch"]} approved by {h(origin["reviewer"])} · {h(origin["at"])} UTC</p>'
    if p.asset_class == "pe":
        batch = db.execute("SELECT * FROM pe_batches WHERE approved_by IS NOT NULL ORDER BY id DESC LIMIT 1").fetchone()
        raw = json.loads(batch["raw_data"])
        record = next(r for r in raw["records"] if r[FIELD_MAP["id"]] == p.id)
        body += table(("Portal column","Source value"), record.items())
        body += f'<p>Approved by {h(batch["approved_by"])} · {h(batch["approved_at"])} UTC</p>'
    elif origin["batch"]:
        body += table(("Approved feed record","Vehicle","Accepted cost (USD)","Accepted fair value (USD)"),
                      [(p.id,p.vehicle,f"{p.cost:,}",f"{p.fair_value:,}")])
    else:
        body += table(("Close pack line","Vehicle","Recorded cost (USD)","Recorded fair value (USD)"),[(p.id,p.vehicle,f"{p.cost:,}",f"{p.fair_value:,}")])
    return page(p.name,body,role,"positions")
