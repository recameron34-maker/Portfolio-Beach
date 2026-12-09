import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { columnOf, longIssue, moneyOf, rateOf, readBack } from './fixtures/pdf-read.js';
import { FIXED_ISSUE, FIXED_ISSUE_LOCK, PREPARED_FOR } from './fixtures/weekly-content.js';
import type { FixtureContent } from './fixtures/weekly-content.js';
import { PDF_MAX_CHARACTERS, PDF_MEDIA_TYPE, PDF_PAGE } from './pdf-page.js';
import { pdfGeometry, pdfSections } from './pdf-geometry.js';
import { FileNotWritableError } from './render.js';
import { lintTemplates } from './template.js';
import type { ReportTemplate, TemplateSheet } from './template.js';
import { weeklyFileRenderer } from './weekly-file.js';

/*
 * The PDF binder (decision 0031, D29): the cells a template makes of its content, set on
 * pages. A small template of an issue stands for any: a titled section of fixed blocks, a
 * table of words and figures, and a table of one narrow column that wraps.
 */

const MISSING = '-';
const SAMPLE: ReportTemplate = {
  code: 'sample_pdf',
  version: 1,
  format: 'pdf',
  content: 'weekly_issue',
  title: 'Sample report',
  bases: ['gross'],
  sheets: [
    {
      name: 'Summary',
      columnWidths: [30, 120],
      blocks: [
        { kind: 'title' },
        { kind: 'field', label: 'As of', token: 'issue.asOf' },
        { kind: 'note', code: 'classification' },
      ],
    },
    {
      name: 'Movers',
      columnWidths: [20, 46, 23, 18, 18],
      blocks: [
        {
          kind: 'table',
          columns: [
            { label: 'Investment number', token: 'mover.ref', style: 'text' },
            { label: 'Company', token: 'mover.company', style: 'text' },
            { label: 'Prior fair value (USD)', token: 'mover.priorFairValue', style: 'money' },
            { label: 'Fair value (USD)', token: 'mover.fairValue', style: 'money' },
            { label: 'Change', token: 'mover.change', style: 'percent' },
          ],
        },
      ],
    },
    {
      name: 'Commentary',
      columnWidths: [40],
      blocks: [
        {
          kind: 'table',
          columns: [{ label: 'Commentary', token: 'commentary.paragraph', style: 'text' }],
        },
      ],
    },
  ],
};

const render = weeklyFileRenderer({ maxBytes: 4_000_000, missing: MISSING });
const sha256 = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');
function bytesOf(content: FixtureContent = FIXED_ISSUE, template = SAMPLE): Uint8Array {
  const result = render(content, template, FIXED_ISSUE_LOCK);
  if ('refused' in result) throw new Error(`refused: ${result.refused}`);
  return result.bytes;
}
const column = (bytes: Uint8Array, name: string, index: number): Promise<string[]> =>
  columnOf(bytes, SAMPLE, name, index);
const withMovers = (movers: FixtureContent['report']['movers']): FixtureContent => ({
  ...FIXED_ISSUE,
  report: { ...FIXED_ISSUE.report, movers },
});

