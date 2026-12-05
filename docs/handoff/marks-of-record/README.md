# Reference code for issue 28, the marks of record

Read `docs/handoff/spec-marks-of-record.md` first. Each file here is the starting point for one file of the build, with `.txt` added so that nothing in this folder is compiled, linted or tested where it sits:

| Here | Goes to |
|---|---|
| `palette.ts.txt`, `geometry.ts.txt`, `pictures.ts.txt`, `fund-picture.ts.txt` | `apps/web/src/components/marks/` without `.txt` |
| `Stamp.tsx.txt`, `Seal.tsx.txt`, `Postmark.tsx.txt`, `LakeScene.tsx.txt`, `marks.css.txt` | the same folder |
| `geometry.test.ts.txt`, `palette.test.ts.txt` | the same folder |
| `brand-marks.json.txt` | its `marks` block, at the top level of `config/brand.json` |

Delete this folder in the pull request that moves the files into place.
