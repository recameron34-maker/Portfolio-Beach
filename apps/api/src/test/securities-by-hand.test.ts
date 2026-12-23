import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { D } from '@pb/calc';
import { bookFile, capitalStructure, companyClasses, positionSecurities } from '@pb/contracts';
import type { CapitalStructure, PositionSecurities } from '@pb/contracts';
import { writeStyledWorkbook } from '@pb/xlsx';
import type { StyledCell } from '@pb/xlsx';
import { problemsOf } from './book-kit.js';
import { startHarness } from './harness.js';
import type { Harness } from './harness.js';

/*
 * Capital tables worked out on paper first (docs/08 rules 15.1 to 15.8; decision 0041, D21), each
 * typed into the entry workbook as a person fills it, taken in, approved, and sold at several
 * values. What a class is paid is held against the paper, never against the library's own answer.
 * Every company, holder and figure is made up.
 */

let h: Harness;
const WHO = 'ops.one';
const VEHICLE = 'Sample Beach Co-Invest I';
const ON = '2025-06-30';

const COMPANIES = {
  /** A senior preferred that does not participate, beside the common. */
  senior: 'Trial Cedar Holdings',
  /** A preferred that takes its preference and shares in the rest, up to three times in all. */
  capped: 'Trial Birch Clinics',
  /** Two preferred classes paid side by side. */
  equal: 'Trial Fern Logistics',
  /** The same two, the second paid first. */
  ranked: 'Trial Maple Software',
  /** A preferred at 2:1 whose dividend is added to what it is owed, and options over the common. */
  accruing: 'Trial Rowan Foods',
  /** A preferred that pays its dividend in more of its shares, counted again after two years. */
  inShares: 'Trial Aspen Tools',
  /** A preferred that shares in the rest up to three times its price, and can never be converted. */
  shares: 'Trial Linden Works',
} as const;
type Company = keyof typeof COMPANIES;

type Row = Readonly<Record<string, string | number | undefined>>;
const PREFERRED: Row = {
  Type: 'Preferred',
  'Rank in a sale': 1,
  'Liquidation preference': 1,
  'Preference on': 'Issue price',
  Participation: 'Non-participating',
  'Dividend or interest rate': 0,
  Convertible: 'Yes',
  'Conversion ratio': 1,
};
const COMMON: Row = { Class: 'Common', Type: 'Common' };

