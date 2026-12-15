// Run against a Wrangler dry-run directory. Every browser request is handled locally.
import { createRequire } from 'node:module';
import { realpathSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { generateKeyPairSync, createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { sample } from './config.mjs';

const site = createRequire(new URL('../../apps/site/package.json', import.meta.url));
const { chromium } = site('@playwright/test');
const wrangler = createRequire(
  realpathSync(new URL('../../apps/site/node_modules/wrangler/package.json', import.meta.url)),
);
const { Miniflare, convertV4MiniflareOptions } = wrangler('miniflare');
const folder = resolve(process.argv[2]);
const origin = 'https://cameroncastle.com';
const path = '/secret/pe-portal';
const pair = generateKeyPairSync('ed25519');
const code = pair.privateKey.export({ format: 'jwk' }).d;
const config = {
  ...sample,
  tenant: 'aaaaaaab-1111-2222-3333-bbbbbbbbbbbb',
  client: 'bbbbbbbc-1111-2222-3333-cccccccccccc',
  origin: 'https://example.crm.dynamics.com',
};
const errors = [];
const browser = await chromium.launch({
  executablePath: process.env.PW_CHROMIUM_PATH || undefined,
});
async function check(configured) {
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
        PE_OWNER_PUBLIC_KEY: pair.publicKey.export({ format: 'jwk' }).x,
        ...(configured && { PE_DATAVERSE_CONFIG: JSON.stringify(config) }),
      },
      serviceBindings: { ASSETS: () => new Response('public page') },
    }),
  );
  const context = await browser.newContext({ serviceWorkers: 'block', offline: true });
  const page = await context.newPage();
  page.setDefaultTimeout(6500);
  const cors = {
    'access-control-allow-origin': origin,
    'access-control-allow-headers': 'authorization, content-type, mcp-protocol-version',
    'access-control-allow-methods': 'POST, OPTIONS',
  };
  let challenge,
    requests = 0;
  try {
    const plain = await worker.dispatchFetch('http://cameroncastle.com/secret', {
      redirect: 'manual',
    });
    assert.equal(plain.status, 301);
    assert.equal(plain.headers.get('location'), origin + '/secret');
    assert.equal(await (await worker.dispatchFetch(origin + '/')).text(), 'public page');
    page.on('pageerror', (e) => errors.push(e.message));
    await context.route('**/*', async (route) => {
      const r = route.request(),
        u = new URL(r.url()),
        headers = await r.allHeaders();
      if (u.origin === origin) {
        const response = await worker.dispatchFetch(u.href, {
          method: r.method(),
          headers,
          body: r.postDataBuffer(),
          redirect: 'manual',
        });
        await route.fulfill({
          status: response.status,
          headers: Object.fromEntries(response.headers),
          body: Buffer.from(await response.arrayBuffer()),
        });
        return;
      }
      if (
        configured &&
        u.origin === 'https://login.microsoftonline.com' &&
        u.pathname.endsWith('/authorize')
      ) {
        challenge = u.searchParams.get('code_challenge');
        assert.equal(u.searchParams.get('redirect_uri'), origin + path);
        assert.equal(u.searchParams.get('scope'), config.origin + '/mcp.tools');
        await route.fulfill({
          contentType: 'text/html',
          body:
            '<a href="' +
            origin +
            path +
            '#code=sample&state=' +
            u.searchParams.get('state') +
            '">Test account</a>',
        });
        return;
      }
      if (
        configured &&
        u.origin === 'https://login.microsoftonline.com' &&
        u.pathname.endsWith('/token')
      ) {
        const body = new URLSearchParams(r.postData());
        assert.equal(
          createHash('sha256').update(body.get('code_verifier')).digest('base64url'),
          challenge,
        );
        await route.fulfill({
          headers: cors,
          json: { access_token: 'mock-read', token_type: 'Bearer' },
        });
        return;
      }
      if (configured && u.href === config.origin + '/api/mcp') {
        if (r.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
        assert.equal(headers.authorization, 'Bearer mock-read');
        assert.ok(!headers.cookie);
        requests++;
        const { method, id, params } = r.postDataJSON();
        if (method === 'notifications/initialized')
          return route.fulfill({ status: 202, headers: cors });
        let result;
        if (method === 'initialize')
          result = { protocolVersion: '2025-06-18', capabilities: { tools: {} } };
        if (method === 'tools/list')
          result = {
            tools: [
              {
                name: 'read_query',
                inputSchema: { type: 'object', properties: { query: { type: 'string' } } },
              },
            ],
          };
        if (method === 'tools/call') {
          assert.equal(params.name, 'read_query');
          assert.match(params.arguments.query, /WHERE lab_asof = '2026-09-30'/);
          result = {
            structuredContent: {
              rows: [
                {
                  lab_holdingid: 'TEST',
                  lab_name: 'Mock holding',
                  lab_vehicle: 'Mock vehicle',
                  lab_costusd: 1,
                  lab_fairvalueusd: 2,
                  lab_asof: '2026-09-30',
                  lab_currency: 'USD',
                },
              ],
            },
          };
        }
        await route.fulfill({ headers: cors, json: { jsonrpc: '2.0', id, result } });
        return;
      }
      errors.push('Unexpected external request');
      await route.abort();
    });
    const capture = async (name) => {
      if (!process.env.LAB_CAPTURE_DIR) return;
      await page.evaluate(() => globalThis.document.fonts.ready);
      if (name.startsWith('CFO-')) await page.mouse.move(0, 0);
      await page.screenshot({
        path: join(process.env.LAB_CAPTURE_DIR, name + '.png'),
        animations: 'disabled',
        fullPage: true,
      });
    };
    const link = (name) => page.getByRole('link', { name, exact: true }).first().click();
    const mainLink = (name) =>
      page.locator('main').getByRole('link', { name, exact: true }).first().click();
    const button = (name) => page.getByRole('button', { name, exact: true }).first().click();
    const title = (name) => page.getByRole('heading', { level: 1, name, exact: true }).waitFor();
    const screenFits = async () =>
      assert.ok(
        await page.evaluate(
          () => globalThis.document.documentElement.scrollWidth <= globalThis.innerWidth,
        ),
      );
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.clock.setFixedTime(new Date('2026-09-30T06:08:00Z'));
    await page.goto(origin + (configured ? path : '/secret#team-pe'));
    await page.locator('#postcard svg').waitFor();
    if (!configured) await capture('Sign-in');
    await page.clock.setFixedTime(new Date());
    await page.locator('#code').fill(code);
    await button('Open Lab');
    if (!configured) {
      await title('Private equity');
      await link('CFO book');
      await title('CFO book');
      await capture('Team-index');
      for (const width of [320, 390, 768, 1280, 1440]) {
        await page.setViewportSize({ width, height: 900 });
        const report = await page.evaluate(async () => {
          const w = globalThis,
            d = w.document;
          const visited = new Set(),
            warnings = [];
          async function go(anchor, active = anchor.hash) {
            if (w.location.hash !== anchor.hash)
              await new Promise((resolve) => {
                w.addEventListener('hashchange', resolve, { once: true });
                w.location.hash = anchor.hash;
              });
            const main = d.querySelector('main.portal,main.finance');
            visited.add(anchor.hash);
            if (
              d.documentElement.scrollWidth > w.innerWidth ||
              !main?.querySelector('h1') ||
              main.querySelector('.tabs a[aria-current]')?.hash !== active ||
              /undefined|\[object /.test(main.innerText)
            )
              warnings.push(anchor.hash);
          }
          for (const a of d.querySelectorAll('#portal-navigation a')) {
            await go(a);
            for (const t of [...d.querySelectorAll('.tabs a')].slice(1)) await go(t);
          }
          for (const name of [
            'home',
            'aum',
            'scenarios',
            'close',
            'assumptions',
            'aum-bonds',
            'aum-private-credit',
            'aum-abl',
            'aum-pe',
            'aum-clo',
            'aum-cre',
          ]) {
            await go(
              { hash: '#' + name },
              name === 'assumptions' || name.startsWith('aum-') ? '#aum' : '#' + name,
            );
          }
          return { count: visited.size, warnings };
        });
        assert.deepEqual(
          report,
          { count: 66, warnings: [] },
          'Portal sections at ' + width + 'px ' + JSON.stringify(report),
        );
      }
      await link('CFO book');
      await title('CFO book');
      const portalLink = async (id) => {
        await page.locator('.rail [data-route="team-' + id + '"]').click();
        await page.locator('.portal .tabs').waitFor();
      };
      const chooseRole = (role) => page.locator('.wide .role').selectOption(role);
      await mainLink('Firm AUM');
      await title('Firm AUM');
      const firstMetric = () => page.locator('main .figures dd').first().innerText();
      const initial = await firstMetric();
      assert.equal(initial, '$101.8B');
      await capture('CFO-AUM');
      await page.setViewportSize({ width: 390, height: 844 });
      await screenFits();
      await capture('CFO-AUM-phone');
      await mainLink('Scenarios');
      await title('AUM scenarios');
      await screenFits();
      await page.setViewportSize({ width: 1440, height: 900 });
      await capture('CFO-scenarios');
      await button('No change');
      const shock = page.getByRole('spinbutton', { name: 'CLOs change in percent' });
      await shock.fill('-101');
      const getScenario = page.getByRole('button', { name: 'Download scenario CSV' });
      assert.ok(await getScenario.isDisabled());
      await shock.fill('-2.5');
      await page.reload();
      await title('AUM scenarios');
      assert.equal(await shock.inputValue(), '-2.5');
      const scenarioDownload = page.waitForEvent('download');
      await getScenario.click();
      const scenarioFile = await scenarioDownload;
      assert.equal(scenarioFile.suggestedFilename(), 'illustrative-aum-scenario.csv');
      const scenarioRows = readFileSync(await scenarioFile.path(), 'utf8')
        .trim()
        .split('\r\n');
      assert.equal(scenarioRows.length, 8);
      assert.ok(scenarioRows.some((line) => line.startsWith('CLOs,') && line.includes(',-2.50,')));
      await button('Credit stress');
      await mainLink('Firm AUM');
      await mainLink('Edit assumptions');
      await button('Switch to CFO');
      await capture('CFO-assumptions');
      await page.locator('#credit-basis').selectOption('combined');
      await page.locator('#fixed-private-credit').fill('9.2');
      await page.locator('#fixed-abl').fill('10');
      assert.ok(await page.getByRole('button', { name: 'Apply assumptions' }).isDisabled());
      await page.locator('#fixed-abl').fill('1');
      assert.ok(await page.getByRole('button', { name: 'Apply assumptions' }).isEnabled());
      await button('Restore starting mix');
      await page.locator('#firm-target').fill('90');
      await page.locator('#fixed-bonds').fill('91');
      assert.ok(await page.getByRole('button', { name: 'Apply assumptions' }).isDisabled());
      await page.locator('#fixed-bonds').fill('55');
      await button('Apply assumptions');
      await title('Firm AUM');
      assert.equal(await firstMetric(), '$90.0B');
      await chooseRole('team');
      await portalLink('bonds');
      await mainLink('AUM outlook');
      await page.locator('#new-estimate').fill('56');
      await button('Submit estimate');
      await button('Switch to CFO');
      await page.locator('summary').filter({ hasText: 'Return for revision' }).click();
      await button('Return estimate');
      await button('Switch to Team analyst');
      assert.equal(await page.locator('#new-estimate').inputValue(), '56');
      await page.locator('#new-estimate').fill('57');
      await button('Submit estimate');
      await mainLink('Firm AUM');
      await title('Firm AUM');
      assert.equal(await firstMetric(), '$90.0B');
      await mainLink('Review next estimate');
      await button('Switch to CFO');
      await capture('CFO-decision');
      await button('Accept estimate');
      await mainLink('Firm AUM');
      await page.reload();
      await title('Firm AUM');
      assert.equal(await firstMetric(), '$92.0B');
      await mainLink('Edit assumptions');
      await button('Restore starting mix');
      await button('Apply assumptions');
      await title('Firm AUM');
      assert.equal(await firstMetric(), initial);
      await mainLink('Close status');
      await title('Close status');
      await capture('CFO-close');
      assert.equal(await firstMetric(), '$37.0M');
      await chooseRole('team');
      await portalLink('pe');
      await title('Private equity');
      assert.equal(await page.locator('.tabs a').count(), 5);
      assert.equal(await page.locator('.tabs a[href$="outlook"]').count(), 0);
      await capture('Team-PE');
      await mainLink('Sponsor updates');
      await page
        .locator('#finding-sponsor-letter')
        .selectOption('Renewal timing and capital spending');
      await button('Submit finding');
      await page.getByText('Awaiting sponsor', { exact: true }).waitFor();
      await portalLink('bonds');
      await title('Public credit');
      await mainLink('Issuer brief');
      await page.locator('#finding-issuer-brief').selectOption('An extended facility maturity');
      await button('Submit finding');
      await portalLink('operations');
      await title('Investment operations');
      await capture('Team-operations');
      await mainLink('LB-1042');
      await button('Switch to Operations analyst');
      await page.locator('#finding-LB-1042').selectOption('Price mismatch');
      await button('Submit finding');
      await page.getByText(/does not match the evidence/).waitFor();
      await page.locator('#finding-LB-1042').selectOption('Quantity mismatch');
      await button('Submit finding');
      await button('Switch to Finance sponsor');
      await page.locator('summary').filter({ hasText: 'Return finding' }).click();
      await button('Return finding');
      await button('Switch to Operations analyst');
      await page.locator('#finding-LB-1042').selectOption('Quantity mismatch');
      await button('Submit finding');
      await link('Review queue');
      await title('Review queue');
      await page.locator('#queue-filter').selectOption('Awaiting sponsor');
      assert.equal(await page.locator('main tbody tr').count(), 3);
      await capture('Team-queue');
      await mainLink('Trade LB-1042');
      await button('Switch to Finance sponsor');
      await button('Accept finding');
      await page.reload();
      await page.getByText('Accepted', { exact: true }).first().waitFor();
      await link('CFO book');
      await title('CFO book');
      assert.equal(await page.locator('main .figures dd').filter({ hasText: '$37.0M' }).count(), 1);
      await chooseRole('team');
      await portalLink('private-credit');
      await title('Private credit');
      await capture('Team-credit');
      await mainLink('Covenants');
      await page.locator('#answer').waitFor();
      await portalLink('data');
      await mainLink('Feed checks');
      await button('Switch to Operations analyst');
      await page.locator('#finding-mapping').selectOption('Sample field mapping only');
      await button('Submit finding');
      await portalLink('legal');
      await mainLink('Policy checks');
      await page.locator('#finding-publication').selectOption('Return for a release reference');
      await button('Submit finding');
      await chooseRole('team');
      await link('CFO book');
      await title('CFO book');
      await button('Vehicle');
      await button('Show table');
      await link('Harbor income');
      await title('Positions');
      await button('Clear');
      await page.getByRole('searchbox').fill('FI-11');
      assert.equal(await page.locator('tbody tr').count(), 1);
      await link('North Inlet senior notes');
      await title('North Inlet senior notes');
      await link('Team portals');
      await title('Team portals');
      await page.setViewportSize({ width: 390, height: 844 });
      await screenFits();
      await page
        .locator('main')
        .getByRole('link', { name: 'Private equity', exact: true })
        .first()
        .evaluate((e) => e.scrollIntoView({ block: 'center' }));
      await mainLink('Private equity');
      await title('Private equity');
      await screenFits();
      await capture('Team-PE-phone');
      await button('Open navigation');
      await link('CFO book');
      await title('CFO book');
      await screenFits();
      await capture('Team-mobile');
      await page.setViewportSize({ width: 1440, height: 900 });
      await link('Finance guide');
      await page.locator('#after-teams').waitFor({ state: 'visible' });
      await link('CFO after approval');
      await page.locator('#after').waitFor({ state: 'visible' });
      await link('Onboarding');
      await page.locator('#next').click();
      assert.equal(await page.locator('#stage').inputValue(), '2');
      await link('Private Lab');
      await title('CFO book');
      await page
        .locator('main')
        .getByRole('link', { name: 'Private equity', exact: true })
        .first()
        .evaluate((e) => e.scrollIntoView({ block: 'center' }));
      await mainLink('Private equity');
      await title('Private equity');
      await link('PE data connection');
    }
    await page.locator('#demo').click();
    await page.locator('#results tbody tr').nth(2).waitFor({ state: 'visible' });
    assert.equal(await page.locator('#signin').isDisabled(), !configured);
    if (configured) {
      await page.locator('#signin').click();
      await page.getByText('Test account').click();
      await page.locator('#asof').fill('2026-09-30');
      await page.locator('#read').click();
      await page.getByText('Mock holding').waitFor();
      assert.equal(requests, 4);
      assert.ok(await page.locator('#stage-pe').isHidden());
      assert.equal(
        await page.evaluate(() =>
          JSON.stringify(globalThis.sessionStorage).includes('Mock holding'),
        ),
        false,
      );
      assert.equal(page.url(), origin + path);
      await page.locator('#disconnect').click();
      assert.equal(await page.locator('tbody tr').count(), 0);
    } else {
      await page.locator('#discover').click();
      await page.locator('#handoff').click();
      await page.getByText(/Simulated request sent/).waitFor();
      if (process.env.LAB_CAPTURE_DIR)
        await page.screenshot({
          path: join(process.env.LAB_CAPTURE_DIR, 'PE-data.png'),
          fullPage: true,
        });
      await page.setViewportSize({ width: 390, height: 840 });
      assert.equal(
        await page.evaluate(
          () => globalThis.document.documentElement.scrollWidth <= globalThis.innerWidth,
        ),
        true,
      );
      await page.locator('#scenario').selectOption('missing');
      await page.locator('#demo').click();
      await page.getByText(/Review stopped/).waitFor();
      assert.equal(await page.locator('#results tbody tr').count(), 0);
      assert.ok(await page.locator('#sample-actions').isHidden());
      await page.locator('#scenario').selectOption('denied');
      await page.locator('#demo').click();
      await page.getByText(/Access was denied/).waitFor();
      assert.equal(requests, 0);
      await page.locator('#scenario').selectOption('ok');
      await page.locator('#demo').click();
      await button('Stage PE holdings');
      await title('Submissions');
      await page.setViewportSize({ width: 1440, height: 900 });
      await button('Switch to Finance sponsor');
      await page.locator('summary').filter({ hasText: 'Return submission' }).click();
      await button('Return submission');
      await page.getByText('Returned', { exact: true }).waitFor();
      await link('PE data connection');
      await button('Run sample read');
      await button('Switch to Team analyst');
      await button('Stage PE holdings');
      await button('Switch to Finance sponsor');
      await capture('Sponsor-review');
      await button('Approve submission');
      await title('CFO book');
      await page.reload();
      await page.locator('dd').filter({ hasText: '$65.8M' }).first().waitFor();
      await page.locator('.wide .role').selectOption('cfo');
      await capture('CFO-book');
      await link('Surveillance');
      for (const [label, answer] of [
        ['Borrower leverage', '4.2'],
        ['Borrowing base', '-500000'],
        ['CLO concentration', '8'],
        ['Rent roll variance', '-6'],
      ]) {
        await link(label);
        await title(label);
        if (label === 'Borrower leverage') {
          await button('Switch to Team analyst');
          await page.locator('#answer').fill('4.5');
          await button('Confirm finding');
          await page.getByText(/does not reconcile/).waitFor();
        }
        await page.locator('#answer').fill(answer);
        await button('Confirm finding');
        await title('Surveillance');
      }
      await link('Reporting');
      await button('Switch to Reporting');
      await button('Submit report');
      await link('Team portals');
      await link('Public credit research');
      await mainLink('Finance handoff');
      await button('Switch to Team analyst');
      await button('Stage for review');
      await button('Switch to Finance sponsor');
      await button('Approve submission');
      await link('Reporting');
      await page.getByText(/Sources changed/).waitFor();
      assert.ok(await page.getByRole('button', { name: 'Release report' }).isDisabled());
      await page.locator('summary').filter({ hasText: 'Return report' }).click();
      await button('Return report');
      await button('Switch to Reporting');
      await button('Submit report');
      await button('Switch to Finance sponsor');
      await button('Release report');
      await page.getByText('Version 2 · Released').waitFor();
      await capture('Quarter-end');
      const download = page.waitForEvent('download');
      await button('Download positions CSV');
      const downloaded = await download;
      assert.match(downloaded.suggestedFilename(), /v2.csv$/);
      assert.equal(
        readFileSync(await downloaded.path(), 'utf8')
          .trim()
          .split('\n').length,
        10,
      );
      await link('Activity');
      await page.getByText('Released a report', { exact: true }).waitFor();
    }
    await page.getByRole('button', { name: 'Lock Lab' }).click();
    await page.locator('#code').waitFor();
    assert.equal(
      await page.evaluate(() => globalThis.sessionStorage.getItem('pb-lab-outlook-v1')),
      null,
    );
    assert.deepEqual(errors, []);
  } catch (error) {
    process.stderr.write(
      JSON.stringify({
        pathname: new URL(page.url()).pathname,
        errors,
        visible: (await page.locator('body').innerText()).slice(0, 1400),
      }) + '\n',
    );
    throw error;
  } finally {
    await context.close();
    await worker.dispose();
  }
}
try {
  await check(false);
  await check(true);
} finally {
  await browser.close();
}
process.stdout.write('Worker browser checks passed.\n');
