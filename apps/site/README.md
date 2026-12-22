# @pb/site

The Portfolio Beach website: a static landing page with an overview of the tool, a feature tour with real screenshots, the controls it enforces, demo videos, brochures and the interactive demo itself. Synthetic data only, as everywhere in this repository: no real firm, fund, company or person appears.

It is a plain static folder. Every URL in it is relative, it asks nothing of any other origin (no CDN, no web font service, no analytics), and it works from any base path on any static host.

```bash
pnpm --filter @pb/site build            # everything, in order (about ten minutes)
pnpm --filter @pb/site build:site-only  # the pages only, with the committed media (no browser needed)
pnpm --filter @pb/site build:artifact   # the private preview: a fragment and its files, in dist-artifact
pnpm --filter @pb/site check            # the built site, served from a sub-path, in headless Chromium
pnpm --filter @pb/site check:artifact   # the same checks over the fragment inside a host document
pnpm --filter @pb/site serve            # look at apps/site/dist on http://127.0.0.1:4173/
pnpm --filter @pb/site start            # Vite dev server for the page (media must exist)
```

## What is in it

| Part | Where |
|---|---|
| The words | `src/content/site.ts`. One file, with the rules for it at the top: say only what the repository shows is built, mark the rest as planned or in progress, no number that is not in the repository, no real name, no em dashes. It also holds the site's one setting, `SITE.findable` (see "Search engines" below). |
| The page | `src/render/` builds the markup when Vite builds (`vite.config.ts`); the browser renders nothing. `src/styles/site.css` is the stylesheet, `src/main.ts` the small behaviours (theme switch, menu, lightbox). `src/render/head.ts` writes the head's extras: the tab icon, a preload for the two faces the opening is set in, the sans of its text and the display face of its title (so it does not rewrap when they arrive), the colour of the browser's bar in each theme, and a link preview's title and description, with no image and no address (both would have to be absolute). Once a reader picks a theme with the switch, `src/theme-bar.ts` gives the bar the page background of that theme, read from the stylesheet's own token. The page is complete without script. |
| Colours and fonts | `scripts/lib/tokens.mjs` derives every colour from `config/brand.json`, light and dark, with the same kind of formulas as the web app's theme. The stylesheet, the brochures and the video captions read those custom properties and write no colour of their own. |
| The mark | The product's stamp (decisions 0029 and 0030), which this package never draws. `scripts/lib/stamp.mjs` reads the web app's tab icon, the one `link[rel=icon]` of `apps/web/index.html`, and gives it back three ways: `stampIconHref()`, the href as written (the 404 page's icon); `stampSvg()`, the icon decoded (`favicon.svg`); and `stampInline(size, slot)`, the same drawing at a size, with the site's class and an id of its own for each place it is set. `iconHrefIn(page)` finds the link and `inlineFrom(icon, size, slot)` makes the inline copy; both fail the build when the page has no such icon or the icon's shape has changed. `src/render/mark.ts` wraps the inline stamp as `mark(size, slot)`: 24px beside the name in the header, the footer and the 404 page, drawn out by an eighth of its box so its paper sits on the text edge. The stamp keeps its own colours in both themes, and the site reads no marks palette. Two tests hold the chain: `apps/web/src/components/marks/tab-icon.test.tsx` holds the icon to the `Stamp` component, and `src/site.test.ts` holds the favicon, the 404 page's icon and every inline stamp to the icon. When the component changes, paste the icon that web test prints into `apps/web/index.html`, then make the brochures and the recordings again: they carry the stamp as pictures. The covers set two larger marks this package cannot draw either: the stamp's standard drawing, with "pb", and the postmark, each rendered once from its component into a file beside it (`apps/web/src/components/marks/stamp-standard.svg` and `postmark.svg`, decision 0030's second way, taken up by decision 0036). `standardStampInline(size, slot)` and `postmarkInline(width, slot)` set them as `stampInline` sets the small one and fail the build on a file drawn another way; `apps/web/src/components/marks/static-marks.test.tsx` renders each again and compares, the postmark dated with the as-of date of the preview's data, and prints the file to save when either has moved. |
| The 404 page | `src/render/not-found.ts`: one self-contained file, since a host serves it at whatever address was not found. It carries the three bundled faces it sets inside itself, as data (the sans in two weights, and the display face for the name and the heading), so it is in the product's type without asking for a file, and its tab icon the same way: the web app's icon link, as written. Its link goes to `/`; set `PB_SITE_BASE=/some/path/` at build time when the site lives under a sub-path. |
| The demo | The interactive preview of the web app (`apps/web/dist-preview`), copied to `dist/demo/` at build time. The copy's entry page keeps the web app's own tab icon, the stamp the site shows too (a page with no icon link would be given the site's, since without one the browser asks for a `/favicon.ico` that is not there), and gets the robots tag (see "Search engines"). "Open the demo" goes to `demo/index.html` in a new tab (`target="_blank" rel="noopener"`), so the site stays open behind it. |
| The Worker | `src/worker/`: on Cloudflare only, it sends plain http to https and adds the HSTS header (see "Publishing"). `handler.ts` is the logic, `index.ts` the entry module, `index.test.ts` the tests. It is not part of `dist`. |

Sections of the page: hero, overview (what it brings together, who uses it, how the work flows), feature tour (nine areas and the roadmap), controls and security, demo videos, brochures, the demo, footer.

Since issue 33's Part 2 (decision 0030): the opening is one centred column over the home shot; what it brings together is two plain lists and a notice; who uses it and the roadmap are quiet tables drawn by `ledger()` in `src/render/page.ts`, which stack on a phone; the controls are a two-column list in the one dark band. `src/render/icons.ts` holds only the eight icons the page draws.

## The media is generated by script, and committed

Everything visual comes from the interactive preview by script, so it can be made again when the tool changes. The output lives in `media/` and is committed, because the host's build cannot run a browser (see "Publishing"). The build copies into `dist/media/` the files the page shows, and nothing else of that folder.

Keep the folder lean: every regeneration adds its size to the repository's history. Only screenshots that the page or a brochure shows are taken, the large file of each is written at a lower WebP quality, and each recording is encoded a second time at a lower bitrate. After the tool changes, run the full build, look at the result, and commit `apps/site/media` in a commit of its own.

| Script | Makes |
|---|---|
| `scripts/capture-screens.mjs` | Screenshots at 1440 by 900 with a device scale factor of 2, light theme, each taken as the mock user who holds the role for that screen. WebP at two widths (2880 and 1440), plus `media/screens/manifest.json`. The opening's picture is also written at 720, 960 and 1200 pixels: a phone of up to about two device pixels to the CSS pixel takes the 720 or 960 file, and one of about three up to about 412 pixels wide (an iPhone at 390 pixels, a Pixel at 412) the 1200 file, instead of the 1440 file. A desktop at standard density takes the 1200 file too, since the page never shows the shot wider than 1180 pixels; a screen that needs more device pixels takes the 1440 or 2880 file (`scripts/lib/shot-widths.mjs`). The page asks for the picture first (`fetchpriority="high"`). `--only name,name` retakes some and keeps the other entries of the manifest. A shot that needs records the recorded demo does not hold (a reporting package, a valuation suggestion) makes them in the page through the demo's simulated commands first, so no shot is of an empty page. |
| `scripts/record-demos.mjs` | Six recordings at 1280 by 720 with Playwright `recordVideo`: a title card, a caption bar that says what is happening, a visible pointer and pauses long enough to read each caption. The title card is the brand's cover (`scripts/lib/demo-overlay.mjs`, decision 0036): a lake navy card (the `deep` token) to the frame's edges; on a limestone tile, since the postmark's ink is that navy, the stamp's standard drawing presses in, then the postmark presses in over its corner and its cancellation lines draw, once each, with the tool's motion tokens (`motionTokensCss()` in `scripts/lib/tokens.mjs` reads them from `apps/web/src/styles.css`); the title in the display face in limestone, the label "Demo video" in light brass, and the prototype notice in muted limestone over a hairline at its foot. Nothing loops or overshoots, and the card holds about three seconds, as before (whole until about 2.9 seconds of a recording, gone by about 3.3). In a recording's frames its small light words show near grey: every stage of a recording keeps colour at a quarter of the resolution, and the tokens are right (decision 0036, item 23). Before it records anything, the script compares the date the postmark's file shows with the preview's as-of date and stops when they differ (`checkPostmarkDate` in `scripts/lib/stamp.mjs`), since the file is rendered once and committed. Its words show once the title's face has loaded (a second at most), so no frame shows them in a stand-in face, and a click made behind the card stays under it. The tokens it is handed apply inside the overlay alone, so the app under it keeps its own. One pixel at the corner, too faint to see, changes its opacity every 200ms: Chromium's screencast sends a frame only when the page paints and skips one that comes before the last is acknowledged, so without it the end of a fade could be lost and a still page recorded mid-fade. While it records, the page shows no scrollbar, so the card and the caption bar reach the frame's right edge. Each caption is also spoken by an open-source voice that runs on the machine (see "Narration"), which makes a recording up to a minute and a half long. WebM (VP8), a poster frame each (960 by 540 at a WebP quality of 0.75: all six load with the page, so they are kept small), and a manifest with every recording's length, size and captions (the page prints the captions as a text list). Each file is then encoded again as VP8 at a constant quality under 480 kbit/s, its quantizer capped at 36 so the pale, warm page and the sand keep their colour (decision 0036), by the ffmpeg that Playwright installs beside its browsers (`PB_FFMPEG` points at another; without one the file is kept as Chromium wrote it, about twice the size). `--only name` records one; `--frames <dir>` writes a still per caption to look at; `--no-compress` skips the second encoding. |
| `scripts/make-brochures.mjs` | The HTML templates in `brochures/` rendered to Letter-size PDFs with `page.pdf()`, a cover thumbnail each, and a manifest with the page counts. The template follows the site's look (`docs/06` section 5) and the brand's (decision 0036): the cover on the page colour, with the stamp's standard drawing at 48pt beside the name, the label in the brass ink, the title in the display face over a short brass rule, and a hairline closing it; the inner sheets on the card colour, near white, for printing, their titles in the display face and their small labels (the running head's title, a step's number) in the brass ink; labels in sentence case, a state as a dot and a word, no scene and no pill. The script sets the stamp before the name at every head (`stampInline(16, 'brochure-N')`) and the standard drawing before the cover's (`standardStampInline(64, 'brochure-cover')`), each parsed as SVG, never as an HTML string; `brochures/brochure.css` draws the one at 16pt in the room the old mark took and the other at 48pt. It fails when a template has no name to set the stamp beside or not exactly one on its cover, and when a sheet's content would run past its footer. `--pages <dir>` writes every sheet as a PNG; `--ui-font "DejaVu Sans"` renders with another font to see that the sheets still fit, and only checks: it writes nothing into `media/brochures`, whether they fit or not. |
| `scripts/shoot-site.mjs` | Screenshots of the built site itself (desktop and phone, light and dark, whole page and each section), for looking at the design. They go to `--out <dir>`, or to the system's temporary folder: never into `media/`. |

`scripts/build.mjs` runs them in order: the preview when it is missing (`apps/web/scripts/build-preview.mjs`, after `tsc -b`), the screenshots, the recordings, the brochures, `vite build`, the copy of the demo, and the employer-data guard over the built folder. Pass `--fresh-preview` after the web app changed, so the media is taken from a new preview.

### Narration

`record-demos.mjs` gives each recording a voice track that reads its captions (decision 0020). The voice, the pace, the spoken form of a few terms and the model files with their SHA-256 values are in `narration.config.json`; `scripts/narrate.py` speaks the captions and `scripts/lib/narration.mjs` lays the clips under the picture at the times the captions appear. Nothing is sent to a service.

- It needs `uv` (the script lists its own dependency, `kokoro-onnx`) and an `ffmpeg` on the PATH that can write Opus (`PB_FFMPEG_AUDIO` names another). The one Playwright installs has no audio.
- Playwright records with the ffmpeg build its own version names (`ffmpeg-<build>/ffmpeg-linux` under its browsers folder) and, from 1.65, asks it for VP9. Where only an older build is installed, the first take stops with "Executable doesn't exist" at that path, or the recording comes out empty with no error from Playwright. A whole run has by then removed `media/videos`: bring it back with `git checkout -- apps/site/media/videos`. To record there, point `PLAYWRIGHT_BROWSERS_PATH` at a folder whose `ffmpeg-<build>/ffmpeg-linux` is a link to an ffmpeg that has `libvpx-vp9` (the system's, say), with `PW_CHROMIUM_PATH` naming the browser. The second encoding still writes VP8, which is what the site ships.
- The first run downloads the model files (about 350 MB) into `apps/site/.cache`, which is ignored, with the clips. `PB_VOICE_MODELS` and `PB_NARRATION_CACHE` move them; `PB_NARRATE_PYTHON` names an interpreter that already has the engine.
- `--no-narration` records without sound, as before.
- To change the voice, edit `voice` and `lang` in `narration.config.json` and record again.

The scripts need Chromium. `PW_CHROMIUM_PATH` points at one; otherwise Playwright's own is used (`pnpm --filter @pb/site exec playwright install chromium`), or the preinstalled build of a cloud sandbox.

Two things to know about the recordings and screenshots:

- The tool, the site and the brochures are set in the bundled faces (`apps/web/src/app/fonts.css`, decisions 0026 and 0036: the sans, and the display face for the name and the titles; `brochures/brochure.css` imports it as the site's stylesheet does), so screenshots, recordings and PDFs look the same whichever machine made them. `--ui-font` still renders the brochures in a wider face, to see that every sheet would fit one.
- A recording plays slightly longer than the script ran: Playwright writes every screen update as at least one frame at 25 frames a second, so anything that paints faster is slowed. The lengths the page shows are read from the files.

## Checks

`pnpm --filter @pb/site check` serves `dist` from `/portfolio-beach/` and fails on any of: a URL in `index.html` that is not relative; a link or asset that does not resolve; a request to another origin; a missing section, alt text or prototype notice; a video without a poster, a playable WebM source or its list of steps; a brochure link that is not a PDF; a text and background pair of the tokens under 4.5 to 1 (light and dark); a serious or critical axe finding on the landing page or the 404 page, light and dark, at 1440, 390 and 360 pixels wide; a horizontal scroll at any of those widths; a menu button on a phone that is squeezed below its 40 by 40 pixels or pushed out of view (the body clips what runs over, so no scroll would show it); a header stamp on a phone that is not its full 24 by 24 pixels; a footer on a phone that no longer shows the name (below 401 pixels only the header's name gives way to the mark); a demo link that does not open a new tab with `rel="noopener"`; a demo that does not open, sign in and render the portfolio from the sub-path; a page without the `noindex` tag while the site is not switched to findable.

`pnpm --filter @pb/site check:artifact` runs the same checks over the private preview build (see below), with the fragment placed in the `<body>` of a minimal host document, and adds its own: the fragment's shape and order, `publish.json`, the limits on file size and count, the address of the demo, the background on `<body>` and the theme following the host's root element.

`pnpm --filter @pb/site check:private` runs the private area over the built site (`build:site-only` is enough), on this machine only and with made-up records: its store in Cloudflare's own runtime, then the full portal in a browser (`scripts/check-private-app.mjs`, decision 0041). An owner signs in with a time code, takes in a workbook and a statement that the script writes, finds the figures on Home that it works out by hand, approves from the second look and signs out. A colleague who may only read finds nothing to change. Every page of the menu is opened at 1440 and 390 pixels, and so are the pages of the earlier portal, whose rows are then brought over. It fails on a page without its heading, an error in the console, a failed request, a page wider than the screen or a figure that differs, and says on which page. `node scripts/check-private-app.mjs --in=webkit` (Safari's engine) and `--in=firefox` walk the full portal in the other browsers people have; Playwright has to have them installed. A pull request runs all three as the job "private portal in a browser".

The repository's own gates cover the source: `pnpm typecheck`, `pnpm lint`, `bash scripts/check-style.sh` and `bash scripts/check-employer-data.sh` (stage new files first: both read tracked files).

## Hosting the folder

`apps/site/dist` is the whole site. Any static host will do: upload the folder as it is and point the host at it.

- Serve `index.html` for a directory address, with the right content types for `.webp`, `.webm` and `.pdf`.
- Serve `404.html` with status 404 for an address that matches no file, if the host offers that.
- No rewrite rule is needed. The demo routes by the URL hash, so it works from a plain file server.
- The largest files are the brochures and the recordings, a few megabytes each; no file is over 12 MB.
- The redirect from http to https and the HSTS header come from the Cloudflare Worker (see "Publishing"). Another host needs its own setting for them.

## Search engines

Every page asks search engines not to list it, with `<meta name="robots" content="noindex">`: the landing page, the 404 page and the demo's entry page (the build adds the tag to the copy of the demo). One switch makes the site findable: set `SITE.findable` to `true` in `src/content/site.ts` and build again. The landing page and the demo then leave the tag off; the 404 page keeps it either way. The check reads the same switch and fails when a page disagrees with it. The tag covers pages only: a PDF or a recording cannot carry it.

## The private preview build

`pnpm --filter @pb/site build:artifact` writes `apps/site/dist-artifact/` (git-ignored) from the media already in `media/`. It is the landing page for a host that wraps a page in its own document:

- `artifact.html` is a fragment, not a document: no doctype and no `<html>`, `<head>` or `<body>` tag. It holds a `<title>` (`SITE.artifactTitle`), then the stylesheet link and the inline token styles, then the page's markup, then the script tag. The stylesheet sets the background on `<body>` itself, and the theme follows the `data-theme` attribute on the host's root element, or the system setting when there is none.
- The supporting files sit beside it at the paths the fragment names: `assets/` (the stylesheet and the script) and `media/` (the screenshots, posters, recordings, brochures and their covers). Every URL is relative and nothing is asked of another origin.
- `publish.json` is `{ "page": "artifact.html", "files": [ ... ] }`: every supporting file, by its path beside the fragment.
- The demo is not in the folder. "Open the demo" goes, in a new tab, to the address in the environment variable `SITE_DEMO_URL` (an absolute http or https address). Without the variable the build says so and leaves the action out of the page.
- The build fails when a file reaches 15 MB, when the folder reaches 200 files, or when the fragment names a file that is not beside it.

```bash
SITE_DEMO_URL=https://address.of.the/demo pnpm --filter @pb/site build:artifact
SITE_DEMO_URL=https://address.of.the/demo pnpm --filter @pb/site check:artifact
```

## Publishing

The owner connected this repository to Cloudflare's own build, so publishing is one thing: **a push to `main` publishes the site.** Cloudflare installs the workspace, runs the repository's build and then `npx wrangler deploy` from the repository root, which reads the `wrangler.toml` there. No token, secret or variable is needed in this repository.

What `wrangler.toml` at the repository root says:

- **The folder:** `apps/site/dist`, served as static files.
- **The Worker** (since 2026-12-04): `src/worker/index.ts` sees every request first (`run_worker_first = true`) and reaches the folder through the binding `ASSETS`. Plain http gets a redirect to the same address on https (301 for GET and HEAD, 308 for anything else). Every https answer comes from the folder with its status and headers unchanged, plus `Strict-Transport-Security: max-age=15552000` (180 days, no subdomains, no preload, since the domain will change). The cost: every request now counts as a Worker request on Cloudflare's daily allowance. Why, and what was checked: decision 0015, amendment of 2026-12-04.
- **The build:** before it reads that folder, wrangler runs `pnpm --filter @pb/site build:site-only`: the interactive preview (recorded from the synthetic dataset, no browser needed), then the pages with the media that is committed under `apps/site/media`.
- **The domain:** one `routes` line. A publish moves that domain to this site's Worker from whichever Worker holds it, without asking. To change domains, change that line. To publish to the Worker's own workers.dev address only, set `routes = []`.
- **The name:** inside Cloudflare's build, wrangler uses the name of the connected Worker whatever the file says.

What to expect:

- **The media is committed.** Cloudflare's build cannot run a browser, so the screenshots, recordings and brochures are generated in a development session (`pnpm --filter @pb/site build`) and committed under `apps/site/media` (about 29 MB). When the tool changes, regenerate and commit them, or the site shows the old pictures. `build:site-only` works from a clean clone: it builds the interactive preview itself (no browser needed) and takes the media as committed.
- **The repository that held the domain before will take it back on its next deploy** for as long as its configuration names the domain. Its change to stop that is a pull request in that repository, to merge after this site has published.
- **Other branches do not publish.** Cloudflare builds them as previews at their own addresses; a preview never takes the domain.
- The pages carry `<meta name="robots" content="noindex">` until `SITE.findable` is set in `src/content/site.ts` (see "Search engines"), so search engines are asked not to list them.
- `.github/workflows/site.yml` only builds and checks the site (links, media, accessibility, no request to another origin) when a person starts it; it publishes nothing.

To check the configuration on a machine without credentials: `pnpm --filter @pb/site deploy:dry-run` (after a full build). It builds the pages, reads `dist`, bundles the Worker, uploads nothing and needs no account. The Worker's own tests run with `pnpm --filter @pb/site test`.
