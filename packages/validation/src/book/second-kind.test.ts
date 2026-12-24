import type { BookSheetChoice } from '@pb/contracts';
import { describe, expect, it } from 'vitest';
import {
  columnLines,
  drawnSheet,
  readSheets,
  rowLines,
  saidLines,
  sheetOf,
  skippedLines,
} from './fixtures.js';

/*
 * One line of a monitoring list has our position in a company and the company's own figures. The
 * two are records of two kinds, and each of them was once left out with words how to load the file
 * again.
 */

type Reading = ReturnType<typeof readSheets>;
const kindsOf = (reading: Reading): string[] =>
  reading.sheets.map(({ name, use, kind, rowCount }) =>
    use ? `${name}: ${kind ?? 'none'}, ${rowCount}` : `${name}: left out`,
  );
const asked = (reading: Reading): string[] =>
  reading.sheets.flatMap(({ name, needs }) => needs.map(({ field }) => `${name}: ${field}`));
/** The figures of the rows of an entry, with the cell of each: "33300000.00 D3". */
const figures = (reading: Reading, sheet: string, ...fields: string[]): string[] =>
  reading.rows
    .filter((row) => row.sheet === sheet)
    .map(({ values, cells }) =>
      fields
        .map((field) => [values[field] ?? '-', cells[field]].filter(Boolean).join(' '))
        .join(', '),
    );
const TWO = ['Sample Cedar Labs', 'Demo Oak Foods'];
const VEHICLE = 'Trial Beach Co-Invest I';

const LIST = `
Portfolio monitoring, 30 September 2026, $m | | | | | | |
Company | Vehicle | Cost | Fair value | MOIC | LTM revenue | LTM EBITDA | Net debt
Sample Cedar Labs | Trial Beach Co-Invest I | 18.0 | 33.3 | 1.85x | 148.9 | 30.1 | 120.0
Demo Oak Foods | Trial Beach Co-Invest I | 24.0 | 40.8 | 1.70x | 88.1 | 14.6 | 60.2
Total | | 42.0 | 74.1 | 1.76x | | |
`;
const COMPANY_FIGURES = 'Monitoring, company figures';
const list = (choices?: BookSheetChoice[]): Reading =>
  readSheets(drawnSheet('Monitoring', LIST), choices);
/** A list of two companies under a title, with headings and two lines of the figures of each. */
const drawn = (headings: string, first: string, second: string, name = 'Monitoring'): Reading =>
  readSheets(
    drawnSheet(
      name,
      `
      Portfolio at 30 September 2026, $m
      Company | Vehicle | ${headings}
      Sample Cedar Labs | Trial Beach Co-Invest I | ${first}
      Demo Oak Foods | Trial Beach Co-Invest I | ${second}
      `,
    ),
  );

