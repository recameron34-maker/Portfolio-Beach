// The whole way through the Worker for the full portal (decision 0041): sign in, open the app,
// save and read the book, keep a file, and what each role and each outsider is refused.
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { digest, files, office, pageOf, site } from './fixtures/office.mjs';
import { createHandler } from './routes.mjs';
import { APP_POLICY } from '../../apps/site/src/private/portal-routes.ts';
import { handleRequest } from '../../apps/site/src/worker/handler.ts';
import { RefusedError, SignedOutError } from '../../apps/web/src/private/server.ts';

const book = (words) => gzipSync(words);
/** A made-up picture of one point. */
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);
const save = (at, cookie, base, words) =>
  at.ask('POST', '/secret/team/book', {
    cookie,
    headers: { 'x-pb-base': String(base) },
    body: book(words),
  });

test('the full portal opens after sign-in, and its files and data stay behind it', async (t) => {
  const at = office();
  t.after(at.close);
  const gate = await at.ask('GET', '/secret/team/app/');
  assert.equal(gate.status, 401);
  assert.match(await gate.text(), /action="\/secret\/team\/app\/unlock"/);
  for (const path of [
    '/app/assets/index-abcdefgh.js',
    '/book',
    '/book/state',
    '/book/versions',
    '/logo',
    '/logos',
    '/files/' + 'a'.repeat(64),
  ]) {
    const refused = await at.ask('GET', '/secret/team' + path);
    assert.equal(refused.status, 401, path);
  }
  const { cookie } = await at.signIn(at.owner);
  const page = await at.ask('GET', '/secret/team/app/', { cookie });
  assert.equal(page.status, 200);
  assert.equal(await page.text(), '<title>The app</title>');
  // The app's own policy and no other: a browser obeys two at once, and the one of the pages
  // around the app allows neither the database (WebAssembly) nor a PDF.
  assert.equal(page.headers.get('content-security-policy'), APP_POLICY);
  assert.doesNotMatch(APP_POLICY, /https?:/);
  assert.equal(page.headers.get('cache-control'), 'private, no-store');
  assert.match(page.headers.get('x-robots-tag'), /noindex/);
  const script = await at.ask('GET', '/secret/team/app/assets/index-abcdefgh.js', { cookie });
  assert.equal(await script.text(), 'app()');
  assert.equal(script.headers.get('content-security-policy'), APP_POLICY);
  assert.equal(script.headers.get('cache-control'), 'private, max-age=31536000, immutable');
  assert.equal((await at.ask('GET', '/secret/team/app/other.js', { cookie })).status, 404);

  // Signing out ends it for the page, the files and the data at once.
  const out = await at.form('/secret/team/logout', {}, cookie);
  assert.equal(out.headers.get('location'), '/secret/team/app/');
  assert.equal((await at.ask('GET', '/secret/team/app/', { cookie })).status, 401);
  assert.equal((await at.ask('GET', '/secret/team/book', { cookie })).status, 401);
});

test('who takes too long over the second step is told that, not that their code may be revoked', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  const at = office();
  t.after(at.close);
  // A quarter of an hour to set up an authenticator, five minutes to look at it.
  for (const minutes of [15, 5]) {
    if (minutes === 5) await at.signIn(at.owner);
    const first = await at.form('/secret/team/app/unlock', { code: at.owner });
    const cookie = first.headers.get('set-cookie').split(';')[0];
    t.mock.timers.tick(minutes * 60000);
    for (const late of [
      await at.form('/secret/team/verify', { otp: '123456' }, cookie),
      // A browser has forgotten the cookie by then.
      await at.form('/secret/team/verify', { otp: '123456' }),
      await at.ask('GET', '/secret/team/verify', { cookie }),
    ]) {
      assert.equal(late.status, 401);
      const page = await late.text();
      assert.match(page, /can no longer be finished: it took too long, you began another one/);
      assert.doesNotMatch(page, /expired or been removed/);
      assert.match(page, /action="\/secret\/team\/app\/unlock"/);
    }
  }
});

