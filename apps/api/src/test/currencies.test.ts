import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { z } from 'zod';
import {
  analyticsSummary,
  auditPage,
  bookReading,
  clientList,
  commitmentList,
  investmentDetail,
  investmentPage,
  missingData,
  pacingView,
  sponsorDetail,
  sponsorPage,
  valuationDetail,
  valuationPage,
  valueCreation,
  vehicleDetail,
  vehicleList,
  weeklyFileDetail,
  weeklyImportResult,
  weeklyReport,
} from '@pb/contracts';
import type {
  AnalyticsSummary,
  ClientList,
  CommitmentList,
  InvestmentDetail,
  InvestmentSummary,
  MissingItem,
  SponsorDetail,
  ValuationRow,
  VehicleDetail,
  WeeklyReport,
} from '@pb/contracts';
import { WEEKLY_COLUMNS } from '@pb/validation';
import { isNamed, KEEPS_AMOUNTS } from '../audit/records.js';
import { bookFileReader } from '../book/file-reader.js';
import { valuationLockHash } from '../common/lock.js';
import { bookAs, problemsOf, rowsReader, takeAndApprove } from './book-kit.js';
import type { BookAs, GivenRow } from './book-kit.js';
import {
  ALDER,
  BACK,
  DOLLARS,
  DUNE_FUND,
  EUROS,
  FUNDS,
  HEATH,
  OAK,
  PAID,
  PENSION,
  TEACHERS,
  VALUED,
  currencyBook,
  flowOf,
  markOf,
  rate,
  recordsInAnotherCurrency,
} from './currency-book.js';
import { rowsOf, takeEverything, workbookOf, workedOutIn } from './everything-kit.js';
import { startHarness } from './harness.js';
import type { Harness } from './harness.js';

/*
 * What each page says of a book in three currencies (docs/08 section 19, decision 0041 D26), held
 * against figures worked out by hand: before any exchange rate is on record, once the rates that
 * are asked for are filled in and loaded, on the days around a rate, for a position whose totals
 * have no days, and when one payment comes without its rate. The tests stand in the order of the
 * loads: each goes on from the book the one before it left.
 */

const AS_OF = '2025-06-30';

let h: Harness;
let ops: BookAs;

beforeAll(async () => {
  h = await startHarness({
    emptyBook: true,
    // The book is handed in as rows; a workbook is read as the app reads it.
    bookReader: {
      read: (file) =>
        (file.bytes[0] === 'P'.charCodeAt(0) ? bookFileReader : rowsReader).read(file),
    },
  });
  ops = bookAs(h, 'ops.one');
  await takeAndApprove(ops, currencyBook);
});
afterAll(async () => {
  await h.close();
});

/* ---- What a page reads ---- */

const read = async <S extends z.ZodType>(
  contract: S,
  path: string,
  asOf: string | null = AS_OF,
): Promise<z.infer<S>> =>
  contract.parse(
    (
      await h
        .http()
        .get(`/api/v1${path}${asOf === null ? '' : `?asOf=${asOf}`}`)
        .set('authorization', h.as('ops.one'))
        .expect(200)
    ).body,
  );
const listed = async (asOf?: string): Promise<Map<string, InvestmentSummary>> =>
  new Map(
    (await read(investmentPage, '/investments', asOf)).items.map((row) => [row.companyName, row]),
  );
const rowOf = async (company: string, asOf?: string): Promise<InvestmentSummary> => {
  const row = (await listed(asOf)).get(company);
  if (row === undefined) throw new Error(`${company} is not in the list`);
  return row;
};
const pageOf = async (company: string, asOf?: string): Promise<InvestmentDetail> =>
  read(investmentDetail, `/investments/${(await rowOf(company)).id}`, asOf);
const vehicleOf = async (name: string, asOf?: string): Promise<VehicleDetail> => {
  const { items } = await read(vehicleList, '/vehicles', null);
  return read(vehicleDetail, `/vehicles/${items.find((v) => v.name === name)!.id}`, asOf);
};
const sponsorOf = async (name: string): Promise<SponsorDetail> => {
  const { items } = await read(sponsorPage, '/sponsors?limit=50', null);
  return read(sponsorDetail, `/sponsors/${items.find((s) => s.name === name)!.id}`);
};
const summary = (asOf?: string): Promise<AnalyticsSummary> =>
  read(analyticsSummary, '/analytics/summary', asOf);
const commitments = (): Promise<CommitmentList> => read(commitmentList, '/commitments');
const clients = (): Promise<ClientList> => read(clientList, '/clients');
const clientOf = async (name: string): Promise<ClientList['items'][number]> =>
  (await clients()).items.find((client) => client.name === name)!;
const weekly = (): Promise<WeeklyReport> => read(weeklyReport, '/reports/weekly');
/** The named columns of a sheet of "Everything", row by row. */
const inTheFile = async (sheet: string, ...columns: string[]): Promise<(string | null)[][]> =>
  rowsOf(await takeEverything(h, 'ops.one', AS_OF), sheet).map((row) =>
    columns.map((column) => row[column] ?? null),
  );
const ratesAskedFor = async (): Promise<MissingItem[]> =>
  (await read(missingData, '/data/missing')).gaps
    .filter(({ need }) => need === 'exchange_rate')
    .flatMap(({ items }) => items);

/* ---- Figures by hand ---- */

type Paid = readonly [day: string, amount: number];
const DAY = 86_400_000;
/** The yearly return of dated payments, found by halving: no code of the calculation library. */
const returnByHand = (paid: readonly Paid[]): number => {
  const first = Math.min(...paid.map(([day]) => Date.parse(day)));
  const worth = (at: number): number =>
    paid.reduce(
      (sum, [day, amount]) => sum + amount / (1 + at) ** ((Date.parse(day) - first) / DAY / 365),
      0,
    );
  let [low, high] = [-0.99, 10];
  for (let i = 0; i < 200; i += 1) {
    const middle = (low + high) / 2;
    if (worth(middle) > 0 === worth(low) > 0) low = middle;
    else high = middle;
  }
  return low;
};
const expectReturn = (said: string | null, paid: readonly Paid[]): void => {
  expect(said).not.toBeNull();
  expect(Number(said)).toBeCloseTo(returnByHand(paid), 8);
};

