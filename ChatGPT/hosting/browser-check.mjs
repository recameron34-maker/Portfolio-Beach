// Run against a Wrangler dry-run directory. Every browser request is handled locally.
import { createRequire } from 'node:module';
import { realpathSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { generateKeyPairSync, createHash, randomUUID } from 'node:crypto';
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
    requests = 0,
    lifetime = 3600,
    tokenCalls = 0,
    blockRead,
    readStarted,
    localRequests = 0;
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
        localRequests++;
        assert.doesNotMatch(
          r.url() + (r.postData() || '') + (headers.authorization || ''),
          /Manual Trial|Revised in first tab|Local test only|Juniper Trial|Valuation checked|Mock holding|mock-read|TEMPORARY-MAPPING|4125000|example\.crm\.dynamics\.com/,
        );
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
        tokenCalls++;
        const body = new URLSearchParams(r.postData());
        assert.equal(
          createHash('sha256').update(body.get('code_verifier')).digest('base64url'),
          challenge,
        );
        await route.fulfill({
          headers: cors,
          json: { access_token: 'mock-read', token_type: 'Bearer', expires_in: lifetime },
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
          if (blockRead) {
            readStarted();
            await blockRead;
          }
          result = {
            structuredContent: {
              rows: [
                {
                  lab_holdingid: 'TEST',
                  lab_name: 'Mock holding',
                  lab_vehicle: 'Mock vehicle',
                  lab_costusd: 4125000,
                  lab_fairvalueusd: 4640000,
                  lab_asof: '2026-09-30',
                  lab_currency: 'USD',
                },
                {
                  lab_holdingid: 'TEST2',
                  lab_name: 'Trial position B',
                  lab_vehicle: 'Trial vehicle B',
                  lab_costusd: '6400000.10',
                  lab_fairvalueusd: '7400000.51',
                  lab_asof: '2026-09-30T00:00:00.0000000Z',
                  lab_currency: 'USD',
                },
                {
                  lab_holdingid: 'TEST3',
                  lab_name: 'Trial position C',
                  lab_vehicle: 'Trial vehicle C',
                  lab_costusd: 2600000,
                  lab_fairvalueusd: 2700000,
                  lab_asof: '2026-09-30',
                  lab_currency: 'EUR',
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
    if (configured) {
      await link('PE portfolio');
      await title('Private equity');
      await screenFits();
      await capture('PE-import');
      const file = page.getByLabel('Holdings file');
      const header =
        'Position ID,Company,Vehicle,Cost,Fair value,Currency,Reporting date,Strategy,Sector,Sponsor,Paid in,Distributions,Unfunded';
      const first =
        'T01,Juniper Trial,Fund III,4125000.75,5125000.25,USD,2026-09-30,Buyout,Healthcare,Orchard,4100000,385000,120000';
      const openCsv = async (records) => {
        await file.setInputFiles({
          name: 'positions.csv',
          mimeType: 'text/csv',
          buffer: Buffer.from([header, ...records].join('\n')),
        });
        await button('Validate holdings');
      };
      const downloadFile = async (label) => {
        const event = page.waitForEvent('download');
        await button(label);
        const d = await event;
        return {
          name: d.suggestedFilename(),
          mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          buffer: readFileSync(await d.path()),
        };
      };
      const start = localRequests;
      const template = await downloadFile('Download Excel template');
      assert.ok(template.buffer.length > 200);
      await openCsv([first, first]);
      await page.getByText(/already appears/).waitFor();
      assert.equal(await page.getByRole('button', { name: 'Open portfolio' }).count(), 0);
      await openCsv([
        first,
        'T02,Cove Trial,Fund II,3210000,3100000.10,USD,2026-09-30,Buyout,Industrials,Cardinal,3100000,210000,450000',
        'T03,Granite Trial,Fund III,1430000,2100000,USD,2026-09-30,Growth,Technology,Orchard,1510000,220000,210000',
        'T04,Lark Trial,Fund I,950000,1125000,USD,2026-09-30,Growth,Technology,Fern,880000,100000,310000',
        'T05,Alder Trial,Fund II,805000,1045000,USD,2026-09-30,Secondary,Services,Cardinal,815000,50000,400000',
        'T06,Linden Trial,Fund I,2500000,2700000,EUR,2026-09-30,Buyout,Services,Fern,2500000,110000,310000',
        'T01,Juniper Trial,Fund III,4125000,4080000,USD,2026-06-30,Buyout,Healthcare,Orchard,4100000,200000,180000',
      ]);
      await button('Open portfolio');
      const metrics = page.locator('.pe-book .figures');
      assert.match(await metrics.innerText(), /12,495,000.35/);
      await screenFits();
      await capture('PE-portfolio');
      for (const width of [320, 390, 768]) {
        await page.setViewportSize({ width, height: 900 });
        await screenFits();
        if (width === 390) await capture('PE-portfolio-phone');
      }
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.getByLabel('Currency', { exact: true }).selectOption('EUR');
      assert.match(await metrics.innerText(), /2,700,000.00/);
      await page.getByLabel('Reporting date', { exact: true }).selectOption('2026-06-30');
      assert.match(await metrics.innerText(), /4,080,000.00/);
      await page.getByLabel('Reporting date', { exact: true }).selectOption('2026-09-30');
      await button('Exposure');
      await page.getByLabel('Group by').selectOption('sector');
      await button('Technology');
      assert.equal(await page.locator('tbody tr').count(), 2);
      await button('Investments');
      await page.getByLabel('Find investments').fill('Juniper');
      assert.equal(await page.locator('tbody tr').count(), 1);
      await button('Juniper Trial');
      assert.equal(await page.locator('tbody tr').count(), 2);
      await page.locator('textarea').fill('Valuation checked');
      await button('Apply note');
      await button('Review');
      await page.getByText('Valuation checked').waitFor();
      await button('Reports');
      const report = await downloadFile('Download report');
      assert.match(report.name, /2026-09-30-USD.xlsx/);
      const saved = await downloadFile('Save workbook');
      assert.equal(localRequests, start);
      assert.doesNotMatch(
        await page.evaluate(() =>
          JSON.stringify([globalThis.localStorage, globalThis.sessionStorage]),
        ),
        /Juniper Trial|Valuation checked|4125000/,
      );
      await page.reload();
      await file.waitFor({ state: 'attached' });
      assert.doesNotMatch(await page.locator('main').innerText(), /Juniper Trial/);
      await file.setInputFiles(saved);
      await button('Validate holdings');
      await page.getByText('Control totals match').waitFor();
      await button('Open portfolio');
      assert.match(await metrics.innerText(), /12,495,000.35/);
      await button('Review');
      await page.getByText('Valuation checked').waitFor();
      await button('Import');
      await openCsv([first]);
      const apply = page.getByRole('button', { name: 'Update portfolio' });
      assert.ok(await apply.isDisabled());
      const impact = page
        .locator('section')
        .filter({ has: page.getByRole('heading', { name: 'Impact of replacing existing dates' }) })
        .last();
      await impact.getByText('EUR', { exact: true }).waitFor();
      await page.getByLabel('When the incoming note is blank').selectOption('keep');
      await page.getByRole('checkbox').check();
      await apply.click();
      assert.match(await metrics.innerText(), /5,125,000.25/);
      await button('Review');
      await page.getByText('Valuation checked').waitFor();
      await button('Undo');
      assert.match(await metrics.innerText(), /12,495,000.35/);
      await page.evaluate(() => {
        const c = new globalThis.BroadcastChannel('pb-lab-lock');
        c.postMessage('locked');
        c.close();
      });
      await page.getByText(/Lab session ended/).waitFor();
      assert.doesNotMatch(await page.locator('main').innerText(), /Juniper Trial/);

      const press = (tab, name) => tab.getByRole('button', { name, exact: true }).click();
      const pass = 'Local test only ' + randomUUID();
      const savedState = (tab) => tab.getByText('Saved on this device', { exact: true }).waitFor();
      const restore = async (tab, failFirst = false) => {
        await press(tab, 'Open saved portfolio');
        const pw = tab.getByLabel('Portfolio passphrase');
        if (failFirst) {
          await pw.fill('Wrong trial passphrase');
          await press(tab, 'Unlock saved copy');
          await tab.getByText(/Could not unlock/).waitFor();
          assert.doesNotMatch(await tab.locator('main').innerText(), /Manual Trial/);
        }
        await pw.fill(pass);
        await press(tab, 'Unlock saved copy');
        await savedState(tab);
      };
      await page.reload();
      await button('Add investment');
      const form = page.getByRole('dialog');
      const fill = (label, value) => form.getByLabel(label, { exact: true }).fill(value);
      for (const [label, value] of Object.entries({
        'Investment ID': 'M01',
        'Investment name': 'Manual Trial',
        Vehicle: 'Vehicle X',
        Cost: '150.20',
        'Fair value': '220.1001',
        Currency: 'USD',
        'Reporting date': '2026-09-30',
      }))
        await fill(label, value);
      await page.setViewportSize({ width: 320, height: 730 });
      await screenFits();
      assert.ok(await form.evaluate((d) => d.scrollWidth <= d.clientWidth));
      await page.setViewportSize({ width: 1440, height: 900 });
      await capture('PE-entry');
      await button('Add to portfolio');
      assert.match(await metrics.innerText(), /220.1001/);
      await button('Add investment');
      for (const [label, value] of Object.entries({
        'Investment ID': 'm01',
        'Investment name': 'Duplicate',
        Vehicle: 'Vehicle X',
        Cost: '20',
        'Fair value': '1',
      }))
        await fill(label, value);
      await button('Add to portfolio');
      await page.getByText(/already exists on that date/).waitFor();
      await fill('Investment ID', 'M02');
      await fill('Investment name', 'Another Trial');
      await button('Add to portfolio');
      assert.match(await metrics.innerText(), /221.1001/);
      await button('Another Trial');
      page.once('dialog', (d) => d.accept());
      await button('Remove investment');
      assert.match(await metrics.innerText(), /220.1001/);
      await button('Undo');
      assert.match(await metrics.innerText(), /221.1001/);
      await button('Manual Trial');
      await button('Edit investment');
      await fill('Fair value', '1.00001');
      await button('Apply changes');
      await page.getByText(/up to four decimals/).waitFor();
      await fill('Fair value', '250.20');
      await button('Apply changes');
      assert.match(await metrics.innerText(), /251.20/);
      await button('Manual Trial');
      await page.locator('textarea').fill('Keep this note');
      await button('Review');
      await page.getByText('Keep this note').waitFor();
      const beforeDevice = localRequests;
      await button('Enable encrypted autosave');
      await fill('Portfolio passphrase', pass);
      await fill('Confirm passphrase', pass);
      await button('Enable autosave');
      await savedState(page);
      assert.equal(localRequests, beforeDevice);
      await page.reload();
      await file.waitFor({ state: 'attached' });
      assert.doesNotMatch(await page.locator('main').innerText(), /Manual Trial|Keep this note/);
      await restore(page, true);
      assert.match(await metrics.innerText(), /251.20/);
      await button('Review');
      await page.getByText('Keep this note').waitFor();
      const second = await context.newPage();
      second.setDefaultTimeout(6500);
      await second.goto(origin + path + '/portfolio');
      await restore(second);
      await button('Manual Trial');
      await page.locator('textarea').fill('Revised in first tab');
      await savedState(page);
      await press(second, 'Manual Trial');
      await second.locator('textarea').fill('Stale edit');
      await second.getByText(/changed in another tab/).waitFor();
      await second.close();
      await page.reload();
      await restore(page);
      await button('Review');
      await page.getByText('Revised in first tab').waitFor();
      assert.doesNotMatch(await page.locator('main').innerText(), /Stale edit/);
      await page.evaluate(() => {
        const c = new globalThis.BroadcastChannel('pb-lab-lock');
        c.postMessage('locked');
        c.close();
      });
      await page.getByText(/Lab session ended/).waitFor();
      assert.doesNotMatch(
        await page.locator('main').innerText(),
        /Manual Trial|Revised in first tab/,
      );
      await page.reload();
      await restore(page);
      page.once('dialog', (d) => d.accept());
      await button('Delete device copy');
      await page.getByRole('button', { name: 'Enable encrypted autosave' }).waitFor();
      page.once('dialog', (d) => d.accept());
      await button('Clear');
      await button('Open saved portfolio');
      await fill('Portfolio passphrase', pass);
      await button('Unlock saved copy');
      await page.getByText(/No saved portfolio/).waitFor();
      await button('Cancel');

      await page.goto(origin + path);
    }
    await button('Test sample connection');
    await page.getByText(/Sample connection passed/).waitFor();
    assert.equal(await page.locator('#results tbody tr').count(), 0);
    assert.equal(requests, 0);
    await page.locator('#demo').click();
    await page.locator('#results tbody tr').nth(2).waitFor({ state: 'visible' });
    assert.equal(await page.locator('#signin').isDisabled(), !configured);
    if (configured) {
      const signIn = async () => {
        await page.locator('#signin').click();
        await page.getByText('Test account').click();
        await page.locator('#check').waitFor();
        assert.ok(await page.locator('#read').isDisabled());
        assert.equal(page.url(), origin + path);
        assert.equal(
          await page.evaluate(() => globalThis.sessionStorage.getItem('pb-pe-pkce-v1')),
          null,
        );
      };
      await signIn();
      assert.equal(requests, 0);
      await page.locator('#check').click();
      await page.getByText(/Connection test passed/).waitFor();
      assert.equal(requests, 3);
      assert.ok(await page.locator('#read').isDisabled());
      await page.locator('#asof').fill('2026-09-30');
      assert.match(await page.locator('#query').textContent(), /SELECT TOP 101/);
      await page.locator('#read').click();
      await page.getByText('Trial position C').waitFor();
      assert.equal(requests, 7);
      assert.equal(await page.locator('#results tbody tr').count(), 1);
      assert.ok(await page.locator('#stage-pe').isHidden());
      assert.ok(await page.locator('#discover').isHidden());
      assert.ok(await page.locator('#demo').isHidden());
      await page.locator('#currency').selectOption('USD');
      await page.getByText('Mock holding').waitFor();
      assert.match(await page.locator('#totals').textContent(), /12,040,000.51/);
      await page.locator('#vehicle').selectOption('Mock vehicle');
      assert.equal(await page.locator('#results tbody tr').count(), 1);
      assert.match(await page.locator('#totals').textContent(), /4,640,000.00/);
      await page.locator('#vehicle').selectOption('');
      const beforeCompare = localRequests;
      for (const [currency, count, cost, value] of [
        ['EUR', '1', '2600000', '2700000'],
        ['USD', '2', '10,525,000.10', '12040000.50'],
      ]) {
        const prefix = '#source-' + currency + '-';
        await page.locator(prefix + 'count').fill(count);
        await page.locator(prefix + 'cost').fill(cost);
        await page.locator(prefix + 'fairValue').fill(value);
      }
      await page.getByText(/Difference .*fair value 0.01/).waitFor();
      await page.locator('#source-USD-fairValue').fill('12,040,000.51');
      assert.equal(await page.getByText(/All three totals match/).count(), 2);
      assert.equal(localRequests, beforeCompare);
      assert.equal(requests, 7);
      await page.evaluate(() => globalThis.scrollTo(0, 0));
      await page.locator('h1').click();
      await capture('PE-trial');
      await button('Open PE portfolio');
      const dialog = page.getByRole('dialog');
      await dialog.getByRole('heading', { name: 'Private equity', exact: true }).waitFor();
      for (const name of [
        'Edit investment',
        'Add investment',
        'Enable encrypted autosave',
        'Open saved portfolio',
      ])
        assert.equal(await dialog.getByRole('button', { name }).count(), 0);
      await dialog.getByText('Mock holding').waitFor();
      assert.match(await dialog.locator('.figures').innerText(), /12,040,000.51/);
      assert.equal(await dialog.getByRole('button', { name: 'Save workbook' }).count(), 0);
      await dialog.getByLabel('Currency', { exact: true }).selectOption('EUR');
      assert.match(await dialog.locator('.figures').innerText(), /2,700,000.00/);
      await button('Back to connection');
      assert.equal(await dialog.count(), 0);
      assert.equal(requests, 7);
      for (const width of [320, 390, 768, 1280]) {
        await page.setViewportSize({ width, height: 900 });
        await screenFits();
      }
      assert.doesNotMatch(
        await page.evaluate(() =>
          JSON.stringify([globalThis.localStorage, globalThis.sessionStorage]),
        ),
        /Mock holding|mock-read|4125000|12,040,000/,
      );
      await page.locator('#asof').fill('2026-09-29');
      assert.equal(await page.locator('#review tbody tr, #controls input').count(), 0);
      await page.locator('#asof').fill('2026-09-30');
      let resume;
      blockRead = new Promise((resolve) => {
        resume = resolve;
      });
      const started = new Promise((resolve) => {
        readStarted = resolve;
      });
      await page.locator('#read').click();
      await Promise.race([
        started,
        page.waitForTimeout(6000).then(() => {
          throw Error('No second read');
        }),
      ]);
      await page.locator('#disconnect').click();
      resume();
      await page.getByText(/Disconnected. Holdings cleared/).waitFor();
      assert.equal(await page.locator('tbody tr').count(), 0);
      assert.equal(tokenCalls, 1);
      await page.goto(origin + path + '#code=fake&state=wrong');
      await page.reload();
      await page.getByText(/could not be verified/).waitFor();
      assert.equal(tokenCalls, 1);
      assert.equal(page.url(), origin + path);
      lifetime = 2;
      await signIn();
      await page.locator('#check').click();
      await page.getByText(/Session expired/).waitFor();
      assert.ok(await page.locator('#check').isHidden());
      lifetime = 3600;
      blockRead = undefined;
      await signIn();
      await page.locator('#check').click();
      await page.getByText(/Connection test passed/).waitFor();
      await page.locator('#asof').fill('2026-09-30');
      await page.locator('#read').click();
      await page.getByText('Trial position C').waitFor();
      const other = await context.newPage();
      await other.goto(origin + '/secret');
      await other.getByRole('heading', { name: 'CFO book', level: 1 }).waitFor({ timeout: 15000 });
      await other.getByRole('button', { name: 'Lock Lab' }).click();
      await other.locator('#code').waitFor({ timeout: 15000 });
      await page.getByText(/Lab locked in another tab/).waitFor();
      assert.equal(await page.locator('#review tbody tr, #controls input').count(), 0);
      await other.close();
    } else {
      await link('Connection setup');
      await page.locator('#map-tenant').waitFor();
      const before = localRequests;
      const draft = { ...config, ...config.columns };
      delete draft.columns;
      for (const [key, value] of Object.entries(draft)) {
        await page.locator('#map-' + key).fill(value);
      }
      await page.locator('#map-origin').fill('https://example.crm.dynamics.com.evil.invalid');
      await button('Validate mapping');
      await page.getByText(/Use an HTTPS Dataverse/).waitFor();
      await page.locator('#map-origin').fill(config.origin);
      await page.locator('#map-name').fill(sample.columns.id.toUpperCase());
      await button('Validate mapping');
      await page.getByText(/Choose a different column/).waitFor();
      await page.locator('#map-name').fill(sample.columns.name);
      await button('Validate mapping');
      assert.deepEqual(JSON.parse(await page.locator('#template').textContent()), config);
      assert.ok(await page.locator('#signin').isDisabled());
      assert.equal(localRequests, before);
      assert.doesNotMatch(
        await page.evaluate(() =>
          JSON.stringify([globalThis.sessionStorage, globalThis.localStorage]),
        ),
        /example\.crm|aaaaaaab-1111/,
      );
      await page.locator('#map-tenant').fill('TEMPORARY-MAPPING');
      assert.ok(await page.locator('#prepared').isHidden());
      await button('Clear draft');
      assert.equal(await page.locator('#map-tenant').inputValue(), '');
      await screenFits();
      await page.locator('#setup summary').click();
      await page.reload();
      await page.locator('#map-tenant').waitFor();
      await page.evaluate(() => globalThis.scrollTo(0, 0));
      await capture('PE-setup');
      await page.setViewportSize({ width: 320, height: 860 });
      await screenFits();
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.locator('#setup summary').click();
      await page.locator('#demo').click();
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
      await page.getByText(/Review stopped at row 2. Check fair value/).waitFor();
      assert.equal(await page.locator('#results tbody tr').count(), 0);
      assert.ok(await page.locator('#sample-actions').isHidden());
      await page.locator('#scenario').selectOption('denied');
      await button('Test sample connection');
      await page.getByText(/Sample connection passed/).waitFor();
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
    if (configured) await page.reload();
    else await page.getByRole('button', { name: 'Lock Lab' }).click();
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
  if (!process.env.LAB_TRIAL_ONLY) await check(false);
  await check(true);
} finally {
  await browser.close();
}
process.stdout.write('Worker browser checks passed.\n');