test('a setup key stays while a sign-in runs, and who has to start again is told that it is a new one', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  const at = office();
  t.after(at.close);
  const start = async () => {
    const first = await at.form('/secret/team/app/unlock', { code: at.owner });
    return first.headers.get('set-cookie').split(';')[0];
  };
  const setup = async (cookie) => (await at.ask('GET', '/secret/team/verify', { cookie })).text();
  const keyIn = (page) => page.match(/id="setup-key"[^>]*>([A-Z2-7]+)</)[1];
  const cookie = await start();
  const key = keyIn(await setup(cookie));
  // After a mistyped code, and when a phone loads the page again, the entry just made is the one.
  const mistyped = await at.form(
    '/secret/team/verify',
    { otp: '12345', organization: 'Example Capital' },
    cookie,
  );
  assert.equal(mistyped.status, 422);
  assert.equal(keyIn(await mistyped.text()), key);
  assert.equal(keyIn(await setup(cookie)), key);
  // Installing the app took longer than the quarter of an hour there is.
  t.mock.timers.tick(16 * 60000);
  const page = await setup(await start());
  assert.notEqual(keyIn(page), key);
  assert.match(page, /had to start again, the code is a new one: remove the entry you made before/);
});

test('whoever has a code of the team does not get past the six digits by trying', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  const at = office();
  t.after(at.close);
  const { key } = await at.signIn(at.owner);
  /** Types wrong codes until there is a pause, and answers with the page that says so. */
  const untilPaused = async () => {
    const first = await at.form('/secret/team/app/unlock', { code: at.owner });
    const cookie = first.headers.get('set-cookie').split(';')[0];
    for (let guesses = 1; ; guesses += 1) {
      const answer = await at.form('/secret/team/verify', { otp: 'wrong' }, cookie);
      if (answer.status === 422) continue;
      assert.equal(answer.status, 429);
      const wait = Number(answer.headers.get('retry-after')) || 300;
      return { guesses, wait, page: await answer.text() };
    }
  };
  // Each guess has three chances in a million: the code of now, the one before and the one after.
  const end = Date.now() + 30 * 24 * 3600000;
  const pauses = [];
  let guesses = 0;
  while (Date.now() < end && guesses < 2000) {
    const paused = await untilPaused();
    guesses += paused.guesses;
    pauses.push(paused);
    t.mock.timers.tick(paused.wait * 1000);
  }
  assert.ok(guesses < 200, `${guesses} guesses in ${pauses.length} rounds`);
  // Someone who mistyped waits a few minutes, and is told how many.
  assert.deepEqual(
    pauses.slice(0, 6).map(({ wait }) => wait / 60),
    [5, 10, 20, 40, 80, 160],
  );
  assert.equal(Math.max(...pauses.map(({ wait }) => wait)), 24 * 3600);
  assert.match(pauses[0].page, /Wait 5 minutes/);
  assert.match(pauses[5].page, /Wait 3 hours/);
  // The right code still opens the portal, and after it the count begins anew.
  await at.signIn(at.owner, { seed: key });
  const again = await untilPaused();
  assert.deepEqual([again.guesses, again.wait], [5, 300]);
  t.mock.timers.tick(4 * 60000);
  const early = await at.form('/secret/team/app/unlock', { code: at.owner });
  assert.equal(early.status, 429);
  assert.equal(early.headers.get('retry-after'), '60');
  assert.match(await early.text(), /Wait 1 minute[^s]/);
});

test('wrong passwords pause the password only, and the page says that the full key works', async (t) => {
  const at = office();
  t.after(at.close);
  await at.signIn(at.owner);
  const set = await at.form('/secret/team/shortcut', { shortcut: 'A7', code: at.owner });
  assert.equal(set.status, 200);
  // Anybody can do this on the sign-in page.
  let answer;
  for (let guess = 0; guess < 5; guess += 1)
    answer = await at.form('/secret/team/app/unlock', { code: 'B' + guess });
  assert.equal(answer.status, 429);
  assert.equal(answer.headers.get('retry-after'), '900');
  assert.match(await answer.text(), /Wait 15 minutes, or use your full key/);
  assert.equal((await at.form('/secret/team/app/unlock', { code: 'A7' })).status, 429);
  assert.equal((await at.form('/secret/team/app/unlock', { code: at.owner })).status, 303);
});