/** Every payment and value in US dollars: ten million euros at 1.20, and so on. */
const DOLLARS_OF: Record<string, readonly Paid[]> = {
  [ALDER]: [
    [PAID, -12_000_000],
    [BACK, 2_100_000],
    [VALUED, 13_200_000],
  ],
  [OAK]: [
    [PAID, -5_000_000],
    [VALUED, 6_000_000],
  ],
  [HEATH]: [
    [PAID, -5_600_000],
    [VALUED, 6_350_000],
  ],
  [DUNE_FUND]: [
    ['2024-03-28', -12_960_000],
    ['2024-12-31', 13_000_000],
  ],
};
const of = (...companies: string[]): Paid[] => companies.flatMap((name) => DOLLARS_OF[name] ?? []);

const figuresOf = ({
  invested,
  distributions,
  nav,
  grossMoic,
}: Pick<InvestmentSummary, 'invested' | 'distributions' | 'nav' | 'grossMoic'>): (
  string | null
)[] => [invested, distributions, nav, grossMoic];
/** What a pool of nothing but rates that are missing says of them. */
const WAITS = { irrFlag: 'rate_missing' } as const;
const CO_INVESTMENTS = 'Example Tide Partners';

describe('before any exchange rate is on record', () => {
  it('shows a position in its own currency, and leaves open what a list says of it in US dollars', async () => {
    const list = await listed();
    expect(figuresOf(list.get(OAK)!)).toEqual(['5000000', '0', '6000000', '1.2']);
    expect(list.get(OAK)).not.toHaveProperty('converted');
    expect(list.get(ALDER)).toMatchObject({
      invested: null,
      distributions: null,
      nav: null,
      navDate: null,
      reported: null,
      grossMoic: null,
      grossIrr: null,
      ...WAITS,
      converted: {
        from: 'EUR',
        open: ['paid_in', 'received', 'value', 'irr'],
        ratesMissing: [{ currency: 'EUR', days: [PAID, BACK, VALUED] }],
      },
    });
    expect(list.get(HEATH)).toMatchObject({
      nav: null,
      converted: {
        from: 'GBP',
        open: ['paid_in', 'value', 'irr'],
        ratesMissing: [{ currency: 'GBP', days: [PAID, VALUED] }],
      },
    });

    const page = await pageOf(ALDER);
    expect(page.currency).toBe('EUR');
    expect(figuresOf(page)).toEqual(['10000000', '2000000', '12000000', '1.4']);
    expectReturn(page.grossIrr, [
      [PAID, -10_000_000],
      [BACK, 2_000_000],
      [VALUED, 12_000_000],
    ]);
    expect(page.inBookCurrency).toMatchObject({ currency: 'USD', nav: null, valueAt: [] });
  });

  it('gives the totals of a vehicle in its own currency, and none that would add two', async () => {
    const euros = await vehicleOf(EUROS);
    expect(euros.currency).toBe('EUR');
    expect(figuresOf(euros.metrics)).toEqual(['10000000', '2000000', '12000000', '1.4']);
    expect(euros.metrics.coverage).toBeNull();
    // A position in pounds beside one in dollars: the vehicle has no total, the one in dollars has.
    const { metrics } = await vehicleOf(DOLLARS);
    expect(figuresOf(metrics)).toEqual([null, null, null, null]);
    expect(metrics.coverage).toMatchObject({
      withoutValue: 0,
      withoutPayments: 0,
      withoutRate: 1,
      ratesMissing: [{ currency: 'GBP', days: [PAID, VALUED] }],
      multiplesOver: { count: 1, invested: '5000000', nav: '6000000' },
    });
    const { totals } = await summary();
    expect(figuresOf(totals)).toEqual([null, null, null, null]);
    expect(totals).toMatchObject({
      count: 4,
      ...WAITS,
      coverage: {
        withoutRate: 3,
        ratesMissing: [
          { currency: 'EUR', days: [PAID, BACK, VALUED, '2024-03-28', '2024-12-31'] },
          { currency: 'GBP', days: [PAID, VALUED] },
        ],
      },
    });
  });

  it('asks once for each rate that a figure waits for, with its day and what it is for', async () => {
    const asked = await ratesAskedFor();
    expect(asked.map(({ name, vehicleName, why }) => `${name} | ${vehicleName} | ${why}`)).toEqual([
      // Those that hold back the most come first, as in every list of what is missing.
      `EUR on Dec 31, 2023 | ${EUROS} | For the value of FX-001 and the NAV by quarter of FX-001.`,
      `EUR on Dec 31, 2024 | ${FUNDS} | For the value of INV-0001 and the NAV by quarter of INV-0001.`,
      `GBP on Dec 31, 2023 | ${DOLLARS} | For the value of FX-003 and the NAV by quarter of FX-003.`,
      `EUR on Mar 15, 2021 | ${EUROS} | For a payment of FX-001.`,
      `EUR on Jun 30, 2022 | ${EUROS} | For a payment of FX-001.`,
      `EUR on Mar 28, 2024 | ${FUNDS} | For a payment of INV-0001.`,
      `GBP on Mar 15, 2021 | ${DOLLARS} | For a payment of FX-003.`,
      // What the fund and two clients are for waits for one rate, and is one line.
      `EUR, the latest rate | ${FUNDS} and ${EUROS} | For what was committed to or by ${DUNE_FUND}, ${PENSION} and ${TEACHERS}: the last rate on record counts, at most 100 days old.`,
    ]);
    expect(asked.map(({ holdsBack }) => holdsBack.join())).toEqual([
      'value,multiple,irr,nav_by_quarter',
      'value,multiple,irr,nav_by_quarter',
      'value,multiple,irr,nav_by_quarter',
      'paid_in,multiple,irr',
      'received,multiple,irr',
      'paid_in,multiple,irr',
      'paid_in,multiple,irr',
      'committed,unfunded',
    ]);
    expect(asked.map(({ record }) => record!.missing.join())).toEqual([
      ...Array.from({ length: 7 }, () => 'dollars'),
      'date,dollars',
    ]);
    const { lines } = await read(missingData, '/data/missing');
    expect(lines.find(({ need }) => need === 'exchange_rate')).toEqual({
      need: 'exchange_rate',
      has: 0,
      of: 8,
    });
  });

  it('tells nobody outside a wall of a position behind it, nor of a rate it alone waits for', async () => {
    const { db } = h.runtime;
    const wall = randomUUID();
    await db.query(`insert into core.wall (id, name) values ($1, 'Test wall')`, [wall]);
    await db.query(
      `insert into core.walled_record (wall_id, entity, entity_id)
       select $1, 'investment', id from core.investment where investment_number = 'FX-001'`,
      [wall],
    );
    try {
      expect((await ratesAskedFor()).map(({ name, why }) => `${name}: ${why}`)).toEqual([
        'EUR on Dec 31, 2024: For the value of INV-0001 and the NAV by quarter of INV-0001.',
        'GBP on Dec 31, 2023: For the value of FX-003 and the NAV by quarter of FX-003.',
        'EUR on Mar 28, 2024: For a payment of INV-0001.',
        'GBP on Mar 15, 2021: For a payment of FX-003.',
        `EUR, the latest rate: For what was committed to or by ${DUNE_FUND}, ${PENSION} and ${TEACHERS}: the last rate on record counts, at most 100 days old.`,
      ]);
      const { items } = await read(vehicleList, '/vehicles', null);
      const told = [
        ...(await Promise.all(
          [
            '/investments',
            '/commitments',
            '/clients',
            '/analytics/summary',
            '/analytics/value-creation',
            '/analytics/pacing',
            '/data/missing',
            '/monitoring/watchlist',
            '/reports/weekly',
            ...items.map(({ id }) => `/vehicles/${id}`),
          ].map(async (path) => {
            const { status, text } = await h
              .http()
              .get(`/api/v1${path}?asOf=${AS_OF}`)
              .set('authorization', h.as('ops.one'));
            expect(status, path).toBe(200);
            return [path, text] as const;
          }),
        )),
        ['Everything', JSON.stringify(await takeEverything(h, 'ops.one', AS_OF))] as const,
      ];
      for (const [path, text] of told) expect(text, path).not.toMatch(/FX-001|Alder|Jun 30, 2022/);
    } finally {
      await db.query('delete from core.walled_record where wall_id = $1', [wall]);
      await db.query('delete from core.wall where id = $1', [wall]);
    }
  });

  it('says in the weekly report what is kept in another currency and what waits for which rate', async () => {
    const { summary: pooled, footnotes, commentary } = await weekly();
    expect(pooled).toMatchObject({ count: 4, nav: null, grossMoic: null, ...WAITS });
    expect(commentary.paragraphs[0]).toBe(
      'As of Jun 30, 2025 the portfolio holds 4 active positions.',
    );
    expect(footnotes).toContain(
      'Kept in another currency and shown in USD: FX-001 and INV-0001 in EUR; FX-003 in GBP. Each payment counts at the exchange rate of its own day, and a value at that of the day of its Locked valuation.',
    );
    expect(footnotes.filter((note) => note.startsWith('Not calculable in USD'))).toEqual([
      'Not calculable in USD: what was invested, distributions, NAV and gross IRR of FX-001, because no exchange rate is on record for EUR on Mar 15, 2021, Jun 30, 2022 and Dec 31, 2023.',
      'Not calculable in USD: what was invested, NAV and gross IRR of FX-003, because no exchange rate is on record for GBP on Mar 15, 2021 and Dec 31, 2023.',
      'Not calculable in USD: what was invested, NAV and gross IRR of INV-0001, because no exchange rate is on record for EUR on Mar 28, 2024 and Dec 31, 2024.',
    ]);
  });

  it('says in the file with everything which rates an empty figure waits for', async () => {
    const [currency, keptIn, why] = ['Currency', 'Kept in', 'Not converted because'];
    const euros = 'No exchange rate for EUR on Mar 15, 2021, Jun 30, 2022 and Dec 31, 2023';
    const pounds = 'No exchange rate for GBP on Mar 15, 2021 and Dec 31, 2023';
    expect(
      await inTheFile('Positions', 'Company', 'Invested', 'NAV', currency, keptIn, why),
    ).toEqual([
      [ALDER, null, null, 'USD', 'EUR', euros],
      [OAK, '5000000', '6000000', 'USD', 'USD', null],
      [HEATH, null, null, 'USD', 'GBP', pounds],
      [
        DUNE_FUND,
        null,
        null,
        'USD',
        'EUR',
        'No exchange rate for EUR on Mar 28, 2024 and Dec 31, 2024',
      ],
    ]);
    // A vehicle in its own currency waits for none of it, and one in dollars for the pounds.
    expect(
      await inTheFile(
        'Vehicle figures',
        'Vehicle',
        'Invested',
        'Committed to funds',
        currency,
        why,
      ),
    ).toEqual([
      [
        FUNDS,
        null,
        null,
        'USD',
        'No exchange rate for EUR on Mar 28, 2024, Dec 31, 2024 and Jun 30, 2025',
      ],
      [EUROS, '10000000', null, 'EUR', null],
      [DOLLARS, null, null, 'USD', pounds],
    ]);
    expect(
      await inTheFile('Sponsor figures', 'Sponsor', 'NAV', 'Committed to its funds', why),
    ).toEqual([
      [
        'Example Dune Partners',
        null,
        null,
        'No exchange rate for EUR on Mar 28, 2024, Dec 31, 2024 and Jun 30, 2025',
      ],
      [CO_INVESTMENTS, null, null, `${euros} and GBP on Mar 15, 2021 and Dec 31, 2023`],
    ]);
    expect(
      await inTheFile(
        'Client figures',
        'Client',
        'Vehicle',
        'Commitment',
        'NAV',
        currency,
        keptIn,
        why,
      ),
    ).toEqual([
      [
        PENSION,
        EUROS,
        null,
        null,
        'USD',
        'EUR',
        'No exchange rate for EUR on Mar 15, 2021, Jun 30, 2022, Dec 31, 2023 and 1 other day',
      ],
      [
        TEACHERS,
        EUROS,
        null,
        null,
        'USD',
        'EUR',
        'No exchange rate for EUR on Mar 15, 2021, Jun 30, 2022, Dec 31, 2023 and 1 other day',
      ],
      [TEACHERS, DOLLARS, '20000000.00', null, 'USD', 'USD', pounds],
    ]);
    expect(
      await inTheFile('Commitment figures', 'Commitment', 'Called', 'NAV', currency, keptIn, why),
    ).toEqual([
      [
        null,
        null,
        null,
        'USD',
        'EUR',
        'No exchange rate for EUR on Mar 28, 2024, Dec 31, 2024 and Jun 30, 2025',
      ],
    ]);
    const quarters = await inTheFile(
      'NAV by quarter',
      'Company',
      'Quarter end',
      'NAV',
      keptIn,
      why,
    );
    expect(quarters.filter(([, day]) => day === '2024-03-31')).toEqual([
      [ALDER, '2024-03-31', null, 'EUR', 'No exchange rate for EUR on Dec 31, 2023'],
      [OAK, '2024-03-31', '6000000', 'USD', null],
      [HEATH, '2024-03-31', null, 'GBP', 'No exchange rate for GBP on Dec 31, 2023'],
      [DUNE_FUND, '2024-03-31', null, 'EUR', null],
    ]);
    // What was paid in is open from the payment on that waits, and so is what was received.
    const flows = await inTheFile(
      'Flows with totals',
      'Company',
      'Date',
      'Amount',
      'Paid in to date',
      'Received to date',
      keptIn,
      why,
    );
    const paymentsOf = (company: string) => flows.filter(([name]) => name === company);
    expect(flows).toHaveLength(5);
    expect(paymentsOf(ALDER)).toEqual([
      [ALDER, PAID, null, null, '0', 'EUR', 'No exchange rate for EUR on Mar 15, 2021'],
      [
        ALDER,
        BACK,
        null,
        null,
        null,
        'EUR',
        'No exchange rate for EUR on Mar 15, 2021 and Jun 30, 2022',
      ],
    ]);
    expect(paymentsOf(OAK)).toEqual([[OAK, PAID, '-5000000', '5000000', '0', 'USD', null]]);
    expect(paymentsOf(HEATH)).toEqual([
      [HEATH, PAID, null, null, '0', 'GBP', 'No exchange rate for GBP on Mar 15, 2021'],
    ]);
  });
});

