# Specification: the marks of record in the web app (issue 28)

Written on 2026-12-04 by a planning session, at the owner's request, for the session that builds issue 28. The owner asked for this work and handed this plan to the build: write your short plan as usual (`CLAUDE.md` section 4), then build it. Read `CLAUDE.md`, `docs/06_BRAND_AND_UI.md`, decision 0026 and `docs/handoff/README.md` sections 3, 6 and 11 first.

This branch, `pb/28-marks-of-record`, starts from `claude/gifted-tesla-eg7s85` at `7f23100` and adds only this file, its reference code in `docs/handoff/marks-of-record/` and an entry at the foot of `docs/SESSION_LOG.md`. Build on it. If `claude/gifted-tesla-eg7s85` has moved on, rebase this branch onto its latest head first (the log entry is the only file both may have touched: keep both entries); if your session may push only to a branch of its own, merge this branch into that one. If another session is building on `claude/gifted-tesla-eg7s85` at the same time, work in a session of your own: this touches the shell, the sign-in page, the valuation page, the monitoring board and the vehicles list.

## 1. What the owner wants

The product's brand is "postmarked and sealed": every number arrives with a postmark (when, and from which page) and leaves with a seal (who approved it, and that it can no longer change). The owner asked on 2026-12-04 for its marks to come into the app, drawn from the data they stand for:

1. **The stamp** becomes the product's mark: in the rail beside "Portfolio Beach", in the phone bar and as the tab icon. It replaces the three-bar square.
2. **The locked seal** on a Locked valuation is engraved from the version's own lock hash: the engraved band and the rim ticks come from the hash, and the whole hash runs in microtext around the inner ring. The same lock always draws the same seal; any change to what the lock covers draws a different one. The system still does the checking; the seal makes a difference visible at a glance.
3. **The postmark** on the monitoring board carries the as-of date. The date always stays sharp; its cancellation lines wear in the 30 days before the next quarter's reports are due and fade once they are late.
4. **Fund stamps** on the vehicles list: paper and picture by the vehicle's type, the vintage as the stamp's value. Nobody draws one by hand.
5. **The sign-in postcard**: a picture of the view east over open water at the reader's own time of day, drawn from the sun's real position, with "Greetings from Portfolio Beach." under it. The sun rises over the water, climbs to the south, is behind the viewer by afternoon, and the night water after dusk.

Everything else of the ledger look stays: Plex for every word of the interface, flat sections, quiet tables, the motion tokens. This specification carries no employer information and none may be added: no firm name, no city, no real place. A deploying firm can set its own latitude and an endorsement in its theme later (`docs/10`, tier T2).

## 2. Where and how

- **Base.** The demo artifact's Version 24 was built from `claude/gifted-tesla-eg7s85`, which pull request 26 carries. Building on it (through this branch) means the demo loses nothing when you republish. Once 26 has merged, `main` is the base.
- **Scope** is UI work (handoff section 11): `apps/web/src/components`, the `.tsx` and `.css` files under `apps/web/src/pages` and `apps/web/src/app`, `apps/web/index.html`, `config/brand.json` (theme tokens only), and the docs. Leave alone `packages/`, `apps/api`, `apps/worker-py`, `tools/`, migrations, `apps/web/src/preview/routes`, `apps/web/scripts`, rule values in `config/`, and `lib/format.ts`. No request, figure, role check or placeholder changes.
- **Two pull requests**, each under about 800 changed lines (`pictures.ts` is data and does not count), both against the branch this one started from:
  1. *The marks*: the reference files moved into `apps/web/src/components/marks/` (section 3) and `docs/handoff/marks-of-record/` deleted, the `marks` block of `config/brand.json`, one export in `theme.ts`, the tests, decision record 0029 (the next free number when this was written; check `docs/decisions/`).
  2. *The placements* (section 4), the tab icon, `docs/06`, `docs/SESSION_LOG.md`, then the demo republished (handoff section 3).
- No new dependency.

## 3. The marks: reference implementation