test('while the store does not answer, signing out still clears the browser', async (t) => {
  const at = office();
  t.after(at.close);
  const { cookie } = await at.signIn(at.owner);
  at.line.down = true;
  // On a shared computer the next person would open the portal as this one.
  const out = await at.form('/secret/team/logout', {}, cookie);
  assert.equal(out.status, 303);
  assert.match(out.headers.get('set-cookie'), /^__Secure-pb_pe_office=; .*; Max-Age=0$/);
  // Nobody is told to sign in when that would not help.
  const page = await at.ask('GET', '/secret/team/app/', { cookie });
  assert.equal(page.status, 503);
  assert.match(await page.text(), /does not answer just now/);
});

test('the site outside the private area has no page at the app folder, however it is asked for', async (t) => {
  const at = office();
  t.after(at.close);
  for (const path of [
    '/pb-private/',
    '/pb-private/index.html',
    '/PB-private/assets/index-abcdefgh.js',
    '/%70b-private/index.html',
    '/pb%2Dprivate/',
  ])
    assert.equal(await (await at.ask('GET', path)).text(), 'the public site');
  assert.deepEqual(new Set(at.outside), new Set(['/no-such-page']));
  await at.ask('GET', '/demo/index.html');
  assert.equal(at.outside.at(-1), '/demo/index.html');
});

test('over plain http the app folder is sent on to https like every other address', async () => {
  // Sent anywhere else, it would tell an outsider that this name is a special one.
  const handle = createHandler(handleRequest, files);
  for (const path of ['/pb-private/', '/%70b-private/x.js', '/no/such/page', '/secret/team/app/']) {
    const answer = await handle(new Request('http://cameroncastle.com' + path), {});
    assert.equal(answer.status, 301);
    assert.equal(answer.headers.get('location'), site + path);
  }
});

test('the book is saved, read back and refused when someone saved in between', async (t) => {
  const at = office();
  t.after(at.close);
  const { cookie } = await at.signIn(at.owner);
  const state = async (who) =>
    (await at.ask('GET', '/secret/team/book/state', { cookie: who })).json();
  const { remaining, ...opened } = await state(cookie);
  assert.ok(remaining > 7 * 3600000 && remaining <= 8 * 3600000);
  assert.deepEqual(opened, {
    seat: { id: 'owner', name: 'Owner', role: 'owner' },
    organization: 'Example Capital',
    book: null,
    logo: null,
    logos: 0,
  });
  assert.equal((await at.ask('GET', '/secret/team/book', { cookie })).status, 204);
  assert.equal((await save(at, cookie, 0, 'first')).status, 200);
  assert.equal((await save(at, cookie, 0, 'not from the newest')).status, 409);
  const back = await at.ask('GET', '/secret/team/book', { cookie });
  assert.equal(JSON.parse(decodeURIComponent(back.headers.get('x-pb-book'))).version, 1);
  assert.deepEqual(Buffer.from(await back.arrayBuffer()), book('first'));

  // Another site's page cannot save, whatever cookie the browser would send.
  const elsewhere = await at.ask('POST', '/secret/team/book', {
    cookie,
    headers: { origin: 'https://other.example', 'x-pb-base': '1' },
    body: book('forged'),
  });
  assert.equal(elsewhere.status, 403);

  // The owner's name goes on what they save from then on.
  assert.equal((await at.post('rename', { alias: 'Sam Example' }, cookie)).status, 200);
  await save(at, cookie, 1, 'second');
  const { versions } = await (await at.ask('GET', '/secret/team/book/versions', { cookie })).json();
  assert.deepEqual(
    versions.map(({ version, by }) => [version, by]),
    [
      [2, 'Sam Example'],
      [1, 'Owner'],
    ],
  );
  const restored = await at.ask('POST', '/secret/team/book/restore?version=1', {
    cookie,
    headers: { 'x-pb-base': '2' },
  });
  assert.equal((await restored.json()).saved.version, 3);
});

