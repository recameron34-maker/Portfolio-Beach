import { describe, expect, it } from 'vitest';
import { drawnSheet, readSheets, rowLines, saidLines, sheetOf, skippedLines } from './fixtures.js';
import type { BookFileReading } from './reading.js';

/*
 * Facts about the investments on more than one sheet, and which of them are of which row (decision
 * 0041, D7): a team keeps the terms of its deals on one tab, their dates on the next, and a
 * schedule for each vehicle.
 */

const SCHEDULE = drawnSheet(
  'Schedule',
  `
Company | Vehicle | As of | Cost | Fair value
Trial Cedar Holdings | Sample Beach Co-Invest I | 2026-09-30 | 9000000 | 12000000
Trial Oak Holdings | Sample Beach Co-Invest I | 2026-09-30 | 7000000 | 15000000
`,
);
const TERMS = drawnSheet(
  'Deal terms',
  `
Company | Vehicle | Deal type | Sponsor
Trial Cedar Holdings | Sample Beach Co-Invest I | Co-Invest | Example Growth Partners
Trial Oak Holdings | Sample Beach Co-Invest I | Co-Invest | Example Harbor Capital
Trial Pine Holdings | Sample Beach Co-Invest I | Co-Invest | Example Harbor Capital
`,
);
const DATES = drawnSheet(
  'Dates',
  `
Company | Vehicle | Investment date | Exit date
Trial Cedar Holdings | Sample Beach Co-Invest I | 2024-06-30 |
Trial Oak Holdings | Sample Beach Co-Invest I | 2021-03-31 | 2026-10-31
Trial Pine Holdings | Sample Beach Co-Invest I | 2019-03-31 | 2023-10-31
`,
);
/** The facts that a row has beside its figures, as "vehicle, sponsor, date". */
const factsOf = (reading: BookFileReading, sheet?: string): string[] =>
  reading.rows
    .filter((row) => sheet === undefined || row.sheet === sheet)
    .map(({ values: { company, vehicle, sponsor, entryDate } }) =>
      [company, vehicle, sponsor, entryDate].map((one) => one ?? '-').join(' | '),
    );

