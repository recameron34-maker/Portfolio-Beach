// The first time (decision 0043): the owner starts with their own password and no long key,
// a colleague with a link; both pair an authenticator by scanning one code. Beside each thing that
// opens stands what must not: the password alone opens an empty portal, once, and nothing else.
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { digest, office, pageOf } from './fixtures/office.mjs';
import { readQr } from './fixtures/read-qr.mjs';
import { verifyGate } from './pages.mjs';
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

test('the page to sign in is as large and as strong as the portal behind it', async (t) => {
  const text = (name) => readFileSync(new URL(name, import.meta.url), 'utf8');
  const palette = JSON.parse(text('../../config/brand.json')).colors;
  const at = office({ look: { styles: text('ledger.txt'), palette } });
  t.after(at.close);
  const page = await (await at.ask('GET', '/secret/team/app/')).text();
  assert.ok(page.includes('font: 0.9375rem/1.4423rem var(--ui-font)'), 'the words are small');
  assert.ok(!/font(?:-size)?: \d+px/.test(page), 'a word keeps a size of its own');
  assert.ok(
    page.includes(`--muted:color-mix(in srgb, ${palette.ui.muted} 84%, black)`),
    'thin notes',
  );
  assert.ok(page.includes('@media (max-width: 759px)'), 'the width of a phone grew too');
  // The Lab's own pages stay as they are drawn.
  const lab = await (await at.ask('GET', '/secret')).text();
  assert.ok(lab.includes('font: 13px/20px var(--ui-font)'), 'the Lab changed');
});

test('the page to sign in stands in the look the portal behind it comes in', async (t) => {
  const text = (name) => readFileSync(new URL(name, import.meta.url), 'utf8');
  const { colors, looks } = JSON.parse(text('../../config/brand.json'));
  const { bg, card } = looks[0].colors.ui;
  const at = office({
    look: { styles: text('ledger.txt'), palette: colors, ground: { bg, card } },
  });
  t.after(at.close);
  const page = await (await at.ask('GET', '/secret/team/app/')).text();
  assert.ok(page.includes(`;--bg:${bg};`) && page.includes(`;--card:${card};`), 'another ground');
  assert.match(page, /<div class="gate sheet">/);
  const lab = await (await at.ask('GET', '/secret')).text();
  assert.ok(lab.includes(`;--bg:${colors.ui.bg};`), 'the Lab changed');
  assert.doesNotMatch(lab, /<div class="gate sheet">/);
  // The Worker hands it over, or the test above says nothing about the live page.
  assert.match(text('worker.mjs'), /ground: brand\.looks\[0\]\.colors\.ui,/);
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
  const by = (address) => async (code) => (await from(at, address, code)).status;
  const stranger = by('203.0.113.7');
  for (let i = 0; i < 5; i += 1) await stranger('Dune' + i);
  assert.equal(await stranger('Palm7'), 429);
  assert.equal(await by('198.51.100.4')('Palm7'), 303);
  // Every address of one network (IPv6) is the same place, however it is written.
  for (let i = 0; i < 5; i += 1) await by('2001:db8::' + (i + 1))('Dune' + i);
  assert.equal(await by('2001:db8:0:0:9:9:9:9')('Palm7'), 429);
  assert.equal(await by('2001:db8:1::1')('Palm7'), 303);
  // 10 wrong ones so far. After 100 in a day nobody's password is looked at until the day is over.
  for (let i = 10; i < 100; i += 1) await by('192.0.2.' + i)('Dune' + i);
  assert.equal(await by('198.51.100.4')('Palm7'), 429);
  assert.equal(await by('198.51.100.4')(at.owner), 303, 'the full key is never paused');
  t.mock.timers.tick(day);
  assert.equal(await by('198.51.100.4')('Palm7'), 303);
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
    // As it arrives from a mail that broke it over two lines, quoted or not.
    ...['\n', ' ', '\r\n> '].map((gap) => link.slice(0, 74) + gap + link.slice(74)),
  ])
    assert.equal((await start(at, pasted)).status, 303, pasted);
  // Half a link is no code, and a password with a blank in it stays what it is.
  assert.equal((await start(at, link.slice(0, 74))).status, 401);
  at.env.PE_OWNER_PASSWORD = 'two words > 1';
  assert.equal((await start(at, 'two words > 1')).status, 303);
});

