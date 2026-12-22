import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { readLayout, readWorkbook } from '@pb/xlsx';
import { nodeInflateRaw } from '@pb/xlsx/node';
import { readZipDirectory, readZipEntry } from '@pb/xlsx/package';
import {
  CHANGED_ISSUE,
  CHANGED_ISSUE_LOCK,
  FIXED_ISSUE,
  FIXED_ISSUE_LOCK,
  PREPARED_FOR,
} from './fixtures/weekly-content.js';
import type { FixtureContent } from './fixtures/weekly-content.js';
import { workbookGeometry } from './geometry.js';
import { FileNotWritableError, XLSX_MEDIA_TYPE, parseFileMaxBytes } from './render.js';
import type { RenderedFile } from './render.js';
import type { ReportTemplate, ReportTemplateFile } from './template.js';
import { issueLockOf, weeklyFileRenderer, weeklyTemplatesOf } from './weekly-file.js';
import type { IssueLock } from './weekly-file.js';

/*
 * The workbook of a weekly issue and its locks (decision 0031, D8 and D29; docs/04 M12: "every
 * figure ties to the data snapshot at issue time (automated tie-out)"). The fixtures are
 * hand-built contents with fictional names; the snapshots beside this file are version 1 of
 * weekly_workbook, and a change to any of them is a change a reader of an issue would see.
 */

const config = (name: string): unknown =>
  JSON.parse(readFileSync(new URL(`../../../config/${name}`, import.meta.url), 'utf8'));
const snapshot = (name: string): string =>
  readFileSync(new URL(`./__snapshots__/weekly_workbook.v1.${name}`, import.meta.url), 'utf8');

const TEMPLATES = config('report_templates.json') as ReportTemplateFile;
const V1 = TEMPLATES.templates.find((t) => t.code === 'weekly_workbook' && t.version === 1)!;
const MISSING = (config('brand.json') as { missingValue: string }).missingValue;
const MAX_BYTES = parseFileMaxBytes(
  (config('definitions.json') as { reporting: { fileMaxBytes?: unknown } }).reporting.fileMaxBytes,
);
const render = weeklyFileRenderer({ maxBytes: MAX_BYTES, missing: MISSING });

const sha256 = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');
const read = { inflateRaw: nodeInflateRaw };

function file(
  content: FixtureContent = FIXED_ISSUE,
  lock: IssueLock = FIXED_ISSUE_LOCK,
): RenderedFile {
  const result = render(content, V1, lock);
  if ('refused' in result) throw new Error(`refused: ${result.refused}`);
  return result;
}
const geometryOf = async (bytes: Uint8Array) => workbookGeometry(await readLayout(bytes, read), V1);
const gridOf = async (bytes: Uint8Array) => (await readWorkbook(bytes, read)).sheets;

/** The rows under the header of a sheet's table. */
async function tableOf(bytes: Uint8Array, name: string): Promise<string[][]> {
  return (await gridOf(bytes)).find((s) => s.name === name)?.rows.slice(1) ?? [];
}
/** The summary sheet's fields: what stands beside each label. */
async function fieldsOf(bytes: Uint8Array): Promise<Map<string, string>> {
  const rows = (await gridOf(bytes))[0]?.rows ?? [];
  return new Map(rows.filter((row) => row.length > 1).map((row) => [row[0]!, row[1]!]));
}
const figure = (value: string | null): string => value ?? MISSING;

