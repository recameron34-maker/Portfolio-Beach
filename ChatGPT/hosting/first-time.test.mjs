// The first time (decision 0043): the owner starts with their own short password and no long key,
// a colleague with a link; both pair an authenticator by scanning one code. Beside each thing that
// opens stands what must not: the password alone opens an empty portal, once, and nothing else.
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { digest, office, pageOf } from './fixtures/office.mjs';
import { readQr } from './fixtures/read-qr.mjs';
import { timeCode } from './team/auth.mjs';

const day = 24 * 3600000;
const clock = (t) => t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
const cookieOf = (answer) => answer.headers.get('set-cookie').split(';')[0];
const start = (at, code) => at.form('/secret/team/app/unlock', { code });
const second = (at, cookie) => at.ask('GET', '/secret/team/verify', { cookie });
/** The page a password leads to, and the sign-in that was begun. */
async function after(at, code) {
  const answer = await start(at, code);
  assert.equal(answer.status, 303, code);
  const cookie = cookieOf(answer);
  return { cookie, page: await (await second(at, cookie)).text() };
}
const digits = (key, steps = 0) => timeCode(key, Math.floor(Date.now() / 30000) + steps);
const enter = (at, cookie, otp) =>
  at.form('/secret/team/verify', { otp, organization: 'Example Capital' }, cookie);
const book = { bytes: new Uint8Array([0x1f, 0x8b, 1, 2, 3]), note: 'A first save' };

test("the owner's own password is enough the first time, and never again by itself", async (t) => {
  clock(t);
  const at = office({ lab: 'Palm7' });
  t.after(at.close);
  const owner = await at.signIn('Palm7');
  const state = await (await at.ask('GET', '/secret/team/state', { cookie: owner.cookie })).json();
  assert.deepEqual(
    [state.id, state.role, state.organization],
    ['owner', 'owner', 'Example Capital'],
  );
  assert.equal((await pageOf(at, owner).save(0, book.bytes, book.note)).saved.version, 1);
  await at.form('/secret/team/logout', {}, owner.cookie);

  // From now on the password leads to the six digits: it shows no key, and opens nothing.
  const { cookie, page } = await after(at, 'Palm7');
  assert.match(page, /Six-digit code/);
  assert.doesNotMatch(page, /setup-key|otpauth:/);
  assert.equal((await at.ask('GET', '/secret/team/state', { cookie })).status, 401);
  assert.equal((await at.ask('GET', '/secret/team/book', { cookie })).status, 401);
  assert.equal((await enter(at, cookie, '000000')).status, 422);
  assert.equal((await enter(at, cookie, await digits(owner.key, 1))).status, 303);

  // The Lab's password ends after a week. The one of the portal stays, with the six digits.
  t.mock.timers.tick(40 * day);
  const later = await at.signIn('Palm7', { seed: owner.key });
  assert.deepEqual((await pageOf(at, later).open()).bytes, book.bytes);
  // The long key is still the owner's, for the day the password or the phone is lost.
  t.mock.timers.tick(60000);
  await at.signIn(at.owner, { seed: owner.key });
});

test('a password that ran out in the Lab is still the one of the owner the first time', async (t) => {
  clock(t);
  const at = office({ lab: 'Palm7' });
  t.after(at.close);
  await at.setLab('Palm7');
  t.mock.timers.tick(10 * day);
  await at.signIn('Palm7');
});

test('who guesses at the password waits longer each time, whether the portal has one or not', async (t) => {
  for (const lab of ['Palm7', undefined]) {
    clock(t);
    const at = office({ lab });
    const guess = async (code) => (await start(at, code)).status;
    const round = [];
    for (let i = 0; i < 5; i += 1) round.push(await guess('Dune' + i));
    assert.deepEqual(round, [401, 401, 401, 401, 429]);
    // The right one does not get in meanwhile either, or the wait would tell a guess was right.
    assert.equal(await guess('Palm7'), 429);
    const paused = await start(at, 'Palm7');
    assert.match(await paused.text(), /Wait 15 minutes/);
    t.mock.timers.tick(16 * 60000);
    assert.equal(await guess('Palm7'), lab ? 303 : 401);
    at.close();
    t.mock.timers.reset();
  }
});

