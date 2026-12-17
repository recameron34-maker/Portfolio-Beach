import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { columnOf, longIssueV2, readBack } from './fixtures/pdf-read.js';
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
import type { Shown } from './fixtures/weekly-rows.js';
import { pdfFigure } from './pdf-page.js';
import { pdfGeometry, pdfSections } from './pdf-geometry.js';
import { FileNotWritableError, parseFileMaxBytes } from './render.js';
import type { RenderedFile } from './render.js';
import { lintTemplates } from './template.js';
import type { ReportTemplate, ReportTemplateFile } from './template.js';
import { weeklyFileRenderer, weeklyTemplatesOf } from './weekly-file.js';
import type { IssueLock, WeeklyFileContent } from './weekly-file.js';

/*
 * Version 2 of the PDF of a weekly issue (decision 0031, D8 and As built: S38): the sections of
 * version 1 as they were, then the pipeline section in three sections and the schedule of
 * investments, each table's header set again at the top of every page it reaches. The
 * snapshots named weekly_pdf.v2 are this version's; version 1's stay as they were.
 */

const config = (name: string): unknown =>
  JSON.parse(readFileSync(new URL(`../../../config/${name}`, import.meta.url), 'utf8'));
const snapshot = (version: number, name: string): string =>
  readFileSync(
    new URL(`./__snapshots__/weekly_pdf.v${String(version)}.${name}`, import.meta.url),
    'utf8',
  );

const TEMPLATES = config('report_templates.json') as ReportTemplateFile;
const shipped = (version: number): ReportTemplate =>
  TEMPLATES.templates.find((t) => t.code === 'weekly_pdf' && t.version === version)!;
const V1 = shipped(1);
const V2 = shipped(2);
const MISSING = (config('brand.json') as { missingValue: string }).missingValue;
const MAX_BYTES = parseFileMaxBytes(
  (config('definitions.json') as { reporting: { fileMaxBytes?: unknown } }).reporting.fileMaxBytes,
);
const render = weeklyFileRenderer({ maxBytes: MAX_BYTES, missing: MISSING });

const sha256 = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');
const NEW_SECTIONS = ['Pipeline', 'Live deals', 'Closed or passed', 'Schedule of investments'];

function file(
  content: WeeklyFileContent = FIXED_ISSUE_V2,
  lock: IssueLock = FIXED_ISSUE_LOCK,
  template: ReportTemplate = V2,
): RenderedFile {
  const result = render(content, template, lock);
  if ('refused' in result) throw new Error(`refused: ${result.refused}`);
  return result;
}
const geometryOf = async (bytes: Uint8Array) => pdfGeometry(await readBack(bytes), V2);
const column = (bytes: Uint8Array, name: string, index: number): Promise<string[]> =>
  columnOf(bytes, V2, name, index);

/** A figure as the PDF shows it: rounded by the one function the binder prints with. */
const shown: Shown = (value, kind) =>
  pdfFigure(value, kind === 'rate' ? 'percent' : kind === 'integer' ? 'integer' : 'money');

/**
 * The columns of each new section read back cell by cell: those whose cells never wrap, since
 * a cell that wraps reads back as more than one run. An empty cell has no run.
 */
const COLUMNS: Readonly<Record<string, readonly number[]>> = {
  Pipeline: [0, 1, 2, 3, 4],
  'Live deals': [0, 4, 5, 6, 7, 8, 9],
  'Closed or passed': [3, 4, 5, 6],
  'Schedule of investments': [0, 1, 2, 3, 4, 5, 6, 7],
};

/** What a section's table shows and what stands above it, as text, page after page. */
async function sectionText(bytes: Uint8Array, template: ReportTemplate, name: string) {
  const section = pdfSections(await readBack(bytes), template).find((s) => s.name === name);
  if (section === undefined) throw new Error(`no section ${name}`);
  return [section.fixed, section.header, section.body].map((runs) => runs.map((r) => r.text));
}

