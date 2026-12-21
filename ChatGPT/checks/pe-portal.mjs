// Run against a Wrangler dry-run directory. Every browser request is handled locally.
import { createRequire } from 'node:module';
import { realpathSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { inflateRawSync } from 'node:zlib';
import { readSchedule, suggest, checkControls } from '../hosting/portfolio/book.mjs';
import { catalog, countTables, importTables } from '../hosting/portal/tables.mjs';
import { generateKeyPairSync, createHash, randomBytes } from 'node:crypto';
import { timeCode } from '../hosting/team/auth.mjs';
const peCode = randomBytes(32).toString('base64url');
const peDigest = createHash('sha256').update(peCode).digest('hex');
async function enroll(page, owner = false) {
  const secret = await page.locator('#setup-key').innerText();
  const code = await timeCode(secret, Math.floor(Date.now() / 30000));
  if (owner) await page.locator('#organization').fill('Example Capital');
  await page.locator('#otp').fill(code);
  await page.getByRole('button', { name: 'Verify', exact: true }).click();
}
import assert from 'node:assert/strict';

const example = fileURLToPath(
  new URL('../previews/Portfolio-Beach-PE-example.xlsx', import.meta.url),
);
const { readWorkbook, writeStyledWorkbook } = await import(
  pathToFileURL(resolve('packages/xlsx/dist/index.js')).href
);
async function sheets(file) {
  const { sheets } = await readWorkbook(readFileSync(file), {
    inflateRaw: async (b) => inflateRawSync(b),
    maxSheets: 96,
    maxCells: 160000,
    maxTotalCells: 240000,
    maxPartBytes: 24000000,
    maxTotalPartBytes: 24000000,
  });
  return sheets;
}
async function parse(file) {
  const all = await sheets(file);
  const rows = all.find((s) => s.name === 'Holdings').rows;
  const { positions, problems } = readSchedule(rows, suggest(rows[0]), { excel: true });
  assert.deepEqual(problems, []);
  assert.equal(positions.length, 6);
  const controls = checkControls(positions, all.find((s) => s.name === 'Control totals').rows);
  assert.equal(controls.matched, true);
  const { tables } = importTables(all, {}, positions);
  assert.equal(countTables(tables), 62);
  return { positions, tables };
}
const site = createRequire(resolve('apps/site/package.json'));
const { chromium } = site('@playwright/test');
const wrangler = createRequire(
  realpathSync(resolve('apps/site/node_modules/wrangler/package.json')),
);
const { Miniflare, convertV4MiniflareOptions } = wrangler('miniflare');
const folder = resolve(process.argv[2]);
const origin = 'https://cameroncastle.com';
const path = '/secret/team';
const pair = generateKeyPairSync('ed25519');

const errors = [];
const browser = await chromium.launch({
  executablePath: process.env.PW_CHROMIUM_PATH || undefined,
});
async function check() {
  const resourcePersistencePath = await mkdtemp(join(tmpdir(), 'pe-portal-'));
  const boot = () =>
    new Miniflare(
      convertV4MiniflareOptions({
        resourcePersistencePath,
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
          PE_OWNER_PUBLIC_KEY: pair.publicKey.export({ format: 'jwk' }).x,
        },
        durableObjects: { PE_TEAM: { className: 'TeamBook', useSQLite: true } },
        serviceBindings: {
          ASSETS: (req) => {
            const name = new URL(req.url).pathname;
            const file = readFileSync(
              resolve('apps/site/dist') + (name === '/' ? '/index.html' : name),
            );
            return new Response(file, {
              headers: {
                'Content-Type': name.endsWith('css')
                  ? 'text/css'
                  : name.endsWith('.js')
                    ? 'text/javascript'
                    : name === '/'
                      ? 'text/html'
                      : name.endsWith('.webp')
                        ? 'image/webp'
                        : 'application/octet-stream',
              },
            });
          },
        },
      }),
    );
  let worker = boot();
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
      if (!req.url().startsWith(origin + '/')) return route.abort();
      if (req.url().includes('/demo/')) throw Error('Demo request from private view');
      if (!req.url().startsWith(origin + '/secret') && req.url() !== origin + '/') {
        if (
          !req.url().endsWith('css') &&
          !req.url().endsWith('js') &&
          !req.url().endsWith('woff2') &&
          !req.url().endsWith('.webp')
        )
          return route.abort();
      }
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
  let page = await tab();
  try {
    const portal = origin + path + '/portal';
    await page.goto(origin + '/');
    if (process.env.LAB_CAPTURE_DIR)
      await page.screenshot({
        path: join(process.env.LAB_CAPTURE_DIR, 'Homepage.png'),
        fullPage: false,
      });
    assert.equal(await page.getByText('Login', { exact: true }).count(), 3);
    await page.locator('.hero').getByText('Login', { exact: true }).click();
    await page.locator('#code').waitFor();
    await status(page, path + '/portal.js', null, 401);
    await status(page, path + '/portal.css', null, 401);
    await page.locator('#code').fill(peCode);
    await btn(page, 'Login');
    await enroll(page, true);
    await show(page, 'Start your portfolio');
    await show(page, 'Prepare your schedule');
    assert.doesNotMatch(await page.locator('main').innerText(), /synthetic|trial only|Finance/);
    await page.locator('nav').getByText('Manage access', { exact: true }).click();
    await page.getByLabel('Team member').waitFor();
    await page.getByText('Open PE portal', { exact: true }).click();
    await show(page, 'Start your portfolio');
    await capture(page, 'Empty');
    await page.locator('main').getByText('Import Excel', { exact: true }).click();
    await page.getByLabel('Holdings file').waitFor({ state: 'attached' });
    const [dl] = await Promise.all([
      page.waitForEvent('download'),
      btn(page, 'Download Excel template'),
    ]);
    const template = await sheets(await dl.path());
    assert.equal(template.length, 89);
    assert.doesNotMatch(
      JSON.stringify(template),
      /synthetic|trial only|fictitious|never submit confidential|releases it to Finance/i,
    );
    if (process.env.PE_TEMPLATE_PATH) await dl.saveAs(process.env.PE_TEMPLATE_PATH);
    assert.equal(template.find((s) => s.name === 'Field guide').rows.length, 1016);
    assert.deepEqual(
      template.map((s) => s.rows[0]),
      (await sheets(example)).map((s) => s.rows[0]),
    );
    await page.getByLabel('Holdings file').setInputFiles(example);
    await btn(page, 'Validate holdings');
    await show(page, 'Control totals match');
    await show(page, 'Position input checks · 0 dated positions to review');
    await capture(page, 'Validation');
    await btn(page, 'Save to portal');
    await btn(page, 'Confirm save');
    await show(page, 'Shared draft saved.');
    await capture(page, 'Saved');
    const [back] = await Promise.all([page.waitForEvent('download'), btn(page, 'Save workbook')]);
    assert.deepEqual(await parse(await back.path()), await parse(example));
    await page
      .getByText(/Verified on server/)
      .first()
      .waitFor();
    // Keep only the SQLite files between runs. The second user has an independent code and profile.
    const invitation = await status(
      page,
      path + '/invite',
      { alias: 'Trial editor', role: 'editor' },
      200,
    );
    const editor = (await invitation.json()).code;
    await btn(page, 'Sign out');
    await page.locator('#code').waitFor();
    await contexts.pop().close();
    await worker.dispose();
    worker = boot();
    page = await tab();
    await status(page, path + '/state', null, 401);
    await page.goto(portal);
    await page.locator('#code').fill(editor);
    await btn(page, 'Login');
    await enroll(page);
    await show(page, 'Trial Cedar');
    const restored = await (await status(page, path + '/state', null, 200)).json();
    assert.equal(restored.role, 'editor');
    assert.equal(restored.version, 1);
    assert.equal(restored.rows.length, 6);
    assert.deepEqual(restored.tables, (await parse(example)).tables);
    await status(page, path + '/members', null, 403);
    process.stdout.write('Server restart and independent editor login passed.\n');
    await capture(page, 'PE-positions');
    await page.getByText('Trial Cedar', { exact: true }).first().click();
    await show(page, 'Back to positions');
    await capture(page, 'PE-history');
    await page.getByText('Back to positions').click();
    await show(page, 'Trial Cedar');
    for (const [tab, evidence] of [
      ['Vehicles', 'Test Fund I'],
      ['Watchlist', 'Trial Oak'],
      ['Monitoring', 'Trial Cedar'],
    ]) {
      await page.getByText(tab, { exact: true }).first().click();
      await show(page, evidence);
    }
    await page.getByText('Positions', { exact: true }).first().click();
    await show(page, 'Trial Cedar');
    const day = page.getByLabel('Reporting date', { exact: true });
    await day.selectOption('2026-06-30');
    await show(page, '6,450,000.00');
    await day.selectOption('2026-09-30');
    await show(page, '7,700,000.12');
    const expected = (await parse(example)).tables;
    const worksheet = page.getByLabel('Worksheet', { exact: true });
    for (const section of [
      'Pipeline',
      'Documents',
      'Valuations',
      'Capital activity',
      'Reporting',
      'Data',
    ]) {
      await page.locator('nav').getByText(section, { exact: true }).click();
      await worksheet.waitFor();
      await page.locator('main').getByText(section, { exact: true }).first().waitFor();
      const count = Object.values(catalog).filter(
        (d) => section === 'Data' || d.area === section,
      ).length;
      assert.equal(await worksheet.locator('option').count(), count);
    }
    await show(page, 'Position input checks · 0 dated positions to review');
    await page.getByText('Workbook coverage by area').click();
    await page.getByRole('button', { name: /^Sponsors · / }).click();
    assert.equal(await worksheet.inputValue(), 'sponsor');
    await page.getByText('Workbook coverage by area').click();
    for (const [key, def] of Object.entries(catalog)) {
      await worksheet.selectOption(key);
      const n = expected[key]?.length || 0;
      if (n) {
        await show(page, n + ' records');
        assert.equal(await page.locator('main tbody tr').count(), n);
        assert.equal(await page.locator('main th').count(), def.fields.length);
      } else {
        await page
          .locator('main .pe-message')
          .filter({ hasText: 'Populate the “' + def.title + '”' })
          .first()
          .waitFor();
      }
    }
    await page.locator('nav').getByText('Portfolio', { exact: true }).click();
    await show(page, 'Trial Cedar');
    await page.getByLabel('Currency', { exact: true }).selectOption('EUR');
    await show(page, 'Trial Rowan');
    await page.getByText('Trial Rowan', { exact: true }).first().click();
    await show(page, 'Back to positions');
    await show(page, 'Cash flows');
    await show(page, 'P-3');
    await capture(page, 'PE-fund');
    await page.getByText('Analytics', { exact: true }).click();
    await page.getByText('Exposure · EUR', { exact: false }).first().waitFor();
    await page.getByText('Sponsors', { exact: true }).click();
    await show(page, 'Test manager A');
    await capture(page, 'PE-sponsors');
    await page.getByText('Portfolio', { exact: true }).first().click();
    await show(page, 'Trial Rowan');
    await page.setViewportSize({ width: 390, height: 844 });
    await capture(page, 'PE-mobile');
    assert.ok(await page.evaluate(() => globalThis.document.documentElement.scrollWidth <= 390));
    await page.locator('main').getByText('Import Excel', { exact: true }).click();
    await page.getByLabel('Holdings file').waitFor({ state: 'attached' });
    await page.getByLabel('Holdings file').setInputFiles(example);
    await btn(page, 'Validate holdings');
    await show(page, 'Control totals match');
    assert.ok(await page.getByRole('button', { name: 'Save to portal', exact: true }).isDisabled());
    const incoming = (await sheets(example)).find((s) => s.name === 'Sponsors');
    incoming.rows[1][1] = 'Revised sponsor';
    const buffer = Buffer.from(
      writeStyledWorkbook({
        sheets: [
          {
            name: incoming.name,
            rows: incoming.rows.map((row) => row.map((v) => ({ t: 'text', v }))),
          },
        ],
      }),
    );
    await page
      .getByLabel('Holdings file')
      .setInputFiles({
        name: 'support.xlsx',
        mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        buffer,
      });
    await btn(page, 'Validate supporting sheets');
    await page.getByRole('checkbox', { name: /Replace the listed supporting sheets/ }).check();
    await btn(page, 'Save to portal');
    await btn(page, 'Confirm save');
    await show(page, 'Shared draft saved.');
    const revised = await (await status(page, path + '/state', null, 200)).json();
    assert.deepEqual(revised.rows, restored.rows);
    assert.deepEqual(revised.tables, {
      ...restored.tables,
      sponsor: incoming.rows
        .slice(1)
        .map((row, i) => restored.tables.sponsor[i].map((v, j) => row[j] ?? v)),
    });
    assert.deepEqual(errors, []);
    process.stdout.write('Excel round trip passed.\n');
  } catch (error) {
    process.stderr.write(JSON.stringify({ errors, path: new URL(page.url()).pathname }));
    await capture(page, 'Failure');
    throw error;
  } finally {
    for (const c of contexts) await c.close();
    await worker.dispose();
    await rm(resourcePersistencePath, { recursive: true, force: true });
  }
}
try {
  await check();
} finally {
  await browser.close();
}
