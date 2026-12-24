import { describe, expect, it } from 'vitest';
import type { BookSheetChoice } from '@pb/contracts';
import type { BookFileReading, BookLists } from '@pb/validation';
import { readBookPaper } from './book.js';
import { paperOfPdf } from './paper.js';
import { HOUSES } from './test/houses.js';
import { left, page, pdfOf, right } from './test/papers.js';
import type { PaperPage } from './test/papers.js';

/*
 * A schedule of investments as what a fund holds (decision 0041, D41): a row for each company, at
 * the day of the paper, with what the fund has in it, since when, what it does and where it is.
 */

const listOf = (
  domain: string,
  ...labels: string[]
): [string, { code: string; label: string }[]] => [
  domain,
  labels.map((label) => ({
    code: `${domain}.${label.toLowerCase().replaceAll(' ', '_')}`,
    label,
  })),
];
const LISTS: BookLists = new Map([
  listOf('sector', 'Software', 'Healthcare', 'Industrials', 'Consumer', 'Business services'),
  listOf('geography', 'North America', 'Europe', 'Asia Pacific', 'Other'),
]);
const NAME = 'Example Q3 report';

async function read(
  pages: readonly PaperPage[],
  sheet?: Partial<BookSheetChoice>,
): Promise<BookFileReading> {
  const choices = sheet === undefined ? {} : { sheets: [{ sheet: NAME, use: true, ...sheet }] };
  const paper = paperOfPdf(await pdfOf(...pages));
  return readBookPaper({
    ...{ fileName: `${NAME}.pdf`, paper, choices },
    ...{ lists: LISTS, bookCurrency: 'USD' },
  });
}

const FIELDS = [
  ...['company', 'sector', 'geography', 'headOfficeCountry', 'firstInvested'],
  ...['cost', 'value', 'ownership'],
];
/** Each company on a line: sector, region, country, first investment, cost, value and the fund's share. */
const linesOf = ({ rows }: BookFileReading): string[] =>
  rows.map(({ values }) => FIELDS.map((key) => values[key] ?? '-').join(' | '));
/** What is the same for all of them. */
const sharedBy = ({ rows }: BookFileReading): string[] => [
  ...new Set(rows.map(({ values: v }) => [v.fund, v.asOf, v.currency].map(String).join(' | '))),
];
const said = (findings: BookFileReading['findings']): string[] =>
  findings.map(({ severity, message }) => `${severity}: ${message}`);
const saidOf = ({ sheets }: BookFileReading): string[] => said(sheets[0]?.findings ?? []);
const totalsOf = ({ sheets }: BookFileReading): string[] =>
  (sheets[0]?.totals ?? []).map(
    ({ page: on, label, field, stated, added, agrees }) =>
      `page ${String(on)}, ${label}, ${field}: ${stated} and ${added}, ${agrees ? 'agrees' : 'apart'}`,
  );
const needsOf = ({ sheets }: BookFileReading): string[] =>
  (sheets[0]?.needs ?? []).map(({ field, reason }) => `${field}: ${reason}`);

