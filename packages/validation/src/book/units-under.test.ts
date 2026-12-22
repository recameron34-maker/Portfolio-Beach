import { describe, expect, it } from 'vitest';
import { drawnSheet, readSheets, saidLines, sheetOf } from './fixtures.js';
import type { BookFileReading, BookGrid } from './reading.js';

/*
 * A line of units or of a currency right under the headings, through the whole reader (decision
 * 0041, D7). One such cell is said of every amount of the table, wherever on the line it stands;
 * one under each heading is said of that column. Every name is invented.
 */

const sheet = (...lines: string[]): BookGrid => drawnSheet('Data', `\n${lines.join('\n')}\n`);
const values = (reading: BookFileReading, ...keys: string[]): string[] =>
  reading.rows.map((row) => keys.map((key) => row.values[key] ?? 'none').join(' | '));
const needs = (reading: BookFileReading): Record<string, string> =>
  Object.fromEntries(sheetOf(reading).needs.map(({ field, reason }) => [field, reason]));

const HEAD = 'Company | Vehicle | As of | Cost | FMV';
const rowOf = (company: string, cost = '90000', value = '120000'): string =>
  `${company} | Sample Beach Co-Invest I | 2026-09-30 | ${cost} | ${value}`;

describe('one cell of units under the headings', () => {
  it('is said of every amount, wherever it stands', () => {
    for (const [line, currency] of [
      ['($000s) | | | |', 'USD'],
      ['(EUR in thousands) | | | |', 'EUR'],
      ['EUR 000 | | | |', 'EUR'],
      [' | | | ($ in thousands) |', 'USD'],
      [' | | | EUR 000 |', 'EUR'],
      [' | | | | EUR 000', 'EUR'],
    ] as const) {
      const reading = readSheets(sheet(HEAD, line, rowOf('Trial Cedar'), rowOf('Trial Oak')));
      expect(values(reading, 'company', 'cost', 'value', 'currency'), line).toEqual([
        `Trial Cedar | 90000000.00 | 120000000.00 | ${currency}`,
        `Trial Oak | 90000000.00 | 120000000.00 | ${currency}`,
      ]);
      expect(needs(reading), line).toEqual({});
    }
  });

  it('can be a currency alone', () => {
    for (const line of [
      'EUR | | | |',
      '(in EUR) | | | |',
      ' | | | (EUR) |',
      'Amounts in EUR | | | |',
    ]) {
      const reading = readSheets(sheet(HEAD, line, rowOf('Trial Cedar', '9000000', '12000000')));
      expect(values(reading, 'company', 'cost', 'currency'), line).toEqual([
        'Trial Cedar | 9000000.00 | EUR',
      ]);
    }
  });

  it('is of its own column where another heading has a unit of its own', () => {
    const reading = readSheets(
      sheet(
        'Company | Vehicle | As of | Cost | FMV ($m)',
        ' | | | $000 |',
        rowOf('Trial Cedar', '90000', '120'),
      ),
    );
    expect(values(reading, 'cost', 'value')).toEqual(['90000000.00 | 120000000.00']);
  });

  it('is of its own column where it is a percent or a multiple', () => {
    const reading = readSheets(
      sheet(
        'Company | Vehicle | As of | Cost | Ownership',
        ' | | | | %',
        rowOf('Trial Cedar', '9000000', '12.5'),
      ),
    );
    expect(values(reading, 'cost', 'ownership')).toEqual(['9000000.00 | 0.125']);
  });

  it('is asked about where a title says another unit', () => {
    const reading = readSheets(
      sheet(
        'Schedule of investments, USD in millions',
        HEAD,
        '($000s) | | | |',
        rowOf('Trial Cedar'),
      ),
    );
    expect(needs(reading).scale).toBe(
      'The title in A3 says "$000s", and the title in A1 says millions. One answer is for every row: amounts in two units belong on two sheets. Are they whole, in thousands or in millions?',
    );
  });

  it('is the heading of the first group where another like it stands over a later one', () => {
    const reading = readSheets(
      sheet(
        HEAD,
        'EUR | | | |',
        rowOf('Trial Cedar', '9000000', '12000000'),
        'USD | | | |',
        rowOf('Trial Oak', '9000000', '12000000'),
      ),
    );
    expect(values(reading, 'company', 'currency')).toEqual([
      'Trial Cedar | EUR',
      'Trial Oak | USD',
    ]);
    expect(needs(reading)).toEqual({});
  });

  it('is so over the figures of a company as well', () => {
    const reading = readSheets(
      sheet(
        'Trial Cedar Holdings',
        'LTM | Q1 2026 | Q2 2026',
        '(EUR in thousands) | |',
        'Revenue | 90000 | 91000',
        'EBITDA | 9000 | 9100',
      ),
    );
    expect(values(reading, 'company', 'revenueLtm', 'currency')).toEqual([
      'Trial Cedar Holdings | 90000000.00 | EUR',
      'Trial Cedar Holdings | 91000000.00 | EUR',
    ]);
  });
});