describe('our position and the figures of the company on one line', () => {
  it('are two entries over the same rows', () => {
    const reading = list();
    expect(kindsOf(reading)).toEqual(['Monitoring: holding, 2', `${COMPANY_FIGURES}: quarter, 2`]);
    expect(rowLines(reading)).toEqual([
      '3 holding: company Sample Cedar Labs A3, vehicle Trial Beach Co-Invest I B3, cost 18000000.00 C3, value 33300000.00 D3, statedMultiple 1.85 E3, asOf 2026-09-30, currency USD',
      '4 holding: company Demo Oak Foods A4, vehicle Trial Beach Co-Invest I B4, cost 24000000.00 C4, value 40800000.00 D4, statedMultiple 1.7 E4, asOf 2026-09-30, currency USD',
      '3 quarter: company Sample Cedar Labs A3, vehicle Trial Beach Co-Invest I B3, revenueLtm 148900000.00 F3, ebitdaLtm 30100000.00 G3, netDebt 120000000.00 H3, periodEnd 2026-09-30, currency USD',
      '4 quarter: company Demo Oak Foods A4, vehicle Trial Beach Co-Invest I B4, revenueLtm 88100000.00 F4, ebitdaLtm 14600000.00 G4, netDebt 60200000.00 H4, periodEnd 2026-09-30, currency USD',
    ]);
    expect(asked(reading)).toEqual([]);
  });

  it('say which of the two each is, and what is left once', () => {
    const reading = list();
    expect(saidLines(sheetOf(reading, 'Monitoring'))).toEqual([
      'note: Amounts are read in millions, as the title in A1 says.',
      `note: Columns F, G and H ("LTM revenue", "LTM EBITDA" and "Net debt") are of the company and not of our investment. "${COMPANY_FIGURES}" reads them from the same rows.`,
    ]);
    const second = sheetOf(reading, COMPANY_FIGURES);
    expect(saidLines(second)).toEqual([
      'note: It has the same rows as "Monitoring": that entry has our position, and this one has the figures of the company.',
    ]);
    expect(skippedLines(second)).toEqual([]);
  });

  it('have each total of the sheet once', () => {
    const totals = list().sheets.map(({ name, totals }) => [
      name,
      totals.map(({ field, agrees }) => `${field} ${agrees}`),
    ]);
    expect(totals).toEqual([
      ['Monitoring', ['cost true', 'value true']],
      [COMPANY_FIGURES, []],
    ]);
  });

  it('are the other way round where most of the line is of the company', () => {
    const reading = drawn(
      'LTM revenue | LTM EBITDA | Net debt | EV | Cost | Fair value',
      '148.9 | 30.1 | 120.0 | 361.2 | 18.0 | 33.3',
      '88.1 | 14.6 | 60.2 | 153.3 | 24.0 | 40.8',
    );
    expect(kindsOf(reading)).toEqual([
      'Monitoring: quarter, 2',
      'Monitoring, our position: holding, 2',
    ]);
    expect(figures(reading, 'Monitoring, our position', 'cost', 'value')).toEqual([
      '18000000.00 G3, 33300000.00 H3',
      '24000000.00 G4, 40800000.00 H4',
    ]);
    expect(asked(reading)).toEqual([]);
  });

  it('are known by other words, under groups, with the quarter in the name of the sheet', () => {
    const groups = readSheets(
      drawnSheet(
        'Q3 2026',
        `
        USD m
         | | Our position | | Company | |
        Investment | Vehicle | Capital invested | NAV | Revenue (LTM) | EBITDA (LTM) | Net leverage
        Sample Cedar Labs | Trial Beach Co-Invest I | 18.0 | 33.3 | 148.9 | 30.1 | 4.0x
        Demo Oak Foods | Trial Beach Co-Invest I | 24.0 | 40.8 | 88.1 | 14.6 | 4.1x
        `,
      ),
    );
    expect(kindsOf(groups)).toEqual([
      'Q3 2026: holding, 2',
      'Q3 2026, company figures: quarter, 2',
    ]);
    expect(
      figures(groups, 'Q3 2026, company figures', 'company', 'periodEnd', 'ebitdaLtm'),
    ).toEqual([
      'Sample Cedar Labs A4, 2026-09-30, 30100000.00 F4',
      'Demo Oak Foods A5, 2026-09-30, 14600000.00 F5',
    ]);
  });

  it('are both read where nothing told which of the two the rows are', () => {
    const reading = drawn(
      'LTM EBITDA | EV | Our cost | Our value',
      '30.1 | 361.2 | 18.0 | 33.3',
      '14.6 | 153.3 | 24.0 | 40.8',
    );
    expect(kindsOf(reading)).toEqual([
      'Monitoring: holding, 2',
      'Monitoring, company figures: quarter, 2',
    ]);
  });

  it('are both read from a page of labels', () => {
    const page = `
      Company | Sample Cedar Labs
      Vehicle | Trial Beach Co-Invest I
      As of | 2026-09-30
      Cost ($m) | 18.0
      Fair value ($m) | 33.3
      MOIC | 1.85x
      LTM revenue ($m) | 148.9
      Net debt ($m) | 120.0
    `;
    const reading = readSheets(drawnSheet('Cedar', page));
    expect(kindsOf(reading)).toEqual(['Cedar: holding, 1', 'Cedar, company figures: quarter, 1']);
    expect(rowLines(reading, 'Cedar, company figures')).toEqual([
      '1 quarter: company Sample Cedar Labs B1, vehicle Trial Beach Co-Invest I B2, periodEnd 2026-09-30 B3, revenueLtm 148900000.00 B7, netDebt 120000000.00 B8, currency USD',
    ]);
    expect(saidLines(sheetOf(reading, 'Cedar')).at(-1)).toBe(
      'note: "LTM revenue ($m)" in A7 and "Net debt ($m)" in A8 are of the company and not of our investment. "Cedar, company figures" reads them from the same rows.',
    );
  });

  it('are both read where each company has a column', () => {
    const reading = readSheets(
      drawnSheet(
        'Side by side',
        `
        At 30 September 2026, $m | Sample Cedar Labs | Demo Oak Foods
        Vehicle | Trial Beach Co-Invest I | Trial Beach Co-Invest I
        Invested | 18.0 | 24.0
        Fair value | 33.3 | 40.8
        MOIC | 1.85x | 1.70x
        LTM revenue | 148.9 | 88.1
        LTM EBITDA | 30.1 | 14.6
        `,
      ),
    );
    const [first, second] = reading.sheets.map(({ name }) => name);
    expect(kindsOf(reading)).toEqual([
      'Side by side: holding, 2',
      'Side by side, company figures: quarter, 2',
    ]);
    expect(figures(reading, first ?? '', 'company', 'value')).toEqual([
      'Sample Cedar Labs B1, 33300000.00 B4',
      'Demo Oak Foods C1, 40800000.00 C4',
    ]);
    expect(figures(reading, second ?? '', 'company', 'ebitdaLtm')).toEqual([
      'Sample Cedar Labs B1, 30100000.00 B7',
      'Demo Oak Foods C1, 14600000.00 C7',
    ]);
  });
});

