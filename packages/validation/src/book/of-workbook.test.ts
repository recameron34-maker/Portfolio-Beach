import { describe, expect, it } from 'vitest';
import type { BookFileReading, BookGrid } from './reading.js';
import { ofWorkbook } from './of-workbook.js';
import { drawnSheet, readSheets, saidLines, sheetOf } from './fixtures.js';

/*
 * Whose figures a workbook holds: what its own cover says, before what the file is called
 * (decision 0041, D51), and the names of tabs and files that name nobody. Every name is invented.
 */

const COMMITMENTS = `
Fund                        | Vintage | Commitment | Paid in | NAV
Example Ridgeline Fund VI   | 2018    | 20.0       | 19.1    | 16.2
Trial Northgate Buyout IV   | 2017    | 15.0       | 14.6    | 8.1
Mock Alder Growth II        | 2018    | 10.0       | 9.6     | 10.9
`;
const MARKS = `
Company               | 30-Jun-26 | 30-Sep-26
Sample Alder Software | 35.9      | 37.3
Mock Larch Aerospace  | 58.2      | 61.4
`;
const FLOWS = `
Date       | Type         | Amount
2021-03-15 | Contribution | 18,000,000
2025-12-15 | Distribution | 2,500,000
`;
const sheet = (name: string, ...lines: string[]): BookGrid =>
  drawnSheet(name, `\n${lines.join('\n').trim()}\n`);
const cover = (lines: string, name = 'Cover'): BookGrid => sheet(name, lines);
/** What each row of a sheet has in a field. */
const valuesOf = (reading: BookFileReading, name: string, field: string): unknown[] =>
  reading.rows.flatMap((row) => (row.sheet === name ? [row.values[field]] : []));
const askedOf = (reading: BookFileReading, name?: string): Record<string, string> =>
  Object.fromEntries(sheetOf(reading, name).needs.map(({ field, reason }) => [field, reason]));
const said = (...grids: BookGrid[]): Record<string, string> =>
  Object.fromEntries([...ofWorkbook(grids)].map(([party, { value }]) => [party, value]));
const OTHER = sheet('Flows', FLOWS);

describe('the cover of a workbook', () => {
  it('names the vehicle of every sheet that does not name one itself', () => {
    const reading = readSheets(
      [
        cover(`
        Sample Harbor Fund of Funds IV
        Quarterly report backup
        Quarter ended 30 September 2026

        Prepared by | DO | 2026-11-12
        Status      | Final |
        `),
        sheet('Performance', COMMITMENTS),
      ],
      [],
      'FoF IV Q3 2026 report backup.xlsx',
    );
    expect(sheetOf(reading, 'Performance').kind).toBe('commitment');
    expect(askedOf(reading, 'Performance')).not.toHaveProperty('vehicle');
    expect(valuesOf(reading, 'Performance', 'vehicle')).toEqual([
      'Sample Harbor Fund of Funds IV',
      'Sample Harbor Fund of Funds IV',
      'Sample Harbor Fund of Funds IV',
    ]);
  });

  it('says it with a label as well, on a summary or an overview', () => {
    for (const [name, lines, expected] of [
      ['Summary', 'IRR summary\nVehicle: Sample Harbor Fund of Funds IV', 'vehicle'],
      ['Overview', 'Overview\nVehicle | Sample Harbor Fund of Funds IV', 'vehicle'],
      ['Contents', 'Fund: Sample Harbor Fund of Funds IV', 'vehicle'],
      ['Title page', 'Sponsor fund | Example Growth Partners V', 'fund'],
      ['Deal summary', 'Company | Trial Birch Holdings\nSector | Industrials', 'company'],
      ['Index', 'Sample Harbor Fund of Funds IV, L.P.', 'vehicle'],
    ] as const)
      expect(Object.keys(said(cover(lines, name), OTHER)), lines).toEqual([expected]);
  });

  it('says nothing where it names two, or none', () => {
    for (const lines of [
      'Sample Beach Co-Invest I\nSample Beach Co-Invest II',
      'Vehicle | Sample Beach Co-Invest I\nVehicle | Sample Beach Co-Invest II',
      'Portfolio monitoring book\nQuarter ended | 2026-09-30',
      'Sample Beach Capital\nPrepared by | DO',
    ])
      expect(said(cover(lines), OTHER), lines).toEqual({});
  });

  it('is not misled by a list of the sheets, or by a table of two columns', () => {
    expect(
      said(
        cover(`
        Sheet     | What it shows
        Dashboard | The quarter on one page
        Positions | Every holding with cost and value
        `),
        sheet('Positions', MARKS),
      ),
    ).toEqual({});
    expect(
      said(
        cover(
          `
          Vehicle                  | Fund
          Sample Beach Co-Invest I | Example Growth Partners V
          `,
          'Summary',
        ),
        OTHER,
      ),
    ).toEqual({});
  });

  it('gives way to what a sheet says itself', () => {
    const reading = readSheets([
      cover('Sample Harbor Fund of Funds IV'),
      sheet('Performance', `Demo Lakeshore SMA, performance\n${COMMITMENTS}`),
      sheet('Sample Harbor Fund of Funds V', COMMITMENTS),
    ]);
    expect(valuesOf(reading, 'Performance', 'vehicle')[0]).toBe('Demo Lakeshore SMA');
    expect(valuesOf(reading, 'Sample Harbor Fund of Funds V', 'vehicle')[0]).toBe(
      'Sample Harbor Fund of Funds V',
    );
  });

  it('is read on no single sheet, and on no sheet of another name', () => {
    expect(said(cover('Sample Harbor Fund of Funds IV'))).toEqual({});
    expect(said(cover('Sample Harbor Fund of Funds IV', 'Older'), OTHER)).toEqual({});
  });
});