describe('version 2 of the PDF of a weekly issue', () => {
  it('keeps every section of version 1 as it was, adds the new ones after capital activity, and passes the lint', () => {
    const names = V1.sheets.map((s) => s.name);
    const at = names.indexOf('Capital activity') + 1;
    expect(V2.sheets.map((s) => s.name)).toEqual([
      ...names.slice(0, at),
      ...NEW_SECTIONS,
      ...names.slice(at),
    ]);
    for (const sheet of V1.sheets)
      expect(V2.sheets.find((s) => s.name === sheet.name)).toEqual(sheet);
    expect({ ...V2, version: 1, sheets: V1.sheets }).toEqual(V1);
    expect(lintTemplates(TEMPLATES)).toEqual([]);
    // An issue kept version 2 of both files until the amendment of D29, and version 3 until an
    // issue was named by its issue time; one made since keeps version 4 (weekly-v4.test.ts).
    expect(weeklyTemplatesOf(TEMPLATES).map((t) => [t.code, t.version, t.format])).toEqual([
      ['weekly_pdf', 4, 'pdf'],
      ['weekly_workbook', 4, 'xlsx'],
    ]);
  });

  it('the same content gives the same bytes twice, and the hash on record', () => {
    const once = file();
    const again = render(structuredClone(FIXED_ISSUE_V2), structuredClone(V2), {
      ...FIXED_ISSUE_LOCK,
    });
    expect('refused' in again ? null : sha256(again.bytes)).toBe(sha256(once.bytes));
    expect(sha256(once.bytes)).toBe(snapshot(2, 'sha256').trim());
    expect(once.fileName).toBe('weekly-report-2025-07-11-v1.pdf');
  });

  it('geometry snapshot: the layout read back equals the snapshot of version 2', async () => {
    const geometry = await geometryOf(file().bytes);
    expect(geometry).toEqual(JSON.parse(snapshot(2, 'geometry.json')));
    expect(geometry.sections.map((s) => s.name)).toEqual(V2.sheets.map((s) => s.name));
  });

  it('layout lock: changed figures, added lines, removed lines and more pages give the same geometry', async () => {
    const changed = file(CHANGED_ISSUE_V2, CHANGED_ISSUE_LOCK);
    expect(sha256(changed.bytes)).not.toBe(sha256(file().bytes));
    expect(await geometryOf(changed.bytes)).toEqual(JSON.parse(snapshot(2, 'geometry.json')));
    expect(await geometryOf(file(emptyIssueV2()).bytes)).toEqual(
      JSON.parse(snapshot(2, 'geometry.json')),
    );
    // The live deals and the schedule run over pages, each page under the table's header again.
    const long = file(longIssueV2(120));
    const document = await readBack(long.bytes);
    expect(document.pageCount).toBeGreaterThan(6);
    expect(await geometryOf(long.bytes)).toEqual(JSON.parse(snapshot(2, 'geometry.json')));
    for (const name of ['Live deals', 'Schedule of investments']) {
      const section = pdfSections(document, V2).find((s) => s.name === name)!;
      const pages = new Set(section.body.map((run) => run.page));
      expect(pages.size, name).toBeGreaterThan(1);
      const label = section.header[0]!.text;
      for (const page of pages)
        expect(
          document.pages[page]?.runs.some(
            (run) => run.text === label && run.x === section.header[0]!.x,
          ),
          `${name}, page ${String(page + 1)}`,
        ).toBe(true);
    }
  });

  it('token-fill snapshot: the lines read back, page by page, equal the snapshot', async () => {
    const pages = (await readBack(file().bytes)).pages.map((p) => p.lines.map((l) => l.text));
    expect(pages).toEqual(JSON.parse(snapshot(2, 'text.json')));
  });

  it("every figure read back from the PDF equals the issue's content, rounded as the workbook shows it", async () => {
    for (const [content, lock] of [
      [FIXED_ISSUE_V2, FIXED_ISSUE_LOCK],
      [CHANGED_ISSUE_V2, CHANGED_ISSUE_LOCK],
    ] as const) {
      const { bytes } = file(content, lock);
      for (const [name, rows] of Object.entries(sectionRows(content, MISSING, shown)))
        for (const index of COLUMNS[name] ?? [])
          expect(await column(bytes, name, index), `${name}, column ${String(index + 1)}`).toEqual(
            rows.map((row) => row[index] ?? '').filter((cell) => cell !== ''),
          );
      const [fixed] = await sectionText(bytes, V2, 'Closed or passed');
      expect(fixed).toEqual([
        'Days to the as-of date',
        String(content.report.pipeline.activityDays),
      ]);
      // The sections of version 1 show what version 1 shows of the same content, run for run.
      const before = file(content, lock, V1).bytes;
      for (const name of V1.sheets.map((s) => s.name))
        expect(await sectionText(bytes, V2, name), name).toEqual(
          await sectionText(before, V1, name),
        );
    }
  });

  it('rounds a figure as the workbook shows it, and says a flagged IRR and a missing figure in words', async () => {
    const { bytes } = file();
    expect(await column(bytes, 'Pipeline', 4)).toEqual([
      '40,000,000.00',
      '15,000,000.00',
      '25,000,000.00',
      MISSING,
      '30,000,000.00',
      MISSING,
      MISSING,
      MISSING,
    ]);
    // Screening's second currency holds no count: seven counts for seven stages.
    expect(await column(bytes, 'Pipeline', 1)).toEqual(['2', '2', '0', '1', '0', '0', '1']);
    expect(await column(bytes, 'Schedule of investments', 6)).toEqual(['1.34', '1.55', '1.29']);
    expect(await column(bytes, 'Schedule of investments', 7)).toEqual([
      '18.34%',
      FIXED_ISSUE_V2.words.irrNotMeaningful,
      MISSING,
    ]);
    // A close has no pass reason; the pass shows its own.
    expect(await column(bytes, 'Closed or passed', 6)).toEqual(['Valuation above our range']);
  });

  it('an issue of content version 1 renders with version 1, byte for byte as kept, and version 2 refuses it', () => {
    const kept = snapshot(1, 'sha256').trim();
    expect(sha256(file(FIXED_ISSUE, FIXED_ISSUE_LOCK, V1).bytes)).toBe(kept);
    expect(sha256(file(FIXED_ISSUE_V2, FIXED_ISSUE_LOCK, V1).bytes)).toBe(kept);
    expect(() => render(FIXED_ISSUE, V2, FIXED_ISSUE_LOCK)).toThrow(
      'an issue of content version 1 holds no pipeline and no schedule',
    );
  });

  it('refuses a name it cannot write or a figure wider than its column with a sentence naming the row, never the value', () => {
    const { report } = FIXED_ISSUE_V2;
    const [vehicle, ...vehicles] = report.schedule;
    const [line, ...lines] = vehicle?.lines ?? [];
    const [deal, ...deals] = report.pipeline.opportunities;
    if (vehicle === undefined || line === undefined || deal === undefined)
      throw new Error('the fixture has no row');
    const withDeal = (changed: typeof deal): FixtureContentV2['report'] => ({
      ...report,
      pipeline: { ...report.pipeline, opportunities: [changed, ...deals] },
    });
    const cases: [FixtureContentV2['report'], string, string][] = [
      [
        withDeal({ ...deal, name: 'Projekt Łoś' }),
        'Projekt',
        'The PDF cannot be made: row 1 of the table in the section Live deals, column 1, holds a character a PDF of this kind cannot write (U+0141).',
      ],
      [
        withDeal({ ...deal, targetCommitment: '123456789012345.00' }),
        '123',
        'The PDF cannot be made: row 1 of the table in the section Live deals, column 6, holds a figure wider than its column.',
      ],
      [
        {
          ...report,
          schedule: [
            { ...vehicle, lines: [{ ...line, companyName: 'Wisła Foods' }, ...lines] },
            ...vehicles,
          ],
        },
        'Wis',
        'The PDF cannot be made: the row of INV-0101 in the section Schedule of investments (row 1 of its table, column 3) holds a character a PDF of this kind cannot write (U+0142).',
      ],
    ];
    for (const [changed, value, sentence] of cases) {
      let thrown: unknown;
      try {
        render({ ...FIXED_ISSUE_V2, report: changed }, V2, FIXED_ISSUE_LOCK);
      } catch (error) {
        thrown = error;
      }
      expect(thrown).toBeInstanceOf(FileNotWritableError);
      expect((thrown as FileNotWritableError).message).toBe(sentence);
      expect((thrown as FileNotWritableError).message).not.toContain(value);
    }
  });

  it('no page holds the person the page was prepared for', async () => {
    const document = await readBack(file(CHANGED_ISSUE_V2, CHANGED_ISSUE_LOCK).bytes);
    for (const page of document.pages) expect(page.text.includes(PREPARED_FOR)).toBe(false);
  });
});

describe('a flagged gross IRR in the PDF: the note says what the cell shows', () => {
  const word = FIXED_ISSUE_V2.words.irrNotMeaningful;
  for (const flag of IRR_FLAGS)
    it(`${flag}: the word and a note that says so, or the placeholder and a note that it is not calculable`, async () => {
      const { content, ref } = flaggedIssueV2(flag);
      const { bytes } = file(content);
      const refs = await column(bytes, 'Schedule of investments', 1);
      const cell = (await column(bytes, 'Schedule of investments', 7))[refs.indexOf(ref)];
      const [, , body] = await sectionText(bytes, V2, 'Notes');
      const notes = (body ?? []).join(' ');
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
