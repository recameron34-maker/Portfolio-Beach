// Run against a Wrangler dry-run directory. Every browser request is handled locally.
import { createRequire } from 'node:module';
import { realpathSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { generateKeyPairSync, createHash, randomBytes } from 'node:crypto';
import { timeCode } from './team/auth.mjs';
const peCode = randomBytes(32).toString('base64url');
const peDigest = createHash('sha256').update(peCode).digest('hex');
async function enroll(page, owner = false) {
  const secret = await page.locator('#setup-key').textContent();
  const code = await timeCode(secret, Math.floor(Date.now() / 30000));
  if (owner) await page.locator('#organization').fill('Example Capital');
  await page.locator('#otp').fill(code);
  await page.getByRole('button', { name: 'Finish', exact: true }).click();
}
import assert from 'node:assert/strict';

const site = createRequire(new URL('../../apps/site/package.json', import.meta.url));
const { chromium } = site('@playwright/test');
const wrangler = createRequire(
  realpathSync(new URL('../../apps/site/node_modules/wrangler/package.json', import.meta.url)),
);
const { Miniflare, convertV4MiniflareOptions } = wrangler('miniflare');
const folder = resolve(process.argv[2]);
const origin = 'https://cameroncastle.com';
const path = '/secret/team';
const pair = generateKeyPairSync('ed25519');
const code = pair.privateKey.export({ format: 'jwk' }).d;
const errors = [];
const browser = await chromium.launch({
  executablePath: process.env.PW_CHROMIUM_PATH || undefined,
});
async function check(shared) {
  const worker = new Miniflare(
    convertV4MiniflareOptions({
      modulesRoot: folder,
      modules: [
        { type: 'ESModule', path: join(folder, 'worker.js') },
        ...readdirSync(folder)
          .filter((f) => f.endsWith('.html') || f.endsWith('.txt'))
          .map((f) => ({ type: 'Text', path: join(folder, f) })),
      ],
      compatibilityDate: '2026-10-01',
      bindings: {
        PE_ADMIN_DIGEST: peDigest,
        PE_FILE_SANDBOX: shared ? 'disabled' : 'enabled',
        PE_OWNER_PUBLIC_KEY: pair.publicKey.export({ format: 'jwk' }).x,
      },
      durableObjects: shared ? { PE_TEAM: { className: 'TeamBook', useSQLite: true } } : {},
      serviceBindings: { ASSETS: () => new Response('public page') },
    }),
  );

  const contexts = [];
  const tab = async () => {
    const context = await browser.newContext({
      serviceWorkers: 'block',
      offline: true,
      viewport: { width: 1420, height: 900 },
    });
    contexts.push(context);
    const page = await context.newPage();
    page.setDefaultTimeout(60000);
    page.on('pageerror', (e) => errors.push(e.message));
    await context.route('**/*', async (route) => {
      const req = route.request();
      assert.ok(req.url().startsWith(origin + '/secret'));
      const res = await worker.dispatchFetch(req.url(), {
        method: req.method(),
        headers: await req.allHeaders(),
        body: req.postDataBuffer(),
        redirect: 'manual',
      });
      await route.fulfill({
        status: res.status,
        headers: {
          ...Object.fromEntries(res.headers),
          ...(res.headers.getSetCookie().length
            ? { 'set-cookie': res.headers.getSetCookie().join('\n') }
            : {}),
        },
        body: Buffer.from(await res.arrayBuffer()),
      });
    });
    return page;
  };
  const btn = (page, name) => page.getByRole('button', { name, exact: true }).click();
  const show = (page, text) => page.getByText(text, { exact: true }).first().waitFor();
  const capture = async (page, name) => {
    if (process.env.LAB_CAPTURE_DIR)
      await page.screenshot({
        path: join(process.env.LAB_CAPTURE_DIR, name + '.png'),
        fullPage: true,
        animations: 'disabled',
      });
  };
  const mobile = async (page) => {
    await page.setViewportSize({ width: 360, height: 850 });
    assert.ok(
      await page.evaluate(
        () => globalThis.document.documentElement.scrollWidth <= globalThis.innerWidth,
      ),
    );
    await capture(page, 'Team-book-phone');
    await page.setViewportSize({ width: 1420, height: 900 });
  };
  const status = async (page, route, input, expected) => {
    const cookie = (await page.context().cookies()).map((c) => c.name + '=' + c.value).join('; ');
    const response = await worker.dispatchFetch(origin + route, {
      method: input ? 'POST' : 'GET',
      headers: { cookie, origin, 'content-type': 'application/json' },
      body: input ? JSON.stringify(input) : undefined,
    });
    assert.equal(response.status, expected, 'Unexpected access result for ' + route);
    return response;
  };
  try {
    const owner = await tab();
    await owner.goto(origin + path);
    if (!shared) await show(owner, 'Private equity team');
    await status(owner, path + '/state', null, 401);
    await status(owner, path + '/portfolio.js', null, 401);
    if (shared) await owner.goto(origin + '/secret');
    else await owner.getByText('Sign in as Lab owner').click();
    await owner.locator('#code').fill(code);
    await btn(owner, 'Open Lab');
    if (!shared) {
      await owner.getByText('Give a teammate access').click();
      await capture(owner, 'Team-workbook-owner');
      await owner.locator('#owner-confirm').fill(code);
      await btn(owner, 'Create workbook pass');
      await owner.locator('#issued').waitFor();
      const pass = await owner.locator('#issued').inputValue();
      assert.ok(pass.length > 100);
      await btn(owner, 'Hide pass');
      assert.equal(await owner.locator('#issued').inputValue(), '');
      const member = await tab();
      await member.goto(origin + path);
      await member.locator('#team-code').fill(pass);
      await btn(member, 'Open team book');
      await show(member, 'PE team trial');
      await member.locator('#team-workbook h1').waitFor();
      assert.equal(await member.locator('#issue').count(), 0);
      for (const locked of [
        '/secret',
        '/secret/pe-portal/config',
        '/secret/pe-portal/portfolio',
        '/secret/close.json',
      ])
        await status(member, locked, null, 401);
      await status(member, path + '/pass', {}, 403);
      await status(member, path + '/save', { rows: [] }, 404);
      const bookFile = {
        name: 'test.csv',
        mimeType: 'text/csv',
        buffer: Buffer.from(
          'id,name,vehicle,cost,fairValue,currency,asOf\nT1,Trial Cedar,Fund I,150,160,USD,2026-09-30',
        ),
      };
      await member.getByLabel('Holdings file').setInputFiles(bookFile);
      await btn(member, 'Validate holdings');
      await btn(member, 'Open portfolio');
      await btn(member, 'Trial Cedar');
      await member.locator('textarea').fill('Review complete');
      const [d] = await Promise.all([
        member.waitForEvent('download'),
        btn(member, 'Save workbook'),
      ]);
      await owner.getByLabel('Holdings file').setInputFiles({
        name: d.suggestedFilename(),
        mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        buffer: readFileSync(await d.path()),
      });
      await btn(owner, 'Validate holdings');
      await show(owner, 'Control totals match');
      await btn(owner, 'Open portfolio');
      await btn(owner, 'Review');
      await show(owner, 'Review complete');
      await btn(member, 'Sign out');
      await member.locator('#team-code').waitFor();
      await status(member, path + '/pulse', null, 401);
      assert.deepEqual(errors, []);
      return;
    }
    await show(owner, 'Lock Lab');
    await status(owner, path + '/state', null, 401);
    await status(owner, path + '/members', null, 401);
    const pin = 'Q7';
    const setup = await owner.evaluate(
      async (value) =>
        (
          await fetch('/secret/quick/setup', {
            method: 'POST',
            body: new URLSearchParams({ code: value }),
          })
        ).status,
      pin,
    );
    assert.equal(setup, 200);
    const personal = await tab();
    for (const file of ['/portal', '/portal.js', '/portal.css'])
      await status(personal, path + file, null, 401);
    await personal.goto(origin + '/secret');
    await personal.locator('#code').fill(pin);
    await btn(personal, 'Open Lab');
    await show(personal, 'Lock Lab');
    await status(personal, path + '/state', null, 401);
    await personal.goto(origin + path + '/portal');
    // The Lab's own long key opens no portal. The password of its owner sets up an empty one,
    // which takes the authenticator too.
    await personal.locator('#code').fill(code);
    await btn(personal, 'Continue');
    await show(
      personal,
      'This was not recognized. Check your password, or the link you were given: it may have expired or been removed.',
    );
    await personal.locator('#code').fill(pin);
    await btn(personal, 'Continue');
    await show(personal, 'Set up your authenticator');
    await status(personal, path + '/members', null, 401);
    await personal.context().close();
    contexts.pop();
    const temporary = 'U9';
    const configure = await owner.evaluate(
      async ({ key, shortcut }) =>
        (
          await fetch('/secret/team/shortcut', {
            method: 'POST',
            body: new URLSearchParams({ code: key, shortcut }),
          })
        ).status,
      { key: peCode, shortcut: temporary },
    );
    assert.equal(configure, 200);
    await owner.goto(origin + path);
    await owner.locator('#code').fill(temporary);
    await btn(owner, 'Continue');
    await owner.locator('#setup-key').waitFor({ state: 'attached' });
    await status(owner, path + '/state', null, 401);
    await owner.locator('#organization').fill('Example Capital');
    await owner.locator('#otp').evaluate((el) => el.removeAttribute('pattern'));
    await owner.locator('#otp').fill('000');
    await btn(owner, 'Finish');
    await show(owner, 'Check your authenticator. Enter a fresh six-digit code.');
    await enroll(owner, true);
    await show(owner, 'Example Capital · PE team book');
    await status(owner, path + '/revoke', { id: 'owner' }, 403);
    await status(owner, path + '/invite', { role: 'finance', alias: 'CFO' }, 422);
    await btn(owner, 'Manage access');
    const join = async (alias, role) => {
      await owner.getByLabel('Team member').fill(alias);
      await owner.getByRole('combobox', { name: 'Role', exact: true }).selectOption(role);
      await btn(owner, 'Invite');
      const field = owner.getByRole('textbox', { name: 'Invitation link', exact: true });
      const [address, credential] = (await field.inputValue()).split('#');
      assert.equal(address, origin + path + '/join');
      assert.equal(credential.length, 43);
      await btn(owner, 'Done');
      await show(owner, alias);
      const member = await tab();
      await member.goto(origin + path);
      await member.locator('#code').fill(credential);
      await btn(member, 'Continue');
      await enroll(member);
      await show(member, 'Example Capital · PE team book');
      assert.equal(member.url(), origin + path);
      await status(member, '/secret', null, 401);
      await status(member, '/secret/pe-portal/config', null, 401);
      await status(member, path + '/members', null, 403);
      return member;
    };
    const analyst = await join('Test analyst', 'editor');
    const second = await join('Second editor', 'editor');
    const reviewer = await join('Test reviewer', 'reviewer');
    const finance = await join('Test reader', 'reader');
    await capture(owner, 'Team-access');
    await status(analyst, path + '/invite', { role: 'editor', alias: 'Third' }, 403);
    await status(analyst, path + '/approve', { version: 0 }, 403);
    await status(finance, path + '/activity', null, 403);
    await status(reviewer, path + '/save', { version: 0, rows: [] }, 403);
    await status(analyst, path + '/save', { version: 0, peAuthorized: true, rows: [[]] }, 422);
    const csv =
      'id,name,vehicle,cost,fairValue,currency,asOf\nT1,Trial Cedar,Test fund,3250000,4700000.12,USD,2026-09-30\nT2,Trial Oak,Test fund,3100000,3500000,USD,2026-09-30\nT3,Trial Rowan,Test fund B,1250000,1600000,EUR,2026-09-30';
    await analyst
      .getByLabel('Holdings file')
      .setInputFiles({ name: 'trial.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
    await btn(analyst, 'Validate holdings');
    await btn(analyst, 'Save to portal');
    await btn(analyst, 'Confirm save');
    await show(analyst, 'Shared draft saved.');
    await status(second, path + '/save', { version: 0, peAuthorized: true, rows: [] }, 409);
    await btn(analyst, 'Submit for review');
    await btn(analyst, 'Confirm submit');
    await show(analyst, 'In review · v2');
    await status(analyst, path + '/save', { version: 2, peAuthorized: true, rows: [] }, 409);
    const restricted = await (await status(finance, path + '/state', null, 200)).json();
    assert.deepEqual(restricted.rows, []);
    assert.equal(restricted.version, 0);
    await btn(reviewer, 'Refresh');
    await show(reviewer, 'In review · v2');
    assert.equal(await reviewer.getByRole('button', { name: 'Add investment' }).count(), 0);
    await btn(reviewer, 'Return to editors');
    await reviewer.getByLabel('Reason for return').fill('Check the September mark');
    await btn(reviewer, 'Confirm return');
    await show(reviewer, 'Returned · v3');
    await btn(analyst, 'Refresh');
    await show(analyst, 'Reviewer feedback · Check the September mark');
    await btn(analyst, 'Trial Cedar');
    await btn(analyst, 'Edit investment');
    await analyst.getByRole('dialog').getByLabel('Fair value', { exact: true }).fill('4750000.12');
    await btn(analyst, 'Apply changes');
    await btn(analyst, 'Save draft');
    await btn(analyst, 'Confirm save');
    await show(analyst, 'Draft · v4');
    await btn(analyst, 'Submit for review');
    await btn(analyst, 'Confirm submit');
    await show(analyst, 'In review · v5');
    await btn(reviewer, 'Refresh');
    await show(reviewer, 'In review · v5');
    await capture(reviewer, 'Team-review');
    await mobile(reviewer);
    assert.doesNotMatch(await reviewer.locator('main').innerText(), /\b(?:false|undefined|null)\b/);
    await btn(reviewer, 'Approve for PE readers');
    await btn(reviewer, 'Confirm approve');
    await show(reviewer, 'Approved · v6');
    await btn(finance, 'Refresh');
    await show(finance, 'Trial Cedar');
    assert.match(await finance.locator('.figures').innerText(), /8,250,000.12/);
    await capture(finance, 'Team-finance');
    await btn(analyst, 'Refresh');
    await btn(analyst, 'Start next draft');
    await show(analyst, 'Draft · v7');
    await btn(analyst, 'Trial Cedar');
    await analyst.locator('textarea').fill('Unpublished trial note');
    await btn(analyst, 'Save draft');
    await btn(analyst, 'Confirm save');
    await show(analyst, 'Draft · v8');
    const release = await (await status(finance, path + '/state', null, 200)).json();
    assert.equal(release.version, 6);
    assert.doesNotMatch(JSON.stringify(release), /Unpublished/);
    await finance.goto(origin + path + '/portal');
    await show(finance, 'Trial Cedar');
    assert.match(await finance.locator('main').innerText(), /8,250,000.12/);
    assert.equal(await finance.getByText('Import Excel', { exact: true }).count(), 0);
    await btn(owner, 'Activity');
    await show(owner, 'Approved for PE readers');
    await btn(owner, 'Manage access');
    owner.once('dialog', (d) => d.accept());
    await btn(owner, 'Revoke Test analyst');
    await owner.getByRole('button', { name: 'Revoke Test analyst' }).waitFor({ state: 'detached' });
    await status(analyst, path + '/state', null, 401);
    // Revocation can lock the tab before a manual Refresh click. Check the actual heartbeat.
    await show(analyst, 'Team session ended. The book is locked.');
    assert.doesNotMatch(await analyst.locator('main').innerText(), /Trial Cedar/);
    await status(owner, path + '/reset', { version: 8, confirm: 'END TRIAL' }, 404);
    await status(finance, path + '/state', null, 200);
    await btn(owner, 'Sign out');
    await owner.locator('#code').waitFor();
    await status(owner, path + '/state', null, 401);
    await owner.locator('#code').fill(temporary);
    await btn(owner, 'Continue');
    await owner.locator('#otp').waitFor();
    assert.equal(await owner.locator('#setup-key').count(), 0);
    await status(owner, path + '/state', null, 401);
    assert.deepEqual(errors, []);
  } catch (error) {
    process.stderr.write(
      JSON.stringify({
        errors,
        steps: await Promise.all(
          contexts.map(async (ctx) => {
            const p = ctx.pages()[0];
            return [
              new URL(p.url()).pathname,
              (
                await p
                  .locator('main')
                  .innerText({ timeout: 500 })
                  .catch(() => 'No main region')
              ).slice(0, 300),
            ];
          }),
        ),
      }) + '\n',
    );
    throw error;
  } finally {
    await Promise.all(contexts.map((c) => c.close()));
    await worker.dispose();
  }
}
try {
  await check(false);
  if (!process.env.LAB_FILE_ONLY) await check(true);
  process.stdout.write('PE team browser checks passed.\n');
} finally {
  await browser.close();
}
