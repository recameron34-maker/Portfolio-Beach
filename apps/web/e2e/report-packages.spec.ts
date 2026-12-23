import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import {
  auditPage,
  canonicalJson,
  disclosureLibrary,
  reportPackageDetail,
  reportPackageList,
  approvedStatistic,
  statisticRegister,
  weeklyIssueDetail,
} from '@pb/contracts';
import type { DisclosureVersion, QaFindingRow, ReportPackageDetail } from '@pb/contracts';
import { dateWords } from '@pb/calc';
import { readDocumentLayout } from '@pb/docx';
import { failingPackageCase, generateDataset } from '@pb/synthetic';
import { readPdf } from '@pb/pdf';
import { nodeInflate } from '@pb/pdf/node';
import { readWorkbook } from '@pb/xlsx';
import { nodeInflateRaw } from '@pb/xlsx/node';
import { z } from 'zod';
import { expectFilesOf } from './downloads.js';
import { apiCall, latestQuarter, loadDataset, settled, signInAs, switchTo } from './fixtures.js';

/**
 * The packages journey (docs/04 M14, docs/18 section 5, decision 0024) over the real API: the
 * package the generator names as failing (`failingPackageCase`: an investor relations user, one
 * of their clients, and the position with no Locked mark at the start of the quarter) is started
 * from the list as final, generated, and fails its checks. The page shows what each failed check
 * expected and found, the line with no begin NAV and no gain (never a zero), and offers no
 * Submit. An approver overrides the failed checks with a reason; investor relations submits. At
 * In review the approver opens a review copy (decision 0031, D19) and sends the package back to
 * Draft with a reason (D18), and it goes round again: generated, overridden and submitted. The
 * approver approves and the content hash shows, and with it the file of the approval (decision
 * 0031): the Files card lists it, the download is read back and holds the figures the package
 * stores, and Look inside shows the same sheets on the page. Investor relations releases and the
 * page is read only. The audit trail lists every step with who took it. Before the package is
 * started, investor relations write a new wording of its classification line on the Disclosures
 * tab, from the first day of the quarter, and an approver approves it once the reference wording
 * is retired the day before (decision 0031, S28): the package generated after cites the new
 * version, and its workbook prints it. Investor relations also propose the co-investments
 * completed as of the quarter end on that tab, and an approver approves it (S29): the package
 * cites it, and its vehicle documents print it with its as-of date.
 *
 * This is not critical journey 5 of docs/12 (fix data, regenerate with identical layout,
 * release): that one needs the template engine.
 *
 * Order: the specs share one API and one dataset. No other spec starts a package, and this one
 * changes no mark, flow or position, so it leaves what the others read as it found it; the
 * classification line it rewords is printed by packages alone, and no other spec makes one. How many
 * checks fail depends on what ran before: the valuation journey locks the stale position's mark
 * for the quarter, and the label check then passes. The journey therefore takes the counts from
 * the API's own answer, and asserts by name only the three checks the break position fails
 * whatever ran before it; the label check is read too whenever it failed.
 */
const d = loadDataset();
const full = generateDataset({ profile: 'small', seed: 42 });
const quarter = latestQuarter(d);
const BASE = '/api/v1/report-packages';
const APPROVER = 'head.one';
const REASON = 'Packages journey: the missing start mark is disclosed in the cover letter';
const SEND_BACK_REASON = 'Packages journey: the cover letter is to be redone first';
const BOX_REASON = 'Packages journey: a signed sale agreement was announced after the quarter end';
/** The words of a realization box, as the page and the deck show them (decision 0031, S24). */
const BOX_WORDS = { none: 'None expected', partial: 'Partial', full: 'Full' } as const;
/** What a review copy says where a kept file carries its hash (decision 0031, D19). */
const REVIEW_COPY = 'Review copy, not approved';

const found = failingPackageCase(full);
if (found === null) throw new Error('the dataset names no failing package');
const PREPARER = found.user.externalId;
const client = found.client;
const positionNumber = found.positionNumber;
const position = full.investments.find((i) => i.investmentNumber === positionNumber);
const companyName =
  full.portfolioCompanies.find((c) => c.id === position?.portfolioCompanyId)?.name ?? '';
/** An investor relations user who is not entitled to the client. */
const outsider = full.users.find(
  (u) => u.roles.includes('investor_relations') && !u.clientIds.includes(client.id),
);

/** "Q2 2025" from a quarter end, written independently of src/lib/format.ts. */
const shownQuarter = (isoDate: string): string =>
  `Q${Math.ceil(Number(isoDate.slice(5, 7)) / 3)} ${isoDate.slice(0, 4)}`;

/**
 * Dollars to the cent with thousands separators, "$35,100,000.25", written independently of
 * src/lib/format.ts so the journey also checks the app's formatter. Exact below 2^53 cents.
 */
const usdExact = (value: string): string =>
  new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(Number(value));

/** Dollars in millions to one decimal, "$35.1M", as the positions table shows a figure. */
const usdM = (value: string): string => `$${(Number(value) / 1_000_000).toFixed(1)}M`;

/** "Apr 1, 2025": a day as the pages write it, written independently of src/lib/format.ts. */
const shownDate = (isoDate: string): string =>
  new Date(`${isoDate}T00:00:00Z`).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  });

/** The journey's wording of the classification line, in effect from the first day of the quarter. */
const CLASSIFICATION =
  'Highly Confidential: prepared for the client named in this package, and for no one else.';
const quarterStart = `${quarter.slice(0, 5)}${String(Number(quarter.slice(5, 7)) - 2).padStart(2, '0')}-01`;
/** The last day of the reference wording: the day before the new one starts. */
const dayBefore = new Date(Date.parse(`${quarterStart}T00:00:00Z`) - 86_400_000)
  .toISOString()
  .slice(0, 10);

/** The placeholder a file and a page write where a figure is not on record (config/brand.json). */
const MISSING = '-';

const userName = (externalId: string): string => {
  const user = d.users.find((u) => u.externalId === externalId);
  if (user === undefined) throw new Error(`no user ${externalId}`);
  return user.displayName;
};

const sha256 = (text: string): string => createHash('sha256').update(text).digest('hex');

/** "Client Alpha Pension, Q2 2025, gross, version 1": how the pages and their messages name the package. */
const WORDS = `${client.name}, ${shownQuarter(quarter)}, gross, version 1`;

const read = (page: Page, id: string, who = PREPARER): Promise<ReportPackageDetail> =>
  apiCall(page, 'GET', `${BASE}/${id}`, who, reportPackageDetail);

const status = (page: Page): Locator => page.getByTestId('package-action-status');
const actions = (page: Page): Locator => page.getByTestId('package-actions');
const banner = (page: Page): Locator => page.getByTestId('package-banner');
/** The step of the release gate the package stands on. */
const currentStep = (page: Page): Locator =>
  page.getByRole('list', { name: 'Release gate' }).locator('[aria-current="step"]');

/** Signs in as another user and opens the package again (a switch lands on Home). */
async function openAs(page: Page, externalId: string, id: string): Promise<void> {
  await switchTo(page, externalId, d);
  await page.goto(`/reporting/packages/${id}`);
  await page.getByTestId('package-gate').waitFor();
}

/** The row of the Checks table for one check about one thing. */
const checkRow = (page: Page, check: string, about: string): Locator =>
  page
    .getByRole('table', { name: 'Checks' })
    .getByRole('row')
    .filter({ has: page.getByRole('cell', { name: check, exact: true }) })
    .filter({ hasText: about });

/** The Result cell of every row the Checks table shows, top to bottom. */
const checkResults = (page: Page): Locator =>
  page.getByRole('table', { name: 'Checks' }).locator('tbody tr td:first-child');

/** The Expected and Found cells of a Checks row (Result, Check, About, Expected, Found, Detail). */
const expectedCell = (row: Locator): Locator => row.getByRole('cell').nth(3);
const foundCell = (row: Locator): Locator => row.getByRole('cell').nth(4);

async function expectNoSeriousViolations(page: Page): Promise<void> {
  await settled(page);
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  const serious = results.violations.filter(
    (v) => v.impact === 'critical' || v.impact === 'serious',
  );
  expect(serious.map((v) => `${v.id}: ${v.help} (${v.nodes.length})`)).toEqual([]);
}

/**
 * Waits for the animations under way to end (a dialog fades in): scanned while it is still half
 * transparent, its text reads as low contrast. One that never ends, a spinner, is not waited for.
 */