describe('our value under the accounts of a company', () => {
  it('is read from a row of its own by quarter, for each company of the sheet', () => {
    const reading = readSheets(
      drawnSheet(
        'Blocks',
        `
        Sample Cedar Labs, $m | Jun-26 | Sep-26
        LTM revenue | 140.1 | 148.9
        LTM EBITDA | 28.8 | 30.1
        Carrying value | 31.0 | 33.3
         | |
        Demo Oak Foods, $m | Jun-26 | Sep-26
        LTM revenue | 86.0 | 88.1
        LTM EBITDA | 14.1 | 14.6
        Carrying value | 39.2 | 40.8
        `,
      ),
    );
    expect(kindsOf(reading)).toEqual(['Blocks: quarter, 4', 'Blocks, our value: mark, 4']);
    expect(figures(reading, 'Blocks, our value', 'company', 'asOf', 'value')).toEqual([
      'Sample Cedar Labs A1, 2026-06-30 B1, 31000000.00 B4',
      'Sample Cedar Labs A1, 2026-09-30 C1, 33300000.00 C4',
      'Demo Oak Foods A6, 2026-06-30 B1, 39200000.00 B9',
      'Demo Oak Foods A6, 2026-09-30 C1, 40800000.00 C9',
    ]);
    const first = sheetOf(reading, 'Blocks');
    expect(saidLines(first).at(-1)).toBe(
      'note: Rows 4 and 9 ("Carrying value") are of our investment and not of the company. "Blocks, our value" reads them from the same rows.',
    );
    // A line that the other entry reads is not left out.
    expect(skippedLines(first).filter((line) => line.includes('Carrying value'))).toEqual([]);
  });

  it('is read out of an export with a row for each figure', () => {
    const line = (company: string, measure: string, value: string): string =>
      `${company} | 2026-09-30 | ${measure} | ${value} | USD m`;
    const reading = readSheets(
      drawnSheet(
        'metrics_export',
        [
          '',
          'Company | Period end | Measure | Value | Unit',
          line('Sample Cedar Labs', 'LTM revenue', '148.9'),
          line('Sample Cedar Labs', 'LTM EBITDA', '30.1'),
          line('Sample Cedar Labs', 'Fair value', '33.3'),
          line('Demo Oak Foods', 'LTM revenue', '88.1'),
          line('Demo Oak Foods', 'LTM EBITDA', '14.6'),
          line('Demo Oak Foods', 'Fair value', '40.8'),
          '',
        ].join('\n'),
      ),
    );
    expect(kindsOf(reading)).toEqual([
      'metrics_export: quarter, 2',
      'metrics_export, our value: mark, 2',
    ]);
    expect(figures(reading, 'metrics_export, our value', 'company', 'value')).toEqual([
      'Sample Cedar Labs A2, 33300000.00 D4',
      'Demo Oak Foods A5, 40800000.00 D7',
    ]);
  });

  it('is a value at a date where no cost is given, and asks for no vehicle', () => {
    const reading = readSheets(
      drawnSheet(
        'Summary',
        `
        Valuation summary at 30 September 2026, $m
        Company | LTM EBITDA | EV / EBITDA | Enterprise value | Net debt | Equity value (100%) | Our share | Our value
        Sample Cedar Labs | 30.1 | 12.0x | 361.2 | 120.0 | 241.2 | 13.8% | 33.3
        Demo Oak Foods | 14.6 | 10.5x | 153.3 | 60.2 | 93.1 | 43.8% | 40.8
        `,
      ),
    );
    expect(kindsOf(reading)).toEqual(['Summary: quarter, 2', 'Summary, our value: mark, 2']);
    expect(figures(reading, 'Summary, our value', 'value')).toEqual([
      '33300000.00 H3',
      '40800000.00 H4',
    ]);
    expect(asked(reading)).toEqual([]);
    // Once it said to load the file again to have it, which would not help any more.
    expect(saidLines(sheetOf(reading, 'Summary'))).toContain(
      'warning G2: Column G, "Our share", is not read: it is of our investment, and "Summary, our value" has no place for it. It holds 2 cells.',
    );
  });

  it('has the multiple of the EBITDA for no multiple of our own', () => {
    const reading = drawn(
      'LTM EBITDA | Multiple | EV | Net debt | Equity value | Our % | Our value',
      '30.1 | 12.0x | 361.2 | 120.0 | 241.2 | 13.8% | 33.3',
      '14.6 | 10.5x | 153.3 | 60.2 | 93.1 | 43.8% | 40.8',
    );
    expect(columnLines(sheetOf(reading, 'Monitoring, our position'))).toEqual([
      'A Company: company',
      'B Vehicle: vehicle',
      'H Our %: ownership',
      'I Our value: value',
    ]);
  });
});