const CLASSES: Readonly<Record<Company, readonly Row[]>> = {
  senior: [
    {
      ...PREFERRED,
      Class: 'Series A Preferred',
      'Shares held': 500_000,
      Cost: 5_000_000,
      'Issue price': 10,
      'Shares outstanding': 1_000_000,
    },
    { ...COMMON, 'Shares outstanding': 4_000_000 },
  ],
  capped: [
    {
      ...PREFERRED,
      Class: 'Series B Preferred',
      'Shares held': 250_000,
      Cost: 5_000_000,
      'Issue price': 20,
      Participation: 'Capped participation',
      'Participation cap': 3,
      'What the cap counts': 'Cap on the total',
      'Shares outstanding': 500_000,
    },
    { ...COMMON, 'Shares outstanding': 1_500_000 },
  ],
  equal: [
    {
      ...PREFERRED,
      Class: 'Series A Preferred',
      'Shares held': 100_000,
      Cost: 1_000_000,
      'Issue price': 10,
      'Shares outstanding': 1_000_000,
    },
    {
      ...PREFERRED,
      Class: 'Series B Preferred',
      'Shares held': 100_000,
      Cost: 2_000_000,
      'Issue price': 20,
      'Liquidation preference': 2,
      'Shares outstanding': 500_000,
    },
    { ...COMMON, 'Shares outstanding': 2_000_000 },
  ],
  ranked: [],
  accruing: [
    {
      ...PREFERRED,
      Class: 'Series C Preferred',
      'Terms from': '2023-06-30',
      'Shares held': 40_000,
      Cost: 600_000,
      'Issue price': 15,
      'Dividend or interest rate': 0.08,
      Cumulative: 'Yes',
      'Dividend form': 'Accrues to the preference',
      Compounding: 'Quarterly',
      'Day count': 'Actual/365',
      'Accrues from': '2023-06-30',
      'First compounding date': '2023-09-30',
      'Conversion ratio': 2,
      'Accrued on conversion': 'Given up on conversion',
      'Shares outstanding': 400_000,
    },
    { ...COMMON, 'Terms from': '2023-06-30', 'Shares outstanding': 1_000_000 },
    {
      Class: 'Options',
      Type: 'Option',
      'Terms from': '2023-06-30',
      'Exercise price': 5,
      'Shares outstanding': 200_000,
    },
  ],
  inShares: [
    {
      ...PREFERRED,
      Class: 'Series P Preferred',
      'Terms from': '2023-06-30',
      'Shares held': 5_000,
      Cost: 5_000_000,
      'Issue price': 1_000,
      'Preference on': 'Issue price and accrued dividends',
      'Dividend or interest rate': 0.08,
      Cumulative: 'Yes',
      'Dividend form': 'Paid in shares',
      Compounding: 'Quarterly',
      'Day count': 'Actual/365',
      'Accrues from': '2023-06-30',
      'First compounding date': '2023-09-30',
      Convertible: 'No',
      'Conversion ratio': undefined,
      'Shares outstanding': 100_000,
    },
    {
      Class: 'Series P Preferred',
      Type: 'Preferred',
      'Terms from': ON,
      'Shares held': 5_858,
      Cost: 5_000_000,
      'Shares outstanding': 117_166,
    },
    { ...COMMON, 'Terms from': '2023-06-30', 'Shares outstanding': 1_000_000 },
  ],
  shares: [
    {
      ...PREFERRED,
      Class: 'Series D Preferred',
      'Shares held': 500_000,
      Cost: 5_000_000,
      'Issue price': 10,
      Participation: 'Capped participation',
      'Participation cap': 3,
      'What the cap counts': 'Cap on the total',
      Convertible: 'No',
      'Conversion ratio': 1,
      'Shares outstanding': 1_000_000,
    },
    { ...COMMON, 'Shares outstanding': 4_000_000 },
  ],
};
const seniorFirst = CLASSES.equal.map((row) =>
  row.Class === 'Series A Preferred' ? { ...row, 'Rank in a sale': 2 } : row,
);

/** A cell as Excel holds it: a number is a number, a rate one that is shown as a percentage. */
function cellOf(value: string | number | undefined, heading = ''): StyledCell {
  if (value === undefined) return { t: 'empty' };
  if (typeof value === 'string') return { t: 'text', v: value };
  return { t: 'number', v: String(value), style: heading.includes('rate') ? 'percent' : 'money' };
}
const sheetOf = (name: string, rows: readonly Row[]) => {
  const headings = [...new Set(rows.flatMap((row) => Object.keys(row)))];
  return {
    name,
    rows: [
      [cellOf('Made up for a test.')],
      headings.map((heading) => cellOf(heading)),
      ...rows.map((row) => headings.map((heading) => cellOf(row[heading], heading))),
    ],
  };
};

const ids = new Map<Company, string>();
const get = async (path: string): Promise<unknown> =>
  (await h.http().get(`/api/v1/${path}`).set('authorization', h.as(WHO)).expect(200))
    .body as unknown;
const securitiesOf = async (company: Company): Promise<PositionSecurities> =>
  positionSecurities.parse(await get(`investments/${ids.get(company)}/securities?asOf=${ON}`));
const soldAt = async (company: Company, value: string): Promise<CapitalStructure> =>
  capitalStructure.parse(
    await get(`investments/${ids.get(company)}/capital-structure?asOf=${ON}&value=${value}`),
  );

