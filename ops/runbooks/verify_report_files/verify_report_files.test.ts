import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { schema, withUserContext } from '@pb/db';
import type { DbHandle } from '@pb/db';
import { createTestDb } from '@pb/db/testing';
import type { ReportTemplate } from '@pb/report-engine';
import {
  CLIENT_NAME,
  COMPANIES,
  DECK,
  DOCUMENT,
  FUND_ONE,
  FUND_TWO,
  KeptFilesFixture,
  WORKBOOK,
  idOf,
} from './fixtures.js';
import type { Kept } from './fixtures.js';
import { RUNBOOK, renderersFromConfig, verifyReportFiles } from './verify_report_files.js';
import type { ReportFileRenderers, VerifyReportFilesReport } from './verify_report_files.js';

/*
 * The runbook that verifies kept files (docs/15 section 4, decision 0031 "As built: Group B")
 * on the seeded database of the tests, with kept files planted by the fixtures.
 */

const CONFIG_DIR = new URL('../../../config/', import.meta.url).pathname;

let handle: DbHandle;
let renderers: ReportFileRenderers;
let fixture: KeptFilesFixture;

/** Every row of the tables a verification could touch, and the counts of the trails, as one digest. */
async function fingerprint(): Promise<string> {
  const [row] = await handle.query<{ digest: string }>(`
    select md5(string_agg(t, '|' order by t)) as digest from (
      select 'file ' || id || ' ' || sha256 || ' ' || md5(bytes) || ' ' || row_version || ' ' || updated_at::text as t from rpt.report_file
      union all select 'package ' || id || ' ' || state || ' ' || coalesce(content_hash, '-') || ' ' || md5(coalesce(content::text, '')) || ' ' || row_version || ' ' || updated_at::text from rpt.package
      union all select 'issue ' || id || ' ' || row_version || ' ' || updated_at::text from rpt.weekly_issue
      union all select 'audit ' || count(*)::text from audit.event
      union all select 'history ' || count(*)::text from rpt.package_history
    ) as rows`);
  return row!.digest;
}

/** Every leaf of a report: a count, a flag, the runbook's name, or a kept file's id. */
function leavesOf(value: unknown): unknown[] {
  if (Array.isArray(value)) return value.flatMap(leavesOf);
  if (typeof value === 'object' && value !== null) return Object.values(value).flatMap(leavesOf);
  return [value];
}

beforeAll(async () => {
  handle = await createTestDb();
  renderers = renderersFromConfig(CONFIG_DIR);
  fixture = await KeptFilesFixture.seed(handle, renderers);
});
afterAll(async () => {
  await handle.close();
});

