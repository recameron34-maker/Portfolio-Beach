import type { BookKind } from '@pb/contracts';
import { columnLetters } from '@pb/xlsx';
import { describe, expect, it } from 'vitest';
import {
  gridOfLines,
  SENT_EXPLAINS,
  SENT_SHEETS,
  sentGrid,
  sentWorkbook,
} from './entry-workbook.sent.js';
import type { SentSheet } from './entry-workbook.sent.js';
import { columnLines, readSheets, rowLines, saidLines, sheetOf } from './fixtures.js';
import { csvGrids } from './grids.js';
import { BOOK_KIND_ORDER, BOOK_KIND_SPECS } from './kinds.js';
import type { BookFileReading } from './reading.js';

/*
 * The entry workbook as it was given out comes back sheet by sheet for what it is, with nothing
 * guessed (decision 0041, D7): it is what a team without files of its own fills in, by hand or
 * with a program, and its names and headings are the portal's own.
 */

const kindOf = (name: string): BookKind | undefined =>
  BOOK_KIND_ORDER.find((kind) => BOOK_KIND_SPECS[kind].plural === name);
const sentSheet = (name: string): SentSheet => {
  const sheet = SENT_SHEETS.find((one) => one.name === name);
  if (sheet === undefined) throw new Error(`no sheet ${name}`);
  return sheet;
};
/** The sheets this portal takes records from. */
const TAKEN = SENT_SHEETS.filter(({ name }) => kindOf(name) !== undefined);
/** What it has no place for yet. This list only ever gets shorter. */
const LATER_SHEETS: readonly string[] = [];

/** A row's lines without the blanks: "company Example Cedar Holdings A3". */
const saysOf = (reading: BookFileReading, sheet: string): string[] =>
  rowLines(reading, sheet).map((line) => line.replace(/, \w+ none/g, ''));

/** Each heading with the field its words name in the registry. */
function expected({ name, headings }: SentSheet): string[] {
  const kind = kindOf(name);
  const spec = kind === undefined ? undefined : BOOK_KIND_SPECS[kind];
  return headings.map((heading, i) => {
    const field = spec?.fields.find(
      ({ label, party }) => (party === kind ? spec.label : label) === heading,
    );
    return `${columnLetters(i)} ${heading}: ${field?.key ?? 'none'}`;
  });
}

