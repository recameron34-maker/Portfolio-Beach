// Run against a disposable loopback server. The public site and its data are never started.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';

const { chromium } = createRequire(new URL('../../../apps/web/package.json', import.meta.url))(
  '@playwright/test',
);
const scratch = await mkdtemp(join(tmpdir(), 'pb-lab-browser-'));
const cli = [
  fileURLToPath(new URL('lab.py', import.meta.url)),
  '--db',
  join(scratch, 'test.sqlite'),
];
const service = spawn('python3', [...cli, 'serve', '--port', '0'], {
  stdio: ['ignore', 'pipe', 'inherit'],
});
const closed = once(service, 'exit');
async function capture(page, role, stage) {
  if (!process.env.LAB_CAPTURE_DIR) return;
  await page.evaluate(() => globalThis.scrollTo(0, 0));
  await page.screenshot({
    path: join(process.env.LAB_CAPTURE_DIR, role + '-' + stage + '.png'),
    fullPage: true,
  });
}
let browser;
try {
  const lines = createInterface({ input: service.stdout });
  const [line] = await Promise.race([
    once(lines, 'line'),
    closed.then(() => {
      throw new Error('Lab exited during startup');
    }),
  ]);
  const port = /^Lab listening on 127\.0\.0\.1:(\d+)$/.exec(line)?.[1];
  assert.ok(port, 'Lab reported the bound port');
  const base = 'http://127.0.0.1:' + port + '/secret';
  browser = await chromium.launch({ executablePath: process.env.PW_CHROMIUM_PATH || undefined });
  for (const [role, width] of [
    ['credit', 1280],
    ['operations', 390],
  ]) {
    const context = await browser.newContext({ viewport: { width, height: 900 } });
    try {
      const page = await context.newPage();
      const response = await page.goto(base + '/audit');
      assert.equal(response.status(), 401);
      const token = execFileSync('python3', [...cli, 'invite', role, 'Synthetic ' + role], {
        encoding: 'utf8',
      }).trim();
      await page.getByLabel('Single-use invitation').fill(token);
      await page.getByRole('button', { name: 'Enter workspace' }).click();
      const credit = role === 'credit';
      await page.getByRole('heading', { name: 'Pilot onboarding' }).waitFor();
      assert.ok(
        await page.evaluate(
          () => globalThis.document.documentElement.scrollWidth <= globalThis.innerWidth,
        ),
      );
      await capture(page, role, 1);
      await page.getByRole('checkbox').check();
      await page.getByRole('button', { name: 'Submit to sponsor' }).click();
      await page.getByText('Awaiting pilot sponsor decision.').waitFor();
      const sponsorContext = await browser.newContext();
      try {
        const sponsor = await sponsorContext.newPage();
        await sponsor.goto(base);
        const invitation = execFileSync(
          'python3',
          [...cli, 'invite', 'sponsor', 'Synthetic sponsor'],
          { encoding: 'utf8' },
        ).trim();
        await sponsor.getByLabel('Single-use invitation').fill(invitation);
        await sponsor.getByRole('button', { name: 'Enter workspace' }).click();
        if (!credit)
          await sponsor
            .getByRole('link', { name: 'Investment operations Trade reconciliation' })
            .click();
        await sponsor.setViewportSize({ width, height: 900 });
        await capture(sponsor, role, 2);
        await sponsor.getByLabel('Sponsor note').fill('Approved for this synthetic pilot.');
        await sponsor.getByRole('button', { name: 'Approve scope' }).click();
        await sponsor.getByRole('heading', { name: 'Start the pilot' }).waitFor();
      } finally {
        await sponsorContext.close();
      }
      await page.reload();
      await capture(page, role, 3);
      await page.getByRole('link', { name: 'Start the pilot' }).click();
      await page.getByRole('button', { name: 'Start timed review' }).click();
      await page.getByRole('link', { name: 'Onboarding', exact: true }).click();
      await capture(page, role, 4);
      await page.getByRole('link', { name: 'Continue the review' }).click();
      const evidence = page
        .getByRole('link', {
          name: credit ? 'Q3 earnings release' : 'Book record LB-1042',
          exact: true,
        })
        .first();
      await evidence.click();
      assert.equal(await page.locator('tr:target').count(), 1);
      await page.goBack();
      const action = credit ? 'Verify claim' : 'Confirm break';
      const items = page.locator('article').filter({ has: page.locator('summary') });
      for (let i = 0; i < (credit ? 3 : 4); i++) {
        const item = items.first();
        await item.locator('summary').click();
        await item.getByLabel('Decision note').fill('Checked the source figures.');
        await item.getByRole('button', { name: action }).click();
      }
      if (credit) {
        await page.getByLabel('Which material development').selectOption('maturity');
        await page.getByRole('link', { name: 'Q3 financing update' }).click();
        assert.equal(await page.locator('article:target').count(), 1);
        await page.goBack();
        await page.getByLabel('Which material development').selectOption('maturity');
      }
      await page.getByLabel('Closeout note').fill('Reviewed the September case.');
      await page.getByText('Add comparison times', { exact: true }).click();
      await page.getByLabel('Manual workflow (seconds)').fill('300');
      await page.getByRole('button', { name: 'Sign pilot result' }).click();
      const outcome = credit ? 'Verified with source addendum' : 'Queue agrees with seeded answer';
      await page.getByRole('heading', { name: outcome }).waitFor();
      await page.getByRole('link', { name: 'Review history' }).click();
      await page.getByRole('heading', { name: outcome }).waitFor();
      assert.ok(
        await page.evaluate(
          () => globalThis.document.documentElement.scrollWidth <= globalThis.innerWidth,
        ),
      );
      await page.getByRole('link', { name: 'Onboarding', exact: true }).click();
      await page.getByRole('link', { name: 'Inspect the signed result' }).waitFor();
      await capture(page, role, 5);
      await page.getByRole('button', { name: 'Sign out' }).click();
      await page.getByRole('heading', { name: 'Lab sign-in' }).waitFor();
      process.stdout.write(role + ' signed and checked the result at ' + width + 'px\n');
    } finally {
      await context.close();
    }
  }
  async function session(role, width = 1280) {
    const context = await browser.newContext({ viewport: { width, height: 900 } });
    const page = await context.newPage();
    await page.goto(base);
    const invitation = execFileSync('python3', [...cli, 'invite', role, 'Finance ' + role], {
      encoding: 'utf8',
    }).trim();
    await page.getByLabel('Single-use invitation').fill(invitation);
    await page.getByRole('button', { name: 'Enter workspace' }).click();
    return page;
  }
  const ops = await session('operations');
  await ops.getByRole('link', { name: 'PE portal', exact: true }).click();
  await ops.getByRole('button', { name: 'Turn on Dataverse' }).click();
  await ops.getByLabel('Dataverse test case').selectOption('missing');
  await ops.getByRole('button', { name: 'Test Dataverse' }).click();
  await ops
    .getByText(/Record 2 is missing/)
    .first()
    .waitFor();
  await ops.getByLabel('Dataverse test case').selectOption('ok');
  await ops.getByRole('button', { name: 'Test Dataverse' }).click();
  await ops.getByRole('button', { name: 'Stage PE holdings' }).click();
  await ops.getByRole('button', { name: 'Turn on Power Apps' }).click();
  await ops.getByRole('button', { name: 'Test Power Apps' }).click();
  await ops.getByRole('button', { name: 'Send simulated review task' }).click();
  await capture(ops, 'pe', 'rehearsal');
  const sponsor = await session('sponsor');
  await sponsor.getByRole('link', { name: 'PE portal', exact: true }).click();
  await sponsor.getByRole('button', { name: 'Approve for CFO view' }).click();
  const cfo = await session('cfo');
  await cfo.getByRole('heading', { name: 'Positions across asset classes' }).waitFor();
  assert.equal(await cfo.locator('.num').first().textContent(), '$65,800,000');
  assert.ok(
    await cfo.evaluate(async () => {
      await globalThis.document.fonts.ready;
      return globalThis.document.fonts.check('400 13px "IBM Plex Sans"');
    }),
  );
  await capture(cfo, 'cfo', 'book');
  await cfo.getByRole('link', { name: 'Private equity', exact: true }).click();
  await cfo.getByRole('link', { name: 'Slate Harbor Components' }).click();
  await cfo.getByRole('cell', { name: 'lab_fairvalueusd' }).waitFor();
  await cfo.setViewportSize({ width: 390, height: 844 });
  assert.ok(
    await cfo.evaluate(
      () => globalThis.document.documentElement.scrollWidth <= globalThis.innerWidth,
    ),
  );
  await capture(cfo, 'cfo', 'source');
  process.stdout.write(
    'PE onboarding, optional handoff, sponsor approval, CFO rollup and source drill-down passed.\n',
  );
} finally {
  await browser?.close();
  service.kill();
  await closed;
  await rm(scratch, { recursive: true, force: true });
}