describe('a schedule of investments', () => {
  it('by sector and over two pages gives each company once, held against the total of all', async () => {
    const reading = await read(HOUSES.bySector());
    expect(reading.sheets[0]).toMatchObject({ kind: 'fund_holding', needs: [], rowCount: 5 });
    expect(sharedBy(reading)).toEqual(['Example Growth Partners III, L.P. | 2026-09-30 | USD']);
    expect(linesOf(reading)).toEqual([
      'Trial Cedar Dental, Inc. | sector.healthcare | geography.north_america | US | 2022-03-14 | 84500000.00 | 161200000.00 | -',
      'Trial Fern Clinics, LLC | sector.healthcare | geography.north_america | US | 2023-06-30 | 41250000.00 | 40100000.00 | -',
      'Trial Oak Software, Inc. | sector.software | geography.north_america | US | 2021-01-05 | 120000000.00 | 310750000.00 | -',
      'Trial Elm Systems GmbH | sector.software | geography.europe | DE | 2024-10-01 | 66300000.00 | 66300000.00 | -',
      'Trial Alder Data Limited | sector.software | geography.europe | GB | 2025-05-20 | 35000000.00 | 38500000.00 | -',
    ]);
    expect(totalsOf(reading)).toEqual([
      'page 2, Total Investments, cost: 347050000.00 and 347050000.00, agrees',
      'page 2, Total Investments, value: 616850000.00 and 616850000.00, agrees',
    ]);
    expect(saidOf(reading)).toEqual([
      'note: Schedule of investments: The 5 rows add up to the totals it prints: 347,050 of cost and 616,850 of value (in thousands).',
    ]);
    expect(reading.rows.flatMap(({ findings }) => findings)).toEqual([]);
  });

  it('gives each figure its page, its words and its place', async () => {
    const [, , , , last] = (await read(HOUSES.bySector())).rows;
    expect(last?.cells).toMatchObject({ company: 'page 2', cost: 'page 2', asOf: 'page 1' });
    expect(last?.words).toMatchObject({
      sector: 'Software',
      geography: expect.stringContaining('London, United Kingdom') as string,
      firstInvested: expect.stringContaining('May 20, 2025') as string,
      value: expect.stringContaining('38,500') as string,
    });
    expect(last?.places?.value).toMatchObject({ right: 480 });
  });

  it('across a wide page takes what is left for the value, and a month for its last day', async () => {
    const reading = await read(HOUSES.acrossThePage());
    expect(sharedBy(reading)).toEqual(['Example Harbor Growth Fund II, L.P. | 2026-09-30 | USD']);
    expect(linesOf(reading)).toEqual([
      'Trial Cedar Holdings | sector.healthcare | geography.north_america | US | 2022-03-31 | 61200000.00 | 94800000.00 | 0.62',
      'Trial Birch Foods | sector.consumer | geography.north_america | CA | 2023-06-30 | 55400000.00 | 71900000.00 | 0.485',
      'Trial Fir Logistics | sector.industrials | geography.europe | DE | 2024-11-30 | 30000000.00 | 28400000.00 | 1',
    ]);
    expect(saidOf(reading)).toEqual([
      'note: Schedule of investments: The 3 rows add up to the totals it prints: 146.6 of cost and 195.1 of value (in millions).',
      'note: First invested of Trial Cedar Holdings, Trial Birch Foods and Trial Fir Logistics is given by its month alone, and kept by the last day of it.',
    ]);
  });

  it('by security adds up the securities of each company, under the region they stand in', async () => {
    const reading = await read(HOUSES.bySecurity());
    expect(linesOf(reading)).toEqual([
      'Trial Pike Packaging, Inc. | - | geography.north_america | - | - | 55000000.00 | 73250000.00 | -',
      'Trial Quarry Tools, LLC | - | geography.north_america | - | - | 32500000.00 | 40400000.00 | -',
      'Trial Reed Foods Holdings S.\u00e0 r.l. | - | geography.europe | - | - | 21000000.00 | 24100000.00 | -',
    ]);
    expect(reading.rows.map(({ findings }) => said(findings))).toEqual([
      [
        'note: Its securities are added up: Class A common units and Senior subordinated note, 11.0%, due 2030.',
      ],
      [],
      [],
    ]);
    // Both lines are what the sum is checked against.
    expect(reading.rows[0]?.words?.cost).toMatch(/40,000,000.*; .*15,000,000/);
  });

  it('without a total is read, and waits for a person to say so', async () => {
    const reading = await read(HOUSES.withoutTotal());
    expect(sharedBy(reading)).toEqual([
      'Sample Lakeside Mid-Market Fund V SCSp | 2026-06-30 | EUR',
    ]);
    expect(linesOf(reading)).toEqual([
      'Trial Holm Marine AS | - | geography.europe | NO | 2021-02-15 | 24500000.00 | 51300000.00 | 0.71',
      'Trial Iris Optik GmbH | - | geography.europe | DE | 2022-07-01 | 18200000.00 | 22750000.00 | 0.55',
      'Trial Juniper B.V. | - | geography.europe | NL | 2023-11-30 | 31000000.00 | 31000000.00 | 0.84',
    ]);
    const why = 'The paper prints no total to hold it against.';
    const day = 'The paper names the time and not the day it ends: Jun 30, 2026 is its last.';
    expect(needsOf(reading)).toEqual([
      `asPrinted: Period end: ${day} Fund\u2019s cost and fund\u2019s value of Trial Holm Marine AS, Trial Iris Optik GmbH and Trial Juniper B.V.: ${why}`.replaceAll(
        '\u2019',
        "'",
      ),
    ]);
    expect(reading.rows.map(({ findings }) => said(findings))).toEqual(
      Array.from({ length: 3 }, () => [
        `error: Period end: ${day} Fund's cost and fund's value: ${why}`,
      ]),
    );
  });

  it('asks for a word our list does not have, once, and takes the figures of the later quarter', async () => {
    const reading = await read(HOUSES.twoQuarters());
    expect(linesOf(reading)).toEqual([
      'Trial Cove Pharma Services | sector.healthcare | - | - | 2020-02-11 | 90000000.00 | 201500000.00 | 0.583',
      'Trial Dune Aviation | sector.industrials | - | - | 2021-08-09 | 75400000.00 | 77900000.00 | 0.91',
      'Trial Echo Learning | - | - | - | 2022-12-01 | 52000000.00 | 64250000.00 | 0.45',
    ]);
    expect(needsOf(reading)).toEqual([
      expect.stringMatching(
        /^sector:education: 1 row says "Education" for the sector, and the list/,
      ),
    ]);
    const answer = (said: string): Promise<BookFileReading> =>
      read(HOUSES.twoQuarters(), { fixed: { 'sector:education': said } });
    const answered = await answer('Business services');
    expect(needsOf(answered)).toEqual([]);
    expect(answered.rows[2]?.values.sector).toBe('sector.business_services');
    expect(saidOf(await answer('none'))).toContain(
      'note: Sector of Trial Echo Learning is left out. "Education" is left empty, as you said.',
    );
  });

  it('of what was held and sold gives what is held, and names the others', async () => {
    const reading = await read(HOUSES.heldAndSold());
    expect(linesOf(reading)).toEqual([
      'Trial Kite Robotics | - | - | - | - | 45000000.00 | 102400000.00 | -',
      'Trial Lark Hospitality | - | - | - | - | 38500000.00 | 41200000.00 | -',
    ]);
    expect(saidOf(reading)).toEqual([
      'note: Trial Moss Chemicals is listed as sold, so it is not among what the fund holds.',
      'note: Schedule of investments: The 3 rows add up to the totals it prints: 108.5 of cost and 143.6 of value (in millions).',
      'note: First invested of Trial Kite Robotics and Trial Lark Hospitality is left out. It names no month.',
    ]);
  });
});