/** What the person who fills in the list finds in the published rates of each day. */
const PUBLISHED: Record<string, string> = {
  'EUR 2021-03-15': '1.2',
  'EUR 2022-06-30': '1.05',
  'EUR 2023-12-31': '1.1',
  'EUR 2024-03-28': '1.08',
  'EUR 2024-12-31': '1.04',
  'EUR 2025-03-31': '1.09',
  'GBP 2021-03-15': '1.4',
  'GBP 2023-12-31': '1.27',
};
/** The rows of the list as they come back filled in: only the rate, and the day where none was named. */
const filledIn = (asked: readonly MissingItem[]): GivenRow[] =>
  asked.map(({ record }) => {
    const { kind, values } = record!;
    const date = String(values.date ?? '2025-03-31');
    return {
      kind,
      sheet: 'Exchange rates',
      values: { ...values, date, dollars: PUBLISHED[`${String(values.currency)} ${date}`] ?? null },
    };
  });

describe('once the rates that were asked for are filled in and loaded', () => {
  it('asks for none any more, and every figure is the one worked out by hand', async () => {
    const taken = await takeAndApprove(ops, filledIn(await ratesAskedFor()));
    expect(problemsOf(taken.rows)).toEqual([]);
    const { lines, gaps } = await read(missingData, '/data/missing');
    expect(lines.find(({ need }) => need === 'exchange_rate')).toMatchObject({ has: 8, of: 8 });
    expect(gaps.map(({ need }) => need)).not.toContain('exchange_rate');

    const list = await listed();
    expect(figuresOf(list.get(ALDER)!)).toEqual(['12000000', '2100000', '13200000', '1.275']);
    expect(figuresOf(list.get(OAK)!)).toEqual(['5000000', '0', '6000000', '1.2']);
    expect(figuresOf(list.get(HEATH)!)).toEqual(['5600000', '0', '6350000', '1.1339285714']);
    expect(figuresOf(list.get(DUNE_FUND)!)).toEqual(['12960000', '0', '13000000', '1.0030864198']);
    for (const [company, row] of list) expectReturn(row.grossIrr, of(company));
    expect([...list.values()].map(({ converted }) => converted)).toEqual([
      { from: 'EUR' },
      undefined,
      { from: 'GBP' },
      { from: 'EUR' },
    ]);
  });

  it('sets the figures in US dollars beside those of the position itself, and names the rate of its value', async () => {
    const page = await pageOf(ALDER);
    expect(figuresOf(page)).toEqual(['10000000', '2000000', '12000000', '1.4']);
    const { inBookCurrency } = page;
    expect(inBookCurrency).toMatchObject({
      currency: 'USD',
      converted: { from: 'EUR' },
      valueAt: [{ currency: 'EUR', day: VALUED, date: VALUED, dollars: '1.1' }],
    });
    expect(figuresOf(inBookCurrency!)).toEqual(['12000000', '2100000', '13200000', '1.275']);
    expectReturn(inBookCurrency!.grossIrr, of(ALDER));
    // A position in the book's own currency has the one set of figures, as ever.
    const dollars = await pageOf(OAK);
    expect(dollars).not.toHaveProperty('currency');
    expect(dollars).not.toHaveProperty('inBookCurrency');
  });

  it('gives the page of a fund position its commitment in the position’s own currency', async () => {
    const page = await pageOf(DUNE_FUND);
    expect(page.commitment).toMatchObject({
      id: page.commitmentId,
      amount: '20000000.00',
      called: '12000000',
      distributed: '0',
      unfunded: '8000000',
    });
    // It is in the currency the page names, so nothing of it was converted.
    expect(page.commitment).not.toHaveProperty('converted');
    expect(page.commitment?.nav).toBe(page.nav);
    // The list, over every vehicle, has it in US dollars; no other position carries one.
    expect((await commitments()).items[0]).toMatchObject({ amount: '21800000' });
    expect(await pageOf(ALDER)).not.toHaveProperty('commitment');
  });

  it('pools a vehicle, a manager, the fund commitments and everything', async () => {
    const { metrics, positions, navSeries } = await vehicleOf(DOLLARS);
    expect(figuresOf(metrics)).toEqual(['10600000', '0', '12350000', '1.1650943396']);
    expectReturn(metrics.grossIrr, of(OAK, HEATH));
    expect(positions.map(({ nav }) => nav)).toEqual(['6000000', '6350000']);
    expect(navSeries.at(-1)).toEqual({ periodEnd: AS_OF, value: '12350000' });
    // The vehicle kept in euros speaks euros, its positions and its NAV by quarter included.
    const euros = await vehicleOf(EUROS);
    expect(figuresOf(euros.metrics)).toEqual(['10000000', '2000000', '12000000', '1.4']);
    expect(euros.positions[0]).not.toHaveProperty('converted');
    expect(euros.navSeries.at(-1)).toEqual({ periodEnd: AS_OF, value: '12000000' });

    const manager = await sponsorOf(CO_INVESTMENTS);
    // Worked example 4 of docs/08 section 19.
    expect(figuresOf(manager.metrics)).toEqual(['22600000', '2100000', '25550000', '1.2234513274']);
    expectReturn(manager.metrics.grossIrr, of(ALDER, OAK, HEATH));

    // What is open counts at the last rate, 1.09; what was paid at that of its day, 1.08.
    const { items, totals } = await commitments();
    expect(items[0]).toMatchObject({
      amount: '21800000',
      called: '12960000',
      unfunded: '8720000',
      nav: '13000000',
      converted: {
        from: 'EUR',
        openAt: [{ currency: 'EUR', day: AS_OF, date: '2025-03-31', dollars: '1.09' }],
      },
    });
    expect(totals).toEqual({
      amount: '21800000',
      called: '12960000',
      distributed: '0',
      unfunded: '8720000',
    });
    expect((await sponsorOf('Example Dune Partners')).totalCommitted).toBe('21800000');
  });

  it('gives the analytics in US dollars: totals, cuts, the largest, NAV by quarter and cash by year', async () => {
    const { totals, exposures, navSeries, flowsByYear, topPositions } = await summary();
    expect(figuresOf(totals)).toEqual(['35560000', '2100000', '38550000', '1.1431383577']);
    expectReturn(totals.grossIrr, of(ALDER, OAK, HEATH, DUNE_FUND));
    expect(totals.coverage).toBeNull();

    const cut = (buckets: AnalyticsSummary['exposures']['vehicle']): string[] =>
      buckets.map((b) => `${b.label}: ${String(b.invested)}, ${String(b.nav)}`);
    expect(cut(exposures.vehicle)).toEqual([
      `${EUROS}: 12000000, 13200000`,
      `${FUNDS}: 12960000, 13000000`,
      `${DOLLARS}: 10600000, 12350000`,
    ]);
    expect(cut(exposures.currency!)).toEqual([
      'EUR: 24960000, 26200000',
      'GBP: 5600000, 6350000',
      'USD: 5000000, 6000000',
    ]);
    expect(exposures.currency!.map((b) => Number(b.navShare).toFixed(4))).toEqual([
      '0.6796', // 26.20 of 38.55
      '0.1647',
      '0.1556',
    ]);
    expect(topPositions.map((p) => `${p.companyName} ${String(p.nav)}`)).toEqual([
      `${ALDER} 13200000`,
      `${DUNE_FUND} 13000000`,
      `${HEATH} 6350000`,
      `${OAK} 6000000`,
    ]);
    expect(navSeries.at(-1)).toEqual({ periodEnd: AS_OF, value: '38550000' });
    expect(
      flowsByYear.map((y) => [y.period, y.contributions, y.distributions, y.cumulativeNet]),
    ).toEqual([
      ['2021', '22600000', '0', '-22600000'],
      ['2022', '0', '2100000', '-20500000'],
      ['2023', '0', '0', '-20500000'],
      ['2024', '12960000', '0', '-33460000'],
    ]);

    const { portfolio, cohorts } = await read(valueCreation, '/analytics/value-creation');
    expect(portfolio.notCalculable).toEqual([{ reason: 'no_entry_snapshot', count: 3 }]);
    const [all] = cohorts.byEntryMultiple.filter(({ count }) => count > 0);
    expect(figuresOf(all!)).toEqual(['22600000', '2100000', '25550000', '1.2234513274']);
  });

  it('gives a client its part of each vehicle in US dollars, and what it committed at the last rate', async () => {
    // Three quarters of the vehicle in euros: 12.0, 2.1 and 13.2 million dollars.
    const pension = await clientOf(PENSION);
    expect(pension.vehicles.map(figuresOf)).toEqual([['9000000', '1575000', '9900000', '1.275']]);
    expect(pension.vehicles[0]).toMatchObject({
      commitment: '32700000',
      converted: { from: 'EUR', openAt: [{ date: '2025-03-31', dollars: '1.09' }] },
    });
    // A quarter of it, and all of the vehicle in dollars: (0.525 + 3.3 + 12.35) / (3.0 + 10.6).
    const teachers = await clientOf(TEACHERS);
    expect(teachers.vehicles.map(figuresOf)).toEqual([
      ['3000000', '525000', '3300000', '1.275'],
      ['10600000', '0', '12350000', '1.1650943396'],
    ]);
    expect(teachers.totals).toEqual({
      commitment: '30900000',
      invested: '13600000',
      distributions: '525000',
      nav: '15650000',
      grossMoic: '1.1893382353',
    });
  });

  it('puts a commitment beside the plan of its vehicle at the last rate', async () => {
    const { vehicles, exposure } = await read(pacingView, '/analytics/pacing');
    expect(vehicles.map(({ vehicleName }) => vehicleName)).toEqual([FUNDS]);
    expect(vehicles[0]).toMatchObject({
      currency: 'USD',
      apart: { noVintage: { count: 1, amount: '21800000' }, otherCurrency: { count: 0 } },
      converted: { count: 1, openAt: [{ date: '2025-03-31', dollars: '1.09' }] },
    });
    expect(exposure.heldNav).toBe('38550000');
  });

  it('writes the weekly report in US dollars and says which positions are kept in another currency', async () => {
    const { summary: pooled, byVehicle, footnotes, commentary } = await weekly();
    expect(figuresOf(pooled)).toEqual(['35560000', '2100000', '38550000', '1.1431383577']);
    expect(byVehicle.map((v) => `${v.vehicleName} ${String(v.nav)}`)).toEqual([
      `${EUROS} 13200000`,
      `${FUNDS} 13000000`,
      `${DOLLARS} 12350000`,
    ]);
    expect(commentary.paragraphs[0]).toMatch(
      /^As of Jun 30, 2025 the portfolio holds 4 active positions with NAV of \$38\.6M on \$35\.6M invested, a gross MOIC of 1\.14x\./,
    );
    expect(footnotes.filter((note) => note.includes('another currency'))).toHaveLength(1);
    expect(footnotes.filter((note) => note.startsWith('Not calculable in USD'))).toEqual([]);
  });

  it('says on each line of the weekly report which currency the position is kept in', async () => {
    const lines = (await weekly()).schedule.flatMap((vehicle) => vehicle.lines);
    expect(
      Object.fromEntries(lines.map((l) => [l.companyName, [l.nav, l.converted?.from ?? null]])),
    ).toEqual({
      [ALDER]: ['13200000', 'EUR'],
      [OAK]: ['6000000', null],
      [HEATH]: ['6350000', 'GBP'],
      [DUNE_FUND]: ['13000000', 'EUR'],
    });
  });

  it('fills the file with everything with the figures of the pages, a vehicle in its own currency', async () => {
    const amounts = ['Invested', 'Distributions', 'NAV', 'Currency'];
    expect(await inTheFile('Positions', 'Company', ...amounts, 'Kept in')).toEqual([
      [ALDER, '12000000', '2100000', '13200000', 'USD', 'EUR'],
      [OAK, '5000000', '0', '6000000', 'USD', 'USD'],
      [HEATH, '5600000', '0', '6350000', 'USD', 'GBP'],
      [DUNE_FUND, '12960000', '0', '13000000', 'USD', 'EUR'],
    ]);
    expect(await inTheFile('Vehicle figures', 'Vehicle', ...amounts, 'Committed to funds')).toEqual(
      [
        [FUNDS, '12960000', '0', '13000000', 'USD', '21800000'],
        [EUROS, '10000000', '2000000', '12000000', 'EUR', null],
        [DOLLARS, '10600000', '0', '12350000', 'USD', null],
      ],
    );
    expect(await inTheFile('Client figures', 'Client', 'Commitment', ...amounts)).toEqual([
      [PENSION, '32700000', '9000000', '1575000', '9900000', 'USD'],
      [TEACHERS, '10900000', '3000000', '525000', '3300000', 'USD'],
      [TEACHERS, '20000000.00', '10600000', '0', '12350000', 'USD'],
    ]);
    // Ten million euros at 1.20 went out, two million at 1.05 came back.
    const flows = await inTheFile(
      'Flows with totals',
      'Company',
      'Amount',
      'Paid in to date',
      'Received to date',
      'Currency',
    );
    expect(flows.filter(([company]) => company === ALDER)).toEqual([
      [ALDER, '-12000000', '12000000', '0', 'USD'],
      [ALDER, '2100000', '12000000', '2100000', 'USD'],
    ]);
    // The record beside it keeps what was paid.
    expect(
      (await inTheFile('Cash flows', 'Company', 'Amount', 'Currency')).filter(
        ([company]) => company === ALDER,
      ),
    ).toEqual([
      [ALDER, '10000000.00', 'EUR'],
      [ALDER, '2000000.00', 'EUR'],
    ]);
    const file = await takeEverything(h, 'ops.one', AS_OF);
    for (const sheet of workedOutIn(file))
      expect(rowsOf(file, sheet).flatMap((row) => row['Not converted because'] ?? [])).toEqual([]);
  });

  it('reads that file back as the book it was made of, each record in its own currency', async () => {
    const { rows } = bookReading.parse(
      (
        await ops
          .post('readings', {
            fileName: 'portfolio-beach-data.xlsx',
            contentBase64: Buffer.from(
              workbookOf(await takeEverything(h, 'ops.one', AS_OF)),
            ).toString('base64'),
          })
          .expect(200)
      ).body,
    );
    // Nothing is added a second time, nothing is taken for US dollars, and nothing is asked.
    expect(
      rows
        .filter(({ effect, findings }) => effect !== 'unchanged' || findings.length > 0)
        .map(({ kind, effect, values, findings }) => ({ kind, effect, values, findings })),
    ).toEqual([]);
    expect(rows.filter(({ kind }) => kind === 'exchange_rate')).toHaveLength(8);
    expect(
      rows.flatMap(({ kind, values }) => (kind === 'cash_flow' ? [values.currency] : [])).sort(),
    ).toEqual(['EUR', 'EUR', 'EUR', 'GBP', 'USD']);
  });

  it('gives a value on the board in the currency of its position, and locks it with its currency', async () => {
    const { items } = await read(valuationPage, '/valuations');
    const at = (company: string): ValuationRow[] =>
      items.filter((row) => row.companyName === company);
    expect(at(ALDER).map((row) => [row.fairValue, row.currency])).toEqual([['12000000.00', 'EUR']]);
    expect(at(HEATH).map((row) => [row.fairValue, row.currency])).toEqual([['5000000.00', 'GBP']]);
    expect(at(OAK).map((row) => [row.fairValue, row.currency])).toEqual([
      ['6000000.00', undefined],
    ]);
    for (const row of items) {
      const detail = valuationDetail.parse(
        (
          await h
            .http()
            .get(`/api/v1/valuations/${row.id}`)
            .set('authorization', h.as('ops.one'))
            .expect(200)
        ).body,
      );
      expect(detail.currency).toBe(row.currency);
      expect(detail.lockHash).toBe(valuationLockHash(detail));
      // The same value read as one in dollars is another text: its lock would not hold.
      const { currency, ...asDollars } = detail;
      expect(valuationLockHash(asDollars) === detail.lockHash).toBe(currency === undefined);
    }
  });
});

