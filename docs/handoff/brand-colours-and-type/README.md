# Reference for issue 64: the brand's colours and type

Written on 2026-12-16 by the planning session, for the session that builds issue 64. Read `docs/handoff/spec-brand-colours-and-type.md` first; this folder only backs it up. Nothing here is built code, and none of it is read by a build or a test. Delete the folder in the pull request that makes its last use (pull request 2).

| File | What it is |
|---|---|
| `brand-colors.json.txt` | The new `colors` block and `fonts` block of `config/brand.json`, exactly as the specification's section 3.1 gives them. `marks`, `logo` and `missingValue` are not in it and do not change. |
| `site-mock.patch.txt` | A mock of the website's part, made on `main` at `137a479` in a scratch copy and built with Vite: the colours of `brand-colors.json.txt`, the dark set of section 3.4, Cormorant on the titles and the name, brass on the small labels. All 32 colour pairs of `apps/site/scripts/check-site.mjs` passed on it, in both themes, and the planning session looked at it at 1440 and 390 pixels, light and dark. It is a starting point, not the change: it updates no test, no document, nothing of the app and none of the brochures or recordings; its sizes are first guesses; its stylesheet rules are appended at the foot of `site.css` where the real change edits the rules in place. |

To see the mock: apply the patch to `main` at `137a479` (`git apply docs/handoff/brand-colours-and-type/site-mock.patch.txt`), copy the two font files from the npm package `@fontsource/cormorant-garamond@5.3.0` (`files/cormorant-garamond-latin-600-normal.woff2` and `files/cormorant-garamond-latin-ext-600-normal.woff2`, hashes in the specification's section 4) into `apps/web/src/app/fonts/` as `CormorantGaramond-SemiBold-Latin.woff2` and `CormorantGaramond-SemiBold-LatinExt.woff2`, then build the site as `apps/site/README.md` says. The patch's `head.ts` line names the first of those files for the opening's preload.
