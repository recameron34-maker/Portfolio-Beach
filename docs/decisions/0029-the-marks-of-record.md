# 0029: The marks of record in the app

- **Status:** Accepted for the prototype. Issue 28's pull request 1 built the marks (`apps/web/src/components/marks/`, the `marks` block of `config/brand.json`, one export in `apps/web/src/app/theme.ts`, their tests) and placed none of them. Pull request 2 places all six, with `docs/06` (sections 1, 2 and 5), and from it the rules this record supersedes no longer stand. What each placement settled follows its item under "The placements"; the session log and the demo follow the pull request
- **Date:** 2026-12-05 (asked 2026-12-04)
- **Deciders:** repo owner (the direction, 2026-12-04); the planning session (the specification, `docs/handoff/spec-marks-of-record.md`, and its reference code); the build (the adaptations below, under the owner's standing instruction of 2026-11-18)

## Context

The owner asked on 2026-12-04 for the product's marks to come into the app, drawn from the data they stand for (the specification, section 1): the stamp as the product's mark, in the rail, the phone bar and the browser tab, in place of the three-bar square; a seal on a Locked valuation, engraved from the version's own lock hash; a postmark on the monitoring board that carries the as-of date and wears as the next quarter's reports come due; a stamp for each fund, its paper and picture by the vehicle's type and its vintage as the value; and a postcard on the sign-in page, the view east over open water at the reader's own time of day, drawn from the sun's real position, with "Greetings from Portfolio Beach." under it.

The brand's idea, "postmarked and sealed", in one sentence: every number arrives with a postmark (when, and from which page) and leaves with a seal (who approved it, and that it can no longer change).

Decision 0026 (the ledger look) gave the sign-in page no scene ("a sign-in page without the beach"; `docs/06` section 2: "No split screen, no brand panel, no scene") and the wordmark a three-bar mark (`docs/06` section 2: a 16px square in the brand ink holding three bars of falling length, read as an allocation). Everything else of the ledger look stays: Plex for every word of the interface, flat sections, quiet tables, the motion tokens.

The specification came with reference code, one file per target file, which the planning session had type-checked with the repository's compiler flags against React 19, rendered in Chromium with Plex and tested (15 tests), all outside the repository.

## Options considered

1. **How a mark is drawn.** As fixed image files: set aside, because the same seal on every lock proves nothing. Drawn from the data it stands for (the seal from the lock hash, the postmark from the quarter's dates, a fund stamp from the vehicle's type and vintage, the postcard from the sun's position at the reader's time): chosen.
2. **Lettering.** Outlined lettering shipped as glyph data (about 66 KB): set aside. Live SVG text in the app's own Plex (`var(--pb-font-ui)`), laid on rings with `textPath`: chosen. The stamp's "pb" is the only outline.
3. **Colours.** Derived from the interface tokens: set aside, because a cobalt seal and a grey stamp lose the brand. A `marks` block of their own in `config/brand.json`, used by nothing else: chosen.

## Decision

**The marks** live in `apps/web/src/components/marks/` (specification section 3):

- `palette.ts`: the marks' colours from the theme, and the stops of the light over the water, each checked for its shape as the app loads.
- `geometry.ts`: pure geometry, with no clock and no network: hash bytes to an engraved band, rim ticks, rings for text, waves, perforations, freshness, the sun's position and the light.
- `pictures.ts` (data): the five engraved pictures of the fund stamps. `fund-picture.ts`: which picture a vehicle type gets.
- `Stamp.tsx`: the product's stamp, a perforated stamp of the sun on the water (the small drawing from 16 to 32px; the standard one, with "pb", from 48px), and the fund stamp, its vintage printed from 48px.
- `Seal.tsx`: the locked seal. The engraved band and the rim ticks come from the lock's SHA-256, the whole hash runs in microtext around the inner ring, and "LOCKED · SEALED · PORTFOLIO BEACH" runs inside it, around a sand dollar. The same lock always draws the same seal; any change to what the lock covers draws a different one. It draws nothing unless the hash is 64 hexadecimal characters. The system still compares the hashes; the seal only makes a difference visible at a glance.
- `Postmark.tsx`: the postmark that ages. Its date always stays sharp. Its cancellation lines are whole until 30 days before the next quarter's reports are due, wear over those 30 days and fade from the day they fall due. When they fall due is the document hub's rule, not one of the postmark's own (`CLAUDE.md` rules 7 and 9): the placement passes `lagDays` from `config/definitions.json`, `documents.expectedDueDaysAfterQuarterEnd` (45 days after a quarter's end today), the rule the monitoring board's Due column follows. The component's default of 60 days is the reference's, and no placement relies on it.
- `LakeScene.tsx`: the sign-in picture. The sun's elevation and azimuth by NOAA's method, for `marks.sunLatitude` and a longitude taken from the reader's time zone (its standard offset, 15 degrees an hour); the sky and the sea mixed between the stops; named for its light by the sun's height and the side of the sky it is on: "Night", "Twilight", "Sunrise light", "Morning light", "Daylight", "Afternoon light" or "Sunset light", then "over the water". The page passes the moment, so the drawing reads no clock.
- `marks.css`: sizes and the two motions, with the reduced-motion block at its foot.