describe('the PDF binder', () => {
  it('gives the same bytes twice, under the as-of date and the version, with no person, producer or clock', async () => {
    const once = render(FIXED_ISSUE, SAMPLE, FIXED_ISSUE_LOCK);
    const again = render(structuredClone(FIXED_ISSUE), structuredClone(SAMPLE), {
      ...FIXED_ISSUE_LOCK,
    });
    if ('refused' in once || 'refused' in again) throw new Error('the fixture renders');
    expect(sha256(again.bytes)).toBe(sha256(once.bytes));
    expect(once.fileName).toBe('weekly-report-2025-07-11-v1.pdf');
    expect(once.mediaType).toBe(PDF_MEDIA_TYPE);
    expect(Buffer.from(once.bytes).toString('latin1')).not.toContain(PREPARED_FOR);
    // Only the template's title and the day of the issue.
    expect((await readBack(once.bytes)).info).toEqual({
      title: 'Sample report',
      creationDate: 'D:20250711000000Z',
    });
  });

  it('prints dollars with separators and a rate as a percentage, digit for digit; a missing figure is the placeholder, never zero', async () => {
    const bytes = bytesOf();
    const { movers } = FIXED_ISSUE.report;
    expect(await column(bytes, 'Movers', 2)).toEqual(['9,000,000.00', '12,000,000.00', MISSING]);
    expect(await column(bytes, 'Movers', 4)).toEqual(['15%', '-9.16666667%', MISSING]);
    // Undone, each is the stored decimal string.
    expect((await column(bytes, 'Movers', 3)).map((shown) => moneyOf(shown, MISSING))).toEqual(
      movers.map((m) => moneyOf(m.fairValue, MISSING)),
    );
    expect((await column(bytes, 'Movers', 4)).map((shown) => rateOf(shown, MISSING))).toEqual([
      '0.15',
      '-0.0916666667',
      MISSING,
    ]);
  });

  it('sets a section under its name, a field beside its label, and wraps words inside their column', async () => {
    const bytes = bytesOf();
    const first = (await readBack(bytes)).pages[0];
    expect(first?.lines.slice(0, 3).map((line) => line.text)).toEqual([
      'Sample report',
      'As of Jul 11, 2025',
      FIXED_ISSUE.notes[0]?.text,
    ]);
    expect(first?.text).toContain('\nMovers\nInvestment number Company');
    // A paragraph wider than its column takes several lines, and loses no word.
    const lines = await column(bytes, 'Commentary', 0);
    expect(lines.length).toBeGreaterThan(FIXED_ISSUE.report.commentary.paragraphs.length);
    expect(lines.join(' ')).toBe(FIXED_ISSUE.report.commentary.paragraphs.join(' '));
  });

  it('a table that passes the foot of a page goes on under its header, and loses no row', async () => {
    const content = longIssue(120);
    const bytes = bytesOf(content);
    const document = await readBack(bytes);
    const withHeader = document.pages.filter((page) =>
      page.lines.some((line) => line.text.startsWith('Investment number Company')),
    );
    expect(withHeader.length).toBeGreaterThan(1);
    expect(await column(bytes, 'Movers', 0)).toEqual(content.lines.map((l) => l.ref));
    expect((await column(bytes, 'Movers', 3)).map((shown) => moneyOf(shown, MISSING))).toEqual(
      content.report.movers.map((m) => moneyOf(m.fairValue, MISSING)),
    );
    // Every page says which it is of how many, and nothing is set under the foot.
    document.pages.forEach((page, index) => {
      expect(page.lines.at(-1)?.text).toBe(`Sample report ${index + 1} / ${document.pageCount}`);
      expect(Math.min(...page.runs.map((run) => run.y))).toBeGreaterThanOrEqual(PDF_PAGE.margin);
    });
    // More rows move nothing but the length of their table.
    expect(pdfGeometry(document, SAMPLE)).toEqual(pdfGeometry(await readBack(bytesOf()), SAMPLE));
  });

  it('never leaves a heading or a header at the foot of a page: both go on with a first row that wraps past it', async () => {
    // A first paragraph of several lines in a narrow column, under a table of every length
    // that brings the section to the foot of a page.
    const paragraph = Array.from({ length: 30 }, () => 'figures').join(' ');
    let turned = 0;
    for (let rows = 30; rows < 48; rows += 1) {
      const long = longIssue(rows);
      const content: FixtureContent = {
        ...long,
        report: {
          ...long.report,
          commentary: { ...long.report.commentary, paragraphs: [paragraph] },
        },
      };
      const sections = pdfSections(await readBack(bytesOf(content)), SAMPLE);
      const commentary = sections.find((section) => section.name === 'Commentary');
      const movers = sections.find((section) => section.name === 'Movers');
      const first = commentary?.body[0];
      expect(first?.page, `${rows} rows`).toBe(commentary?.heading.page);
      expect(commentary?.header[0]?.page, `${rows} rows`).toBe(first?.page);
      if (commentary?.heading.page !== movers?.body.at(-1)?.page) turned += 1;
    }
    // Some of those lengths did send the section to a new page: the rule was asked.
    expect(turned).toBeGreaterThan(0);
    expect(turned).toBeLessThan(18);
  });

  it('a name the PDF writer cannot write refuses the file with a sentence naming the position', () => {
    const named = withMovers(
      FIXED_ISSUE.report.movers.map((m, i) => (i === 1 ? { ...m, companyName: 'Wisła Works' } : m)),
    );
    let thrown: unknown;
    try {
      render(named, SAMPLE, FIXED_ISSUE_LOCK);
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(FileNotWritableError);
    const refusal = thrown as FileNotWritableError;
    expect(refusal.at).toEqual({ sheet: 'Movers', cell: 'row 3, column 2' });
    expect(refusal.message).toBe(
      'The PDF cannot be made: row 3, column 2 of the section Movers holds a character a PDF of this kind cannot write (U+0142).',
    );
    // The place and the character, never the name.
    expect(refusal.message).not.toContain('Works');
  });

  it('refuses a figure wider than its column, by its place and never its value, and a file over the size limit', () => {
    const wide = withMovers(
      FIXED_ISSUE.report.movers.map((m, i) =>
        i === 0 ? { ...m, fairValue: '12345678901234567890.25' } : m,
      ),
    );
    expect(() => render(wide, SAMPLE, FIXED_ISSUE_LOCK)).toThrow(
      'The PDF cannot be made: row 2, column 4 of the section Movers holds a figure wider than its column.',
    );
    const tiny = weeklyFileRenderer({ maxBytes: 100, missing: MISSING });
    expect(tiny(FIXED_ISSUE, SAMPLE, FIXED_ISSUE_LOCK)).toEqual({ refused: 'too_large' });
  });
});

describe('lintTemplates, a template of a PDF', () => {
  const lint = (change: (sheets: TemplateSheet[]) => void): string[] => {
    const sheets = structuredClone(SAMPLE.sheets) as TemplateSheet[];
    change(sheets);
    return lintTemplates({ labelMaxLength: 40, templates: [{ ...SAMPLE, sheets }] });
  };
  const widths = (sheet: TemplateSheet | undefined, columnWidths: number[]): void => {
    if (sheet !== undefined) Object.assign(sheet, { columnWidths });
  };

  it('passes the sample, whose widest section is as wide as a page holds', () => {
    expect(lint(() => undefined)).toEqual([]);
    expect(lint((sheets) => widths(sheets[0], [30, PDF_MAX_CHARACTERS - 30]))).toEqual([]);
  });

  it('refuses a section wider than the page, and a label wider than its column', () => {
    expect(lint((sheets) => widths(sheets[0], [30, PDF_MAX_CHARACTERS - 29]))).toEqual([
      `sample_pdf v1, sheet Summary: the widths add up to ${PDF_MAX_CHARACTERS + 1} characters and a PDF page holds ${PDF_MAX_CHARACTERS}`,
    ]);
    expect(lint((sheets) => widths(sheets[1], [20, 46, 23, 18, 4]))).toEqual([
      'sample_pdf v1, sheet Movers, block 1, column 5: the label is wider than its column',
    ]);
  });
});
