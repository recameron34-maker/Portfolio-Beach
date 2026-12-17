# Specification: the brand's colours and type in the app and the website (issue 64)

Written on 2026-12-16 by a planning session, at the owner's request, for the session that builds issue 64. The owner asked for this work and handed this plan to the build: write your short plan as usual (`CLAUDE.md` section 4), then build it. Read `CLAUDE.md`, `docs/06_BRAND_AND_UI.md`, decisions 0007, 0026, 0029 and 0030, and `docs/handoff/README.md` sections 3, 4, 6, 7 and 11 first.

This branch, `pb/64-brand-colours-and-type`, starts from `main` at `137a479` and adds only this file, its reference folder `docs/handoff/brand-colours-and-type/` and an entry at the foot of `docs/SESSION_LOG.md`. Build on it. If `main` has moved on, merge it in first (the log entry is the only file both may have touched: keep both entries). The work touches the shell, the sign-in page and every page of the website, so do it in a session of its own.

## 1. What the owner wants

On 2026-12-16 the owner asked whether the website follows the brand's design. It follows the brand's mark (the stamp, decisions 0029 and 0030) and its voice (facts first, plain words, sentence case, no "we", no exclamation marks). It does not follow its colours or its type: the app and the website still wear the ledger look's white page, cool greys and cobalt, and set every word in Plex. He asked for the website and the demo app to move onto the brand's colours and type.

The brand, as far as this build needs it:

