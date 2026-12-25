import { describe, expect, it } from 'vitest';
import { columnLines, drawnSheet, readSheets, sheetOf, skippedLines } from './fixtures.js';
import type { BookFileReading } from './reading.js';

/*
 * Words any colleague understands over a column of a list of values or commitments (decision 0041,
 * D51). Every name and every figure here is made up.
 */

const read = (tab: string, lines: string): BookFileReading => readSheets(drawnSheet(tab, lines));

describe('how a value came about', () => {
  it.each(['Why', 'Main reason', 'Rationale', 'Reason', 'Decision'])(
    'is the note of the value under "%s"',
    (heading) => {
      const reading = read(
        'Marks',
        `
        Marks at 30 September 2026, $m
        Company | Vehicle | Value | ${heading}
        Sample Orchard Dental | Sample Harbour Co-Invest I | 26.1 | as proposed
        Mock Ferry Logistics | Sample Harbour Co-Invest I | 23.6 | lower, peers are down
        `,
      );
      expect(reading.rows.map(({ values: { note } }) => note)).toEqual([
        'as proposed',
        'lower, peers are down',
      ]);
    },
  );

  it('gives way to a comment beside it', () => {
    const reading = read(
      'Marks',
      `
      Marks at 30 September 2026, $m
      Company | Vehicle | Value | Why | Comment
      Sample Orchard Dental | Sample Harbour Co-Invest I | 26.1 | peers | sold two sites
      `,
    );
    expect(reading.rows[0]?.values).toMatchObject({ note: 'sold two sites' });
  });

  it('still leaves out what was declined under "Decision"', () => {
    const reading = read(
      'Commitments',
      `
      Fund | Commitment ($m) | Commitment date | Decision
      Example Northgate Buyout VII | 30.0 | 2024-03-15 | Approved
      Trial Meridian Growth III | 20.0 | 2023-06-30 | Declined
      `,
    );
    expect(reading.rows.map(({ values: { fund } }) => fund)).toEqual([
      'Example Northgate Buyout VII',
    ]);
    expect(skippedLines(sheetOf(reading))).toContain('3: Its decision is "Declined".');
  });
});

describe('the day a commitment was made', () => {
  it.each(['Countersigned', 'Accepted', 'Date executed', 'When'])(
    'stands under "%s"',
    (heading) => {
      const reading = read(
        'Subscriptions',
        `
        Investor | Vehicle | Commitment ($m) | ${heading}
        Placeholder Teachers Pension Plan | Sample Harbour Co-Invest I | 75.0 | 2025-03-31
        Demo University Endowment | Sample Harbour Co-Invest I | 25.0 | 2025-09-30
        `,
      );
      expect(reading.rows.map(({ kind, values }) => [kind, values.commitmentDate])).toEqual([
        ['client_commitment', '2025-03-31'],
        ['client_commitment', '2025-09-30'],
      ]);
    },
  );

  it('is no day of a holding under the same words', () => {
    const reading = read(
      'Holdings',
      `
      Company | Vehicle | Cost ($m) | Accepted | As of
      Sample Orchard Dental | Sample Harbour Co-Invest I | 26.1 | 2024-03-15 | 2026-09-30
      `,
    );
    expect(columnLines(sheetOf(reading))).toContain('D Accepted: none');
  });
});
