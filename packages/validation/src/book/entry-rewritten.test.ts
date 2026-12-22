import { describe, expect, it } from 'vitest';
import { gridOfLines, SENT_EXPLAINS, SENT_SHEETS, sentGrid } from './entry-workbook.sent.js';
import type { SentSheet } from './entry-workbook.sent.js';
import { columnLines, readSheets, saidLines, sheetOf, skippedLines } from './fixtures.js';
import { csvGrids } from './grids.js';
import type { BookFileReading } from './reading.js';

/*
 * A team has a program fill in the entry workbook, and the program writes a workbook of its own
 * after it: its headings as names of fields, its sheets numbered, a column for where each row was
 * found. It is still the entry workbook, and is read as exactly (decision 0041, D7).
 */

/** What was read, without what the program may write in its own way: names of sheets and headings. */
const read = ({ sheets, rows }: BookFileReading): unknown => ({
  sheets: sheets.map(({ use, kind, confidence, columns, needs, rowCount }) => ({
    use,
    kind,
    confidence,
    needs,
    rowCount,
    fields: columns.map(({ field }) => field),
  })),
  rows: rows.map(({ row, kind, values }) => ({ row, kind, values })),
});
/** The sheets that take records, each written by `write`; without the sheets that explain them. */
const written = (write: (sheet: SentSheet, at: number) => SentSheet) =>
  SENT_SHEETS.map((sheet, at) => sentGrid(write(sheet, at)));