beforeAll(async () => {
  h = await startHarness({ emptyBook: true });
  const companies = Object.entries(COMPANIES) as [Company, string][];
  const sheets = [
    sheetOf('Vehicles', [{ Vehicle: VEHICLE, Type: 'Co-invest fund' }]),
    sheetOf(
      'Holdings',
      companies.map(([, company], n) => ({
        'Investment number': `BH-00${n + 1}`,
        Company: company,
        Vehicle: VEHICLE,
        Sponsor: 'Placeholder Capital',
        'Deal type': 'Co-investment (equity)',
        'Investment date': '2023-06-30',
        'As of': ON,
        Cost: 5_000_000,
      })),
    ),
    sheetOf(
      'Securities',
      companies.flatMap(([key, company], n) =>
        (key === 'ranked' ? seniorFirst : CLASSES[key]).map((row) => ({
          'Investment number': `BH-00${n + 1}`,
          Company: company,
          Vehicle: VEHICLE,
          ...row,
        })),
      ),
    ),
  ];
  const post = (path: string, body: object) =>
    h
      .http()
      .post(`/api/v1/${path}`)
      .set('authorization', h.as(WHO))
      .set('idempotency-key', randomUUID())
      .send(body);
  const staged = bookFile.parse(
    (
      await post('book/files', {
        fileName: 'capital-tables.xlsx',
        contentBase64: Buffer.from(writeStyledWorkbook({ sheets })).toString('base64'),
      }).expect(201)
    ).body,
  );
  expect(problemsOf(staged.rows)).toEqual([]);
  const warned = staged.rows.flatMap((row) =>
    row.findings.filter((f) => f.severity === 'warning').map((f) => `${row.row}: ${f.message}`),
  );
  expect(warned).toEqual([]);
  await post(`book/files/${staged.id}/commands`, { command: 'approve' }).expect(200);
  const found = await h.runtime.db.query<{ id: string; name: string }>(
    `select i.id, c.name from core.investment i join core.portfolio_company c on c.id = i.portfolio_company_id`,
  );
  for (const [key, company] of companies)
    ids.set(key, found.find(({ name }) => name === company)?.id ?? '');
  for (const [key] of companies) {
    const { classes } = await securitiesOf(key);
    const answer = await post(`investments/${ids.get(key)}/securities/class-list`, {
      complete: true,
      classIds: classes.map(({ classId }) => classId),
    }).expect(200);
    expect(companyClasses.parse(answer.body)).toMatchObject({ complete: true, withoutCount: [] });
  }
}, 180_000);
afterAll(() => h.close());

/** What each class is paid in all, what one of it is paid, and what we receive, to the cent. */
async function paidAt(company: Company, value: string) {
  const { classes } = await securitiesOf(company);
  const { sale, reason } = await soldAt(company, value);
  expect(reason).toBeNull();
  const name = (id: string): string => classes.find((c) => c.classId === id)?.shortName ?? id;
  const { waterfall, multiple } = sale;
  return {
    paid: Object.fromEntries(
      (waterfall?.classes ?? []).map((c) => [name(c.classId), D(c.payout).toFixed(2)]),
    ),
    each: Object.fromEntries(
      (waterfall?.classes ?? []).map((c) => [name(c.classId), D(c.perUnit).toFixed(4)]),
    ),
    ours: D(waterfall?.ourPayout ?? '-1').toFixed(2),
    multiple: multiple === null ? null : D(multiple).toFixed(4),
  };
}

describe('a preferred that shares in the rest up to a cap and can never be converted', () => {
  /*
   * 1,000,000 Series D at $10.00, once, then beside 4,000,000 common as one share each up to $30.00
   * in all; ours 500,000 for $5.0M. After its 10M each of the five million takes (V - 10M) / 5M, and
   * the cap leaves $20.00 of that: reached at 110M. Converted, a share would be worth $40.00 at 200M.
   */
  it.each([
    ['30000000', '14000000.00', '16000000.00', '7000000.00', '1.4000'],
    ['110000000', '30000000.00', '80000000.00', '15000000.00', '3.0000'],
    ['200000000', '30000000.00', '170000000.00', '15000000.00', '3.0000'],
  ])('sold for %s', async (value, preferred, common, ours, multiple) => {
    expect(await paidAt('shares', value)).toMatchObject({
      paid: { 'Series D Preferred': preferred, Common: common },
      ours,
      multiple,
    });
  });
});