describe('a value that is what all of a company is worth', () => {
  const WHOLE = `
    Valuation at 30 September 2026, $m
    Company | LTM EBITDA | EV / EBITDA | Enterprise value | Net debt | Fair value
    Sample Cedar Labs | 30.1 | 12.0x | 361.2 | 120.0 | 241.2
    Demo Oak Foods | 14.6 | 10.5x | 153.3 | 60.2 | 93.1
  `;

  it('is no value of ours, and it is said', () => {
    const reading = readSheets(drawnSheet('Valuations', WHOLE));
    expect(kindsOf(reading)).toEqual(['Valuations: quarter, 2']);
    expect(saidLines(sheetOf(reading)).at(-1)).toBe(
      'warning: Column F ("Fair value") is the enterprise value less the net debt on each line. That is what all of the company is worth and not our part of it, so it is not read.',
    );
  });

  it('is so in a row of its own as well', () => {
    const reading = readSheets(
      drawnSheet(
        'Accounts',
        `
        Sample Cedar Labs, $m | Jun-26 | Sep-26
        LTM EBITDA | 28.8 | 30.1
        EV | 345.6 | 361.2
        Net debt | 122.0 | 120.0
        Carrying value | 223.6 | 241.2
        `,
      ),
    );
    expect(kindsOf(reading)).toEqual(['Accounts: quarter, 2']);
    expect(skippedLines(sheetOf(reading))).toEqual([
      '5: It is the enterprise value less the net debt on each line. That is what all of the company is worth and not our part of it, so it is not read.',
    ]);
  });

  it('is ours where its heading says so', () => {
    const reading = readSheets(drawnSheet('Valuations', WHOLE.replace('Fair value', 'Our value')));
    expect(kindsOf(reading)).toEqual(['Valuations: quarter, 2', 'Valuations, our value: mark, 2']);
  });

  it('is pointed out where our cost stands beside it, and read as before', () => {
    const headings = 'Cost | Fair value | LTM EBITDA | EV | Net debt';
    const reading = drawn(
      headings,
      '118.0 | 241.2 | 30.1 | 361.2 | 120.0',
      '84.0 | 93.1 | 14.6 | 153.3 | 60.2',
    );
    expect(kindsOf(reading)).toEqual([
      'Monitoring: holding, 2',
      'Monitoring, company figures: quarter, 2',
    ]);
    const words =
      'warning D2: Column D ("Fair value") is the enterprise value less the net debt on each line. That is what all of the company is worth: check that it is our part of it.';
    expect(saidLines(sheetOf(reading, 'Monitoring'))).toContain(words);
    const part = drawn(
      headings,
      '18.0 | 33.3 | 30.1 | 361.2 | 120.0',
      '84.0 | 93.1 | 14.6 | 153.3 | 60.2',
    );
    expect(saidLines(sheetOf(part, 'Monitoring')).join(' ')).not.toContain('all of the company');
  });
});

