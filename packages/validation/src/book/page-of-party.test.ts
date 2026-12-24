import { describe, expect, it } from 'vitest';
import { codesOf, drawnSheet, readSheets, rowLines, saidLines, sheetOf } from './fixtures.js';
import type { BookFileReading } from './reading.js';

/*
 * A page about one client or one sponsor (decision 0041, D51). It was left out because "the labels
 * do not say what it is of", with "Client | Sample Teachers Pension Plan" as its first line.
 */

const page = (lines: string, fileName = 'Profile.xlsx'): BookFileReading =>
  readSheets([drawnSheet('Profile', lines)], undefined, fileName);

describe('a page about one client or one sponsor', () => {
  it('gives the client its first label names', () => {
    const reading = page(`
      Client | Sample Teachers Pension Plan
      Type | Public pension plan
      Location | Boston, US
      Client since | 2014
      Commitment to FoF IV | $40m
    `);
    expect(sheetOf(reading)).toMatchObject({ use: true, kind: 'client', needs: [] });
    expect(reading.rows.map(({ values }) => values)).toEqual([
      { client: 'Sample Teachers Pension Plan' },
    ]);
  });

  it('gives the sponsor its first label names, in capital letters too', () => {
    const reading = page(`
      MANAGER: | TRIAL NORTHGATE CAPITAL
      FOUNDED: | 1998
      HEADQUARTERS REGION: | Europe
      COVERED BY: | Demo Ortega
      LAST VISITED: | 2026-10-21
    `);
    expect(sheetOf(reading)).toMatchObject({ use: true, kind: 'sponsor' });
    expect(reading.rows).toHaveLength(1);
    expect(reading.rows[0]?.values).toMatchObject({ sponsor: 'TRIAL NORTHGATE CAPITAL' });
  });

  it('takes a client whose name has no form', () => {
    const reading = page(`
      Investor | Sample Alder
      Since | 2016
      Key person | Demo Ortega
      Reporting | Quarterly
    `);
    expect(reading.rows.map(({ values }) => values)).toEqual([{ client: 'Sample Alder' }]);
  });
});

describe('a page few of whose labels are known', () => {
  it.each([
    [
      'sponsor',
      `
      Sponsor | Trial Northgate
      Founded | 1998
      Employees | 210
      Next fund | 2027
      Website | www.example.com
      `,
      'Trial Northgate',
    ],
    [
      'client',
      `
      Meeting pack
      |
      Investor | Sample Alder
      Key person | Demo Ortega
      First met | 2016
      Board pack | Quarterly
      `,
      'Sample Alder',
    ],
  ])('gives the one %s it is about, and no label for a name', (kind, lines, name) => {
    const reading = page(lines);
    expect(reading.rows.map((row) => [row.kind, row.values[kind]])).toEqual([[kind, name]]);
  });

  it('gives nothing where the name alone is no record', () => {
    const reading = page(`
      Company | Trial Cedar Labs
      Employees | 1200
      Board seat | Demo Ortega
      Auditor | Sample Audit LLP
    `);
    expect(rowLines(reading)).toEqual([]);
    expect(saidLines(sheetOf(reading)).join(' ')).toContain(
      'It is a page with a label on each row',
    );
  });

  it.each([
    [
      'with a word over the second column',
      `
      Client | Domicile
      Sample Alder | US
      Demo Birch | UK
      Sample Cedar Pension | US
      `,
      'client',
      3,
    ],
    [
      'with a person over the second column',
      `
      Client | Demo Ortega
      Sample Alder | 5
      Demo Birch | 7
      Sample Cedar Pension | 3
      `,
      'client',
      3,
    ],
    [
      'with words and numbers in the second column',
      `
      Sponsor | Last Seen
      Trial Northgate | 2025
      Demo Harbour | at the conference
      Sample Alder Capital | 2026
      `,
      'sponsor',
      3,
    ],
  ])('leaves a list a list, %s', (_, lines, kind, count) => {
    expect(page(lines).rows.map((row) => row.kind)).toEqual(Array(count).fill(kind));
  });
});

describe('a page that is of something else', () => {
  it.each([
    [
      'an investment with its sponsor first',
      `
      Sponsor | Trial Northgate Capital
      Company | Trial Cedar Labs
      Vehicle | Sample Beach Co-Invest I
      Cost | 12,000,000
      Fair value | 15,000,000
      As of | 2026-09-30
      `,
      'holding',
    ],
    [
      'what one client committed to one vehicle',
      `
      Client | Sample Teachers Pension Plan
      Vehicle | Sample Beach Co-Invest I
      Commitment | 50,000,000
      Commitment date | 2022-03-31
      Reporting | Quarterly
      `,
      'client_commitment',
    ],
    [
      'a fund with its manager first',
      `
      Manager | Trial Northgate Capital
      Fund | Trial Northgate Buyout VI
      Vintage | 2026
      Strategy | Buyout
      Target size | 2,000,000,000
      `,
      'fund',
    ],
  ])('stays %s', (_, lines, kind) => {
    const reading = page(lines);
    expect(reading.rows.map((row) => row.kind)).toEqual([kind]);
  });

  it.each([
    [
      'the page that says how a report is made',
      `
      Client | see list
      Purpose | Reporting pack
      Prepared by | Demo Ortega
      Date | 2026-10-02
      `,
    ],
    [
      'a page whose first label is no party',
      `
      Prepared for | Demo Ortega
      Purpose | Reporting pack
      Reporting | Quarterly
      Date | 2026-10-02
      `,
    ],
    [
      'a page that counts its clients',
      `
      Clients | 14
      Vehicles | 6
      Reporting | Quarterly
      Date | 2026-10-02
      `,
    ],
  ])('leaves out %s', (_, lines) => {
    const reading = page(lines);
    expect(rowLines(reading)).toEqual([]);
    expect(codesOf(reading)).not.toEqual([]);
  });
});