describe('a senior preferred that does not participate, beside the common', () => {
  /*
   * 1,000,000 Series A at $10.00, once, 1:1; 4,000,000 common; ours 500,000 Series A for $5.0M.
   * It is owed 10M. Converted it is one share in five million, so it converts above 10M / (1/5) = 50M.
   */
  it.each([
    ['8000000', '8000000.00', '0.00', '4000000.00', '0.8000'],
    ['30000000', '10000000.00', '20000000.00', '5000000.00', '1.0000'],
    ['50000000', '10000000.00', '40000000.00', '5000000.00', '1.0000'],
    ['100000000', '20000000.00', '80000000.00', '10000000.00', '2.0000'],
  ])('sold for %s', async (value, preferred, common, ours, multiple) => {
    expect(await paidAt('senior', value)).toMatchObject({
      paid: { 'Series A Preferred': preferred, Common: common },
      ours,
      multiple,
    });
  });

  it('says where the split changes: at nothing, once the preference is whole, and where it converts', async () => {
    const { curve } = await soldAt('senior', '100000000');
    const changes = curve.points
      .filter(({ changes: at }) => at.some(({ code }) => code !== 'end'))
      .map(({ value, changes: at }) => [D(value).toFixed(2), at.map(({ code }) => code).join()]);
    expect(changes).toEqual([
      ['0.00', 'start'],
      ['10000000.00', 'rank_whole,residual_starts'],
      ['50000000.00', 'converts_above'],
    ]);
  });
});

describe('a preferred that shares in the rest up to three times its price in all', () => {
  /*
   * 500,000 Series B at $20.00, once, then as common up to $60.00 in all, 1:1; 1,500,000 common;
   * ours 250,000 for $5.0M. After its 10M a share of the two million takes (V - 10M) / 2M. The cap
   * leaves $40.00 of that: reached at 90M. It converts where a share of common is worth over $60.00:
   * at 10M + 20M for the class and 1.5M x $60.00, 120M.
   */
  it.each([
    ['25000000', '13750000.00', '11250000.00', '6875000.00', '1.3750'],
    ['90000000', '30000000.00', '60000000.00', '15000000.00', '3.0000'],
    ['100000000', '30000000.00', '70000000.00', '15000000.00', '3.0000'],
    ['120000000', '30000000.00', '90000000.00', '15000000.00', '3.0000'],
    ['160000000', '40000000.00', '120000000.00', '20000000.00', '4.0000'],
  ])('sold for %s', async (value, preferred, common, ours, multiple) => {
    expect(await paidAt('capped', value)).toMatchObject({
      paid: { 'Series B Preferred': preferred, Common: common },
      ours,
      multiple,
    });
  });
});

describe('two preferred classes with not enough for both', () => {
  /*
   * Series A 1,000,000 at $10.00 once is owed 10M; Series B 500,000 at $20.00 twice is owed 20M;
   * ours 100,000 of each for $3.0M. Sold for 12M: side by side each takes 12M / 30M of what it is
   * owed; with Series B first it takes all of it.
   */
  it('of equal rank share it by what each is owed', async () => {
    expect(await paidAt('equal', '12000000')).toEqual({
      paid: {
        'Series A Preferred': '4000000.00',
        'Series B Preferred': '8000000.00',
        Common: '0.00',
      },
      each: { 'Series A Preferred': '4.0000', 'Series B Preferred': '16.0000', Common: '0.0000' },
      ours: '2000000.00',
      multiple: '0.6667',
    });
  });

  it('of rank one and two: the first is paid before the second, and never the other way round', async () => {
    expect(await paidAt('ranked', '12000000')).toEqual({
      paid: { 'Series A Preferred': '0.00', 'Series B Preferred': '12000000.00', Common: '0.00' },
      each: { 'Series A Preferred': '0.0000', 'Series B Preferred': '24.0000', Common: '0.0000' },
      ours: '2400000.00',
      multiple: '0.8000',
    });
    expect(await paidAt('ranked', '25000000')).toMatchObject({
      paid: {
        'Series A Preferred': '5000000.00',
        'Series B Preferred': '20000000.00',
        Common: '0.00',
      },
      ours: '4500000.00',
    });
  });
});