describe('the day of the second', () => {
  const flash = (title: string, choices?: BookSheetChoice[]): Reading =>
    readSheets(
      drawnSheet(
        'Flash',
        `
        ${title}
        Company | Vehicle | Cost | Value | LTM EBITDA
        Sample Cedar Labs | Trial Beach Co-Invest I | 18.0 | 33.3 | 30.1
        Demo Oak Foods | Trial Beach Co-Invest I | 24.0 | 40.8 | 14.6
        `,
      ),
      choices,
    );

  it('is the end of a quarter, or the figures of the company are not read and it is said', () => {
    const reading = flash('Flash report as of 15 November 2026, $m');
    expect(kindsOf(reading)).toEqual(['Flash: holding, 2']);
    expect(saidLines(sheetOf(reading)).at(-1)).toBe(
      'warning: Column E ("LTM EBITDA") is of the company and not of our investment. The figures of a company are kept by the quarter, and Nov 15, 2026 is not the end of one. To have it, load the file once more with these rows read as company quarters, and give the quarter.',
    );
  });

  it('waits for what the first one asks, and is not asked again', () => {
    const waits = flash('Flash report, $m');
    expect(kindsOf(waits)).toEqual(['Flash: holding, 2']);
    expect(asked(waits)).toEqual(['Flash: asOf']);
    expect(saidLines(sheetOf(waits)).at(-1)).toBe(
      'note: Column E ("LTM EBITDA") is of the company and not of our investment. It is read from the same rows, as an entry of its own, once what is asked here is answered.',
    );
    const answered = flash('Flash report, $m', [
      { sheet: 'Flash', use: true, fixed: { asOf: '2026-09-30' } },
    ]);
    expect(asked(answered)).toEqual([]);
    expect(figures(answered, 'Flash, company figures', 'periodEnd', 'ebitdaLtm')).toEqual([
      '2026-09-30, 30100000.00 E3',
      '2026-09-30, 14600000.00 E4',
    ]);
  });

  it('is asked with how the amounts are written once, on the first', () => {
    const title = 'Flash report as of 30 September 2026';
    expect(asked(flash(title))).toEqual(['Flash: scale']);
    const answered = flash(title, [{ sheet: 'Flash', use: true, scale: '1000000' }]);
    expect(asked(answered)).toEqual([]);
    expect(figures(answered, 'Flash, company figures', 'ebitdaLtm')).toEqual([
      '30100000.00 E3',
      '14600000.00 E4',
    ]);
  });

  it('has its own answer for how the amounts are written where they are a thousand times apart', () => {
    const lines = `
      Portfolio at 30 September 2026
      Company | Vehicle | Cost | Value | LTM revenue | LTM EBITDA
      Sample Cedar Labs | Trial Beach Co-Invest I | 18.0 | 33.3 | 148,900 | 30,100
      Demo Oak Foods | Trial Beach Co-Invest I | 24.0 | 40.8 | 88,100 | 14,600
    `;
    const reading = readSheets(drawnSheet('Flash', lines), [
      { sheet: 'Flash', use: true, scale: '1000000' },
    ]);
    expect(asked(reading)).toEqual(['Flash, company figures: scale']);
    const both = readSheets(drawnSheet('Flash', lines), [
      { sheet: 'Flash', use: true, scale: '1000000' },
      { sheet: 'Flash, company figures', use: true, scale: '1000' },
    ]);
    expect(asked(both)).toEqual([]);
    expect(figures(both, 'Flash', 'cost')).toEqual(['18000000.00 C3', '24000000.00 C4']);
    expect(figures(both, 'Flash, company figures', 'ebitdaLtm')).toEqual([
      '30100000.00 F3',
      '14600000.00 F4',
    ]);
  });

  it('leaves out a line whose own day ends no quarter', () => {
    const reading = readSheets(
      drawnSheet(
        'Book',
        `
        $m
        Company | Vehicle | As of | Cost | Value | LTM EBITDA
        Sample Cedar Labs | Trial Beach Co-Invest I | 2026-09-30 | 18.0 | 33.3 | 30.1
        Demo Oak Foods | Trial Beach Co-Invest I | 2026-11-15 | 24.0 | 40.8 | 14.6
        `,
      ),
    );
    expect(kindsOf(reading)).toEqual(['Book: holding, 2', 'Book, company figures: quarter, 1']);
    expect(skippedLines(sheetOf(reading, 'Book, company figures'))).toEqual([
      '4: Its date is not the end of a quarter, and the figures of a company are kept by the quarter.',
    ]);
  });
});