describe('the trail of what was put on record', () => {
  it('names the currency of a record that is not kept in US dollars', async () => {
    const recordsOf = async (entity: string): Promise<Map<string, string | undefined>> => {
      const answer = auditPage.parse(
        (
          await h
            .http()
            .get(`/api/v1/audit/events?entity=${entity}&limit=100`)
            .set('authorization', h.as('ops.one'))
            .expect(200)
        ).body,
      );
      return new Map(answer.items.map(({ record }) => [record!.name, record!.currency]));
    };
    const [flows, values, rates] = [
      await recordsOf('mon.cash_flow'),
      await recordsOf('mon.valuation'),
      await recordsOf('core.exchange_rate'),
    ];
    for (const named of [flows, values]) {
      expect(named.get(`${ALDER} in ${EUROS}`)).toBe('EUR');
      expect(named.get(`${HEATH} in ${DOLLARS}`)).toBe('GBP');
      expect(named.has(`${OAK} in ${DOLLARS}`)).toBe(true);
      expect(named.get(`${OAK} in ${DOLLARS}`)).toBeUndefined();
    }
    // A rate is no amount in a currency: it is what one unit was worth in US dollars.
    expect(Object.fromEntries(rates)).toEqual({
      'EUR in US dollars': undefined,
      'GBP in US dollars': undefined,
    });
  });

  it('knows it of every kind of record that keeps amounts', async () => {
    const withCurrency = await h.runtime.db.query<{ kind: string }>(
      `select table_schema || '.' || table_name as kind from information_schema.columns
        where column_name = 'currency'`,
    );
    // The currency of a vehicle is what its figures are asked for in, and that of a rate what it is
    // of. An event about a record of a client names what changed of it and gives no amount.
    const others = ['core.vehicle', 'core.exchange_rate', 'rel.client_record'];
    const kinds = withCurrency.map(({ kind }) => kind).filter((kind) => !others.includes(kind));
    expect([...KEEPS_AMOUNTS].sort()).toEqual(kinds.filter(isNamed).sort());
  });
});