test('wrong passwords from one place pause that place, and only very many pause everybody', async (t) => {
  clock(t);
  const at = office({ lab: 'Palm7' });
  t.after(at.close);
  const from = (address) => async (code) =>
    (
      await at.ask('POST', '/secret/team/app/unlock', {
        headers: {
          'content-type': 'application/x-www-form-urlencoded',
          'cf-connecting-ip': address,
        },
        body: new URLSearchParams({ code }).toString(),
      })
    ).status;
  const stranger = from('203.0.113.7');
  for (let i = 0; i < 5; i += 1) await stranger('Dune' + i);
  assert.equal(await stranger('Palm7'), 429);
  assert.equal(await from('198.51.100.4')('Palm7'), 303);
  // Every address of one network (IPv6) is the same place, however it is written.
  for (let i = 0; i < 5; i += 1) await from('2001:db8::' + (i + 1))('Dune' + i);
  assert.equal(await from('2001:db8:0:0:9:9:9:9')('Palm7'), 429);
  assert.equal(await from('2001:db8:1::1')('Palm7'), 303);
  // 10 wrong ones so far. After 100 in a day nobody's password is looked at until the day is over.
  for (let i = 10; i < 100; i += 1) await from('192.0.2.' + i)('Dune' + i);
  assert.equal(await from('198.51.100.4')('Palm7'), 429);
  assert.equal(await from('198.51.100.4')(at.owner), 303, 'the full key is never paused');
  t.mock.timers.tick(day);
  assert.equal(await from('198.51.100.4')('Palm7'), 303);
  // What is kept of a place is no address, and it is gone after a quiet week.
  assert.doesNotMatch(
    JSON.stringify(at.sqlite.prepare('SELECT * FROM tries').all()),
    /203\.0|2001:/,
  );
  t.mock.timers.tick(8 * day);
  await stranger('Dune');
  assert.equal(at.sqlite.prepare('SELECT count(*) AS n FROM tries').get().n, 2);
});

test('the whole link of an invitation can be pasted where a code is asked for', async (t) => {
  clock(t);
  const at = office();
  t.after(at.close);
  const { cookie } = await at.signIn(at.owner);
  const { code } = await (
    await at.post('invite', { alias: 'Colleague A', role: 'editor' }, cookie)
  ).json();
  const link = 'https://cameroncastle.com/secret/team/join#' + code;
  for (const pasted of [
    link,
    ' ' + link + '\n',
    // As a mail program writes a link it checks first.
    'https://links.example/?url=' + encodeURIComponent(link) + '&data=05%7C02&reserved=0',
  ])
    assert.equal((await start(at, pasted)).status, 303, pasted);
});

test('the owner changes the password with the full key, or does without one', async (t) => {
  clock(t);
  const at = office({ lab: 'Palm7' });
  t.after(at.close);
  await at.signIn('Palm7');
  const change = (code, shortcut) => at.form('/secret/team/shortcut', { code, shortcut });
  assert.equal((await change('Palm7', 'Dune8')).status, 401);
  assert.equal((await change(at.owner, at.owner)).status, 422);
  assert.equal((await change(at.owner, 'x')).status, 422);
  assert.equal((await change(at.owner, 'a longer one, 8')).status, 200);
  assert.equal((await start(at, 'Palm7')).status, 401);
  assert.equal((await start(at, 'a longer one, 8')).status, 303);
  // Without a password only the full key counts: the Lab's does not come back into force.
  assert.equal((await change(at.owner, '')).status, 200);
  assert.equal((await start(at, 'a longer one, 8')).status, 401);
  assert.equal((await start(at, 'Palm7')).status, 401);
  assert.equal((await start(at, at.owner)).status, 303);
});