The reference code is in `docs/handoff/marks-of-record/`, one file per target file with `.txt` added so nothing there is compiled, linted or tested where it sits (its `README.md` maps each to its place). It was type-checked with the repository's compiler flags (strict, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `verbatimModuleSyntax`) against React 19, rendered in Chromium with Plex, and its 15 tests passed, all outside the repository. Keep the geometry, the numbers and the colours; adapt imports, names and comments to the repository's conventions, and run the repository's own lint and tests over it.

| File | What it holds |
|---|---|
| `palette.ts` | The marks' colours from the theme, and the stops of the light over the water, checked for shape |
| `geometry.ts` | Pure geometry: hash bytes to an engraved band, rim ticks, rings for text, waves, perforations, freshness, the sun's position and the light. No clock, no network |
| `pictures.ts` | The five engraved pictures of the fund stamps, as data |
| `fund-picture.ts` | Which picture a vehicle type gets |
| `Stamp.tsx` | The product's stamp (the small drawing from 16 to 32px, the standard one from 48px) and the fund stamp |
| `Seal.tsx` | The locked seal |
| `Postmark.tsx` | The postmark that ages |
| `LakeScene.tsx` | The sign-in picture |
| `marks.css` | Sizes and the two motions, with the reduced-motion block at its foot |
| `geometry.test.ts`, `palette.test.ts` | The tests (`contrastRatio` is the one `theme.ts` already exports) |

Lettering inside the marks is live SVG text in the app's own Plex (`var(--pb-font-ui)`), laid on rings with `textPath`. The only outlined letters are the stamp's "pb", drawn from Cormorant Garamond 600 (SIL Open Font License 1.1); no font file is added. The marks' capitals are part of the drawing, like the words on a real postmark; decision 0029 records that as the one exception to "no uppercase lettering".

### 3.1 `config/brand.json`: a top-level `marks` block (beside `colors`, not inside it)

Only the marks paint with these colours: never text, never the interface. The same block is in `brand-marks.json.txt`.

```json
"marks": {
  "ink": "#1A2C42",
  "inkLift": "#2B4262",
  "paper": "#F3EFE7",
  "brass": "#B39159",
  "brassLight": "#D9BE86",
  "lakeLight": "#A9C3D6",
  "pictures": {
    "sand-dollar": "#1A2C42",
    "quiver": "#3D6383",
    "spyglass": "#765A2F",
    "cairn": "#5F6E4D",
    "sunset": "#8E4F39",
    "plain": "#4E5663"
  },
  "sky": [
    [-14, "#0F1A29", "#1A2C42", "#22374F", "#101B2A", "#3D5A78"],
    [-6, "#142235", "#2B4262", "#3D6383", "#15243A", "#6F93B3"],
    [-4, "#1A2C42", "#4B6A88", "#7EA2BE", "#1A2C42", "#9DBBD3"],
    [-2.5, "#22374F", "#C08A5A", "#D9BE86", "#1A2C42", "#D9BE86"],
    [1, "#8FA8BF", "#E7CC98", "#D9BE86", "#1A2C42", "#F3EFE7"],
    [8, "#F3EFE7", "#EAD7AE", "#D9BE86", "#1A2C42", "#F3EFE7"],
    [30, "#F3EFE7", "#F3EFE7", "#BCCDDC", "#2B4262", "#F3EFE7"]
  ],
  "sunLatitude": 40
}
```

`sky` holds the light over the water: each stop is the sun's elevation in degrees, then the sky's top, the sky at the horizon, the sky's engraved lines, the sea and the sea's lines. `sunLatitude` is the latitude the sun is worked out for; longitude comes from the reader's own time zone. The website reads `brand.json` too (`apps/site/scripts/lib/tokens.mjs`): run its checks to be sure a new top-level key changes nothing there.

### 3.2 `apps/web/src/app/theme.ts`

Add one line beside `export const tokens = brand.colors;`:

