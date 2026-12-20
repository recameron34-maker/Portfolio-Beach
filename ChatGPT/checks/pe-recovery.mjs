// Run from the mounted repository root with site dependencies installed. No real requests.
import { createRequire } from 'node:module';
import { mkdtemp, readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';

const { chromium } = createRequire(resolve('apps/site/package.json'))('@playwright/test');
const url = 'https://cameroncastle.com/secret/pe-portal/portfolio';
const profile = await mkdtemp(join(tmpdir(), 'pe-recovery-'));
const localModule = await readFile('ChatGPT/hosting/portfolio.txt');
const html = process.argv[2]
  ? await readFile(process.argv[2])
  : '<header class="bar"><form></form></header><main id="private-portfolio"></main><script type="module" src="portfolio.js"></script>';
const script = process.argv[3] ? await readFile(process.argv[3]) : localModule;
assert.ok(localModule.equals(script), 'The deployed module differs from this checkout.');
const secret = 'Synthetic check ' + randomUUID();
const fixture = [
  'id,name,vehicle,cost,fairValue,currency,asOf,paidIn,distributions',
  ...Array.from({ length: 10000 }, (_, i) =>
    [
      i,
      'Restart trial ' + i,
      'Vehicle ' + (i % 10),
      100.01,
      130.11,
      'USD',
      '2026-09-30',
      100,
      20,
    ].join(','),
  ),
].join('\n');
const errors = [];
let requests = 0;
async function launch(phase) {
  const context = await chromium.launchPersistentContext(profile, {
    executablePath: process.env.PW_CHROMIUM_PATH,
    headless: true,
    offline: true,
    serviceWorkers: 'block',
  });
  try {
    const page = context.pages()[0];
    page.setDefaultTimeout(20000);
    page.on('pageerror', (e) => errors.push(e.message));
    await context.route('**/*', async (route) => {
      const u = route.request().url();
      if (u === url) return route.fulfill({ body: html, contentType: 'text/html' });
      if (u === url + '.js') return route.fulfill({ body: script, contentType: 'text/javascript' });
      if (u === new URL('session', url).href)
        return route.fulfill({ json: { remaining: phase === 3 ? 4500 : 3600000 } });
      requests++;
      await route.abort();
    });
    await page.goto(url);
    const btn = (name) => page.getByRole('button', { name, exact: true }).click();
    const unlock = async () => {
      await btn('Open saved portfolio');
      await page.getByLabel('Portfolio passphrase').fill(secret);
      await btn('Unlock saved copy');
      await page.getByText('Saved on this device', { exact: true }).waitFor();
    };
    const figures = page.locator('.figures');
    if (phase === 1) {
      await page
        .locator('input[type=file]')
        .setInputFiles({ name: 'check.csv', mimeType: 'text/csv', buffer: Buffer.from(fixture) });
      await btn('Validate holdings');
      await btn('Open portfolio');
      await btn('Enable encrypted autosave');
      await page.getByLabel('Portfolio passphrase').fill(secret);
      await page.getByLabel('Confirm passphrase').fill(secret);
      await btn('Enable autosave');
      await page.getByText('Saved on this device', { exact: true }).waitFor();
    } else {
      await page.getByRole('button', { name: 'Open saved portfolio' }).waitFor();
      assert.doesNotMatch(await page.locator('main').innerText(), /Restart trial|1,301,100/);
      await unlock();
    }
    assert.match(await figures.innerText(), /1,301,100.00/);
    assert.match(await figures.innerText(), /1,000,100.00/);
    assert.match(await page.locator('main').innerText(), /1.50x/);
    if (phase === 2) {
      await btn('Investments');
      await page.getByLabel('Find investments').fill('Restart trial 9999');
      await btn('Restart trial 9999');
      await page.locator('textarea').fill('Trial note after browser restart');
      await page.getByText('Saved on this device', { exact: true }).waitFor();
    }
    if (phase === 3) {
      await page.getByText(/will lock in less than five minutes/).waitFor();
      await btn('Review');
      await page.getByText('Trial note after browser restart').waitFor();
      await page.getByText(/Lab session ended/).waitFor();
      assert.doesNotMatch(
        await page.locator('main').innerText(),
        /Restart trial|Trial note|1,301,100/,
      );
    }
    if (phase === 4) {
      await btn('Review');
      await page.getByText('Trial note after browser restart').waitFor();
      page.once('dialog', (d) => d.accept());
      await btn('Delete device copy');
      await page.getByRole('button', { name: 'Enable encrypted autosave' }).waitFor();
    }
    assert.deepEqual(errors, []);
    assert.equal(requests, 0);
    process.stdout.write('Recovery check ' + phase + ' passed.\n');
  } finally {
    await context.close();
  }
}
for (const phase of [1, 2, 3, 4]) await launch(phase);