describe('the workbook of a weekly issue', () => {
  it('the same content gives the same bytes twice, and the hash on record', () => {
    const once = file();
    const again = render(structuredClone(FIXED_ISSUE), structuredClone(V1), {
      ...FIXED_ISSUE_LOCK,
    });
    expect('refused' in again ? null : sha256(again.bytes)).toBe(sha256(once.bytes));
    expect(sha256(once.bytes)).toBe(snapshot('sha256').trim());
    // The as-of date and the version, and no person.
    expect(once.fileName).toBe('weekly-report-2025-07-11-v1.xlsx');
    expect(once.mediaType).toBe(XLSX_MEDIA_TYPE);
  });

  it('geometry snapshot: the layout read back equals the snapshot of version 1', async () => {
    expect(await geometryOf(file().bytes)).toEqual(JSON.parse(snapshot('geometry.json')));
  });

  it('layout lock: changed figures, added rows and removed rows give the same geometry', async () => {
    const changed = file(CHANGED_ISSUE, CHANGED_ISSUE_LOCK);
    expect(sha256(changed.bytes)).not.toBe(sha256(file().bytes));
    expect(await geometryOf(changed.bytes)).toEqual(JSON.parse(snapshot('geometry.json')));
    // No row at all leaves every table at its header, and the geometry where it was.
    const empty: FixtureContent = {
      ...FIXED_ISSUE,
      lines: [],
      report: {
        ...FIXED_ISSUE.report,
        byVehicle: [],
        movers: [],
        staleValuations: [],
        capitalActivity: [],
        commentary: { paragraphs: [] },
        footnotes: [],
      },
    };
    expect(await geometryOf(file(empty).bytes)).toEqual(JSON.parse(snapshot('geometry.json')));
  });

  it('a pooled IRR that is not meaningful reads the word the report own note names, never the placeholder', async () => {
    const word = CHANGED_ISSUE.words.irrNotMeaningful;
    const note = `The portfolio gross IRR is shown as ${word} (cash flows over less than one year).`;
    const flagged = (irrFlag: string, grossIrr: string | null): FixtureContent => ({
      ...CHANGED_ISSUE,
      report: {
        ...CHANGED_ISSUE.report,
        summary: { ...CHANGED_ISSUE.report.summary, irrFlag, grossIrr },
        footnotes: [note],
      },
    });
    for (const flag of ['short_period', 'multiple_irr']) {
      const { bytes } = file(flagged(flag, '0.91'), CHANGED_ISSUE_LOCK);
      const shown = (await tableOf(bytes, 'Totals'))[0]?.[8];
      // The cell and the note of one file say the same word, the word of the page.
      expect(shown, flag).toBe(word);
      expect(shown).not.toBe(MISSING);
      expect((await tableOf(bytes, 'Notes')).map((row) => row[0])).toEqual([note]);
      expect(note).toContain(`shown as ${shown} `);
    }
    // An IRR that could not be worked out at all is missing, which the placeholder says.
    const none = file(flagged('no_root', null), CHANGED_ISSUE_LOCK);
    expect((await tableOf(none.bytes, 'Totals'))[0]?.[8]).toBe(MISSING);
  });

  it('token-fill snapshot: the grid read back equals the snapshot', async () => {
    expect(await gridOf(file().bytes)).toEqual(JSON.parse(snapshot('grid.json')));
  });

  it("every figure read back from the file equals the issue's content", async () => {
    for (const [content, lock] of [
      [FIXED_ISSUE, FIXED_ISSUE_LOCK],
      [CHANGED_ISSUE, CHANGED_ISSUE_LOCK],
    ] as const) {
      const { bytes } = file(content, lock);
      const { summary, byVehicle, movers, capitalActivity } = content.report;
      const fields = await fieldsOf(bytes);
      const shown = (label: string): string | undefined => fields.get(label);
      expect(shown('Version')).toBe(String(lock.version));
      expect(shown('Positions held')).toBe(String(content.lines.filter((l) => l.held).length));
      expect(shown('Positions on record')).toBe(String(lock.positionsOnRecord));
      expect(shown('Content hash (SHA-256)')).toBe(lock.contentHash);
      expect(await tableOf(bytes, 'Totals')).toEqual([
        [
          String(summary.activeInvestments),
          figure(summary.invested),
          figure(summary.distributions),
          figure(summary.nav),
          figure(summary.dpi),
          figure(summary.rvpi),
          figure(summary.tvpi),
          figure(summary.grossMoic),
          // A flagged IRR is not a figure to print (docs/06): the word of the content stands for it.
          summary.irrFlag === null ? figure(summary.grossIrr) : content.words.irrNotMeaningful,
        ],
      ]);
      expect((await tableOf(bytes, 'Vehicles')).map((row) => row.slice(1, 6))).toEqual(
        byVehicle.map((v) => [
          String(v.count),
          figure(v.invested),
          figure(v.distributions),
          figure(v.nav),
          figure(v.grossMoic),
        ]),
      );
      expect((await tableOf(bytes, 'Movers')).map((row) => row.slice(3, 6))).toEqual(
        movers.map((m) => [figure(m.priorFairValue), m.fairValue, figure(m.changePct)]),
      );
      expect((await tableOf(bytes, 'Capital activity')).map((row) => [row[8], row[10]])).toEqual(
        capitalActivity.map((n) => [n.amount, figure(n.settledAmount)]),
      );
      // Every row of the content is in the file, in the content's order, and no other.
      expect((await tableOf(bytes, 'Positions')).map((row) => row[0])).toEqual(
        content.lines.map((l) => l.ref),
      );
      expect((await tableOf(bytes, 'Commentary')).map((row) => row[0])).toEqual(
        content.report.commentary.paragraphs,
      );
      expect((await tableOf(bytes, 'Notes')).map((row) => row[0])).toEqual(
        content.report.footnotes,
      );
    }
  });

  it('a figure is a number cell in its style; a missing one is the placeholder as text, never zero', async () => {
    const layout = await readLayout(file().bytes, read);
    const cell = (sheet: string, reference: string, of = layout) =>
      of.sheets.find((s) => s.name === sheet)?.cells.find((c) => c.reference === reference);
    // Totals: a count, dollars, a multiple to two places and the pooled IRR as a rate.
    expect(cell('Totals', 'A2')).toMatchObject({ kind: 'number', style: 'integer' });
    expect(cell('Totals', 'D2')).toMatchObject({ kind: 'number', style: 'money' });
    expect(cell('Totals', 'H2')).toMatchObject({ kind: 'number', style: 'money' });
    expect(cell('Totals', 'I2')).toMatchObject({ kind: 'number', style: 'percent' });
    // A flagged IRR is its word and a multiple that is not calculable the placeholder, as text.
    const changed = await readLayout(file(CHANGED_ISSUE, CHANGED_ISSUE_LOCK).bytes, read);
    expect(cell('Totals', 'I2', changed)).toMatchObject({ kind: 'text', style: 'text' });
    expect(cell('Totals', 'H2', changed)).toMatchObject({ kind: 'text', style: 'text' });
    // Vehicles: the first row holds every figure, the second has no distributions.
    expect(cell('Vehicles', 'C2')).toMatchObject({ kind: 'number', style: 'money' });
    expect(cell('Vehicles', 'B2')).toMatchObject({ kind: 'number', style: 'integer' });
    expect(cell('Vehicles', 'D3')).toMatchObject({ kind: 'text', style: 'text' });
    // Movers: the change is a rate, and the third mover has no prior mark to compare with.
    expect(cell('Movers', 'F2')).toMatchObject({ kind: 'number', style: 'percent' });
    expect(cell('Movers', 'F4')).toMatchObject({ kind: 'text', style: 'text' });
    expect((await tableOf(file().bytes, 'Movers'))[2]?.slice(3, 6)).toEqual([
      MISSING,
      '15500000.00',
      MISSING,
    ]);
  });

  it('says a notice type in words whether it is stored bare or as a code of its list', async () => {
    const [notice] = FIXED_ISSUE.report.capitalActivity;
    if (notice === undefined) throw new Error('the fixture has no notice');
    const content = {
      ...FIXED_ISSUE,
      report: {
        ...FIXED_ISSUE.report,
        capitalActivity: [
          { ...notice, noticeType: 'notice_type.principal_repayment' },
          { ...notice, noticeType: 'distribution' },
        ],
      },
    };
    const { bytes } = file(content);
    expect((await tableOf(bytes, 'Capital activity')).map((row) => row[0])).toEqual([
      'Principal repayment',
      'Distribution',
    ]);
  });

  it('says a date in words, a notice type in words, and whether a position is held', async () => {
    const { bytes } = file();
    const fields = await fieldsOf(bytes);
    expect(fields.get('As of')).toBe('Jul 11, 2025');
    expect(fields.get('Period end')).toBe('Jun 30, 2025');
    expect(fields.get('Issued on')).toBe('Jul 11, 2025');
    expect((await tableOf(bytes, 'Capital activity'))[0]?.slice(0, 8)).toEqual([
      'Capital call',
      'Reviewed',
      'Harbor Co-Invest Fund I',
      'INV-0101',
      'Alder Lane Foods',
      MISSING,
      'Jul 1, 2025',
      'Jul 15, 2025',
    ]);
    expect((await tableOf(bytes, 'Positions')).map((row) => row[3])).toEqual([
      'Yes',
      'Yes',
      'Yes',
      'No',
    ]);
    // The classification line is the note the content cites, in its fixed cell.
    const cover = (await gridOf(bytes))[0]!.rows;
    expect(cover.at(-1)).toEqual([FIXED_ISSUE.notes[0]!.text]);
  });

  it('no part of the file holds the person the page was prepared for, and none holds a formula', async () => {
    const { bytes } = file();
    for (const [name, entry] of readZipDirectory(bytes)) {
      const part = new TextDecoder().decode(
        await readZipEntry(bytes, entry, nodeInflateRaw, MAX_BYTES),
      );
      expect(part.includes(PREPARED_FOR), name).toBe(false);
      expect(part.includes('<f>') || part.includes('<f '), name).toBe(false);
    }
  });

  it('issueLockOf makes the lock of an issue: its issue time is the instant in UTC, and it holds the version only where the row gives it', () => {
    expect(
      issueLockOf({
        version: 3,
        contentHash: FIXED_ISSUE_LOCK.contentHash,
        issuedAt: '2025-07-12T01:59:59.999+02:00',
        positionsOnRecord: 9,
      }),
    ).toEqual({
      version: 3,
      contentHash: FIXED_ISSUE_LOCK.contentHash,
      issuedAt: '2025-07-11T23:59:59.999Z',
      positionsOnRecord: 9,
    });
    // An answer names no version (decision 0031, D29 as amended, the version): a lock made from
    // one holds none, which the files of version 4 do not print.
    expect(
      issueLockOf({ contentHash: FIXED_ISSUE_LOCK.contentHash, issuedAt: '2025-07-11T09:00:00Z' }),
    ).toEqual({
      version: null,
      contentHash: FIXED_ISSUE_LOCK.contentHash,
      issuedAt: '2025-07-11T09:00:00.000Z',
      positionsOnRecord: null,
    });
    expect(() =>
      issueLockOf({ contentHash: FIXED_ISSUE_LOCK.contentHash, issuedAt: 'not a time' }),
    ).toThrow(RangeError);
    // An issue made since the amendment of D29 (decision 0031) keeps no count on record.
    for (const kept of [{}, { positionsOnRecord: null }])
      expect(
        issueLockOf({
          version: 1,
          contentHash: FIXED_ISSUE_LOCK.contentHash,
          issuedAt: '2025-07-11T09:00:00.000Z',
          ...kept,
        }).positionsOnRecord,
      ).toBeNull();
  });

  it('an issue is made with the highest version of each weekly template, and no template of a package', () => {
    const next: ReportTemplate = { ...V1, version: 5 };
    const found = weeklyTemplatesOf({ ...TEMPLATES, templates: [next, ...TEMPLATES.templates] });
    expect(found.map((t) => [t.code, t.version])).toEqual([
      ['weekly_pdf', 4],
      ['weekly_workbook', 5],
    ]);
    expect(weeklyTemplatesOf(TEMPLATES).map((t) => [t.code, t.version])).toEqual([
      ['weekly_pdf', 4],
      ['weekly_workbook', 4],
    ]);
  });

  it('refuses a file over the size limit, a template of a package, and a figure a workbook cannot keep', () => {
    const tiny = weeklyFileRenderer({ maxBytes: 100, missing: MISSING });
    expect(tiny(FIXED_ISSUE, V1, FIXED_ISSUE_LOCK)).toEqual({ refused: 'too_large' });
    expect(() => render(FIXED_ISSUE, TEMPLATES.templates[0]!, FIXED_ISSUE_LOCK)).toThrow(
      'client_quarterly_workbook.v1 is not a template of a weekly issue',
    );
    const long: FixtureContent = {
      ...FIXED_ISSUE,
      report: {
        ...FIXED_ISSUE.report,
        summary: { ...FIXED_ISSUE.report.summary, nav: '1234567890123.4567' },
      },
    };
    let thrown: unknown;
    try {
      render(long, V1, FIXED_ISSUE_LOCK);
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(FileNotWritableError);
    // The cell and its sheet, never the value.
    expect((thrown as FileNotWritableError).at).toEqual({ sheet: 'Totals', cell: 'D2' });
    expect((thrown as FileNotWritableError).message).not.toContain('1234567890123');
  });
});