describe('facts about the investments on several sheets', () => {
  it('all go to the row with the figures, each with the cell it is from', () => {
    const reading = readSheets([SCHEDULE, TERMS, DATES]);
    expect(rowLines(reading, 'Schedule')).toEqual([
      '2 holding: company Trial Cedar Holdings A2, vehicle Sample Beach Co-Invest I B2, asOf 2026-09-30 C2, cost 9000000.00 D2, value 12000000.00 E2, dealType deal_type.co_invest_equity Deal terms!C2, sponsor Example Growth Partners Deal terms!D2, entryDate 2024-06-30 Dates!C2, currency USD',
      '3 holding: company Trial Oak Holdings A3, vehicle Sample Beach Co-Invest I B3, asOf 2026-09-30 C3, cost 7000000.00 D3, value 15000000.00 E3, dealType deal_type.co_invest_equity Deal terms!C3, sponsor Example Harbor Capital Deal terms!D3, entryDate 2021-03-31 Dates!C3, exitDate 2026-10-31 Dates!D3, currency USD',
    ]);
    expect(skippedLines(sheetOf(reading, 'Deal terms'))).toEqual([]);
    expect(skippedLines(sheetOf(reading, 'Dates'))).toEqual([]);
  });

  it('say the same whichever sheet stands first', () => {
    const values = (reading: BookFileReading) => reading.rows.map((row) => row.values);
    expect(values(readSheets([DATES, SCHEDULE, TERMS]))).toEqual(
      expect.arrayContaining(values(readSheets([SCHEDULE, TERMS, DATES]))),
    );
  });

  it('open an investment that no schedule has once, with what each of them says', () => {
    const reading = readSheets([SCHEDULE, TERMS, DATES]);
    expect(rowLines(reading, 'Deal terms')).toEqual([]);
    expect(rowLines(reading, 'Dates')).toEqual([
      '4 holding: company Trial Pine Holdings A4, vehicle Sample Beach Co-Invest I B4, entryDate 2019-03-31 C4, exitDate 2023-10-31 D4, dealType deal_type.co_invest_equity Deal terms!C4, sponsor Example Harbor Capital Deal terms!D4',
    ]);
    expect(saidLines(sheetOf(reading, 'Dates'))).toContain(
      'note: 1 row states no figure and is taken for the investment alone. What was paid in and what it is worth come from other rows, or later.',
    );
    expect(sheetOf(reading, 'Deal terms').rowCount).toBe(3);
  });

  it('give an investment without figures the currency one of them names', () => {
    const paidOut = drawnSheet(
      'Dates',
      `
Company | Vehicle | Investment date | Exit date | Distributions
Trial Pine Holdings | Sample Beach Co-Invest I | 2019-03-31 | 2023-10-31 | 9000000
`,
    );
    const terms = drawnSheet(
      'Deal terms',
      `
Company | Vehicle | Deal type | Currency
Trial Pine Holdings | Sample Beach Co-Invest I | Co-Invest | EUR
`,
    );
    const reading = readSheets([paidOut, terms]);
    expect(rowLines(reading)).toEqual([
      '2 holding: company Trial Pine Holdings A2, vehicle Sample Beach Co-Invest I B2, entryDate 2019-03-31 C2, exitDate 2023-10-31 D2, currency EUR Deal terms!D2, dealType deal_type.co_invest_equity Deal terms!C2',
    ]);
    // It is said, so nothing is left open.
    expect(reading.rows.map(({ unsaid }) => unsaid)).toEqual([undefined]);
    // Where no sheet says it, the vehicle or the book does.
    const silent = readSheets([paidOut]);
    expect(silent.rows.map(({ values, unsaid }) => [values.currency, unsaid])).toEqual([
      ['USD', { by: 'book' }],
    ]);
  });

  it('that say two things: the first is kept, and the row says so', () => {
    const more = drawnSheet(
      'Contacts by deal',
      `
Company | Vehicle | Deal type | Sponsor
Trial Cedar Holdings | Sample Beach Co-Invest I | Co-Invest | Example Meadow Capital
Trial Oak Holdings | Sample Beach Co-Invest I | Co-Invest | Example Harbor Capital
`,
    );
    const [cedar, oak] = readSheets([SCHEDULE, TERMS, more]).rows;
    expect(cedar?.values.sponsor).toBe('Example Growth Partners');
    expect(saidLines(cedar ?? { findings: [] })).toEqual([
      'warning Deal terms!D2: The sheet "Contacts by deal" gives another sponsor for this investment in D2. The one of the sheet "Deal terms" is kept.',
    ]);
    expect(saidLines(oak ?? { findings: [] })).toEqual([]);
  });

  it('are found by an ID on one of them and by the names it stands for on the next', () => {
    const reading = readSheets([
      drawnSheet(
        'Schedule',
        `
Investment ID | As of | Cost | Fair value
CI-001 | 2026-09-30 | 9000000 | 12000000
CI-002 | 2026-09-30 | 7000000 | 15000000
`,
      ),
      drawnSheet(
        'Dates',
        `
Investment ID | Company | Vehicle | Investment date
CI-001 | Trial Cedar Holdings | Sample Beach Co-Invest I | 2024-06-30
CI-002 | Trial Oak Holdings | Sample Beach Co-Invest I | 2021-03-31
`,
      ),
      TERMS,
    ]);
    expect(factsOf(reading, 'Schedule')).toEqual([
      'Trial Cedar Holdings | Sample Beach Co-Invest I | Example Growth Partners | 2024-06-30',
      'Trial Oak Holdings | Sample Beach Co-Invest I | Example Harbor Capital | 2021-03-31',
    ]);
    expect(sheetOf(reading, 'Schedule').needs).toEqual([]);
  });

  it('are not guessed at where two sheets hold the company in different vehicles', () => {
    const reading = readSheets([
      drawnSheet(
        'Schedule',
        `
Company | As of | Cost | Fair value
Trial Cedar Holdings | 2026-09-30 | 9000000 | 12000000
`,
      ),
      drawnSheet(
        'Deal terms',
        `
Company | Vehicle | Deal type | Sponsor
Trial Cedar Holdings | Sample Beach Co-Invest I | Co-Invest | Example Growth Partners
`,
      ),
      drawnSheet(
        'Dates',
        `
Company | Vehicle | Investment date
Trial Cedar Holdings | Sample Beach Co-Invest II | 2024-06-30
`,
      ),
    ]);
    expect(sheetOf(reading, 'Schedule').needs.map(({ field }) => field)).toEqual(['vehicle']);
    expect(factsOf(reading)).toEqual(['Trial Cedar Holdings | - | - | -']);
    for (const name of ['Deal terms', 'Dates'])
      expect(skippedLines(sheetOf(reading, name)), name).toEqual([
        '2: The sheets of this file hold this company in different vehicles, so nothing is taken from here. Give its vehicle or its ID beside the figures.',
      ]);
  });
});

