import { describe, expect, it } from 'vitest';
import { D } from '@pb/calc';
import { bookReading } from '@pb/contracts';
import type { BookReading } from '@pb/contracts';
import type { FileFacts } from '@pb/report-engine';
import { ControlTotals } from '@pb/validation';
import { readWorkbook } from '@pb/xlsx';
import type { WorkbookSheet } from '@pb/xlsx';
import { nodeInflateRaw } from '@pb/xlsx/node';
import { EXPORT_MADE } from '../../test/downloads.js';
import { STAND_IN_FILES, standInBook } from './test-api.js';
import { totalLines, totalsWorkbook } from './totals-workbook.js';
import { hold } from './totals.js';
import type { TotalGiven } from './totals.js';

const readingOf = (fileName: string): BookReading =>
  bookReading.parse(
    standInBook().answer('POST', '/api/v1/book/readings', { fileName, contentBase64: 'AAAA' })
      ?.body,
  );
const workbookOf = async (
  reading: BookReading,
  given: TotalGiven[] = [],
): Promise<WorkbookSheet[]> => {
  const control = new ControlTotals(reading);
  const now = { control, held: given.map((total) => hold(control, total)) };
  const facts: FileFacts = {
    title: 'Control totals',
    what: 'Each amount of the file added up. Taken in Dec 21, 2026.',
    record: reading.fileName,
    rows: totalLines(now),
    made: EXPORT_MADE,
  };
  const made = totalsWorkbook(reading.fileName, now, facts);
  return (await readWorkbook(made, { inflateRaw: nodeInflateRaw })).sheets;
};
/** Its sheets of totals; the one in front says what the file is. */
const read = async (fileName: string, given: TotalGiven[] = []): Promise<WorkbookSheet[]> =>
  (await workbookOf(readingOf(fileName), given)).slice(1);
/** The lines of a sheet by their headings. */
const linesOf = (sheet: WorkbookSheet | undefined): Record<string, string>[] => {
  const [, headings = [], ...rows] = sheet?.rows ?? [];
  return rows.map((row) =>
    Object.fromEntries(headings.map((heading, at) => [heading, row[at] ?? ''])),
  );
};

describe('the control totals as a workbook', () => {
  it('has a sheet for each way a file can be added up, and says which file it is of', async () => {
    const [about, ...sheets] = await workbookOf(readingOf(STAND_IN_FILES.holdings));
    expect(sheets.map(({ name }) => name)).toEqual(['Whole sheets', 'By vehicle']);
    expect(sheets[0]?.rows[0]).toEqual(['Control totals of holdings-q3.xlsx']);
    const lines = sheets.reduce((sum, sheet) => sum + linesOf(sheet).length, 0);
    expect(about?.name).toBe('About this file');
    expect(about?.rows).toEqual(
      expect.arrayContaining([
        ['What it is', 'Each amount of the file added up. Taken in Dec 21, 2026.'],
        ['Record', 'holdings-q3.xlsx'],
        ['Currency', 'The one beside each amount, amounts in full'],
        ['Rows', String(lines)],
      ]),
    );
    expect((await read(STAND_IN_FILES.flows)).map(({ name }) => name)).toEqual([
      'Whole sheets',
      'By date',
      'By vehicle',
    ]);
  });

  it('writes every sum as a number, and the parts of each line add up to it', async () => {
    for (const name of [STAND_IN_FILES.holdings, STAND_IN_FILES.flows, STAND_IN_FILES.tracker])
      for (const sheet of await read(name)) {
        const lines = linesOf(sheet);
        expect(lines.length).toBeGreaterThan(1);
        for (const line of lines) {
          const parts = ['New', 'Changed', 'On record', 'To settle', 'Left out'];
          const sum = parts.reduce((all, part) => all.plus(D(line[part] ?? '')), D('0'));
          expect(sum.eq(D(line['In the file'] ?? ''))).toBe(true);
        }
      }
    const [holdings] = await read(STAND_IN_FILES.holdings);
    expect(linesOf(holdings).slice(0, 2)).toMatchObject([
      { Sheet: 'Holdings', Column: 'Rows', Date: 'Sep 30, 2026', 'In the file': '42' },
      {
        Column: 'Cost',
        Currency: 'USD',
        'In the file': '855750000.00',
        'Into the book': '828250000.00',
      },
    ]);
  });

  it('says how far a round total agrees, and holds none against another currency', async () => {
    const cost = { sheet: 'Holdings', measure: 'cost', currency: 'USD' };
    const lineOf = async (given: string): Promise<Record<string, string> | undefined> =>
      linesOf((await read(STAND_IN_FILES.holdings, [{ ...cost, given }]))[0])[1];
    // 828,250,000 go into the book.
    expect(await lineOf('828m')).toMatchObject({
      'Should be': '828000000',
      Difference: '-250000.00',
      Agrees: 'Yes',
      'What could explain it': 'Agrees to the nearest $1,000,000.',
    });
    expect(await lineOf('828.25m')).toMatchObject({
      Difference: '0.00',
      Agrees: 'Yes',
      'What could explain it': '',
    });
    const other = await lineOf('EUR 828.25m');
    expect(other).toMatchObject({
      'Should be': 'EUR 828.25m',
      Difference: 'Given in EUR',
      Agrees: 'No',
    });
    expect(other?.['What could explain it']).toMatch(/so the two are not compared/);
  });

  it('says on each line what all of its sheet is of', async () => {
    const typesOf = async (reading: BookReading): Promise<string[]> =>
      linesOf((await workbookOf(reading))[1]).map(({ Column, Type }) => `${Column}: ${Type}`);
    const flows = readingOf(STAND_IN_FILES.flows);
    const calls = flows.rows.filter(({ values }) => values.flowType === 'flow_type.contribution');
    expect(await typesOf({ ...flows, rows: calls })).toEqual([
      'Rows: Contribution',
      'Amount: Contribution',
    ]);
    expect((await typesOf(flows)).slice(0, 2)).toEqual(['Rows: ', 'Amount: ']);
  });

  it('has the vehicles on their own sheet, and what was given beside its line', async () => {
    const cost = { sheet: 'Holdings', measure: 'cost', currency: 'USD' };
    const [whole, vehicles] = await read(STAND_IN_FILES.holdings, [
      { ...cost, given: '855.75m', by: 'Operations One', at: '2026-12-21T09:00:00.000Z' },
      { ...cost, vehicle: 'Example Shore Income Fund', given: '336.5m' },
    ]);
    const [, first] = linesOf(whole);
    expect(first).toMatchObject({
      'Should be': '855750000',
      Difference: '27500000.00',
      Agrees: 'No',
      'Who gave it, and why it was added all the same': 'Given by Operations One on Dec 21, 2026.',
    });
    expect(first?.['What could explain it']).toMatch(/^Row \d+, .* has a problem and is not added/);
    // A line of a vehicle stands with its vehicle, and with whole sheets for it was given.
    expect(linesOf(whole).at(-1)).toMatchObject({ Vehicle: 'Example Shore Income Fund' });
    const own = linesOf(vehicles).filter((line) => line.Vehicle === 'Example Shore Income Fund');
    expect(own.map((line) => [line.Column, line['In the file'], line.Agrees])).toEqual([
      ['Rows', '16', ''],
      ['Cost', '336500000.00', 'Yes'],
      ['Distributions to date', '28380000.00', ''],
      ['Value', '393500000.00', ''],
    ]);
  });
});