test('a password nobody knows here leads to the ways the owner has', async (t) => {
  const at = office();
  t.after(at.close);
  const answer = await start(at, 'Palm7');
  assert.equal(answer.status, 401);
  const page = await answer.text();
  assert.match(page, /full key/);
  assert.match(page, /settings of the site/);
});

test('while the settings of the site hold the password, it is changed there', async (t) => {
  clock(t);
  const at = office();
  t.after(at.close);
  at.env.PE_OWNER_PASSWORD = 'Palm7';
  await at.signIn('Palm7');
  const change = (shortcut) => at.form('/secret/team/shortcut', { code: at.owner, shortcut });
  for (const wish of ['Dune8', '']) {
    const refused = await change(wish);
    assert.equal(refused.status, 409, wish);
    assert.match((await refused.json()).error, /PE_OWNER_PASSWORD/);
  }
  assert.equal((await start(at, 'Palm7')).status, 303);
  delete at.env.PE_OWNER_PASSWORD;
  assert.equal((await change('Dune8')).status, 200);
  assert.equal((await start(at, 'Dune8')).status, 303);
  assert.equal((await start(at, 'Palm7')).status, 401);
});

test('who is asked for digits without ever having paired learns that somebody was first', async (t) => {
  clock(t);
  const at = office({ lab: 'Palm7' });
  t.after(at.close);
  await at.signIn('Palm7');
  const { page } = await after(at, 'Palm7');
  // Also somebody who had scanned a code and was overtaken: their app does show digits.
  assert.match(
    page,
    /never finish setting up here\? Then somebody used your password or your link before you, also when your app shows digits/,
  );
});

test('fresh digits that are refused lead to the clock of the phone', async (t) => {
  clock(t);
  const at = office({ lab: 'Palm7' });
  t.after(at.close);
  const { cookie, page } = await after(at, 'Palm7');
  const key = keyOf(page);
  const answer = await enter(at, cookie, await digits(key, 10));
  assert.equal(answer.status, 422);
  const again = await answer.text();
  assert.match(again, /date and time of your phone to automatic/);
  // The keyboard and a screen reader are led to the digits, and to why they were refused.
  const field = (text) => /<input id="otp"[^>]*>/.exec(text)[0];
  assert.match(field(again), / autofocus aria-invalid="true" aria-describedby="refused"/);
  assert.match(again, /<p role="alert" id="refused">/);
  assert.doesNotMatch(field(page), /autofocus|aria-invalid/);
});

test('the digits are sent once, and who sent them twice is told that the phone is set up', async (t) => {
  clock(t);
  const at = office({ lab: 'Palm7' });
  t.after(at.close);
  const { cookie, page } = await after(at, 'Palm7');
  const key = keyOf(page);
  const answer = await second(at, cookie);
  const nonce = /<script nonce="(\w+)">/.exec(await answer.text())?.[1];
  assert.ok(nonce, 'the page has the script that sends once');
  assert.ok(answer.headers.get('content-security-policy').includes(`'nonce-${nonce}'`));
  const otp = await digits(key);
  assert.equal((await enter(at, cookie, otp)).status, 303);
  const twice = await enter(at, cookie, otp);
  assert.equal(twice.status, 401);
  assert.match(await twice.text(), /pressed twice[^<]*no code to scan[^<]*set up already/);
});