```ts
/** The marks' own colours and light (decision 0029). Only components/marks paints with them. */
export const marks = brand.marks;
```


## 4. The placements (pull request 2)

Each placement follows `docs/06` for everything around it. A mark that only decorates words already on the page is `aria-hidden`; one that carries something of its own is `role="img"` with a sentence for a name.

1. **Wordmark** (`components/Wordmark.tsx`, styles in `styles.css`): `<Stamp size={20} />` (the small drawing) in place of the three-bar square, aligned to the name; the name stays "Portfolio Beach" at 14/20 weight 600 in Plex. The phone bar shows the stamp at 24px. The sign-in bar uses the same component.
2. **Tab icon** (`apps/web/index.html`): the small stamp as an inline SVG data URI. Make its markup once by rendering `<Stamp size={64} drawing="small" />` to static markup with fixed ids, and add a test that renders it again and compares it with the icon in `index.html`, so the two cannot drift. (Inside the claude.ai artifact the tab belongs to claude.ai; the icon shows in the local app.)
3. **Sign-in** (`pages/SignIn.tsx`): a postcard at the head of the one column, above the "Sign in" title: `<LakeScene at={at} />` with `const [at] = useState(() => new Date())`, so rendering stays pure, filling the column's width at 16:10 inside a 1px frame with a 6px radius, and under it "Greetings from Portfolio Beach." at 14/20 weight 600. No split screen and no panel; the title, its sentence and the user list stay as they are. The scene is drawn once from the reader's clock when the page opens. Keep `SignIn.test.tsx` green and pass a fixed `at` in any new test.
4. **Valuation lock** (`pages/valuations/ValuationDetail.tsx`, `LockCard`, styles in `valuations.css`): when the version is Locked (`lockText !== null`), put `<LockedSeal hash={detail.lockHash} size={96} press={justLocked} />` beside the lock text and the hash line, the seal first, one row from 760px and stacked under it. `LockedSeal` draws nothing unless the hash is 64 hexadecimal characters, so the fixtures' `h-00000104` keep their tests as they are. `justLocked` is true only right after the reader's own Lock command succeeded on this page, the moment the page already marks with its result line; never on a plain load. Nothing changes for Reopened or draft versions.
5. **Monitoring board** (`pages/monitoring/Monitoring.tsx`, `monitoring.css`): the postmark at the right of the header, 120px wide (96px under 760px, under the meta line): `asOf` is the quarter's `periodEnd`, `today` is the board's own `asOf` (so the preview never reads the machine's clock), `draw` on the board's first load. Its name says the date and the state in the page's words and date format, for example "Reports for the quarter ended Jun 30, 2025, as of Aug 15, 2025. The next quarter's reports are due Nov 29, 2025." (once late: "were due"). Use `freshness()` for the state and `lib/format.ts` for the dates.
6. **Vehicles list** (`pages/portfolio/Vehicles.tsx`, `vehicles.css`): a 20px `<FundStamp picture={pictureFor(v.vehicleType)} vintage={v.vintage} />`, `aria-hidden`, before each vehicle's name in the Name cell, 8px from it; the Type column already says the type in words. On a vehicle's own page, where its header names it, a 48px stamp with the vintage printed, beside the title.

## 5. Motion

Decision 0026's rules hold: decelerating, never overshooting, played once, nothing under reduced motion.

- The seal presses in (`--pb-dur-enter`, `--pb-ease`: from 1.06 and transparent to its place) only after the reader's own Lock command.
- The postmark presses in the same way on the board's first load, then its lines draw (`--pb-dur-draw`, `--pb-ease-inout`) after `--pb-dur-enter`. A worn postmark does not draw; it simply appears.
- Nothing else in the marks moves, and the sign-in scene is still.
- `marks.css` repeats both selectors in its reduced-motion block at its foot; `components/motion.test.ts` must stay green. Add the two to the "What moves" list of `docs/06` section 5.

## 6. Records

**Decision record 0029, "The marks of record in the app"** (template `docs/decisions/0000-template.md`):
- Context: the owner's direction of 2026-12-04 (section 1 of this specification), the brand's idea in one sentence, and decision 0026's sign-in without a scene and its three-bar mark.
- Options: the marks as fixed image files (the same seal on every lock, so it proves nothing) or drawn from the data (chosen); outlined lettering shipped as glyph data (about 66 KB) or live text in the app's own Plex (chosen; only "pb" is an outline); the marks' colours derived from the interface tokens (a cobalt seal and a grey stamp lose the brand) or a `marks` block of their own in `brand.json` (chosen, used by nothing else).
- Decision: sections 3 to 5 of this specification, in words.
- Supersedes in decision 0026 and `docs/06`: the wordmark's three-bar square; "No split screen, no brand panel, no scene" on the sign-in page (now a postcard picture, still no split screen and no panel); "No serif" and "No uppercase lettering" stand for the interface, with the stamp's "pb" and the lettering inside a mark as the one exception, being part of a drawing.
- Data rule: no firm name, city or place anywhere; the sun is worked out for `marks.sunLatitude` and the reader's own time zone.
- Licences: the "pb" outline from Cormorant Garamond 600, SIL Open Font License 1.1 (no font file shipped); Plex unchanged.
- Consequences: the website's mark (`apps/site/src/render/mark.ts`) still draws the three bars until it follows in a later change; the demo artifact shows the marks once republished; the seal and the postmark carry meaning, so they appear only where their data is (a 64-character lock hash, a board's dates).
- SEC IDs affected: none. No request, role, stored value or log changes; the seal reads the hash the page already shows.
- Verification: what section 7 ran.