test('signing in again from a second tab carries the first one on and ends the older sign-in', async (t) => {
  const at = office();
  t.after(at.close);
  const first = await at.signIn(at.owner);
  await save(at, first.cookie, 0, 'first');
  const gate = await at.ask('GET', '/secret/team/again');
  assert.equal(gate.status, 401);
  assert.match(await gate.text(), /action="\/secret\/team\/again\/unlock"/);
  const second = await at.signIn(at.owner, { door: '/again', steps: 1, seed: first.key });
  const page = await at.ask('GET', '/secret/team/again', { cookie: second.cookie });
  assert.match(await page.text(), /You are signed in again/);
  // The browser holds one sign-in for every tab: the new one saves, the replaced one does not.
  assert.equal((await save(at, second.cookie, 1, 'second')).status, 200);
  assert.equal((await save(at, first.cookie, 2, 'with the old sign-in')).status, 401);
});

test('the page and the store understand each other, from opening to signing out', async (t) => {
  const at = office();
  t.after(at.close);
  const owner = pageOf(at, await at.signIn(at.owner));
  const state = await owner.state();
  assert.equal(state.organization, 'Example Capital');
  assert.equal(state.seat.role, 'owner');
  assert.equal(state.book, null);
  assert.equal(await owner.open(), null);

  const first = await owner.save(0, new Uint8Array(book('first')), 'Société, 3 rows');
  assert.equal(first.saved.version, 1);
  assert.equal(first.saved.note, 'Société, 3 rows');
  const opened = await owner.open();
  assert.deepEqual(opened.book, first.saved);
  assert.deepEqual(opened.bytes, new Uint8Array(book('first')));

  // Another person saves; the owner's page hears about it and goes on from there.
  const { code } = await owner.invite('Robin Sample', 'editor');
  const robin = pageOf(at, await at.signIn(code));
  assert.equal((await robin.save(1, new Uint8Array(book('second')), '')).saved.version, 2);
  const late = await owner.save(1, new Uint8Array(book('late')), '');
  assert.equal(late.saved, null);
  assert.equal(late.newest.by, 'Robin Sample');
  assert.equal((await owner.restore(1, 2)).saved.version, 3);
  const { versions, used, room } = await owner.versions();
  assert.deepEqual(
    versions.map((version) => version.version),
    [3, 2, 1],
  );
  assert.ok(used.books > 0 && used.books < room.books);
  assert.deepEqual((await owner.open(2)).bytes, new Uint8Array(book('second')));

  // The firm's logo, which the owner gives: the colleague's page hears of it the next time it asks.
  assert.equal((await robin.state()).logo, null);
  const logo = await owner.changeLogo(new Blob([PNG]));
  assert.deepEqual([logo.by, logo.bytes], ['Owner', PNG.length]);
  assert.deepEqual((await robin.state()).logo, logo);
  await assert.rejects(robin.changeLogo(null), {
    message: 'Only the owner can change the logo.',
  });
  await assert.rejects(owner.changeLogo(new Blob(['<svg/>'])), RefusedError);
  assert.equal(await owner.changeLogo(null), null);
  assert.equal((await robin.state()).logo, null);

  const [seat] = await owner.members();
  assert.deepEqual([seat.alias, seat.role, seat.enrolled], ['Robin Sample', 'editor', 1]);
  await owner.extend(seat.id);
  await owner.rename('Alex Example');
  assert.equal((await owner.state()).seat.name, 'Alex Example');
  assert.ok((await owner.activity()).some((event) => event.action === 'Access extended'));
  await assert.rejects(robin.members(), RefusedError);
  await assert.rejects(robin.restore(1, 3), RefusedError);
  await assert.rejects(owner.invite('Robin Sample', 'reader'), {
    message:
      'Someone on the team already has this name. Choose another, or remove their access first.',
  });
  await owner.revoke(seat.id);
  await assert.rejects(robin.state(), SignedOutError);
  await owner.signOut();
  await assert.rejects(owner.state(), SignedOutError);
});

