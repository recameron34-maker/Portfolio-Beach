# 0030: The website follows the marks

- **Status:** Accepted for the prototype. Part 1 (issue 33's first pull request, from `pb/33-site-stamp`) is built, reviewed once, fixed and verified: the website takes the stamp, and its screenshots, brochures and recordings are made again from the tool as decision 0029 left it. Part 2, a calmer page (the second pull request, from `pb/33-site-calm`), is built, reviewed once, fixed and verified on the merge of both parts; its section is below. Its "one sans for every word of the site; no serif" is superseded by 0036 for the website's name and titles, the colours of its bands (page white and panel grey) by 0036's limestone and sand, and its item 10, the recordings' flat title card, by 0036's cover in the brand's colours
- **Date:** 2026-12-09 (asked 2026-12-05)
- **Deciders:** repo owner (the direction, 2026-12-05; the pace, 2026-12-09); the build (every decision below, under the owner's standing instruction of 2026-11-18)

## Context

The owner saw two drafts of the public website (`apps/site`), made with an outside design tool from the site's own words, beside the site as it stood, and asked on 2026-12-05: "Use the best ideas make sure to merge with the new design language you are building from the repo". The repository's design language is decision 0026 (the ledger look) and decision 0029 (the marks of record).

Neither draft is in the repository. Both invented words, figures, names and statuses, so none of their words, numbers or pictures is used: they are a source of layout and treatment ideas only, and each idea is held to the rules of `docs/06` before it is taken.

Decision 0029 left the website behind on purpose. Its Consequences said, until this record amended the line: "The website's mark (`apps/site/src/render/mark.ts`) still draws the three bars until it follows in a later change." Until this change the site's header, footer, tab icon, 404 page and brochures drew the three bars, while the site's own copy of the demo already showed the stamp in its tab, and every screenshot, brochure and recording had been made before the marks were placed in the tool.

On 2026-12-09 the owner set the pace: the site and the tool must be "as displayable as possible in 48 hours", with two review passes for each part in place of three (`docs/handoff/README.md` section 4). So the work is two parts, each its own pull request and each small: Part 1, the site takes the stamp; Part 2, a calmer page.

## Options considered

How the site gets the stamp. The site cannot render the tool's components: it has no React, its pages are strings built when Vite builds, and `Stamp.tsx` imports a stylesheet and, through the palette, the tool's theme.

1. **Read the one static copy there already is, the web app's tab icon** (chosen; "option E" of the map made before the build). `apps/web/index.html` carries the small stamp as an SVG data URI, and `apps/web/src/components/marks/tab-icon.test.tsx` renders the component again and compares the two. The site reads that icon at build time. No new committed copy, no React in the site, no dependency. A copy held to its source by a test is the one source rendered, not a second drawing (`CLAUDE.md` rule 7).
2. **Render the stamp once into a committed file, held by a test in the web project** (option A). Not needed for the small stamp, where it would add a second committed copy beside the tab icon. It stays the way to bring any other mark to the site: the standard stamp with "pb" from 48px, or a fund stamp.
3. **Render the components inside the site's Vite build** (option B). Set aside: it needs `react` and `react-dom` in `apps/site` (new dependencies), a JSX setting, a way past the stylesheet import, and the tool's theme and its component library loaded in node.
4. **A script under `apps/web/scripts` that writes the site's SVG files** (option C). Set aside: it couples the two builds, and it would be a second icon generator beside the one the install and connect specification plans for the installed app's icons (`apps/web/scripts/make-icons.mjs`, its slice S41). If the site ever needs PNG icons, they come from that script.
5. **A marks module without a framework, shared by the tool and the site** (option D). The clean single source in the long run, and not now: it rewrites the components decision 0029 has just shipped.
6. **Import the marks' geometry and draw the stamp in site code** (option F). Set aside: a second drawing of the same mark, however carefully it matches.

## Decision

### Part 1: the site takes the stamp

1. **One copy, read and never redrawn.** `apps/site/scripts/lib/stamp.mjs` is plain JavaScript beside `tokens.mjs`, typed by JSDoc, so the media scripts and the TypeScript render code use the same function. It reads the one `link[rel=icon]` of `apps/web/index.html` and exports `iconHrefIn(page)` (the href of a page's one tab icon), `stampIconHref()` (the href as written), `stampSvg()` (the href with `data:image/svg+xml,` cut and `decodeURIComponent` run), `inlineFrom(icon, size, slot)` and `stampInline(size, slot)` (the stamp to set in a page). `apps/site/src/render/mark.ts` wraps the last as `mark(size, slot)`, trusted markup. Reason: decision 0029 made one static copy and a test that holds it to the component; reading it keeps that the only copy.
2. **A missing or changed icon fails the build.** `iconHrefIn` throws unless the page has exactly one icon link whose href starts `data:image/svg+xml,%3Csvg`. `inlineFrom` throws unless it finds the icon's class once, its size once and its one id twice, and unless the slot is lower-case letters, digits and hyphens. Reason: the site would otherwise be built with no mark, or with a mark whose shape had changed unseen.
3. **The three-bar mark is retired wherever it was drawn, never kept beside the stamp:** `mark.ts`, `favicon.ts`, the 404 page's own rules, `site.css` and `apps/site/brochures/brochure.css` (the square with three gradients on `.wordmark::before`). Reason: two marks for one product is the duplication `CLAUDE.md` rule 7 forbids.
4. **The tab icon and the 404 page.** `favicon.svg` is the decoded icon, byte for byte (4,257 bytes). The 404 page's icon link takes the web app's href as written, percent-encoded where the old one was base64, so that page still asks for no file.
5. **The site's mark is the small stamp at 24px beside the name at 16px, in the header, the footer and the 404 page, drawn out by an eighth of its box on each side** (`.wordmark > .mark { margin-inline: calc(24px / -8); }`), as the tool draws its own out by the paper's inset. Reason, measured: the stamp's paper is three quarters of its box (48 of 64 units), so at 24px the paper is 18px wide, the width of the mark it replaces. At 1440 wide the link still starts at x 130 and the name at x 156, so the header did not move. The tool sets 20px beside a 14px name; 24 beside 16 is close to that proportion.
6. **The inline stamp differs from the icon in exactly three things:** its size, its class (`pb-mark`, the tool's, becomes `mark`, the site's, since the site loads no marks stylesheet) and the ending of its one id (`pb-mark-perforations-<slot>`), so two stamps on a page never share an id. The slots are `header`, `footer`, `lost`, `brochure-1` and up, and `title`. It keeps the icon's `xmlns` attribute and its single quotes, both valid in HTML, so the inline copy needs no other rewriting.
7. **Up to 400px wide the header shows the stamp alone**, at its full 24px (the rule and its tests from before stand). The rule also says `max-width: none`: there the link is only the 18px of paper wide, and the reset's `max-width: 100%` squeezed the drawing to 18px. The one review found it; a unit test and a browser check at 390 and 360 wide, light and dark, now hold the 24 by 24 pixels.
8. **The stamp keeps its own colours in both themes.** No mark takes an interface colour (decision 0029), and the site still reads no `marks` palette: the colours travel inside the icon. It is `aria-hidden` decoration beside the name, which carries the meaning. The figures are below. Set aside: a recoloured stamp for the dark theme, which would be a second drawing of the mark.
9. **Brochures.** `apps/site/scripts/make-brochures.mjs` sets `stampInline(16, 'brochure-N')` before every `.wordmark`, N counting the names in the document, and fails on a template with none. The stamp is parsed as SVG with `DOMParser` and set with `importNode`, never as an HTML string, which the repository's lint forbids. `brochure.css` gives it a 12pt box, the room the bars took, and scales the drawing by 4/3, so it is drawn at 16pt beside the 11pt name with its paper 12pt wide on the text edge. Set aside, measured: a 16pt box drawn out by negative margins, as on the site, which made every inner sheet's running head 2pt taller and cost each 2.67px of room. With the scaled box the room left on every sheet is what it was before the stamp.
10. **The recordings' title card takes the ledger look** (`apps/site/scripts/lib/demo-overlay.mjs`): a flat card in the page colour with no gradient, horizon or glow; "Demo video" in sentence case at 16px, weight 500, in the muted colour, with no tracking; the title at 62px, weight 600, in ink; the stamp at 32px beside the name at 22px, weight 600; the prototype notice at the foot in 16px muted type over a hairline inset 56px, as the site's footer and a brochure's page foot set it; and a subtitle that breaks into even lines (`text-wrap: balance`). The web icon holds only the small drawing, which is right from 16 to 32px, so 32px is the largest it is shown. The click mark grows and fades by a transition, so the overlay has no keyframes.
11. **In a recording the page shows no scrollbar** (`html { scrollbar-width: none; }`, set only by the overlay the recorder installs). The scrollbar took 15px of the 1280px frame, so the card and the caption bar stopped short of the right edge. The tool is now laid out 1280px wide in a recording in place of 1265px; it has no breakpoint between the two. The page still scrolls.
12. **Left as they were in the overlay:** the caption bar, the ring around the part a caption speaks of, and the pointer. They are aids of a recording, not the title card.
13. **The scene tokens stay, and nothing paints with them any more.** All fifteen remain in `apps/site/scripts/lib/tokens.mjs`; the old title card painted eight. What still reads them: the contrast pairs of `apps/site/scripts/check-site.mjs` (three of them, in seven pairs), `tokensCss()` and `lightTokensCss()`, which still write all fifteen into every page, brochure and recording, and the unit test that both themes hold the same keys. Removing one changes decision 0007's formulas and needs a record of its own, with an edit of those pairs.
14. **An exception to the scope of UI work, recorded here.** The UI pass let a session change `apps/site/src` and, under `apps/site/scripts`, only `lib/tokens.mjs` (`docs/handoff/ui-pass-plan.md` section 1.1). This change also touches `scripts/lib/stamp.mjs` (new), `scripts/lib/demo-overlay.mjs`, `scripts/make-brochures.mjs`, `scripts/record-demos.mjs` and `scripts/check-site.mjs`, and `brochures/brochure.css`. Reason: one mark cannot be kept beside another, and the brochures and the recordings draw the mark too. No capture step, caption, shot list or encoding changed.
15. **All the media is made again, on purpose:** 23 screenshots, the three brochures with their covers, and the six recordings, from a preview built on this branch. Reason: every picture shows the tool's rail, which now carries the stamp, and the Locked valuation and the monitoring board now carry the seal and the postmark. A seal or a postmark appears on the site only inside a picture of the tool, where its data is; neither is ever drawn as site decoration.

**Contrast of the stamp's three colours** (item 8; WCAG 2.x ratios, worked out with `contrast()` of `tokens.mjs`). The colours are read from the icon: ink #1A2C42 (the paper), brass #B39159 (the frame and the sun), paper #F3EFE7 (the water lines).

| Background | Value | Ink | Brass | Paper |
|---|---|---|---|---|
| Light page, the header and the 404 page | #FFFFFF | 14.16 | 2.95 | 1.15 |
| Light panel, the footer | #f8f9fa | 13.43 | 2.80 | 1.09 |
| Dark page, the header and the 404 page | #080f19 | 1.36 | 6.51 | 16.76 |
| Dark panel, the footer | #0b1624 | 1.28 | 6.16 | 15.86 |
| Dark deep band | #112035 | 1.16 | 5.55 | 14.29 |
| Dark deep band, its end | #0a1420 | 1.31 | 6.27 | 16.15 |
| Dark deep card | #152943 | 1.04 | 4.97 | 12.80 |
| Light deep band | #1E3A5F | 1.23 | 3.90 | 10.03 |
| Light deep band, its end | #142741 | 1.06 | 5.09 | 13.11 |
| Light deep card | #2e486a | 1.52 | 3.16 | 8.13 |

Inside the stamp: brass on ink 4.80, paper on ink 12.35. What the figures mean: on a light page the stamp reads as an ink stamp, its brass and its water lines seen against its own ink. In the dark theme its ink all but merges with the page (1.36 on the page, 1.28 on the footer's panel), so the perforated edge is faint, while the brass frame and sun (6.51 and 6.16) and the water lines (16.76 and 15.86) stand clear: it reads as a brass-framed sun over the water. Being decoration, it is bound by no contrast rule for text or for interface parts, and axe passes on both pages in both themes at all three widths. No stamp is set in the deep band today; those rows say that one there would show its brass and paper the same way.

### Set aside from the drafts

| Idea | Why it is not taken |
|---|---|
| Serif headings | One sans for every word of the site; no serif (decision 0026) |
| The drafts' round "PB" mark | The product's mark is the stamp (decision 0029); a second mark is a duplicate |
| Every invented word, figure, name and status | The site says only what the repository shows is built, in words from `apps/site/src/content/site.ts`; no number is invented, and the data is synthetic (`CLAUDE.md` rules 1 and 10) |
| Coloured status words in capitals | No capitals and no tracking; a state is a 6px dot and a word |
| A grey stage behind every screenshot | Flat bands of page white and panel grey meeting at a hairline, with no tinted panel for each section; a screenshot sits in a 1px frame |
| The videos and the brochures as lists with small thumbnails | The six recordings and the three brochures are the site's evidence: each recording keeps its poster and its list of steps, each brochure its cover |
| The feature bullets dropped | The bullets say what is built; dropping them takes facts off the page |
| A page with no dark band | One dark band, for the controls, sets them apart (`docs/06` section 5) |
| The sign-in postcard, or any picture of water, on the site | The site draws no beach (decision 0026, and a test of the site); decision 0029 brought a picture back for the sign-in page only |

### Part 2: a calmer page

Built on `pb/33-site-calm` in seven commits (`4c6e85c` to `ecdd095`), then merged with Part 1 (`8f4df1a`, no conflict). Five hand-written files under `apps/site/src` (`content/site.ts`, `render/icons.ts`, `render/page.ts`, `site.test.ts`, `styles/site.css`), 452 lines added and 226 removed. It takes from the calmer draft only what passes the rules above. No media, script, dependency or config changed, and the mark, the tab icon, the 404 page, the brochures and the media scripts are as Part 1 set them.

What changed, each with its reason:

- **The opening is one centred column** (the notice, the title, the lede, the two actions, the note). Reason: with no two-column grid, nothing has to collapse on a phone. The lede is held to 54ch (about 60 characters) and balanced; the title keeps its size, since a centred title has the full width.
- **The home shot stands on a flat band of panel grey** (`--pb-surface` under a 1px rule, one pseudo-element), in its own 1px frame, with no shadow and no stage panel: flat, as the ledger look asks (decision 0026).
- **What it brings together is two plain lists** side by side with a hairline between them, the first in muted ink and the second in full ink, stacked at 640px and below. Reason: the weight of the ink carries the before and after, so the chips, the card and the arrow are set aside. Both reuse the page's `.points` list, so there is no second list style.
- **One notice rule** (`.notice`) serves the overview's note and the dark band's: a 6px dot on a quiet band, 4px radius, no border and no bar, as the tool's notice (`docs/06`). Reason: one notice style on the page in place of two; the old `.boundary` rule is gone.
- **Who uses it and the roadmap are quiet tables,** drawn by one helper (`ledger()` in `page.ts`) and one rule set (`.ledger`): 13px muted headers over a strong rule, hairline rows, no fill and no card, as the tool's table. Reason: one pattern, the tool's, serves both. They are real tables: `scope` on every header, an `aria-label` that repeats the section's heading, and explicit ARIA roles, because on a phone the rows are `display: block` (each row stacks, the name above its text) and the header row is clipped, not removed. The first column is 17em in both, so the two share an edge.
- **The roadmap rows carry no state.** Reason: every item is Planned and the section's lead says so once. `status` stays in `content/site.ts`, and a test fails if an item stops being Planned while the lead still says "Planned work".
- **The controls are a two-column list** of title and text under hairlines in the one dark band, as the calmer draft drew it, one column at 640px and below, without icons. The band, its heading and its lead are unchanged.
- **Eleven icons the page no longer draws are removed** from `render/icons.ts`; eight remain (play, arrow, download, check, sun, moon, menu, close). The fourteen `icon` fields left the content.
- **The only new words are four column headers,** in `content/site.ts`: "Role" and "What they do"; "Area" and "What is next".

Kept as they are: the tour's alternating rows and screenshots (the real screens are the evidence), the six numbered steps of the flow, the videos' layout (posters big enough to read), the brochure cards (a card is the frame for a cover), the demo section and the footer.

Contrast (WCAG, both themes, from `config/brand.json`): every text pair the new blocks use passes 4.5:1. The lowest are muted ink on the panel grey, 6.42 light and 9.06 dark, and the dark band's muted ink on its card colour, 6.50 and 7.99. The notice's dot is not text (accent on the panel grey, 4.22 and 4.09).

The one review, of `a7949d3`, made three findings:

- To fix, fixed (`ecdd095`): with the rule that sets the lists side by side deleted, or their stacking at 640px, or the lede's centring, every test still passed. Five assertions now hold them, and each deletion fails a test.
- Minor, taken: `text-align: left` moved from `.ledger` to its cells, so nothing rests on a browser's centred default for a header cell; one assertion holds it.
- Minor, left by choice: between 641px and about 760px the 17em name column is wide. It reads well at 660px, and a column set as a share of the width would wrap the longest name and break the shared edge.

Verification on the merge of both parts (`8f4df1a`), 2026-12-09. The tests of "the calmer page (issue 33)" and Part 1's tests of the mark all pass, unchanged:

- `pnpm --filter @pb/site typecheck`: exit 0. `pnpm --filter @pb/site test`: "Test Files 2 passed (2)", "Tests 92 passed (92)" (78 before issue 33, seven more from each part).
- `pnpm --filter @pb/site build:site-only`: "check-employer-data: OK (84 files)"; "dist: 187 files, 32.4 MB; largest demo/preview/fixtures.json (4.5 MB)".
- `pnpm --filter @pb/site check`: "check-site: 98 passed, 0 failed (served from /portfolio-beach/)".
- `pnpm typecheck`: exit 0. `pnpm lint`: "All matched files use Prettier code style!". `bash scripts/check-style.sh`: "check-style: OK (1309 files)". `pnpm check:employer-data`: "check-employer-data: OK (1310 files)".
- Looked at once, the built page at 1440 and 390 wide in light: the stamp 24 by 24 beside the name in the footer and in the header at 1440 (at 400px and below the header shows the stamp alone, as Part 1 built it), the calmer layout, scrollWidth equal to clientWidth at both widths.
- No media was made again: no committed picture, brochure or recording shows the site's own page; all show the tool.

## Consequences (security, cost, operations, migration)

- One mark across the tool, the demo, the site, the brochures and the recordings. A change to the `Stamp` component fails one test in the web project, which prints the new icon to paste into `apps/web/index.html`; the site's pages follow at the next build. The brochures and the recordings carry the stamp as pictures, so they show the old drawing until they are made again.
- The site's build now reads `apps/web/index.html`. It already read the web app's fonts and, in a test, its stylesheet. If that page loses its icon link, or the icon changes shape, the site's build and tests fail and say why.
- Each inline stamp is 4,268 characters of markup, where the old mark was about 330. The landing page is 100,360 bytes, about 20 kB compressed; the 404 page is 77,468 bytes, most of it its two fonts.
- The media commits change 70 files (67 pictures, PDFs and recordings, and three manifests). The media folder is 25 MB, as before; the repository's history grows by about that much with each remake.
- The dates the machine's clock gives the simulated approvals in the pictures (valuation lock, monitoring, intake, the recordings) are the day of the run, Dec 9, 2026, as each earlier run carried its own day.
- The tour recording shows the tool's own sign-in page, postcard included, for its first caption (about 7 seconds). That is the tool as built (decision 0029), not a picture the site draws; no screenshot or poster shows it.
- Recording on this sandbox needs the setup `apps/site/README.md` describes ("Narration"): the recorder asks for an ffmpeg build the sandbox does not hold, and a whole run deletes the old recordings before its first take.
- There is still no apple-touch-icon. Option 2 above, or the planned icon script, is the way to one.
- Cost: none (no service, no dependency, no font file). Operations: none. Migration: none (no table, no stored value).

## SEC IDs affected

SEC-6.6 (no real data outside approved environments) is met as before: the media is made from the preview of the synthetic dataset, and the employer-data guard over the built folder passes. No other id: no request, role, stored value or log changes, the site still asks nothing of another origin, and the stamp is a drawing with no data of its own.

## Verification (what was checked, docs/versions consulted)

Part 1 ran as one build, one adversarial review, one fix run, the media run and one final verification, on the owner's instruction of 2026-12-09.

The review of the code (`cc5237e`) made six findings: two blocking, one to fix, three minor.

- Blocking, fixed (`a6e4fd3`): the phone header drew the stamp at 18px (item 7).
- Blocking, a run instruction and no defect in the code: the plain command for the recordings fails on this sandbox after deleting the old ones (Consequences). The media run used the setup of `apps/site/README.md`.
- To fix, fixed (`f01b449`): the 15px strip down the right edge of every recorded frame (item 11).
- Minor, taken: `inlineFrom` is exported so a test hands it an icon of another class, another size and a third use of the id, and expects each to throw; one test holds both places that say 32 for the title card's stamp; the subtitle's lone last word (item 10).
- Minor, a record: `docs/handoff/map-install-connect.md` still described both marks as three bars; corrected with this record.

The final verification, on `b418a91` (the code and the media), 2026-12-09:

- `pnpm --filter @pb/site typecheck`: `tsc -b`, exit 0.
- `pnpm --filter @pb/site test`: "Test Files 2 passed (2)", "Tests 85 passed (85)" (78 before this change).
- `pnpm --filter @pb/site build:site-only`: "check-employer-data: OK (84 files)"; "dist: 187 files, 32.4 MB; largest demo/preview/fixtures.json (4.5 MB)".
- `pnpm --filter @pb/site check`: "check-site: 98 passed, 0 failed (served from /portfolio-beach/)" (94 before: the four new ones hold the phone header's stamp).
- `bash scripts/check-style.sh`: "check-style: OK (1308 files)". `pnpm check:employer-data`: "check-employer-data: OK (1309 files)". `pnpm lint`: ESLint clean, "All matched files use Prettier code style!". `pnpm typecheck`: exit 0.
- By the media run on the same tree, since the private preview build has limits on size and the media changed: `build:artifact`, 71 files and 23.5 MB; `check:artifact`, "check-site: 86 passed, 0 failed".
- Not run: `pnpm --filter @pb/web test` and the tool's browser suite, since no file of `apps/web` changed (the site only reads its `index.html`); and the gates that read only `packages/`, `apps/api` and `apps/worker-py`.

The tests that hold the decision (`apps/site/src/site.test.ts`, "the mark: the web app's stamp"): `favicon.svg` equals the decoded web icon; the 404 page's icon href equals the web app's; the header, footer and 404 stamps equal the icon once size, class and id ending are put back, each directly before the name; the rule that draws the stamp out, with `max-width: none`; every id on a page belongs to one element and every reference finds its id; no `mark-tile` or `mark-bar` in the site's source or pages; the brochures' rule and script, with no bars drawn; the title card's source with no gradient, scene token, keyframes, animation or capitals, and no tracking over 0.01em; and the build failing when the web app has no stamp to read. The chain is then: the `Stamp` component to `apps/web/index.html` (`tab-icon.test.tsx`, in the web project), and that page to the site (these tests).

The media, made on 2026-12-09 from a preview built on the branch, each step alone on the machine and no script changed:

- Screenshots: 23 shots at 1440 by 900 (50 files, 5.4 MB), every capture step finding its element. Looked at: the stamp beside the name in the rail of every shot; the seal beside the lock text on the valuation lock shot; the postmark, 30 Jun 2025, at the right of the Monitoring header.
- Brochures: 3, 2 and 3 pages (2,759,122, 884,885 and 2,584,229 bytes), covers 1224 by 1584. The room left on each sheet is 37, 65 and 21; 51 and 69; 56, 112 and 100 px, the figures measured before the stamp. Looked at: the three covers and all eight sheets, the stamp level with the name at every head, no bars.
- Recordings: six, each on its first take, 1280 by 720 VP8 with a mono Opus track, all under the limits of 12 MB and 90 seconds, each `narrated: true`: tour 62.4 s, valuation 54.3 s, capital-call 59.3 s, deal 54.1 s, documents 55.8 s, value-creation 55.4 s, between 1.9 and 2.3 MB each. All 61 captions are the earlier text, so every spoken clip came from the cache and no voice model was fetched. Looked at: the first second of each (the flat card, the stamp beside the name, the subtitle in two even lines), one frame for each caption (61 frames: the caption bar from edge to edge, no scrollbar track, every ring on its target) and the six posters.

Looked at in a browser, on the built site: the header, the footer and the 404 page at 1440, 390 and 360 wide in light and dark, and at the close the whole page at 1440 in light and dark and at 390 in light. Measured at 1440: the stamp's box at x 127, 24 by 24, the link at x 130, the stamp and the name on one mid-line. At 390 and 360: the stamp 24 by 24 with its paper on the 16px gutter, the menu button 40 by 40 inside the view (x 334 and x 304), no sideways scroll.

Versions: Vite 8.4.1, Vitest 5.1.2, Playwright 1.65.2 (its recorder asks for ffmpeg build 1013; the system's ffmpeg 6.1.1 stood in), TypeScript 5.9.3, Prettier 3.10.1.
