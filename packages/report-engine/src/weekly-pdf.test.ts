import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { columnOf, longIssue, readBack } from './fixtures/pdf-read.js';
import {
  CHANGED_ISSUE,
  CHANGED_ISSUE_LOCK,
  FIXED_ISSUE,
  FIXED_ISSUE_LOCK,
} from './fixtures/weekly-content.js';
import type { FixtureContent } from './fixtures/weekly-content.js';
import { PDF_MEDIA_TYPE, PDF_PAGE, pdfFigure } from './pdf-page.js';
import { pdfGeometry } from './pdf-geometry.js';
import { parseFileMaxBytes } from './render.js';
import type { RenderedFile } from './render.js';
import { lintTemplates } from './template.js';
import type { ReportTemplateFile } from './template.js';
import { weeklyFileRenderer, weeklyTemplatesOf } from './weekly-file.js';
import type { IssueLock } from './weekly-file.js';

/*
 * The PDF of a weekly issue and its locks (decision 0031, D8 and D29; docs/04 M12: "every
 * figure ties to the data snapshot at issue time (automated tie-out)"). The three tests of D8
 * in a PDF's terms: what is read back from the file is where each section starts, each fixed
 * run and each table's header, never how many rows a table has or which page it reached. The
 * snapshots beside this file are version 1 of weekly_pdf.
 */

const config = (name: string): unknown =>
  JSON.parse(readFileSync(new URL(`../../../config/${name}`, import.meta.url), 'utf8'));
const snapshot = (name: string): string =>
  readFileSync(new URL(`./__snapshots__/weekly_pdf.v1.${name}`, import.meta.url), 'utf8');

const TEMPLATES = config('report_templates.json') as ReportTemplateFile;
const V1 = TEMPLATES.templates.find((t) => t.code === 'weekly_pdf' && t.version === 1)!;
const MISSING = (config('brand.json') as { missingValue: string }).missingValue;
const MAX_BYTES = parseFileMaxBytes(
  (config('definitions.json') as { reporting: { fileMaxBytes?: unknown } }).reporting.fileMaxBytes,
);
const render = weeklyFileRenderer({ maxBytes: MAX_BYTES, missing: MISSING });

const sha256 = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');

function file(
  content: FixtureContent = FIXED_ISSUE,
  lock: IssueLock = FIXED_ISSUE_LOCK,
): RenderedFile {
  const result = render(content, V1, lock);
  if ('refused' in result) throw new Error(`refused: ${result.refused}`);
  return result;
}
const geometryOf = async (bytes: Uint8Array) => pdfGeometry(await readBack(bytes), V1);
const column = (bytes: Uint8Array, name: string, index: number): Promise<string[]> =>
  columnOf(bytes, V1, name, index);

/** The fields of the first section: what stands beside each label. */
async function fieldsOf(bytes: Uint8Array): Promise<Map<string, string>> {
  const lines = (await readBack(bytes)).pages[0]?.lines.map((line) => line.text) ?? [];
  const labels = V1.sheets[0]!.blocks.flatMap((b) => (b.kind === 'field' ? [b.label] : []));
  const found = new Map<string, string>();
  for (const label of labels) {
    const line = lines.find((text) => text.startsWith(`${label} `));
    if (line !== undefined) found.set(label, line.slice(label.length + 1));
  }
  return found;
}

/**
 * A stored figure as the PDF shows it: rounded by the one function the binder prints with, to
 * the places the workbook's style of the same kind shows (pdf.test.ts holds that function to
 * its rule, figure by figure). A figure the content does not hold is the placeholder.
 */
const shown =
  (style: 'money' | 'percent') =>
  (value: string | null): string =>
    value === null ? MISSING : pdfFigure(value, style);
const money = shown('money');
const rate = shown('percent');

