# diagnose_team_holdings

A runbook IT or a Beach Ops agent calls by name (docs/15 section 4; decision 0034, slice A8). It
reads what the Team holdings page's own check of its connection found, says what kind of failure
it is, telling denied, consent and CORS failures apart, and names the steps of connecting that fix
it. It changes nothing.

## Where its input comes from

The Team holdings page reads a Dataverse table or one workbook in the reader's own browser, under
the reader's own Microsoft sign-in, and sends no telemetry. Its **Check the connection** button
asks the service once, under that sign-in (Dataverse's WhoAmI for a table, the workbook's id
alone for a workbook), and shows what it found in a sentence, with a reference for IT beside it:

```text
Reference for IT: team_tables consent.
```

The two words are the connection the page reads through and the outcome, a word of a closed list
(`HOLDINGS_PROBE_OUTCOMES` in `packages/contracts/src/holdings-probe.ts`). Neither holds an id, an
address or a row. The reader passes them to IT, and IT runs this runbook with them.

## How to run it

From the repository's root:

```bash
pnpm runbook:diagnose-team-holdings team_tables consent
```

`PB_CONFIG_DIR` is the config folder whose `connections.json` (the connection registry) it reads
(default `config`). The script builds the package, then runs
`ops/runbooks/dist/diagnose_team_holdings/command.js`. In code:
`diagnoseTeamHoldings(registryFrom(configDir), connection, outcome)`.

## What its output means

One line of JSON on stdout:

| Field | Meaning |
|---|---|
| `connection`, `outcome` | The two words it was given. |
| `record` | The outcome in the registry's terms (`passed`, `failed` or `skipped`, with its reason), as a recorded check of the connection would say it once the page moves behind the API. |
| `failure` | The kind of failure: `none`, `reader` (the reader signs in, or cancelled the sign-in), `busy`, `consent`, `denied`, `cors` (at the sign-in or at the service), `reach`, `registration` or `configuration`. A cancelled sign-in is `reader` but still names step 2, the firm's agreement: Microsoft hands a refused agreement back as a cancelled sign-in when the reader leaves its approval page. |
| `steps` | The registry's own steps of connecting that fix it, by number, with who takes each and the registry's own words, in the order to confirm them. |
| `next` | What to do, in a sentence or two. |
| `fix` | `true` when a step is named for IT or the site's administrator to take, whatever the kind of failure. |

Exit code 0: nothing for IT or the site's administrator to change. 1: a step is named. 2: nothing
was diagnosed (the two words are missing or not ones the page shows, or the registry cannot be read
or no longer holds the steps this runbook names); stderr says which.

## How the three failures are told apart

| Outcome | What the page saw | Failure | Steps named (tables; workbooks) |
|---|---|---|---|
| `consent` | Microsoft's sign-in came back refused for want of the firm's agreement to the permission. | `consent` | 2; 2 |
| `denied` | The service refused the signed-in reader (403). | `denied` | 3; 3 and 4 |
| `cors` | The browser failed the request, and a second request that carries nothing, in the mode whose answer a page may not read, came back: the service answered, but the browser was not let read it. | `cors` | 5 and 4; 6 |
| `sign_in_cors` | The library could not collect the sign-in from Microsoft: what a redirect address registered on any platform but the single-page application one looks like. | `cors` | 1 and 5; 1 and 6 |
| `unreachable` | The browser failed both requests: the service was not reached at all. | `reach` | 5 and 4; 6 |

A workbook's check asks Microsoft's own address, which no configuration changes, so for a workbook
those two name the page's reach alone. The other outcomes and their steps are in `DIAGNOSES` in
`diagnose_team_holdings.ts`; `not_found` names the configuration of the page's host, and for a
workbook the page's role on the file after it, since a file the page holds no role on can answer
as not found. For a table,
`connected` proves the sign-in, the firm's agreement and the reach to the organization, but not the
reader's role on the one table, which only a read shows: a read refused as denied is that role. For
a workbook it proves the page's role on the file and the reader's access to it, but not the reach to
the host the file's bytes come from, which the check never asks: a read that cannot reach it is that.

## What it never does

It grants no permission or role, agrees to nothing, changes no registration and touches no tenant
(SEC-18.5): it reads the registry and prints. The steps it names are taken by IT through the firm's
own access and change processes. If the registry's steps are reordered or reworded past the words
this runbook looks for (`STEP_MARKERS`), it refuses to answer rather than name the wrong step, and
its test fails first: update the runbook with the registry.