describe('verify_report_files', () => {
  it('on the seeded database, which keeps no file, reports none and nothing wrong', async () => {
    const report = await verifyReportFiles(handle, renderers);
    expect(report).toEqual({
      runbook: RUNBOOK,
      files: 0,
      hashMismatched: [],
      rendered: 0,
      renderMatched: 0,
      renderMismatched: [],
      notReproducible: [],
      notRendered: { templateNotInConfig: 0, contentReplaced: 0 },
      ok: true,
    });
  });

  describe('with approvals, approvals sent back and weekly issues kept', () => {
    /** An approval with its workbook kept under a hash that is not its bytes'. */
    let wrongHash: Kept[];
    /** An approval sent back, its deck kept with one byte changed and the hash of what was kept. */
    let sentBack: Kept[];
    /** An approval sent back and generated again, a document of its kept under a wrong hash. */
    let replaced: Kept[];
    /** The approval the package holds now, of the content generated again. */
    let current: Kept[];
    /** An issue of content version 1, its files made from version 1 of the weekly templates. */
    let weeklyOne: Kept[];
    /** An issue of content version 2, with its pipeline and its schedule, made from version 2. */
    let weeklyTwo: Kept[];
    /** An issue of content version 2 made after the amendment of D29, from version 3. */
    let weeklyThree: Kept[];
    /** An issue of content version 2 named by its issue time and no number, from version 4. */
    let weeklyFour: Kept[];
    let report: VerifyReportFilesReport;

    beforeAll(async () => {
      const first = await fixture.draftPackage('2025-03-31');
      wrongHash = await fixture.approve(
        first,
        fixture.packageContent('2025-03-31', '400000.00', '4400000.00'),
        '2025-05-12T15:00:00.000Z',
        { wrongHash: [WORKBOOK, null] },
      );
      const second = await fixture.draftPackage('2025-06-30');
      sentBack = await fixture.approve(
        second,
        fixture.packageContent('2025-06-30', '250000.00', '4250000.00'),
        '2025-08-12T15:00:00.000Z',
        { alter: [DECK, null] },
      );
      await fixture.sendBack(second);
      const third = await fixture.draftPackage('2024-12-31', 2);
      replaced = await fixture.approve(
        third,
        fixture.packageContent('2024-12-31', '-150000.00', '3850000.00'),
        '2025-02-10T15:00:00.000Z',
        { wrongHash: [DOCUMENT, '2'] },
      );
      await fixture.sendBack(third);
      current = await fixture.approve(
        third,
        fixture.packageContent('2024-12-31', '-175000.00', '3825000.00'),
        '2025-02-12T15:00:00.000Z',
      );
      weeklyOne = await fixture.issueWeekly(1);
      weeklyTwo = await fixture.issueWeekly(2);
      weeklyThree = await fixture.issueWeekly(3);
      weeklyFour = await fixture.issueWeekly(4);
      report = await verifyReportFiles(handle, renderers);
    });

    it('reads every kept file, of packages and of weekly issues: a workbook, a deck and a document per vehicle for each approval, a workbook and a PDF for each issue', () => {
      for (const kept of [wrongHash, sentBack, replaced, current]) {
        expect(kept.map((k) => [k.code, k.vehicleRef]).sort()).toEqual(
          [
            [DECK, null],
            [WORKBOOK, null],
            [DOCUMENT, '1'],
            [DOCUMENT, '2'],
          ].sort(),
        );
      }
      for (const weekly of [weeklyOne, weeklyTwo, weeklyThree, weeklyFour])
        expect(weekly.map((k) => k.code).sort()).toEqual(['weekly_pdf', 'weekly_workbook']);
      expect(report.files).toBe(24);
      // Every file is accounted for once: made again, not reproducible, or checked by its hash alone.
      expect(
        report.rendered +
          report.notReproducible.length +
          report.notRendered.templateNotInConfig +
          report.notRendered.contentReplaced,
      ).toBe(report.files);
    });

    it('a file whose stored hash is wrong is named', () => {
      expect(report.hashMismatched).toEqual(
        [idOf(wrongHash, WORKBOOK), idOf(replaced, DOCUMENT, '2')].sort(),
      );
      expect(report.ok).toBe(false);
    });

    it('a file of a template version still in config renders to the same bytes', () => {
      // Twenty files are made again: each approval the content of which the package still
      // holds, the two of each issue, and the workbook whose hash is wrong, for its bytes are right.
      expect(report.rendered).toBe(20);
      expect(report.renderMatched).toBe(19);
      expect(report.renderMismatched).toEqual([idOf(sentBack, DECK)]);
      expect(report.notReproducible).toEqual([]);
      expect(report.notRendered).toEqual({ templateNotInConfig: 0, contentReplaced: 4 });
    });

    it('the files of an issue of each template version, 1, 2, 3 and 4, are each made again from their own template version, to the same bytes', async () => {
      const kept = await handle.db
        .select({ id: schema.reportFile.id, templateVersion: schema.reportFile.templateVersion })
        .from(schema.reportFile);
      const versionOf = new Map(kept.map((k) => [k.id, k.templateVersion]));
      for (const k of weeklyOne) expect(versionOf.get(k.id)).toBe(1);
      for (const k of weeklyTwo) expect(versionOf.get(k.id)).toBe(2);
      for (const k of weeklyThree) expect(versionOf.get(k.id)).toBe(3);
      for (const k of weeklyFour) expect(versionOf.get(k.id)).toBe(4);
      // The issues made since the amendment of D29 keep no count of the positions on record
      // (migration 0039), and their files are made again all the same: versions 3 and 4 print none.
      const counts = await handle.db
        .select({ onRecord: schema.weeklyIssue.positionsOnRecord })
        .from(schema.weeklyIssue)
        .orderBy(schema.weeklyIssue.asOf);
      expect(counts.map((c) => c.onRecord)).toEqual([2, 2, null, null]);
      const named = new Set([
        ...report.renderMismatched,
        ...report.notReproducible,
        ...report.hashMismatched,
      ]);
      for (const k of [...weeklyOne, ...weeklyTwo, ...weeklyThree, ...weeklyFour])
        expect(named.has(k.id), k.code).toBe(false);
    });

    it('a file of versions 1 to 3 keeps the name its version gave it, and one of version 4 is named by its issue time, to the second', () => {
      const names = (kept: Kept[]) => kept.map((k) => k.fileName).sort();
      for (const [kept, asOf] of [
        [weeklyOne, '2025-07-11'],
        [weeklyTwo, '2025-07-18'],
        [weeklyThree, '2025-07-25'],
      ] as const)
        expect(names(kept)).toEqual([
          `weekly-report-${asOf}-v1.pdf`,
          `weekly-report-${asOf}-v1.xlsx`,
        ]);
      expect(names(weeklyFour)).toEqual([
        'weekly-report-2025-08-01-issued-20250801-160427-utc.pdf',
        'weekly-report-2025-08-01-issued-20250801-160427-utc.xlsx',
      ]);
    });

    it('a kept file is made again with its own template version, whatever newer version stands beside it in config', async () => {
      const newer = renderers.templates.templates
        .filter((t) => t.code === DECK || t.code === DOCUMENT || t.code === 'weekly_pdf')
        .map((t): ReportTemplate => ({ ...t, version: t.version + 1, title: `${t.title} two` }));
      const withNewer = {
        ...renderers,
        templates: {
          ...renderers.templates,
          templates: [...renderers.templates.templates, ...newer],
        },
      };
      const again = await verifyReportFiles(handle, withNewer);
      expect(again.renderMatched).toBe(19);
      expect(again.renderMismatched).toEqual([idOf(sentBack, DECK)]);
      expect(again.notReproducible).toEqual([]);
    });

    it('a file whose template version has left config is checked by its hash alone', async () => {
      const withoutDeck = {
        ...renderers,
        templates: {
          ...renderers.templates,
          templates: renderers.templates.templates.filter((t) => t.code !== DECK),
        },
      };
      const again = await verifyReportFiles(handle, withoutDeck);
      // The decks of the three approvals whose content is still held are not made again.
      expect(again.notRendered).toEqual({ templateNotInConfig: 3, contentReplaced: 4 });
      expect(again.rendered).toBe(17);
      expect(again.renderMatched).toBe(17);
      expect(again.renderMismatched).toEqual([]);
      expect(again.hashMismatched).toEqual(report.hashMismatched);
    });

    it('a file of a sent-back approval is still checked: no person reads it, the runbook does', async () => {
      // Sent back with its content kept: made again from that content with the lock of the
      // approval it was kept at, so the deck changed after it was made is named.
      expect(report.renderMismatched).toContain(idOf(sentBack, DECK));
      // Sent back and generated again: the content it was made from is no longer the package's,
      // so its four files are checked by their hash, and the one whose hash is wrong is named.
      expect(report.notRendered.contentReplaced).toBe(4);
      expect(report.hashMismatched).toContain(idOf(replaced, DOCUMENT, '2'));
      // An approver reads no file of an approval the package no longer holds (migration 0032).
      const read = await withUserContext(
        handle.db,
        { userId: fixture.people.approver, roles: ['approver'] },
        (tx) => tx.select({ id: schema.reportFile.id }).from(schema.reportFile),
      );
      const readable = new Set(read.map((r) => r.id));
      for (const kept of [...sentBack, ...replaced]) expect(readable.has(kept.id)).toBe(false);
      for (const kept of current) expect(readable.has(kept.id)).toBe(true);
    });

    it('the report holds counts and ids and no content', () => {
      const weekly = [...weeklyOne, ...weeklyTwo, ...weeklyThree, ...weeklyFour];
      const all = [...wrongHash, ...sentBack, ...replaced, ...current, ...weekly];
      const ids = new Set(all.map((k) => k.id));
      for (const leaf of leavesOf(report)) {
        if (typeof leaf === 'number') expect(Number.isInteger(leaf) && leaf >= 0).toBe(true);
        else if (typeof leaf === 'string')
          expect(leaf === RUNBOOK || ids.has(leaf), leaf).toBe(true);
        else expect(typeof leaf).toBe('boolean');
      }
      const text = JSON.stringify(report);
      const { deal } = fixture;
      const names = [CLIENT_NAME, ...COMPANIES, FUND_ONE, FUND_TWO, ...fixture.refs];
      names.push(deal.name, deal.companyName, deal.sponsorName);
      for (const held of [...names, ...all.map((k) => k.fileName)])
        expect(text).not.toContain(held);
      for (const figure of ['4400000', '4250000', '3825000', '2600000'])
        expect(text).not.toContain(figure);
    });

    it('it changes nothing', async () => {
      const before = await fingerprint();
      const again = await verifyReportFiles(handle, renderers);
      expect(await fingerprint()).toBe(before);
      expect(again).toEqual(report);
    });
  });
});