const exact = read(readSheets(written((sheet) => sheet)));
const words = (text: string): string[] =>
  text
    .replace(/'/g, '')
    .split(/[^A-Za-z0-9]+/)
    .filter((word) => word !== '');

describe('the entry workbook written again by a program', () => {
  it.each<[string, (heading: string) => string]>([
    ['as names of fields', (heading) => words(heading).join('_').toLowerCase()],
    [
      'as one word',
      (heading) =>
        words(heading)
          .map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
          .join(''),
    ],
    ['in capitals', (heading) => heading.toUpperCase()],
    ['with a star', (heading) => `${heading} *`],
  ])('is read the same with its headings written %s', (_how, write) => {
    const sheets = written((sheet) => ({ ...sheet, headings: sheet.headings.map(write) }));
    expect(read(readSheets(sheets))).toEqual(exact);
  });

  it.each<[string, (name: string, at: number) => string]>([
    ['numbered', (name, at) => `${String(at + 1)}. ${name}`],
    ['written as names of files', (name) => words(name).join('_').toLowerCase()],
    ['written as one word', (name) => words(name).join('')],
    ['not named at all', (_name, at) => `Sheet${String(at + 1)}`],
  ])('is read the same with its sheets %s', (_how, write) => {
    const sheets = written((sheet, at) => ({ ...sheet, name: write(sheet.name, at) }));
    expect(read(readSheets(sheets))).toEqual(exact);
  });

  it('is read the same with columns of the program beside its own, which are said not to be read', () => {
    const added = ['Source file', 'Confidence', 'AI comment', 'Row ID'];
    const reading = readSheets(
      written((sheet) => ({
        ...sheet,
        headings: [...sheet.headings, ...added],
        rows: sheet.rows.map((row) => [...row, 'Example schedule.xlsx', 'High', 'Page 3', '7']),
      })),
    );
    const plain = readSheets(written((sheet) => sheet));
    expect(reading.rows.map(({ values }) => values)).toEqual(
      plain.rows.map(({ values }) => values),
    );
    for (const [at, { name, use, kind, confidence }] of plain.sheets.entries()) {
      expect(reading.sheets[at]).toMatchObject({ name, use, kind, confidence });
      if (!use) continue;
      const lines = columnLines(sheetOf(reading, name));
      expect(lines.slice(-4).map((line) => line.replace(/^[A-Z]+ /, ''))).toEqual(
        added.map((heading) => `${heading}: none`),
      );
    }
  });

  it('knows a sheet of its own by the name and what its rows are, with few of its columns left', () => {
    const three = SENT_SHEETS.slice(0, 1)
      .concat(SENT_SHEETS.slice(6, 8))
      .map((sheet) => sentGrid(sheet));
    const clients = gridOfLines('Sponsors', [
      ['Sponsor', 'Source file', 'Confidence', 'Page'],
      ['Example Pine Partners', 'Example schedule.xlsx', 'High', '3'],
    ]);
    const sheet = sheetOf(readSheets([...three, clients]), 'Sponsors');
    expect(sheet).toMatchObject({ use: true, kind: 'sponsor', rowCount: 1 });
    // The same rows on a sheet that is not one of its own are still asked about.
    const other = sheetOf(readSheets([...three, { ...clients, name: 'Found' }]), 'Found');
    expect(other).toMatchObject({ use: false, kind: 'sponsor', confidence: 'unsure' });
  });

  it('is known sheet by sheet as text files with such headings and columns', () => {
    for (const { name, headings, rows } of SENT_SHEETS) {
      const asked = [headings.map((heading) => words(heading).join('_').toLowerCase()), ...rows];
      const text = asked
        .map((line, i) => [...line, i === 0 ? 'source_file' : 'Example.pdf'])
        .map((line) => line.map((cell) => `"${cell}"`).join(','))
        .join('\n');
      const called = `${words(name).join('_').toLowerCase()}.csv`;
      const plain = readSheets([gridOfLines(name, [headings, ...rows])]);
      const reading = readSheets(csvGrids(text, called), [], called);
      expect(
        reading.rows.map(({ values }) => values),
        called,
      ).toEqual(plain.rows.map(({ values }) => values));
      expect(sheetOf(reading), called).toMatchObject({
        use: sheetOf(plain).use,
        kind: sheetOf(plain).kind,
        confidence: 'sure',
      });
    }
  });
});

describe('a line under the headings that says how to fill them in', () => {
  const holdings = SENT_SHEETS.find(({ name }) => name === 'Holdings');
  if (holdings === undefined) throw new Error('no holdings');
  const hint = (heading: string): string =>
    /date|As of/.test(heading)
      ? 'YYYY-MM-DD'
      : /Cost|Paid|Value|Commitment|Distributions|Unfunded/.test(heading)
        ? 'Number'
        : 'Text';
  it.each<[string, readonly string[]]>([
    [
      'which are needed',
      holdings.headings.map((h) => (/Company|Vehicle|As of/.test(h) ? 'Required' : 'Optional')),
    ],
    ['what to write', holdings.headings.map(hint)],
  ])('is no record, when it says %s', (_what, line) => {
    const grid = sentGrid(holdings, [line, ...holdings.rows]);
    const reading = readSheets([...SENT_EXPLAINS, grid]);
    const sheet = sheetOf(reading, 'Holdings');
    expect(reading.rows.map(({ row }) => row)).toEqual([4, 5]);
    expect(skippedLines(sheet)).toContain('3: It says how to fill in the columns.');
    expect(saidLines(sheet)).toEqual([]);
  });

  it.each(['Optional', 'Required', 'Text'])('is no client in a list of names alone: %s', (line) => {
    const names = ['Example Pension Plan', 'Example Insurance Company'];
    const rows = [[line], ...names.map((name) => [name])];
    const over = 'One row for each client. Records start in row 3.';
    const clients = { name: 'Clients', over, headings: ['Client'], rows };
    const reading = readSheets([...SENT_EXPLAINS, sentGrid(clients)]);
    expect(reading.rows.map(({ row, values }) => [row, values['client']])).toEqual([
      [4, names[0]],
      [5, names[1]],
    ]);
    expect(skippedLines(sheetOf(reading, 'Clients'))).toContain(
      '3: It says how to fill in the columns.',
    );
  });
});
