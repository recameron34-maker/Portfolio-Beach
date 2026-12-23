import { columnLetters } from '@pb/xlsx';
import { describe, expect, it } from 'vitest';
import {
  gridOfLines,
  lineNow,
  SENT_EXPLAINS,
  SENT_SHEETS,
  sentWorkbook,
} from './entry-workbook.sent.js';
import { measureIn, SENTENCE_END } from './measures.js';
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

describe('a total of some of the rows', () => {
  const { headings } = sent('Holdings');
  const [first, second] = ['Example Fund I', 'Example Fund II'];
  const oak = { ...cedar, Company: 'Example Oak Logistics', Vehicle: second, Value: '6000000' };
  const elm = { ...oak, Company: 'Example Elm Dental', Value: '2500000' };
  /** What a holding sheet is read as: the companies on record, the totals that are none, what is said. */
  const read = (
    ...rows: readonly Readonly<Record<string, string>>[]
  ): { companies: (string | null | undefined)[]; totals: string[]; said: string[] } => {
    const reading = readSheets([...SENT_EXPLAINS, filled('Holdings', rows)]);
    const sheet = sheetOf(reading, 'Holdings');
    return {
      companies: reading.rows.map(({ values }) => values.company),
      totals: sheet.totals.map(({ row, stated, added }) => `${row}: ${stated} of ${added}`),
      said: saidLines(sheet),
    };
  };
  const names = [cedar, maple, oak, elm].map(({ Company }) => Company);
  const day = { 'As of': '2026-09-30', Currency: 'USD' };

  it.each<[string, (vehicle: string) => Readonly<Record<string, string>>]>([
    ['beside its vehicle', (v) => ({ ...day, Company: `Subtotal ${v}`, Vehicle: v })],
    ['with nothing beside it', (v) => ({ Company: `Total ${v}` })],
    ['where the vehicle would be', (v) => ({ ...day, Vehicle: `${v} total` })],
    [
      'where the number would be',
      (v) => ({ ...day, 'Investment number': `Total ${v}`, Vehicle: v }),
    ],
    ['with a note', (v) => ({ ...day, Company: `Subtotal: ${v}`, Vehicle: v, Note: 'Two rows' })],
  ])('is no holding: by the name of a vehicle, %s', (_where, totalOf) => {
    expect(
      read(
        cedar,
        maple,
        { ...totalOf(first), Value: '13800000' },
        oak,
        elm,
        { ...totalOf(second), Value: '8500000' },
        { Company: 'Grand total', Value: '22300000' },
      ),
    ).toEqual({
      companies: names,
      totals: [
        '5: 13800000.00 of 13800000.00',
        '8: 8500000.00 of 8500000.00',
        '9: 22300000.00 of 22300000.00',
      ],
      said: [],
    });
  });

  it('is no holding by what it adds up, whatever it calls the vehicle', () => {
    const subtotal = { ...day, Company: 'Total first fund', Vehicle: first, Value: '13800000' };
    expect(read(cedar, maple, subtotal, oak).companies).toEqual(names.slice(0, 3));
  });

  it('is compared with the rows of the vehicle it names, and says where they differ', () => {
    const subtotal = { ...day, Company: `Total ${first}`, Vehicle: first, Value: '14000000' };
    const { companies, said } = read(cedar, maple, subtotal, oak);
    expect(companies).toEqual(names.slice(0, 3));
    const at = `${columnLetters(headings.indexOf('Value'))}5`;
    expect(said).toEqual([
      `warning ${at}: Cell ${at} states 14,000,000.00 for the value, and the 2 rows it covers add up to 13,800,000.00. Check that no row is missing.`,
    ]);
  });

  it('is told from a company and from a vehicle that are called so', () => {
    // As much as the row over it, and as the two rows over it with a number of its own.
    const access = { ...cedar, Company: 'Total Access Systems' };
    const named = { ...access, 'Investment number': 'CI-9', Value: '9400000' };
    expect(read(cedar, access, named).companies).toEqual([
      'Example Cedar Holdings',
      'Total Access Systems',
      'Total Access Systems',
    ]);
    const returns = { Vehicle: 'Total Return Fund I' };
    expect(read({ ...cedar, ...returns }, { ...maple, ...returns }).companies).toEqual(
      names.slice(0, 2),
    );
  });

  it('is said to be read as a company when nothing proves it', () => {
    const { companies, said } = read(cedar, maple, {
      ...day,
      Company: 'Total first fund',
      Vehicle: first,
      Value: '14000000',
    });
    expect(companies).toEqual([...names.slice(0, 2), 'Total first fund']);
    expect(said).toEqual([
      'warning B5: "Total first fund" starts like a total and adds up no rows above it, so it is read as a name. Leave the row out if it is a total.',
    ]);
  });
});

