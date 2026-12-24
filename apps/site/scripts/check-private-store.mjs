// Checks the private store in Cloudflare's own runtime: that a book and a file of real size go in
// and come out byte for byte, also for several people at once, that old versions are thinned out
// and what is sent twice is kept once, and that the limits answer in words. The rules themselves
// are tested in apps/site/src/private and ChatGPT/hosting; this is about what only the runtime can
// say (its SQL, row sizes, streamed bodies, time).
//   node apps/site/scripts/check-private-store.mjs
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { startPrivateWorker } from './lib/private-worker.mjs';

const MB = 1024 * 1024;
const started = Date.now();
const log = (line) => process.stdout.write(`${line}\n`);
// The store keeps the last version of every hour as well, so a run that goes over the end of one
// finds a version more than the last 50. It waits for the new hour instead.
const HOUR = 3_600_000;
const left = HOUR - (Date.now() % HOUR);
if (left < 120_000) {
  log(`the hour ends in ${String(Math.ceil(left / 1000))} s: waiting for the next one`);
  await new Promise((done) => setTimeout(done, left));
}
const office = await startPrivateWorker();
try {
  const cookie = await office.signIn();
  const save = (base, body) =>
    office.ask('POST', 'book', { cookie, headers: { 'x-pb-base': String(base) }, body });
  const timed = async (label, work) => {
    const from = Date.now();
    const result = await work();
    log(`${label}: ${String(Date.now() - from)} ms`);
    return result;
  };
  const gzip = (size) => Buffer.concat([Buffer.from([0x1f, 0x8b]), randomBytes(size - 2)]);

  const large = gzip(30 * MB);
  const kept = await timed('save a book of 30 MB', () => save(0, large));
  assert.equal(kept.status, 200, await kept.clone().text());
  const open = async () =>
    Buffer.from(await (await office.ask('GET', 'book', { cookie })).arrayBuffer());
  assert.ok((await timed('open it', open)).equals(large), 'the book came back changed');
  const several = await timed('open it in three places at once', () =>
    Promise.all([open(), open(), open()]),
  );
  assert.ok(
    several.every((book) => book.equals(large)),
    'one of several people got a changed book',
  );
  // The answer comes before all of it is sent, and the connection is closed behind it: a program
  // that is still sending may be told of that instead (EPIPE), and then it asks again.
  const tooLarge = async (tries) => {
    try {
      return await save(1, gzip(41 * MB));
    } catch (error) {
      if (tries === 1 || !['EPIPE', 'ECONNRESET'].includes(error.cause?.code)) throw error;
      return tooLarge(tries - 1);
    }
  };
  const over = await tooLarge(5);
  assert.equal(over.status, 413);
  assert.match((await over.json()).error, /larger/);

  const file = randomBytes(24 * MB);
  const sha = createHash('sha256').update(file).digest('hex');
  const put = (address, body) => office.ask('PUT', `files/${address}`, { cookie, body });
  const taken = await timed('keep a file of 24 MB', () => put(sha, file));
  assert.ok(taken.ok, await taken.clone().text());
  const read = await timed('read it', async () =>
    Buffer.from(await (await office.ask('GET', `files/${sha}`, { cookie })).arrayBuffer()),
  );
  assert.ok(read.equals(file), 'the file came back changed');
  assert.ok(!(await put('0'.repeat(64), file)).ok, 'a file was kept under another name');

  const logo = Buffer.concat([Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'), randomBytes(MB - 8)]);
  const given = await timed('keep a logo of 1 MB', () =>
    office.ask('POST', 'logo', { cookie, body: logo }),
  );
  assert.ok(given.ok, await given.clone().text());
  const shown = await office.ask('GET', 'logo', { cookie });
  assert.equal(shown.headers.get('content-type'), 'image/png');
  assert.ok(Buffer.from(await shown.arrayBuffer()).equals(logo), 'the logo came back changed');

  const second = gzip(64 * 1024);
  await timed('save 60 more versions', async () => {
    for (let base = 1; base <= 60; base += 1) {
      const answer = await save(base, base === 1 ? second : gzip(64 * 1024));
      assert.equal(
        answer.status,
        200,
        `version ${String(base + 1)} answered ${String(answer.status)}`,
      );
    }
  });
  const { versions, used } = await (await office.ask('GET', 'book/versions', { cookie })).json();
  assert.equal(versions[0].version, 61);
  assert.equal(versions.length, 50, 'the last 50 of a day are kept');
  assert.ok(used.books < 50 * 65 * 1024, 'a version that is gone still takes room');

  // What is sent again because its answer was lost is known, also when its version is gone.
  const again = await (await save(1, second)).json();
  assert.equal(again.saved?.version, 2, 'a save sent twice was taken for a new one');
  assert.equal(again.newest.version, 61);
  const goBack = () =>
    office.ask('POST', 'book/restore?version=12', { cookie, headers: { 'x-pb-base': '61' } });
  for (let time = 0; time < 2; time += 1)
    assert.equal((await (await goBack()).json()).saved?.version, 62);
  // The same save twice and another one, all at the same moment: one of the two is kept, once.
  const third = gzip(5 * MB);
  const [one, two, other] = await Promise.all(
    [third, third, gzip(MB)].map(
      async (body) => (await (await save(62, body)).json()).saved?.version,
    ),
  );
  assert.ok(
    one === two && (one === 63) !== (other === 63),
    `saves of the same moment became versions ${[one, two, other].join(', ')}`,
  );
  log(`private store: all checks passed in ${((Date.now() - started) / 1000).toFixed(1)}s`);
} finally {
  await office.stop();
}
