import { describe, expect, it } from 'vitest';
import { gridOfLines, SENT_EXPLAINS, SENT_SHEETS, sentWorkbook } from './entry-workbook.sent.js';
import { columnLines, readSheets, rowLines, saidLines, sheetOf, skippedLines } from './fixtures.js';
import { csvGrids } from './grids.js';
import type { BookFileReading, BookGrid } from './reading.js';

/*
 * The entry workbook as it comes back (decision 0041, D7): filled in by people and programs that
 * print the headings again, write where a row is from under it, add a sheet about what they did,
 * and name a file after more than its sheet. Its own rule is in entry-workbook.test.ts.
 */

const sent = (name: string): (typeof SENT_SHEETS)[number] => {
  const sheet = SENT_SHEETS.find((one) => one.name === name);
  if (sheet === undefined) throw new Error(`no sheet ${name}`);
  return sheet;
};
/** A sheet of the workbook with rows given by heading, or as they stand. */
const filled = (
  name: string,
  rows: readonly (Readonly<Record<string, string>> | readonly string[])[],
): BookGrid => {
  const { over, headings } = sent(name);
  const isLine = (row: (typeof rows)[number]): row is readonly string[] => Array.isArray(row);
  const lines = rows.map((row) =>
    isLine(row) ? row : headings.map((heading) => row[heading] ?? ''),
  );
  return gridOfLines(name, [[over ?? ''], headings, ...lines]);
};
const cedar = {
  Company: 'Example Cedar Holdings',
  Vehicle: 'Example Fund I',
  'As of': '2026-09-30',
  Currency: 'USD',
  Value: '4700000',
};
const maple = { ...cedar, Company: 'Example Maple Diagnostics', Value: '9100000' };

describe('rows that are no record', () => {
  it('sets aside the headings printed again and a line that says it is a note', () => {
    const reading = readSheets([
      ...SENT_EXPLAINS,
      filled('Holdings', [
        cedar,
        sent('Holdings').headings,
        maple,
        ['Source: the tracker of September'],
        ['Total', ...Array.from({ length: 16 }, () => ''), '13800000'],
      ]),
      filled('Companies', [
        { Company: 'Example Cedar Holdings' },
        { Company: 'Notes: two names were not sure' },
      ]),
    ]);
    const holdings = sheetOf(reading, 'Holdings');
    expect(skippedLines(holdings)).toEqual([
      '1: It stands over the table.',
      '4: It repeats the headings.',
      '6: It is a note, not a row.',
      '7: It is a total of other rows.',
    ]);
    expect(holdings.totals).toMatchObject([{ row: 7, stated: '13800000.00', agrees: true }]);
    expect(holdings.needs).toEqual([]);
    expect(rowLines(reading, 'Companies').map((line) => line.split(',')[0])).toEqual([
      '3 company: company Example Cedar Holdings A3',
    ]);
    expect(reading.rows.flatMap(({ findings }) => findings)).toEqual([]);
  });

  it('reads the same when a person says the headings are where they are', () => {
    const grids = sentWorkbook();
    const said = readSheets(grids, [{ sheet: 'Holdings', use: true, headerRow: 2 }]);
    expect(said).toEqual(readSheets(grids));
  });
});

