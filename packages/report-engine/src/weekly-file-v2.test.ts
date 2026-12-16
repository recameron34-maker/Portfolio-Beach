import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { readLayout, readWorkbook } from '@pb/xlsx';
import { nodeInflateRaw } from '@pb/xlsx/node';
import { readZipDirectory, readZipEntry } from '@pb/xlsx/package';
import {
  CHANGED_ISSUE_LOCK,
  CHANGED_ISSUE_V2,
  FIXED_ISSUE,
  FIXED_ISSUE_LOCK,
  FIXED_ISSUE_V2,
  IRR_FLAGS,
  IRR_REASON,
  PREPARED_FOR,
  emptyIssueV2,
  flaggedIssueV2,
} from './fixtures/weekly-content.js';
import type { FixtureContentV2 } from './fixtures/weekly-content.js';
import { sectionRows } from './fixtures/weekly-rows.js';
import { workbookGeometry } from './geometry.js';
import { FileNotWritableError, parseFileMaxBytes } from './render.js';
import type { RenderedFile } from './render.js';
import type { ReportTemplate, ReportTemplateFile } from './template.js';
import { weeklyFileRenderer } from './weekly-file.js';
import type { IssueLock, WeeklyFileContent } from './weekly-file.js';

/*
 * Version 2 of the workbook of a weekly issue (decision 0031, D8 and As built: S38): the sheets
 * of version 1 as they were, then the pipeline section on three sheets (a sheet holds one table)
 * and the schedule of investments. The snapshots named weekly_workbook.v2 are this version's;
 * version 1's stay as they were, and an issue kept with version 1 renders to its bytes again.
 */

const config = (name: string): unknown =>
  JSON.parse(readFileSync(new URL(`../../../config/${name}`, import.meta.url), 'utf8'));
const snapshot = (version: number, name: string): string =>
  readFileSync(
    new URL(`./__snapshots__/weekly_workbook.v${String(version)}.${name}`, import.meta.url),
    'utf8',
  );

const TEMPLATES = config('report_templates.json') as ReportTemplateFile;
const shipped = (version: number): ReportTemplate =>
  TEMPLATES.templates.find((t) => t.code === 'weekly_workbook' && t.version === version)!;
const V1 = shipped(1);
const V2 = shipped(2);
const MISSING = (config('brand.json') as { missingValue: string }).missingValue;
const MAX_BYTES = parseFileMaxBytes(
  (config('definitions.json') as { reporting: { fileMaxBytes?: unknown } }).reporting.fileMaxBytes,
);
const render = weeklyFileRenderer({ maxBytes: MAX_BYTES, missing: MISSING });

const sha256 = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');
const read = { inflateRaw: nodeInflateRaw };
const NEW_SHEETS = ['Pipeline', 'Live deals', 'Closed or passed', 'Schedule of investments'];

function file(
  content: WeeklyFileContent = FIXED_ISSUE_V2,
  lock: IssueLock = FIXED_ISSUE_LOCK,
  template: ReportTemplate = V2,
): RenderedFile {
  const result = render(content, template, lock);
  if ('refused' in result) throw new Error(`refused: ${result.refused}`);
  return result;
}
const geometryOf = async (bytes: Uint8Array) => workbookGeometry(await readLayout(bytes, read), V2);
const gridOf = async (bytes: Uint8Array) => (await readWorkbook(bytes, read)).sheets;

/** The rows under the header of a sheet's table, wherever on the sheet its header stands. */
async function tableOf(bytes: Uint8Array, name: string): Promise<string[][]> {
  const rows = (await gridOf(bytes)).find((s) => s.name === name)?.rows ?? [];
  const block = V2.sheets.find((s) => s.name === name)?.blocks.find((b) => b.kind === 'table');
  const header = block?.kind === 'table' ? block.columns.map((c) => c.label) : [];
  const at = rows.findIndex((row) => row.join('\n') === header.join('\n'));
  if (at < 0) throw new Error(`no table on the sheet ${name}`);
  return rows.slice(at + 1);
}