test('a page saves as the person who opened it, or not at all', async (t) => {
  const at = office();
  t.after(at.close);
  const browser = await at.signIn(at.owner);
  const page = pageOf(at, browser);
  await page.state();
  const { code } = await page.invite('Robin Sample', 'editor');
  assert.equal((await page.save(0, new Uint8Array(book('first')), '')).saved.by, 'Owner');
  // The owner tries the new code in a second tab: a browser holds one sign-in for all of them.
  browser.cookie = (await at.signIn(code)).cookie;
  await assert.rejects(page.save(1, new Uint8Array(book('second')), ''), SignedOutError);
  await assert.rejects(page.restore(1, 1), SignedOutError);
  // Nor is a paper kept or shown for it: the engine says whose page it works for, as the page does.
  const paper = Buffer.from('%PDF-1.7 made up');
  const address = '/secret/team/files/' + digest(paper);
  const send = (method, seat, body) =>
    at.ask(method, address, { cookie: browser.cookie, headers: { 'x-pb-seat': seat }, body });
  const { id } = (await page.state()).seat;
  for (const [seat, status] of [
    ['owner', 401],
    [id, 200],
  ]) {
    assert.equal((await send('PUT', seat, paper)).status, status, `PUT for ${seat}`);
    assert.equal((await send('GET', seat)).status, status, `GET for ${seat}`);
  }
  // The page can still ask who is signed in now, and that person's own page saves.
  const now = await page.state();
  assert.deepEqual([now.seat.name, now.book.version], ['Robin Sample', 1]);
  const robin = pageOf(at, browser);
  await robin.state();
  assert.equal((await robin.save(1, new Uint8Array(book('second')), '')).saved.by, 'Robin Sample');
});

test('what arrives after its sign-in ended is not kept', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  const at = office();
  t.after(at.close);
  let owner = await at.signIn(at.owner);
  await save(at, owner.cookie, 0, 'first');
  /** The owner signs in again, half a minute later: an authenticator's code works once. */
  const signInAgain = async () => {
    t.mock.timers.tick(30000);
    owner = await at.signIn(at.owner, { seed: owner.key });
  };
  /** A body of which half has arrived when `meanwhile` happens. */
  const slowly = (bytes, meanwhile) => {
    const middle = bytes.length / 2;
    const halves = [bytes.subarray(0, middle), bytes.subarray(middle)];
    return new ReadableStream({
      async pull(controller) {
        if (halves.length === 1) await meanwhile();
        controller.enqueue(new Uint8Array(halves.shift()));
        if (halves.length === 0) controller.close();
      },
    });
  };
  /** Each answers who sends, and what ends their sign-in. */
  const ways = {
    removed: async () => {
      const invited = { alias: 'Alex Example', role: 'editor' };
      const { code } = await (await at.post('invite', invited, owner.cookie)).json();
      const { cookie } = await at.signIn(code);
      const { members } = await (
        await at.ask('GET', '/secret/team/members', { cookie: owner.cookie })
      ).json();
      return [cookie, () => at.post('revoke', { id: members[0].id }, owner.cookie)];
    },
    'signed in elsewhere': () => [owner.cookie, signInAgain],
    'run out': () => [owner.cookie, () => t.mock.timers.tick(8 * 3600000)],
  };
  const pdf = randomBytes(5000);
  const address = '/secret/team/files/' + digest(pdf);
  for (const [way, someone] of Object.entries(ways))
    for (const [method, path, bytes] of [
      ['POST', '/secret/team/book', book('second')],
      ['PUT', address, pdf],
    ]) {
      const [cookie, meanwhile] = await someone();
      const answer = await at.ask(method, path, {
        cookie,
        headers: { 'x-pb-base': '1' },
        body: slowly(bytes, meanwhile),
      });
      assert.equal(answer.status, 401, `${method}, ${way}`);
      await signInAgain();
    }
  const { cookie } = owner;
  assert.equal(
    (await (await at.ask('GET', '/secret/team/book/state', { cookie })).json()).book.version,
    1,
  );
  assert.equal((await at.ask('GET', address, { cookie })).status, 404);
});

