import { describe, expect, it } from 'vitest';
import { drawnSheet, readSheets, rowLines, saidLines, sheetOf } from './fixtures.js';
import type { BookFileReading } from './reading.js';

/*
 * The parts of one investment beside their total (decision 0041, D51): its classes, its tranches, its
 * regions. The figure of the investment is the total. The first of the parts was read as if it was
 * all there is, or each part became a company, and the total was left out as worked out.
 */

const read = (name: string, title: string, headings: readonly string[]): BookFileReading =>
  readSheets([
    drawnSheet(
      name,
      `
      ${title}
                 | ${headings.join(' | ')}
      Cost       | 5,000,000 | 20,000,000 | 25,000,000
      Fair value | 8,000,000 | 33,300,000 | 41,300,000
      `,
    ),
  ]);

describe('parts of one investment beside their total', () => {
  it.each([
    [['Common', 'Preferred', 'Total']],
    [['Class A', 'Class B', 'Total']],
    [['Equity', 'Shareholder loan', 'Total']],
    [['Initial', 'Follow-on', 'Combined']],
    [['Tranche 1', 'Tranche 2', 'Grand total']],
  ])('are read as the total: %s', (headings) => {
    const reading = read('Position', 'Trial Cedar Holdings, 30 September 2026', headings);
    const sheet = sheetOf(reading);
    expect(rowLines(reading)).toEqual([
      expect.stringContaining('cost 25000000.00 D3, value 41300000.00 D4'),
    ]);
    expect(rowLines(reading)[0]).toContain('company Trial Cedar Holdings');
    expect(saidLines(sheet).join('\n')).toContain(
      `Column B, "${headings[0] ?? ''}", is not read: it is a part of what column D, "${headings[2] ?? ''}", gives.`,
    );
  });

  it('are read as the total in the account of a fund and in the results of a company', () => {
    const account = readSheets([
      drawnSheet(
        'Account',
        `
        Example Growth Partners III, L.P., 30 September 2026
                              | Class A    | Class B   | Total
        Contributions to date | 10,000,000 | 6,000,000 | 16,000,000
        Distributions to date | 1,000,000  | 400,000   | 1,400,000
        NAV                   | 11,000,000 | 6,800,000 | 17,800,000
        `,
      ),
    ]);
    expect(rowLines(account)).toEqual([expect.stringContaining('value 17800000.00 D5')]);
    const results = readSheets([
      drawnSheet(
        'Results',
        `
        Trial Cedar Holdings, last twelve months to 30 September 2026, $m
                | Domestic | International | Total
        Revenue | 60.1     | 40.0          | 100.0
        EBITDA  | 12.0     | 8.0           | 20.0
        Margin  | 20.0%    | 20.0%         | 20.0%
        `,
      ),
    ]);
    expect(rowLines(results)).toEqual([expect.stringContaining('revenueLtm 100000000.00 D3')]);
  });
});

describe('columns beside a total that are no parts of one', () => {
  it.each([
    ['companies', 'Holdings', ['Trial Cedar Holdings', 'Trial Birch Dental', 'Total'], 'company'],
    ['companies in one word', 'Holdings', ['Cedar', 'Birch', 'Total'], 'company'],
  ])('are read each by itself: %s', (_, name, headings, field) => {
    const reading = read(name, 'Sample Beach Co-Invest I, 30 September 2026', headings);
    expect(rowLines(reading)).toEqual([
      expect.stringContaining(`${field} ${headings[0] ?? ''} B2, cost 5000000.00 B3`),
      expect.stringContaining(`${field} ${headings[1] ?? ''} C2, cost 20000000.00 C3`),
    ]);
  });

  it('are read each by itself where they are the vehicles that hold a company', () => {
    const headings = ['Sample Beach Co-Invest I', 'Sample Beach Co-Invest II', 'Total'];
    const reading = read('Cedar', 'Trial Cedar Holdings, 30 September 2026', headings);
    expect(rowLines(reading)).toEqual([
      expect.stringContaining('vehicle Sample Beach Co-Invest I B2, cost 5000000.00 B3'),
      expect.stringContaining('vehicle Sample Beach Co-Invest II C2, cost 20000000.00 C3'),
    ]);
  });

  it('are no parts where they do not add up', () => {
    const reading = readSheets([
      drawnSheet(
        'Position',
        `
        Trial Cedar Holdings, 30 September 2026
                   | Common    | Preferred  | Total
        Cost       | 5,000,000 | 20,000,000 | 90,000,000
        Fair value | 8,000,000 | 33,300,000 | 95,000,000
        `,
      ),
    ]);
    expect(rowLines(reading).join('\n')).not.toContain('D3');
  });
});