describe('what a tab or a file is called', () => {
  it('names nobody where it only says what is in it', () => {
    for (const [file, tab] of [
      ['Development Q3 2026.xlsx', 'By quarter'],
      ['Quarterly charts Q3 2026.xlsx', 'NAV'],
      ['Board pack Q3 2026 final v3.xlsx', 'Flows'],
      ['backup.xlsx', 'Cash'],
      ['IRR BACKUP.xlsx', 'Sheet1'],
      ['Fund IRR calcs.xlsx', 'Drivers'],
      ['Entwicklung.xlsx', 'Bericht'],
    ] as const) {
      const reading = readSheets(sheet(tab, FLOWS), [], file);
      expect(sheetOf(reading).kind, file).toBe('cash_flow');
      expect(Object.keys(askedOf(reading)), file).toContain('company');
      for (const { values } of reading.rows) expect(values, file).not.toHaveProperty('company');
    }
  });

  it('is asked about where it could be a name, and is not taken without a word', () => {
    const reading = readSheets(sheet('Flows', FLOWS), [], 'Trial Cedar flows Q3 2026.xlsx');
    expect(askedOf(reading).company).toBe(
      'No heading and no title says what the rows are of. Name the company here if it is one for them all, or say which column holds the names. The name of the file says "Trial Cedar": is that it?',
    );
    for (const { values } of reading.rows) expect(values).not.toHaveProperty('company');
  });

  it('is taken from a tab that has the form of a name, or that a list of the file has', () => {
    const own = readSheets(sheet('Trial Cedar Holdings', FLOWS));
    expect(own.rows.map(({ values }) => values.company)).toEqual([
      'Trial Cedar Holdings',
      'Trial Cedar Holdings',
    ]);
    // A file is often a copy of another: what stands in its name alone is asked about.
    const file = readSheets(sheet('Flows', FLOWS), [], 'Trial Cedar Holdings flows.xlsx');
    expect(askedOf(file).company).toContain(
      'The name of the file says "Trial Cedar Holdings": is that it?',
    );
    for (const { values } of file.rows) expect(values).not.toHaveProperty('company');
    const listed = readSheets([
      sheet('Companies', 'Company | Sector\nTrial Cedar | Software\nMock Larch | Aerospace'),
      sheet('Trial Cedar', FLOWS),
    ]);
    expect(valuesOf(listed, 'Trial Cedar', 'company')).toEqual(['Trial Cedar', 'Trial Cedar']);
  });

  it('is no vehicle where every word of it says what is in it', () => {
    const reading = readSheets(
      sheet('Funds', `Primary programme, 30-Jun-26, $m\n${COMMITMENTS}`),
      [],
      'Fund monitoring Q2 2026.xlsx',
    );
    expect(askedOf(reading).vehicle).toBe('No column and no title gives the vehicle.');
    for (const { values } of reading.rows) expect(values).not.toHaveProperty('vehicle');
  });

  it('leaves the name in a title as it stands', () => {
    const reading = readSheets(
      sheet('Flows', `Trial Cedar\n${FLOWS}`),
      [],
      'Development Q3 2026.xlsx',
    );
    expect(reading.rows.map(({ values }) => values.company)).toEqual([
      'Trial Cedar',
      'Trial Cedar',
    ]);
    expect(saidLines(sheetOf(reading)).filter((line) => line.startsWith('error'))).toEqual([]);
  });
});
