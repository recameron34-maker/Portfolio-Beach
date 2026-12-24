// The steps of README.md under "When an authenticator is lost", followed one by one: a person who
// needs them has no other way in, so they are checked against the code on every change.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { digest, office, pageOf } from './fixtures/office.mjs';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const steps =
  read('README.md').split('\n## When an authenticator is lost\n')[1]?.split(/\n## /)[0] ?? '';

/** Runs the lines of step 1 as they stand there; a browser's console runs the same ones. */
function newKey() {
  const lines = /```js\n([\s\S]*?)```/.exec(steps)?.[1];
  assert.ok(lines, 'the README gives the lines that make a new key');
  const { stdout, stderr } = spawnSync(
    process.execPath,
    ['--input-type=module', '--eval', lines.replace(/^ {3}/gm, '')],
    { encoding: 'utf8' },
  );
  assert.equal(stderr, '');
  const key = /^Key: ([\w-]{43})$/m.exec(stdout)?.[1];
  const setting = /^Digest: ([0-9a-f]{64})$/m.exec(stdout)?.[1];
  assert.ok(key && setting, 'the lines print a key and its digest');
  return { key, setting };
}
const opened = async (at, what, cookie) => {
  const answer = await at.ask('GET', '/secret/team/' + what, { cookie });
  assert.equal(answer.status, 200, what);
  return answer.json();
};
const refused = async (at, code) => {
  const answer = await at.form('/secret/team/app/unlock', { code });
  assert.equal(answer.status, 401);
  assert.match(await answer.text(), /it may have expired or been removed/);
};

test('the lines make a new key each time, and the digest the site knows it by', () => {
  const [first, second] = [newKey(), newKey()];
  assert.equal(first.setting, digest(first.key));
  assert.equal(second.setting, digest(second.key));
  assert.notEqual(first.key, second.key);
});

test('an owner without the authenticator sets a new key and pairs again, and what is saved stays', async (t) => {
  const at = office({ lab: 'beach7' });
  t.after(at.close);
  const before = await at.signIn(at.owner);
  await at.post('rename', { alias: 'Sample Owner' }, before.cookie);
  const book = {
    version: 0,
    peAuthorized: true,
    rows: [
      ['CI-001', 'Trial Cedar Holdings', 'Sample Beach Co-Invest I', '12500000.00', '21750000.00']
        .concat(['USD', '2026-09-30', 'Buyout', 'Example Growth Partners', 'Software'])
        .concat(['14000000.00', '3200000.00', '1000000.00', '']),
    ],
    tables: {},
  };
  assert.equal((await at.post('save', book, before.cookie)).status, 200);
  const full = new Uint8Array([0x1f, 0x8b, ...new TextEncoder().encode('the full book')]);
  assert.equal((await pageOf(at, before).save(0, full, 'A first save')).saved.version, 1);
  const invited = await (
    await at.post('invite', { alias: 'Colleague A', role: 'editor' }, before.cookie)
  ).json();
  const colleague = await at.signIn(invited.code);
  const short = await at.form('/secret/team/shortcut', { code: at.owner, shortcut: 'beach7' });
  assert.equal(short.status, 200);

  // The new setting is in force: what opened the area for the owner until then opens it no more.
  const { key, setting } = newKey();
  at.env.PE_ADMIN_DIGEST = setting;
  assert.equal(
    (await at.ask('GET', '/secret/team/state', { cookie: before.cookie })).status,
    401,
    'the session from before',
  );
  await refused(at, at.owner);
  await refused(at, 'beach7');

  // The new key pairs a new authenticator, and does not ask for the organization again.
  const first = await at.form('/secret/team/app/unlock', { code: key });
  assert.equal(first.headers.get('location'), '/secret/team/verify');
  const page = await (
    await at.ask('GET', '/secret/team/verify', {
      cookie: first.headers.get('set-cookie').split(';')[0],
    })
  ).text();
  assert.match(page, /Set up your authenticator/);
  assert.doesNotMatch(page, /name="organization"/);
  const after = await at.signIn(key);
  assert.notEqual(after.key, before.key);

  const state = await opened(at, 'state', after.cookie);
  assert.equal(state.version, 1);
  assert.deepEqual(state.rows, book.rows);
  assert.equal(state.organization, 'Example Capital');
  assert.equal(state.id, 'owner', 'the same seat, so the same person in the full book');
  assert.deepEqual(
    (await opened(at, 'members', after.cookie)).members.map(({ alias, enrolled }) => [
      alias,
      enrolled,
    ]),
    [['Colleague A', 1]],
  );
  assert.equal((await opened(at, 'pulse', colleague.cookie)).alias, 'Colleague A');
  assert.deepEqual((await pageOf(at, after).open()).bytes, full);

  // The new seat is called "Owner" until the owner says the name again.
  assert.equal(state.alias, 'Owner');
  await at.post('rename', { alias: 'Sample Owner' }, after.cookie);
  assert.equal((await opened(at, 'pulse', after.cookie)).alias, 'Sample Owner');
  // The name of the firm can be put right, by the owner alone.
  const firm = (organization, cookie) => at.post('rename', { organization }, cookie);
  assert.equal((await firm('Another Name', colleague.cookie)).status, 403);
  assert.equal((await firm('<b>', after.cookie)).status, 422);
  assert.equal((await firm(' Example Capital Partners (Sample) ', after.cookie)).status, 200);
  assert.equal(
    (await opened(at, 'state', after.cookie)).organization,
    'Example Capital Partners (Sample)',
  );
  assert.equal((await opened(at, 'pulse', after.cookie)).alias, 'Sample Owner');

  // The password is set again with the new key.
  const again = await at.form('/secret/team/shortcut', { code: key, shortcut: 'beach8' });
  assert.equal(again.status, 200);
  await at.signIn('beach8', { seed: after.key, steps: 1 });

  // Taking the setting away would put the lost key in force again, as the steps warn.
  at.env.PE_ADMIN_DIGEST = digest(at.owner);
  await refused(at, key);
});

test('a colleague without the authenticator is removed and invited again under the same name', async (t) => {
  const at = office();
  t.after(at.close);
  const { cookie } = await at.signIn(at.owner);
  const invite = async () => {
    const answer = await at.post('invite', { alias: 'Colleague A', role: 'reviewer' }, cookie);
    return { status: answer.status, ...(await answer.json()) };
  };
  const first = await invite();
  const before = await at.signIn(first.code);
  assert.equal((await invite()).status, 409, 'a name is one person at a time');
  const [{ id }] = (await opened(at, 'members', cookie)).members;
  assert.equal((await at.post('revoke', { id }, cookie)).status, 200);
  assert.equal((await at.ask('GET', '/secret/team/state', { cookie: before.cookie })).status, 401);
  await refused(at, first.code);
  const second = await invite();
  assert.equal(second.status, 200);
  const after = await at.signIn(second.code);
  assert.notEqual(after.key, before.key);
  // Another seat: the full book takes it for another person of the same name, as the steps say.
  assert.notEqual((await opened(at, 'pulse', after.cookie)).id, id);
});

test('the steps name what is on the screen, and hold no key', () => {
  // Cloudflare's own words, as its documentation has them (Workers, "Secrets", 2026-12-22).
  const cloudflare = [
    'Workers & Pages',
    'Settings',
    'Variables and Secrets',
    'Add',
    'Secret',
    'Deploy',
  ];
  const screens = [
    '../../apps/web/src/private/TeamPage.tsx',
    '../../apps/web/src/private/nav.ts',
    'pages.mjs',
    'team/app.txt',
  ].map(read);
  const named = [...steps.matchAll(/\*\*([^*]+)\*\*/g)].map(([, words]) => words);
  assert.ok(named.length > 10, 'the names of buttons and headings are in bold');
  for (const words of named)
    assert.ok(
      cloudflare.includes(words) || screens.some((source) => source.includes(words)),
      `"${words}" is on no page`,
    );
  const worker = /^name = "([^"]+)"/m.exec(read('../../wrangler.toml'))?.[1];
  for (const exact of [worker, 'PE_ADMIN_DIGEST', 'https://cameroncastle.com/secret/team/app/'])
    assert.ok(steps.includes(exact), exact);
  assert.doesNotMatch(steps, /[0-9a-f]{64}|(?<![\w-])[\w-]{43}(?![\w-])/);
});