describe('a unit under each heading', () => {
  it('is said of that column, and is no amount', () => {
    for (const unit of [
      '$000',
      '$ 000',
      '$,000',
      '($000)',
      'US$000',
      'USD 000',
      "$'000",
      '000 USD',
    ]) {
      const reading = readSheets(
        sheet(HEAD, ` | | | ${unit} | ${unit}`, rowOf('Trial Cedar'), rowOf('Trial Oak')),
      );
      expect(values(reading, 'company', 'cost', 'value', 'currency'), unit).toEqual([
        'Trial Cedar | 90000000.00 | 120000000.00 | USD',
        'Trial Oak | 90000000.00 | 120000000.00 | USD',
      ]);
      expect(sheetOf(reading).needs, unit).toEqual([]);
    }
  });

  it('can be another for each', () => {
    const reading = readSheets(
      sheet(
        HEAD,
        ' | | | $000 | $m',
        rowOf('Trial Cedar', '90000', '120'),
        rowOf('Trial Oak', '80000', '85'),
      ),
    );
    expect(values(reading, 'cost', 'value')).toEqual([
      '90000000.00 | 120000000.00',
      '80000000.00 | 85000000.00',
    ]);
  });

  it('is never read as nothing in a row either', () => {
    const reading = readSheets(sheet(HEAD, rowOf('Trial Cedar', '9000000', '$000')));
    expect(values(reading, 'cost', 'value')).toEqual(['9000000.00 | none']);
    expect(reading.rows[0]?.findings.map(({ severity }) => severity)).toContain('error');
  });
});

describe('a line of units under headings that come again', () => {
  const block = (unit: string, ...rows: string[]): string[] => [HEAD, unit, ...rows, ' '];

  it('comes again with them', () => {
    const reading = readSheets(
      sheet(
        ...block(' | | | $000 | $000', rowOf('Trial Cedar')),
        ...block(' | | | $000 | $000', rowOf('Trial Oak')),
      ),
    );
    expect(reading.sheets).toHaveLength(1);
    expect(values(reading, 'company', 'cost')).toEqual([
      'Trial Cedar | 90000000.00',
      'Trial Oak | 90000000.00',
    ]);
  });

  it('is said of its own rows where it says something else', () => {
    const reading = readSheets(
      sheet(
        ...block('(USD) | | | |', rowOf('Trial Cedar', '9000000', '12000000')),
        ...block('(EUR) | | | |', rowOf('Trial Oak', '9000000', '12000000')),
      ),
    );
    expect(values(reading, 'company', 'currency')).toEqual([
      'Trial Cedar | USD',
      'Trial Oak | EUR',
    ]);
  });
});

describe('a line of units inside the table', () => {
  const HEAD_ONLY = 'Company | As of | Cost | FMV';
  const under = (company: string): string => `${company} | 2026-09-30 | 90000 | 120000`;

  it('is said of the rows under it, with the name before it or without', () => {
    const reading = readSheets(
      sheet(
        HEAD_ONLY,
        'Sample Beach Co-Invest I | | USD 000 | USD 000',
        under('Trial Cedar'),
        'Sample Beach Co-Invest II',
        ' | | EUR 000 | EUR 000',
        under('Trial Oak'),
      ),
    );
    expect(values(reading, 'company', 'vehicle', 'cost', 'currency')).toEqual([
      'Trial Cedar | Sample Beach Co-Invest I | 90000000.00 | USD',
      'Trial Oak | Sample Beach Co-Invest II | 90000000.00 | EUR',
    ]);
    expect(sheetOf(reading).needs).toEqual([]);
    expect(saidLines(sheetOf(reading))).toEqual([
      'note: Amounts are read in thousands, as the heading in A2 says.',
      'warning: 1 row is read in EUR, as the heading over it in C5 says.',
    ]);
  });

  it('is not taken for one where each amount has another, or a word that is no unit', () => {
    const reading = readSheets(
      sheet(
        HEAD_ONLY,
        'Sample Beach Co-Invest I | | USD | EUR',
        under('Trial Cedar'),
        'Trial Oak | | none | none',
      ),
      [{ sheet: 'Data', use: true, fixed: { vehicle: 'Sample Beach Co-Invest I' } }],
    );
    expect(values(reading, 'company', 'cost')).toEqual([
      'Sample Beach Co-Invest I | none',
      'Trial Cedar | 90000.00',
      'Trial Oak | none',
    ]);
  });
});
