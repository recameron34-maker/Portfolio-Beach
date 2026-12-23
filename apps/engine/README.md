# @pb/engine

The API in the browser (decision 0041, D1, D2, D5, D10 and D11). The unchanged code of `apps/api`, with every guard and every row-level policy, runs in a web worker over the in-process Postgres the tests use. A page asks it instead of a server, gets a team's whole record from it as one file, and opens it again later.

```bash
pnpm --filter @pb/engine test            # in Node: the adapter beside Express, saved books, seats, the stand-ins
pnpm --filter @pb/engine build:browser   # writes dist-browser: the worker, its files and manifest.json
pnpm --filter @pb/engine check:browser   # builds it, runs it in Chromium and compares it with Node
```

`PW_CHROMIUM_PATH` names the browser for the last one, as it does for the end-to-end tests.

## How a page uses it
```ts
import { EngineClient } from '@pb/engine/client';

const engine = new EngineClient(new Worker(address, { type: 'module' }), (step) => show(step));
await engine.start({ seat, organization, book, filesUrl });
const answer = await engine.request({
  method: 'GET',
  path: '/api/v1/investments?limit=50',
  headers: { authorization: 'Bearer seat' },
  body: null,
});
```

- The address is `worker` of `manifest.json`. Open the worker as soon as the page does: it loads its own files while the book is still on its way.
- The credential is `seat`, or `second-look` for the second seat of an owner. Nothing else is accepted, and the role comes from the seat given at the start.
- `book()` gives the whole record as a file, once everything asked before it is answered. The same book gives the same bytes, so a page can tell that there is nothing to save. Reading is recorded too: a book saved only after writes leaves out who read what since then.
- `reopen(book)` puts another version in place of the open one. One that is refused changes nothing.
- An error carries the worker's own words, and `reason` when a book was refused: `damaged`, `format`, `newer`, `different` or `upgrade`. After such a refusal `start` can be called again. A worker that fails rejects everything that waits for it, and nothing more can be asked of it: open another one with the last saved book, or reload the page.
- A request is rejected only when the engine cannot go on; a refusal of the API is an answer. That is so when the database itself failed, mostly for want of memory: no request is answered from then on and no book is written, because either could be wrong. Open another worker with the last saved book.

## What the site has to do
- Serve the files of `dist-browser` from one folder of its own origin. Every name but `manifest.json` carries a hash of the content, so they may be kept for good.
- Send the policy with the worker's file too, not only with the page: a worker goes by the policy of its own response. It runs under `default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self'; connect-src 'self'`.
- Answer a `HEAD` for the worker's address, with the `Date` that hosts put on every answer. The engine goes by that clock, so that a computer whose own is wrong changes neither the audit trail nor what counts as the latest. Without it the computer's clock is used.
- Answer `GET` and `PUT` at `<filesUrl>/<SHA-256 of the file>`: 404 for one that is not there, 401 when the session has ended, 413 for one that is too large. A refusal may bring its own sentence, as `{ "error": "..." }`: the person is shown that. The hash of what comes back is checked before it is shown. A file is given up on after two minutes, and one that is sent later the larger it is, because a save of the book waits for it.

## What differs from the API on a server
- **Bank details** are not kept (D11). Every wire route answers 409, the same for everyone, before the request is read, and nothing can be sealed or opened. So a trade ticket cannot be approved here: that needs a verified wire instruction.
- **Connections** (`src/connections.ts`): the kept files and the seats are real. Mail, accounting, the drop folders, look-through, indexes and the reader of documents say that they are not connected. A reader goes into `connectionsOf({ reader })` and nowhere else.
- **Configuration**: the files of `config/`, except those in `apps/engine/config`, which here name no made-up vehicle and no client.
- The rules are those of production (rule 13): no made-up connection starts, and the build ends with an error if one is in it.
- **What Postgres knows of its tables** (`src/planner.ts`): a server looks at them again by itself when enough has changed. Here that is done when a book is opened and after a write, by the same measure. Without it a book of a real size is slow: Postgres takes every table for one of a few rows.

## The files
| File | What it is |
|---|---|
| `src/page-adapter.ts`, `src/page-router.ts` | Nest's HTTP adapter without a server; `api-parity.test.ts` holds it to Express, answer by answer |
| `src/book-file.ts` | A saved book: every row of every table as `COPY` text, the migrations it was saved under, the sequences |
| `src/ready-made.ts` | The empty databases the build makes once, so that a start does not have to: one at the newest migration, one at the last of those every saved book has |
| `src/database.ts` | The in-process database, and its end when its program fails |
| `src/planner.ts` | Has the database look at its tables again once enough of them has changed |
| `src/host-clock.ts` | One clock for the whole team: the host's, not each computer's. Its days are those of the time zone of the computer it runs on (decision 0041, D47) |
| `src/engine.ts`, `src/serve.ts`, `src/worker.ts` | The engine, the conversation with the page, the program of the worker |
| `src/stand-ins/` | What the API uses of Node, for a browser. Each is tested against Node's own |

A module or a function of Node that the API did not use before ends `build:browser` with its name. Add it to its stand-in, with a test beside Node's own; what nobody needs stays absent. There is no stand-in that only looks right: a cipher refuses.

What the build cannot see is a new method asked of a `Buffer`, because the API is compiled against Node's types. The stand-in fails when it is called with something it does not have or would answer otherwise, so a new route that reads bytes belongs in `scripts/check-browser.mjs` too.

A new migration needs nothing here. A book saved before it is opened as it was and then brought forward, by everyone who opens it until somebody saves it. It starts from the second ready-made database, which is loaded only then and has the migrations up to 0055, the ones every saved book has. So it runs the few that came since and not all of them, which took three seconds.

## Where the time goes
Measured in Chromium on four shared cores, with the files on the same machine. An empty book starts in about a second: 0.2 for the browser to read the program, 0.1 to unpack and compile the database, 0.4 to open the ready-made one, the rest for the API itself. Making the database and running the migrations at every start instead would add 1.5 to 2.5 seconds. A made-up book of 200 investments over 12 quarters is a file of 1.6 MB: the engine starts with it in 2 seconds and saves it in half a second. With a book open the page takes 450 to 520 MB of memory, and reading more does not add to it. Once other versions have been opened it takes up to 1 GB, because the one before stays until the new one is there and the browser clears it away when it sees fit; it stayed at that over ten versions opened one after another.

All of it is read once: 11 MB, or 8 MB where the host compresses the program, and 1.6 MB more by somebody who opens a book from before the newest migration.