describe('a line of the second that waits', () => {
  it('is not said to be lost', () => {
    const reading = readSheets(
      drawnSheet(
        'Cedar',
        `
        Company | Sample Cedar Labs
        Vehicle | Trial Beach Co-Invest I
        Cost ($m) | 18.0
        Fair value ($m) | 33.3
        LTM revenue ($m) | 148.9
        Net debt ($m) | 120.0
        `,
      ),
    );
    const sheet = sheetOf(reading);
    expect(asked(reading)).toEqual(['Cedar: periodEnd']);
    const waits =
      'It is read from the same rows, as an entry of its own, once what is asked here is answered.';
    expect(skippedLines(sheet).slice(-2)).toEqual([`3: ${waits}`, `4: ${waits}`]);
  });
});

describe('a line that has one of the two', () => {
  it('gives nothing to the other entry, and it is said', () => {
    const reading = drawn('Cost | Value | LTM EBITDA', '18.0 | 33.3 | 30.1', '24.0 | 40.8 | ');
    expect(kindsOf(reading)).toEqual(['Monitoring: holding, 2', `${COMPANY_FIGURES}: quarter, 1`]);
    expect(saidLines(sheetOf(reading, COMPANY_FIGURES)).at(-1)).toBe(
      'note: Row 4 gives no figure of the company, so nothing is recorded from it here.',
    );
  });

  it('gives the figures of a company once, however many securities we hold of it', () => {
    const reading = readSheets(
      drawnSheet(
        'Book',
        `
        Trial Beach Co-Invest I, portfolio at 30 September 2026, $m
        Company | Instrument | Cost | Value | LTM EBITDA
        Sample Cedar Labs | Common | 18.0 | 33.3 | 30.1
        Sample Cedar Labs | Preferred | 9.0 | 9.9 | 30.1
        Demo Oak Foods | Common | 24.0 | 40.8 | 14.6
        `,
      ),
    );
    expect(figures(reading, 'Book', 'company', 'cost')).toEqual([
      'Sample Cedar Labs A3, 27000000.00 C3:C4',
      'Demo Oak Foods A5, 24000000.00 C5',
    ]);
    const second = sheetOf(reading, 'Book, company figures');
    expect(figures(reading, second.name, 'company', 'ebitdaLtm')).toEqual([
      'Sample Cedar Labs A3, 30100000.00 E3',
      'Demo Oak Foods A5, 14600000.00 E5',
    ]);
    expect(skippedLines(second)).toEqual(['4: It gives the figures of row 3 once more.']);
  });
});