describe('the PDF of a weekly issue', () => {
  it('the shipped template passes the lint, and an issue keeps one file of each weekly template', () => {
    expect(lintTemplates(TEMPLATES)).toEqual([]);
    expect(weeklyTemplatesOf(TEMPLATES).map((t) => [t.code, t.version, t.format])).toEqual([
      ['weekly_pdf', 1, 'pdf'],
      ['weekly_workbook', 1, 'xlsx'],
    ]);
  });

  it('the same content gives the same bytes twice, and the hash on record', () => {
    const once = file();
    const again = render(structuredClone(FIXED_ISSUE), structuredClone(V1), {
      ...FIXED_ISSUE_LOCK,
    });
    expect('refused' in again ? null : sha256(again.bytes)).toBe(sha256(once.bytes));
    expect(sha256(once.bytes)).toBe(snapshot('sha256').trim());
    expect(once.fileName).toBe('weekly-report-2025-07-11-v1.pdf');
    expect(once.mediaType).toBe(PDF_MEDIA_TYPE);
  });

  it('geometry snapshot: the layout read back equals the snapshot of version 1', async () => {
    const geometry = await geometryOf(file().bytes);
    expect(geometry).toEqual(JSON.parse(snapshot('geometry.json')));
    expect(geometry.page).toEqual({ width: PDF_PAGE.width, height: PDF_PAGE.height });
    expect(geometry.sections.map((s) => s.name)).toEqual(V1.sheets.map((s) => s.name));
  });

  it('layout lock: changed figures, added rows, removed rows and more pages give the same geometry', async () => {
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
    // Tables that run over several pages move nothing but their own length.
    const long = file(longIssue(120));
    expect((await readBack(long.bytes)).pageCount).toBeGreaterThan(3);
    expect(await geometryOf(long.bytes)).toEqual(JSON.parse(snapshot('geometry.json')));
  });

  it('token-fill snapshot: the lines read back, page by page, equal the snapshot', async () => {
    const pages = (await readBack(file().bytes)).pages.map((p) => p.lines.map((l) => l.text));
    expect(pages).toEqual(JSON.parse(snapshot('text.json')));
  });

  it('shows a multiple and a rate as the workbook and the page do, never every stored decimal', async () => {
    const { bytes } = file();
    // Stored as 1.4305555556 and 1.2916666667; 0.1423000001; 0.15, -0.0916666667 and none.
    expect(await column(bytes, 'Vehicles', 5)).toEqual(['1.43', '1.29']);
    expect(await column(bytes, 'Totals', 8)).toEqual(['14.23%']);
    expect(await column(bytes, 'Movers', 5)).toEqual(['15.00%', '-9.17%', MISSING]);
  });

  it("every figure read back from the PDF equals the issue's content, rounded as the workbook shows it", async () => {
    for (const [content, lock] of [
      [FIXED_ISSUE, FIXED_ISSUE_LOCK],
      [CHANGED_ISSUE, CHANGED_ISSUE_LOCK],
    ] as const) {
      const { bytes } = file(content, lock);
      const { summary, byVehicle, movers, capitalActivity } = content.report;
      const fields = await fieldsOf(bytes);
      expect(fields.get('Version')).toBe(String(lock.version));
      expect(fields.get('Positions held')).toBe(String(content.lines.filter((l) => l.held).length));
      expect(fields.get('Positions on record')).toBe(String(lock.positionsOnRecord));
      expect(fields.get('Content hash (SHA-256)')).toBe(lock.contentHash);
      // Totals: one row, column by column.
      const totals = await Promise.all(
        [0, 1, 2, 3, 4, 5, 6, 7, 8].map((i) => column(bytes, 'Totals', i)),
      );
      expect(totals.map((cells) => cells.length)).toEqual([1, 1, 1, 1, 1, 1, 1, 1, 1]);
      expect(totals[0]).toEqual([String(summary.activeInvestments)]);
      expect(totals.slice(1, 8).map((cells) => cells[0])).toEqual(
        [
          summary.invested,
          summary.distributions,
          summary.nav,
          summary.dpi,
          summary.rvpi,
          summary.tvpi,
          summary.grossMoic,
        ].map(money),
      );
      // A flagged IRR is not a figure to print (docs/06): the word of the content stands for it,
      // the word the page shows and the report's own note names.
      if (summary.irrFlag === null) expect(totals[8]).toEqual([rate(summary.grossIrr)]);
      else expect(totals[8]).toEqual([content.words.irrNotMeaningful]);
      expect(await column(bytes, 'Vehicles', 1)).toEqual(byVehicle.map((v) => String(v.count)));
      const vehicleFigures = [
        byVehicle.map((v) => v.invested),
        byVehicle.map((v) => v.distributions),
        byVehicle.map((v) => v.nav),
        byVehicle.map((v) => v.grossMoic),
      ];
      for (const [offset, figures] of vehicleFigures.entries())
        expect(await column(bytes, 'Vehicles', offset + 2)).toEqual(figures.map(money));
      expect(await column(bytes, 'Movers', 3)).toEqual(movers.map((m) => money(m.priorFairValue)));
      expect(await column(bytes, 'Movers', 4)).toEqual(movers.map((m) => money(m.fairValue)));
      expect(await column(bytes, 'Movers', 5)).toEqual(movers.map((m) => rate(m.changePct)));
      expect(await column(bytes, 'Capital activity', 8)).toEqual(
        capitalActivity.map((n) => money(n.amount)),
      );
      expect(await column(bytes, 'Capital activity', 10)).toEqual(
        capitalActivity.map((n) => money(n.settledAmount)),
      );
      // Every row of the content is in the file, in the content's order, and no other.
      expect(await column(bytes, 'Positions', 0)).toEqual(content.lines.map((l) => l.ref));
      expect((await column(bytes, 'Commentary', 0)).join(' ')).toBe(
        content.report.commentary.paragraphs.join(' '),
      );
      expect((await column(bytes, 'Notes', 0)).join(' ')).toBe(content.report.footnotes.join(' '));
    }
  });

  it('says a date in words, a notice type in words, and whether a position is held; a missing figure is the placeholder', async () => {
    const { bytes } = file();
    const fields = await fieldsOf(bytes);
    expect(fields.get('As of')).toBe('Jul 11, 2025');
    expect(fields.get('Period end')).toBe('Jun 30, 2025');
    expect(fields.get('Issued on')).toBe('Jul 11, 2025');
    expect(await column(bytes, 'Capital activity', 0)).toEqual(['Capital call', 'Distribution']);
    expect(await column(bytes, 'Positions', 3)).toEqual(['Yes', 'Yes', 'Yes', 'No']);
    expect(await column(bytes, 'Totals', 3)).toEqual(['36,750,000.00']);
    expect(await column(bytes, 'Totals', 8)).toEqual(['14.23%']);
    expect(await column(bytes, 'Vehicles', 3)).toEqual(['4,500,000.00', MISSING]);
    // The classification line is the note the content cites, on the first page.
    expect((await readBack(bytes)).pages[0]?.text).toContain(FIXED_ISSUE.notes[0]!.text);
  });
});