async function animationsDone(page: Page): Promise<void> {
  await page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter((a) => a.effect?.getComputedTiming().iterations !== Infinity)
        .map((a) => a.finished.catch(() => undefined)),
    ),
  );
}

const failedOf = (detail: ReportPackageDetail): QaFindingRow[] =>
  detail.findings.filter((f) => !f.passed);

test('the packages journey: a failing package is started, overridden with a reason, approved and released', async ({
  page,
}) => {
  test.setTimeout(240_000);
  expect(found.scenario, 'the case is the break position, which no other spec mends').toBe(
    'roll_forward_break',
  );
  expect(companyName).not.toBe('');

  await signInAs(page, PREPARER, d);
  // Nothing is in the way: no package of this client, quarter and basis exists yet.
  const before = await apiCall(page, 'GET', BASE, PREPARER, reportPackageList);
  expect(
    before.items.filter(
      (p) => p.client.id === client.id && p.periodEnd === quarter && p.basis === 'gross',
    ),
  ).toEqual([]);

  /* ---- The library (decision 0031, S28): investor relations reword the classification line,
     and an approver retires the reference wording the day before and approves the new one ---- */
  const cited =
    await test.step('investor relations write a new version of the classification line, and an approver approves it', async () => {
      const versionsOf = async (who: string): Promise<DisclosureVersion[]> =>
        (await apiCall(page, 'GET', '/api/v1/disclosures', who, disclosureLibrary)).codes.find(
          (c) => c.code === 'classification',
        )?.versions ?? [];
      const reference = await versionsOf(PREPARER);
      expect(reference.map((v) => [v.version, v.state, v.origin])).toEqual([
        [1, 'Approved', 'reference'],
      ]);
      await page.goto('/reporting/disclosures');
      const card = page.getByTestId('disclosure-classification');
      const said = page.getByTestId('disclosure-action-status');
      await page.getByRole('button', { name: 'Write a new version' }).click();
      const write = page.getByTestId('disclosure-write-form');
      await write.getByRole('combobox', { name: 'Code' }).click();
      await page.getByRole('option', { name: 'Classification', exact: true }).click();
      // The form starts from the wording in effect; the new version keeps its scope.
      const wording = write.getByRole('textbox', { name: 'Wording' });
      await expect(wording).toHaveValue(reference[0]?.text ?? 'no reference wording');
      await wording.fill(CLASSIFICATION);
      await write.getByLabel('In effect from').fill(quarterStart);
      await write.getByRole('button', { name: 'Save as a draft' }).click();
      await expect(said).toHaveText(
        'Version 2 of Classification was saved as a draft. An approver who did not write it approves it.',
      );
      const draft = card.getByTestId('disclosure-classification-v2');
      await expect(draft).toContainText('Draft');
      await expect(draft).toContainText(CLASSIFICATION);
      await expect(draft).toContainText(`Written by ${userName(PREPARER)}`);
      // Whoever wrote it approves nothing; investor relations retire nothing.
      await expect(card.getByRole('button')).toHaveCount(0);

      await switchTo(page, APPROVER, d);
      await page.goto('/reporting/disclosures');
      // While version 1 has no last day the approval is not offered: Approve is disabled, and
      // the sentence the API refuses it with sits under it and says who does what next.
      const held = `Version 1 of this code has no last day, so it is in effect on ${shownDate(quarterStart)}, the first day of this version, and a code has one version in effect on any day. An approver can retire version 1 with a last day before ${shownDate(quarterStart)}. This version can be approved after that.`;
      const approveDraft = card.getByRole('button', {
        name: 'Approve version 2 of Classification',
      });
      await expect(approveDraft).toBeDisabled();
      await expect(approveDraft).toHaveAttribute('title', held);
      await expect(card.getByTestId('disclosure-classification-v2-held')).toHaveText(held);
      await expect(said).not.toContainText('Approve');
      // The dialog offers the day before version 2 starts as the last day of version 1.
      await card.getByRole('button', { name: 'Retire version 1 of Classification' }).click();
      const dialog = page.getByRole('dialog', { name: 'Retire version 1 of Classification' });
      await expect(dialog.getByLabel('Last day in effect')).toHaveValue(dayBefore);
      await expect(dialog).toContainText(
        `Version 2 is written to start on ${shownDate(quarterStart)}: this end lets it be approved.`,
      );
      await dialog.getByRole('button', { name: 'Retire version' }).click();
      await expect(dialog).toHaveCount(0);
      await expect(said).toHaveText(
        `Version 1 of Classification was retired: its last day in effect is ${shownDate(dayBefore)}.`,
      );
      await card.getByRole('button', { name: 'Approve version 2 of Classification' }).click();
      await expect(said).toHaveText(
        `Version 2 of Classification was approved: it is in effect from ${shownDate(quarterStart)}.`,
      );
      await expect(draft).toContainText(`Approved by ${userName(APPROVER)}`);
      await expect(card.getByTestId('disclosure-classification-v1')).toContainText('Retired');
      await expectNoSeriousViolations(page);
      expect(
        (await versionsOf(APPROVER)).map((v) => [
          v.version,
          v.state,
          v.effectiveFrom,
          v.effectiveTo,
        ]),
      ).toEqual([
        [2, 'Approved', quarterStart, null],
        [1, 'Retired', '2000-01-01', dayBefore],
      ]);
      await switchTo(page, PREPARER, d);
      return { code: 'classification', version: 2, text: CLASSIFICATION };
    });

  /* ---- The register (decision 0031, S29): investor relations propose the co-investments
     completed as of the latest quarter end that has ended (the package's own quarter end is
     the clock's day, which has not), and an approver who did not propose it approves it ---- */
  const statistic =
    await test.step('investor relations propose the statistic as of the quarter end before, and an approver approves it', async () => {
      const registerOf = async (who: string) =>
        (await apiCall(page, 'GET', '/api/v1/approved-statistics', who, statisticRegister))
          .statistics;
      // None is as of this quarter end, a day that has not ended. The seeded statistic is as of
      // the quarter before: an approver withdraws it, so this journey proposes it again.
      expect((await registerOf(PREPARER)).filter((s) => s.asOf === quarter)).toEqual([]);
      const seeded = (await registerOf(APPROVER)).find(
        (s) => s.state === 'Approved' && s.asOf < quarter,
      );
      if (seeded === undefined) throw new Error('no seeded statistic before the quarter end');
      const before = seeded.asOf;
      await apiCall(
        page,
        'POST',
        `/api/v1/approved-statistics/${seeded.id}/commands`,
        APPROVER,
        approvedStatistic,
        { command: 'withdraw', reason: 'Proposed again by the journey.' },
      );
      const title = `Co-investments completed as of ${shownDate(before)}`;
      await page.goto('/reporting/disclosures');
      const section = page.getByTestId('statistics');
      const said = page.getByTestId('disclosure-action-status');
      await section.getByRole('button', { name: 'Propose a statistic' }).click();
      const form = page.getByTestId('statistic-propose-form');
      await expect(form.getByRole('combobox', { name: 'Statistic' })).toHaveText(
        'Co-investments completed',
      );
      // The latest quarter end that has ended is chosen already; no field takes a value.
      await expect(form.getByRole('combobox', { name: 'As of' })).toHaveText(shownDate(before));
      await form.getByRole('button', { name: 'Propose' }).click();
      await expect(said).toContainText(`${title} was proposed with the value `);
      const proposed = (await registerOf(PREPARER)).find((s) => s.asOf === before);
      if (proposed === undefined)
        throw new Error('no statistic is proposed as of the quarter end before');
      await expect(said).toHaveText(
        `${title} was proposed with the value ${proposed.value}. An approver who did not propose it approves it.`,
      );
      const row = section.getByTestId(`statistic-${proposed.id}`);
      await expect(row).toContainText('Proposed');
      await expect(row).toContainText(`Proposed by ${userName(PREPARER)}`);
      // Whoever proposed it approves nothing.
      await expect(row.getByRole('button')).toHaveCount(0);

      await switchTo(page, APPROVER, d);
      await page.goto('/reporting/disclosures');
      await row.getByRole('button', { name: `Approve ${title}` }).click();
      await expect(said).toHaveText(
        `${title} was approved. Reports cite it from that quarter end, through ${shownDate(proposed.expiresAt)}.`,
      );
      await expect(row).toContainText(`Approved by ${userName(APPROVER)}`);
      await expectNoSeriousViolations(page);
      await switchTo(page, PREPARER, d);
      return proposed;
    });

  /* ---- Investor relations starts the package from the list ---- */
  await page.goto('/reporting/packages');
  await expect(page.getByRole('heading', { name: 'Client packages' })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Reporting' })).toContainText('Packages');
  await page.getByTestId('packages-card').getByRole('button', { name: 'Start package' }).click();
  const form = page.getByTestId('package-start-form');
  await form.getByRole('combobox', { name: 'Client' }).click();
  await page.getByRole('option', { name: client.name, exact: true }).click();
  // The latest quarter that has ended is already chosen; there is no as-of field to fill.
  await expect(form.getByRole('combobox', { name: 'Quarter' })).toHaveText(shownQuarter(quarter));
  await expect(form.getByLabel(/as.of/i)).toHaveCount(0);
  await form.getByRole('combobox', { name: 'Basis' }).click();
  await page.getByRole('option', { name: 'Gross', exact: true }).click();
  await form.getByRole('combobox', { name: 'Label' }).click();
  await page.getByRole('option', { name: 'Final', exact: true }).click();
  await form.getByRole('button', { name: 'Start package' }).click();
  await expect(page).toHaveURL(/\/reporting\/packages\/[0-9a-f-]{36}$/);
  const id = new URL(page.url()).pathname.split('/').pop() ?? '';

  // A Draft: no figures and no checks, and the one step open is Generate.
  await expect(banner(page)).toContainText(`${client.name}: ${shownQuarter(quarter)}`);
  await expect(banner(page)).toContainText('Gross');
  await expect(banner(page)).toContainText('Final');
  await expect(banner(page)).toContainText('Version 1');
  await expect(banner(page)).toContainText('Draft');
  await expect(currentStep(page)).toContainText('Draft');
  for (const card of ['package-checks', 'package-positions', 'package-footnotes'])
    await expect(page.getByTestId(card)).toContainText('Not generated yet');
  await expect(page.getByTestId('package-hash')).toHaveCount(0);
  const draft = await read(page, id);
  expect(draft).toMatchObject({
    state: 'Draft',
    version: 1,
    basis: 'gross',
    label: 'final',
    periodEnd: quarter,
    client: { id: client.id, name: client.name },
    preparedBy: { name: userName(PREPARER) },
    content: null,
    findings: [],
    contentHash: null,
    rowVersion: 1,
  });
  await expect(actions(page).getByRole('button')).toHaveText(['Generate']);

  /* ---- Generate: the checks run and fail ---- */
  await actions(page).getByRole('button', { name: 'Generate' }).click();
  await expect(status(page)).toContainText(`${WORDS} is now QA failed`);
  const generated = await read(page, id);
  const failed = failedOf(generated);
  const total = generated.findings.length;
  expect(generated.state).toBe('QAFailed');
  expect(generated.qa).toMatchObject({ runNo: 1, findings: total, failed: failed.length });
  // Two writes, the generation and the system's verdict: the row version moved by two.
  expect(generated.rowVersion).toBe(draft.rowVersion + 2);
  await expect(status(page)).toHaveText(
    `${WORDS} is now QA failed: ${failed.length} of ${total} checks failed in run 1 (audited)`,
  );
  await expect(banner(page)).toContainText('QA failed');
  await expect(currentStep(page)).toContainText('QA failed');

  // The three checks the position fails, with what each expected and found: nothing, shown as
  // the placeholder, never as zero.
  const failedKeys = failed.map((f) => `${f.rule} ${f.entityRef}`);
  for (const rule of ['QA-QTD-01', 'QA-RF-01', 'QA-SIGN-01'])
    expect(failedKeys).toContain(`${rule} ${positionNumber}`);
  const failedRows = page.getByRole('table', { name: 'Checks' }).locator('tbody').getByRole('row');
  await expect(failedRows).toHaveCount(failed.length);
  await expect(checkResults(page)).toHaveText(failed.map(() => 'Failed'));
  const about = `${positionNumber} ${companyName}`;
  for (const [check, detail] of [
    [
      'Quarter starts from the prior locked mark',
      'There is no Locked mark at the end of the prior quarter to start the quarter from.',
    ],
    ['NAV roll-forward', 'The roll-forward cannot be checked. The line has no begin NAV.'],
    ['Gain or loss sign', 'The sign cannot be checked. The line has no begin NAV.'],
  ] as const) {
    const row = checkRow(page, check, about);
    await expect(row, check).toHaveCount(1);
    await expect(row).toContainText('Failed');
    await expect(row).toContainText(detail);
    await expect(expectedCell(row)).toHaveText('-');
    await expect(foundCell(row)).toHaveText('-');
  }
  // The label check fails too while the stale position's mark for the quarter is not Locked.
  const label = failed.find((f) => f.rule === 'QA-LBL-01');
  if (label !== undefined) {
    const row = checkRow(page, 'Preliminary or final, gross or net', 'Preliminary or final label');
    await expect(expectedCell(row)).toHaveText('Preliminary');
    await expect(foundCell(row)).toHaveText('Final');
  }
  // No rule code and no identifier reaches the page.
  const checksText = await page.getByTestId('package-checks').innerText();
  expect(checksText).not.toMatch(/QA-[A-Z]+-\d+/);
  expect(checksText).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-/);

  // A check that passed shows its figures to the cent: the client's share of the position.
  const content = generated.content;
  if (content === null) throw new Error('a generated package has content');
  // Generated after the library changed, it cites the version in effect at the period end, by
  // code, version and text.
  expect(content.notes).toContainEqual(cited);
  const line = content.lines.find((l) => l.ref === positionNumber);
  const share = content.clientLines.find((c) => c.ref === positionNumber);
  if (line === undefined || line.endNav === null || share === undefined)
    throw new Error(`the package carries no line and share for ${positionNumber}`);
  expect(line).toMatchObject({ beginNav: null, gainLoss: null, enteredInPeriod: false });
  const passed = total - failed.length;
  await page.getByRole('button', { name: `Show the ${passed} checks that passed` }).click();
  await expect(failedRows).toHaveCount(total);
  const shareRow = checkRow(page, 'Client share of NAV', about);
  await expect(shareRow).toHaveCount(1);
  await expect(shareRow).toContainText('Passed');
  await expect(expectedCell(shareRow)).toHaveText(usdExact(share.nav));
  await expect(foundCell(shareRow)).toHaveText(usdExact(share.nav));
  await expect(foundCell(checkRow(page, 'End NAV on record', about))).toHaveText(
    usdExact(line.endNav),
  );
  await page.getByRole('button', { name: 'Hide the checks that passed' }).click();
  await expect(failedRows).toHaveCount(failed.length);

  // The position's line: no begin NAV and no gain, each saying why, beside the end NAV on record.
  const positions = page.getByTestId('package-positions');
  await expect(positions).toContainText(
    `Every position the client held in the quarter, and every earlier sale that was still being paid, as the record stood when ${userName(PREPARER)} generated it.`,
  );
  const lineRow = positions.getByRole('row').filter({ hasText: positionNumber });
  await expect(lineRow.getByRole('rowheader')).toHaveText(about);
  const WHY = 'Not calculable: no locked mark at the start of the quarter';
  for (const cell of [lineRow.getByRole('cell').nth(0), lineRow.getByRole('cell').nth(3)]) {
    await expect(cell).toHaveAttribute('title', WHY);
    // The placeholder, the letter of its note under the table, and the reason for a screen reader.
    await expect(cell).toHaveText(new RegExp(`^-[a-z] ${WHY}$`));
  }
  await expect(page.getByTestId('package-positions-notes')).toContainText(WHY);
  await expect(lineRow.getByRole('cell').nth(5)).toHaveText('Quarter end');
  // The client's share of that position, and the run in the change log.
  await expect(
    page.getByTestId('package-client-share').getByRole('row').filter({ hasText: positionNumber }),
  ).toHaveCount(1);
  const runRow = page.getByTestId('package-change-log').getByRole('row').filter({
    hasText: 'Run 1',
  });
  await expect(runRow).toContainText(userName(PREPARER));
  await expect(runRow.getByRole('cell').nth(2)).toHaveText(String(content.lines.length));
  await expect(runRow.getByRole('cell').nth(3)).toHaveText(String(total));
  await expect(runRow.getByRole('cell').nth(4)).toHaveText(String(failed.length));

  // Submit is not offered while the checks fail. Investor relations may regenerate; the
  // override is an approver's, and the button says so.
  await expect(actions(page).getByRole('button', { name: 'Submit' })).toHaveCount(0);
  await expect(actions(page).getByRole('button', { name: 'Regenerate' })).toBeEnabled();
  const overrideButton = actions(page).getByRole('button', { name: 'Override QA' });
  await expect(overrideButton).toBeDisabled();
  await expect(overrideButton).toHaveAttribute('title', 'Needs approver');
  await expectNoSeriousViolations(page);
  // The same page at phone width: nothing scrolls sideways but the tables, and it still scans clean.
  await page.setViewportSize({ width: 390, height: 900 });
  await expect(page.getByTestId('package-gate')).toBeVisible();
  await expectNoSeriousViolations(page);
  await page.setViewportSize({ width: 1280, height: 720 });

  /* ---- A realization box (decision 0031, S24): investor relations override the box of the
     break position with a reason, and it shows from the next generation on ---- */
  const box =
    await test.step('investor relations override a realization box with a reason, regenerate, and the page shows the new box', async () => {
      const shown = line.realization ?? null;
      const value: keyof typeof BOX_WORDS = shown?.value === 'full' ? 'partial' : 'full';
      const boxRow = page
        .getByTestId('package-overrides')
        .getByRole('table', { name: 'Realization boxes' })
        .getByRole('row')
        .filter({ hasText: positionNumber });
      // As generated: the outlook on record, or the placeholder and why when there was none.
      await expect(boxRow.getByRole('cell').first()).toContainText(
        shown === null
          ? 'No outlook on record when the package was generated'
          : `${BOX_WORDS[shown.value]}, outlook on record`,
      );
      await boxRow.getByRole('button', { name: `Override, ${about}` }).click();
      const dialog = page.getByRole('dialog');
      await dialog.getByRole('combobox', { name: /Realization/ }).click();
      await page.getByRole('option', { name: BOX_WORDS[value], exact: true }).click();
      await dialog.getByRole('textbox', { name: /Reason/ }).fill(BOX_REASON);
      await dialog.getByRole('button', { name: 'Override' }).click();
      await expect(status(page)).toHaveText(
        `${about}: the realization box shows ${BOX_WORDS[value]} from the next generation (audited)`,
      );
      await expect(boxRow.getByRole('cell').nth(1)).toHaveText(
        `${BOX_WORDS[value]}, from the next generation`,
      );
      await expect(boxRow.getByRole('cell').nth(3)).toHaveText(BOX_REASON);
      // Until the next generation the line keeps its box.
      const set = await read(page, id);
      expect(set.content).toEqual(content);
      expect(
        set.overrides.map((o) => [o.elementId, o.value, o.reason, o.setBy.name, o.withdrawn]),
      ).toEqual([[`realization:${positionNumber}`, value, BOX_REASON, userName(PREPARER), null]]);

      // Until the next generation the approver is not offered the override of the failed
      // checks: the command is disabled and the page says why, the box by its position, and who
      // generates the package again. Investor relations read no such notice.
      const heldNotice = page.getByTestId('package-held-notice');
      await expect(heldNotice).toHaveCount(0);
      await switchTo(page, APPROVER, d);
      await page.goto(`/reporting/packages/${id}`);
      const heldWords = `The override of the realization box of ${about} was set or withdrawn after the package was last generated, so no file shows the change yet. Investor relations entitled to this client must generate the package again. An approver can override the checks that still fail after that.`;
      await expect(heldNotice).toHaveText(heldWords);
      const heldOverride = actions(page).getByRole('button', { name: 'Override QA' });
      await expect(heldOverride).toBeDisabled();
      await expect(heldOverride).toHaveAttribute('title', heldWords);
      await expectNoSeriousViolations(page);
      await switchTo(page, PREPARER, d);
      await page.goto(`/reporting/packages/${id}`);
      await expect(boxRow.getByRole('cell').nth(1)).toHaveText(
        `${BOX_WORDS[value]}, from the next generation`,
      );
      await expect(heldNotice).toHaveCount(0);

      // Regenerate: a tie-out that failed with no explanation asks for one first, and the boxes
      // may be left empty.
      await actions(page).getByRole('button', { name: 'Regenerate' }).click();
      const explanations = page.getByTestId('package-explanations-form');
      const runTwo = status(page).filter({ hasText: 'in run 2' });
      await expect(runTwo.or(explanations).first()).toBeVisible();
      if (await explanations.isVisible())
        await explanations.getByRole('button', { name: 'Regenerate' }).click();
      await expect(status(page)).toHaveText(
        `${WORDS} is now QA failed: ${failed.length} of ${total} checks failed in run 2 (audited)`,
      );
      await expect(boxRow.getByRole('cell').first()).toHaveText(`${BOX_WORDS[value]}, override`);
      await expect(boxRow.getByRole('cell').nth(1)).toHaveText(BOX_WORDS[value]);
      await expect(page.getByRole('table', { name: 'Overrides set or withdrawn' })).toContainText(
        BOX_REASON,
      );
      // The box is the one change to the content: the override's value, from the override, and
      // never its reason. The check that each override shows passes.
      const regenerated = await read(page, id);
      const boxed = {
        ...content,
        lines: content.lines.map((l) =>
          l.ref === positionNumber
            ? { ...l, realization: { value, source: 'override' as const } }
            : l,
        ),
      };
      expect(regenerated.content).toEqual(boxed);
      expect(JSON.stringify(regenerated.content)).not.toContain(BOX_REASON);
      expect(regenerated.findings).toContainEqual(
        expect.objectContaining({ rule: 'QA-OVR-01', entityRef: positionNumber, passed: true }),
      );
      expect(failedOf(regenerated)).toHaveLength(failed.length);
      return { content: boxed, value };
    });

  /* ---- Who else reads it ---- */
  // Investor relations without the client: the package does not exist for them. A viewer is
  // told whom packages are for. The deal team reads it and is offered nothing it can use.
  if (outsider === undefined) throw new Error('every investor relations user reads this client');
  await switchTo(page, outsider.externalId, d);
  await page.goto(`/reporting/packages/${id}`);
  await expect(page.getByText('Package not found')).toBeVisible();
  await expect(page.getByTestId('package-gate')).toHaveCount(0);
  await switchTo(page, 'viewer.one', d);
  await page.goto(`/reporting/packages/${id}`);
  await expect(page.getByTestId('package-unavailable')).toContainText('not visible to your role');
  await openAs(page, 'deal.one', id);
  await expect(banner(page)).toContainText('QA failed');
  for (const button of await actions(page).getByRole('button').all())
    await expect(button).toBeDisabled();

  /* ---- The approver overrides the failed checks with a reason ---- */
  await openAs(page, APPROVER, id);
  await expect(actions(page).getByRole('button', { name: 'Regenerate' })).toBeDisabled();
  await actions(page).getByRole('button', { name: 'Override QA' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText(
    `The reason is recorded against all ${failed.length} failed checks of this run, with your name.`,
  );
  await animationsDone(page);
  await expectNoSeriousViolations(page);
  await dialog.getByRole('textbox', { name: /Reason/ }).fill(REASON);
  await dialog.getByRole('button', { name: 'Override QA' }).click();
  await expect(status(page)).toHaveText(
    `${WORDS} is now QA passed: ${failed.length} failed checks overridden (audited)`,
  );
  await expect(currentStep(page)).toContainText('QA passed by override');
  const override = page.getByTestId('package-override');
  await expect(override).toContainText(
    `${failed.length} failed checks overridden by ${userName(APPROVER)}`,
  );
  await expect(override).toContainText(`Reason: ${REASON}`);
  await expect(checkResults(page)).toHaveText(failed.map(() => 'Overridden'));
  const overridden = await read(page, id, APPROVER);
  expect(overridden.state).toBe('QAPassed');
  expect(overridden.qa).toMatchObject({ failed: failed.length, overridden: failed.length });
  for (const f of failedOf(overridden))
    expect(f.override).toMatchObject({ reason: REASON, approver: { name: userName(APPROVER) } });
  // The figures are those generated last: the override of the checks changes no line.
  expect(overridden.content).toEqual(box.content);

  /* ---- Investor relations submits; the approver approves and the hash shows ---- */
  await openAs(page, PREPARER, id);
  await expect(page.getByTestId('package-next')).toContainText(
    'sends it back to Draft with a reason',
  );
  await actions(page).getByRole('button', { name: 'Submit' }).click();
  await expect(status(page)).toHaveText(`${WORDS} is now In review (audited)`);
  await expect(currentStep(page)).toContainText('In review');
  // The preparer is not an approver: Approve names the role it needs.
  await expect(actions(page).getByRole('button', { name: 'Approve' })).toBeDisabled();

  await openAs(page, APPROVER, id);
  await expect(page.getByTestId('package-hash')).toHaveCount(0);

  /* ---- Before the approval: a review copy, a send back, and the way round again ---- */
  const approved =
    await test.step('an approver opens a review copy at In review, sends the package back with a reason, and it is generated, submitted and approved again', async () => {
      // The Files card lists a review copy of each file the package will have (decision 0031,
      // D19), marked as not approved and with no hash: none of them is kept.
      const inReview = await read(page, id, APPROVER);
      expect(inReview.files).toEqual([]);
      const copies = inReview.reviewCopies;
      const workbookCopy = copies[0];
      if (workbookCopy === undefined || copies.length < 3)
        throw new Error(
          'a gross package will have its workbook, its deck and a document per vehicle',
        );
      expect(copies.slice(0, 2).map((c) => c.format)).toEqual(['xlsx', 'pptx']);
      for (const copy of copies)
        expect(copy.fileName.endsWith(`-review.${copy.format}`)).toBe(true);
      const files = page.getByTestId('package-files');
      const listed = files.getByTestId('package-file');
      await expect(listed).toHaveCount(copies.length);
      await expect(files.getByTestId('package-file-review')).toHaveText(
        copies.map(() => REVIEW_COPY),
      );
      await expect(files.getByTestId('package-file-hash')).toHaveCount(0);
      // Download hands the browser the review copy under its own name: the cover says what it is
      // where the hash goes, and has no approval date.
      const copyRow = listed.first();
      const [copyDownload] = await Promise.all([
        page.waitForEvent('download'),
        copyRow.getByRole('button', { name: 'Download' }).click(),
      ]);
      expect(copyDownload.suggestedFilename()).toBe(workbookCopy.fileName);
      const copySheets = (
        await readWorkbook(await readFile(await copyDownload.path()), {
          inflateRaw: nodeInflateRaw,
        })
      ).sheets;
      const copyCover = copySheets.find((s) => s.name === 'Cover')?.rows ?? [];
      expect(copyCover).toContainEqual(['Content hash (SHA-256)', REVIEW_COPY]);
      expect(copyCover).toContainEqual(['Approved on', MISSING]);
      // Look inside reads the review copy and shows its cover on the page.
      await copyRow.getByRole('button', { name: 'Look inside' }).click();
      const copyInside = copyRow.getByTestId('file-inside');
      await copyInside.getByRole('tab', { name: 'Cover' }).click();
      await expect(copyInside.getByRole('tabpanel')).toContainText(REVIEW_COPY);
      expect((await read(page, id, APPROVER)).files).toEqual([]);

      // Found wrong, it goes back to Draft with a reason, in the dialog an override uses.
      await actions(page).getByRole('button', { name: 'Send back' }).click();
      const sendBack = page.getByRole('dialog');
      await expect(sendBack).toContainText(
        'The package goes back to Draft, to be generated and checked again. The reason is kept on the package with your name.',
      );
      await sendBack.getByRole('textbox', { name: /Reason/ }).fill(SEND_BACK_REASON);
      await sendBack.getByRole('button', { name: 'Send back' }).click();
      await expect(status(page)).toHaveText(`${WORDS} is now Draft (audited)`);
      await expect(currentStep(page)).toContainText('Draft');
      const history = page.getByRole('table', { name: 'Sent back' });
      await expect(history).toContainText(SEND_BACK_REASON);
      await expect(history).toContainText(userName(APPROVER));
      await expect(history).toContainText('In review');
      await expect(listed).toHaveCount(0);
      const sentBack = await read(page, id, APPROVER);
      expect(sentBack).toMatchObject({ state: 'Draft', files: [], reviewCopies: [] });
      expect(sentBack.sendBacks.map((b) => [b.by.name, b.from, b.reason])).toEqual([
        [userName(APPROVER), 'InReview', SEND_BACK_REASON],
      ]);

      // Generated again from the same record, the same checks fail: overridden, submitted and
      // approved again, and the Files card lists the files of that approval.
      await openAs(page, PREPARER, id);
      await actions(page).getByRole('button', { name: 'Generate' }).click();
      await expect(status(page)).toContainText(`${WORDS} is now QA failed`);
      expect(failedOf(await read(page, id)).length).toBe(failed.length);
      await openAs(page, APPROVER, id);
      await actions(page).getByRole('button', { name: 'Override QA' }).click();
      await page
        .getByRole('dialog')
        .getByRole('textbox', { name: /Reason/ })
        .fill(REASON);
      await page.getByRole('dialog').getByRole('button', { name: 'Override QA' }).click();
      await expect(status(page)).toContainText(`${WORDS} is now QA passed`);
      await openAs(page, PREPARER, id);
      await actions(page).getByRole('button', { name: 'Submit' }).click();
      await expect(status(page)).toHaveText(`${WORDS} is now In review (audited)`);
      await openAs(page, APPROVER, id);
      await expect(files.getByTestId('package-file-review')).toHaveCount(copies.length);
      await actions(page).getByRole('button', { name: 'Approve' }).click();
      await expect(status(page)).toHaveText(`${WORDS} is now Approved (audited)`);
      const again = await read(page, id, APPROVER);
      await expect(listed).toHaveCount(again.files.length);
      await expect(files.getByTestId('package-file-review')).toHaveCount(0);
      await expect(history).toContainText(SEND_BACK_REASON);
      return again;
    });
  expect(approved.state).toBe('Approved');
  expect(approved.reviewer?.name).toBe(userName(APPROVER));
  // The hash is taken over the content as stored, and the page shows it in full.
  expect(approved.contentHash).toBe(sha256(canonicalJson(approved.content)));
  expect(approved.content).toEqual(box.content);
  const hash = page.getByTestId('package-hash');
  await expect(hash).toContainText('Content hash (SHA-256)');
  await expect(hash).toContainText(approved.contentHash ?? 'no hash');
  await expect(hash).toContainText('Taken over everything this package shows, as approved.');
  await expect(page.getByTestId('package-gate')).toContainText(userName(APPROVER));
  // On a phone the approved page still fits its screen: the hash wraps instead of pushing the
  // page sideways (a table scrolls inside its own frame, the page itself never does).
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(hash).toBeVisible();
  // Asked until it holds: the shell takes its narrow layout a moment after the window does, and
  // one reading taken at once can still see the wide one.
  await expect
    .poll(
      () => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
      'the approved package page is wider than a 390px screen',
    )
    .toBeLessThanOrEqual(0);
  const hashBox = await hash.locator('.pb-pkg-hash-value').boundingBox();
  expect((hashBox?.x ?? 0) + (hashBox?.width ?? 0)).toBeLessThanOrEqual(390);
  await page.setViewportSize({ width: 1280, height: 720 });

  /* ---- The file of the approval: the Files card, the download read back, Look inside ---- */
  const file = approved.files[0];
  if (approved.files.length < 3 || file?.vehicleRef !== null)
    throw new Error(
      'an approved gross package has its workbook, its deck, then a document for each vehicle',
    );
  // The workbook is listed first; the summary deck and a Word document for each vehicle follow.
  const fileRows = page.getByTestId('package-files').getByTestId('package-file');
  await expect(fileRows).toHaveCount(approved.files.length);
  await expect(fileRows.nth(1)).toContainText('PowerPoint deck');
  await expect(fileRows.nth(2)).toContainText('Word document');
  const fileRow = fileRows.first();
  await expect(fileRow).toContainText(file.title);
  await expect(fileRow).toContainText('Excel workbook');
  await expect(fileRow).toContainText(`${new Intl.NumberFormat('en-US').format(file.bytes)} bytes`);
  await expect(fileRow).toContainText(file.fileName);
  await fileRow.getByRole('button', { name: 'Show the whole hash' }).click();
  await expect(fileRow.getByTestId('package-file-hash')).toHaveText(file.sha256);
  // Download hands the browser the bytes the approval kept, under the file's name.
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    fileRow.getByRole('button', { name: 'Download' }).click(),
  ]);
  expect(download.suggestedFilename()).toBe(file.fileName);
  await expect(status(page)).toHaveText(`Download started: ${file.fileName}`);
  const bytes = await readFile(await download.path());
  expect(bytes.length).toBe(file.bytes);
  expect(createHash('sha256').update(bytes).digest('hex')).toBe(file.sha256);
  // Read back, every figure is the string the package stores: one not on record is the
  // placeholder and never a zero (the break position has no begin NAV and no gain).
  const { sheets } = await readWorkbook(bytes, { inflateRaw: nodeInflateRaw });
  const rowsOf = (name: string): string[][] => sheets.find((s) => s.name === name)?.rows ?? [];
  const figures = rowsOf('Positions').slice(1);
  expect(figures.map((row) => [row[0], ...row.slice(4, 9)])).toEqual(
    content.lines.map((l) => [
      l.ref,
      l.beginNav ?? MISSING,
      l.contributions,
      l.distributions,
      l.gainLoss ?? MISSING,
      l.endNav ?? MISSING,
    ]),
  );
  expect(rowsOf('Client share').slice(1)).toHaveLength(content.clientLines.length);
  expect(rowsOf('Cover')).toContainEqual(['Content hash (SHA-256)', approved.contentHash]);
  expect(rowsOf('Cover')).toContainEqual([CLASSIFICATION]);
  // The page shows the same figures in millions: each end NAV of the file beside its position.
  const shownPositions = page.getByTestId('package-positions');
  for (const row of figures) {
    const [ref, endNav] = [row[0] ?? '', row[8] ?? ''];
    if (endNav === MISSING) continue;
    await expect(
      shownPositions.getByRole('row').filter({ hasText: ref }).getByRole('cell').nth(4),
    ).toContainText(usdM(endNav));
  }
  // Look inside reads the same file on the page: a tab per sheet, the cells as the file holds them.
  await fileRow.getByRole('button', { name: 'Look inside' }).click();
  const inside = fileRow.getByTestId('file-inside');
  await expect(inside.getByRole('tab')).toHaveText(sheets.map((s) => s.name));
  await expect(inside.getByRole('tab').first()).toHaveAttribute('aria-selected', 'true');
  await inside.getByRole('tab', { name: 'Positions' }).click();
  const insideRow = inside
    .getByRole('tabpanel')
    .getByRole('row')
    .filter({ hasText: positionNumber });
  await expect(insideRow.getByRole('cell').nth(4)).toHaveText(MISSING);
  await expect(insideRow.getByRole('cell').nth(8)).toHaveText(line.endNav);
  await expectNoSeriousViolations(page);
  // On a phone the open sheet scrolls inside its own frame and the page keeps its width.
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(inside).toBeVisible();
  await expect
    .poll(
      () => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
      'the package page with a sheet open is wider than a 390px screen',
    )
    .toBeLessThanOrEqual(0);
  await page.setViewportSize({ width: 1280, height: 720 });
  // Closed again before anybody else signs in: an open sheet is read anew for whoever takes the
  // page over, and that read would be on the trail under their name.
  await fileRow.getByRole('button', { name: 'Look inside' }).click();
  await expect(inside).toHaveCount(0);

  await test.step('the summary deck is listed under the workbook, and Look inside draws its slides at scale', async () => {
    const deck = approved.files[1];
    if (deck?.format !== 'pptx' || deck.vehicleRef !== null)
      throw new Error('the deck of a package is listed after its workbook, and is of no vehicle');
    const deckRow = fileRows.nth(1);
    await expect(deckRow).toContainText(deck.title);
    await expect(deckRow).toContainText(deck.fileName);
    await expect(deckRow.getByRole('button', { name: 'Download' })).toBeEnabled();
    await deckRow.getByRole('button', { name: 'Look inside' }).click();
    const slides = deckRow.getByTestId('file-inside');
    await expect(slides.getByRole('tab').first()).toHaveText('Slide 1');
    const opening = slides.getByRole('group', { name: `Slide 1 of ${deck.fileName}` });
    await expect(opening).toContainText(deck.title);
    await expect(opening).toContainText(client.name);
    // The second slide holds a row for each position: the figure the package stores, to the
    // cent, and a bar that starts where its track does and is never wider than it. A line with
    // no End NAV draws neither, so it never reads as zero.
    await slides.getByRole('tab', { name: 'Slide 2', exact: true }).click();
    const bars = slides.getByRole('group', { name: `Slide 2 of ${deck.fileName}` });
    await expect(bars).toContainText(positionNumber);
    await expect(bars).toContainText(usdExact(line.endNav ?? '').replace('$', ''));
    const frames = await bars.evaluate((svg) =>
      [...svg.querySelectorAll('rect[data-shape$=".bar"]')].map((bar) => {
        const name = bar.getAttribute('data-shape') ?? '';
        const track = svg.querySelector(`rect[data-shape="${name.replace(/bar$/, 'track')}"]`);
        const of = (shape: Element | null, a: string): number => Number(shape?.getAttribute(a));
        return {
          sameStart: of(bar, 'x') === of(track, 'x') && of(bar, 'y') === of(track, 'y'),
          share:
            of(track, 'width') > 0
              ? of(bar, 'width') / of(track, 'width')
              : of(bar, 'width') === 0
                ? 0
                : -1,
        };
      }),
    );
    expect(frames.length).toBeGreaterThan(0);
    expect(frames.every((frame) => frame.sameStart && frame.share >= 0 && frame.share <= 1)).toBe(
      true,
    );
    // The largest End NAV fills its track.
    expect(Math.max(...frames.map((frame) => frame.share))).toBe(1);
    await expectNoSeriousViolations(page);
    // On a phone the slide scrolls inside its own frame and the page keeps its width.
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(bars).toBeVisible();
    await expect
      .poll(
        () => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
        'the package page with a slide open is wider than a 390px screen',
      )
      .toBeLessThanOrEqual(0);
    await page.setViewportSize({ width: 1280, height: 720 });
    // The status slide holds the realization box of each position, the override's value for
    // the break position, and never the override's reason (decision 0031, S24). It follows as
    // many slides of End NAV as the client's positions need, so it is found by its heading.
    const slide = (n: number): Locator =>
      slides.getByRole('group', { name: `Slide ${n} of ${deck.fileName}`, exact: true });
    let at = 3;
    for (; ; at += 1) {
      await slides.getByRole('tab', { name: `Slide ${at}`, exact: true }).click();
      await expect(slide(at)).toBeVisible();
      if (((await slide(at).textContent()) ?? '').includes('Realization')) break;
    }
    const statusSlide = slide(at);
    await expect(statusSlide).toContainText(positionNumber);
    await expect(statusSlide).toContainText(BOX_WORDS[box.value]);
    await expect(statusSlide).not.toContainText(BOX_REASON);
    await deckRow.getByRole('button', { name: 'Look inside' }).click();
    await expect(slides).toHaveCount(0);
  });

  await test.step('the vehicle document generated after cites the statistic approved for the quarter end before', async () => {
    // The content records the statistic as it was cited, and each vehicle document prints it.
    expect(approved.content?.statistics).toEqual([
      {
        id: statistic.id,
        name: 'co_investments_completed',
        value: statistic.value,
        unit: 'count',
        asOf: statistic.asOf,
        expiresAt: statistic.expiresAt,
      },
    ]);
    const document = approved.files[2];
    if (document?.format !== 'docx')
      throw new Error('a gross package lists a Word document for each vehicle after its deck');
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      fileRows.nth(2).getByRole('button', { name: 'Download' }).click(),
    ]);
    const bytes = await readFile(await download.path());
    expect(createHash('sha256').update(bytes).digest('hex')).toBe(document.sha256);
    const layout = await readDocumentLayout(bytes, { inflateRaw: nodeInflateRaw });
    const rows = layout.blocks.flatMap((block) =>
      block.kind === 'table' ? block.rows.map((row) => row.map((cell) => cell.text)) : [],
    );
    expect(rows).toContainEqual([
      'Firm co-investments completed',
      `${statistic.value} as of ${shownDate(statistic.asOf)}`,
    ]);
  });

  /* ---- Investor relations releases; the page is read only ---- */
  await openAs(page, PREPARER, id);
  await actions(page).getByRole('button', { name: 'Release' }).click();
  await expect(status(page)).toHaveText(`${WORDS} is now Released (audited)`);
  await expect(banner(page)).toContainText('Released');
  await expect(currentStep(page)).toContainText('Released');
  await expect(actions(page)).toHaveCount(0);
  // Nothing moves it any more; what was sent back can be taken away as a file, as every table can.
  await expect(page.getByTestId('package-gate').getByRole('button')).toHaveText(['Download']);
  await expect(page.getByTestId('package-next')).toContainText('Released packages are read only.');
  const released = await read(page, id);
  expect(released).toMatchObject({
    state: 'Released',
    contentHash: approved.contentHash,
    releasedBy: { name: userName(PREPARER) },
  });
  expect(released.content).toEqual(box.content);
  await expectNoSeriousViolations(page);
  // A command sent past the page is refused by the API: nothing leaves Released.
  const late = await page.request.post(`${BASE}/${id}/commands`, {
    headers: {
      authorization: `Bearer ${PREPARER}`,
      'if-match': `"${released.rowVersion}"`,
      'idempotency-key': `packages-journey-${id}`,
    },
    data: { command: 'regenerate' },
  });
  expect(late.status()).toBe(409);

  // The distribution log (decision 0031 D27): investor relations of the client record that a kept
  // file was sent, and the card lists it with the version and the day. The product sends nothing.
  await test.step('investor relations record a file sent, and the Distribution card lists it', async () => {
    const card = page.getByTestId('package-distributions');
    await expect(card).toContainText('No file recorded as sent yet');
    await card.getByRole('button', { name: 'Record a distribution' }).click();
    const record = page.getByTestId('package-distribution-form');
    await record.getByRole('combobox', { name: 'File' }).click();
    await page
      .getByRole('option', { name: 'Quarterly report (Excel workbook)', exact: true })
      .click();
    await record.getByRole('textbox', { name: 'Sent to' }).fill('Avery Lindqvist');
    await record.getByRole('button', { name: 'Record', exact: true }).click();
    await expect(status(page)).toContainText('was recorded as sent on');
    await expect(status(page)).not.toContainText('Avery Lindqvist');
    await expect(record).toHaveCount(0);
    const listed = card.getByTestId('package-distribution');
    await expect(listed).toHaveCount(1);
    await expect(listed).toContainText('Avery Lindqvist');
    await expect(listed).toContainText('Excel workbook');
    await expect(listed).toContainText(`Version ${released.version}`);
    await expect(listed).toContainText(`Recorded by ${userName(PREPARER)}`);
    await expectNoSeriousViolations(page);
  });

  // The way to its corrected version, for whoever may start a package: the list opens its start
  // form with this package's client, quarter and basis, and asks for the reason.
  await page
    .getByTestId('package-correct')
    .getByRole('link', { name: 'Start a corrected version' })
    .click();
  await expect(page).toHaveURL(new RegExp(`/reporting/packages\\?correct=${id}$`));
  await expect(form.getByRole('combobox', { name: 'Client' })).toHaveText(client.name);
  await expect(form.getByRole('combobox', { name: 'Quarter' })).toHaveText(shownQuarter(quarter));
  await expect(form.getByRole('combobox', { name: 'Basis' })).toHaveText('Gross');
  await expect(form.getByRole('textbox', { name: 'Reason for the new version' })).toBeVisible();
  await expect(form).toContainText('Version 1 was released');
  // While the form is open its own button is the only one that starts a package.
  await expect(
    page.getByTestId('packages-card').getByRole('button', { name: 'Start package' }),
  ).toHaveCount(0);
  await form.getByRole('button', { name: 'Cancel' }).click();
  await expect(form).toHaveCount(0);

  // The list: one row for the package, Released, its checks said as overridden. A new version
  // of it asks for a reason; the journey starts none, so nothing is left in progress.
  await page.goto('/reporting/packages');
  const listRow = page
    .getByRole('table', { name: 'Client packages' })
    .getByRole('row')
    .filter({ hasText: client.name })
    .filter({ hasText: shownQuarter(quarter) })
    .filter({ hasText: 'Gross' });
  await expect(listRow).toHaveCount(1);
  await expect(listRow).toContainText('Released');
  await expect(listRow).toContainText(`${failed.length} failed, overridden`);
  await expect(listRow).toContainText(userName(PREPARER));
  await expectNoSeriousViolations(page);
  await expectFilesOf(page, ['Client packages']);
  await page.getByTestId('packages-card').getByRole('button', { name: 'Start package' }).click();
  await form.getByRole('combobox', { name: 'Client' }).click();
  await page.getByRole('option', { name: client.name, exact: true }).click();
  await form.getByRole('combobox', { name: 'Basis' }).click();
  await page.getByRole('option', { name: 'Gross', exact: true }).click();
  await expect(form.getByRole('textbox', { name: 'Reason for the new version' })).toBeVisible();
  await expect(form).toContainText('Version 1 was released');
  await expect(form.getByRole('button', { name: 'Start new version' })).toBeEnabled();
  await form.getByRole('button', { name: 'Cancel' }).click();
  await expect(form).toHaveCount(0);

  /* ---- The audit trail ---- */
  await switchTo(page, 'audit.one', d);
  const audit = await apiCall(
    page,
    'GET',
    `/api/v1/audit/events?entity=rpt.package&entityId=${id}&limit=200`,
    'audit.one',
    auditPage,
  );
  const who = (action: string): (string | null)[] =>
    audit.items.filter((e) => e.action === `report_package.${action}`).map((e) => e.actorName);
  expect(who('create')).toEqual([userName(PREPARER)]);
  // Twice round: the send back at In review sent it back to be generated and checked again.
  expect(who('generate')).toEqual([userName(PREPARER), userName(PREPARER)]);
  expect(who('overrideQa')).toEqual([userName(APPROVER), userName(APPROVER)]);
  expect(who('submit')).toEqual([userName(PREPARER), userName(PREPARER)]);
  expect(who('send_back')).toEqual([userName(APPROVER)]);
  expect(who('approve')).toEqual([userName(APPROVER)]);
  // The review copy was made twice, for its download and for Look inside, and kept never.
  expect(who('review_copy')).toEqual([userName(APPROVER), userName(APPROVER)]);
  expect(audit.items.find((e) => e.action === 'report_package.send_back')?.reason).toBe(
    SEND_BACK_REASON,
  );
  // The download and Look inside each read the workbook once, Look inside the deck once and the
  // download of a vehicle document once, and each read is on the trail.
  expect(who('file_download')).toEqual([
    userName(APPROVER),
    userName(APPROVER),
    userName(APPROVER),
    userName(APPROVER),
  ]);
  expect(who('release')).toEqual([userName(PREPARER)]);
  expect(audit.items.find((e) => e.action === 'report_package.overrideQa')?.reason).toBe(REASON);
  await page.goto('/admin/audit');
  const events = page.getByRole('table', { name: 'Audit events' }).getByRole('row');
  // One override for each round of checks, both with the approver's reason.
  const overrideEvent = events
    .filter({ has: page.locator(`a[href="/reporting/packages/${id}"]`) })
    .filter({ hasText: 'Client package passed over a failed check' });
  await expect(overrideEvent).toHaveCount(2);
  for (const event of await overrideEvent.all()) {
    await expect(event).toContainText(userName(APPROVER));
    await expect(event).toContainText(REASON);
  }
  // The auditor reads the released package as it was approved, and is offered nothing.
  await page.goto(`/reporting/packages/${id}`);
  await expect(page.getByTestId('package-hash')).toContainText(approved.contentHash ?? 'no hash');
  await expect(actions(page)).toHaveCount(0);
  await expect(page.getByTestId('package-correct')).toHaveCount(0);
  await expectFilesOf(page, [
    'Sent back',
    'Checks',
    'Positions',
    'Overrides',
    // A mark carried from the quarter before has one, and another journey may have locked a newer.
    ...((approved.content?.footnotes.length ?? 0) === 0 ? [] : ['Footnotes']),
    'Client share',
    'Change log',
    'Overrides set or withdrawn',
  ]);

  /* ---- The weekly report keeps files of its own (decision 0031, D29): operations issue it,
     and the issue's page lists a PDF and a workbook, each the bytes that were kept ---- */
  await test.step('operations issue the weekly report, and the issue keeps a PDF and a workbook', async () => {
    await switchTo(page, 'ops.one', d);
    await page.goto('/reporting');
    await page.getByRole('button', { name: 'Issue this report' }).click();
    const list = page.getByRole('table', { name: 'Issued reports' });
    const newest = list.getByRole('row').nth(1);
    await expect(newest).toContainText('PDF, Excel workbook');
    // The issue is named by its as-of date and its issue time, to the second in UTC, and by no
    // number: nothing in the sentence that confirms it or in the list says a version (decision
    // 0031, D29 as amended, the version).
    const status = page.getByTestId('issue-status');
    await expect(status).toContainText(
      /Issued the report as of [A-Z][a-z]{2} \d{1,2}, \d{4} on [A-Z][a-z]{2} \d{1,2}, \d{4} \d{2}:\d{2}:\d{2} UTC\./,
    );
    await expect(status).not.toContainText(/version/i);
    await expect(list).not.toContainText(/version/i);
    // Its issuer, outside the wall, is told in words that it holds all the positions they can
    // read, and nothing says how many are on record (decision 0031, D29 as amended; SEC-5.3).
    await expect(status).toContainText(/It holds all \d+ positions you can read\./);
    await expect(newest).toContainText(/All \d+ you can read/);
    await expect(newest).not.toContainText(/of the|on record/);
    await newest.getByRole('link').click();
    await page.waitForURL(/\/reporting\/issues\/[0-9a-f-]{36}$/);
    const issued = await apiCall(
      page,
      'GET',
      `/api/v1/reports/weekly/issues/${new URL(page.url()).pathname.split('/').pop() ?? ''}`,
      'ops.one',
      weeklyIssueDetail,
    );
    expect(issued.positionsReadable).toBe(issued.positionsHeld);
    // Its answer holds no number, its files are named by its as-of date and its issue time, and
    // its page names it by the same time.
    const answer = await apiCall(
      page,
      'GET',
      `/api/v1/reports/weekly/issues/${issued.id}`,
      'ops.one',
      z.record(z.string(), z.unknown()),
    );
    expect(answer).not.toHaveProperty('version');
    const stamp = `${issued.issuedAt.slice(0, 10).replace(/-/g, '')}-${issued.issuedAt.slice(11, 19).replace(/:/g, '')}-utc`;
    expect(issued.files.map((f) => f.fileName).sort()).toEqual([
      `weekly-report-${issued.asOf}-issued-${stamp}.pdf`,
      `weekly-report-${issued.asOf}-issued-${stamp}.xlsx`,
    ]);
    const issueTime = `${dateWords(issued.issuedAt.slice(0, 10))} ${issued.issuedAt.slice(11, 19)} UTC`;
    const header = page.getByTestId('weekly-issue-header');
    await expect(header).toContainText(`Issue time ${issueTime}`);
    await expect(header).not.toContainText(/version/i);
    const record = page.getByTestId('weekly-issue-record');
    await expect(record).toContainText(
      `It holds all ${issued.positionsHeld} positions you can read as of `,
    );
    await expect(record).not.toContainText(/of the|on record/);
    const kept = page.getByTestId('weekly-issue-files').getByTestId('package-file');
    await expect(kept).toHaveCount(2);
    const pdf = issued.files.find((f) => f.format === 'pdf');
    if (pdf === undefined) throw new Error('an issue keeps a PDF');
    const pdfRow = kept.filter({ hasText: pdf.fileName });
    // Download hands the browser the bytes the issue kept, under the file's name.
    const [pdfDownload] = await Promise.all([
      page.waitForEvent('download'),
      pdfRow.getByRole('button', { name: 'Download' }).click(),
    ]);
    expect(pdfDownload.suggestedFilename()).toBe(pdf.fileName);
    const pdfBytes = await readFile(await pdfDownload.path());
    expect(pdfBytes.length).toBe(pdf.bytes);
    expect(createHash('sha256').update(pdfBytes).digest('hex')).toBe(pdf.sha256);
    // Read back, the PDF prints the amount invested the issue stores digit for digit, its whole
    // part in groups of three, and Look inside draws the same pages on the page. The amount
    // invested is the figure every run has: the pooled NAV is null, and prints no figure, once a
    // journey before this one has closed a deal into a position with no Locked valuation (rule
    // 10), which is the order the whole suite runs in. Where the issue stores a NAV, it is read
    // back the same way.
    const read = await readPdf(pdfBytes, { inflate: nodeInflate });
    const grouped = (figure: string): string => {
      const [whole = '', cents = ''] = figure.split('.');
      const groups: string[] = [];
      for (let end = whole.length; end > 0; end -= 3)
        groups.unshift(whole.slice(Math.max(0, end - 3), end));
      return `${groups.join(',')}.${cents}`;
    };
    const printed = read.pages.flatMap((p) => p.runs.map((run) => run.text));
    // Version 4, as version 3 did, prints the positions the issue holds and no count of the
    // positions on record: the label versions 1 and 2 print it under is gone. The label, not the
    // bare words: in the whole suite an earlier journey leaves a position with no Locked
    // valuation, and the report rightly notes "No Locked valuation on record" for it.
    expect(printed.join(' ')).toContain('Positions held');
    expect(printed.join(' ')).not.toContain('Positions on record');
    // And it prints the issue time, to the second in UTC, where version 3 printed the version.
    expect(read.pages[0]?.text).toContain(`Issue time ${issueTime}`);
    expect(read.pages[0]?.text).not.toMatch(/\bVersion\b/);
    const { invested, nav } = issued.report.summary;
    if (invested === null) throw new Error('an issue of held positions stores the amount invested');
    expect(printed).toContain(grouped(invested));
    if (nav !== null) expect(printed).toContain(grouped(nav));
    await pdfRow.getByRole('button', { name: 'Look inside' }).click();
    await expect(pdfRow.getByTestId('file-inside').getByRole('tab')).toHaveCount(read.pageCount);
    await expect(pdfRow.getByRole('group', { name: `Page 1 of ${pdf.fileName}` })).toContainText(
      grouped(invested),
    );
  });

  /* ---- Version 2 of both weekly templates (decision 0031, As built: S38), and version 4 that an
     issue keeps since it is named by its issue time (version 3 since the amendment of D29 before
     it): the issue's page shows the pipeline section and the schedule, and its workbook holds a
     sheet for each ---- */
  await test.step('the issued report shows the pipeline section and the schedule, and Look inside its workbook lists their sheets', async () => {
    const issueId = new URL(page.url()).pathname.split('/').pop() ?? '';
    const issued = await apiCall(
      page,
      'GET',
      `/api/v1/reports/weekly/issues/${issueId}`,
      'ops.one',
      weeklyIssueDetail,
    );
    const schedule = issued.report.schedule;
    if (schedule === undefined) throw new Error('an issue of content version 2 holds a schedule');
    const numbers = schedule.flatMap((v) => v.lines.map((l) => l.investmentNumber));
    expect(numbers.length).toBeGreaterThan(0);
    await expect(
      page.getByTestId('weekly-pipeline').getByRole('heading', { level: 2 }),
    ).toContainText('Pipeline');
    const shownSchedule = page.getByTestId('weekly-schedule');
    await expect(shownSchedule.getByRole('heading', { level: 2 })).toContainText(
      'Schedule of investments',
    );
    for (const n of numbers)
      await expect(shownSchedule.getByRole('row').filter({ hasText: n })).toHaveCount(1);
    expect(issued.files.map((f) => `${f.format} v${f.templateVersion}`).sort()).toEqual([
      'pdf v4',
      'xlsx v4',
    ]);
    const workbook = issued.files.find((f) => f.format === 'xlsx');
    if (workbook === undefined) throw new Error('an issue keeps a workbook');
    const workbookRow = page
      .getByTestId('weekly-issue-files')
      .getByTestId('package-file')
      .filter({ hasText: workbook.fileName });
    await workbookRow.getByRole('button', { name: 'Look inside' }).click();
    const inside = workbookRow.getByTestId('file-inside');
    await expect(inside.getByRole('tab')).toHaveText([
      'Summary',
      'Totals',
      'Vehicles',
      'Movers',
      'Stale valuations',
      'Capital activity',
      'Pipeline',
      'Live deals',
      'Closed or passed',
      'Schedule of investments',
      'Positions',
      'Commentary',
      'Notes',
    ]);
    // The schedule's sheet holds a row for each position the page lists under its vehicle.
    await inside.getByRole('tab', { name: 'Schedule of investments' }).click();
    const sheet = inside.getByRole('tabpanel');
    for (const n of numbers)
      await expect(sheet.getByRole('row').filter({ hasText: n })).toHaveCount(1);
  });
});