- **Colours.** A limestone page (#F3EFE7). Lake navy (#1A2C42) for text, figures and primary buttons. Lake blue (#5A85A8) for focus and selection, deepened for links. Brass (#B39159) as jewellery: the line under the current tab and the current step and, deepened, the website's small labels; the raw brass is never text. A warm surface (#EAE3D6) for the rail and the website's bands, and a warm card (#FBF9F5) for what stands apart from the page. At night (the website's dark theme), the night lake: navy grounds lifting off a deep page, limestone text.
- **Type.** Cormorant Garamond 600, the face the stamp's "pb" is drawn from, for the product's name and for the titles where the brand speaks: the website, the brochures, the recordings, and the one greeting on the sign-in page. IBM Plex Sans for every other word, figure, label and control, and IBM Plex Mono as today.

What does not move:

- **The ledger look's structure** (decision 0026): flat sections, quiet tables, a state as a dot and a word, notices on a quiet band, no pill, no uppercase and no tracking, borders and not shadows, the motion tokens. Only colours and the display face change.
- **Decision 0026's lesson.** It took out "a Georgia title on every page" and "a teal and sand palette with a beach on the sign-in page", because the app read as generated. This change brings back a serif and a warm palette, so it keeps the brand's own discipline: the display face only where the brand speaks, never on the app's page or section titles; brass as jewellery, a line or a label at most; flat surfaces. Look at the result with that in mind.
- **The marks** (decisions 0029 and 0030): their components, their `marks` palette and their placements stay as they are. Their ink, paper and brass now equal the interface's text, page and brass, by design; the `marks` block keeps its own keys, as 0029 decided.
- Every request, figure, role check, placeholder, rule value and number format.

No employer information: no firm name, no city and no real place. The brand's endorsement line under the wordmark stays out of this repository until the employer's environment (`docs/10`, tier T2). The colours' names (limestone, lake navy, lake blue, brass, dune grass, terra cotta, slate, dusk, mahogany) are the product's own.

## 2. Where and how

- **Base:** `main`.
- **Scope.** UI work (handoff section 11): `config/brand.json` (its `colors` and `fonts.display` only: theme tokens, not rule values), `apps/web/src/app` (`theme.ts`, `fonts.css`, `fonts/`), `apps/web/src/components`, the `.tsx` and `.css` files under `apps/web/src/pages`, and `apps/site` (its tokens, stylesheet, head, 404 page, brochures, scripts and tests). Two exceptions, recorded in the decision: the report engine's tests and snapshots that pin the old colour values (`packages/report-engine`: the pinned values only, no logic), and, in pull request 2, the media scripts (as decision 0030, item 14, did).
- **Leave alone:** `apps/api`, `apps/worker-py`, `tools/`, migrations, `apps/web/src/preview/routes`, `apps/web/scripts`, `apps/web/src/lib/format.ts`, rule values in `config/`, the report templates (`config/report_templates.json`: a file names its template's font and embeds none, decision 0031), and `ChatGPT/` (the owner's; its Lab reads chart series 1 and 2, so run its tests, section 7).
- **Two pull requests**, each under about 800 changed lines, the font files, snapshots and media aside:
  1. *Colours and type* (sections 3 and 4): `config/brand.json`, the app's theme and surfaces, the website's tokens and stylesheet, the fonts, the tests, `docs/06`, and decision record 0036 (0034 was the next free number when this was written; 0034, real data, and 0035, securities, have been taken since).
  2. *Covers and media* (section 5): the recordings' cover, the brochures' covers, the media made again, then the demo and the website's private preview republished.
- **Merging.** A merge to `main` publishes the website. Ask the owner to merge the two together, or the second right after the first, so the live site does not show the new colours around old screenshots for long.
- **Review.** Each pull request gets one adversarial review, whose findings are fixed, and one final verification (handoff section 4).
- **Reference.** `docs/handoff/brand-colours-and-type/` held the new `colors` and `fonts` blocks and a mock of the website's part, built and looked at by the planning session; its README said what it was and was not. Pull request 2 deleted it, as that README asked; it is in the history (`git show b61f40d`).

## 3. The colours (pull request 1)

### 3.1 `config/brand.json`

| Key | Now | New | Role |
|---|---|---|---|
| `brand.primary` | #1E3A5F | #1A2C42 | Lake navy: primary buttons, Fluent's brand ramp, the website's navy band. No longer the link colour (3.3) |
| `brand.accent` | #4C72D9 | #5A85A8 | Lake blue: focus ring, an input's focus line, a selected row's edge, a notice's dot (3.3 has the whole list). Never text (3.42:1 on the page) |
| `brand.sand` | #EEF0F3 | #EAE3D6 | The brand's surface: the rail, the website's panel band, a deck's panels and tracks |
| `brand.brass` | (new) | #B39159 | The source of the brass roles (3.2 and 3.3). Never text, and never a state line as it is (2.58:1) |
| `ui.bg` | #FFFFFF | #F3EFE7 | Limestone: the page |
| `ui.card` | (new) | #FBF9F5 | What stands apart from the page (3.3) |
| `ui.text` | #16191D | #1A2C42 | Text and every figure |
| `ui.muted` | #68707A | #565E6B | Secondary text: 5.71:1 on the page, 5.13 on the sand, 6.22 on the card |
| `ui.border` | #DCE0E5 | #D9D1C3 | Section rules |
| `status.good` | #2E7D32 | #356E50 | Meaning fixed |
| `status.watch` | #B7791F | #B7791F | Unchanged |
| `status.bad` | #C62828 | #9E4033 | Meaning fixed |
| `chartSeries` | cobalt first | #1A2C42, #5A85A8, #9C7B45, #738260, #A95F45, #727B88, #594790, #673732 | Lake navy, lake blue, brass, dune grass, terra cotta, slate, dusk, mahogany, in that order: each at least 3:1 on the page, the sand and the card (lowest: lake blue on the sand, 3.07) |
| `chartMuted` | #C7CCD1 | #C6BCAB | The quiet series: 1.64:1 on the page, as the old grey was on white (1.62) |
| `fonts.display` | the Plex stack | `["Cormorant Garamond", "Georgia", "serif"]` | Section 4 |

`fonts.ui`, `fonts.mono`, `marks`, `logo` and `missingValue` stay. The exact blocks were `brand-colors.json.txt` in the reference folder, which pull request 2 deleted (it is in the history, `git show b61f40d`); they are in `config/brand.json` now.

### 3.2 What the formulas give

The formulas of `apps/web/src/app/theme.ts` (decision 0007) stay, and with the new values they give: primaryDeep #152335, primaryTint4 #eae7e0, primaryTint8 #e2dfda, primaryTint12 #d9d8d3, accentTint10 #e4e4e1, accentInk #3f5d76, sandPale #efe9df, sandEdge #d7d1c5, surface2 #ece9e2, hairline #e3ddd1, borderStrong #bfb8ac, mutedStrong #474d58, goodInk #2d5e44, goodTint #e4e5db, watchInk #895b17, watchTint #eee6d7, badInk #8e3a2e, badTint #ece1d9. Add two formulas of the same kind: `brassLine`, shade(brass, 0.13) = #9c7e4d (3.33:1 on the page, 3.63 on the card), and `brassInk`, shade(brass, 0.34) = #76603b (5.22 on the page, 4.69 on the sand, 5.70 on the card).

Every text pair of `apps/web/src/lib/theme.test.ts` reaches 4.5:1, the lowest watch ink on its tint at 4.74; text on the page is 12.35, accent ink on the page 6.03 and on its tint 5.42. Its non-text pairs reach 3:1 (accent on the page 3.42). Of the pairs it documents as forbidden, accent on the page (3.42), raw watch on the page (3.17) and the best text on a chart series (3.60, on brass) stay under 4.5, but **muted on the sand is now 5.13**: rewrite that assertion to say what is true, and decide whether `docs/06`'s "muted on the page background only" widens to the page, the sand and the card (it may). Add the new pairs: text, muted, muted-strong and accent ink on the card and the sand; brass ink on the page, the sand and the card; and, as non-text at 3:1, the accent and the brass line on the card.

### 3.3 Roles that move

- **Links** take the accent ink (#3f5d76), not the primary, because the text is now the primary's navy and a link must still read as one. In the app that is `colorBrandForegroundLink` (with its hover and pressed) and the stylesheets that colour links with the primary; on the website, its links. Weight 500, and the underline on hover or focus, stay.
- **Brass marks where the reader is in a sequence; the accent keeps focus and selection.** The brass line is the 2px line under every current tab (the page's tabs and the sheets of Look inside, `.pb-pkg-sheets`) and the current step's segment of a step strip, whose state word under it takes the brass ink (both are "the accent" in `docs/06` today); done segments keep `--pb-muted-strong`, those ahead a hairline. The accent keeps the focus ring, a selected row's edge, a pressed choice (`.pb-question`), the active fit measure, a notice's, a badge's and a check's dot, and the extraction page's highlight. On the website the brass ink is the colour of the small labels over a title (`.eyebrow`, `.feature-kicker`, `.feature-number`), and on the navy band the light brass, mix(brass, white, 0.35) = #ceb893 (7.35:1 on the band). Brass is nowhere else.
- **The card** (#FBF9F5) is for what stands apart from the page: the current navigation item (its hairline ring stays), dialogs, menus, popovers, tooltips, inputs and drop-down fields, a form opened in place (`Card panel`), the sign-in page's list of users; on the website its cards (the tour's links, the videos and the brochures) and the frame of each screenshot. The page colour stays for everything else, the sticky header of a table and the plate under a chart's value among them.
- **The rail** takes the sand in place of `--pb-surface-2`, which stays for empty and disabled fills. The top bar takes the page colour.
- **Fluent.** `createLightTheme` brings cool greys. Give every neutral slot the app shows a warm token: at least `colorNeutralBackground1` (the card) with its hover, pressed and selected (the primary's tints), `colorNeutralBackground2` to `6`, `colorSubtleBackground` and its states, `colorNeutralStroke1` to `3` and `colorNeutralStrokeAccessible`, `colorNeutralForeground1` to `4`, the disabled foreground, background and stroke, and `colorNeutralForegroundOnBrand` (the page colour: limestone on navy, 12.35:1). The page stays limestone: `styles.css` paints `html`, `body` and `#root` with `--pb-bg`, but Fluent's provider paints its own element with `colorNeutralBackground1`, so give that element the page colour (or none) once that slot is the card. Find the rest by looking (section 7).
- **The map.** A marker holding more than one deal type takes the brand primary today, which now equals chart series 1 (the co-investments' marker). Give it chart series 3 (brass). The water stays the page colour and the land `--pb-border`.
- **Charts** keep every rule; series 1 is now lake navy, and the radar takes it.

### 3.4 The website's tokens (`apps/site/scripts/lib/tokens.mjs`)

In the light set: `surface` is the sand itself (the pale mix was for the old grey), `card` is `ui.card`, `muted` is `ui.muted` (the darkening was for the old grey, which failed on some surfaces; the new one passes on all), `deepAccent` is the light brass (#ceb893), and two keys more, `brassInk` (#76603b) and `brassLine` (#9c7e4d). The navy band stays the primary.

The dark set needs new formulas: today's give a page of #070b11, near black, where the brand's night lake is navy. Targets, and the formulas the planning session tested against them:

| Token | Target | Formula | Gives |
|---|---|---|---|
| bg | #121D2C | mix(primary, black, 0.3) | #121f2e |
| surface | #1A2C42 | primary | #1A2C42 |
| card | #213752 | mix(primary, accent, 0.12) | #22374e |
| text, onDeep | #F3EFE7 | the light page (`ui.bg`) | #F3EFE7 |
| muted | #A9B0BA | mix(primary, white, 0.64) | #adb3bb |
| border | #2C3A4D | mix(primary, sand, 0.1) | #2f3e51 |
| hairline | | mix(primary, sand, 0.06) | #26374b |
| primary, accentInk | #9DBBD3 | mix(accent, white, 0.42) | #9fb8cd |
| deep (the band) | #2B4262 | mix(primary, accent, 0.25) | #2a425c |
| deepCard | | mix(primary, accent, 0.36) | #314c67 |
| deepAccent, brassInk | #D8BE8E | mix(brass, white, 0.35) | #ceb893 |

The rest, as tested: surfaceCool mix(primary, black, 0.15); borderStrong mix(primary, sand, 0.22); primaryHover mix(accent, white, 0.6); onPrimary and onSand the dark page; accentWash mix(primary, accent, 0.08); sand mix(sand, black, 0.12); sandPale mix(primary, black, 0.15); sandEdge mix(primary, sand, 0.12); deepEnd mix(primary, accent, 0.12); onDeepMuted mix(primary, white, 0.7); deepBorder mix(primary, accent, 0.46); brassLine mix(brass, white, 0.1); good, watch and the fifteen scene tokens as today (their pairs pass). With these, all 32 pairs of `apps/site/scripts/check-site.mjs` reach 4.5:1 in both themes; so do text, muted, primary, accent ink and brass ink on the page, the surface and the card (`apps/site/src/site.test.ts`, which gains brass ink); and the focus ring (the accent) is at least 3:1 on every surface of both themes (lowest 3.07, light, on the sand).

### 3.5 Report files

The deck and the documents a package becomes name their colours by keys of `config/brand.json` (decision 0031), so they follow with no change in the engine: navy text, sand panels, a navy bar. Update the tests and snapshots that pin the old values (`deck-page.test.ts`, `template.test.ts`, the deck snapshots under `packages/report-engine/src/__snapshots__`, and any other the run names) and nothing else. Record the consequence in the decision: `verify_report_files` makes a kept file again with the colours of the day, so a file kept before a palette change no longer matches byte for byte; the prototype has no environment that outlives such a change, and a deployed one would record the palette with each kept file (a later change, not this one). If the run finds a committed kept file that a test verifies by making it again, make that file again.

### 3.6 The chart series and colour vision

The eight series were checked under protanopia, deuteranopia and tritanopia (Machado 2009, severity 1) with CIEDE2000. The closest pairs of the new eight are 4.3 (tritanopia: dune grass and slate) and 4.5 (deuteranopia: brass and terra cotta); the old eight had a pair at 1.4 (deuteranopia: the green and the red, series 6 and 8). Dusk and mahogany were chosen to sit at least 16.3 from every other series under every simulation. Put these figures in the decision; `docs/06` may keep "validated for colour-vision safety". (The build computed them again, with the matrices applied to linear RGB and CIEDE2000 in D65 Lab. The same pairs are the closest, at slightly different distances: 4.40 under deuteranopia (brass and terra cotta), 4.47 under tritanopia (dune grass and slate), 7.15 under protanopia (brass and dune grass) and 10.18 with full colour vision (lake blue and slate); dusk and mahogany sit at least 16.24 from every other series, simulated or not. The old eight: 1.39 under deuteranopia (the green and the red), 1.69 there for the blue and the violet, and 3.46 under protanopia (the orange and the green). The decision takes these figures.)

## 4. The type (pull request 1)

**The files.** Cormorant Garamond 600 from the npm package `@fontsource/cormorant-garamond@5.3.0` (published 2026-07-19; 5.3.1, of 2026-12-06, is too new to take), its two files for that weight and its licence:

| File in the package | Bytes | SHA-256 |
|---|---|---|
| `files/cormorant-garamond-latin-600-normal.woff2` | 23,396 | ae062b6d5ae308e7edf61b28b07b9984bbb6e961b1f34d9b2c2f4389c33f21ea |
| `files/cormorant-garamond-latin-ext-600-normal.woff2` | 20,304 | 4993f7f4feb5e31d94f54e3b11428337a06f0c8c8d9ffef331aabd7e6a81b4c8 |
| `LICENSE` | 4,504 | 732f37009943e7f4378cf37113c9bcc4716af002a8583511aa91ed5d37683e73 |

The licence is the SIL Open Font License 1.1, "Copyright 2015 The Cormorant Project Authors", with no Reserved Font Name, so these subset files may keep the name (decision 0026 set Fontsource aside for Plex only because Plex reserves its name). Put them in `apps/web/src/app/fonts/` beside Plex, with the licence under a name of its own, and declare them in `fonts.css` with the package's own Latin and Latin Extended ranges, `font-display: swap` and no `local()` source. The Latin file carries the `lnum` feature (lining figures) and `tnum`; the files' internal names do not matter, since `@font-face` names the family.

**Where it is set.**

- *The app:* the wordmark's name (`.pb-wordmark-name`: the rail, the sign-in bar, the phone bar and the drawer), at about 19/24 so it sits level with the stamp; and "Greetings from Portfolio Beach." under the sign-in postcard, at about 22/28. Nowhere else: page titles, section titles, dialogs, figures, tables, labels and buttons stay in Plex.
- *The website:* the wordmark (header, footer and 404 page) at about 21px; and the titles that already read `--pb-font-display` (`h1`, `h2`, `.subhead`, and the `h3` of the tour, the videos and the brochures), about a fifth larger than now, because Cormorant's lower-case letters are smaller than Plex's at the same size (the mock's sizes are a start). The 404 page carries the face inside itself, as it carries Plex.
- *The brochures and the recordings:* their titles (section 5).

**Rules.** Weight 600 only. Lining figures wherever it sets a digit (`font-variant-numeric: lining-nums`: Cormorant's default figures are old-style, so a 1 reads as an I). About -0.005em of letter spacing on titles and none on the name; no capitals and no tracking. Never for body text, labels, figures, tables or controls. The website's opening preloads Plex Regular and Cormorant's Latin file (`OPENING_FACES` in `apps/site/src/render/head.ts`), and the test that holds that list changes with it.

## 5. Covers and media (pull request 2)

- **Two marks as static files.** The covers need the stamp's standard drawing (with "pb", from 48px) and a postmark, which the website's scripts cannot render. Use decision 0030's second option: render each once from its component into a committed SVG file, with a test in the web project that renders it again and compares, as `tab-icon.test.tsx` does for the small stamp. The postmark's date is the as-of date of the data the recordings show, read where the preview reads it; when that changes, the test fails and prints the new file.
- **The recordings' cover** (`apps/site/scripts/lib/demo-overlay.mjs`) becomes the brand's: a lake navy card (the `deep` token) to the frame's edges; the standard stamp presses in (from 1.06 and transparent to its place, `--pb-dur-enter`, `--pb-ease`), then the postmark presses in over its corner and its cancellation lines draw (`--pb-dur-draw`, `--pb-ease-inout`); the title in Cormorant in limestone, the label "Demo video" in light brass, the prototype notice at the foot in muted limestone over a hairline. No gradient, nothing overshoots, nothing loops, and the card holds as long as it does now. This replaces the flat title card of decision 0030 (its item 10).
- **The brochures** (`apps/site/brochures`, `apps/site/scripts/make-brochures.mjs`): the cover on the page colour with the standard stamp at about 48pt, the title in Cormorant, a brass rule under it and the prototype notice at its foot; the inner sheets on the card colour (near white, for printing), their titles in Cormorant and their small labels in brass ink. The 16pt small stamp at each running head stays.
- **Make the media again** with the scripts and setup of `apps/site/README.md` and handoff section 7: every screenshot, the three brochures and the six recordings, with narration. A whole recording run deletes `apps/site/media/videos` before its first take; if it fails, restore them with `git checkout -- apps/site/media/videos`. Look at them, then commit the media in a commit of its own.
- **Republish** the demo artifact (handoff section 3), and the website's private preview at `https://claude.ai/artifact/GoYUqj5fM2wWyNwYW8j5RL`, last published on 2026-11-19 and still showing the three-bar mark: `SITE_DEMO_URL=https://claude.ai/artifact/UmZvjUFs6NYWwbMbxUFepW pnpm --filter @pb/site build:artifact`, then `pnpm --filter @pb/site check:artifact`; read the artifact, then publish `apps/site/dist-artifact/artifact.html` to the same URL with the files `publish.json` lists, each published file it no longer names set to null. Add these steps for the preview to handoff section 3.

## 6. Records

- **Decision record 0036, "The brand's colours and type":** the owner's ask; the options (keep the ledger palette; the brand's palette with the display face on every title, set aside for decision 0026's lesson; the brand's palette with the display face where the brand speaks, chosen); the values of section 3 with their contrast; the type of section 4 with the files' hashes and licence; the covers; what it supersedes (in 0026: the cobalt, the white page and "no serif anywhere", for the places section 4 names; in 0030: the flat title card, and serif headings set aside; the colour table of `docs/06` section 1); the report files' consequence (3.5); the exceptions to handoff section 11's scope; and the verification.
- **`docs/06`:** section 1 (its title line, the table, the fonts and type paragraphs, the derived tokens and usage rules), section 2 (surfaces: a limestone page, the rail on the sand, the card; links; tabs and steps; the wordmark; sign-in) and section 5 (the website's look, its brochures and the recordings' cover). "A neutral Portfolio Beach theme" becomes the product's own theme; "a deploying firm's brand is applied later as a theme file" stays.
- `docs/SESSION_LOG.md`, and `docs/handoff/README.md` sections 3 (the website's preview), 6 (the counts) and 7.

## 7. Checks

- The checks of a UI change (handoff section 11) and the whole browser suite once, `e2e/a11y.spec.ts` in light and in dark; the preview built and its probe; the website's four checks and `check:artifact`; `pnpm exec vitest run` covering the report engine's tests; `node --test "ChatGPT/hosting/*.test.mjs"` for the Lab, which reads chart series 1 and 2 (the build corrected this command: given the folder alone, Node takes it as one module to load and fails); `bash scripts/check-style.sh` and `pnpm check:employer-data` before every commit.
- **Look, before and after,** at 1440 and 390 pixels: the app's sign-in, home, the portfolio grid, a one-pager, a Locked valuation, the monitoring board, the vehicles list, a dialog, a menu, a drop-down, the phone bar and its drawer; the website in light and dark (`apps/site/scripts/shoot-site.mjs`); a brochure; a recording's first seconds. Hunt for cool greys left by Fluent, white left where the page is now limestone, and brass anywhere section 3.3 does not put it. The reference folder's mock showed roughly where the website's part should land (the folder is in the history since pull request 2 deleted it, `git show b61f40d`).

## 8. Done when

- [ ] `config/brand.json` holds the values of 3.1, and the app, the website in both themes, the brochures, the recordings and the report files take them; no colour is written anywhere else.
- [ ] Every contrast test passes, with the new pairs of 3.2 and 3.4 added and the flipped assertion rewritten.
- [ ] Cormorant Garamond 600 is bundled with its licence and recorded hashes, set only where section 4 says, with lining figures.
- [ ] The links, the tabs, the step strip, the rail, the card surfaces, Fluent's neutral slots and the map's mixed marker follow 3.3.
- [ ] The recordings open on the brand's cover and the brochures' covers follow; the media is made again and committed on its own.
- [ ] The demo and the website's private preview are republished; the live website follows when the owner merges.
- [ ] Decision 0036, `docs/06`, the session log and the handoff are updated; each pull request reviewed once and verified once; every check of section 7 passes.