Lettering inside a mark is live text in Plex. The only outlined letters are the stamp's "pb", drawn from Cormorant Garamond 600; no font file is added. A mark's capitals, and the spacing that fits its lettering to a ring or a stamp, are part of the drawing, like the words on a real postmark. At the sizes the placements use (the seal at 96px, the postmark 96 or 120px wide), the lettering on the rings is texture more than words to read, and the seal's microtext more so; what it says reaches a reader in words, in the mark's name and on the page around it.

**Their colours** are the top-level `marks` block of `config/brand.json`, beside `colors` and not inside it (specification section 3.1): `ink`, `inkLift`, `paper`, `brass`, `brassLight` and `lakeLight`; a paper for each picture (`pictures`: `sand-dollar`, `quiver`, `spyglass`, `cairn`, `sunset` and `plain`); the light over the water (`sky`: seven stops by the sun's elevation, from -14 to 30 degrees, each with five colours: sky top, sky at the horizon, sky lines, sea, sea lines); and `sunLatitude`. `apps/web/src/app/theme.ts` exports the block once, as `marks` (section 3.2), and only `components/marks` paints with it. They are theme tokens, not rule values.

**Which picture a vehicle gets** (`pictureFor`): a primary program (fund of funds) the sand dollar, a co-invest fund the spyglass, a CV fund the cairn, a private credit vehicle or a credit fund the sunset, a client's separately managed account the quiver, and any type it does not know the plain paper. Every type the taxonomy seeds and the synthetic book uses has a picture; a test reads both.

**The placements** (specification section 4, pull request 2). A mark that only decorates words already on the page is `aria-hidden`; one that carries something of its own is `role="img"` with a sentence for a name.

1. Wordmark: the small stamp at 20px in place of the three-bar square, beside "Portfolio Beach" at 14/20 weight 600 in Plex; 24px in the phone bar; the sign-in bar uses the same component. Settled: the stamp is drawn out by its paper's inset (8 of its 64 units) on each side, so the paper sits on the text edge the square sat on and the name 8px from it; 24px in the phone drawer's header too.
2. Tab icon (`apps/web/index.html`): the small stamp as an inline SVG data URI, rendered once from `<Stamp size={64} drawing="small" />` with fixed ids, and a test that renders it again and compares the two, so they cannot drift. Settled: one fixed id (`pb-mark-perforations`) and the SVG namespace added to React's markup; double quotes made single, then `encodeURIComponent` keeping `/ : =` (5,460 characters); the test also parses the decoded icon as an SVG document.
3. Sign-in: a postcard at the head of the one column, above the "Sign in" title: the scene at 16:10 inside a 1px frame with a 6px radius, and "Greetings from Portfolio Beach." under it at 14/20 weight 600, drawn once from the reader's clock when the page opens. No split screen and no panel; the title, its sentence and the user list stay as they are. Settled: the moment is read once, in a `useState` initializer, so rendering reads no clock; the postcard is still, left out of the column's entrance, whose delays move one child down so the rest settles as before.
4. Valuation lock: on a Locked version, the seal at 96px beside the lock text and the hash line, pressing in only right after the reader's own Lock command succeeded on that page, never on a plain load. A fixture hash such as `h-00000104` draws no seal. Nothing changes for Reopened or draft versions. Settled: the seal comes first, level with the text's top and 16px from it, and above the text under 760px. The command block tells the page which version the reader's own Lock locked when its result line is written, and the seal presses while that version is shown; since the router keeps the page mounted when another version opens, the page forgets it on showing another, so a return, a refetch or a load never presses. Set aside: remounting the page for each version, which would also clear the result line and the command block.
5. Monitoring board: the postmark at the right of the header, 120px wide (96px under 760px, under the meta line). Its date is the quarter's end and its "today" the board's own as-of day, so the preview never reads the machine's clock; its name says the date and the state in the page's words and date format. Its `lagDays` is `documents.expectedDueDaysAfterQuarterEnd` (above), so the due date its name gives comes from the rule of the board's Due column: for the quarter ended Jun 30, 2025, "The next quarter's reports are due Nov 14, 2025." (the specification's example, Nov 29, counted the reference's 60 days). Set aside: the hub's late day (`expectedDueDaysAfterQuarterEnd + lateAfterDays`, 60 days today), under which the mark would fade on one day while its name gave another as the due date. Settled: the rule's days are a constant beside `LATE_AFTER_DAYS` in `pages/monitoring/monitoring.ts`; the name is the sentence in `docs/06` section 2, its state `freshness()`'s, so "were due" from the due day itself. It draws on the board's first load only and only while `freshness()` says fresh (the component's own test, not worn, would let a postmark a day or two inside the 30 days draw). `PageHeader` gains one slot, `mark`, rendered last: a third column at the far right across the title and meta lines, after the actions, the postmark overhanging those lines by 2px rather than push the tabs down; under 760px under the meta line, above the actions. A header without a mark keeps its grid.
6. Vehicles list: a 20px fund stamp before each vehicle's name, `aria-hidden`, since the Type column says the type in words; on a vehicle's own page, a 48px stamp with the vintage printed, beside the title. Settled: in the list the stamp sits outside the link, drawn out by its paper's inset like the wordmark's, the name 8px from the paper; on the page it is in the header's `titleAside`, 12px after the title, the title's line centred on it, and `aria-hidden` too, since the meta line says the type and the vintage. A vintage not set prints no year. Set aside: the stamp inside the heading before the name (a picture inside the `h1`) and the header's `mark` slot (the far right, not beside the title). At 48px the vintage is about 4px type, legible only close up; it is left as drawn, since the meta line says it in words.

**Motion** (specification section 5) keeps decision 0026's rules: decelerating, never overshooting, played once, nothing under reduced motion. The seal presses in (`--pb-dur-enter`, `--pb-ease`, from 1.06 and transparent to its place) only after the reader's own Lock command. The postmark presses in the same way on the board's first load, then its lines draw (`--pb-dur-draw`, `--pb-ease-inout`) after `--pb-dur-enter`; a worn postmark does not draw, it simply appears. Nothing else in the marks moves, and the sign-in scene is still. `marks.css` repeats both selectors in its reduced-motion block (`apps/web/src/components/motion.test.ts`).

**How the reference was adapted** (the build). Every number, path, colour and rule is the reference's, but for the three changes after review below. What changed: every file is in Prettier's format, which the repository's lint checks; type imports have their own `import type` lines, as everywhere in the web app; two `Array<[number, number]>` annotations in `geometry.ts` are `[number, number][]` (the lint's array-type rule); `ROLE_COLOR` in `Stamp.tsx` is `roleColor`, as the repository names its function constants; the error `palette.ts` throws for a sky stop of another shape no longer names the config file, because the copy guard (`apps/web/src/lib/copy-guard.test.ts`) allows a file name in code only in a comment, and a comment above it names the file, as `pages/valuations/board.ts` does; the comment on "pb" names the font's licence in full and this record; the "pb" path is a template literal, because Prettier leaves one on the line of its name and would move a quoted string to a line of its own, so the path keeps the reference's line and git shows `Stamp.tsx` as the reference moved (67% alike; with the path moved, 47%, under the 50% git needs to call a file renamed). `docs/handoff/marks-of-record/` is gone: its files moved with `git mv`, and its `brand-marks.json.txt` became the block above.