describe('a company that one sheet names with its legal form and another without it', () => {
  const schedule = (company: string) =>
    drawnSheet(
      'Schedule',
      `
Company | Vehicle | As of | Cost | Fair value
${company} | Sample Beach Co-Invest I | 2026-09-30 | 9000000 | 12000000
`,
    );
  const dates = (...companies: string[]) =>
    drawnSheet(
      'Dates',
      `
Company | Vehicle | Investment date | Sponsor
${companies.map((name, i) => `${name} | Sample Beach Co-Invest I | 202${i}-06-30 | Example Growth Partners`).join('\n')}
`,
    );

  it.each([
    ['Trial Cedar Holdings, LLC', 'Trial Cedar Holdings'],
    ['Trial Cedar Holdings', 'Trial Cedar Holdings, Inc.'],
    ['Trial Cedar Holdings Inc', 'Trial Cedar Holdings, Incorporated'],
  ])('is one company, and the row says so: %s and %s', (one, other) => {
    const reading = readSheets([schedule(one), dates(other)]);
    expect(factsOf(reading)).toEqual([
      `${one} | Sample Beach Co-Invest I | Example Growth Partners | 2020-06-30`,
    ]);
    expect(reading.rows.flatMap((row) => saidLines(row))).toEqual([
      `note Dates!A2: The sheet "Dates" names this company "${other}". Only the legal form at the end is different, so it is read as the same one.`,
    ]);
    expect(skippedLines(sheetOf(reading, 'Dates'))).toEqual([]);
  });

  it('is told from no other where two could be meant', () => {
    const reading = readSheets([
      schedule('Trial Cedar Holdings'),
      dates('Trial Cedar Holdings, LLC', 'Trial Cedar Holdings, Inc.'),
    ]);
    expect(factsOf(reading, 'Schedule')).toEqual([
      'Trial Cedar Holdings | Sample Beach Co-Invest I | - | -',
    ]);
    const why =
      'The figures could be of this company or of another one here that differs by its legal form alone, so nothing is taken from here. Write the name out beside the figures, or give its ID there.';
    expect(skippedLines(sheetOf(reading, 'Dates'))).toEqual([`2: ${why}`, `3: ${why}`]);
  });

  it('is told from no other where the figures have both', () => {
    const reading = readSheets([
      drawnSheet(
        'Schedule',
        `
Company | Vehicle | As of | Cost | Fair value
Trial Cedar Holdings, LLC | Sample Beach Co-Invest I | 2026-09-30 | 9000000 | 12000000
Trial Cedar Holdings, Inc. | Sample Beach Co-Invest I | 2026-09-30 | 4000000 | 5000000
`,
      ),
      dates('Trial Cedar Holdings'),
    ]);
    expect(factsOf(reading, 'Schedule')).toEqual([
      'Trial Cedar Holdings, LLC | Sample Beach Co-Invest I | - | -',
      'Trial Cedar Holdings, Inc. | Sample Beach Co-Invest I | - | -',
    ]);
    expect(factsOf(reading, 'Dates')).toEqual([]);
    expect(skippedLines(sheetOf(reading, 'Dates'))[0]).toContain(
      '2: The figures could be of this company or of another one',
    );
  });

  it('is another company where both have a form, and not the same one', () => {
    const reading = readSheets([
      schedule('Trial Cedar Holdings, LLC'),
      dates('Trial Cedar Holdings, Inc.'),
    ]);
    expect(factsOf(reading)).toEqual([
      'Trial Cedar Holdings, LLC | Sample Beach Co-Invest I | - | -',
      'Trial Cedar Holdings, Inc. | Sample Beach Co-Invest I | Example Growth Partners | 2020-06-30',
    ]);
  });
});