test('each role reads or saves as its access says, and access can be extended and removed', async (t) => {
  const at = office();
  t.after(at.close);
  const { cookie: owner } = await at.signIn(at.owner);
  await save(at, owner, 0, 'first');
  const invite = async (alias, role) =>
    (await (await at.post('invite', { alias, role }, owner)).json()).code;
  const editor = await at.signIn(await invite('Alex Example', 'editor'));
  const reader = await at.signIn(await invite('Kim Reader', 'reader'));

  assert.equal((await save(at, editor.cookie, 1, 'from the editor')).status, 200);
  assert.equal((await save(at, reader.cookie, 2, 'from the reader')).status, 403);
  const read = await at.ask('GET', '/secret/team/book', { cookie: reader.cookie });
  assert.deepEqual(Buffer.from(await read.arrayBuffer()), book('from the editor'));
  const restore = (cookie) =>
    at.ask('POST', '/secret/team/book/restore?version=1', {
      cookie,
      headers: { 'x-pb-base': '2' },
    });
  assert.equal((await restore(editor.cookie)).status, 403);

  const pdf = Buffer.concat([Buffer.from('%PDF-1.7 '), randomBytes(1_200_000)]);
  const address = '/secret/team/files/' + digest(pdf);
  const put = (cookie, headers = {}) => at.ask('PUT', address, { cookie, headers, body: pdf });
  assert.equal((await put(reader.cookie)).status, 403);
  assert.equal((await put(editor.cookie, { origin: 'https://other.example' })).status, 403);
  assert.equal((await put(editor.cookie)).status, 200);
  const file = await at.ask('GET', address, { cookie: reader.cookie });
  assert.equal(digest(Buffer.from(await file.arrayBuffer())), digest(pdf));
  // PUT is for a file and nothing else.
  assert.equal(
    (await at.ask('PUT', '/secret/team/book', { cookie: owner, body: pdf })).status,
    405,
  );

  const { members } = await (await at.ask('GET', '/secret/team/members', { cookie: owner })).json();
  const { id, expires } = members.find(({ alias }) => alias === 'Alex Example');
  assert.equal((await at.post('extend', { id }, editor.cookie)).status, 403);
  assert.ok((await (await at.post('extend', { id }, owner)).json()).expires >= expires);
  assert.equal((await at.post('extend', { id: 'owner' }, owner)).status, 403);
  assert.equal((await at.post('revoke', { id }, owner)).status, 200);
  assert.equal((await save(at, editor.cookie, 2, 'after removal')).status, 401);
  assert.equal((await at.post('extend', { id }, owner)).status, 404);
});

