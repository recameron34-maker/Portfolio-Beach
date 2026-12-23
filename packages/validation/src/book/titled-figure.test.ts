import { describe, expect, it } from 'vitest';
import { codesOf, drawnSheet, readSheets, rowLines, saidLines, sheetOf } from './fixtures.js';

/*
 * One column of amounts under a heading that says nothing of them, and a title that does: "Fair
 * values at 30 September 2026" over "Company | Amount". The title was not asked, and the values of
 * a quarter end were taken for payments.
 */

describe('one column of amounts whose figure only the title names', () => {
  it.each(['Amount', 'Total', 'USD', '30 Sep 2026', ''])(
    'is of the figure of the title under "%s"',
    (heading) => {
      const reading = readSheets(
        drawnSheet(
          'Data',
          `
Fair values at September 30, 2026, USD | |
Company | Vehicle | ${heading}
Trial Cedar Holdings | Sample Beach Co-Invest I | 3000000
Trial Birch Holdings | Sample Beach Co-Invest I | 3300000
`,
        ),
      );
      expect(rowLines(reading)).toEqual([
        expect.stringMatching(
          /^3 (?:mark|holding): company Trial Cedar Holdings A3, vehicle Sample Beach Co-Invest I B3, value 3000000\.00 C3/,
        ),
        expect.stringMatching(
          /^4 (?:mark|holding): company Trial Birch Holdings A4, vehicle Sample Beach Co-Invest I B4, value 3300000\.00 C4/,
        ),
      ]);
    },
  );

  it('is no payment because each line has a day', () => {
    const reading = readSheets(
      drawnSheet(
        'Data',
        `
Trial Cedar Holdings: fair value | |
Date | Vehicle | Amount
30 Jun 2026 | Sample Beach Co-Invest I | 3000000
30 Sep 2026 | Sample Beach Co-Invest I | 3300000
`,
      ),
    );
    expect(rowLines(reading)).toEqual([
      '3 mark: asOf 2026-06-30 A3, vehicle Sample Beach Co-Invest I B3, value 3000000.00 C3, company Trial Cedar Holdings, currency USD',
      '4 mark: asOf 2026-09-30 A4, vehicle Sample Beach Co-Invest I B4, value 3300000.00 C4, company Trial Cedar Holdings, currency USD',
    ]);
    expect(saidLines(sheetOf(reading))).toContain(
      'note C2: Column C, "Amount", holds the value, as the title in A1 says.',
    );
  });

  it('is known by the tab, where nothing stands over the table', () => {
    const reading = readSheets(
      drawnSheet(
        'NAV',
        `
Date | Fund | USD
30 Jun 2026 | Example Growth Partners III | 3000000
30 Sep 2026 | Example Growth Partners III | 3300000
`,
      ),
    );
    expect(rowLines(reading)).toEqual([
      '2 mark: asOf 2026-06-30 A2, fund Example Growth Partners III B2, value 3000000.00 C2, currency USD',
      '3 mark: asOf 2026-09-30 A3, fund Example Growth Partners III B3, value 3300000.00 C3, currency USD',
    ]);
  });

  it('is of the twelve months only where the title says so', () => {
    const of = (title: string): string[] =>
      rowLines(
        readSheets(
          drawnSheet(
            'Data',
            `
${title} | |
Period end | Company | Total
30 Jun 2026 | Trial Cedar Holdings | 3000000
30 Sep 2026 | Trial Cedar Holdings | 3300000
`,
          ),
        ),
      );
    expect(of('LTM revenue (USD)')).toEqual([
      '3 quarter: periodEnd 2026-06-30 A3, company Trial Cedar Holdings B3, revenueLtm 3000000.00 C3, currency USD',
      '4 quarter: periodEnd 2026-09-30 A4, company Trial Cedar Holdings B4, revenueLtm 3300000.00 C4, currency USD',
    ]);
    expect(of('Revenue for the quarter (USD)')).toEqual([]);
  });

  it.each([
    ['a title that names two', 'Trial Cedar Holdings: cost and payments', '14 Jun 2026', '3000000'],
    [
      'the day a payment is valued',
      'Value date of each payment, Trial Cedar Holdings',
      '14 Jun 2026',
      '3000000',
    ],
    [
      'amounts on both sides of nought',
      'Trial Cedar Holdings: fair value',
      '14 Jun 2026',
      '-3000000',
    ],
  ])('stays a payment under %s', (_, title, day, amount) => {
    const reading = readSheets(
      drawnSheet(
        'Data',
        `
${title} |
Date | Amount
${day} | ${amount}
21 Sep 2026 | 3300000
`,
      ),
    );
    expect(sheetOf(reading).kind).toBe('cash_flow');
  });

  it('is none that a title says moved in a period: that is paid line by line', () => {
    const reading = readSheets(
      drawnSheet(
        'Data',
        `
Capital calls of our vehicles, USD |
Vehicle | Amount
Sample Beach Co-Invest I | 1000000
Sample Beach Co-Invest II | 2000000
`,
      ),
    );
    expect(codesOf(reading)).not.toContain('figure_of_title');
  });

  it('is of its own heading where that names a figure, whatever the title says', () => {
    const reading = readSheets(
      drawnSheet(
        'Data',
        `
Fair values and cost at September 30, 2026, USD | |
Company | Vehicle | Cost
Trial Cedar Holdings | Sample Beach Co-Invest I | 3000000
Trial Birch Holdings | Sample Beach Co-Invest I | 3300000
`,
      ),
    );
    expect(rowLines(reading)[0]).toContain('cost 3000000.00 C3');
  });

  it('is what a person says it is', () => {
    const grid = drawnSheet(
      'Data',
      `
Fair values at September 30, 2026, USD | |
Company | Vehicle | Amount
Trial Cedar Holdings | Sample Beach Co-Invest I | 3000000
Trial Birch Holdings | Sample Beach Co-Invest I | 3300000
`,
    );
    const told = readSheets(grid, [
      { sheet: 'Data', use: true, kind: 'holding', columns: { C: 'cost' } },
    ]);
    expect(rowLines(told)[0]).toContain('cost 3000000.00 C3');
  });
});