describe('the days around a rate (rule 19.3)', () => {
  // A Sunday with a rate on the Wednesday before it, and a Monday with one on the Wednesday before.
  const FOUR_BACK = '2024-06-30';
  const FIVE_BACK = '2024-09-30';

  it('takes the last rate of the four days before, and none that is older', async () => {
    await takeAndApprove(ops, [
      markOf(ALDER, EUROS, FOUR_BACK, '12500000.00'),
      markOf(ALDER, EUROS, FIVE_BACK, '13000000.00'),
      rate('EUR', '2024-06-26', '1.07'),
      rate('EUR', '2024-09-25', '1.11'),
    ]);
    const four = await rowOf(ALDER, FOUR_BACK);
    expect(figuresOf(four)).toEqual(['12000000', '2100000', '13375000', '1.2895833333']);
    expect((await pageOf(ALDER, FOUR_BACK)).inBookCurrency?.valueAt).toEqual([
      { currency: 'EUR', day: FOUR_BACK, date: '2024-06-26', dollars: '1.07' },
    ]);

    const five = await rowOf(ALDER, FIVE_BACK);
    expect(figuresOf(five)).toEqual(['12000000', '2100000', null, null]);
    expect(five).toMatchObject({
      grossIrr: null,
      ...WAITS,
      converted: {
        from: 'EUR',
        open: ['value', 'irr'],
        ratesMissing: [{ currency: 'EUR', days: [FIVE_BACK] }],
      },
    });
    // The page of the position still says what it is worth in its own currency.
    expect((await pageOf(ALDER, FIVE_BACK)).nav).toBe('13000000');
  });

  it('leaves every total open that the value belongs to, naming the day', async () => {
    const waiting = [{ currency: 'EUR', days: [FIVE_BACK] }];
    const { totals, exposures, navSeries, topPositions } = await summary();
    expect(totals).toMatchObject({
      invested: '35560000',
      distributions: '2100000',
      nav: null,
      coverage: {
        withoutValue: 0,
        withoutRate: 1,
        ratesMissing: waiting,
        // The other three: 25.35 million on 23.56 million paid in.
        multiplesOver: { count: 3, invested: '23560000', nav: '25350000' },
      },
    });
    // A cut says what it knows and how many wait, as for a position without a value: what was paid
    // in has its rates, so no position is out of the invested figure.
    const vehicle = exposures.vehicle.find((b) => b.label === EUROS);
    expect(vehicle).toMatchObject({
      invested: '12000000',
      nav: null,
      navShare: null,
      withoutValue: 0,
      withoutRate: 1,
    });
    expect(vehicle).not.toHaveProperty('investedWithoutRate');
    const euros = exposures.currency!.find((b) => b.key === 'EUR');
    expect(euros).toMatchObject({ invested: '24960000', nav: '13000000', withoutRate: 1 });
    expect(euros).not.toHaveProperty('investedWithoutRate');
    // The quarter ends the value of September stands for wait; none is filled with an older rate.
    expect(navSeries.map(({ value, ratesMissing }) => [value, ratesMissing]).slice(-3)).toEqual([
      [null, waiting],
      [null, waiting],
      [null, waiting],
    ]);
    expect(topPositions.at(-1)).toMatchObject({ companyName: ALDER, nav: null });
    expect((await clientOf(PENSION)).vehicles[0]).toMatchObject({
      invested: '9000000',
      nav: null,
      coverage: { withoutRate: 1, ratesMissing: waiting },
    });
    // Its own vehicle is in its currency and waits for nothing.
    expect((await vehicleOf(EUROS)).metrics.nav).toBe('13000000');
    expect((await ratesAskedFor()).map(({ name }) => name)).toEqual(['EUR on Sep 30, 2024']);
  });

  it('closes once the rate of the day is on record', async () => {
    await takeAndApprove(ops, [rate('EUR', FIVE_BACK, '1.12')]);
    expect((await rowOf(ALDER)).nav).toBe('14560000');
    const { totals } = await summary();
    expect(totals.nav).toBe('39910000');
    expect(await ratesAskedFor()).toEqual([]);
  });
});