test('every address answers each person as their access says, and nobody else at all', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  const at = office();
  t.after(at.close);
  const { cookie: replaced, key } = await at.signIn(at.owner);
  // An authenticator's code works once: the next sign-in is half a minute later.
  t.mock.timers.tick(30000);
  const { cookie: admin } = await at.signIn(at.owner, { seed: key });
  const invite = async (alias, role = 'editor') =>
    (await (await at.post('invite', { alias, role }, admin)).json()).code;
  const { cookie: removed } = await at.signIn(await invite('Re Moved'));
  const { members } = await (await at.ask('GET', '/secret/team/members', { cookie: admin })).json();
  assert.equal((await at.post('revoke', { id: members[0].id }, admin)).status, 200);
  const first = await at.form('/secret/team/app/unlock', { code: await invite('Half Way') });
  const outsiders = {
    nobody: undefined,
    'a made-up sign-in': '__Secure-pb_pe_office=' + 'A'.repeat(43),
    'before the second step': first.headers.get('set-cookie').split(';')[0],
    replaced,
    removed,
  };
  const people = [];
  for (const role of ['reader', 'reviewer', 'editor'])
    people.push((await at.signIn(await invite('A ' + role, role))).cookie);
  people.push(admin);

  const pdf = Buffer.from('%PDF-1.7 made up');
  const file = '/files/' + digest(pdf);
  assert.equal((await save(at, admin, 0, 'first')).status, 200);
  await at.ask('PUT', '/secret/team' + file, { cookie: admin, body: pdf });
  const logo = { cookie: admin, body: PNG };
  assert.equal((await at.ask('POST', '/secret/team/logo', logo)).status, 200);
  const everyone = [200, 200, 200, 200];
  const changing = [403, 200, 200, 200];
  /** What a reader, a reviewer, an editor and the owner are answered. */
  const table = [
    ['GET', '/app/', everyone],
    ['HEAD', '/app/', everyone],
    ['GET', '/app/assets/index-abcdefgh.js', everyone],
    ['GET', '/again', everyone],
    ['GET', '/book/state', everyone],
    ['GET', '/book', everyone],
    ['GET', '/book?version=1', changing],
    ['GET', '/book/versions', changing],
    ['POST', '/book', [403, 409, 409, 409]],
    ['POST', '/book/restore?version=1', [403, 403, 403, 409]],
    ['GET', file, everyone],
    ['PUT', file, changing],
    ['GET', '/logo', everyone],
    ['POST', '/logo', [403, 403, 403, 422]],
    ['POST', '/logo/remove', [403, 403, 403, 200]],
    ['GET', '/logos', everyone],
    ['POST', '/logos/pieces', [422, 422, 422, 422]],
    ['POST', '/logos/picks', [403, 422, 422, 422]],
    ['POST', '/logos/library', [403, 422, 422, 422]],
    ['GET', '/state', everyone],
    ['GET', '/published', everyone],
    ['GET', '/pulse', everyone],
    ['GET', '/activity', changing],
    ['GET', '/members', [403, 403, 403, 200]],
    ['GET', '/names', everyone],
    ['POST', '/invite', [403, 403, 403, 422]],
    ['POST', '/rename', [403, 403, 403, 422]],
    ['POST', '/revoke', [403, 403, 403, 404]],
    ['POST', '/extend', [403, 403, 403, 403]],
  ];
  const kept = { 'cache-control': 'private, max-age=31536000, immutable' };
  const ask = async (method, path, cookie, headers = {}) => {
    const data = path.startsWith('/book') ? book('from another version') : '{}';
    const answer = await at.ask(method, '/secret/team' + path, {
      cookie,
      headers: { 'content-type': 'application/json', 'x-pb-base': '7', ...headers },
      body: { POST: data, PUT: pdf }[method],
    });
    for (const [name, value] of Object.entries({
      'cache-control': 'private, no-store',
      'x-robots-tag': 'noindex, nofollow, noarchive',
      'referrer-policy': 'same-origin',
      'x-content-type-options': 'nosniff',
      'x-frame-options': 'DENY',
      'strict-transport-security': 'max-age=15552000',
      ...(answer.status === 200 && path.startsWith('/app/assets/') ? kept : {}),
    }))
      assert.equal(answer.headers.get(name), value, `${name} of ${method} ${path}`);
    assert.match(answer.headers.get('content-security-policy'), /^default-src 'none'; [^,]*$/);
    return answer.status;
  };
  for (const [method, path, answers] of table) {
    for (const [who, cookie] of Object.entries(outsiders))
      assert.equal(await ask(method, path, cookie), 401, `${method} ${path}, ${who}`);
    assert.deepEqual(
      await Promise.all(people.map((cookie) => ask(method, path, cookie))),
      answers,
      `${method} ${path}`,
    );
    // Not from another site's page, and not with a method that is not one of these.
    if (method === 'POST' || method === 'PUT')
      assert.equal(await ask(method, path, admin, { origin: 'https://other.example' }), 403);
    for (const other of ['DELETE', 'PATCH', 'OPTIONS'])
      assert.equal(await ask(other, path, admin), 405);
  }
  // Eight hours later all of them are outsiders.
  t.mock.timers.tick(8 * 3600000);
  for (const [method, path] of table)
    for (const cookie of people) assert.equal(await ask(method, path, cookie), 401);
});