describe('rows nobody has filled in yet', () => {
  const OPEN = 'It is not filled in yet: it gives no date and no figure.';
  const named = { Company: 'Example Cedar Holdings', Vehicle: 'Example Fund I', Currency: 'USD' };
  const paid = { ...named, Type: 'Contribution', Date: '2023-03-31', Amount: '1000000' };
  const open = [
    filled('Values', [named]),
    filled('Company quarters', [{ ...named, 'At entry': 'Yes' }]),
    filled('Capital account statements', [
      { 'Sponsor fund': 'Example Pine Partners V', Vehicle: 'Example Fund I', Currency: 'USD' },
    ]),
  ];

  it('are set aside, and nothing is asked for them', () => {
    const reading = readSheets([
      ...SENT_EXPLAINS,
      filled('Cash flows', [
        paid,
        { ...named, Type: 'Contribution' },
        { ...named, Date: 'MISSING', Amount: '-', Note: 'Asked the sponsor in December' },
      ]),
      ...open,
    ]);
    expect(rowLines(reading).map((line) => line.split(':')[0])).toEqual(['3 cash_flow']);
    expect(reading.rows.flatMap(({ findings }) => findings)).toEqual([]);
    expect(reading.findings).toEqual([]);
    const flows = sheetOf(reading, 'Cash flows');
    expect(flows).toMatchObject({ rowCount: 1, needs: [], confidence: 'sure' });
    expect(skippedLines(flows)).toEqual([
      '1: It stands over the table.',
      `4: ${OPEN}`,
      `5: ${OPEN}`,
    ]);
    for (const { name } of open) {
      expect(sheetOf(reading, name)).toMatchObject({ use: true, rowCount: 0, needs: [] });
      expect(skippedLines(sheetOf(reading, name)).slice(1), name).toEqual([`3: ${OPEN}`]);
    }
  });

  it('are a file with nothing to add yet when every row is one', () => {
    expect(readSheets(open)).toMatchObject({
      rows: [],
      findings: [
        {
          code: 'no_rows',
          severity: 'error',
          message:
            'No row of this file is filled in yet. Give its rows their dates and their figures, and add it again.',
        },
      ],
    });
  });

  it('are records once one of the two is there, and say what they still lack', () => {
    const reading = readSheets([
      ...SENT_EXPLAINS,
      filled('Cash flows', [
        { ...paid, Date: '' },
        { ...paid, Amount: '' },
        { ...paid, Date: 'in spring', Amount: '' },
      ]),
      filled('Company quarters', [{ ...named, 'Net debt': '71000000' }]),
    ]);
    expect(
      reading.rows.map(
        ({ row, kind, findings }) => `${row} ${kind}: ${saidLines({ findings })[0]}`,
      ),
    ).toEqual([
      '3 cash_flow: error A3: Date is missing. Cell A3 is empty.',
      expect.stringMatching(/^4 cash_flow: error: Row 4 gives none of these: amount, /),
      expect.stringMatching(/^5 cash_flow: error A5: /),
      '3 quarter: error: Quarter end is missing. Give it once for the sheet.',
    ]);
  });

  it('are still records on a sheet whose rows are no figure of a day, and in a file of another form', () => {
    const { Currency: _currency, ...position } = named;
    const reading = readSheets([...SENT_EXPLAINS, filled('Holdings', [position])]);
    expect(reading.rows).toHaveLength(1);
    expect(reading.rows[0]?.findings.some(({ code }) => code === 'missing')).toBe(true);
    const own = gridOfLines('Ledger', [
      ['Investment', 'Fund name', 'Payment date', 'Type of flow', 'Cash amount'],
      ['Example Cedar Holdings', 'Example Fund I', '2023-03-31', 'Contribution', '1000000'],
      ['Example Maple Diagnostics', 'Example Fund I', '', 'Contribution', ''],
    ]);
    expect(readSheets(own).rows).toHaveLength(2);
  });
});

