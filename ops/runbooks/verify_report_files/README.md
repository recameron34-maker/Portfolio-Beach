# verify_report_files

A runbook a Beach Ops agent calls by name (docs/15 section 4). It proves that every kept report
file is the file that was approved or issued, and it changes nothing.

## What it checks

Every row of `rpt.report_file`: the files of reporting packages and of weekly issues, the files of
an approval that was sent back included.

1. **The hash.** The SHA-256 of the stored bytes against the SHA-256 on the row.
2. **The bytes.** When the file's template version is still in `config/report_templates.json`, the
   file is made again through the one renderer (`@pb/report-engine`), from the stored content of
   its package or issue with the lock of its approval or issue, and the bytes are compared. The
   files of an approval are made together, as at the approval, from the template versions that
   approval kept, whatever newer version stands beside them. A client's file prints the day it was
   approved on where the portal was set to, and no row keeps which time zone that was: the files
   are made with each day the approval had anywhere (at most three), and all of them are judged by
   the one day that the most of them were kept with.

A file is checked by its hash alone when its template version (or that of the content its approval
was made from) has left config, or when its approval was sent back and the package generated
again, since the content it was made from is then no longer on the package.

It reads as the API's system steps do (the system actor, role `service`), the one identity that
reads every kept file, in a read-only transaction. It adds no role or grant and writes nothing, not
even an audit event (decision 0031, "As built: Group B").

## How to run it

From the repository's root, naming the database as the API's environment does:

```bash
PB_PGLITE_DIR=.pglite/dev pnpm runbook:verify-report-files
```

`PB_DATABASE_URL` names a Postgres database instead; it comes from the environment's secret store
and is never written into a file. `PB_CONFIG_DIR` is the config folder the API runs with (default
`config`). The script builds the package, then runs `ops/runbooks/dist/verify_report_files/command.js`.
In code: `verifyReportFiles(handle, renderersFromConfig(configDir))`.

## What its output means

One line of JSON on stdout, of counts and kept files' ids: never content, a name, a figure or a
file name.

| Field | Meaning |
|---|---|
| `files` | The kept files read. |
| `hashMismatched` | The ids of the files whose bytes do not hash to their row's SHA-256. |
| `rendered`, `renderMatched` | The files made again, and how many of them to the same bytes. |
| `renderMismatched` | The ids of the files made again to other bytes. |
| `notReproducible` | The ids of the files of a template version in config that could not be made again: the content of a standing approval no longer hashes to its content hash, the content does not read, or the renderer refused or failed. |
| `notRendered.templateNotInConfig` | The files checked by their hash alone because their template version left config. |
| `notRendered.contentReplaced` | The files checked by their hash alone because their approval was sent back and the package generated again. |
| `ok` | `false` when any id is listed above. |

Exit code 0: nothing is wrong. 1: a file is named. 2: nothing was checked (no database named, a
folder that holds none, config that cannot be read, or a database that cannot be read); stderr says
which, without a value read from the database.

## What to do on a failure

- **`hashMismatched`**: the stored bytes are not the bytes that were kept. Open an incident with the
  ids; do not send or serve those files. A kept row is never changed by hand (rule 8): the bytes
  come back from the database's backup, and the runbook is run again.
- **`renderMismatched`**: the bytes hash as kept, but the renderer now makes other bytes from the
  same content and lock. Look first at the changes to `packages/report-engine` since the file was
  kept: a change to what a kept template version makes needs a new template version instead, so
  revert it. If the code made the same bytes then, the file changed before it was kept: treat it as
  a hash failure.
- **`notReproducible`**: compare config with what it was when the file was kept. A template version
  edited in place, or a lower `reporting.fileMaxBytes`, makes a kept file one that cannot be made
  again; put the config back. A standing approval whose content no longer hashes to its content
  hash is a hash failure.
- **`notRendered`**: not a failure. Those files are still checked by their hash; to make them again
  as well, keep a template's old versions in config beside the new one.
- **Exit code 2**: fix what stderr names and run it again.
