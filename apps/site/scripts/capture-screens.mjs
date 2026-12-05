// Takes the screenshots the site and the brochures show, from the interactive preview: one page
// session walked as the mock user who holds the role for each screen, at 1440 by 900 with a device
// scale factor of 2, light theme. Each shot is written as WebP at two widths (2880 and 1440 pixels),
// and the hero's lead shot at 720, 960 and 1200 pixels as well, for phones and, at 1200, a desktop
// at standard density (lib/shot-widths.mjs), with a manifest beside them. Output: media/screens/,
// which is committed (the host's build cannot run a browser), so only shots that the page or a
// brochure shows are taken.
//
//   node scripts/capture-screens.mjs [--only name,name]   (a partial run keeps the other entries)
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { launchChromium } from './lib/browser.mjs';
import { chooseBaseCase } from './lib/choose-shots.mjs';
import { SMALLER_WIDTHS } from './lib/shot-widths.mjs';
import {
  MEDIA_DIR,
  previewAsOf,
  previewDriver,
  quarterEndOnOrBefore,
  servePreview,
} from './lib/preview.mjs';

const OUT = join(MEDIA_DIR, 'screens');
const VIEWPORT = { width: 1440, height: 900 };
const SCALE = 2;
const onlyArg = process.argv.indexOf('--only');
const only = onlyArg === -1 ? null : new Set((process.argv[onlyArg + 1] ?? '').split(','));

const log = (line) => process.stdout.write(`${line}\n`);

const server = await servePreview();
const browser = await launchChromium();
const context = await browser.newContext({
  viewport: VIEWPORT,
  deviceScaleFactor: SCALE,
  colorScheme: 'light',
  reducedMotion: 'reduce',
});
const page = await context.newPage();
const pageErrors = [];
page.on('pageerror', (e) => pageErrors.push(e.message));
const p = previewDriver(page, server.origin);
const asOf = previewAsOf();
const quarter = quarterEndOnOrBefore(asOf);

/** @type {{ name: string, png: Buffer }[]} */
const shots = [];
/** Every shot the walk passes, taken or not: the manifest lists them in this order. */
const walked = [];

/** Screenshots the viewport once the page is quiet. `top` scrolls an element to the top first. */
async function shoot(name, options = {}) {
  walked.push(name);
  if (only !== null && !only.has(name)) return;
  await p.settle();
  if (options.top !== undefined) {
    await options.top.evaluate((el, offset) => {
      const y = el.getBoundingClientRect().top + globalThis.scrollY - offset;
      globalThis.scrollTo({ top: Math.max(0, y), behavior: 'instant' });
    }, options.offset ?? 64);
  } else {
    await page.evaluate(() => globalThis.scrollTo({ top: 0, behavior: 'instant' }));
  }
  // Park the pointer where it hovers nothing, and let fonts and charts finish painting.
  await page.mouse.move(VIEWPORT.width - 2, VIEWPORT.height - 2);
  await page.evaluate(() => globalThis.document.fonts.ready);
  await page.waitForTimeout(350);
  shots.push({ name, png: await page.screenshot({ type: 'png' }) });
  log(`shot ${name}`);
}

await p.open();

// ---- The approver: home, the portfolio, a one-pager, analytics ---------------------------------
await p.signIn('head.one');
const hideGuide = page.getByRole('button', { name: 'Hide guide' });
if ((await hideGuide.count()) > 0) await hideGuide.click();
await shoot('home');

const investments = (await p.read('head.one', '/api/v1/investments?limit=200')).items;
/** The one-pager shown: an active equity co-investment with a mark on the quarter end. */
const featured =
  investments.find(
    (i) => i.isActive && i.dealType === 'deal_type.co_invest_equity' && i.navDate === quarter,
  ) ?? investments[0];
await p.go(`/portfolio/${featured.id}`);
await page.getByTestId('detail-banner').waitFor();
await shoot('one-pager');
await p.go(`/portfolio/${featured.id}/performance`);
await page.getByRole('table', { name: 'Quarterly financials' }).waitFor();
await shoot('performance');
// The value creation card of the same deal, from its tiles down to the indexed lines.
await page.getByTestId('deal-value-creation-bridge').waitFor();
await shoot('deal-value-creation', {
  top: page.getByTestId('deal-value-creation-tiles'),
  offset: 115,
});

