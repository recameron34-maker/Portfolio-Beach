// Exercise the standalone exports on loopback, cutting network access after each page load.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { once } from 'node:events';

const { chromium } = createRequire(new URL('../../../apps/web/package.json', import.meta.url))(
  '@playwright/test',
);
const names = new Set(['/Finance.html', '/Onboarding.html', '/Microsoft-setup.html']);
const server = createServer(async (req, res) => {
  if (!names.has(req.url)) return res.writeHead(404).end();
  const file = new URL('../../previews' + req.url, import.meta.url);
  try {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(await readFile(file));
  } catch {
    res.destroy();
  }
});
server.listen(0, '127.0.0.1');
await once(server, 'listening');
let browser;
try {
  browser = await chromium.launch({ executablePath: process.env.PW_CHROMIUM_PATH || undefined });
  const context = await browser.newContext();
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const origin = 'http://127.0.0.1:' + server.address().port;
  await context.route(/^https?:/, (route) => {
    if (new URL(route.request().url()).origin === origin) return route.continue();
    errors.push('Unexpected external request');
    return route.abort();
  });
  async function open(name) {
    await context.setOffline(false);
    await page.goto(origin + '/' + name + '.html');
    await context.setOffline(true);
  }
  await open('Finance');
  await page.getByRole('heading', { name: 'Team portals', exact: true }).waitFor();
  await page.getByRole('link', { name: 'Public credit research', exact: true }).click();
  await page.getByRole('heading', { name: 'Current contribution' }).waitFor();
  assert.ok(
    (await page.locator('#after-team-bonds').innerText()).includes('Team position feed #1'),
  );
  await page.getByRole('link', { name: 'View in CFO book' }).click();
  await page.locator('#after-class-bonds .holdings tbody a').first().click();
  await page.getByRole('heading', { name: 'Valuation source' }).waitFor();
  await page.getByRole('link', { name: 'Released report', exact: true }).click();
  await page.getByRole('heading', { name: 'Quarter-end report' }).waitFor();
  const download = await page
    .getByRole('link', { name: 'Download released positions (CSV)' })
    .getAttribute('href');
  const lines = Buffer.from(download.split(',')[1], 'base64').toString('utf8').trim().split('\n');
  assert.equal(lines.length, 10);
  assert.ok(lines[0].includes('Contributing team'));
  const deadLinks = await page.locator('a[href]').evaluateAll((links) =>
    links
      .filter((link) => {
        const href = link.getAttribute('href');
        return (
          href.startsWith('/') ||
          href.startsWith('?') ||
          (href.startsWith('#') && !globalThis.document.getElementById(href.slice(1)))
        );
      })
      .map((link) => link.getAttribute('href')),
  );
  assert.deepEqual(deadLinks, []);
  assert.ok((await page.locator('#after').innerText()).includes('$65,800,000'));
  await page.getByRole('link', { name: 'CFO before intake' }).click();
  assert.ok((await page.locator('#before').innerText()).includes('$37,000,000'));
  await page.getByRole('link', { name: 'CFO after approval' }).click();
  await page.locator('#after').getByRole('link', { name: 'Private equity', exact: true }).click();
  await page.locator('#after-class-pe .holdings tbody a').first().click();
  await page.getByRole('heading', { name: 'Valuation source' }).waitFor({ timeout: 5000 });

  await open('Onboarding');
  await page.getByLabel('Pilot').selectOption('operations');
  await page.getByLabel('Stage', { exact: true }).selectOption('5');
  await page.locator('img').evaluate((img) => img.decode());
  assert.ok(await page.getByLabel('Next stage').isDisabled());

  await open('Microsoft-setup');
  assert.ok(
    await page.getByRole('heading', { name: 'Microsoft MCP setup after approval' }).isVisible(),
  );
  assert.equal(await page.locator('a[href*="learn.microsoft.com"]').count(), 6);
  assert.deepEqual(errors, []);
  process.stdout.write(
    'All three standalone walkthroughs passed with network access disabled after load.\n',
  );
} finally {
  await browser?.close();
  server.close();
}