test('the page to pair with is drawn for a sign-in begun by the version before', () => {
  assert.match(verifyGate({ setupKey: 'A'.repeat(32) }), /secret=A{32}/);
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
    assert.doesNotMatch(page, /setup-key|otpauth:|role="alert"/);
    // The password once more, where the page asks for the key.
    const more = await at.form('/secret/team/app/unlock', { code: 'Palm7', pairing: '1' });
    assert.match(page, /name="pairing" value="1"/);
    assert.match(await more.text(), /That is your password\. This page needs the full key\./);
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
  const odd = { otp: '000000', organization: 'Cedar + "Pine"><b>' };
  const kept = await (await at.form('/secret/team/verify', odd, cookie)).text();
  assert.match(kept, /value="Cedar \+ &quot;Pine&quot;&gt;&lt;b&gt;"/);
  assert.match(/<input id="organization"[^>]*>/.exec(kept)[0], / autofocus aria-invalid="true"/);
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

/** A password entered from one address. */
const from = (at, address, code) =>
  at.ask('POST', '/secret/team/app/unlock', {
    headers: { 'content-type': 'application/x-www-form-urlencoded', 'cf-connecting-ip': address },
    body: new URLSearchParams({ code }).toString(),
  });
const keyOf = (page) => /id="setup-key"[^>]*>([A-Z2-7]{32})</.exec(page)[1];
/** The store of the Lab apart from the one of the portal: how often it is asked, and whether it answers. */
const watchLab = (at) => {
  const { getByName } = at.env.PE_TEAM;
  const lab = { asked: 0, down: false };
  at.env.PE_TEAM = {
    getByName: (name) =>
      name !== 'owner-quick-v1'
        ? getByName(name)
        : {
            fetch: (...args) => {
              lab.asked += 1;
              if (lab.down) throw new Error('Overloaded.');
              return getByName(name).fetch(...args);
            },
          },
  };
  return lab;
};

test('a new owner key ends the password too, whether it was the one of the Lab or none', async (t) => {
  clock(t);
  for (const without of [false, true]) {
    const at = office({ lab: 'Palm7' });
    t.after(at.close);
    await at.signIn('Palm7');
    if (without) await at.form('/secret/team/shortcut', { code: at.owner, shortcut: '' });
    const key = randomBytes(32).toString('base64url');
    at.env.PE_ADMIN_DIGEST = digest(key);
    assert.equal((await from(at, '198.51.100.4', 'Palm7')).status, 401);
    await at.signIn(key);
    assert.equal((await from(at, '198.51.100.4', 'Palm7')).status, 401);
    await at.form('/secret/team/shortcut', { code: key, shortcut: 'Dune8' });
    assert.equal((await from(at, '198.51.100.4', 'Dune8')).status, 303);
  }
});

test('while the Lab does not answer no password is called wrong, and a paused place asks it nothing', async (t) => {
  clock(t);
  const at = office({ lab: 'Palm7' });
  t.after(at.close);
  const lab = watchLab(at);
  lab.down = true;
  for (let i = 0; i < 6; i += 1)
    assert.equal((await from(at, '198.51.100.4', 'Palm7')).status, 503);
  lab.down = false;
  assert.equal((await from(at, '198.51.100.4', 'Palm7')).status, 303);
  for (let i = 0; i < 5; i += 1) await from(at, '203.0.113.7', 'Dune' + i);
  lab.asked = 0;
  assert.equal((await from(at, '203.0.113.7', 'Dune9')).status, 429);
  // The portal has a password of its own by now: nobody's is asked about in the Lab any more.
  assert.equal((await from(at, '192.0.2.9', 'Dune9')).status, 401);
  assert.equal(lab.asked, 0);
});

test('who has the password and begins without end ends no sign-in of the owner', async (t) => {
  clock(t);
  const at = office({ lab: 'Palm7' });
  t.after(at.close);
  const { key } = await at.signIn('Palm7');
  t.mock.timers.tick(60000);
  const mine = cookieOf(await from(at, '198.51.100.4', 'Palm7'));
  const answers = [];
  for (let i = 0; i < 100; i += 1) answers.push((await from(at, '203.0.113.7', 'Palm7')).status);
  assert.equal(answers.at(-1), 429);
  assert.equal((await enter(at, mine, await digits(key))).status, 303);
});

test('a new password ends the sign-ins the old one had begun', async (t) => {
  clock(t);
  const at = office({ lab: 'Palm7' });
  t.after(at.close);
  const theirs = cookieOf(await from(at, '203.0.113.7', 'Palm7'));
  const key = keyOf(await (await second(at, theirs)).text());
  await at.form('/secret/team/shortcut', { code: at.owner, shortcut: 'three words & 1 number' });
  assert.equal((await enter(at, theirs, await digits(key))).status, 401);
});

test('the networks of one line (IPv6) are one place', async (t) => {
  clock(t);
  const at = office({ lab: 'Palm7' });
  t.after(at.close);
  for (let i = 0; i < 5; i += 1) await from(at, `2001:db8:77:10${i}::1`, 'Dune' + i);
  assert.equal((await from(at, '2001:db8:77:1ff::1', 'Palm7')).status, 429);
  assert.equal((await from(at, '2001:db8:78::1', 'Palm7')).status, 303);
});