**Changed from the reference after review**, each for a fault the review of pull request 1 showed:

- The sign-in picture's name. The reference named the light by the sun's elevation alone, so a reader signing in on a summer evening heard "Morning light over the water", and at sunset "Sunrise light". `lakePhase` now takes the sun's azimuth too: under 180 degrees is before solar noon at any latitude, and a low sun after noon is "Afternoon light" (6 to 20 degrees) or "Sunset light" (under 6). The drawing is unchanged.
- `nextQuarterEnd`. The reference compared a quarter end with the next day (`end <= t + DAY`), so the day before a quarter end skipped a quarter: 29 September gave 31 December, and a postmark of that date would have stayed fresh three months too long. It now compares with the day itself, as its comment says.
- The postmark's draw. The dash and its starting offset were 110 units, shorter than a cancellation line (114.7), so a drawn line stopped short for good, under reduced motion too, and a stub of each line showed in the pause before the draw. Both are now 120.

## What this supersedes

Once pull request 2 places the marks, in decision 0026 and `docs/06`:

- the wordmark's three-bar square (`docs/06` section 2), replaced by the stamp;
- "No split screen, no brand panel, no scene" on the sign-in page (`docs/06` section 2; 0026's "a sign-in page without the beach"): the page has a postcard picture, still with no split screen and no panel;
- "No serif" and "No uppercase lettering and no tracking" (decision 0026 and `docs/06` section 1, on type) stand for the interface, with one exception: the stamp's "pb" and the lettering inside a mark (its capitals and its spacing), being part of a drawing.

`docs/06` changes with the placements, in pull request 2 (specification section 6).

## Data rule

No firm name, no city and no real place anywhere: not in the marks, their colours, their tests or this record. The sun is worked out for `marks.sunLatitude` and the reader's own time zone; the page asks for no location and sends nothing anywhere. The coordinates in the tests of the sun's position are numbers only. A deploying firm can set its own latitude, and an endorsement, in its theme later (`docs/10`, tier T2).

## Licences

The "pb" outline is drawn from Cormorant Garamond 600, under the SIL Open Font License 1.1; it is path data in `Stamp.tsx`, and no font file is shipped. IBM Plex is unchanged. No dependency is added.

## Consequences (security, cost, operations, migration)

- The website's mark (`apps/site/src/render/mark.ts`) still draws the three bars until it follows in a later change. The website reads only `colors` and `fonts` from `config/brand.json`, so the new block changes nothing there (checked below).
- The demo artifact shows the marks once it is republished after pull request 2 (`docs/handoff/README.md` section 3).
- The seal and the postmark carry meaning, so they appear only where their data is: a 64-character lock hash, a board's dates.
- Left for pull request 2's look in a browser (specification section 7), from the review of pull request 1, since neither is a fault in the drawing: the sky takes its colours from the sun's height alone, so after sunset the view east glows as it does before sunrise; and the fund stamp's value is about 4px type on a 48px stamp, hard to read at standard density (the vehicle's page says "Vintage" and the year in words, so nothing is lost). Changing either changes the reference's drawing, and this record would then say what and why.
- The marks paint with colours of their own that nothing else uses; the interface tokens and their contrast tests are unchanged.
- Cost: none (no service, no dependency, no font file). Operations: none. Migration: none (no table, no stored value).