test('where something is kept already, only the long key pairs an authenticator', async (t) => {
  clock(t);
  /** The owner set the portal up and lost the key: a new one is in force, and nobody is paired. */
  const lost = async (kept) => {
    const at = office({ lab: 'Palm7' });
    t.after(at.close);
    const owner = await at.signIn('Palm7');
    await kept(at, owner);
    const key = randomBytes(32).toString('base64url');
    at.env.PE_ADMIN_DIGEST = digest(key);
    at.env.PE_OWNER_PASSWORD = 'Palm7';
    return { at, key };
  };
  for (const kept of [
    () => undefined,
    (at, owner) => pageOf(at, owner).save(0, book.bytes, book.note),
    (at, owner) => at.post('invite', { alias: 'Colleague A', role: 'editor' }, owner.cookie),
  ]) {
    const { at, key } = await lost(kept);
    const answer = await start(at, 'Palm7');
    assert.equal(answer.status, 200);
    assert.equal(answer.headers.get('set-cookie'), null);
    const page = await answer.text();
    assert.match(page, /Pair your authenticator/);
    assert.match(page, /full key/i);
    assert.doesNotMatch(page, /setup-key|otpauth:/);
    await at.signIn(key);
    // Paired again: from here on the password and the six digits are enough.
    assert.match((await after(at, 'Palm7')).page, /Six-digit code/);
  }
});

test('a password given in the settings of the site starts the portal, and replaces a forgotten one', async (t) => {
  clock(t);
  const at = office();
  t.after(at.close);
  assert.equal((await start(at, 'Palm7')).status, 401);
  at.env.PE_OWNER_PASSWORD = 'three words & 1 number';
  const owner = await at.signIn('three words & 1 number');
  // Taken away again, the portal still knows it.
  delete at.env.PE_OWNER_PASSWORD;
  assert.match((await after(at, 'three words & 1 number')).page, /Six-digit code/);
  at.env.PE_OWNER_PASSWORD = 'Another one 2';
  const { page } = await after(at, 'Another one 2');
  assert.doesNotMatch(page, /setup-key|otpauth:/);
  assert.equal((await start(at, 'three words & 1 number')).status, 401);
  t.mock.timers.tick(60000);
  await at.signIn('Another one 2', { seed: owner.key });
});

test('once the portal has its own password, a new one of the Lab does not open it', async (t) => {
  clock(t);
  const at = office({ lab: 'Palm7' });
  t.after(at.close);
  await at.signIn('Palm7');
  await at.setLab('Dune8');
  assert.equal((await start(at, 'Dune8')).status, 401);
  assert.match((await after(at, 'Palm7')).page, /Six-digit code/);
});

test('a stranger who knows the password cannot keep the owner out who has the long key', async (t) => {
  clock(t);
  const at = office({ lab: 'Palm7' });
  t.after(at.close);
  const { key } = await at.signIn('Palm7');
  const { cookie } = await after(at, 'Palm7');
  const tries = [];
  for (let i = 0; i < 5; i += 1) tries.push((await enter(at, cookie, '000000')).status);
  assert.deepEqual(tries, [422, 422, 422, 422, 429]);
  const paused = await start(at, 'Palm7');
  assert.equal(paused.status, 429);
  assert.match(await paused.text(), /Wait 5 minutes, or use your full key/);
  await at.signIn(at.owner, { seed: key, steps: 1 });
  // The pause of the password is over by itself, and the next one is longer.
  t.mock.timers.tick(5 * 60000);
  const again = await after(at, 'Palm7');
  for (let i = 0; i < 4; i += 1) await enter(at, again.cookie, '000000');
  const longer = await enter(at, again.cookie, '000000');
  assert.equal(longer.headers.get('retry-after'), '600');
  // Wrong digits after the long key are counted for the long key, as before.
  const long = await start(at, at.owner);
  assert.equal(long.status, 303);
  t.mock.timers.tick(10 * 60000);
  await at.signIn('Palm7', { seed: key });
});

