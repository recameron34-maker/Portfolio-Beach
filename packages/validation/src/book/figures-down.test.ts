import { describe, expect, it } from 'vitest';
import { drawnSheet, readSheets, saidLines, sheetOf } from './fixtures.js';
import type { BookFileReading } from './reading.js';

/*
 * The figures of several companies beside each other, with the period and the unit in the corner over
 * the names of the figures (decision 0041, D51): "LTM 30 September 2026, $m". Another sheet of the
 * file names the companies, and each row says what it holds. Every name is invented.
 */

const COMPANIES = drawnSheet(
  'Companies',
  `
  Company               | Sector
  Sample Orchard Dental | Healthcare
  Mock Ferry Logistics  | Industrials
  Demo Quartz Coatings  | Industrials
  `,
);
const read = (corner: string, rows: string): BookFileReading =>
  readSheets([
    COMPANIES,
    drawnSheet(
      'Metrics',
      `\n${corner} | Sample Orchard Dental | Mock Ferry Logistics | Demo Quartz Coatings\n${rows}\n`,
    ),
  ]);
const METRICS = `Revenue | 142.0 | 310.5 | 88.7
EBITDA | 28.4 | 34.2 | 19.5
Net debt | 96.0 | 151.0 | 52.0
Net debt / EBITDA | 3.4x | 4.4x | 2.7x`;

describe('companies across with their figures down', () => {
  it.each(['LTM 30 September 2026, $m', 'LTM Sep-26 ($m)', 'Last twelve months to 30-Sep-26, $m'])(
    'are read with the period and the unit in the corner: %s',
    (corner) => {
      const reading = read(corner, METRICS);
      expect(sheetOf(reading, 'Metrics').kind).toBe('quarter');
      expect(sheetOf(reading, 'Metrics').needs).toEqual([]);
      const rows = reading.rows.filter(({ sheet }) => sheet === 'Metrics');
      expect(
        rows.map(({ values }) => [
          values.company,
          values.periodEnd,
          values.revenueLtm,
          values.ebitdaLtm,
          values.netDebt,
        ]),
      ).toEqual([
        ['Sample Orchard Dental', '2026-09-30', '142000000.00', '28400000.00', '96000000.00'],
        ['Mock Ferry Logistics', '2026-09-30', '310500000.00', '34200000.00', '151000000.00'],
        ['Demo Quartz Coatings', '2026-09-30', '88700000.00', '19500000.00', '52000000.00'],
      ]);
    },
  );

  it('are left out where nothing says what the figures are', () => {
    for (const rows of [
      'Sample Beach Co-Invest I | 142.0 | 310.5 | 88.7\nSample Beach Co-Invest II | 28.4 | 34.2 | 19.5',
      'North | 142.0 | 310.5 | 88.7\nSouth | 28.4 | 34.2 | 19.5',
    ]) {
      const reading = read('', rows);
      expect(sheetOf(reading, 'Metrics').use, rows).toBe(false);
      expect(saidLines(sheetOf(reading, 'Metrics')).join('\n'), rows).not.toBe('');
    }
  });
});