describe('a line over the headings that says what the amounts are in', () => {
  /** The same sheet with a line over its headings: above the one that explains it, or in its place. */
  const under = (line: string, { name, rows }: BookGrid, place: 'above' | 'instead'): BookGrid => {
    const [said = []] = gridOfLines(name, [[line]]).rows;
    return { name, rows: [said, ...(place === 'above' ? rows : rows.slice(1))] };
  };
  const holdings = (...values: string[]): BookGrid =>
    filled(
      'Holdings',
      values.map((Value, i) => ({ ...(i === 0 ? cedar : maple), Value })),
    );
  const flows = (Currency: string, ...amounts: string[]): BookGrid =>
    filled(
      'Cash flows',
      amounts.map((Amount, i) => ({
        Date: i === 0 ? '2020-03-31' : '2021-06-30',
        Company: 'Example Cedar Holdings',
        Vehicle: 'Example Fund I',
        Type: 'Contribution',
        Amount,
        Currency,
      })),
    );
  const read = (grid: BookGrid): { amounts: string[]; needs: string[]; said: string[] } => {
    const reading = readSheets([...SENT_EXPLAINS, grid]);
    const { needs, findings } = sheetOf(reading, grid.name);
    return {
      amounts: reading.rows.map(
        ({ values: { amount, value, currency } }) =>
          `${amount ?? value ?? 'none'} ${currency ?? 'none'}`,
      ),
      needs: needs.map(({ reason }) => reason),
      said: saidLines({ findings }),
    };
  };

  it.each(['above', 'instead'] as const)('gives the unit of small amounts: %s its own', (place) => {
    for (const [line, first, second] of [
      ['USD in thousands', '4700', '9100'],
      ['All amounts in USD thousands. Source: Holdings Q3.xlsx', '4700', '9100'],
      ['Exported on Dec 20, 2026. All amounts in USD thousands.', '4700', '9100'],
      ['USD in millions, except where noted', '4.7', '9.1'],
    ] as const)
      expect(read(under(line, holdings(first, second), place)), line).toEqual({
        amounts: ['4700000.00 USD', '9100000.00 USD'],
        needs: [],
        said: [
          `note: Amounts are read in ${first === '4.7' ? 'millions' : 'thousands'}, as the title in A1 says.`,
        ],
      });
  });

  it('is none of the lines the workbook has there itself', () => {
    const own = SENT_SHEETS.flatMap((sheet) => [sheet.over, lineNow(sheet)]);
    const says = (line: string): boolean =>
      line.split(SENTENCE_END).some((sentence) => {
        const { unit, currency, oddUnit, noCurrency } = measureIn(sentence);
        return [unit, currency, oddUnit, noCurrency].some((one) => one !== null);
      });
    expect(own.filter(says)).toEqual([]);
    expect(says('All amounts in USD thousands. Source: Cash ledger.xlsx')).toBe(true);
  });

  it('is asked about when the amounts could be whole, as the workbook asks for', () => {
    // 250 million in thousands, or the source is in thousands and somebody wrote the amounts out.
    const { amounts, needs } = read(
      under('USD in thousands', flows('USD', '250000', '400000'), 'instead'),
    );
    expect(needs).toEqual([
      'Are the amounts whole, or in thousands? The title in A1 says thousands, and the workbook asks for whole amounts.',
    ]);
    expect(amounts).toEqual(['250000.00 USD', '400000.00 USD']);
    const inFull = under('Source in USD thousands.', flows('USD', '250000', '400000'), 'instead');
    expect(read(inFull).needs).toHaveLength(1);
    const large = under('USD in thousands', flows('USD', '25000000', '40000000'), 'instead');
    expect(read(large).needs).toEqual([
      'Are the amounts whole, or in thousands? The sheet says thousands, and the figures look whole already.',
    ]);
  });

  it('gives the currency of the rows that name none', () => {
    const line = 'Prepared from Cash ledger.xlsx. All amounts in EUR.';
    expect(read(under(line, flows('', '25000000', '40000000'), 'instead'))).toEqual({
      amounts: ['25000000.00 EUR', '40000000.00 EUR'],
      needs: [],
      said: [],
    });
  });

  it('says nothing else of the rows: a day in it is no day of theirs', () => {
    const grid = filled('Holdings', [{ ...cedar, 'As of': '' }]);
    const line = 'Holdings as of June 30, 2026, amounts in USD';
    const [row] = readSheets([...SENT_EXPLAINS, under(line, grid, 'instead')]).rows;
    expect(row?.values.asOf).toBeNull();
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