// The base case card of a position whose sponsor case stands: the approved quarters against the
// plan, the drivers against the planned bridge, and the case itself. Which one is
// chooseBaseCase's rule (lib/choose-shots.mjs): EBITDA off plan first, so the tiles are not a row
// of zero gaps, then every tile with a figure, more than one status, and the furthest along.
const underwritten = [];
for (const position of investments.filter((i) => i.isActive)) {
  const answer = await p.api('head.one', 'GET', `/api/v1/investments/${position.id}/underwriting`);
  if (answer.status === 200) underwritten.push({ position, read: answer.json });
}
const caseShown = chooseBaseCase(underwritten);
if (caseShown === undefined)
  throw new Error('the preview has no position compared with a base case');
log(`base case: ${caseShown.companyName ?? caseShown.id}`);
await p.go(`/portfolio/${caseShown.id}/performance`);
await page.getByTestId('deal-underwriting-tiles').waitFor();
await shoot('base-case', { top: page.getByTestId('deal-underwriting'), offset: 72 });

await p.go('/analytics');
await page.getByRole('heading', { level: 1, name: 'Analytics' }).waitFor();
await shoot('analytics');
await p.go('/analytics/performance');
await shoot('analytics-performance');
await p.go('/analytics/credit');
await shoot('analytics-credit');
await p.go('/analytics/realizations');
await shoot('analytics-realizations');
// Value creation and entry metrics, taken before any valuation below changes a figure.
await p.go('/analytics/value-creation');
await page.getByTestId('value-creation-bridge').waitFor();
await shoot('value-creation', { top: page.getByTestId('value-creation-tiles'), offset: 132 });
await p.go('/analytics/entry-metrics');
await page.getByTestId('entry-multiple-bars').waitFor();
await shoot('entry-metrics');
// The co-investment map on the part of the world with the most cities, its busiest marker chosen
// so the panel beside the map lists the positions headquartered there. Choosing a marker flies to
// it; the region's button then brings the whole region back and the choice stays. Reduced motion:
// the map moves at once.
await p.go('/analytics/map');
await page.getByTestId('map-card').waitFor();
const regionButton = (name) =>
  page.getByRole('group', { name: 'Jump to a region' }).getByRole('button', { name, exact: true });
/** The markers drawn inside the map's frame, with the number of positions each one holds. */
async function markersInView() {
  const frame = await page.locator('.pb-map-stage').boundingBox();
  const all = await page
    .getByRole('group', { name: /^\d+ markers? on the map$/ })
    .locator('[role="button"]')
    .evaluateAll((markers) =>
      markers.map((m, index) => {
        const box = m.getBoundingClientRect();
        const label = m.getAttribute('aria-label') ?? '';
        return { index, label, x: box.x + box.width / 2, y: box.y + box.height / 2 };
      }),
    );
  return all
    .filter(
      (m) =>
        frame !== null &&
        m.x > frame.x &&
        m.x < frame.x + frame.width &&
        m.y > frame.y &&
        m.y < frame.y + frame.height,
    )
    .map((m) => ({ ...m, count: Number(/(\d+) positions?$/.exec(m.label)?.[1] ?? 0) }));
}
let region = { name: '', markers: [] };
for (const name of ['North America', 'Europe', 'Asia Pacific']) {
  await regionButton(name).click();
  const markers = await markersInView();
  if (markers.length > region.markers.length) region = { name, markers };
}
const busiest = [...region.markers].sort((a, b) => b.count - a.count || a.index - b.index)[0];
if (busiest === undefined) throw new Error('the map has no marker to choose');
await regionButton(region.name).click();
await page
  .getByRole('group', { name: /^\d+ markers? on the map$/ })
  .locator('[role="button"]')
  .nth(busiest.index)
  .click();
await page.getByTestId('map-panel').waitFor();
await regionButton(region.name).click();
await shoot('map');

