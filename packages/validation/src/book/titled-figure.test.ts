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