/** A report on one page: its head, then lists of rows whose cells are parted by "|". */
const report = (head: readonly string[], ...lists: (readonly string[])[]): PaperPage[] => [
  page(
    (p) => {
      for (const line of head) p.text(line);
      const stops = [left(54), left(230), right(400), right(480), right(550)];
      for (const [title = '', ...lines] of lists) {
        p.skip(12);
        p.text(title, { x: 54 });
        for (const line of lines)
          p.rowAt(
            stops,
            line.split('|').map((cell) => (cell === '' ? null : cell)),
          );
      }
    },
    { size: 9 },
  ),
];
const HEAD = [
  'Example Harbor Growth Fund II, L.P.',
  'Quarterly Report as of September 30, 2026',
  '($ in thousands)',
];
const HEADS = 'Company|Location|Cost|Fair Value|Ownership';

describe('what is open about a schedule', () => {
  const off = report(HEAD, [
    'Schedule of Investments',
    HEADS,
    'Healthcare',
    'Trial Cedar Dental, Inc.|Austin, TX|10,000|15,000|60%',
    'Trial Cedar Dental Supply, Inc.|Austin, TX|20,000|21,000|55%',
    'Total Healthcare||30,000|36,000|',
    'Software',
    'Trial Oak Software, Inc.|Boston, MA|40,000|90,000|51%',
    'Trial Elm Systems, Inc.|Denver, CO|5,000|6,000|80%',
    'Total Software||45,000|97,000|',
    'Total Investments||75,000|133,000|',
  ]);

  it('is the group that does not add up, by how much, and none of the others', async () => {
    const reading = await read(off);
    const miss =
      '"Total Software" on page 1 does not add up: the 2 rows over it come to 45,000 of cost, as the 45,000 it says, and to 96,000 of value, 1,000 less than the 97,000 it says (in thousands).';
    expect(totalsOf(reading)).toEqual([
      'page 1, Total Healthcare, cost: 30000000.00 and 30000000.00, agrees',
      'page 1, Total Healthcare, value: 36000000.00 and 36000000.00, agrees',
      'page 1, Total Software, cost: 45000000.00 and 45000000.00, agrees',
      'page 1, Total Software, value: 97000000.00 and 96000000.00, apart',
    ]);
    // Names that begin alike are two companies.
    expect(reading.rows.map(({ values, findings }) => [values.company, ...said(findings)])).toEqual(
      [
        ['Trial Cedar Dental, Inc.'],
        ['Trial Cedar Dental Supply, Inc.'],
        ['Trial Oak Software, Inc.', `error: Fund's cost and fund's value: ${miss}`],
        ['Trial Elm Systems, Inc.', `error: Fund's cost and fund's value: ${miss}`],
      ],
    );
    expect(saidOf(reading)).toContain(`warning: Schedule of investments: ${miss}`);
  });

  it('is taken as printed or left out at the word of a person', async () => {
    const taken = await read(off, { fixed: { asPrinted: 'yes' } });
    expect(taken.sheets[0]?.needs).toEqual([]);
    expect(taken.rows.flatMap(({ findings }) => findings)).toEqual([]);
    expect(saidOf(taken)).toContainEqual(
      "warning: Taken as printed at your word: fund's cost and fund's value of Trial Oak Software, Inc. and Trial Elm Systems, Inc.",
    );
    const without = await read(off, { fixed: { asPrinted: 'no' } });
    expect(linesOf(without)).toEqual([
      'Trial Cedar Dental, Inc. | sector.healthcare | geography.north_america | US | - | 10000000.00 | 15000000.00 | 0.6',
      'Trial Cedar Dental Supply, Inc. | sector.healthcare | geography.north_america | US | - | 20000000.00 | 21000000.00 | 0.55',
      'Trial Oak Software, Inc. | sector.software | geography.north_america | US | - | - | - | 0.51',
      'Trial Elm Systems, Inc. | sector.software | geography.north_america | US | - | - | - | 0.8',
    ]);
  });

  it('is the day of its figures where the paper names none', async () => {
    const [fund = ''] = HEAD;
    const undated = report(
      [fund, 'Quarterly Report', '($ in thousands)'],
      [
        ...[
          'Schedule of Investments',
          HEADS,
          'Trial Oak Software, Inc.|Oslo, Norway|40,000|90,000|',
        ],
        ...['Trial Elm Systems, Inc.|Denver, CO|5,000|6,000|', 'Total||45,000|96,000|'],
      ],
    );
    const reading = await read(undated);
    expect(needsOf(reading)).toEqual(['asOf: The paper does not say which day its period ends.']);
    expect(reading.rows.map(({ values }) => values.asOf ?? null)).toEqual([null, null]);
    const given = await read(undated, { fixed: { asOf: '30 Sep 2026' } });
    expect(needsOf(given)).toEqual([]);
    expect(sharedBy(given)).toEqual(['Example Harbor Growth Fund II, L.P. | 2026-09-30 | USD']);
  });

  it('is no day and no currency for a list of names', async () => {
    const list = [
      'Portfolio companies',
      'Company|Cost|Fair Value',
      'Trial Oak Software, Inc.|40|90',
    ];
    const reading = await read(report(HEAD, [...list, 'Trial Elm Systems, Inc.|5|6']), {
      fixed: { asPrinted: 'no' },
    });
    expect(reading.rows.map(({ values }) => Object.keys(values))).toEqual([
      ['fund', 'company'],
      ['fund', 'company'],
    ]);
    expect(needsOf(reading)).toEqual([]);
    expect(saidOf(reading).at(0)).toMatch(/^note: Left out at your word: fund's cost and fund's/);
  });

  it('is a place that is a state and a country, which is asked about', async () => {
    const list = [
      ...['Schedule of Investments', HEADS],
      'Trial Oak Software, Inc.|Georgia|40,000|90,000|51%',
      'Trial Elm Systems, Inc.|Atlanta, Georgia|5,000|6,000|80%',
      'Total||45,000|96,000|',
    ];
    const reading = await read(report(HEAD, list));
    expect(reading.rows.map(({ values }) => values.headOfficeCountry ?? null)).toEqual([
      null,
      'US',
    ]);
    expect(needsOf(reading)).toEqual([expect.stringMatching(/^geography:georgia: /)]);
  });
});