describe('what a person says of one of the two', () => {
  const both = ['Monitoring: holding, 2', `${COMPANY_FIGURES}: quarter, 2`];

  it('leaves out that one alone', () => {
    const first = list([{ sheet: 'Monitoring', use: false }]);
    expect(kindsOf(first)).toEqual(['Monitoring: left out', both[1]]);
    expect(saidLines(sheetOf(first, COMPANY_FIGURES))).toContain(
      'note: It has the same rows as "Monitoring", which you left out, and gives the figures of the company alone.',
    );
    const second = list([{ sheet: COMPANY_FIGURES, use: false }]);
    expect(kindsOf(second)).toEqual([both[0], `${COMPANY_FIGURES}: left out`]);
    expect(saidLines(sheetOf(second, 'Monitoring')).at(-1)).toBe(
      `note: Columns F, G and H ("LTM revenue", "LTM EBITDA" and "Net debt") are of the company and not of our investment. "${COMPANY_FIGURES}" reads them from the same rows, and you left it out.`,
    );
  });

  it('about a column holds for that one alone, and leaves both what they are', () => {
    const first = list([{ sheet: 'Monitoring', use: true, columns: { D: null } }]);
    expect(kindsOf(first)).toEqual(both);
    expect(figures(first, 'Monitoring', 'cost', 'value')).toEqual([
      '18000000.00 C3, -',
      '24000000.00 C4, -',
    ]);
    expect(figures(first, COMPANY_FIGURES, 'netDebt')).toEqual([
      '120000000.00 H3',
      '60200000.00 H4',
    ]);
    const second = list([{ sheet: COMPANY_FIGURES, use: true, columns: { H: null } }]);
    expect(kindsOf(second)).toEqual(both);
    expect(figures(second, COMPANY_FIGURES, 'ebitdaLtm', 'netDebt')).toEqual([
      '30100000.00 G3, -',
      '14600000.00 G4, -',
    ]);
    expect(saidLines(sheetOf(second, COMPANY_FIGURES))).toContain(
      'note H2: Column H, "Net debt", is not read: you left it out.',
    );
    expect(rowLines(second, 'Monitoring')).toEqual(rowLines(list(), 'Monitoring'));
  });

  it('about a row holds for that one alone', () => {
    const reading = list([{ sheet: 'Monitoring', use: true, leaveOut: [4] }]);
    expect(kindsOf(reading)).toEqual(['Monitoring: holding, 1', both[1]]);
    const other = list([{ sheet: COMPANY_FIGURES, use: true, leaveOut: [3] }]);
    expect(kindsOf(other)).toEqual([both[0], `${COMPANY_FIGURES}: quarter, 1`]);
    expect(skippedLines(sheetOf(other, COMPANY_FIGURES))).toEqual(['3: You left it out.']);
  });

  it('about the kind of the first turns the two round', () => {
    const reading = list([{ sheet: 'Monitoring', use: true, kind: 'quarter' }]);
    expect(kindsOf(reading)).toEqual([
      'Monitoring: quarter, 2',
      'Monitoring, our position: holding, 2',
    ]);
  });

  it('finds the entry by a name no other sheet has', () => {
    const reading = readSheets([
      drawnSheet('Monitoring', LIST),
      drawnSheet(
        COMPANY_FIGURES,
        `
        $m
        Company | Quarter | Net debt
        Mock Pine Rail | Q3 2026 | 98.4
        `,
      ),
    ]);
    expect(kindsOf(reading)).toEqual([
      both[0],
      `${COMPANY_FIGURES} (2): quarter, 2`,
      `${COMPANY_FIGURES}: quarter, 1`,
    ]);
  });
});

/*
 * Figures beside our position that are none of the company on that day, and figures of a company
 * beside words of ours that are no position. Each of these is read as it was before.
 */
