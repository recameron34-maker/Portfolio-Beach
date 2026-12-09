"""Read the same brand tokens and bundled typefaces as the Portfolio Beach web app."""
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
BRAND = json.loads((ROOT / "config/brand.json").read_text())
COLORS = BRAND["colors"]
tokens = dict(COLORS["brand"], **COLORS["ui"], **COLORS["status"])
tokens["ui-font"] = ",".join(f'"{font}"' if " " in font else font for font in BRAND["fonts"]["ui"])
BASE_CSS = ":root{" + "".join(f"--{key}:{value};" for key, value in tokens.items()) + "}"
FONTS = {}
CSS = ""
for name, weight in (("Regular", 400), ("Medium", 500), ("SemiBold", 600)):
    filename = f"IBMPlexSans-{name}-Latin1.woff2"
    FONTS[filename] = ROOT / "apps/web/src/app/fonts" / filename
    CSS += f'@font-face{{font-family:"IBM Plex Sans";font-weight:{weight};font-display:swap;src:url("/secret/fonts/{filename}") format("woff2")}}'
BASE_CSS += Path(__file__).with_name("ledger.css").read_text()
CSS += BASE_CSS