test('the page to pair with shows a code to scan, the same key to type, and a way on the phone', async (t) => {
  clock(t);
  const at = office({ lab: 'Palm7' });
  t.after(at.close);
  const { cookie, page } = await after(at, 'Palm7');
  const key = /id="setup-key"[^>]*>([A-Z2-7]{32})</.exec(page)[1];
  const address = `otpauth://totp/Portfolio%20Beach%20PE:Owner?secret=${key}&issuer=Portfolio%20Beach%20PE`;
  assert.equal(readQr(/<svg[^>]*class="qr"[\s\S]*?<\/svg>/.exec(page)[0]), address);
  assert.ok(page.includes(`href="${address.replaceAll('&', '&amp;')}"`));
  // Somebody who has to install the app first has a quarter of an hour.
  assert.match(page, /15 minutes/);
  t.mock.timers.tick(14 * 60000);
  assert.equal((await enter(at, cookie, await digits(key))).status, 303);

  // A colleague's entry in the app carries the colleague's name, whatever letters it has.
  const owner = await at.signIn(at.owner, { seed: key, steps: 1 });
  const { code } = await (
    await at.post('invite', { alias: "Zoë O'Néill", role: 'editor' }, owner.cookie)
  ).json();
  const theirs = (await after(at, code)).page;
  assert.match(
    readQr(/<svg[^>]*class="qr"[\s\S]*?<\/svg>/.exec(theirs)[0]),
    /^otpauth:\/\/totp\/Portfolio%20Beach%20PE:Zo%C3%AB%20O'N%C3%A9ill\?secret=[A-Z2-7]{32}&issuer=/,
  );
});

test('who mistypes the six digits while setting up is not made to wait', async (t) => {
  clock(t);
  const at = office({ lab: 'Palm7' });
  t.after(at.close);
  const { cookie, page } = await after(at, 'Palm7');
  const key = /id="setup-key"[^>]*>([A-Z2-7]{32})</.exec(page)[1];
  // The page shows the key itself: there is nothing to guess at yet.
  for (let i = 0; i < 12; i += 1) assert.equal((await enter(at, cookie, '00000' + i)).status, 422);
  // What else was typed is still there.
  const organization = 'Cedar & Pine (Sample)';
  const form = { otp: '000000', organization };
  const again = await (await at.form('/secret/team/verify', form, cookie)).text();
  assert.match(again, /name="organization" value="Cedar &amp; Pine \(Sample\)"/);
  const odd = { otp: '000000', organization: '"><b>' };
  assert.doesNotMatch(await (await at.form('/secret/team/verify', odd, cookie)).text(), /<b>/);
  const [first, second] = [(await digits(key)).slice(0, 3), (await digits(key)).slice(3)];
  assert.equal((await enter(at, cookie, first + ' ' + second)).status, 303);
});

test('the link of an invitation opens a page that says what to do, signed in or not', async (t) => {
  const at = office();
  t.after(at.close);
  const { cookie } = await at.signIn(at.owner);
  for (const who of [undefined, cookie]) {
    const answer = await at.ask('GET', '/secret/team/join', { cookie: who });
    assert.equal(answer.status, 200);
    assert.equal(answer.headers.get('cache-control'), 'private, no-store');
    const page = await answer.text();
    assert.match(page, /You are invited/);
    assert.match(page, /action="\/secret\/team\/app\/unlock"/);
    // The one script on it is allowed by the page's own rules.
    const nonce = /<script nonce="(\w+)">/.exec(page)[1];
    assert.ok(answer.headers.get('content-security-policy').includes(`'nonce-${nonce}'`));
  }
  assert.equal((await at.ask('POST', '/secret/team/join', { cookie })).status, 404);
});