describe('an investment without figures that other sheets name too', () => {
  it.each([
    ['its sponsor', 'Company | Sponsor', 'Example Growth Partners', 'Example Harbor Capital', '-'],
    ['its exit', 'Company | Exit date', '2026-06-30', '2024-06-30', '2024-06-30'],
  ])('is opened in each of its vehicles, where a sheet gives the company %s', (...given) => {
    const [, headings, cedar, elm, exit] = given;
    const sponsor = exit === '-' ? elm : '-';
    const reading = readSheets([
      drawnSheet(
        'Schedule',
        `
Company | Vehicle | As of | Cost | Fair value
Trial Cedar Holdings | Sample Beach Co-Invest I | 2026-09-30 | 9000000 | 12000000
`,
      ),
      drawnSheet(
        'By company',
        `
${headings} | Deal type
Trial Cedar Holdings | ${cedar} | Co-Invest
Trial Elm Holdings | ${elm} | Co-Invest
`,
      ),
      drawnSheet(
        'Dates',
        `
Company | Vehicle | Investment date
Trial Elm Holdings | Sample Beach Co-Invest I | 2018-06-30
Trial Elm Holdings | Sample Beach Co-Invest II | 2019-06-30
`,
      ),
    ]);
    expect(factsOf(reading, 'Dates')).toEqual([
      `Trial Elm Holdings | Sample Beach Co-Invest I | ${sponsor} | 2018-06-30`,
      `Trial Elm Holdings | Sample Beach Co-Invest II | ${sponsor} | 2019-06-30`,
    ]);
    expect(reading.rows.map(({ values: { exitDate } }) => exitDate ?? '-').slice(1)).toEqual([
      exit,
      exit,
    ]);
    expect(reading.rows).toHaveLength(3);
    expect(reading.sheets.flatMap((sheet) => skippedLines(sheet))).toEqual([]);
  });
});