/** A row as it reads back: a cell left empty at the end of a row is not there. */
function asRead(row: readonly string[]): string[] {
  const cells = [...row];
  while (cells.at(-1) === '') cells.pop();
  return cells;
}

describe('version 2 of the workbook of a weekly issue', () => {
  it('keeps every sheet of version 1 as it was, and adds the pipeline and the schedule after capital activity', () => {
    const names = V1.sheets.map((s) => s.name);
    const at = names.indexOf('Capital activity') + 1;
    expect(V2.sheets.map((s) => s.name)).toEqual([
      ...names.slice(0, at),
      ...NEW_SHEETS,
      ...names.slice(at),
    ]);
    for (const sheet of V1.sheets)
      expect(V2.sheets.find((s) => s.name === sheet.name)).toEqual(sheet);
    expect({ ...V2, version: 1, sheets: V1.sheets }).toEqual(V1);
  });

  it('the same content gives the same bytes twice, and the hash on record', () => {
    const once = file();
    const again = render(structuredClone(FIXED_ISSUE_V2), structuredClone(V2), {
      ...FIXED_ISSUE_LOCK,
    });
    expect('refused' in again ? null : sha256(again.bytes)).toBe(sha256(once.bytes));
    expect(sha256(once.bytes)).toBe(snapshot(2, 'sha256').trim());
    expect(once.fileName).toBe('weekly-report-2025-07-11-v1.xlsx');
  });

  it('geometry snapshot: the layout read back equals the snapshot of version 2', async () => {
    expect(await geometryOf(file().bytes)).toEqual(JSON.parse(snapshot(2, 'geometry.json')));
  });

  it('layout lock: changed figures, added lines and removed lines give the same geometry', async () => {
    const changed = file(CHANGED_ISSUE_V2, CHANGED_ISSUE_LOCK);
    expect(sha256(changed.bytes)).not.toBe(sha256(file().bytes));
    // The changed issue adds deals and positions and drops others, in every new table.
    for (const name of NEW_SHEETS)
      expect((await tableOf(changed.bytes, name)).length, name).not.toBe(
        (await tableOf(file().bytes, name)).length,
      );
    expect(await geometryOf(changed.bytes)).toEqual(JSON.parse(snapshot(2, 'geometry.json')));
    // No row at all leaves every table at its header, and the geometry where it was.
    const empty = file(emptyIssueV2());
    expect(await tableOf(empty.bytes, 'Live deals')).toEqual([]);
    expect(await geometryOf(empty.bytes)).toEqual(JSON.parse(snapshot(2, 'geometry.json')));
  });

  it('token-fill snapshot: the grid read back equals the snapshot', async () => {
    expect(await gridOf(file().bytes)).toEqual(JSON.parse(snapshot(2, 'grid.json')));
  });

  it("every figure read back from the file equals the issue's content, the new sections too", async () => {
    for (const [content, lock] of [
      [FIXED_ISSUE_V2, FIXED_ISSUE_LOCK],
      [CHANGED_ISSUE_V2, CHANGED_ISSUE_LOCK],
    ] as const) {
      const { bytes } = file(content, lock);
      for (const [name, rows] of Object.entries(sectionRows(content, MISSING, (v) => v)))
        expect(await tableOf(bytes, name), name).toEqual(rows.map(asRead));
      // The days the moves are read over stand beside their label, above the table.
      const moves = (await gridOf(bytes)).find((s) => s.name === 'Closed or passed')?.rows;
      expect(moves?.[0]).toEqual([
        'Days to the as-of date',
        String(content.report.pipeline.activityDays),
      ]);
      // The sheets of version 1 hold what version 1 prints of the same content, figure for figure.
      const after = await gridOf(bytes);
      for (const sheet of await gridOf(file(content, lock, V1).bytes))
        expect(after.find((s) => s.name === sheet.name)).toEqual(sheet);
    }
  });

  it("a figure is a number cell in its style, a missing one the placeholder as text, and a stage's counts stand once", async () => {
    const layout = await readLayout(file().bytes, read);
    const cell = (sheet: string, reference: string) =>
      layout.sheets.find((s) => s.name === sheet)?.cells.find((c) => c.reference === reference);
    const NUMBER = 'number';
    // Screening's second currency (row 4) holds its total and no count again, so a column of
    // counts adds up to the deals; Prescreen (row 5) has no target, so no currency and no total.
    for (const [sheet, reference, kind, style] of [
      ['Pipeline', 'B2', NUMBER, 'integer'],
      ['Pipeline', 'E2', NUMBER, 'money'],
      ['Pipeline', 'B4', undefined, undefined],
      ['Pipeline', 'C4', undefined, undefined],
      ['Pipeline', 'E4', NUMBER, 'money'],
      ['Pipeline', 'D5', undefined, undefined],
      ['Pipeline', 'E5', 'text', 'text'],
      ['Live deals', 'F2', NUMBER, 'money'],
      ['Live deals', 'F3', 'text', 'text'],
      ['Live deals', 'H2', NUMBER, 'integer'],
      ['Live deals', 'I2', NUMBER, 'integer'],
      ['Closed or passed', 'B1', NUMBER, 'integer'],
      ['Schedule of investments', 'D2', NUMBER, 'money'],
      ['Schedule of investments', 'G2', NUMBER, 'money'],
      ['Schedule of investments', 'H2', NUMBER, 'percent'],
      ['Schedule of investments', 'H3', 'text', 'text'],
      ['Schedule of investments', 'E4', 'text', 'text'],
    ] as const) {
      const found = cell(sheet, reference);
      expect(found === undefined ? undefined : [found.kind, found.style], reference).toEqual(
        kind === undefined ? undefined : [kind, style],
      );
    }
  });

  it('says a stage as stored and a date in words; a close has no pass reason, and one not on record is the placeholder', async () => {
    expect(await tableOf(file().bytes, 'Pipeline')).toEqual([
      ['Sourced', '2', '1', 'USD', '40000000'],
      ['Screening', '2', '0', 'EUR', '15000000'],
      ['Screening', '', '', 'USD', '25000000'],
      ['Prescreen', '0', '0', '', MISSING],
      ['Diligence', '1', '0', 'USD', '30000000'],
      ['IC', '0', '0', '', MISSING],
      ['Approved', '0', '0', '', MISSING],
      ['Closing', '1', '1', '', MISSING],
    ]);
    const changed = file(CHANGED_ISSUE_V2, CHANGED_ISSUE_LOCK).bytes;
    const moves = (await tableOf(changed, 'Closed or passed')).map((row) => row.slice(3));
    expect(moves).toEqual([
      ['Closing', 'Closed', 'Oct 6, 2025'],
      // Recorded straight as passed: there is no stage it moved from.
      ['', 'Passed', 'Oct 8, 2025', 'Outside the mandate'],
      // The record no longer holds the reason: the placeholder, never a reason made up.
      ['Diligence', 'Passed', 'Oct 9, 2025', MISSING],
    ]);
    const live = await tableOf(changed, 'Live deals');
    expect(live.map((row) => row[9])).toEqual(['No', 'Yes', 'No', 'No', 'No', 'Yes', 'No']);
    expect(live[0]?.slice(5, 7)).toEqual(['12500000.50', 'GBP']);
  });

  it('an issue of content version 1 renders with version 1, byte for byte as kept, and version 2 refuses it', () => {
    const kept = snapshot(1, 'sha256').trim();
    expect(sha256(file(FIXED_ISSUE, FIXED_ISSUE_LOCK, V1).bytes)).toBe(kept);
    // Version 1 prints neither section whatever the content's version: a file kept with it from a
    // content of version 2 renders to its own bytes again.
    expect(sha256(file(FIXED_ISSUE_V2, FIXED_ISSUE_LOCK, V1).bytes)).toBe(kept);
    expect(() => render(FIXED_ISSUE, V2, FIXED_ISSUE_LOCK)).toThrow(
      'an issue of content version 1 holds no pipeline and no schedule',
    );
  });

  it('refuses a figure of the new sections a workbook cannot keep, by its sheet and cell and never its value', () => {
    const wide = '1234567890123.4567';
    const { report } = FIXED_ISSUE_V2;
    const [vehicle, ...vehicles] = report.schedule;
    const [line, ...lines] = vehicle?.lines ?? [];
    const [deal, ...deals] = report.pipeline.opportunities;
    if (vehicle === undefined || line === undefined || deal === undefined)
      throw new Error('the fixture has no row');
    const cases: [FixtureContentV2['report'], { sheet: string; cell: string }][] = [
      [
        {
          ...report,
          schedule: [{ ...vehicle, lines: [{ ...line, nav: wide }, ...lines] }, ...vehicles],
        },
        { sheet: 'Schedule of investments', cell: 'F2' },
      ],
      [
        {
          ...report,
          pipeline: {
            ...report.pipeline,
            opportunities: [{ ...deal, targetCommitment: wide }, ...deals],
          },
        },
        { sheet: 'Live deals', cell: 'F2' },
      ],
    ];
    for (const [changed, at] of cases) {
      let thrown: unknown;
      try {
        render({ ...FIXED_ISSUE_V2, report: changed }, V2, FIXED_ISSUE_LOCK);
      } catch (error) {
        thrown = error;
      }
      expect(thrown, at.sheet).toBeInstanceOf(FileNotWritableError);
      expect((thrown as FileNotWritableError).at).toEqual(at);
      expect((thrown as FileNotWritableError).message).not.toContain('1234567890123');
    }
  });

  it('no part of the file holds the person the page was prepared for', async () => {
    const { bytes } = file(CHANGED_ISSUE_V2, CHANGED_ISSUE_LOCK);
    for (const [name, entry] of readZipDirectory(bytes)) {
      const part = new TextDecoder().decode(
        await readZipEntry(bytes, entry, nodeInflateRaw, MAX_BYTES),
      );
      expect(part.includes(PREPARED_FOR), name).toBe(false);
    }
  });
});

