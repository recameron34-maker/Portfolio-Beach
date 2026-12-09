"""Server-rendered workspace for pilot intake and sponsor review."""
from onboarding import PROFILES
from pilots import PILOTS
from views import BASE, ROLES, h, page

LABELS = ("Define scope", "Sponsor review", "Ready to run", "Review pilot", "Signed result")
STATES = ("Scoping", "In review", "Approved", "In progress", "Closed")
EVENT_NAMES = {"submitted": "Intake submitted", "approved": "Scope approved", "returned": "Changes requested"}


def dashboard(role, pilot, teams):
    team = teams[pilot]
    step = team["stage"]
    event = team["event"]
    title, owner, target = PILOTS[pilot]
    state = "Changes requested" if event and event["state"] == "returned" else STATES[step]
    profile = PROFILES[pilot]
    intro = '''<section class="dash-hero"><div><div class="kicker">Lab operations</div>
<h1>Pilot onboarding</h1><p>Define a use case, agree how to measure it, then review the evidence together.</p></div>'''
    approved = sum(t["stage"] >= 2 for t in teams.values())
    pending = sum(t["stage"] == 1 for t in teams.values())
    intro += f'''<dl class="dash-counts"><div><dt>Pilots</dt><dd>{len(teams)}</dd></div>
<div><dt>With sponsor</dt><dd>{pending}</dd></div><div><dt>Approved scope</dt><dd>{approved}</dd></div></dl></section>'''
    switches = []
    for key, (name, team_role, _) in PILOTS.items():
        selected = ' aria-current="true"' if key == pilot else ""
        switches.append(f'<a class="pilot-tab" href="{BASE}/onboarding?pilot={key}"{selected}>'
                        f'<small>{ROLES[team_role]}</small><b>{name}</b></a>')
    intro += '<div class="pilot-tabs" aria-label="Select pilot">' + ''.join(switches) + '</div>'
    steps = []
    for index, label in enumerate(LABELS):
        status = "complete" if index < step else "current" if index == step else "later"
        badge = "✓" if index < step else str(index + 1)
        current = ' aria-current="step"' if index == step else ""
        steps.append(f'<li class="{status}"{current}><span aria-hidden="true">{badge}</span><b>{label}</b></li>')
    intro += f'''<section class="journey"><div class="headrow"><h2>{title}</h2><b class="status">{state}</b></div>
<ol class="steps">{"".join(steps)}</ol></section>'''
    panel = action_panel(role, pilot, team)
    facts = [("Pilot owner", ROLES[owner]), ("Source records", profile["input"]), ("Deliverable", profile["output"]),
             ("Item decisions", f'{team["reviewed"]} of {team["total"]} recorded')]
    aside = '<aside class="profile"><h2>Pilot profile</h2><dl>' + ''.join(
        f'<div><dt>{k}</dt><dd>{h(v)}</dd></div>' for k, v in facts) + '</dl></aside>'
    events = team["events"]
    trail = '<section class="trail"><h2>Onboarding history</h2>'
    if not events:
        trail += '<p>The first submission will appear here with its owner and time.</p>'
    for row in events:
        text = row["note"] or row["use_case"]
        trail += f'<details><summary>{EVENT_NAMES[row["state"]]} · {h(row["actor"])} · {h(row["at"])} UTC</summary><p>{h(text)}</p>'
        if row["state"] == "submitted":
            trail += f'<p><b>Success measure</b> {h(row["measure"])}</p>'
        trail += '</details>'
    if role in {"operations", "sponsor"}:
        intro += f'<section class="band"><h2>Data onboarding</h2><p><a href="{BASE}/pe-portal">PE portal holdings</a> · Dataverse intake, Power Apps review and CFO reporting.</p></section>'
    return page("Pilot onboarding", intro + '<div class="dash-grid">' + panel + aside + '</div>' + trail + '</section>', role, "onboarding")


def action_panel(role, pilot, team):
    _, owner, target = PILOTS[pilot]
    event, step = team["event"], team["stage"]
    revision = event["id"] if event else 0
    form = f'''<form method="post" action="{BASE}/onboarding"><input type="hidden" name="pilot" value="{pilot}">
<input type="hidden" name="revision" value="{revision}">'''
    if step == 0:
        title = "Define the pilot scope"
        body = '<p>Set the workflow and success measure the sponsor will review.</p>'
        if event:
            body += f'<blockquote><b>Sponsor feedback</b><br>{h(event["note"])}</blockquote>'
        if role == owner:
            profile = PROFILES[pilot]
            case = event["use_case"] if event else profile["example"]
            measure = event["measure"] if event else profile["measure"]
            body += form + f'''<label>Use case<textarea rows="2" name="use_case" required maxlength="800">{h(case)}</textarea></label>
<label>Success measure<textarea rows="2" name="measure" required maxlength="800">{h(measure)}</textarea></label>
<label class="check"><input type="checkbox" name="orientation" value="yes" required> I have reviewed the pilot profile and will use synthetic records only.</label>
<button name="action" value="submit">Submit to sponsor</button></form>'''
        else:
            body += f'<p class="tag">Next action belongs to {ROLES[owner]}.</p>'
    else:
        body = f'<dl class="scope"><div><dt>Use case</dt><dd>{h(event["use_case"])}</dd></div><div><dt>Success measure</dt><dd>{h(event["measure"])}</dd></div></dl>'
        if step == 1:
            title = "Review the proposed scope"
            if role == "sponsor":
                body += form + '''<label>Sponsor note<textarea name="note" rows="2" required maxlength="800"></textarea></label>
<button name="action" value="approve">Approve scope</button><button class="secondary" name="action" value="return">Request changes</button></form>'''
            else:
                body += '<p class="tag">Awaiting pilot sponsor decision.</p>'
        else:
            title = {2: "Start the pilot", 3: "Continue the review", 4: "Inspect the signed result"}[step]
            body += f'<blockquote><b>Sponsor decision</b><br>{h(event["note"])} · {h(event["actor"])}</blockquote>'
            href = BASE + target + ("#closeout" if step == 4 else "")
            body += f'<a class="cta" href="{href}">{title} →</a>'
    return f'<section class="action-panel" id="next-step"><h2>{title}</h2>{body}</section>'


def intake_error(pilot, role, message):
    return page("Onboarding decision", f'<h1>Onboarding decision</h1><p>{h(message)}</p>'
                f'<a href="{BASE}/onboarding?pilot={pilot}">Return to pilot onboarding</a>', role, "onboarding")