describe('the costs of a deal or of a fund', () => {
  it.each([
    'Deal costs',
    'Transaction costs',
    'Broken deal costs',
    'Legal cost',
    'Set-up costs of our vehicles',
  ])('are expenses, and not what an investment cost: %s', (title) => {
    const list = `
${title} at September 30, 2026, USD | |
Company | Vehicle | Amount
Trial Cedar Holdings | Sample Beach Co-Invest I | 90000
Trial Birch Holdings | Sample Beach Co-Invest II | 75000
`;
    const across = `
${title} at September 30, 2026, USD | |
Deal | Sample Beach Co-Invest I | Sample Beach Co-Invest II
Trial Cedar Holdings | 90000 | 40000
Trial Birch Holdings | 75000 | 35000
`;
    for (const lines of [list, across]) {
      const reading = readSheets(drawnSheet('Data', lines));
      expect(rowLines(reading).filter((line) => !/^\d+ vehicle: /.test(line))).toEqual([]);
    }
    expect(saidLines(sheetOf(readSheets(drawnSheet('Data', across))))).toEqual([
      'warning B2: It has a column for each vehicle (B "Sample Beach Co-Invest I" and C "Sample Beach Co-Invest II"), and the title in A1 names figures that are not recorded: costs of a deal or of a fund are expenses, and no cost of an investment.',
    ]);
  });

  it.each(['Cost', 'Costs by vehicle', 'Investment cost', 'Deal cost'])(
    'are told from what the investments cost: %s',
    (title) => {
      const reading = readSheets(
        drawnSheet(
          'Data',
          `
${title} at September 30, 2026, USD | |
Company | Vehicle | Amount
Trial Cedar Holdings | Sample Beach Co-Invest I | 9000000
Trial Birch Holdings | Sample Beach Co-Invest II | 7500000
`,
        ),
      );
      expect(rowLines(reading)).toEqual([
        expect.stringMatching(/^3 holding: .*cost 9000000\.00 C3/),
        expect.stringMatching(/^4 holding: .*cost 7500000\.00 C4/),
      ]);
    },
  );
});

describe('amounts paid in under a title, with the end of a quarter on each line', () => {
  const list = (amounts: readonly number[]): ReturnType<typeof drawnSheet> =>
    drawnSheet(
      'Data',
      `
Capital invested (USD) | | |
Date | Company | Vehicle | Amount
${['2025-12-31', '2026-03-31', '2026-06-30', '2026-09-30']
  .map(
    (day, i) =>
      `${day} | Trial Cedar Holdings | Sample Beach Co-Invest I | ${String(amounts[i] ?? 0)}`,
  )
  .join('\n')}
`,
    );
  const RISING = [1000000, 1200000, 1500000, 1600000];

  it('are what was paid in until then where they rise each time and never fall', () => {
    const reading = readSheets(list(RISING));
    expect(rowLines(reading)).toEqual([
      '3 holding: asOf 2025-12-31 A3, company Trial Cedar Holdings B3, vehicle Sample Beach Co-Invest I C3, paidIn 1000000.00 D3, currency USD',
      '4 holding: asOf 2026-03-31 A4, company Trial Cedar Holdings B4, vehicle Sample Beach Co-Invest I C4, paidIn 1200000.00 D4, currency USD',
      '5 holding: asOf 2026-06-30 A5, company Trial Cedar Holdings B5, vehicle Sample Beach Co-Invest I C5, paidIn 1500000.00 D5, currency USD',
      '6 holding: asOf 2026-09-30 A6, company Trial Cedar Holdings B6, vehicle Sample Beach Co-Invest I C6, paidIn 1600000.00 D6, currency USD',
    ]);
    expect(saidLines(sheetOf(reading))).toContain(
      'warning D2: Column D, "Amount", holds the paid in to date, as the title in A1 says, and what was paid in until each day: it rises from one end of a month to the next and never falls. If each amount was paid on its own day, say that the rows are cash flows.',
    );
  });

  it('are payments where a person says so', () => {
    const reading = readSheets(list(RISING), [{ sheet: 'Data', use: true, kind: 'cash_flow' }]);
    expect(rowLines(reading)).toEqual([
      '3 cash_flow: date 2025-12-31 A3, company Trial Cedar Holdings B3, vehicle Sample Beach Co-Invest I C3, contribution 1000000.00 D3, currency USD',
      '4 cash_flow: date 2026-03-31 A4, company Trial Cedar Holdings B4, vehicle Sample Beach Co-Invest I C4, contribution 1200000.00 D4, currency USD',
      '5 cash_flow: date 2026-06-30 A5, company Trial Cedar Holdings B5, vehicle Sample Beach Co-Invest I C5, contribution 1500000.00 D5, currency USD',
      '6 cash_flow: date 2026-09-30 A6, company Trial Cedar Holdings B6, vehicle Sample Beach Co-Invest I C6, contribution 1600000.00 D6, currency USD',
    ]);
  });

  it('are payments where one is less than the one before it', () => {
    const reading = readSheets(list([1000000, 300000, 1500000, 200000]));
    expect(rowLines(reading).map((line) => line.slice(0, 11))).toEqual([
      '3 cash_flow',
      '4 cash_flow',
      '5 cash_flow',
      '6 cash_flow',
    ]);
  });
});