**`docs/06`**: section 1, a table of the `marks` tokens with "only the marks paint with these"; the fonts paragraph and the type rules with the exception above; section 2, the wordmark, the sign-in postcard, the seal on the lock section, the postmark on the monitoring board and the stamps on the vehicles list; section 5, the two motions. **`docs/SESSION_LOG.md`**: what changed, what was verified, what is open. **`docs/handoff/README.md`**: the demo's new version in section 1 and section 3.

## 7. Checks, then the demo

Handoff section 6 for a UI change: `pnpm typecheck && pnpm lint`, `pnpm exec vitest run --project web` (update a test in the same commit when its visible words change), `bash scripts/check-style.sh` and `pnpm check:employer-data`, the preview build and its probe (`pnpm --filter @pb/api build && pnpm --filter @pb/web build:preview`, then `node scripts/probe-preview.mjs` from `apps/web`; 239 checks passed on 2026-12-02), the accessibility spec `apps/web/e2e/a11y.spec.ts` in light and dark, and the whole browser suite once before the session ends. For the website: `pnpm --filter @pb/site typecheck`, `test`, `build:site-only` and `check` (never `pnpm --filter @pb/site build`).

Look at every placement in a browser at 1440 and 390 wide before calling it done: the seal beside its lock text, the postmark in the board's header, the stamps in the vehicles table, the postcard on the sign-in page at night and in daylight (pass a fixed `at`), and the rail's mark at 20px.

Then republish the demo artifact as handoff section 3 says (same URL; a files map of what changed, stale hashed assets set to null) and record its new version.

## 8. Done when

- [ ] A Locked valuation with a 64-character hash shows its seal; two versions with different hashes show visibly different seals; a fixture hash such as `h-00000104` shows none.
- [ ] The monitoring board's postmark shows the quarter's date, fresh, wearing or faded by the board's own as-of day, and says so in words to a screen reader.
- [ ] Every vehicle in the list has its stamp; an unknown type gets the plain stamp.
- [ ] The sign-in page opens on the postcard, drawn for the reader's time of day, with the title and the user list unchanged below it.
- [ ] The rail, the phone bar and the tab show the stamp.
- [ ] No firm name, city or place anywhere; no em dashes; no new dependency; motion stops under reduced motion.
- [ ] Every check of section 7 passed, with the output shown to the owner; the demo republished and its version recorded.
