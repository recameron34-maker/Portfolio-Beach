"""Export the synthetic Lab walkthroughs from a fresh browser-check capture directory."""
import argparse
import base64
import json
import re
import shutil
from pathlib import Path

import finance_views
import theme

HERE = Path(__file__).resolve().parent
OUTPUT = HERE.parents[1] / "previews"


def data_url(path, media):
    return f"data:{media};base64," + base64.b64encode(path.read_bytes()).decode("ascii")


def shell(title):
    style = theme.CSS
    for name, path in theme.FONTS.items():
        style = style.replace("/secret/fonts/" + name, data_url(path, "font/woff2"))
    license_file = next(iter(theme.FONTS.values())).with_name("LICENSE.txt")
    license_text = "\n".join(line.rstrip() for line in license_file.read_text().splitlines())
    return f'''<!doctype html><html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>{title}</title><style>{style}</style><script type="text/plain" id="font-license">{license_text}</script>
<header><div class="shell mast"><b>Portfolio Beach / Lab</b><span>Synthetic walkthrough</span></div></header>'''


def book_sections(captures, state):
    # All sections were read through the CFO's authenticated session against the same demo database.
    sections = json.loads((captures / (state + ".json")).read_text())
    for slug, body in sections.items():
        body = re.sub(r'href="(?:/secret/positions)?\?class=([^"]+)#holdings"', rf'href="#{state}-class-\1"', body)
        body = re.sub(r'href="\?holding=([^"]+)"', rf'href="#{state}-holding-\1"', body)
        body = re.sub(r'href="/secret/teams/([a-z-]+)"', rf'href="#{state}-team-\1"', body)
        body = body.replace('href="/secret/teams"', f'href="#{state}-teams"')
        body = body.replace('href="/secret/positions"', f'href="#{state}"').replace('href="?"', f'href="#{state}"')
        body = body.replace('id="holdings" class="band"', 'class="holdings band"')
        yield slug, body


def export(captures, output):
    shots = {f"{team}-{step}": data_url(captures / f"{team}-{step}.png", "image/png")
             for team in ("credit", "operations") for step in range(1, 6)}
    onboarding = (HERE / "onboarding-preview.html").read_text().replace("SCREEN_CAPTURES", json.dumps(shots))
    guide = finance_views.routing_guide().replace("<h2>After approval · Microsoft setup</h2>", "").replace("<details>", "<details open>")
    guide = '<h1>Microsoft MCP setup after approval</h1><p>Start in an approved test environment with a known synthetic record.</p>' + guide
    sections = {"guide": guide}
    for state in ("before", "after"):
        sections.update(book_sections(captures, state))
    csv = data_url(captures / "released-positions.csv", "text/csv;charset=utf-8")
    sections["report"] = (captures / "released-report.html").read_text().replace('href="/secret/reports/positions.csv"',
        f'download="lab-2026-09-30-released-positions.csv" href="{csv}"')
    review = data_url(captures / "team-review.png", "image/png")
    sections["review"] = (f'<h1>Team feed review</h1><p>The sponsor compares the staged bond roster with the last approved book and the team’s source controls.</p>'
                          f'<img alt="Sponsor review of the public credit team submission" style="max-width:100%;height:auto" src="{review}">')
    picture = data_url(captures / "pe-rehearsal.png", "image/png")
    sections["portal"] = ('<h1>PE portal rehearsal</h1><p>The extract passed the close controls. '
                          'The sponsor can review the staged holdings.</p>'
                          f'<img alt="PE portal rehearsal with staged holdings" style="width:100%;height:auto" src="{picture}">')
    pages = "".join(f'<section id="{slug}" hidden>{body}</section>' for slug, body in sections.items())
    finance = shell("Company portals and CFO positions | Lab preview") + '''<div class="shell"><nav>
<a href="#after-teams">Team portals</a><a href="#review">Team feed review</a><a href="#portal">PE rehearsal</a>
<a href="#before">CFO before intake</a><a href="#after">CFO after approval</a><a href="#report">Released report</a><a href="#guide">Microsoft setup</a></nav><main>''' + pages + '''</main></div><script>
function show() {
  const pages = Array.from(document.querySelectorAll('main > section'));
  const current = pages.find(section => section.id === location.hash.slice(1)) || document.getElementById('after-teams');
  for (const page of pages) page.hidden = page !== current;
  const parent = /-teams?$|-team-/.test(current.id) ? 'after-teams' : current.id.split('-')[0];
  for (const link of document.querySelectorAll('nav a')) {
    if (link.hash.slice(1) === parent) link.setAttribute('aria-current','page');
    else link.removeAttribute('aria-current');
  }
  if (current.id.includes('-class-')) current.querySelector('.holdings').scrollIntoView();
  else scrollTo(0,0);
}
onhashchange = show;
show();
</script></html>'''
    output.mkdir(parents=True, exist_ok=True)
    generated = "<!-- @noprettier -->\n"
    (output / "Finance.html").write_text(generated + finance)
    (output / "Microsoft-setup.html").write_text(shell("Microsoft MCP setup | Lab preview") + '<main class="shell">' + guide + "</main></html>")
    (output / "Onboarding.html").write_text(generated + onboarding)
    shutil.copyfile(captures / "company-portals.png", output / "Company-portals.png")
    shutil.copyfile(captures / "cfo-book.png", output / "CFO.png")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("captures", type=Path, help="LAB_CAPTURE_DIR from browser-check.mjs")
    parser.add_argument("--output", type=Path, default=OUTPUT)
    args = parser.parse_args()
    export(args.captures, args.output)
