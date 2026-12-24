import { describe, expect, it } from 'vitest';
import { columnLines, drawnSheet, readSheets, saidLines, sheetOf } from './fixtures.js';
import type { BookFileReading } from './reading.js';

/*
 * Commitments that were bought from another investor, and lists of what became of commitments
 * (decision 0041, D51). Every name and every figure here is made up.
 */

const read = (lines: string, tab = 'Sheet1'): BookFileReading =>
  readSheets(drawnSheet(tab, lines), undefined, undefined, '2026-12-23');
const commitmentsOf = (reading: BookFileReading): string[] =>
  reading.rows.map(({ kind, values }) =>
    [kind, values.fund, values.committed, values.commitmentDate, values.unfunded, values.asOf]
      .map((one) => one ?? 'none')
      .join(' | '),
  );

describe('interests in funds that were bought from others', () => {
  it('are commitments, by what was taken over and on the day of the closing', () => {
    const reading = read(`
      Sample Harbor Fund of Funds V: fund interests bought (USD)
      Fund | Seller | Cut-off | NAV at cut-off | Commitment taken over | Unfunded | Price | Closing
      Example Ridgeline Fund VI | Trial Mutual Pension | 2025-12-31 | 8,400,000 | 10,000,000 | 900,000 | 7,900,000 | 2026-03-31
      Mock Alder Growth II | Placeholder Family Office | 2025-12-31 | 9,100,000 | 8,000,000 | 300,000 | 8,000,000 | 2026-03-31
      Total | | | 17,500,000 | 18,000,000 | 1,200,000 | 15,900,000 |
    `);
    expect(commitmentsOf(reading)).toEqual([
      'commitment | Example Ridgeline Fund VI | 10000000.00 | 2026-03-31 | 900000.00 | 2025-12-31',
      'commitment | Mock Alder Growth II | 8000000.00 | 2026-03-31 | 300000.00 | 2025-12-31',
    ]);
    // What was paid is not what it is worth, and who sold it does not manage it.
    expect(columnLines(sheetOf(reading))).toEqual([
      'A Fund: fund',
      'B Seller: none',
      'C Cut-off: asOf',
      'D NAV at cut-off: none',
      'E Commitment taken over: committed',
      'F Unfunded: unfunded',
      'G Price: none',
      'H Closing: commitmentDate',
    ]);
    expect(sheetOf(reading).needs).toEqual([]);
  });
});

describe('changes to commitments', () => {
  const said = (lines: string, tab?: string): string => {
    const reading = read(lines, tab);
    expect(reading.rows, lines).toEqual([]);
    return saidLines(sheetOf(reading)).join('\n');
  };

  it('are no commitments, and nobody is asked whether they are vehicles or funds', () => {
    expect(
      said(
        `
      Changes to fund commitments since 2020 (USD)
      Date | Vehicle | Fund | Change | From | To | Reason
      2021-06-30 | Sample Harbor Fund of Funds IV | Sample Ironwood Fund V | Increase | 15,000,000 | 18,000,000 | Upsized at final close
      2024-12-16 | Sample Harbor Fund of Funds III | Trial Northgate Buyout III | Transfer out | 12,000,000 | 0 | Sold to a secondary buyer
    `,
        'Changes',
      ),
    ).toBe(
      'note D2: By the title ("Changes to fund commitments since 2020 (USD)") and its headings "Change", "From" and "To" this is a list of changes to commitments. The book keeps a commitment as it stands, and not each change to it, so nothing on it is read. If its rows are a record all the same, say what they are.',
    );
    for (const lines of [
      `
      Vehicle | Fund | Change | Old | New | Date
      Sample Harbor FoF IV | Sample Ironwood Fund V | Increase | 15,000,000 | 18,000,000 | 2021-06-30
      Sample Harbor FoF IV | Example Harrow Street VIII | Reduction | 15,000,000 | 12,000,000 | 2023-03-31
    `,
      `
      Changes in client commitments ($m)
      Client | Vehicle | Change | From | To | Date
      Sample Teachers Pension Plan | Example Ridge Fund V | Increase | 50.0 | 75.0 | 2026-07-15
      Demo Insurance Group | Example Ridge Fund V | Reduction | 60.0 | 40.0 | 2026-07-15
    `,
    ])
      expect(said(lines)).toContain('this is a list of changes to commitments');
  });

  it('leave a list of commitments alone that only says beside them what changed', () => {
    const reading = read(
      `
      Fund commitments after all changes ($)
      Vehicle | Fund | Commitment date | Commitment | Change
      Sample Harbor FoF IV | Sample Ironwood Fund V | 2020-06-30 | 18,000,000 | Upsized
      Sample Harbor FoF IV | Example Harrow Street VIII | 2021-03-31 | 12,000,000 | Cut back
    `,
      'Commitments',
    );
    expect(commitmentsOf(reading)).toEqual([
      'commitment | Sample Ironwood Fund V | 18000000.00 | 2020-06-30 | none | none',
      'commitment | Example Harrow Street VIII | 12000000.00 | 2021-03-31 | none | none',
    ]);
  });

  it('leave a list of funds alone that says from when to when each runs', () => {
    const reading = read(`
      Fund | Manager | From | To | Vintage
      Example Ridgeline Fund VI | Example Ridgeline Partners | 2021 | 2031 | 2021
      Mock Alder Growth II | Mock Alder Capital | 2019 | 2029 | 2019
    `);
    expect(reading.rows.map(({ kind, values }) => `${kind}: ${values.fund ?? ''}`)).toEqual([
      'fund: Example Ridgeline Fund VI',
      'fund: Mock Alder Growth II',
    ]);
  });
});