test('access ends after its thirty days, a sign-in with it, and can be given back', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  const at = office();
  t.after(at.close);
  const { cookie, key: ownerKey } = await at.signIn(at.owner);
  const invited = { alias: 'Alex Example', role: 'editor' };
  const { code } = await (await at.post('invite', invited, cookie)).json();
  const hour = 3600000;
  t.mock.timers.tick(30 * 24 * hour - hour);
  const alex = await at.signIn(code);
  const page = pageOf(at, alex);
  assert.ok((await page.state()).remaining <= hour);
  t.mock.timers.tick(hour);
  await assert.rejects(page.state(), SignedOutError);
  assert.equal((await at.form('/secret/team/app/unlock', { code })).status, 401);

  // The owner sees that it ended and extends it: the same code and authenticator work again.
  const owner = pageOf(at, await at.signIn(at.owner, { seed: ownerKey }));
  const [seat] = await owner.members();
  assert.ok(seat.expires <= Date.now());
  await owner.extend(seat.id);
  alex.cookie = (await at.signIn(code, { seed: alex.key })).cookie;
  assert.equal((await page.state()).seat.id, seat.id);
});

test('people and the firm go by the names they have', async (t) => {
  const at = office();
  t.after(at.close);
  const { cookie } = await at.signIn(at.owner, { organization: 'Example Capital, L.P. (Europe)' });
  const state = await (await at.ask('GET', '/secret/team/book/state', { cookie })).json();
  assert.equal(state.organization, 'Example Capital, L.P. (Europe)');
  // The second apostrophe is the one a phone types.
  for (const alias of ["Pat O'Sample", 'Kim O’Sample', 'Zoë Example-Trial', 'प्रिया Example'])
    assert.equal((await at.post('invite', { alias, role: 'reader' }, cookie)).status, 200, alias);
  assert.equal((await at.post('rename', { alias: 'Sam D’Example' }, cookie)).status, 200);
  for (const operation of ['invite', 'rename'])
    for (const alias of ['pat@site.example', '<b>Pat</b>', 'a'.repeat(41), ' ', 7]) {
      const refused = await at.post(operation, { alias, role: 'reader' }, cookie);
      assert.equal(refused.status, 422, `${operation} ${alias}`);
      assert.match((await refused.json()).error, /40 letters.*apostrophes/);
    }
});

test('everybody on the team knows the others by name, and nothing more of them', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  const at = office();
  t.after(at.close);
  const signedIn = await at.signIn(at.owner);
  const owner = pageOf(at, signedIn);
  // The owner's own name is among them from the first sign-in on.
  assert.deepEqual(await owner.names(), [{ id: 'owner', name: 'Owner' }]);
  await owner.rename('Alex Example');
  const { code } = await owner.invite('Robin Sample', 'editor');
  // Kim never signs in. Lee does, and has the least access there is.
  await owner.invite('Kim Trial', 'reviewer');
  const lee = pageOf(at, await at.signIn((await owner.invite('Lee Trial', 'reader')).code));
  const ids = new Map((await owner.members()).map(({ alias, id }) => [alias, id]));
  const team = [
    { id: 'owner', name: 'Alex Example' },
    { id: ids.get('Kim Trial'), name: 'Kim Trial' },
    { id: ids.get('Lee Trial'), name: 'Lee Trial' },
    { id: ids.get('Robin Sample'), name: 'Robin Sample' },
  ];
  assert.deepEqual(await lee.names(), team);
  // As it is sent: no role, no end of an access, no word on an authenticator, nothing of a code.
  const sent = await at.ask('GET', '/secret/team/names', { cookie: signedIn.cookie });
  assert.deepEqual(await sent.json(), { names: team });

  // An access that has run out is still a place on the team, until the owner takes it away.
  t.mock.timers.tick(31 * 24 * 3600000);
  const later = pageOf(at, await at.signIn(at.owner, { seed: signedIn.key }));
  assert.deepEqual(await later.names(), team);
  await later.revoke(ids.get('Kim Trial'));
  assert.deepEqual(
    (await later.names()).map(({ name }) => name),
    ['Alex Example', 'Lee Trial', 'Robin Sample'],
  );
  assert.equal((await at.form('/secret/team/app/unlock', { code })).status, 401);
});

test('the site keeps asking the Worker first, or the app files would be served without a sign-in', () => {
  const settings = readFileSync(new URL('../../wrangler.toml', import.meta.url), 'utf8');
  assert.match(settings, /^run_worker_first = true$/m);
  assert.match(settings, /^binding = "ASSETS"$/m);
  assert.match(settings, /class_name = "TeamBook"/);
});