describe('totals without the days of the payments (rule 19.5)', () => {
  const THISTLE = 'Sample Thistle Works';

  it('converts the value and nothing that has no day, whatever rates are on record', async () => {
    await takeAndApprove(ops, [
      {
        kind: 'holding',
        sheet: 'Investments',
        values: {
          investmentNumber: 'FX-004',
          company: THISTLE,
          vehicle: EUROS,
          sponsor: CO_INVESTMENTS,
          dealType: 'deal_type.co_invest_equity',
          entryDate: PAID,
          asOf: VALUED,
          paidIn: '8000000.00',
          distributions: '1000000.00',
          value: '9000000.00',
        },
      },
    ]);
    const page = await pageOf(THISTLE);
    expect(figuresOf(page)).toEqual(['8000000', '1000000', '9000000', '1.25']);
    expect(figuresOf(page.inBookCurrency!)).toEqual([null, null, '9900000', null]);
    const row = await rowOf(THISTLE);
    expect(row).toMatchObject({
      nav: '9900000',
      payments: 'stated',
    });
    // No rate is missing: that the payments are known as totals alone is what leaves them open.
    expect(row.converted).toEqual({
      from: 'EUR',
      open: ['paid_in', 'received'],
      withoutDay: true,
    });
  });

  it('counts it apart in a total: no rate would close it, only the days', async () => {
    const { totals, exposures } = await summary();
    expect(totals).toMatchObject({
      invested: null,
      distributions: null,
      nav: '49810000',
      coverage: { withoutPayments: 0, withoutDay: 1, multiplesOver: { count: 4 } },
    });
    expect(totals.coverage).not.toHaveProperty('ratesMissing');
    // A cut leaves it out of the invested figure and out of no value.
    const euros = exposures.currency!.find((b) => b.key === 'EUR');
    expect(euros).toMatchObject({
      count: 3,
      invested: '24960000',
      nav: '37460000',
      investedWithoutRate: 1,
    });
    expect(euros).not.toHaveProperty('withoutRate');
    // What closes it is asked for where payments are, with what the days are wanted for.
    const { gaps } = await read(missingData, '/data/missing');
    const payments = gaps.find(({ need }) => need === 'payments');
    expect(payments?.items.map(({ number, why }) => [number, why])).toEqual([
      [
        'FX-004',
        'What was paid in and what was received are known as totals only, from the schedule of Dec 31, 2023. Until every payment has its day, what was paid in and received is not shown in US dollars.',
      ],
    ]);
    // In the vehicle's own currency the totals add up: 10.0 and 8.0, 2.0 and 1.0, 13.0 and 9.0.
    const { metrics } = await vehicleOf(EUROS);
    expect(figuresOf(metrics)).toEqual(['18000000', '3000000', '22000000', '1.3888888889']);
    expect(await ratesAskedFor()).toEqual([]);
  });
});

