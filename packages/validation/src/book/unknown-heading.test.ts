import { describe, expect, it } from 'vitest';
import { drawnSheet, readSheets, saidLines, sheetOf } from './fixtures.js';
import { besideLast } from './unknown-heading.js';
import type { OverRows } from './unknown-heading.js';

/*
 * A heading over some rows that the reader does not know (decision 0041, D51). An energy company
 * went in as one of software, because "Energy" is on no list and came after that sector. Every
 * name and every figure here is made up.
 */

const OF = 'Sample Harbour Co-Invest I, 30 September 2026, $m';
const read = (lines: string): ReturnType<typeof readSheets> =>
  readSheets([drawnSheet('Holdings', `\n${OF}\n${lines.trim()}\n`)], [], 'Holdings.xlsx');
/** Each company with one of its values. */
const gives = (lines: string, field = 'sector'): string[] =>
  read(lines).rows.map(({ values }) => `${values.company}: ${values[field] ?? 'none'}`);

describe('rows under a heading nobody knows', () => {
  it('get no sector of the one before it, and the next sector goes on', () => {
    const lines = `
      Company | Cost | Value
      Software | |
      Sample Quartz Robotics | 18.0 | 33.3
      Mock Opal Payments | 12.0 | 15.1
      Energy | |
      Placeholder Teal Services | 16.4 | 14.8
      Real estate services | |
      Trial Granite Lettings | 9.0 | 9.9
      Consumer | |
      Demo Topaz Bakeries | 11.0 | 12.6
    `;
    expect(gives(lines)).toEqual([
      'Sample Quartz Robotics: sector.software',
      'Mock Opal Payments: sector.software',
      'Placeholder Teal Services: none',
      'Trial Granite Lettings: none',
      'Demo Topaz Bakeries: sector.consumer',
    ]);
    // It still says that it does not know the two, and asks once.
    const { needs } = sheetOf(read(lines), 'Holdings');
    expect(needs.map(({ field }) => field)).toEqual(['sections']);
  });

  it('get none with a total under each group, in capitals and with a day over all', () => {
    expect(
      gives(`
        COMPANY | COST | VALUE
        HEALTHCARE | |
        SAMPLE CORAL CLINICS | 21.0 | 39.9
        TOTAL HEALTHCARE | 21.0 | 39.9
        ENERGY | |
        PLACEHOLDER TEAL SERVICES | 16.4 | 14.8
        TOTAL ENERGY | 16.4 | 14.8
        CONSUMER | |
        TRIAL GRANITE LETTINGS | 9.0 | 9.9
        TOTAL CONSUMER | 9.0 | 9.9
        TOTAL | 46.4 | 64.6
      `),
    ).toEqual([
      'SAMPLE CORAL CLINICS: sector.healthcare',
      'PLACEHOLDER TEAL SERVICES: none',
      'TRIAL GRANITE LETTINGS: sector.consumer',
    ]);
  });

  it('get no sector where it says something else, such as a status', () => {
    expect(
      gives(`
        Company | Cost | Value
        Software | |
        Example Indigo Software | 24.0 | 40.8
        On watch | |
        Trial Amber Logistics | 15.5 | 10.9
      `),
    ).toEqual(['Example Indigo Software: sector.software', 'Trial Amber Logistics: none']);
  });

  it('get no type of deal of the group before it', () => {
    expect(
      gives(
        `
        Company | Cost | Value
        Co-investments | |
        Example Indigo Software | 24.0 | 40.8
        Bridge facilities | |
        Trial Amber Logistics | 15.5 | 10.9
        `,
        'dealType',
      ),
    ).toEqual([
      'Example Indigo Software: deal_type.co_invest_equity',
      'Trial Amber Logistics: none',
    ]);
  });
});

describe('what stays over the rows', () => {
  it('is the vehicle over all the groups', () => {
    const reading = readSheets(
      [
        drawnSheet(
          'Holdings',
          `
          Positions at 30 September 2026, $m
          Company | Cost | Value
          Sample Beach Co-Invest I | |
          Software | |
          Sample Quartz Robotics | 18.0 | 33.3
          Energy | |
          Placeholder Teal Services | 16.4 | 14.8
          Sample Beach Co-Invest II | |
          Software | |
          Mock Opal Payments | 12.0 | 15.1
          `,
        ),
      ],
      [],
      'Holdings.xlsx',
    );
    expect(
      reading.rows.map(({ values }) => [values.company, values.vehicle, values.sector ?? null]),
    ).toEqual([
      ['Sample Quartz Robotics', 'Sample Beach Co-Invest I', 'sector.software'],
      ['Placeholder Teal Services', 'Sample Beach Co-Invest I', null],
      ['Mock Opal Payments', 'Sample Beach Co-Invest II', 'sector.software'],
    ]);
  });

  it('is the sector over groups inside it that nobody knows', () => {
    expect(
      gives(`
        Company | Cost | Value
        Software | |
        Payments | |
        Mock Opal Payments | 12.0 | 15.1
        Security | |
        Sample Quartz Robotics | 18.0 | 33.3
        Consumer | |
        Demo Topaz Bakeries | 11.0 | 12.6
      `),
    ).toEqual([
      'Mock Opal Payments: sector.software',
      'Sample Quartz Robotics: sector.software',
      'Demo Topaz Bakeries: sector.consumer',
    ]);
  });

  it('is said of a list whose headings are all known as before', () => {
    const reading = read(`
      Company | Cost | Value
      Software | |
      Sample Quartz Robotics | 18.0 | 33.3
      Consumer | |
      Demo Topaz Bakeries | 11.0 | 12.6
    `);
    const sheet = sheetOf(reading, 'Holdings');
    expect(sheet.needs).toEqual([]);
    expect(saidLines(sheet)).toEqual([
      'note: Amounts are read in millions, as the title in A1 says.',
    ]);
  });

  it('is what a heading gives that is none of a list', () => {
    const vehicle: OverRows = { field: 'vehicle' };
    const unknown: OverRows = { field: null, isUnknown: true };
    const software: OverRows = { field: 'sector' };
    expect(besideLast([vehicle], unknown, false)).toBeNull();
    expect(besideLast([vehicle, software], unknown, true)).toBeNull();
    expect(besideLast([software, unknown], unknown, false)).toBeNull();
    expect(besideLast([vehicle, software], software, false)).toBeNull();
    expect(besideLast([vehicle, software], unknown, false)).toEqual([
      vehicle,
      { ...unknown, inPlaceOf: 'sector' },
    ]);
  });
});