describe('sheets beside its own', () => {
  const summary = gridOfLines('Summary', [
    ['Sheet', 'Rows', 'Sum of Value', 'Rows in the source', 'Difference'],
    ['Holdings', '2', '13800000', '2', '0'],
    ['Values', '4', '21000000', '4', '0'],
  ]);
  const spellings = gridOfLines('Spellings', [
    ['Name used', 'Other spelling', 'Seen in'],
    ['Example Cedar Holdings', 'Example Cedar Hldgs', 'Tracker'],
  ]);
  const disagree = gridOfLines('Two sources disagree', [
    ['Company', 'Vehicle', 'As of', 'Value', 'Value in the other source'],
    ['Example Cedar Holdings', 'Example Fund I', '2026-09-30', '4650000', '4700000'],
  ]);
  const grids = [
    ...SENT_EXPLAINS,
    filled('Holdings', [cedar, maple]),
    summary,
    spellings,
    disagree,
  ];

  it('are never read unasked, and only one that looks like records is asked about', () => {
    const reading = readSheets(grids);
    expect(reading.rows.map(({ sheet }) => sheet)).toEqual(['Holdings', 'Holdings']);
    expect(sheetOf(reading, 'Summary')).toMatchObject({ use: false, confidence: 'sure' });
    expect(sheetOf(reading, 'Spellings')).toMatchObject({ use: false, confidence: 'sure' });
    expect([summary, spellings].flatMap(({ name }) => saidLines(sheetOf(reading, name)))).toEqual([
      'note: It is about the files and the sheets, and holds no records of its own.',
      'note: It is no sheet of the entry workbook and its headings are none this portal knows, so nothing on it is read. It holds 1 row.',
    ]);
    const asked = sheetOf(reading, 'Two sources disagree');
    expect(asked).toMatchObject({ use: false, kind: 'holding', confidence: 'unsure', rowCount: 1 });
    expect(saidLines(asked)).toEqual([
      'warning: It is no sheet of the entry workbook, and its rows look like holdings. Nothing on it is read until you say what they are.',
    ]);
  });

  it('are read once a person says what they are', () => {
    const reading = readSheets(grids, [
      { sheet: 'Two sources disagree', use: true, kind: 'mark' },
      { sheet: 'Spellings', use: false },
    ]);
    expect(sheetOf(reading, 'Two sources disagree')).toMatchObject({ use: true, kind: 'mark' });
    expect(reading.rows.at(-1)?.values).toMatchObject({
      company: 'Example Cedar Holdings',
      value: '4650000.00',
    });
    expect(saidLines(sheetOf(reading, 'Spellings'))).toEqual(['note: You left it out.']);
  });

  it('are kept apart too when the sheets that explain the workbook are gone', () => {
    const own = ['Clients', 'Holdings', 'Values'].map((name) => {
      const { headings, rows } = sent(name);
      return gridOfLines(name, [headings, ...rows]);
    });
    const reading = readSheets([...own, disagree]);
    expect(sheetOf(reading, 'Two sources disagree')).toMatchObject({
      use: false,
      confidence: 'unsure',
    });
    // Two sheets of a team's own file can be called and headed like ours by chance.
    const two = readSheets([...own.slice(0, 2), disagree]);
    expect(sheetOf(two, 'Two sources disagree')).toMatchObject({ use: true });
  });

  it('are read as before in a file that is not the entry workbook', () => {
    const { rows, sheets } = readSheets([disagree, summary]);
    expect(rows).toHaveLength(1);
    expect(sheets.map(({ use, confidence }) => [use, confidence])).toEqual([
      [true, 'sure'],
      [false, 'sure'],
    ]);
  });

  it('do not take the place of a sheet that is there, and do of one that is not', () => {
    const { headings } = sent('Holdings');
    const line = headings.map((heading) => ({ ...cedar })[heading as keyof typeof cedar] ?? '');
    const copy = gridOfLines('Holdings (2)', [[''], headings, line]);
    const beside = readSheets([...SENT_EXPLAINS, filled('Holdings', [cedar, maple]), copy]);
    expect(beside.rows).toHaveLength(2);
    expect(sheetOf(beside, 'Holdings (2)')).toMatchObject({
      use: false,
      kind: 'holding',
      confidence: 'unsure',
    });
    const alone = readSheets([...SENT_EXPLAINS, copy]);
    expect(sheetOf(alone)).toMatchObject({ use: false });
    expect(sheetOf(alone, 'Holdings (2)')).toMatchObject({ use: true, confidence: 'sure' });
    expect(alone.rows).toHaveLength(1);
  });
});

/** Each test reads many files, on a machine that may be busy with others. */
const MANY = { timeout: 60_000 };

describe('a text file for each sheet', MANY, () => {
  const textOf = (name: string): string =>
    [sent(name).headings, ...sent(name).rows]
      .map((line) => line.map((cell) => `"${cell}"`).join(','))
      .join('\r\n');
  const readAs = (called: string, name: string): BookFileReading =>
    readSheets(csvGrids(textOf(name), called), [], called);
  /** A reading without the name it was read under. */
  const without = ({ rows, sheets }: BookFileReading): unknown => ({
    rows: rows.map(({ sheet: _sheet, ...row }) => row),
    sheets: sheets.map(({ name: _name, ...sheet }) => sheet),
  });

  it('is its sheet however the program that wrote it named the file', () => {
    for (const { name } of SENT_SHEETS) {
      const exact = without(readAs(`${name}.csv`, name));
      for (const called of [
        `${name.replace(/ /g, '_')}.csv`,
        `${name.toLowerCase().replace(/ /g, '-')}.csv`,
        `Entry workbook - ${name}.csv`,
        `Portfolio Beach entry workbook-${name}.csv`,
        `${name} (1).csv`,
        `${name} filled.csv`,
      ])
        expect(without(readAs(called, name)), called).toEqual(exact);
    }
  });

  it('is known by the name of the file when its one sheet has none', () => {
    for (const { name, headings, rows } of SENT_SHEETS) {
      const lines = [headings, ...rows];
      const exact = without(readSheets([gridOfLines(name, lines)]));
      const called = `${name.toLowerCase().replace(/ /g, '_')}.xlsx`;
      const reading = readSheets([gridOfLines('Sheet1', lines)], [], called);
      expect(without(reading), called).toEqual(exact);
    }
  });

  it('is never known by its name alone', () => {
    const text =
      'Company,Vehicle,As of,Fair value\r\nTrial Cedar,Sample Beach I,2026-09-30,4700000';
    const reading = readSheets(csvGrids(text, 'Securities.csv'), [], 'Securities.csv');
    expect(sheetOf(reading)).toMatchObject({ use: true, kind: 'holding' });
    expect(columnLines(sheetOf(reading)).at(-1)).toBe('D Fair value: value');
  });
});
