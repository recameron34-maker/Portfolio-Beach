"""Build the offline team layout review from the Lab's existing synthetic schedules."""
import base64
import json
from pathlib import Path

import pilots
import theme

HERE = Path(__file__).resolve().parent
APP = HERE / "portals"
LAB = HERE.parents[1]
HOST = LAB / "hosting"


def inline(path, media):
    return f"data:{media};base64," + base64.b64encode(path.read_bytes()).decode("ascii")


def export():
    css = theme.CSS.split(":root{", 1)[0] + theme.BASE_CSS.split("}", 1)[0] + "}"
    for name, path in theme.FONTS.items():
        css = css.replace("/secret/fonts/" + name, inline(path, "font/woff2"))
    series = theme.COLORS["chartSeries"]
    css += f":root{{--series:{series[0]};--comparison:{series[1]}}}"
    css += (HOST / "ledger.txt").read_text() + (APP / "portal.css").read_text()
    license_file = next(iter(theme.FONTS.values())).with_name("LICENSE.txt")
    license_text = "\n".join(line.rstrip() for line in license_file.read_text().splitlines())
    fixture = dict(
        schedule=json.loads((HOST / "close.json").read_text()),
        credit=pilots.credit_claims(), disclosures=pilots.DISCLOSURES,
        trades=pilots.BOOK, custody=pilots.CUSTODY, breaks=pilots.trade_breaks(),
    )
    data = json.dumps(fixture, ensure_ascii=False).replace("<", "\\u003c")
    script = (APP / "portal.txt").read_text().replace(
        "./workflow.js", inline(HOST / "workflow.txt", "text/javascript")
    )
    stamp = (HOST / "stamp.txt").read_text().strip()
    html = (APP / "template.html").read_text()
    for key, value in dict(fonts=license_text, style=css, sample=data, program=script, stamp=stamp).items():
        html = html.replace(f"<!--{key}-->", value)
    return html


if __name__ == "__main__":
    (LAB / "previews" / "Team-portals.html").write_text(export())
