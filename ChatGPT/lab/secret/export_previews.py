"""Export the synthetic Lab walkthroughs from a fresh browser-check capture directory."""
import argparse
import base64
import json
import re
import shutil
from contextlib import closing
from pathlib import Path
from tempfile import TemporaryDirectory

import finance_views
import lab
import portal
import portfolio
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


def cfo_sections(db, state):
    pages = [(state, "", "")]
    pages.extend((f"{state}-class-{key}", key, "") for key in portfolio.CLASSES)
    pages.extend((f"{state}-holding-{p.id}", "", p.id) for p in portfolio.holdings(db))
    for slug, category, ident in pages:
        body = finance_views.cfo_page(db, "cfo", category, ident).split("<main>", 1)[1].split("</main>", 1)[0]
        body = re.sub(r'href="\?class=([^"]+)#holdings"', rf'href="#{state}-class-\1"', body)
        body = re.sub(r'href="\?holding=([^"]+)"', rf'href="#{state}-holding-\1"', body)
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
    with TemporaryDirectory() as tmp:
        database = Path(tmp) / "preview.sqlite"
        lab.initialize(database)
        with closing(lab.database(database)) as db:
            def act(action, service="dataverse", role="operations"):
                fields = dict(action=action, service=service, revision=str(portal.revision(db)))
                portal.act(db, dict(role=role, reviewer=role), fields)

            for action in ("enable", "test", "stage"):
                act(action)
            for action in ("enable", "test", "handoff"):
                act(action, "powerapps")
            sections.update(cfo_sections(db, "before"))
            act("approve", role="sponsor")
            sections.update(cfo_sections(db, "after"))

    picture = data_url(captures / "pe-rehearsal.png", "image/png")
    sections["portal"] = ('<h1>PE portal rehearsal</h1><p>The extract passed the close controls. '
                          'The sponsor can review the staged holdings.</p>'
                          f'<img alt="PE portal rehearsal with staged holdings" style="width:100%;height:auto" src="{picture}">')
    pages = "".join(f'<section id="{slug}" hidden>{body}</section>' for slug, body in sections.items())
    finance = shell("PE onboarding and CFO positions | Lab preview") + '''<div class="shell"><nav>
<a href="#guide">After approval guide</a><a href="#portal">PE rehearsal</a>
<a href="#before">CFO before intake</a><a href="#after">CFO after approval</a></nav><main>''' + pages + '''</main></div><script>
function show() {
  const pages = Array.from(document.querySelectorAll('main > section'));
  const current = pages.find(section => section.id === location.hash.slice(1)) || document.getElementById('after');
  for (const page of pages) page.hidden = page !== current;
  for (const link of document.querySelectorAll('nav a')) {
    if (link.hash.slice(1) === current.id.split('-')[0]) link.setAttribute('aria-current','page');
    else link.removeAttribute('aria-current');
  }
  if (current.id.includes('-class-')) current.querySelector('.holdings').scrollIntoView();
  else scrollTo(0,0);
}
onhashchange = show;
show();
</script></html>'''
    output.mkdir(parents=True, exist_ok=True)
    (output / "Finance.html").write_text(finance)
    (output / "Microsoft-setup.html").write_text(shell("Microsoft MCP setup | Lab preview") + '<main class="shell">' + guide + "</main></html>")
    (output / "Onboarding.html").write_text(onboarding)
    shutil.copyfile(captures / "cfo-book.png", output / "CFO.png")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("captures", type=Path, help="LAB_CAPTURE_DIR from browser-check.mjs")
    parser.add_argument("--output", type=Path, default=OUTPUT)
    args = parser.parse_args()
    export(args.captures, args.output)
