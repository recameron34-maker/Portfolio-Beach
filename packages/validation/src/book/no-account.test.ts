import { describe, expect, it } from 'vitest';
import { drawnSheet, readSheets, rowLines, saidLines, sheetOf } from './fixtures.js';

/*
 * What has the lines of our account with a fund and is not that account (decision 0041, D51): the
 * lines of one notice, and the account of the whole fund. The first went on record as a statement
 * with what was unfunded before the call, the second as ours and a hundred times too large.
 */

const OVER = `
  Example Ridgeline Fund VII, L.P.
  Capital account statement at 30 September 2026
  Investor: Sample Beach Fund of Funds V
`.trim();
const OF_NOTICE = (from: string): string =>
  `warning: It is one notice with a row for each line of it, as ${from} says, and is not read yet: this portal takes one row for each notice. Add it on a list under "Fund", "Vehicle", "Type", "Notice date", "Due date" and "Amount".`;
const OF_WHOLE = (which: string): string =>
  `warning: It gives the account of all partners together (${which}), and the record keeps our own account with a fund, so nothing on it is read. If the figures of a column are ours, write "Our share" over it and load the file again.`;
const ACCOUNT =
  'statement: opening 16950000.00 {}6, contributionsInPeriod 800000.00 {}7, value 17800000.00 {}8, asOf 2026-09-30, vehicle Sample Beach Fund of Funds V, fund Example Ridgeline Fund VII, L.P., currency USD';

describe('the lines of one notice', () => {
  it('are no statement where the whole fund stands beside us', () => {
    const reading = readSheets(
      drawnSheet(
        'Notice',
        `
        Capital call and distribution notice, standard template
        Fund            | Example Ridgeline Fund VII, L.P. |
        General partner | Example Ridgeline Partners       |
        Investor        | Sample Beach SMA                 |
        Notice date     | 2026-12-01                       |
        Due date        | 2026-12-15                       |

                             | Investor   | Total fund
        A. Capital call      |            |
        Management fees      | 87,500     | 13,125,000
        Partnership expenses | 12,500     | 1,875,000
        Total capital call   | 710,000    | 106,500,000
        B. Distribution      |            |
        Return of capital    | (160,000)  | (24,000,000)
        Total distribution   | (160,000)  | (24,000,000)
        Net amount due       | 550,000    | 82,500,000

        Commitment           | 20,000,000 | 3,000,000,000
        Unfunded before      | 5,800,000  | 870,000,000
        Unfunded after       | 5,250,000  | 787,500,000
        `,
      ),
    );
    expect(rowLines(reading)).toEqual([]);
    expect(saidLines(sheetOf(reading))).toEqual([OF_NOTICE('the title in A1')]);
  });

  it.each([
    ['Sheet1', 'Distribution notice 4.xlsx', 'Your share', 'the name of the file'],
    ['Notice', 'Book.xlsx', 'Your share', 'the name of the sheet'],
    ['Notice no. 4', 'Book.xlsx', 'Amount', 'the name of the sheet'],
    ['Distribution notice', 'Book.xlsx', '', 'the name of the sheet'],
  ])('are known by what the sheet or the file is called: %s in %s', (tab, file, over, from) => {
    const reading = readSheets(
      drawnSheet(
        tab,
        `
        Example Ridgeline Fund VII, L.P.
        Investor: Sample Beach Fund of Funds V

                            | ${over}
        Return of capital   | 160,000
        Realized gain       | 90,000
        Total distribution  | 250,000
        Unfunded commitment | 5,250,000
        `,
      ),
      undefined,
      file,
    );
    expect(rowLines(reading)).toEqual([]);
    expect(saidLines(sheetOf(reading))).toEqual([OF_NOTICE(from)]);
  });

  it('are no commitment with the call as what was paid in so far', () => {
    const reading = readSheets(
      drawnSheet(
        'Q4',
        `
        Example Ridgeline Fund VII, L.P.
        Notice of drawdown, due 15 December 2026
        Investor: Sample Beach Fund of Funds V

                                 | Amount
        Commitment               | 20,000,000
        Total capital call       | 710,000
        Unfunded after this call | 5,250,000
        `,
      ),
    );
    expect(rowLines(reading)).toEqual([]);
    expect(saidLines(sheetOf(reading))).toEqual([OF_NOTICE('the title in A2')]);
  });

  it('are no cash flow of ours where our own vehicle calls from its clients', () => {
    const lines = `
      Sample Beach Co-Invest II, L.P.
      Capital call notice no. 7

      Date of notice | 2026-10-02
      Due date       | 2026-10-16
      Total called   | 12,500,000
      Purpose        | Follow-on in Trial Pinecone Logistics, fees
    `;
    const reading = readSheets(drawnSheet('Notice', lines), undefined, 'Call 7 pack.xlsx');
    expect(rowLines(reading)).toEqual([]);
    expect(saidLines(sheetOf(reading))).toEqual([
      "note: It is a notice, as the title in A2 says, and it names Sample Beach Co-Invest II, L.P. and no sponsor's fund. The portal keeps the notices that funds send us, and none that a vehicle of ours sends to its clients, so nothing on it is read.",
    ]);
  });

  it.each([
    ['Example Growth Partners III: capital call notice no. 7', 'Sample Beach Co-Invest II, L.P.'],
    ['Capital call notice no. 7 - Example Ridgeline VII, L.P.', 'Sample Beach Co-Invest II, L.P.'],
    ['Capital call notice no. 7', 'Investor: Sample Beach Co-Invest II, L.P.'],
  ])('are a notice of a fund where one is named, or we stand as its investor: %s', (one, two) => {
    const lines = `
      ${one}
      ${two}

      Date of notice | 2026-10-02
      Due date       | 2026-10-16
      Total called   | 12,500,000
    `;
    const reading = readSheets(drawnSheet('Notice', lines));
    expect(rowLines(reading)).toEqual([]);
    expect(saidLines(sheetOf(reading))).toEqual([OF_NOTICE('the title in A1')]);
  });

  it('are read on a list with a row for each notice, as a person is told', () => {
    const reading = readSheets(
      drawnSheet(
        'Notices',
        `
        Fund                       | Vehicle                      | Type         | Notice date | Due date   | Amount
        Example Ridgeline Fund VII | Sample Beach Fund of Funds V | Capital call | 2026-12-01  | 2026-12-15 | 710,000
        `,
      ),
    );
    expect(rowLines(reading)).toEqual([
      '2 notice: fund Example Ridgeline Fund VII A2, vehicle Sample Beach Fund of Funds V B2, noticeType notice_type.capital_call C2, issueDate 2026-12-01 D2, dueDate 2026-12-15 E2, amount 710000.00 F2, currency USD',
    ]);
  });

  it('are the notice itself on a page that gives its days and one amount', () => {
    const reading = readSheets(
      drawnSheet(
        'Notice',
        `
        Capital call notice
        Fund           | Example Ridgeline Fund VII, L.P.
        Investor       | Sample Beach Fund of Funds V
        Notice date    | 2026-12-01
        Due date       | 2026-12-15
        Amount due     | 550,000
        Commitment     | 20,000,000
        Unfunded after | 5,250,000
        `,
      ),
    );
    expect(rowLines(reading)).toEqual([
      '2 notice: fund Example Ridgeline Fund VII, L.P. B2, vehicle Sample Beach Fund of Funds V B3, issueDate 2026-12-01 B4, dueDate 2026-12-15 B5, amount 550000.00 B6, noticeType notice_type.capital_call, currency USD',
    ]);
  });
});

