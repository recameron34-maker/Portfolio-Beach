// Checks the private store in Cloudflare's own runtime: that a book and a file of real size go in
// and come out byte for byte, that old versions are thinned out, and that the limits answer in
// words. The rules themselves are tested in apps/site/src/private and ChatGPT/hosting; this is
// about what only the runtime can say (row sizes, streamed bodies, memory, time).
//   node scripts/check-private-store.mjs
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { startPrivateWorker } from './lib/private-worker.mjs';

const MB = 1024 * 1024;
const started = Date.now();
const log = (line) => process.stdout.write(`${line}\n`);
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
  const back = await timed('open it', async () =>
    Buffer.from(await (await office.ask('GET', 'book', { cookie })).arrayBuffer()),
  );
  assert.ok(back.equals(large), 'the book came back changed');
  const over = await save(1, gzip(41 * MB));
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

  await timed('save 60 more versions', async () => {
    for (let base = 1; base <= 60; base += 1) {
      const answer = await save(base, gzip(64 * 1024));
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
  log(`private store: all checks passed in ${((Date.now() - started) / 1000).toFixed(1)}s`);
} finally {
  await office.stop();
}