describe('a preferred at 2:1 whose dividend is added to what it is owed, with options over the common', () => {
  /*
   * 400,000 Series C at $15.00, once, 8% a year added each quarter: 2% for each of eight whole
   * quarters, 15 x 1.02^8 = 17.574890715 a share and 7,029,956.29 in all. Each converts into two
   * common; what has accrued is given up then. 1,000,000 common, 200,000 options at $5.00. Ours
   * 40,000 for $0.6M. It converts where two shares of common are worth more than it is owed.
   */
  const OWED = '17.574890715';

  it('is owed what eight quarters add, and converts into two', async () => {
    const { classes } = await securitiesOf('accruing');
    const series = classes.find((c) => c.shortName === 'Series C Preferred');
    expect(series?.preference?.perShare).toBe(OWED);
    expect(series?.conversion).toMatchObject({ stated: '2:1', words: '2:1', reason: null });
  });

  it('takes all there is first, and leaves the options nothing while a share is worth less than they cost', async () => {
    expect((await paidAt('accruing', '5000000')).paid).toEqual({
      'Series C Preferred': '5000000.00',
      Common: '0.00',
      Options: '0.00',
    });
    expect((await paidAt('accruing', '12000000')).paid).toEqual({
      'Series C Preferred': '7029956.29',
      Common: '4970043.71',
      Options: '0.00',
    });
  });

  it('shares the rest with the options once a share is worth more than they cost', async () => {
    // (15,000,000 - 7,029,956.286 + 200,000 x 5) / 1,200,000 = 7.475036428 a share.
    expect(await paidAt('accruing', '15000000')).toMatchObject({
      paid: {
        'Series C Preferred': '7029956.29',
        Common: '7475036.43',
        Options: '495007.29',
      },
      each: { Common: '7.4750', Options: '2.4750' },
    });
  });

  it('converts where two shares of common are worth more than what it is owed', async () => {
    // (40M + 1M) over 800,000 + 1,000,000 + 200,000 shares: $20.50, so $41.00 for one of Series C.
    expect(await paidAt('accruing', '40000000')).toEqual({
      paid: { 'Series C Preferred': '16400000.00', Common: '20500000.00', Options: '3100000.00' },
      each: { 'Series C Preferred': '41.0000', Common: '20.5000', Options: '15.5000' },
      ours: '1640000.00',
      multiple: '2.7333',
    });
  });
});

describe('a preferred that pays its dividend in more of its shares, counted again after two years', () => {
  /*
   * 100,000 Series P at $1,000.00, once with what has accrued, 8% a year, 2% a quarter paid in
   * shares: 100,000 x 1.02^8 = 117,166 after eight quarters, and our 5,000 are 5,858 at the same
   * cost, $5.0M. On the day of that count nothing is owed beside them: 117,166 x $1,000.00.
   */
  it('is paid for the shares there are, and nothing again for the dividend that is among them', async () => {
    expect(await paidAt('inShares', '200000000')).toEqual({
      paid: { 'Series P Preferred': '117166000.00', Common: '82834000.00' },
      each: { 'Series P Preferred': '1000.0000', Common: '82.8340' },
      ours: '5858000.00',
      multiple: '1.1716',
    });
    const { classes, movements } = await securitiesOf('inShares');
    const [series] = classes.filter(({ shortName }) => shortName === 'Series P Preferred');
    expect(series).toMatchObject({
      count: { outstanding: '117166', countedOn: ON },
      preference: { perShare: '1000', accrued: '0', reason: null },
    });
    expect(D(series?.ourPart ?? '0').toFixed(6)).toBe('0.049997');
    const came = movements.map(({ movementKind, shares }) => [movementKind, D(shares).toFixed()]);
    expect(came).toEqual([
      ['movement_kind.purchase', '5000'],
      ['movement_kind.pik_shares', '858'],
    ]);
  });
});
