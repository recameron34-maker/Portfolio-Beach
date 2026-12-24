import { describe, expect, it } from 'vitest';
import { drawnSheet, readSheets, sheetOf } from './fixtures.js';

/*
 * Money goes in or comes back by its type, or by its sign. "Co-investment cash flows" says what a
 * list is about and not that every amount on it was paid in: 14.6 million received was recorded as
 * 14.6 million more paid in.
 */

const FLOWS = `
Date | Company | Vehicle | Amount | Comment
2018-10-03 | Trial Elm Services, Inc. | Sample Beach Co-Invest I | -15000000 | First cheque
2025-02-20 | Trial Elm Services, Inc. | Sample Beach Co-Invest I | 14600000 | After the refinancing`;
const UNTYPED = ['date 2018-10-03, amount -15000000.00', 'date 2025-02-20, amount 14600000.00'];
/** The same where the sheet says what a minus is: each amount has its type by its own words. */
const BY_SIGN = [
  'date 2018-10-03, amount -15000000.00, flowType flow_type.contribution',
  'date 2025-02-20, amount 14600000.00, flowType flow_type.distribution',
];

/** The date, the amount and the type of each row of a sheet, and whether the type is asked. */
function typesOf(
  lines: string,
  fileName = 'Book.xlsx',
  name = 'Sheet1',
): { kind: string | null; rows: string[]; asked: string[] } {
  const reading = readSheets(drawnSheet(name, `\n${lines.trim()}\n`), [], fileName);
  return {
    kind: sheetOf(reading).kind,
    rows: reading.rows.map(({ values }) =>
      ['date', 'amount', 'flowType']
        .flatMap((key) => (typeof values[key] === 'string' ? [`${key} ${values[key]}`] : []))
        .join(', '),
    ),
    asked: sheetOf(reading).needs.flatMap(({ field, reason }) =>
      field === 'flowType' ? [reason] : [],
    ),
  };
}

describe('a list of cash flows with a sign on each amount', () => {
  it('takes no type from a title or a file name that says what the list is about', () => {
    const of = { kind: 'cash_flow', rows: UNTYPED, asked: [] };
    expect(typesOf(FLOWS, 'Co-investment cash flows.xlsx', 'Cash flows')).toEqual(of);
    for (const title of [
      'Cash flows by investment, USD',
      'Investment activity since 2024, USD',
      'Investments: money in and out',
      'Cash in and out by company',
      'Cash flows from entry to exit',
      'Cash flows of the investments sold and of those we hold',
    ])
      expect(typesOf(`${title} | | | |\n${FLOWS}`), title).toEqual(of);
    expect(typesOf(FLOWS, 'Investments.xlsx', 'Investments')).toEqual(of);
  });

  it('takes none from the name of a company it is invested in', () => {
    const lines = `
Investment in Trial Elm Services, Inc. (USD) | |
Date | Amount | Comment
2018-10-03 | -15000000 | First cheque
2025-02-20 | 14600000 | After the refinancing`;
    expect(typesOf(lines).rows).toEqual(UNTYPED);
  });

  it('goes by the sign where some of the money under "Distributions" went out', () => {
    expect(typesOf(`Distributions 2018 to 2025 | | | |\n${FLOWS}`)).toEqual({
      kind: 'cash_flow',
      rows: UNTYPED,
      asked: [],
    });
  });

  it('asks nothing where the title says what a minus is', () => {
    for (const title of [
      'Calls and distributions by fund, USD (calls negative)',
      'Capital calls 2018 to 2025; money paid in is negative',
      'Contributions (-) and distributions (+)',
      'Contributions, negative = paid in',
      'Capital calls in brackets',
    ])
      expect(typesOf(`${title} | | | |\n${FLOWS}`), title).toEqual({
        kind: 'cash_flow',
        rows: BY_SIGN,
        asked: [],
      });
  });

  it('asks where "Capital calls" stands over amounts above and below zero', () => {
    const { rows, asked } = typesOf(`Capital calls 2018 to 2025 | | | |\n${FLOWS}`);
    expect(rows).toEqual(UNTYPED);
    expect(asked).toEqual([
      'The title over the table says "Capital calls 2018 to 2025", and some of the amounts are above zero and some below, so not all of them are one thing. If they are, say which. If the sign tells money paid in from money that came back, choose for the column of a comment what it holds, or put the type of each in a column of its own.',
    ]);
  });
});

describe('a list of cash flows without a sign', () => {
  const plain = FLOWS.replace('-15000000', '15000000');

  it('takes its type from a title that names one', () => {
    for (const [title, type] of [
      ['Distributions 2018 to 2025', 'flow_type.distribution'],
      ['Capital calls 2018 to 2025', 'flow_type.contribution'],
      ['Contributions to co-investments', 'flow_type.contribution'],
      ['Proceeds from investments, USD', 'flow_type.distribution'],
    ] as const)
      expect(typesOf(`${title} | | | |\n${plain}`), title).toEqual({
        kind: 'cash_flow',
        rows: [
          `date 2018-10-03, amount 15000000.00, flowType ${type}`,
          `date 2025-02-20, amount 14600000.00, flowType ${type}`,
        ],
        asked: [],
      });
  });

  it('asks where the title says only what the list is about, or names a fund', () => {
    for (const title of [
      'Investment activity since 2024, USD',
      'Cash flows, Sample Income Fund II',
    ]) {
      const { rows, asked } = typesOf(`${title} | | | |\n${plain}`);
      expect(rows, title).toEqual([
        'date 2018-10-03, amount 15000000.00',
        'date 2025-02-20, amount 14600000.00',
      ]);
      expect(asked, title).toEqual([
        'No column gives it and no amount is negative, so nothing tells money paid in from money that came back. Give it here if it is one for them all.',
      ]);
    }
  });
});