describe('what gets no second entry', () => {
  it.each([
    [
      'the figures of a company when we bought it',
      'Cost | Fair value | Entry EV | Entry EBITDA | Net debt at close',
      '18.0 | 33.3 | 210.0 | 21.0 | 98.0',
      '24.0 | 40.8 | 120.0 | 12.5 | 55.0',
    ],
    [
      'what is planned',
      'Cost | Fair value | Budget EBITDA FY26 | EBITDA 2026E | NTM EBITDA',
      '18.0 | 33.3 | 32.0 | 31.0 | 34.0',
      '24.0 | 40.8 | 15.0 | 14.9 | 16.0',
    ],
    [
      'what is worked out',
      'Cost | Value | EBITDA margin | Net leverage | Revenue growth',
      '18.0 | 33.3 | 20.2% | 4.0x | 8%',
      '24.0 | 40.8 | 16.6% | 4.1x | 5%',
    ],
    [
      'what moved our value',
      'Cost | EBITDA growth | Multiple expansion | Deleveraging | Value',
      '18.0 | 9.2 | 3.1 | 3.0 | 33.3',
      '24.0 | 12.6 | 2.7 | 1.5 | 40.8',
    ],
    [
      'the same where only the sum tells it',
      'Cost | EBITDA | Multiple | Net debt | Value',
      '18.0 | 9.2 | 3.1 | 3.0 | 33.3',
      '24.0 | 12.6 | 2.7 | 1.5 | 40.8',
    ],
    ['what we sold', 'Cost | Sales | Value', '18.0 | 5.0 | 33.3', '24.0 | 0.0 | 40.8'],
    [
      'the turnover of a portfolio',
      'Cost | Value | Turnover',
      '18.0 | 33.3 | 5.0',
      '24.0 | 40.8 | 0.0',
    ],
    ['a comment', 'Cost | Value | Comment', '18.0 | 33.3 | On plan', '24.0 | 40.8 | Volumes down'],
    [
      'a plain list of holdings',
      'Cost | Value | MOIC | Ownership',
      '18.0 | 33.3 | 1.85x | 13.8%',
      '24.0 | 40.8 | 1.70x | 43.8%',
    ],
  ])('%s', (_what, headings, first, second) => {
    const reading = drawn(headings, first, second);
    expect(kindsOf(reading)).toEqual(['Monitoring: holding, 2']);
    expect(
      reading.sheets.flatMap(({ findings }) => findings.map(({ code }) => code)),
    ).not.toContain('second_kind');
  });

  it('our part of the figures of each company', () => {
    const reading = readSheets(
      drawnSheet(
        'Look-through',
        `
        Our share of company financials at 30 September 2026, $m
        Company | Vehicle | Our cost | Our value | LTM revenue | LTM EBITDA
        Sample Cedar Labs | Trial Beach Co-Invest I | 18.0 | 33.3 | 14.9 | 3.0
        Demo Oak Foods | Trial Beach Co-Invest I | 24.0 | 40.8 | 8.8 | 1.5
        `,
      ),
    );
    expect(kindsOf(reading)).toEqual(['Look-through: holding, 2']);
  });

  it('what a company spends and is worth, beside what it earns', () => {
    const reading = readSheets(
      drawnSheet(
        'Accounts',
        `
        $m
        Company | Quarter | LTM revenue | Cost | LTM EBITDA | Value
        Sample Cedar Labs | Q3 2026 | 148.9 | 118.8 | 30.1 | 361.2
        Demo Oak Foods | Q3 2026 | 88.1 | 73.5 | 14.6 | 153.3
        `,
      ),
    );
    expect(kindsOf(reading)).toEqual(['Accounts: quarter, 2']);
  });

  it('the holdings of a fund that a sponsor runs', () => {
    const reading = readSheets(
      drawnSheet(
        'Portfolio',
        `
        Fund | Example Ridge Fund IV
        Our commitment ($m) | 40.0

        Company | LTM revenue | LTM EBITDA | Net debt | EV | Cost | Fair value
        Sample Cedar Labs | 148.9 | 30.1 | 120.0 | 361.2 | 118.0 | 233.3
        Demo Oak Foods | 88.1 | 14.6 | 60.2 | 153.3 | 84.0 | 90.8
        `,
      ),
      undefined,
      'Example Ridge Fund IV Q3 2026.xlsx',
    );
    expect(reading.rows.filter(({ kind }) => kind === 'holding' || kind === 'mark')).toEqual([]);
  });

  it('the accounts of a company with its equity', () => {
    const reading = drawn(
      'LTM revenue | LTM EBITDA | EV | Net debt | Equity value',
      '148.9 | 30.1 | 361.2 | 120.0 | 241.2',
      '88.1 | 14.6 | 153.3 | 60.2 | 93.1',
    );
    expect(kindsOf(reading)).toEqual(['Monitoring: quarter, 2']);
  });
});

describe('the names of the two', () => {
  it('are of the same companies and vehicles', () => {
    const { rows } = list();
    const names = rows.map(({ values }) => [values.company, values.vehicle]);
    expect(names).toEqual([...TWO, ...TWO].map((company) => [company, VEHICLE]));
  });
});