describe('the vehicle a sheet of figures is of', () => {
  const ONE = drawnSheet(
    'CI I',
    `
Sample Beach Co-Invest I
As of September 30, 2026
Company | Cost | Fair value
Trial Cedar Holdings | 9000000 | 12000000
`,
  );
  const TWO = drawnSheet(
    'CI II',
    `
Sample Beach Co-Invest II
As of September 30, 2026
Company | Cost | Fair value
Trial Cedar Holdings | 4000000 | 5000000
Trial Oak Holdings | 7000000 | 15000000
`,
  );
  const inTwo = `
Company | Vehicle | Deal type | Sponsor | Investment date
Trial Cedar Holdings | Sample Beach Co-Invest II | Co-Invest | Example Growth Partners | 2024-06-30
Trial Oak Holdings | Sample Beach Co-Invest II | Co-Invest | Example Harbor Capital | 2021-03-31
`;

  it('is the one in its title, whatever a list of deals says of the company', () => {
    const reading = readSheets([ONE, TWO, drawnSheet('Deal terms', inTwo)]);
    expect(factsOf(reading)).toEqual([
      'Trial Cedar Holdings | Sample Beach Co-Invest I | - | -',
      'Trial Cedar Holdings | Sample Beach Co-Invest II | Example Growth Partners | 2024-06-30',
      'Trial Oak Holdings | Sample Beach Co-Invest II | Example Harbor Capital | 2021-03-31',
    ]);
    expect(sheetOf(reading, 'CI I').fixed).toContainEqual({
      field: 'vehicle',
      value: 'Sample Beach Co-Invest I',
      from: 'the title in A1',
    });
  });

  it('tells which of two rows of the list is of it', () => {
    const both = drawnSheet(
      'Deal terms',
      `${inTwo}Trial Cedar Holdings | Sample Beach Co-Invest I | Co-Invest | Example Meadow Capital | 2022-12-31\n`,
    );
    const reading = readSheets([ONE, TWO, both]);
    expect(factsOf(reading)).toEqual([
      'Trial Cedar Holdings | Sample Beach Co-Invest I | Example Meadow Capital | 2022-12-31',
      'Trial Cedar Holdings | Sample Beach Co-Invest II | Example Growth Partners | 2024-06-30',
      'Trial Oak Holdings | Sample Beach Co-Invest II | Example Harbor Capital | 2021-03-31',
    ]);
    expect(skippedLines(sheetOf(reading, 'Deal terms'))).toEqual([]);
  });

  it('is the one the tab is named after, where no title names one', () => {
    const tab = (name: string, lines: string) => drawnSheet(name, lines);
    const reading = readSheets([
      tab(
        'Sample Beach Co-Invest I',
        `
Company | As of | Cost | Fair value
Trial Cedar Holdings | 2026-09-30 | 9000000 | 12000000
`,
      ),
      drawnSheet('Deal terms', inTwo),
    ]);
    expect(factsOf(reading, 'Sample Beach Co-Invest I')).toEqual([
      'Trial Cedar Holdings | Sample Beach Co-Invest I | - | -',
    ]);
  });

  it('is not an odd word of the tab where the list names it', () => {
    const reading = readSheets([
      drawnSheet(
        'Direct co-invest book',
        `
Company | As of | Cost | Fair value
Trial Cedar Holdings | 2026-09-30 | 9000000 | 12000000
Trial Oak Holdings | 2026-09-30 | 7000000 | 15000000
`,
      ),
      drawnSheet('Deal terms', inTwo),
    ]);
    expect(factsOf(reading)).toEqual([
      'Trial Cedar Holdings | Sample Beach Co-Invest II | Example Growth Partners | 2024-06-30',
      'Trial Oak Holdings | Sample Beach Co-Invest II | Example Harbor Capital | 2021-03-31',
    ]);
  });

  it.each([
    'Sample Beach Partners LP',
    'Sample Beach Advisors, L.P.',
    'Sample Beach Capital LLC',
    'Sample Beach Co-Investment Program',
  ])('is not the firm that runs them all, where the list names it: %s', (firm) => {
    const reading = readSheets([
      drawnSheet(
        'Portfolio',
        `
${firm}
Company | As of | Cost | Fair value
Trial Cedar Holdings | 2026-09-30 | 9000000 | 12000000
Trial Oak Holdings | 2026-09-30 | 7000000 | 15000000
`,
      ),
      drawnSheet('Deal terms', inTwo),
    ]);
    expect(factsOf(reading)).toEqual([
      'Trial Cedar Holdings | Sample Beach Co-Invest II | Example Growth Partners | 2024-06-30',
      'Trial Oak Holdings | Sample Beach Co-Invest II | Example Harbor Capital | 2021-03-31',
    ]);
  });

  it.each([
    'Sample Beach Co-Invest I-A',
    'Sample Beach Vehicle B',
    'Sample Beach Co-Invest LP',
    'Trial Cedar CV, L.P.',
    'Sample Beach SMA',
  ])('is the one in its title without a list of the vehicles: %s', (vehicle) => {
    const reading = readSheets([
      drawnSheet(
        'Portfolio',
        `
${vehicle}
Company | As of | Cost | Fair value
Trial Cedar Holdings | 2026-09-30 | 9000000 | 12000000
`,
      ),
      drawnSheet('Deal terms', inTwo),
    ]);
    expect(factsOf(reading, 'Portfolio')).toEqual([`Trial Cedar Holdings | ${vehicle} | - | -`]);
  });

  it('is what a person says it is', () => {
    const bare = drawnSheet(
      'Q3',
      `
Company | As of | Cost | Fair value
Trial Cedar Holdings | 2026-09-30 | 9000000 | 12000000
`,
    );
    const both = drawnSheet(
      'Deal terms',
      `${inTwo}Trial Cedar Holdings | Sample Beach Co-Invest I | Co-Invest | Example Meadow Capital | 2022-12-31\n`,
    );
    expect(sheetOf(readSheets([bare, both]), 'Q3').needs.map(({ field }) => field)).toEqual([
      'vehicle',
    ]);
    const answered = readSheets(
      [bare, both],
      [{ sheet: 'Q3', use: true, fixed: { vehicle: 'Sample Beach Co-Invest I' } }],
    );
    expect(factsOf(answered, 'Q3')).toEqual([
      'Trial Cedar Holdings | Sample Beach Co-Invest I | Example Meadow Capital | 2022-12-31',
    ]);
  });

  it.each([
    ['Sample Beach Co-Invest I', 'Sample Beach Co-Invest I, L.P.', true],
    ['Beach Co-Invest I', 'Sample Beach Co-Invest I', true],
    ['Sample Beach Co-Invest', 'Sample Beach Co-Invest II', false],
    ['Sample Beach Co-Invest I', 'Sample Beach Co-Invest I-A', false],
    ['Sample Beach Co-Invest I', 'Sample Beach Co-Invest II', false],
  ])('is the same one in another form or it is not: %s, %s', (one, other, isSame) => {
    const reading = readSheets([
      drawnSheet(
        'Schedule',
        `
Company | Vehicle | As of | Cost | Fair value
Trial Cedar Holdings | ${one} | 2026-09-30 | 9000000 | 12000000
`,
      ),
      drawnSheet(
        'Deal terms',
        `
Company | Vehicle | Deal type | Sponsor
Trial Cedar Holdings | ${other} | Co-Invest | Example Growth Partners
`,
      ),
    ]);
    expect(factsOf(reading, 'Schedule')).toEqual([
      `Trial Cedar Holdings | ${one} | ${isSame ? 'Example Growth Partners' : '-'} | -`,
    ]);
  });
});