## SEC IDs affected

None. No request, role, stored value or log changes; the seal reads the hash the page already shows.

## Verification (what was checked, docs/versions consulted)

On pull request 1's code (`8361f32`), 2026-12-05:

- `pnpm typecheck` passed. `pnpm lint` (ESLint, then `prettier --check` over the repository) passed. `pnpm exec vitest run --project web`: 160 files and 1,828 tests passed, the marks' among them (3 files and 26 tests: the reference's 15 in `geometry.test.ts` and `palette.test.ts`, and 11 render tests in `marks.test.tsx`). `bash scripts/check-style.sh`: OK, 1,305 files. `pnpm check:employer-data`: OK, 1,306 files.
- The website: `pnpm --filter @pb/site typecheck` passed; `pnpm --filter @pb/site test`, 2 files and 78 tests passed; `pnpm --filter @pb/site build:site-only` built 191 files (32.4 MB); `pnpm --filter @pb/site check`, 94 passed and 0 failed. Its tokens worked out from `config/brand.json` with and without the new block are the same, and, read without the block, the file is the one before this change.
- Each adapted file was compared with its reference run through Prettier: they differ only in the adaptations listed above.
- Three deliberate breaks, each undone at once: a seal that ignores its hash, a postmark that draws when worn and a CV fund given the plain paper. Between them they failed four of the render tests.
- Not run, because pull request 1 places nothing: the preview build and its probe, the accessibility spec, the whole browser suite and the look at 1440 and 390 wide (specification section 7). Pull request 2 runs them.
- Versions: React 19.3.1, TypeScript 5.9.3, Vitest 5.1.0, ESLint 10.15.0, Prettier 3.9.10, Testing Library for React 16.3.3.

After the review's fixes (`65df86e`), 2026-12-05:

- `pnpm typecheck` and `pnpm lint` passed. `pnpm exec vitest run --project web`: 160 files and 1,834 tests passed, the marks' 32 among them. Six are new: the longitude a fixed-offset zone gives (`Etc/GMT+5` and `Etc/GMT-10`, which name no place), a fund stamp left to decoration, the sun's disc in the morning and not in the afternoon, the light's name after noon, the draw's dash against the rendered lines, and two of every mark on one page with ids of their own. `bash scripts/check-style.sh`: OK, 1,306 files. `pnpm check:employer-data`: OK, 1,307 files.
- Each fix and each newly pinned behaviour broken on purpose, then undone: eight tests failed, each the one meant to catch it.
- On `e8862c2`, which only made the "pb" path a template literal (the same string), `pnpm typecheck`, `pnpm lint`, the web tests (160 files and 1,834 tests), `bash scripts/check-style.sh` and `pnpm check:employer-data` passed again, with the same counts.