describe('one payment that comes without its rate (rule 19.6)', () => {
  const LATER = '2024-05-31';

  it('leaves open what was received and what stands on it, and nothing else', async () => {
    await takeAndApprove(ops, [flowOf(HEATH, DOLLARS, [LATER, 'distribution', '500000.00'])]);
    const row = await rowOf(HEATH);
    // The value goes on from its mark: 4.5 million pounds at the rate of the mark's day, 1.27.
    expect(figuresOf(row)).toEqual(['5600000', null, '5715000', null]);
    // The return ends on the mark, before the payment, and waits for nothing.
    expectReturn(row.grossIrr, of(HEATH));
    expect(row.converted).toEqual({
      from: 'GBP',
      open: ['received'],
      ratesMissing: [{ currency: 'GBP', days: [LATER] }],
    });
    const { flowsByYear } = await summary();
    expect(flowsByYear.at(-1)).toEqual({
      period: '2024',
      contributions: '12960000',
      distributions: null,
      net: null,
      cumulativeNet: null,
      ratesMissing: [{ currency: 'GBP', days: [LATER] }],
    });
    const [asked, ...more] = await ratesAskedFor();
    expect(more).toEqual([]);
    expect(asked).toMatchObject({
      name: 'GBP on May 31, 2024',
      vehicleName: DOLLARS,
      why: 'For a payment of FX-003.',
      holdsBack: ['received', 'multiple'],
    });
  });

  it('is whole again with the one rate that was asked for', async () => {
    await takeAndApprove(ops, [rate('GBP', LATER, '1.28')]);
    expect(figuresOf(await rowOf(HEATH))).toEqual(['5600000', '640000', '5715000', '1.1348214286']);
    const { flowsByYear } = await summary();
    expect(flowsByYear.at(-1)).toMatchObject({ distributions: '640000', net: '-12320000' });
    expect(await ratesAskedFor()).toEqual([]);
  });
});