describe('an investment that was sold, on a list that gives what was paid out for it', () => {
  const SOLD = drawnSheet(
    'Sold',
    `
Company | Vehicle | Investment date | Exit date | Exit proceeds
Trial Pine Holdings | Sample Beach Co-Invest I | 2019-03-31 | 2023-10-31 | 21000000
Trial Elm Holdings | Sample Beach Co-Invest I | 2018-06-30 | 2022-05-31 | 8000000
`,
  );

  it.each([
    ['beside a schedule without it', [SCHEDULE, SOLD]],
    ['alone in its file', [SOLD]],
  ])('is opened with its dates, and the amount is said to be left: %s', (_where, grids) => {
    const reading = readSheets(grids);
    expect(rowLines(reading, 'Sold')).toEqual([
      '2 holding: company Trial Pine Holdings A2, vehicle Sample Beach Co-Invest I B2, entryDate 2019-03-31 C2, exitDate 2023-10-31 D2, currency USD',
      '3 holding: company Trial Elm Holdings A3, vehicle Sample Beach Co-Invest I B3, entryDate 2018-06-30 C3, exitDate 2022-05-31 D3, currency USD',
    ]);
    expect(reading.rows.flatMap((row) => saidLines(row))).toEqual([]);
    expect(saidLines(sheetOf(reading, 'Sold'))).toContain(
      'warning E1: Column E, "Exit proceeds", is not taken for 2 investments that no schedule has figures for: a figure needs its day, and the cost or the value beside it. What was paid out goes in as a payment, with its date.',
    );
    expect(sheetOf(reading, 'Sold').needs).toEqual([]);
  });

  it('gives a schedule that has it what it says, the amount too', () => {
    const held = drawnSheet(
      'Schedule',
      `
Company | Vehicle | As of | Cost | Fair value
Trial Pine Holdings | Sample Beach Co-Invest I | 2026-09-30 | 9000000 | 0
Trial Elm Holdings | Sample Beach Co-Invest I | 2026-09-30 | 5000000 | 0
`,
    );
    const reading = readSheets([held, SOLD]);
    expect(reading.rows.map(({ values }) => [values.exitDate, values.distributions])).toEqual([
      ['2023-10-31', '21000000.00'],
      ['2022-05-31', '8000000.00'],
    ]);
    expect(saidLines(sheetOf(reading, 'Sold'))).toEqual([
      'note: It says more about the investments whose figures stand on another sheet. What it says fills the gaps of their rows.',
      'note: The file names no currency, so its amounts are read as USD, the currency of the book.',
    ]);
  });

  it('whose cost at entry is given has a cost', () => {
    const reading = readSheets(
      drawnSheet(
        'Entry and exit',
        `
| | Entry | | Exit |
Company | Vehicle | Date | Cost | Date | Proceeds
Trial Cedar Holdings | Sample Beach Co-Invest I | 2024-06-30 | 9000000 | 2026-09-30 | 12000000
Trial Oak Holdings | Sample Beach Co-Invest I | 2021-03-31 | 7000000 | 2025-12-31 | 15000000
`,
      ),
    );
    expect(sheetOf(reading).needs.map(({ field }) => field)).toEqual(['asOf']);
    expect(rowLines(reading)[0]).toContain('entryDate 2024-06-30 C3, cost 9000000.00 D3');
    expect(saidLines(sheetOf(reading))).toContain(
      'warning D2: Column D, "Entry Cost", is read as the cost. Check that this is right.',
    );
  });
});