// ---- Operations: intake, the document hub, extraction ------------------------------------------
await p.switchUser('ops.one');
await p.go('/data/intake');
await page.getByTestId('intake-sample-defects').click();
await page.waitForURL(/#\/data\/intake\/[0-9a-f-]{36}$/);
await page.getByTestId('intake-tiles').waitFor();
await shoot('intake');

await p.go('/documents');
await page.getByRole('button', { name: 'Index documents' }).click();
await page
  .getByTestId('documents-action-status')
  .filter({ hasText: 'Indexed' })
  .waitFor({ timeout: 60_000 });
await page.getByRole('table', { name: 'Documents' }).waitFor();

// The extraction switch is off by default; a platform admin turns it on (audited in the API).
await p.send('admin.one', 'PATCH', '/api/v1/flags/ai.extraction', {
  enabled: true,
  reason: 'Enabled for the site screenshots',
});
await p.send('ops.one', 'POST', '/api/v1/expected-documents/generate', { periodEnd: quarter });
await p.send('ops.one', 'POST', '/api/v1/extraction/batches', {
  periodEnd: quarter,
  docType: 'doc_type.quarterly_financials',
});
const runs = (await p.read('ops.one', '/api/v1/extraction/runs?limit=200')).items.filter(
  (r) => r.state === 'Succeeded',
);
if (runs.length === 0) throw new Error('the extraction batch produced no run to show');
const run = runs.find((r) => r.counts.flagged > 0) ?? runs[0];
const runDetail = await p.read('ops.one', `/api/v1/extraction/runs/${run.id}`);
const revenue = runDetail.values.find((v) => v.field === 'revenue_ltm');
await p.go(`/documents/extraction/${run.id}`);
await page.getByTestId('run-fields').waitFor();
if (revenue?.page !== null && revenue?.page !== undefined) {
  await page
    .getByRole('button', { name: `Show Revenue LTM on page ${revenue.page}`, exact: true })
    .click();
  await page.getByTestId('run-page-highlight').first().waitFor();
}
// The lower rows of the values and, under them, the cited page with the quote highlighted.
await shoot('extraction', { top: page.getByTestId('run-page-drawing'), offset: 400 });

// A few runs reviewed and approved, so the monitoring board shows every state side by side.
for (const reviewed of runs.filter((r) => r.id !== run.id).slice(0, 4)) {
  await p.send('ops.one', 'POST', `/api/v1/extraction/runs/${reviewed.id}/commands`, {
    command: 'acceptClean',
  });
  await p.send('ops.one', 'POST', `/api/v1/extraction/runs/${reviewed.id}/commands`, {
    command: 'approve',
    reason: 'Reviewed against the synthetic report',
  });
}
await p.go('/portfolio/monitoring');
await page.getByTestId('monitoring-board').waitFor();
await shoot('monitoring');

// ---- Valuations: one version taken through prepare, approve and lock ----------------------------
await p.go('/valuations');
await page.getByTestId('missing-marks').waitFor();
const missingRow = page.getByTestId('missing-marks').getByRole('row').nth(1);
const missing = {
  number: (await missingRow.getByRole('cell').nth(0).innerText()).trim(),
  company: (await missingRow.getByRole('cell').nth(1).innerText()).trim(),
};
const position = investments.find((i) => i.investmentNumber === missing.number);
if (position === undefined) throw new Error(`no position ${missing.number} for the valuation shot`);
const fairValue = (Math.round(Number(position.nav) * 1.04 * 100) / 100).toFixed(2);
const draft = await p.send('ops.one', 'POST', '/api/v1/valuations', {
  investmentId: position.id,
  periodEnd: quarter,
  method: 'valuation_method.sponsor_mark',
  fairValue,
  inputs: { multiple: 11.5, source: 'sponsor quarterly letter' },
});
const command = (who, name) =>
  p.send(who, 'POST', `/api/v1/valuations/${draft.id}/commands`, { command: name });
await command('ops.one', 'prepare');
await command('deal.one', 'dealTeamApprove');
await command('head.one', 'lock');
await p.switchUser('head.one');
await p.go(`/valuations/${draft.id}`);
await page.getByTestId('valuation-lock-text').waitFor();
await shoot('valuation-lock');

// ---- Capital activity: the call with a changed wire instruction --------------------------------
await p.switchUser('ops.one');
const notices = (await p.read('ops.one', '/api/v1/capital-notices?limit=200')).items;
const notice = notices.find((n) => n.scenarioTag === 'wire_change');
if (notice === undefined) throw new Error('the preview has no capital call with a changed wire');
await p.go(`/capital-activity/${notice.id}`);
await page.getByTestId('notice-banner').waitFor();
await shoot('capital-notice');

// ---- A closing: the commitment first, the client breakdown beneath its vehicle -------------------
const opportunities = (await p.read('ops.one', '/api/v1/opportunities?limit=200')).items;
const closingDeal = opportunities.find((o) => o.stage === 'Closing');
if (closingDeal === undefined) throw new Error('the preview has no deal at the closing stage');
await p.go(`/pipeline/${closingDeal.id}/closing`);
await page.getByTestId('closing-panel').waitFor();
const breakdown = page.getByRole('button', { name: /^Client breakdown/ }).first();
await breakdown.waitFor();
await breakdown.click();
await shoot('closing');

// ---- The deal team: the pipeline board -------------------------------------------------------------
await p.switchUser('deal.one');
await p.go('/pipeline');
await page.getByTestId('pipeline-column-Sourced').waitFor();
await shoot('pipeline');

// The portfolio fit of a deal still in play whose every measure has a score.
let fitDeal = null;
for (const deal of opportunities.filter((o) =>
  ['Diligence', 'IC', 'Prescreen'].includes(o.stage),
)) {
  const answer = await p.api('deal.one', 'GET', `/api/v1/opportunities/${deal.id}/fit`);
  if (answer.status === 200 && answer.json.measures.every((m) => m.score !== null)) {
    fitDeal = deal;
    break;
  }
}
if (fitDeal === null) throw new Error('the preview has no deal in play with every fit measure');
await p.go(`/pipeline/${fitDeal.id}`);
await page.getByTestId('opportunity-fit-chart').waitFor();
await shoot('deal-fit', { top: page.getByTestId('opportunity-fit'), offset: 72 });

// ---- A viewer: the same deal's totals, and the count of the client lines not shown ----------------
await p.switchUser('viewer.one');
await p.go(`/pipeline/${closingDeal.id}`);
await page.getByTestId('opportunity-banner').waitFor();
await page.getByTestId('allocations-hidden-lines').waitFor();
await shoot('allocations-viewer', { top: page.getByTestId('allocations-lead'), offset: 420 });

// ---- Investor relations: a client's quarterly package, generated and checked --------------------
// The book seeds no package: investor relations starts one for the first client they read and
// generates it, as the Packages pages do, and the page shows its release gate and its checks.
await p.switchUser('ir.one');
const client = (await p.read('ir.one', '/api/v1/clients')).items[0];
if (client === undefined) throw new Error('the investor relations user reads no client');
const started = await p.send('ir.one', 'POST', '/api/v1/report-packages', {
  clientId: client.id,
  periodEnd: quarter,
  basis: 'gross',
  label: 'final',
});
await p.send(
  'ir.one',
  'POST',
  `/api/v1/report-packages/${started.id}/commands`,
  { command: 'generate' },
  { 'if-match': `"${started.rowVersion}"` },
);
await p.go(`/reporting/packages/${started.id}`);
await page.getByTestId('package-checks').waitFor();
await shoot('package');

// ---- Valuation suggestions, in a session of their own ------------------------------------------
// A suggestion exists only once somebody approves a source in the session (nothing is recorded),
// and only for a position with no Locked mark for the quarter; the walk above locked the one such
// position. So the page is loaded again, which starts the preview from its recorded state, and
// the sequence the preview's walkthrough names is followed: operations approves the sponsor
// report of a position with no mark for the quarter, the deal team its capital account statement,
// each run decided value by value as a reviewer would. The statement's ending balance is then
// suggested, with the report's indication beside it.
await page.reload();
await p.open();
await p.signIn('ops.one');
await p.send('ops.one', 'POST', '/api/v1/documents/index');
await p.send('admin.one', 'PATCH', '/api/v1/flags/ai.extraction', {
  enabled: true,
  reason: 'Enabled for the site screenshots',
});
/** Decides every value of a run (clean and flagged accepted, the rest rejected) and approves it. */
async function approveRun(who, runId) {
  const commands = `/api/v1/extraction/runs/${runId}/commands`;
  const before = await p.read(who, `/api/v1/extraction/runs/${runId}`);
  for (const value of before.values) {
    if (value.decision !== null || value.validationState === 'clean') continue;
    await p.send(
      who,
      'POST',
      commands,
      value.validationState === 'flagged'
        ? { command: 'accept', field: value.field }
        : { command: 'reject', field: value.field, reason: 'Not read from the synthetic report' },
    );
  }
  await p.send(who, 'POST', commands, { command: 'acceptClean' });
  await p.send(who, 'POST', commands, {
    command: 'approve',
    reason: 'Reviewed against the synthetic report',
  });
}
/** A run of one document, as operations queue it (a batch covers the documents it names). */
async function runOf(document) {
  const batch = await p.send('ops.one', 'POST', '/api/v1/extraction/batches', {
    documentIds: [document.id],
  });
  const made = (
    await p.read('ops.one', `/api/v1/extraction/runs?limit=200&batchId=${batch.id}`)
  ).items.find((r) => r.documentId === document.id);
  if (made === undefined) throw new Error(`no extraction run for ${document.fileName}`);
  return made.id;
}
for (const candidate of (await p.read('ops.one', '/api/v1/investments?limit=200')).items.filter(
  (i) => i.isActive && i.navDate !== quarter,
)) {
  const documents = (
    await p.read('ops.one', `/api/v1/documents?limit=200&investmentId=${candidate.id}`)
  ).items.filter((x) => x.periodEnd === quarter && x.reviewStatus === 'Classified');
  const report = documents.find((x) => x.docType === 'doc_type.quarterly_financials');
  const statement = documents.find((x) => x.docType === 'doc_type.capital_account_statement');
  if (report === undefined || statement === undefined) continue;
  await approveRun('ops.one', await runOf(report));
  await approveRun('deal.one', await runOf(statement));
}
const suggestion = (await p.read('ops.one', '/api/v1/valuation-suggestions?limit=200')).items[0];
if (suggestion === undefined)
  throw new Error('approving the sources opened no valuation suggestion');
// The Suggestions tab with the open suggestion chosen: the list, and under it the suggestion set
// against the mark on record, with its workings.
await p.go(`/valuations/suggestions?id=${suggestion.id}`);
await page.getByTestId('suggestion-detail').waitFor();
await shoot('valuation-suggestions');

if (pageErrors.length > 0)
  throw new Error(`page errors while capturing: ${pageErrors.join(' | ')}`);

// ---- WebP at two widths, encoded by the browser's own canvas -----------------------------------
const encoder = await context.newPage();
await encoder.setContent('<!doctype html><title>encode</title>');
async function toWebp(png, width, quality) {
  const base64 = await encoder.evaluate(
    async ({ source, width, quality }) => {
      const blob = await (await globalThis.fetch(`data:image/png;base64,${source}`)).blob();
      const bitmap = await globalThis.createImageBitmap(blob);
      const height = Math.round((bitmap.height * width) / bitmap.width);
      const canvas = new globalThis.OffscreenCanvas(width, height);
      const ctx = canvas.getContext('2d');
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(bitmap, 0, 0, width, height);
      const out = await canvas.convertToBlob({ type: 'image/webp', quality });
      const bytes = new Uint8Array(await out.arrayBuffer());
      let binary = '';
      for (let i = 0; i < bytes.length; i += 0x8000)
        binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      return globalThis.btoa(binary);
    },
    { source: png.toString('base64'), width, quality },
  );
  return Buffer.from(base64, 'base64');
}

// A partial run (--only) keeps the entries of the shots it did not take again.
const previous = (() => {
  if (only === null) return [];
  try {
    return JSON.parse(readFileSync(join(OUT, 'manifest.json'), 'utf8')).shots ?? [];
  } catch {
    return [];
  }
})();
const entries = new Map(previous.map((entry) => [entry.name, entry]));
if (only === null) rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });
for (const shot of shots) {
  // The large file is shown at half its size or in the lightbox: a lower quality still reads
  // cleanly there and keeps the committed folder small.
  const large = await toWebp(shot.png, VIEWPORT.width * SCALE, 0.82);
  const small = await toWebp(shot.png, VIEWPORT.width, 0.9);
  writeFileSync(join(OUT, `${shot.name}-2x.webp`), large);
  writeFileSync(join(OUT, `${shot.name}.webp`), small);
  // Smaller files, at the small file's quality (scripts/lib/shot-widths.mjs says who takes each).
  const smaller = [];
  for (const width of SMALLER_WIDTHS[shot.name] ?? []) {
    const file = `${shot.name}-${width}.webp`;
    const bytes = await toWebp(shot.png, width, 0.9);
    writeFileSync(join(OUT, file), bytes);
    smaller.push({ width, file, bytes: bytes.length });
  }
  entries.set(shot.name, {
    name: shot.name,
    width: VIEWPORT.width,
    height: VIEWPORT.height,
    file: `${shot.name}.webp`,
    file2x: `${shot.name}-2x.webp`,
    bytes: small.length,
    bytes2x: large.length,
    ...(smaller.length === 0 ? {} : { smaller }),
  });
}
const manifest = {
  generatedFrom: 'apps/web/dist-preview',
  asOf,
  viewport: VIEWPORT,
  shots: walked.map((name) => entries.get(name)).filter((entry) => entry !== undefined),
};
writeFileSync(join(OUT, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
await browser.close();
await server.close();
log(`capture-screens: ${shots.length} screenshots in ${OUT}`);
