import { describe, expect, it } from 'vitest';
import { readList } from './payment-fixtures.js';

/* A distribution of which a part can be called again (decision 0041, D51). Made-up names. */

describe('the part of a distribution that can be called again', () => {
  it.each(['Of which recallable', 'o/w recallable', 'Recallable (included)', 'Thereof recallable'])(
    'is a recallable distribution, and the rest a distribution: %s',
    (heading) => {
      const { rows, asked, said } = readList(`
Example Ridgeline Fund VII, ledger (USD)
Date | Type | Amount | ${heading}
2022-05-16 | Call | 3000000 |
2024-12-16 | Distribution | 1900000 | 600000
2025-06-16 | Distribution | 400000 | 400000
2025-09-16 | Distribution | 250000 | 0`);
      expect(rows).toEqual([
        '2022-05-16 flowType contribution amount 3000000.00',
        '2024-12-16 flowType distribution amount 1900000.00 distribution 1300000.00 recallable 600000.00',
        '2025-06-16 flowType recallable amount 400000.00 recallable 400000.00',
        '2025-09-16 flowType distribution amount 250000.00',
      ]);
      expect(asked).toEqual([]);
      expect(said).toContain(
        'In rows 4 and 5 a part of the amount can be called again, as column D',
      );
    },
  );

  it.each(['Net', 'Net cash'])(
    'is taken out of a column of distributions, with "%s" at the end left alone',
    (last) => {
      const { rows, asked, warned } = readList(`
Example Ridgeline Fund VII, ledger (USD)
Date | Contributions | Distributions | of which recallable | ${last}
2022-05-16 | 3000000 | | | -3000000
2024-12-16 | | 1900000 | 600000 | 1900000
2025-06-16 | | 400000 | 400000 | 400000
2025-09-16 | | 250000 | 0 | 250000`);
      expect(rows).toEqual([
        '2022-05-16 contribution 3000000.00',
        '2024-12-16 distribution 1300000.00 recallable 600000.00',
        '2025-06-16 recallable 400000.00',
        '2025-09-16 distribution 250000.00',
      ]);
      expect(asked).toEqual([]);
      expect(warned).toBe('');
    },
  );

  it('is known by the other parts, which make up the amount without it', () => {
    const { rows, left } = readList(`
Distributions received 2026 (USD m)
Fund | Paid on | Total | Return of capital | Realized gain | Recallable
Example Ridgeline Fund VI | 2026-03-19 | 1.9 | 0.7 | 1.2 | 0
Trial Northgate Buyout IV | 2026-05-28 | 2.4 | 1.0 | 1.4 | 0.3
Total | | 4.3 | 1.7 | 2.6 | 0.3`);
    expect(rows).toEqual([
      '2026-03-19 amount 1900000.00 flowType distribution',
      '2026-05-28 amount 2400000.00 flowType distribution distribution 2100000.00 recallable 300000.00',
    ]);
    expect(left).toEqual(['5: It is a total of other rows.']);
  });

  it.each([
    ['the headings', 'ledger', 'Amount (EUR) | Of which recallable (USD)', '1900000 | 600000'],
    [
      'the title and a heading',
      'ledger (EUR)',
      'Amount | o/w recallable (USD)',
      '1900000 | 600000',
    ],
    ['the cells', 'ledger', 'Amount | Of which recallable', '\u20ac1,900,000 | US$600,000'],
  ])(
    'is not taken out of an amount in another currency, by %s',
    (_by, title, headings, amounts) => {
      const { rows, warned } = readList(`
Example Ridgeline Fund VII, ${title}
Date | Type | ${headings}
2024-12-16 | Distribution | ${amounts}`);
      expect(rows).toEqual(['2024-12-16 flowType distribution amount 1900000.00']);
      expect(warned).toContain(
        'In row 3 the part of the amount that can be called again, in column D, is in another currency than the amount. Nothing is converted on the way in, so all of the amount is read as a distribution and that part is left out. Give it in the currency of the amount to have it read.',
      );
    },
  );

  it('is taken out where the two only name one currency in two ways', () => {
    const { rows, warned } = readList(`
Example Ridgeline Fund VII, ledger (USD)
Date | Type | Amount | Of which recallable ($)
2024-12-16 | Distribution | 1900000 | 600000`);
    expect(rows).toEqual([
      '2024-12-16 flowType distribution amount 1900000.00 distribution 1300000.00 recallable 600000.00',
    ]);
    expect(warned).toBe('');
  });

  it('stays apart where it can come on top, and where a line only says that it is so', () => {
    const top = readList(`
Fund | Date | Type | Amount | Recallable
Example Ridgeline Fund VI | 2026-03-19 | Distribution | 1900000 | 600000
Trial Northgate Buyout IV | 2026-05-28 | Distribution | 2400000 | 300000`);
    expect(top.rows[0]).toBe('2026-03-19 flowType distribution amount 1900000.00');
    expect(top.warned).toContain('this can be part of it. If it comes on top, choose what it is');
    const ticks = readList(`
Fund | Date | Type | Amount | Recallable?
Example Ridgeline Fund VI | 2026-03-19 | Distribution | 1900000 | No
Trial Northgate Buyout IV | 2026-05-28 | Distribution | 900000 | Yes`);
    expect(ticks.rows).toEqual([
      '2026-03-19 flowType distribution amount 1900000.00',
      '2026-05-28 flowType distribution amount 900000.00',
    ]);
  });
});
