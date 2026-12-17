# 0036: The brand's colours and type

- **Status:** Accepted for the prototype. Pull request 1 of 2 (the colours and the type, from `pb/64-brand-colours-and-type`) is built. Pull request 2 (the covers, and every screenshot, brochure and recording made again, from `pb/64-brand-covers-and-media`) follows it: its covers are built (the two marks as static files, the recordings' cover and the brochures), and the media made again and the republishing are not done yet; its part of this record is the section "The covers and the media". Supersedes in part decisions 0026 and 0030 (section "What this supersedes")
- **Date:** 2026-12-16
- **Deciders:** repo owner (the ask, 2026-12-16, and the plan he handed to the build); the planning session (the values, in `docs/handoff/spec-brand-colours-and-type.md`); the build (what the specification left open, listed under "Decided in the build", under the owner's standing instruction of 2026-11-18)

## Context

On 2026-12-16 the owner asked whether the website follows the brand's design. It followed the brand's mark (the stamp, decisions 0029 and 0030) and its voice (facts first, plain words, sentence case, no "we", no exclamation marks). It did not follow its colours or its type: the app and the website wore the ledger look's white page, cool greys and cobalt, and set every word in IBM Plex. He asked for the website and the demo app to move onto the brand's colours and type.

The brand, as far as this build needs it:

- **Colours.** A limestone page. Lake navy for text, figures and primary buttons. Lake blue for focus and selection, deepened for links. Brass as jewellery: a line under the current tab and the current step and, deepened, the website's small labels; the raw brass is never text. A warm surface for the rail and the website's bands, and a warm card for what stands apart from the page. At night (the website's dark theme), the lake at night: navy grounds lifting off a deep page, limestone text.
- **Type.** Cormorant Garamond 600, the face the stamp's "pb" is drawn from, for the product's name and for the titles where the brand speaks. IBM Plex Sans for every other word, figure, label and control, and IBM Plex Mono as before.

What must not move: the ledger look's structure (decision 0026: flat sections, quiet tables, a state as a dot and a word, notices on a quiet band, no pill, no uppercase and no tracking, borders and not shadows, the motion tokens); the marks, their `marks` palette and their placements (decisions 0029 and 0030); the colour pipeline of decision 0007 (`config/brand.json`, the formulas of `apps/web/src/app/theme.ts`, CSS variables) and its contrast test; every request, figure, role check, placeholder, rule value and number format.

No employer information is in this change: no firm name, no city and no real place. The brand's endorsement line under the wordmark stays out of this repository until the employer's environment (`docs/10`, tier T2). The colours' names (limestone, lake navy, lake blue, brass, dune grass, terra cotta, slate, dusk, mahogany) are the product's own.

## Options considered

1. **Keep the ledger palette.** Nothing to build, and the website and the app would go on wearing a look that is not the brand's.
2. **The brand's palette, with the display face on every title.** Set aside for the lesson of decision 0026, which took out "a Georgia title on every page" and "a teal and sand palette with a beach on the sign-in page" because the app read as generated. A serif title on every page of the app is that tell again.
3. **The brand's palette, with the display face only where the brand speaks** (chosen). The name beside the stamp and the one greeting on the sign-in page in the app; the name and the titles on the website, its brochures and its recordings. Brass a line or a small label at most. Flat surfaces.

Set aside, with the reason:

- *Brass or the accent as text.* Raw brass is 2.58:1 on the page and the accent 3.42:1. Each has a deepened ink for words (5.22:1 and 6.03:1).
- *A newer version of the font package* (5.3.1, published 2026-12-06): too new to take. The build takes 5.3.0 (published 2026-07-19), verified byte for byte.
- *A font dependency in a `package.json`.* The two files are copied into the repository, as the Plex files were, so no build installs a font and no version can drift.
- *A `local()` source.* A reader's own copy of the face may be another version; every machine renders the bundled one.
- *New formulas so that a watch word passes on a selected row.* The formulas and the values stay as the specification sets them; the row gives way (below).

## Decision

### Colours (`config/brand.json`)

| Key | Was | Is | Role |
|---|---|---|---|
| `brand.primary` | #1E3A5F | #1A2C42 | Lake navy: primary buttons, Fluent's brand ramp, the website's navy band. No longer the link colour |
| `brand.accent` | #4C72D9 | #5A85A8 | Lake blue: focus and selection. Never text (3.42:1 on the page) |
| `brand.sand` | #EEF0F3 | #EAE3D6 | The brand's surface: the rail, the website's panel band, a deck's panels and tracks |
| `brand.brass` | (new) | #B39159 | The source of the brass line and the brass ink. Never text, and never a line of state as it is (2.58:1) |
| `ui.bg` | #FFFFFF | #F3EFE7 | Limestone: the page |
| `ui.card` | (new) | #FBF9F5 | What stands apart from the page |
| `ui.text` | #16191D | #1A2C42 | Text and every figure |
| `ui.muted` | #68707A | #565E6B | Secondary text: 5.71:1 on the page, 5.13 on the sand, 6.22 on the card |
| `ui.border` | #DCE0E5 | #D9D1C3 | Section rules |
| `status.good` | #2E7D32 | #356E50 | Meaning fixed |
| `status.watch` | #B7791F | #B7791F | Unchanged |
| `status.bad` | #C62828 | #9E4033 | Meaning fixed |
| `chartSeries` | cobalt first | #1A2C42, #5A85A8, #9C7B45, #738260, #A95F45, #727B88, #594790, #673732 | Lake navy, lake blue, brass, dune grass, terra cotta, slate, dusk, mahogany, in that order |
| `chartMuted` | #C7CCD1 | #C6BCAB | The quiet series: 1.64:1 on the page, as the old grey was on white (1.62) |
| `fonts.display` | the Plex stack | `["Cormorant Garamond", "Georgia", "serif"]` | The display face |

`fonts.ui`, `fonts.mono`, `marks`, `logo` and `missingValue` stay. The marks' ink, paper and brass now equal the interface's text, page and brass, by design; the `marks` block keeps its own keys, as decision 0029 decided.

**Derived tokens.** The formulas of `theme.ts` (decision 0007) are unchanged and now give: primaryDeep #152335, primaryTint4 #eae7e0, primaryTint8 #e2dfda, primaryTint12 #d9d8d3, accentTint10 #e4e4e1, accentInk #3f5d76, sandPale #efe9df, sandEdge #d7d1c5, surface2 #ece9e2, hairline #e3ddd1, borderStrong #bfb8ac, mutedStrong #474d58, goodInk #2d5e44, goodTint #e4e5db, watchInk #895b17, watchTint #eee6d7, badInk #8e3a2e, badTint #ece1d9. Two formulas of the same kind are added: `brassLine`, shade(brass, 0.13) = #9c7e4d, and `brassInk`, shade(brass, 0.34) = #76603b.

**Contrast,** measured with the formulas of `theme.ts` and held by `apps/web/src/lib/theme.test.ts`:

- Text: on the page 12.35, on the sand 11.10, on the card 13.47.
- Muted: on the page 5.71, on the sand 5.13, on the card 6.22. Muted-strong: 7.41, 6.66 and 8.08, and 5.96 on the darkest tint (primary-tint-12).
- Accent ink (links): on the page 6.03, on the sand 5.42, on the card 6.57, on its own tint 5.42, on a hovered row 5.60 and a selected row 5.20.
- Brass ink: on the page 5.22, on the sand 4.69, on the card 5.70.
- Status inks: good and bad 6.55 on the page and 5.89 on the sand; watch ink 5.13 on the page, 4.74 on its tint and 4.61 on the sand. The watch ink on the sand is the lowest text pair the test holds; the brass ink on the sand (4.69) is the next.
- The page colour on the primary (a word on a primary button): 12.35.
- Non-text, at 3:1 or more: the accent on the page 3.42, on the sand 3.07 and on the card 3.73; the brass line on the page 3.33 and on the card 3.63; each chart series on the page, the sand and the card (lowest: lake blue on the sand, 3.07).
- Under 4.5 and never text, as the test documents: the accent on the page (3.42), raw watch on the page (3.17), raw brass on the page (2.58), the best text on a chart series (3.60, on brass) and watch ink on a selected row's tint (4.42).

One assertion flipped. "Muted never on the sand" was true of the old grey and is false now (5.13:1), so the rule widens: **muted text may stand on the page, the sand and the card;** secondary text on a tint still takes muted-strong.

### Roles that move

- **Links take the accent ink** (#3f5d76), not the primary: the text is now the primary's navy, and a link must still read as one. In the app that is Fluent's link slot with its states and the stylesheets that coloured a link with the primary; on the website, its links. Weight 500, and the underline on hover or focus, stay.
- **Brass marks where the reader is in a sequence; the accent keeps focus and selection.** The brass line is the 2px line under every current tab (the page's tabs and the sheets of Look inside) and the current step's segment of a step strip, whose state word under it takes the brass ink. Done segments keep muted-strong, those ahead a hairline. The accent keeps the focus ring, an input's focus line, a selected row's edge, a pressed choice, the active fit measure, the dot of a notice, a badge and a check, and the extraction page's highlight. On the website the brass ink colours the small labels over a title and, on the navy band, the light brass does (mix(brass, white, 0.35) = #ceb893, 7.35:1 on the band). Brass is nowhere else.
- **The card** is the ground of what stands apart from the page: the current navigation item (its hairline ring stays), dialogs, menus, popovers, tooltips, inputs and drop-down fields, a form opened in place, the sign-in page's list of users; on the website its cards and the frame of each screenshot. The page colour stays for everything else, a table's held header and the plate under a chart's value among them.
- **The rail takes the sand** in place of `--pb-surface-2`, which stays for a quiet heading row inside a table or a list, the ground behind a document's page text and a lock's text, and empty and disabled fills. The top bar takes the page colour.
- **Fluent's neutral and brand slots are our tokens.** `createLightTheme` brings cool greys; every neutral slot the theme holds is now a token of `config/brand.json` or one of its formulas (a control stands on the card with the primary's tints for its states, a word on the brand is the page colour, strokes are the rule colours). So is every brand slot: the ramp Fluent takes its brand colours from lightens the navy toward the page and not toward white (its lightest step is the selected row's tint), and the slots Fluent fills from the ramp's light end or with a literal white are tokens too (a spinner's track is the stronger rule colour and its tail the navy, a brand tint is the primary's tints, the inverted ground is the card, a brand word on the navy is the page colour, the brand shadows are the text colour at low strength). A test fails on one of Fluent's own greys, whites or blacks left in a neutral or a brand slot. Fluent's palette and status slots (its named reds, greens and the rest) stay as Fluent gives them, but for the five a field's message reads, which take the status inks.
- **What floats over the grid stands on the card.** A column's menu and filter, their fields and their lists take the card, a placeholder the muted text (6.22:1 on the card), and the two shadows the app's menus and popovers take (the navy and the text colour at low strength). Left to the grid, a menu was a grey mixed from the page and the text, its fields the page colour, a placeholder 2.91:1 and the shadow black.
- **The map's mixed marker** (a marker holding more than one deal type) takes chart series 3, brass: it took the brand primary, which now equals series 1, the co-investments' marker. The water stays the page colour and the land `--pb-border`.
- **Charts** keep every rule. Series 1 is now lake navy, and the radar takes it.

### Decided in the build

The specification left these open or did not foresee them; each is kept on the build's own judgment and can be reverted on its own.

1. **A watch word on a selected row takes the text colour.** On the selected row's tint the watch ink falls to 4.42:1, under the 4.5:1 a word needs (the good and bad inks hold 5.65:1 there). The dot beside the word keeps the tone, so the state is still said twice. The browser suite's accessibility check found it. Set aside: darkening the watch ink for every surface, which changes a formula of decision 0007 to serve one row.
2. **A ground variable, `--pb-ground`.** What must match the surface it sits on (a table's held header and column, the covers over a scrolling edge, a figures strip) paints `--pb-ground`: the page, or the card inside a dialog, a form opened in place and the sign-in list. Before, each painted the page colour by name, which was right while the page and a dialog were both white.
3. **The rail's hover is the primary laid over the sand at 8%,** not the page tint, which is mixed with the page and reads as a cool patch on the sand. A focused item gives that fill up while the keyboard is on it: its ring sits on the item's own edge, and on the fill the ring's inner edge is 2.66:1 where it is 3.07:1 on the sand. The current item stands on the card (3.73:1) and keeps it.
4. **Fluent's provider element is transparent** (`styles.css`), so the page stays limestone once Fluent's first neutral background is the card.
5. **Marginal pairs, left and written down.** The accent on a selected row's tint is 2.95:1 (the row's edge, and an inset focus ring there). The brass line on the sand is 2.99:1, so the line is kept off the sand: a tab row and a step strip stand on the page or the card.
6. **The website's navy band keeps the accent for focus.** A new token, `deepFocus` (the accent lightened, mix(accent, white, 0.42), in both themes), is the focus ring and a notice's dot on the navy band. They read `deepAccent` before, which is now brass.
7. **The line under the section in view in the website's header is the brass line,** as the tool's current tab is. The specification's list does not name it; it is the same role.
8. **The frame of a screenshot (`shot`) is the card in both themes.** The specification's dark set left it at the page colour. A brochure cover's frame takes it too; a video's frame stays navy.
9. **Accent ink also colours** the list of steps under a video (its summary) and a tour link under the pointer on the website; both were the primary.
10. **The 404 page's heading is in the display face too.** The specification names the page's wordmark. Its heading is a title of the website, so it follows the website's titles, and the page carries three faces inside itself (about 67 KB before encoding, where it carried 43).
11. **Two type tokens for the display face in the app:** `--pb-text-name` 19/24 and `--pb-text-greeting` 22/28. The stylesheet writes every size by its name, and no existing token had these sizes.
12. **A focused video on the website shows its ring on its frame.** The frame cuts the video to its corners, and with it the ring the video drew for itself, so no ring showed in either theme (older than this change; the review of this one found it). The frame now draws the ring outside its own edge, on the page, where the accent is 3.42:1 in light and 4.25:1 in dark. Kept on the video, it would stand on the frame's navy ground, 2.64:1 in the dark theme.

### The website's tokens (`apps/site/scripts/lib/tokens.mjs`)

Light: `surface` is the sand itself (the pale mix was for the old grey), `card` is `ui.card`, `muted` is `ui.muted` with no darkening (the new value passes on every surface), `deepAccent` is the light brass, and `brassInk` (#76603b), `brassLine` (#9c7e4d) and `deepFocus` (#9fb8cd) join the set. The navy band stays the primary.

Dark, the lake at night. The old formulas gave a page of #070b11, near black, where the brand's night is navy:

| Token | Formula | Gives |
|---|---|---|
| bg | mix(primary, black, 0.3) | #121f2e |
| surface | primary | #1A2C42 |
| card, shot | mix(primary, accent, 0.12) | #22374e |
| text, onDeep | the light page (`ui.bg`) | #F3EFE7 |
| muted | mix(primary, white, 0.64) | #adb3bb |
| border | mix(primary, sand, 0.1) | #2f3e51 |
| hairline | mix(primary, sand, 0.06) | #26374b |
| primary, accentInk, deepFocus | mix(accent, white, 0.42) | #9fb8cd |
| deep (the band) | mix(primary, accent, 0.25) | #2a425c |
| deepCard | mix(primary, accent, 0.36) | #314c67 |
| deepAccent, brassInk | mix(brass, white, 0.35) | #ceb893 |
| brassLine | mix(brass, white, 0.1) | #bb9c6a |

The rest of the dark set: surfaceCool mix(primary, black, 0.15); borderStrong mix(primary, sand, 0.22); primaryHover mix(accent, white, 0.6); onPrimary and onSand the dark page; accentWash mix(primary, accent, 0.08); sand mix(sand, black, 0.12); sandPale mix(primary, black, 0.15); sandEdge mix(primary, sand, 0.12); deepEnd mix(primary, accent, 0.12); onDeepMuted mix(primary, white, 0.7); deepBorder mix(primary, accent, 0.46); good, watch and the fifteen scene tokens as before.

Measured: all 34 text pairs of `apps/site/scripts/check-site.mjs` (the 32 it had, and the brass ink on the page and on the sand) reach 4.5:1 in both themes, the lowest 4.62 in each (light: muted on a scene token; dark: the light brass on the band's card). Text, muted, the primary, the accent ink and the brass ink reach 4.5:1 on the page, the surface and the card in both themes. The focus ring is at least 3:1 on every ground it is drawn on in both themes (lowest 3.07, light, on the sand). `apps/site/src/site.test.ts` holds these, and holds brass to its three places and the accent to no word.

### The chart series and colour vision

The eight series were checked under protanopia, deuteranopia and tritanopia (Machado, Oliveira and Fernandes, 2009, severity 1, applied to linear RGB) with CIEDE2000 distances in D65 Lab. The closest pairs of the new eight: 4.40 under deuteranopia (brass and terra cotta), 4.47 under tritanopia (dune grass and slate), 7.15 under protanopia (brass and dune grass) and 10.18 with full colour vision (lake blue and slate). Dusk and mahogany sit at least 16.24 from every other series, simulated or not. The old eight had a pair at 1.39 under deuteranopia (the green and the red, series 6 and 8), one at 1.69 there (the blue and the violet) and one at 3.46 under protanopia (the orange and the green). The planning session's figures were 4.5, 4.3 and 16.3; the build computed them again, found the same pairs closest at these slightly different distances, and this record takes the build's. `docs/06` keeps "validated for colour-vision safety". A chart never tells two series apart by colour alone in any case: each has a label or a legend, and a table behind it.

### The type

**The files.** Cormorant Garamond 600 from the npm package `@fontsource/cormorant-garamond` 5.3.0: its two files of that weight and its licence, unmodified, copied into `apps/web/src/app/fonts/` beside Plex. No `package.json` gained a dependency.

| File in the package | In the repository | Bytes | SHA-256 |
|---|---|---|---|
| `files/cormorant-garamond-latin-600-normal.woff2` | `CormorantGaramond-SemiBold-Latin.woff2` | 23,396 | ae062b6d5ae308e7edf61b28b07b9984bbb6e961b1f34d9b2c2f4389c33f21ea |
| `files/cormorant-garamond-latin-ext-600-normal.woff2` | `CormorantGaramond-SemiBold-LatinExt.woff2` | 20,304 | 4993f7f4feb5e31d94f54e3b11428337a06f0c8c8d9ffef331aabd7e6a81b4c8 |
| `LICENSE` | `LICENSE-CormorantGaramond.txt` | 4,504 | 732f37009943e7f4378cf37113c9bcc4716af002a8583511aa91ed5d37683e73 |

The licence is the SIL Open Font License 1.1, "Copyright 2015 The Cormorant Project Authors", with no Reserved Font Name, so these subset files may keep the name. (Decision 0026 set Fontsource aside for Plex only because Plex reserves its name, which a modified file may not carry.) `apps/web/src/app/fonts.css` declares the two files with the package's own Latin and Latin Extended ranges, `font-display: swap` and no `local()` source; it is still the one stylesheet that names a font. `apps/web/src/app/fonts.test.ts` holds each file to its byte count and hash, the declaration to one weight and two ranges, and every other stylesheet to the tokens.

**Where it is set.**

- *The app:* the wordmark's name (the rail, the sign-in bar, the phone's drawer; the phone bar shows the stamp alone) at 19/24, so it sits level with the stamp; and "Greetings from Portfolio Beach." under the sign-in postcard, at 22/28. Nowhere else: page titles, section titles, dialogs, figures, tables, labels and buttons stay in Plex. The test fails on a third rule that reads the display stack.
- *The website:* the wordmark's name (header, footer and 404 page) at 21px; and the titles that already read the display token (`h1`, `h2`, `.subhead`, and the `h3` of the tour, the videos and the brochures), each about a fifth larger than the sans was, because Cormorant's lower-case letters are smaller than Plex's at the same size: the opening's title clamp(48px, 7.4vw, 92px), a section's clamp(34px, 4.3vw, 54px), a subhead clamp(24px, 2.4vw, 29px), a tour title clamp(26px, 2.6vw, 33px), a video's or a brochure's clamp(24px, 2.3vw, 29px). The 404 page carries the face inside itself, as it carries Plex. A control's heading on the navy band, a step's name in the flow, every label, paragraph, figure, table and button stay in Plex.
- *The brochures and the recordings:* their titles, in pull request 2.

**Rules.** Weight 600 only: no other weight is bundled, and no rule asks for one or for an italic. Lining figures wherever the face is set (`font-variant-numeric: lining-nums`): its own figures are old-style, where a 1 reads as a capital I. -0.005em of letter spacing on a title and none on the name; no capitals and no tracking. Never for body text, labels, figures, tables or controls. The website's opening preloads Plex Regular and Cormorant's Latin file (`OPENING_FACES` in `apps/site/src/render/head.ts`); the semibold of the sans, which only the buttons wear now, loads on its own.

### The covers and the media (pull request 2)

Decided here so that the two pull requests are one decision; built and verified in the second, `pb/64-brand-covers-and-media`, cut from the first at `3e3399e`. Its covers are built (below); every screenshot, brochure and recording made again, and the republishing, follow in the same pull request.

- **Two marks as static files.** The covers need the stamp's standard drawing (with "pb", from 48px) and a postmark, which the website's scripts cannot render. Each is rendered once from its component into a committed SVG file, with a test in the web project that renders it again and compares (decision 0030's second option, as `tab-icon.test.tsx` does for the small stamp). The postmark's date is the as-of date of the data the recordings show.
- **The recordings' cover** becomes the brand's: a lake navy card to the frame's edges; the standard stamp presses in, then the postmark presses in over its corner and its cancellation lines draw, with the app's motion tokens; the title in Cormorant in limestone, the label in light brass, the prototype notice at the foot. No gradient, nothing overshoots, nothing loops, and the card holds as long as it does now.
- **The brochures:** the cover on the page colour with the standard stamp at about 48pt, the title in Cormorant, a brass rule under it and the prototype notice at its foot; the inner sheets on the card colour (near white, for printing), their titles in Cormorant and their small labels in brass ink.
- **Every screenshot, the three brochures and the six recordings are made again,** then the demo and the website's private preview are republished.

The covers as built, on 2026-12-16:

- **The two marks as static files** (`apps/web/src/components/marks/`): `stamp-standard.svg`, the stamp's standard drawing (the "pb", the horizon and three water lines) in its 64-unit box, and `postmark.svg`, 164 by 72, fresh (its six cancellation lines whole) and dated 30 JUN 2025, the as-of date of the synthetic data the preview and the recordings show (`generateDataset({ profile: 'small', seed: 42 }).asOf`). `static-marks.test.tsx` renders each component again and compares it with its file, and when one drifts it prints the file to save, so a change of a mark or of the data's as-of date fails a test rather than leaving a stale cover. The website's scripts read the files (`fileMarkSvg`, `standardStampInline` and `postmarkInline` in `apps/site/scripts/lib/stamp.mjs`), and each copy they set gets ids of its own, as the small stamp's copies do. This is decision 0030's second option, which it kept for "the standard stamp with "pb" from 48px".
- **The recordings' cover** (`apps/site/scripts/lib/demo-overlay.mjs`, its layout in `COVER`): the lake navy card (`--pb-deep`) to the frame's edges; the label ("Demo video") in the light brass (`--pb-deep-accent`), 17px, weight 500; the title in the display face, 70px, weight 600, line height 1.06, -0.005em, lining figures and even lines (`text-wrap: balance`), in limestone (`--pb-on-deep`); the subtitle, and the prototype notice at the foot over the band's hairline (`--pb-deep-border`), in the muted limestone. Above the label the two marks stand on a limestone tile, 300 by 172px with 4px corners: the standard stamp at 112px, and the postmark 184px wide with its outer ring over the stamp's top right corner and its date clear of the stamp's paper (a test works this out from `COVER` and the files). The motion uses the app's tokens: the stamp presses in from 1.06 and transparent over `--pb-dur-enter` (0 to 220ms, `--pb-ease`), the postmark the same way from `--pb-dur-enter` plus `--pb-dur-slow` (540 to 760ms), and its six lines draw over `--pb-dur-draw` (760 to 1,240ms, `--pb-ease-inout`). Then nothing moves until the card fades, over 320ms, after it has held at least three seconds, as before. Nothing overshoots, nothing loops, and there is no gradient.
- **The brochures** (`apps/site/brochures/brochure.css`, `apps/site/scripts/make-brochures.mjs`): the cover on the page colour (limestone), the inner sheets on the card colour (#FBF9F5). At the cover's head, the standard stamp at 48pt beside the name at 17pt in the display face, and the prototype marker (a dot and words) level with the stamp at the right; then the label in the brass ink (9pt, weight 500), the title in the display face (36pt, weight 600, line height 1.04, -0.005em, lining figures, even lines) over a brass rule 54 by 1.5pt (the brass line, its one use in the brochures), and the sentence under it. The prototype notice stays at the foot of every sheet, the cover's included. The inner sheets keep the small stamp at 16pt beside the 11pt name; their titles are in the display face at 18pt (line height 1.12, -0.005em, lining figures, even lines), about a fifth larger than the 30 and 15pt they were, and their small labels (the running head's title, a step's number) in the brass ink. The closing box keeps its hairline and takes the sheet's colour, as it did on the white page. The script sets the standard stamp from its file and fails unless a cover holds exactly one name for it.

Decided in the build:

1. **The marks stand on a limestone tile on the cover.** Both are drawn in the marks' ink (`marks.ink`, #1A2C42), which is the card's navy: on the bare card the postmark would vanish and the stamp would keep its frame and lose its perforations. Decision 0029 keeps the marks in their own colours, so they stand on the paper they are printed on, the page colour, and the card stays navy around them. Set aside: the marks redrawn in limestone for the card, which would be a second drawing of each (decision 0030, option 6), no longer the components' own.
2. **The cover's tokens are scoped to the cover.** The site's light tokens and the app's motion tokens share names with the recorded app's own (`--pb-good` among them), so written on `:root` they would repaint the app under the card. The overlay writes them on its own root (`#pbd-root`) instead. The motion tokens are read from `apps/web/src/styles.css` by `motionTokensCss()` in `apps/site/scripts/lib/tokens.mjs`, so they are the app's, name for name and value for value, and a test holds them to that stylesheet.
3. **The cover's motion waits for the display face** (one second at most), so the marks press in once the title is set in its own face, never while the face behind it stands in. In the take below the first frame already showed the title in the display face.
4. **The brochures' cover keeps the prototype marker at its head** and the prototype notice at its foot, where every sheet has it, rather than a notice of its own under the title.
5. **The cover's head gives back 8pt** (its margin and padding under the title from 20 to 16pt each), so the larger stamp and title fit a sheet set in a wider face. The script fails when a sheet has less than 4px of room left. With the bundled face the least room left is now 18px; with DejaVu Sans, the wider face `--ui-font` checks against, 5px (7 before the change).

## What this supersedes

- **In decision 0026:** the cobalt accent, the white page, the cool greys and the old chart series (its colour table); "muted on the page background only"; and "no serif anywhere", for the places the section on type names and no others. Its structure, its type scale for the sans, its shapes, its motion and its usage rules stand.
- **In decision 0030:** "one sans for every word of the site; no serif" (its table of what was set aside, the row on serif headings), for the website's name and titles; its "flat bands of page white and panel grey" for their colours, now the limestone page and the sand (the flat bands, the hairline and the 1px frame stand); and its item 10, the flat title card of the recordings, now the brand's cover (section "The covers and the media"). The stamp read from the web app's tab icon, and everything else, stands.
- **In decision 0029:** nothing. Its exception for the stamp's "pb" (an outline drawn from Cormorant Garamond 600, no font file) stands beside the bundled face; the marks keep their own palette.
- **In decision 0017, as 0026 left it:** the mixed marker's colour (the brand primary), now chart series 3.
- **`docs/06`:** the colour table of section 1, its fonts and derived token paragraphs, and the surfaces, links, tabs, steps, wordmark and sign-in of section 2, rewritten with this record.

## Consequences (security, cost, operations, migration)

- **Report files.** The deck and the documents a package becomes name their colours by keys of `config/brand.json` (decision 0031), so they follow with no change in the engine: navy text, sand panels, a navy bar. Only the tests and snapshots that pin colour values changed (`deck-page.test.ts`, `template.test.ts`, the deck snapshots and recorded hashes under `packages/report-engine`, and the sample deck the Python readers open, made again; its slides differ from the old ones in colour values only). `verify_report_files` makes a kept file again with the colours of the day, so a file kept before a palette change no longer matches byte for byte. The prototype has no environment that outlives such a change. A deployed one would record the palette with each kept file: a later change, not this one. A report template still names its font and embeds none (decision 0031), so no report file carries the display face.
- **Exceptions to the scope of UI work** (`docs/handoff/README.md` section 11), recorded here: `config/brand.json` (its `colors` and `fonts.display`: theme tokens, not rule values); the report engine's tests and snapshots that pin the old colour values (the pinned values only, no logic) with the Python readers' sample deck; and, in pull request 2, the website's media scripts (as decision 0030's item 14 did).
- **Between the two pull requests the website shows old screenshots inside the new page** (white, cobalt). A merge to `main` publishes the website, so the two are merged together, or the second right after the first.
- **Size.** 43.7 KB of font files more in the app and the website (the Latin file is 23.4 KB and is the only one a page of English words fetches); the 404 page grows by the Latin file, as data.
- **No dependency, no service, no permission, no data.** The font's licence travels with the files. Nothing leaves the repository's own build.
- **A later theme.** "A deploying firm's brand is applied later as a theme file" stands: every value above is a key of `config/brand.json` or a formula over one.

## SEC IDs affected

None. No access rule, data flow, secret or dependency changes.

## Verification (what was checked, docs/versions consulted)

Pull request 1, by the build, on 2026-12-16:

- The font: `npm pack @fontsource/cormorant-garamond@5.3.0` into a scratch folder; each of the three files' byte count and SHA-256 compared with the table above before it was copied, and again in the repository by `fonts.test.ts`. A title with digits was rendered with and without the rule, and the rule draws lining figures.
- `pnpm typecheck` and `pnpm lint` pass.
- `pnpm exec vitest run --maxWorkers=2` over the whole repository after the colours (400 files, 8,325 tests), the report engine's among them; after the app's type, the web and site projects again (2,203 tests: the web's 2,104 and the site's 99); after the website's type, the site's again (100). Then the whole repository once more with the type and these records in place: 401 files, 8,333 tests (the eight more are the seven of `fonts.test.ts` and one of the website's).
- The static preview built (`pnpm --filter @pb/web build:preview`) and its probe: 282 passed.
- The browser suite once over all 20 spec files after the colours, `e2e/a11y.spec.ts` among them (the app has one colour scheme, so it ran in light): one failure, the watch word on a selected row, fixed as item 1 above and run again. After the type, `e2e/a11y.spec.ts` once more, the sign-in page among its pages, at 1280 and 390 pixels: 32 passed.
- The website: `pnpm --filter @pb/site typecheck`, `test` (100), `build:site-only` (190 files) and `check` (98 passed, with axe in light and dark at 1440, 390 and 360 pixels); `build:artifact`, then `check:artifact` (86 passed).
- `node --test "ChatGPT/hosting/*.test.mjs"` for the Lab, which reads chart series 1 and 2: 20 passed.
- `bash scripts/check-style.sh` and `pnpm check:employer-data` before every commit.
- Looked at, at 1440 and 390 pixels: the app's sign-in, home, the portfolio grid, a one-pager, a Locked valuation, the monitoring board, the vehicles list, a dialog, a menu, a drop-down, the phone bar and its drawer; every section of the website and its 404 page, light and dark. The test of decision 0026's lesson was applied to what was seen: the display face only on the name, the greeting and the website's titles; brass only as a line or a small label; flat surfaces.
- Versions: `@fontsource/cormorant-garamond` 5.3.0; Fluent UI React as the repository's lockfile holds it (no change); the colour-vision matrices of Machado, Oliveira and Fernandes (2009) and CIEDE2000 checked against four published pairs (Sharma, Wu and Dalal, 2005).

The one adversarial review of pull request 1, on 2026-12-16, made eleven findings, all minor, and each was checked before it was acted on:

- **Fixed in code, each with a test that failed first:** Fluent's brand slots and the ramp behind them (a spinner's track was a blue-grey, #b8bec4, and a brand slot held a literal white, while this record said a test fails on any of them: the two findings on this are one); what floats over the grid (a column's filter stood on a grey the grid mixed, with page-coloured fields, a placeholder at 2.91:1 and a black shadow); a navigation item focused while the pointer is on it (item 3 above); a focused video on the website (item 12 above).
- **Fixed in the records:** the sentence that called 4.74 the lowest text pair (the test now holds the status inks on the sand, and the lowest it holds is the watch ink there, 4.61); the Lab's check in the specification, which failed as written (`node --test ChatGPT/hosting/` takes the folder as one module; the form above is the one that runs); seven comments that still described the ledger look's greys and white; the session log and the handoff, which were not yet written.
- **Recorded, not changed:** the size of the pull request. The specification asks for under about 800 changed lines, the font files, snapshots and media aside, and this one is about 1,900 (tests about 710, records about 330, code and configuration about 860); the session log names its commits in order, so it can be read commit by commit. It was not split: the colours, the type and their records are one decision, and a half of it would leave `docs/06` describing a look the code does not have.
- **Left to the final verification, which ran it (below):** the whole browser suite once over the tree as it stands. Nineteen of its 20 spec files had last run before the type commits.

Checked after the fixes, by the session that made them: `pnpm typecheck`; `pnpm lint`; the web project (179 files, 2,110 tests); the website's `typecheck`, `test` (101), `build:site-only` (190 files) and `check` (98 passed); the static preview built, and in it the spinner, the column filter with its list, and a navigation item hovered and focused, read and looked at; a video focused with Tab on the built website in light and dark; the browser test of home, portfolio and one-pager in `e2e/a11y.spec.ts`, which now opens a column filter and scans it (1 passed); `node --test "ChatGPT/hosting/*.test.mjs"` (20 passed); `bash scripts/check-style.sh` and `pnpm check:employer-data` before every commit.

The final verification of pull request 1 (`docs/handoff/README.md` section 4), on 2026-12-16, on `ad3e6e4`, from a clean tree, one gate at a time:

- `pnpm typecheck` and `pnpm lint` pass.
- `pnpm exec vitest run --maxWorkers=2`: 402 files, 8,340 tests passed, the report engine's among them.
- The static preview built, and its probe: 282 passed, 0 failed.
- The whole browser suite: 81 passed over the 20 spec files, the 32 of `e2e/a11y.spec.ts` among them. The app has one colour scheme (its page declares light, and no stylesheet has a dark rule), so the suite has no dark variant. Because the specification's section 7 asks for the accessibility scan in dark too, `e2e/a11y.spec.ts` ran once more with the system set to dark, through a scratch configuration that adds only that: 32 passed.
- The website: `typecheck`; `test`, 101 passed; `build:site-only`, 190 files (33.0 MB); `check`, 98 passed and 0 failed.
- The Lab: `node --test "ChatGPT/hosting/*.test.mjs"`, 20 passed.
- `bash scripts/check-style.sh` OK over 1,621 files; `pnpm check:employer-data` OK over 1,622.
- The diff since `8a69b22` of what this work leaves alone (`ChatGPT`, `apps/api`, `apps/worker-py`, `tools`, the migrations, the preview's routes, `apps/web/scripts`, `apps/site/media`) names one file: the Python readers' sample deck, `apps/worker-py/tests/samples/client_summary_deck.pptx`, the exception recorded above. Both versions were unpacked: the same 16 parts, the same size, and every difference in the three slides is one of six colour values moving to its new one. `packages/report-engine/src/python-samples.test.ts` fails on the old file (run again for this record), so the whole suite and an untouched `apps/worker-py` cannot both hold once `config/brand.json` changes; the Python readers' own test passes on the new file (3 passed). The specification's section 3.5 asks for it ("a committed kept file that a test verifies by making it again"). That gate fails as it is written: its one file is that exception, kept (below).

Its four findings, each checked before it was acted on:

- **The sample deck** (above): kept, as decided after the verification, and the gate's one file is the exception recorded above. The specification's section 3.5 asks for the file to be made again, and the alternative, an untouched `apps/worker-py`, leaves the whole suite red: with the old file put back, the report engine's test fails (1 of that file's 7 tests, run again for this record).
- **The Lab's check in the folder form,** in the run's own list of gates: nothing to change in the repository, where the specification, this record and the handoff give the form that runs.
- **These records:** the counts above, and the browser suite's "21 files" corrected to its 20 spec files (the folder's 21st file is `fixtures.ts`).
- **A gap in the tests, closed with a test that failed first:** nothing read the colour of the map's mixed marker. A test in `MapTab.test.tsx` now holds a marker over both deal types to the third chart series, and a marker over one to its type's series, the dot and its ripple alike. It failed with the colour put back to the brand's primary.

Checked after that test, by the session that wrote it: `pnpm typecheck`; `pnpm lint`; `pnpm exec vitest run --maxWorkers=2` once more, 402 files and 8,341 tests passed; `node --test "ChatGPT/hosting/*.test.mjs"` (20 passed); `bash scripts/check-style.sh` and `pnpm check:employer-data` before each commit. The preview, the browser suite and the website's checks were not run again: only a unit test and these records changed.

Checked again when these records were committed, on `3e3399e` with them: `pnpm typecheck` and `pnpm lint` pass; the map's test file, 15 passed, and its new test fails with the colour put back to the brand's primary; `node --test "ChatGPT/hosting/*.test.mjs"`, 20 passed (the folder form, `node --test ChatGPT/hosting/`, still exits 1 with no test run); the diff of what this work leaves alone names the sample deck and nothing else; `bash scripts/check-style.sh` and `pnpm check:employer-data` pass.

The second verification of pull request 1, on 2026-12-16, on `3785453`, from a clean tree level with the branch on GitHub, one gate at a time, passed every gate: `pnpm typecheck` (and `tsc -b --force`) and `pnpm lint`; `pnpm exec vitest run --maxWorkers=2`, 402 files and 8,341 tests; the static preview built and its probe, 282 passed and 0 failed; the whole browser suite, 81 passed over its 20 spec files in 27.3 minutes, and `e2e/a11y.spec.ts` again with the system set to dark, 32 passed; the website's `typecheck`, `test` (101 passed), `build:site-only` (190 files, 33.0 MB) and `check` (98 passed, 0 failed), then `build:artifact` (73 files) and `check:artifact` (86 passed); the Lab, `node --test "ChatGPT/hosting/*.test.mjs"`, 20 passed; `bash scripts/check-style.sh` OK over 1,621 files and `pnpm check:employer-data` over 1,622; and the diff of what this work leaves alone names the sample deck alone, the exception above. It looked at 37 shots of the app (18 at 1440 pixels and 19 at 390) and 44 of the website in light and dark: the display face only on the app's name and sign-in greeting and on the website's name and titles (the app's headings compute to the sans), brass only as a line or a small label, flat surfaces with shadows only on floating menus and dialogs, and no cool grey or white left. Its one finding was in the handoff, where lines on this work still named decision 0034, called pull request 2 open and gave the first verification's counts; the record that followed it corrected them (`docs/SESSION_LOG.md`, Session 39). Two things it saw are older than this change and are left for a later UI session (`docs/handoff/README.md` section 7).

Carried forward: a branch that makes the sample deck or the deck snapshots again (a change of a report template) conflicts with this one, and the sample deck is a binary file. Whichever merges second merges `main` first, then runs `PB_WRITE_PYTHON_SAMPLES=1 pnpm exec vitest run packages/report-engine/src/python-samples.test.ts` and updates the deck snapshots.

Pull request 2, its covers, by the build on 2026-12-16 (`docs/SESSION_LOG.md`, Session 41, on a stand-in model, for the builder model to review), each slice committed with its gates green:

- The marks' files: `pnpm exec vitest run --project web apps/web/src/components/marks/static-marks.test.tsx`, 6 passed; with the marks' other tests, the copy guard (which reads every file of the web app's source, the two new ones among them), `motion.test.ts` and `fonts.test.ts`, 8 files and 64 passed.
- The website: `pnpm --filter @pb/site typecheck`; `pnpm exec vitest run --project site`, 2 files and 106 passed (101 before: two tests of the readers of the files, the title card's test replaced by three of the cover, and one of the brochures).
- `pnpm typecheck` and `pnpm lint` pass on the tree with pull request 1's final verification merged in (`911f42e`).
- Each new test of the cover and the brochures failed with what it holds changed, and passed again with the change put back: the postmark moved left over the stamp's paper, the stamp pressed in from 1.1, a mark's animation set to loop, the cover's card on the page colour; the brochures' cover on the card colour, the cover's stamp left at the running head's scale, the label in the muted colour, a title at -0.01em.
- Looked at: the cover in a scratch page, then in one take of the valuation recording without narration (from `apps/site`, `node scripts/record-demos.mjs --only valuation --frames <scratch folder> --no-narration`: 54.4 seconds, 1.8 MB, nine captions). In its frames the stamp lands at about 0.2 seconds, the postmark at about 0.8, its lines are drawn by 1.3 and the card fades at 3; three frames after it show the app and no trace of the card that the eye can find (not measured). The three brochures made and drawn as pictures with `pdftoppm` (3, 2 and 3 sheets): the room left on each sheet, in pixels, 28, 57, 18; 42, 60; 45, 109, 97 in the bundled face, and with `--ui-font "DejaVu Sans"` 7, 24, 5; 10, 27; 27, 110, 50 (15, 32, 7; 18, 60; 39, 113, 52 before the change). The media folder was put back after each run (`git checkout -- apps/site/media`), so no media file changed.
- `bash scripts/check-style.sh` and `pnpm check:employer-data` before every commit.

Not yet done when this record was last written: of pull request 2, every screenshot, the three brochures and the six recordings made again (with pull request 1's latest records merged in first), the website's artifact built and checked, the demo and the website's private preview republished, its review and its final verification. Pull request 1 is held from merging until pull request 2 is ready, so that the two merge back to back.