describe('a flagged gross IRR in the workbook: the note says what the cell shows', () => {
  const word = FIXED_ISSUE_V2.words.irrNotMeaningful;
  for (const flag of IRR_FLAGS)
    it(`${flag}: the word and a note that says so, or the placeholder and a note that it is not calculable`, async () => {
      const { content, ref } = flaggedIssueV2(flag);
      const { bytes } = file(content);
      const cell = (await tableOf(bytes, 'Schedule of investments')).find(
        (row) => row[1] === ref,
      )?.[7];
      const notes = (await tableOf(bytes, 'Notes')).map((row) => row[0]).join(' ');
      expect(cell === word).toBe(flag === 'short_period' || flag === 'multiple_irr');
      if (cell === word) {
        expect(notes).toContain(`Gross IRR is shown as ${word} for ${ref} (${IRR_REASON}).`);
        expect(notes).toContain(`The portfolio gross IRR is shown as ${word} (${IRR_REASON}).`);
        expect(notes).not.toContain('not calculable');
      } else {
        expect(cell).toBe(MISSING);
        expect(notes).toContain(
          `Gross IRR is not calculable this quarter for ${ref} (${IRR_REASON}).`,
        );
        expect(notes).toContain(
          `The portfolio gross IRR is not calculable this quarter (${IRR_REASON}).`,
        );
        expect(notes).not.toContain(`shown as ${word}`);
      }
    });
});