describe('a value of the weekly file, which names no currency', () => {
  it('is read in the currency of its position, shown in it, and becomes a draft in it', async () => {
    const staged = weeklyImportResult.parse(
      (
        await h
          .http()
          .post('/api/v1/intake/weekly')
          .set('authorization', h.as('operations'))
          .send({
            fileName: 'weekly_values_20250627.csv',
            csv: `${WEEKLY_COLUMNS.join(',')}\nFX-001,${ALDER},2025-06-27,13100000.00\nFX-002,${OAK},2025-06-27,6100000.00\nFX-003,${HEATH},2025-06-27,5.10\n`,
          })
          .expect(201)
      ).body,
    );
    const path = `/api/v1/intake/weekly/files/${staged.id}`;
    const seen = weeklyFileDetail.parse(
      (await h.http().get(path).set('authorization', h.as('ops.one')).expect(200)).body,
    );
    expect(seen.rows.map((r) => [r.investmentNumber, r.currency])).toEqual([
      ['FX-001', 'EUR'],
      ['FX-002', undefined],
      ['FX-003', 'GBP'],
    ]);
    // The value on record it is set against is in euros as well.
    expect(seen.rows[0]).toMatchObject({ priorSource: 'locked_mark', flag: null });
    expect(seen.rows[2]?.findings[0]).toMatchObject({
      ruleId: 'WK-TYPE-04',
      expected: 'about 5000000.00 GBP',
    });
    const approved = weeklyFileDetail.parse(
      (
        await h
          .http()
          .post(`${path}/commands`)
          .set('authorization', h.as('deal.one'))
          .send({ command: 'approve' })
          .expect(200)
      ).body,
    );
    const drafts = await h.runtime.db.query<{ fair_value: string; currency: string }>(
      'select fair_value::text, currency from mon.valuation where id = any($1) order by currency',
      [approved.rows.flatMap((r) => r.valuationId ?? [])],
    );
    expect(drafts).toEqual([
      { fair_value: '13100000.00', currency: 'EUR' },
      { fair_value: '6100000.00', currency: 'USD' },
    ]);
  });
});

describe('every record of the book', () => {
  it('is in the currency of the investment, commitment or vehicle it belongs to', async () => {
    expect(await recordsInAnotherCurrency(h)).toEqual([]);
  });
});