describe('an account beside the word notice', () => {
  const ROWS = `
                    | Amount
    Opening balance | 16,950,000
    Contributions   | 800,000
    Closing balance | 17,800,000
  `;
  it.each([
    ['PCAP', 'Statements and call notices Q3 2026.xlsx'],
    ['PCAP', 'Call notice 12 and PCAP.xlsx'],
    ['Capital account', 'Call notice 12.xlsx'],
  ])('stays a statement: %s in %s', (tab, file) => {
    const reading = readSheets(drawnSheet(tab, `\n${OVER}\n${ROWS}`), undefined, file);
    expect(rowLines(reading)).toEqual([`6 ${ACCOUNT.replaceAll('{}', 'B')}`]);
  });

  it('stays one where a person says so', () => {
    const lines = `
      Example Ridgeline Fund VII, L.P.
      Investor: Sample Beach Fund of Funds V

                               | Your share
      Commitment               | 20,000,000
      Unfunded after this call | 5,250,000
    `;
    const said = [{ sheet: 'Notice 12', use: true, kind: 'statement' as const }];
    const reading = readSheets(drawnSheet('Notice 12', lines), said);
    expect(sheetOf(reading)).toMatchObject({ kind: 'statement', use: true });
  });
});

describe('the account of the whole fund', () => {
  it.each([
    ['| Total fund', '| 1,416,950,000', '| 66,800,000', '| 1,483,800,000', 'B "Total fund"'],
    [
      '| GP | Limited partners | Total fund',
      '| 16,950,000 | 1,400,000,000 | 1,416,950,000',
      '| 800,000 | 66,000,000 | 66,800,000',
      '| 17,800,000 | 1,466,000,000 | 1,483,800,000',
      'B "GP", C "Limited partners" and D "Total fund"',
    ],
    [
      '| LP | GP | Total fund',
      '| 1,400,000,000 | 16,950,000 | 1,416,950,000',
      '| 66,000,000 | 800,000 | 66,800,000',
      '| 1,466,000,000 | 17,800,000 | 1,483,800,000',
      'B "LP", C "GP" and D "Total fund"',
    ],
    [
      '| Limited partner | General partner | All partners',
      '| 1,400,000,000 | 16,950,000 | 1,416,950,000',
      '| 66,000,000 | 800,000 | 66,800,000',
      '| 1,466,000,000 | 17,800,000 | 1,483,800,000',
      'B "Limited partner", C "General partner" and D "All partners"',
    ],
    [
      '| Limited partners | General partner | Total',
      '| 1,400,000,000 | 16,950,000 | 1,416,950,000',
      '| 66,000,000 | 800,000 | 66,800,000',
      '| 1,466,000,000 | 17,800,000 | 1,483,800,000',
      'B "Limited partners", C "General partner" and D "Total"',
    ],
  ])('is not ours: %s', (over, opening, paid, closing, which) => {
    const reading = readSheets(
      drawnSheet(
        'PCAP',
        `
        ${OVER}

        ${over}
        Opening balance ${opening}
        Contributions ${paid}
        Closing balance ${closing}
        `,
      ),
    );
    expect(rowLines(reading)).toEqual([]);
    expect(saidLines(sheetOf(reading))).toEqual([OF_WHOLE(which)]);
  });

  it('is not recorded as ours where a person says that it is a statement', () => {
    const lines = `
      ${OVER}

                      | LP            | GP         | Total fund
      Opening balance | 1,400,000,000 | 16,950,000 | 1,416,950,000
      Contributions   | 66,000,000    | 800,000    | 66,800,000
      Closing balance | 1,466,000,000 | 17,800,000 | 1,483,800,000
    `;
    const said = [{ sheet: 'PCAP', use: true, kind: 'statement' as const }];
    const reading = readSheets(drawnSheet('PCAP', lines), said);
    expect(rowLines(reading).join(' ')).not.toContain('000000.00');
  });

  it.each([
    ['Investor | Total fund', 'B'],
    ['Limited partner | All partners', 'B'],
    ['LP | Total partnership', 'B'],
    ['Your share | Total fund', 'B'],
    ['Our share | Total fund', 'B'],
    ['Total fund | Investor', 'C'],
  ])('is left out beside our own, which is read: %s', (over, letter) => {
    const line = (label: string, ours: string, whole: string): string =>
      `${label} | ${letter === 'B' ? `${ours} | ${whole}` : `${whole} | ${ours}`}`;
    const reading = readSheets(
      drawnSheet(
        'PCAP',
        `
        ${OVER}

        | ${over}
        ${line('Opening balance', '16,950,000', '1,423,800,000')}
        ${line('Contributions', '800,000', '67,200,000')}
        ${line('Closing balance', '17,800,000', '1,495,200,000')}
        `,
      ),
    );
    expect(rowLines(reading)).toEqual([`6 ${ACCOUNT.replaceAll('{}', letter)}`]);
  });

  it.each([
    'Investor | Other partners | GP | Total fund',
    'LP | Limited partners | GP | Total fund',
  ])('is left out beside ours where the other partners have a column too: %s', (over) => {
    const reading = readSheets(
      drawnSheet(
        'PCAP',
        `
          ${OVER}

          | ${over}
          Opening balance | 16,950,000 | 1,400,000,000 | 16,000,000 | 1,432,950,000
          Contributions   | 800,000    | 66,000,000    | 700,000    | 67,500,000
          Closing balance | 17,800,000 | 1,466,000,000 | 16,900,000 | 1,500,700,000
          `,
      ),
    );
    expect(rowLines(reading)).toEqual([`6 ${ACCOUNT.replaceAll('{}', 'B')}`]);
  });

  it('is not looked for where one heading says whose the figures are', () => {
    const reading = readSheets(
      drawnSheet(
        'PCAP',
        `
        ${OVER}

                        | Our share
        Opening balance | 16,950,000
        Contributions   | 800,000
        Closing balance | 17,800,000
        `,
      ),
    );
    expect(rowLines(reading)).toEqual([`6 ${ACCOUNT.replaceAll('{}', 'B')}`]);
  });
});
