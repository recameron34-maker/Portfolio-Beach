import { describe, expect, it } from 'vitest';
import { drawnSheet, readSheets, rowLines, saidLines, sheetOf } from './fixtures.js';
import type { BookFileReading } from './reading.js';

/*
 * "Owner" over the investments of a schedule can be the vehicle that holds them. Over the initials
 * of the team it made a vehicle of each colleague, and turned a pipeline into investments.
 */

const read = (lines: string, tab = 'Sheet1'): BookFileReading =>
  readSheets(drawnSheet(tab, `\n${lines.trim()}\n`), [], 'Sample file.xlsx');
const said = (reading: BookFileReading): string => saidLines(sheetOf(reading)).join('\n');
const fieldOf = (reading: BookFileReading, letter: string): string | null | undefined =>
  sheetOf(reading).columns.find((column) => column.letter === letter)?.field;

describe('an owner who is no vehicle', () => {
  it.each([
    ['a colleague by the initials', 'DA', 'MJ'],
    ['a colleague by the name', 'Sample Hollis', 'Demo Harlan'],
    ['who owns the company today', 'Founder', 'Mock Ridge Capital'],
    ['a team', 'Ops', 'Legal'],
  ])('is not taken for one: %s', (_is, one, other) => {
    const reading = read(`
Company | Owner | Cost | Fair value | As of
Trial Cedar Holdings | ${one} | 25,000,000 | 31,000,000 | 2026-09-30
Trial Larkspur Software | ${other} | 12,000,000 | 18,000,000 | 2026-09-30`);
    expect(sheetOf(reading)).toMatchObject({ kind: 'holding', needs: [{ field: 'vehicle' }] });
    expect(fieldOf(reading, 'B')).toBeNull();
    expect(said(reading)).toContain(
      'Column B, "Owner", is not read: none of the names under it is that of a vehicle.',
    );
    expect(JSON.stringify(reading.rows)).not.toContain(`"${one}"`);
  });

  it.each([
    [
      'with a remark',
      `Deal | Sponsor | Owner | Due | Comments
Project Sample Birch | Example Growth Partners | DA | 2026-12-01 | IC in December
Project Trial Heron | Trial Maple Capital | MJ | 2026-12-03 | Too levered`,
    ],
    [
      'with what we could commit',
      `Company | Sponsor | Target commitment | Owner | Due
Trial Birch Holdings | Example Growth Partners | 35,000,000 | DA | 2026-12-01
Trial Heron Foods | Trial Maple Capital | 12,000,000 | MJ | 2026-12-03`,
    ],
    [
      'with the next step',
      `Deal | Sponsor | Next step | Owner | Due
Project Sample Birch | Example Growth Partners | Call the CFO | DA | 2026-12-01
Project Trial Heron | Trial Maple Capital | Model | MJ | 2026-12-03`,
    ],
  ])('leaves a list of deals what it is: %s', (_is, lines) => {
    const reading = read(lines);
    expect(sheetOf(reading)).toMatchObject({ use: true, kind: 'deal' });
    expect(rowLines(reading)).toHaveLength(2);
  });
});

describe('an owner that is a vehicle', () => {
  it.each([
    ['by its form', 'Sample Beach Co-Invest I', 'Trial Pension SMA'],
    ['by its number', 'Beach I', 'Beach II'],
    ['by its short name', 'SBCI II', 'SHFOF'],
    ['as a company', 'Demo Birch Investor LLC', 'Demo Birch Investor LLC'],
    ['beside one without a form', 'Sample Beach', 'Sample Beach Co-Invest I'],
    ['as an account', 'SMA', 'SMA'],
  ])('is read as before: %s', (_is, one, other) => {
    const reading = read(`
Company | Owner | Cost | Fair value | As of
Trial Cedar Holdings | ${one} | 25,000,000 | 31,000,000 | 2026-09-30
Trial Larkspur Software | ${other} | 12,000,000 | 18,000,000 | 2026-09-30`);
    expect(fieldOf(reading, 'B')).toBe('vehicle');
    expect(sheetOf(reading)).toMatchObject({ use: true, kind: 'holding', needs: [] });
    expect(rowLines(reading)).toHaveLength(2);
  });

  it.each(['Vehicle', 'Held through', 'Held by', 'Entity', 'Fund'])(
    'needs no form under a heading that says it: %s',
    (heading) => {
      const reading = read(`
Company | ${heading} | Cost | Fair value | As of
Trial Cedar Holdings | Beach | 25,000,000 | 31,000,000 | 2026-09-30
Trial Larkspur Software | Dune | 12,000,000 | 18,000,000 | 2026-09-30`);
      expect(fieldOf(reading, 'B')).toBe('vehicle');
      expect(rowLines(reading)).toHaveLength(2);
    },
  );
});