describe('the entry workbook', () => {
  it.each(TAKEN.map((sheet) => [sheet.name, sheet] as const))(
    'reads %s for what it is, each column by its heading',
    (name, sent) => {
      const reading = readSheets(sentWorkbook());
      const sheet = sheetOf(reading, name);
      expect(sheet).toMatchObject({
        use: true,
        kind: kindOf(name),
        confidence: 'sure',
        headerRow: 2,
        needs: [],
        rowCount: sent.rows.length,
      });
      expect(columnLines(sheet)).toEqual(expected(sent));
      expect(sheet.columns.flatMap((c) => (c.field === null ? [c.heading] : []))).toEqual([]);
      const rows = reading.rows.filter((row) => row.sheet === name);
      expect(rows.map(({ row }) => row)).toEqual(sent.rows.map((_, i) => i + 3));
      expect(rows.flatMap(saidLines)).toEqual([]);
    },
  );

  it('reads what is typed, cell by cell', () => {
    const reading = readSheets(sentWorkbook());
    expect(saysOf(reading, 'Holdings')[1]).toBe(
      '4 holding: investmentNumber CI-015 A4, company Example Maple Diagnostics B4, ' +
        'vehicle Example Co-Invest Fund I C4, sponsor Example Oak Capital D4, ' +
        'dealType deal_type.cv_single_asset F4, entryDate 2023-11-02 G4, ' +
        'sector sector.healthcare I4, geography geography.europe J4, currency USD K4, ' +
        'asOf 2026-09-30 L4, cost 8000000.00 N4, paidIn 8000000.00 O4, distributions 0.00 P4, ' +
        'value 9100000.00 R4',
    );
    // "Yes" under "At entry", for the quarter the investment is measured from alone.
    const quarters = reading.rows.filter(({ kind }) => kind === 'quarter');
    expect(quarters.map(({ values }) => values.atEntry ?? null)).toEqual(
      sentSheet('Company quarters').rows.map((row) => (row.at(-1) === 'Yes' ? 'true' : null)),
    );
    expect(quarters.some(({ values }) => values.atEntry === 'true')).toBe(true);
    expect(rowLines(reading, 'Values')).toEqual([
      expect.stringContaining('company Example Cedar Holdings B3'),
      expect.stringContaining('method valuation_method.sponsor_mark H4'),
      expect.stringContaining('asOf 2026-06-30 E5'),
      expect.stringContaining('fund Example Pine Partners V C6'),
    ]);
  });

  it('reads the terms of a vehicle and of a fund, a share as a share and a blank as a blank', () => {
    const reading = readSheets(sentWorkbook());
    expect(saysOf(reading, 'Vehicles')).toEqual([
      '3 vehicle: vehicle Example Co-Invest Fund I A3, vehicleType vehicle_type.co_invest B3, ' +
        'vintage 2021 C3, currency USD D3, finalCloseDate 2022-03-31 E3, ' +
        'investmentPeriodEnd 2026-03-31 F3, termEnd 2031-03-31 G3',
      '4 vehicle: vehicle Example Primary Program A4, vehicleType vehicle_type.primary_program B4, ' +
        'vintage 2019 C4, currency USD D4',
    ]);
    const [first, second] = saysOf(reading, 'Sponsor funds');
    expect(first).toContain(
      'managementFee 0.0175 I3, carriedInterest 0.2 J3, preferredReturn 0.08 K3',
    );
    expect(second).not.toMatch(/managementFee|carriedInterest|preferredReturn|PeriodEnd|termEnd/);
    expect(saidLines(sheetOf(reading, 'Sponsor funds'))).toEqual([]);
  });

  it('reads where a company has its head office', () => {
    const reading = readSheets(sentWorkbook());
    expect(saysOf(reading, 'Companies')[0]).toMatch(
      /headOfficeCity Austin F3, headOfficeCountry US G3$/,
    );
    expect(saidLines(sheetOf(reading, 'Companies'))).toEqual([]);
  });

  it('reads the stage a deal is at', () => {
    const reading = readSheets(sentWorkbook());
    expect(saysOf(reading, 'Deals')[0]).toMatch(/stage deal_stage\.diligence L3$/);
    expect(saidLines(sheetOf(reading, 'Deals'))).toEqual([]);
  });

  it('reads what a fund holds at a date, the figures of the whole fund', () => {
    const reading = readSheets(sentWorkbook());
    expect(saysOf(reading, 'Fund holdings')).toEqual([
      '3 fund_holding: fund Example Pine Partners V A3, company Example Birch Systems B3, ' +
        'sponsor Example Pine Partners C3, sector sector.software D3, ' +
        'geography geography.north_america E3, asOf 2026-06-30 F3, cost 120000000.00 G3, ' +
        'value 185000000.00 H3, ownership 0.62 I3, currency USD J3',
      '4 fund_holding: fund Example Pine Partners V A4, company Example Cedar Holdings B4, ' +
        'sponsor Example Pine Partners C4, sector sector.software D4, asOf 2026-06-30 F4, ' +
        'cost 300000000.00 G4, value 510000000.00 H4, ownership 0.55 I4, currency USD J4',
    ]);
    expect(saidLines(sheetOf(reading, 'Fund holdings'))).toEqual([]);
  });

  it('reads a base case, each of its years and the plan of a vehicle', () => {
    const reading = readSheets(sentWorkbook());
    const of =
      'investmentNumber CI-014 A3, company Example Cedar Holdings B3, ' +
      'vehicle Example Co-Invest Fund I C3, caseDate 2021-05-14 D3, ';
    expect(saysOf(reading, 'Base cases')).toEqual([
      `3 base_case: ${of}plannedExit 2026-05-31 E3, exitMultiple 12.5 F3, moic 2.4 G3, ` +
        'irr 0.19 H3, currency USD I3, note IC memo, page 18 J3',
    ]);
    const years = saysOf(reading, 'Base case years');
    expect(years).toHaveLength(4);
    expect(years[0]).toBe(
      `3 base_case_year: ${of}periodEnd 2022-12-31 E3, revenueLtm 45000000.00 F3, ` +
        'ebitdaLtm 9000000.00 G3, netDebt 60000000.00 H3, currency USD I3',
    );
    expect(saysOf(reading, 'Commitment plan')).toEqual(
      ['2026', '2027'].map(
        (year, i) =>
          `${i + 3} commitment_plan: vehicle Example Primary Program A${i + 3}, ` +
          `year ${year} B${i + 3}, planned 50000000.00 C${i + 3}, currency USD D${i + 3}`,
      ),
    );
    for (const name of ['Base cases', 'Base case years', 'Commitment plan'])
      expect(saidLines(sheetOf(reading, name)), name).toEqual([]);
  });

  it('leaves out what it has no place for yet by name, and never takes it for something else', () => {
    const { sheets, rows } = readSheets(sentWorkbook());
    const later = sheets.filter(({ name }) => LATER_SHEETS.includes(name));
    expect(later.map(({ name }) => name)).toEqual(LATER_SHEETS);
    for (const sheet of later) {
      expect(sheet).toMatchObject({ use: false, kind: null, confidence: 'sure' });
      expect(saidLines(sheet)).toEqual([
        expect.stringMatching(
          /^warning: This portal does not take [a-z ]+ from a file yet, so nothing on this sheet is read\. It holds \d+ rows?\.$/,
        ),
      ]);
    }
    expect(rows.filter(({ sheet }) => LATER_SHEETS.includes(sheet))).toEqual([]);
  });

  it('knows the sheets that explain it, whatever they list', () => {
    const { sheets, rows } = readSheets(sentWorkbook());
    for (const { name } of SENT_EXPLAINS) {
      const own = sheets.filter((sheet) => sheet.name.startsWith(name));
      expect(own.map((sheet) => [sheet.name, sheet.use, sheet.kind])).toEqual([
        [name, false, null],
      ]);
      expect(own.flatMap(saidLines)).toEqual([
        'note: It explains the workbook and holds no records.',
      ]);
    }
    expect(new Set(rows.map(({ sheet }) => sheet)).size).toBe(TAKEN.length);
  });

  it('says of a blank one that its sheets have no rows', () => {
    const blank = [...SENT_EXPLAINS, ...SENT_SHEETS.map((sheet) => sentGrid(sheet, []))];
    const { sheets, rows } = readSheets(blank);
    expect(rows).toEqual([]);
    expect(sheets.map(({ use }) => use)).toEqual(blank.map(() => false));
    expect(
      new Set(sheets.flatMap(({ findings }) => findings.map(({ severity }) => severity))),
    ).toEqual(new Set(['note']));
  });

  it('takes every row for a record and a blank cell for a blank', () => {
    const { headings } = sentSheet('Holdings');
    const row = (values: Readonly<Record<string, string>>): string[] =>
      headings.map((heading) => values[heading] ?? '');
    const same = { 'As of': '2026-09-30', Currency: 'USD', Value: '100' };
    const reading = readSheets([
      gridOfLines('Companies', [
        [''],
        sentSheet('Companies').headings,
        ['Example Cedar Holdings'],
        ['Example Maple Diagnostics'],
        ['Example Birch Systems', 'Software'],
      ]),
      gridOfLines('Holdings', [
        [''],
        headings,
        row({ ...same, Company: 'A', Vehicle: 'Example Fund I', 'Sponsor fund': 'Example Fund V' }),
        row({ ...same, Company: 'B' }),
        row({ ...same, Company: 'C' }),
        row({ ...same, Company: 'D' }),
      ]),
    ]);
    expect(saysOf(reading, 'Companies')).toEqual([
      '3 company: company Example Cedar Holdings A3',
      '4 company: company Example Maple Diagnostics A4',
      '5 company: company Example Birch Systems A5, sector sector.software B5',
    ]);
    expect(saidLines(sheetOf(reading, 'Companies'))).toEqual([]);
    const holdings = reading.rows.filter(({ kind }) => kind === 'holding');
    expect(holdings.map(({ values }) => [values.vehicle, values.fund])).toEqual([
      ['Example Fund I', 'Example Fund V'],
      ...Array.from({ length: 3 }, () => [null, null]),
    ]);
  });

  it('takes no day for a row from the line over the headings or the name of the file, only what its amounts are in', () => {
    const { headings } = sentSheet('Values');
    const line = headings.map((heading) =>
      heading === 'Company' ? 'Example Cedar Holdings' : heading === 'Value' ? '100' : '',
    );
    const over = 'What an investment is worth, in thousands of EUR as of 2025-12-31.';
    const reading = readSheets(
      gridOfLines('Values', [[over], headings, line]),
      [],
      'Values 2026-09-30.xlsx',
    );
    expect(reading.rows[0]?.values).toMatchObject({ value: '100000.00', currency: 'EUR' });
    expect(reading.rows[0]?.values.asOf ?? null).toBeNull();
  });

  it('reads a text file that is named as a sheet the same way, headings first', () => {
    for (const { name, headings, rows } of TAKEN) {
      const text = [headings, ...rows].map((line) => line.map((cell) => `"${cell}"`).join(','));
      const reading = readSheets(csvGrids(text.join('\r\n'), `${name}.csv`), [], `${name}.csv`);
      const [sheet, ...others] = reading.sheets;
      expect(others).toEqual([]);
      expect(sheet).toMatchObject({ use: true, kind: kindOf(name), headerRow: 1, needs: [] });
      expect(reading.rows).toHaveLength(rows.length);
    }
  });

  it('stays exact when a column is gone, moved or added', () => {
    const { headings, rows } = sentSheet('Fund holdings');
    const kept = [6, 1, 0, 3, 7, 8, 5];
    const lines = [headings, ...rows].map((line, i) => [
      ...kept.map((at) => line[at] ?? ''),
      i === 0 ? 'Checked by' : 'Sam Example',
    ]);
    const reading = readSheets([gridOfLines('Fund holdings', [[''], ...lines]), ...SENT_EXPLAINS]);
    const sheet = sheetOf(reading, 'Fund holdings');
    expect(sheet).toMatchObject({ use: true, kind: 'fund_holding', rowCount: 2 });
    expect(columnLines(sheet)).toEqual([
      "A Fund's cost: cost",
      'B Company: company',
      'C Sponsor fund: fund',
      'D Sector: sector',
      "E Fund's value: value",
      "F Fund's ownership: ownership",
      'G As of: asOf',
      'H Checked by: none',
    ]);
    expect(saidLines(sheet)).toEqual([
      'warning H2: Column H, "Checked by", is not read: nothing this portal keeps of a fund holding goes by that name. Choose what it is if it belongs on record. It holds 2 cells.',
      'note: The file names no currency, so its amounts are read as USD, the currency of the book.',
    ]);
  });

  it('lets what a person says of a sheet stand over it', () => {
    const grids = sentWorkbook();
    const values = { sheet: 'Values', use: true };
    const asHoldings = readSheets(grids, [{ ...values, kind: 'holding' }]);
    expect(sheetOf(asHoldings, 'Values').kind).toBe('holding');
    const other = readSheets(grids, [
      { ...values, columns: { I: null, B: 'fund' }, leaveOut: [4] },
    ]);
    expect(columnLines(sheetOf(other, 'Values'))).toContain('B Company: fund');
    expect(other.rows.filter(({ sheet }) => sheet === 'Values').map(({ row }) => row)).toEqual([
      3, 5, 6,
    ]);
    const base = readSheets(grids, [{ sheet: 'Base cases', use: true, kind: 'holding' }]);
    expect(sheetOf(base, 'Base cases')).toMatchObject({ use: true, kind: 'holding' });
    const none = readSheets(grids, [{ sheet: 'Values', use: false }]);
    expect(saidLines(sheetOf(none, 'Values'))).toEqual(['note: You left it out.']);
  });
});
