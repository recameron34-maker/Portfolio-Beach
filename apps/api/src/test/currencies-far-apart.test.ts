import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { D } from '@pb/calc';
import {
  investmentDetail,
  valueCreation,
  vehicleDetail,
  watchlist,
  weeklyReport,
} from '@pb/contracts';
import type { BookValues, InvestmentDetail } from '@pb/contracts';
import { bookAs, rowsReader, takeAndApprove } from './book-kit.js';
import type { GivenRow } from './book-kit.js';
import { rate, recordsInAnotherCurrency } from './currency-book.js';
import { rowsOf as rowsUnder, takeEverything, workedOutIn } from './everything-kit.js';
import type { SheetRow } from './everything-kit.js';
import { startHarness } from './harness.js';
import type { Harness } from './harness.js';

/*
 * One book twice (docs/08 section 19): once with its amounts in four currencies whose rates lie far
 * apart, and once with every amount already in US dollars. Whatever a page adds up, ranks, divides
 * or compares must come out the same in both, so an amount that is added without a look at its
 * currency shows at once, on whichever page it is. No figure is worked out here. With rates that
 * move from day to day the same comparison shows an amount taken at the rate of another day.
 */

/** What one unit is worth in US dollars. Made up: no currency trades at these. */
const WORTH: Record<string, string> = { EUR: '1.25', SEK: '0.08', KWD: '150', USD: '1' };

const QUARTERS = ['2023-12-31', '2024-03-31', '2024-06-30', '2024-09-30', '2024-12-31'] as const;
const LAST = '2025-03-31';
const AS_OF = '2025-06-30';
/** The day itself, a quarter end with values, one between two, and one before a sale was paid. */
const DATES = [AS_OF, '2024-12-31', '2024-11-15', '2023-12-31'];

/** What one unit of a currency is worth in US dollars on a day. */
type Worth = (currency: string, day: string) => string;
const still: Worth = (currency) => WORTH[currency] ?? '';
/**
 * Days with the rate of another one. What is paid after a value counts against it at the rate of
 * the value, and what is left to call at the last rate there is: a book in US dollars knows neither,
 * and says the same only where the two days have one rate.
 */
const AS_ON: Record<string, string> = {
  '2024-10-31': '2024-06-30',
  '2025-01-31': '2024-06-30',
  '2025-05-15': LAST,
  '2023-09-29': AS_OF,
};
/**
 * Up to three tenths more or less on each day, in whole hundredths so that every amount stays one
 * of cents. On the dates a page is asked for the rate is the one above: what is still open counts at
 * the rate of that date, and the book in US dollars holds it once.
 */
const moving: Worth = (currency, day) => {
  const on = AS_ON[day] ?? day;
  if (currency === 'USD' || DATES.includes(on)) return still(currency, on);
  const hundredths = 70 + ((Number(on.replaceAll('-', '')) * 7) % 61);
  return D(still(currency, on)).times(hundredths).div(100).toFixed(8);
};

const ONE = 'Sample Rowan Co-Invest';
const TWO = 'Trial Rowan Co-Invest II';
const THREE = 'Example Rowan Continuation';
const PROGRAM = 'Placeholder Rowan Fund Program';
const VEHICLES: readonly [name: string, type: string, currency: string][] = [
  [ONE, 'vehicle_type.co_invest', 'USD'],
  [TWO, 'vehicle_type.co_invest', 'USD'],
  [THREE, 'vehicle_type.cv', 'KWD'],
  [PROGRAM, 'vehicle_type.primary_program', 'USD'],
];

interface Held {
  company: string;
  vehicle: string;
  sponsor: string;
  currency: string;
  entryDate: string;
  exitDate?: string;
  flows: readonly (readonly [day: string, type: string, amount: string])[];
  /** Its value at each quarter end that has one. */
  marks: Partial<Record<(typeof QUARTERS)[number] | typeof LAST, string>>;
  /** EBITDA, enterprise value and net debt of the company at entry and now. */
  company_?: readonly (readonly [day: string, ebitda: string, ev: string, debt: string])[];
}
const IN = 'contribution';
const OUT = 'distribution';
const HELD: readonly Held[] = [
  {
    company: 'Trial Elm Bakeries',
    vehicle: ONE,
    sponsor: 'Example Mere Partners',
    currency: 'EUR',
    entryDate: '2021-05-17',
    flows: [
      ['2021-05-17', IN, '8000000'],
      ['2022-11-30', IN, '2000000'],
      ['2023-01-16', 'fee', '40000'],
      ['2023-08-15', OUT, '1000000'],
      ['2025-05-15', OUT, '400000'],
    ],
    marks: { '2023-12-31': '12400000', '2024-12-31': '13600000', [LAST]: '14000000' },
    company_: [
      ['2021-06-30', '20000000', '200000000', '80000000'],
      [LAST, '26000000', '286000000', '72000000'],
    ],
  },
  {
    company: 'Sample Fir Sawmills',
    vehicle: ONE,
    sponsor: 'Example Mere Partners',
    currency: 'SEK',
    entryDate: '2021-09-30',
    flows: [['2021-09-30', IN, '100000000']],
    marks: { '2023-12-31': '90000000', '2024-12-31': '120000000', [LAST]: '80000000' },
    company_: [
      ['2021-09-30', '200000000', '1800000000', '900000000'],
      [LAST, '180000000', '1500000000', '950000000'],
    ],
  },
  {
    company: 'Trial Gorse Optics',
    vehicle: TWO,
    sponsor: 'Sample Fen Capital',
    currency: 'KWD',
    entryDate: '2022-02-28',
    flows: [
      ['2022-02-28', IN, '40000'],
      ['2024-06-28', 'recallable', '5000'],
    ],
    marks: { '2023-12-31': '44000', '2024-06-30': '46000', '2024-12-31': '52000' },
    company_: [
      ['2022-03-31', '100000', '1200000', '300000'],
      ['2024-12-31', '150000', '1650000', '250000'],
    ],
  },
  {
    company: 'Sample Hazel Freight',
    vehicle: TWO,
    sponsor: 'Sample Fen Capital',
    currency: 'USD',
    entryDate: '2022-06-30',
    flows: [
      ['2022-06-30', IN, '9000000'],
      ['2024-03-29', OUT, '1500000'],
    ],
    marks: { '2023-12-31': '10000000', '2024-12-31': '9500000', [LAST]: '9900000' },
  },
  {
    // Sold in autumn for euros, paid in two parts.
    company: 'Trial Ivy Pharmacies',
    vehicle: THREE,
    sponsor: 'Example Mere Partners',
    currency: 'EUR',
    entryDate: '2020-03-31',
    exitDate: '2024-10-31',
    flows: [
      ['2020-03-31', IN, '4000000'],
      ['2024-10-31', OUT, '9000000'],
      ['2025-01-31', OUT, '600000'],
    ],
    marks: { '2023-12-31': '7000000', '2024-06-30': '8800000' },
  },
  {
    company: 'Sample Juniper Tiles',
    vehicle: THREE,
    sponsor: 'Example Mere Partners',
    currency: 'KWD',
    entryDate: '2023-04-28',
    flows: [['2023-04-28', IN, '20000']],
    marks: { '2023-12-31': '20000', '2024-12-31': '26000', [LAST]: '27000' },
  },
];
const FUNDS: readonly {
  fund: string;
  sponsor: string;
  currency: string;
  committed: string;
  vintage: string;
  called: string;
  value: string;
}[] = [
  {
    fund: 'Example Larch Partners V',
    sponsor: 'Example Larch Partners',
    currency: 'SEK',
    committed: '500000000',
    vintage: '2023',
    called: '150000000',
    value: '160000000',
  },
  {
    fund: 'Sample Fen Fund III',
    sponsor: 'Sample Fen Capital',
    currency: 'USD',
    committed: '30000000',
    vintage: '2023',
    called: '12000000',
    value: '11500000',
  },
];
/** What each client committed, in the currency of the vehicle, and the part of it that is theirs. */
const CLIENTS: readonly [client: string, vehicle: string, committed: string, part: string][] = [
  ['Example Harbor Pension', ONE, '15000000', '0.6'],
  ['Example Harbor Pension', THREE, '40000', '0.5'],
  ['Trial Meadow Endowment', ONE, '10000000', '0.4'],
  ['Trial Meadow Endowment', TWO, '20000000', '1'],
  ['Trial Meadow Endowment', THREE, '40000', '0.5'],
];
const DEALS: readonly [name: string, type: string, currency: string, target: string][] = [
  ['Project Trial Maple', 'deal_type.co_invest_equity', 'SEK', '90000000'],
  ['Project Trial Nettle', 'deal_type.primary_fund', 'EUR', '24000000'],
];

/**
 * The rows of the book: as they are, or with every amount put into US dollars beforehand, a payment
 * and a value at what its currency was worth that day. What a company says of itself is compared
 * with itself alone, in the currency it reports in, so its quarters are put into dollars at one rate.
 */
function rowsOf(inDollars: Worth | null): GivenRow[] {
  const said = (currency: string): string => (inDollars === null ? currency : 'USD');
  const money = (amount: string, currency: string, day = AS_OF): string =>
    D(amount)
      .times(inDollars?.(currency, day) ?? '1')
      .toFixed(2);
  const row = (kind: GivenRow['kind'], sheet: string, values: BookValues): GivenRow => ({
    kind,
    sheet,
    values,
  });
  const currencyOf = new Map(VEHICLES.map(([name, , currency]) => [name, currency]));
  return [
    ...VEHICLES.map(([vehicle, vehicleType, currency]) =>
      row('vehicle', 'Vehicles', { vehicle, vehicleType, currency: said(currency) }),
    ),
    ...CLIENTS.map(([client, vehicle, committed, ownership]) =>
      row('client_commitment', 'Client commitments', {
        client,
        vehicle,
        committed: money(committed, currencyOf.get(vehicle) ?? ''),
        commitmentDate: '2020-01-31',
        ownership,
      }),
    ),
    ...HELD.map(({ company, vehicle, sponsor, currency, entryDate, exitDate }, i) =>
      row('holding', 'Investments', {
        investmentNumber: `FA-00${String(i + 1)}`,
        company,
        vehicle,
        sponsor,
        currency: said(currency),
        dealType: vehicle === THREE ? 'deal_type.cv_single_asset' : 'deal_type.co_invest_equity',
        entryDate,
        exitDate: exitDate ?? null,
      }),
    ),
    ...FUNDS.map(({ fund, sponsor, currency, committed, vintage }) =>
      row('commitment', 'Commitments', {
        vehicle: PROGRAM,
        fund,
        sponsor,
        vintage,
        currency: said(currency),
        committed: money(committed, currency),
        commitmentDate: '2023-02-28',
      }),
    ),
    ...HELD.flatMap(({ company, vehicle, currency, flows }) =>
      flows.map(([date, type, amount]) =>
        row('cash_flow', 'Cash flows', {
          date,
          company,
          vehicle,
          flowType: `flow_type.${type}`,
          amount: money(amount, currency, date),
          currency: said(currency),
        }),
      ),
    ),
    ...FUNDS.map(({ fund, currency, called }) =>
      row('cash_flow', 'Cash flows', {
        date: '2023-09-29',
        fund,
        vehicle: PROGRAM,
        flowType: 'flow_type.contribution',
        amount: money(called, currency, '2023-09-29'),
        currency: said(currency),
      }),
    ),
    ...HELD.flatMap(({ company, vehicle, currency, marks }) =>
      Object.entries(marks).map(([asOf, value]) =>
        row('mark', 'Valuations', {
          company,
          vehicle,
          asOf,
          value: money(value, currency, asOf),
          currency: said(currency),
        }),
      ),
    ),
    ...FUNDS.flatMap(({ fund, currency, value }) =>
      ['2023-12-31', LAST].map((asOf) =>
        row('mark', 'Valuations', {
          fund,
          vehicle: PROGRAM,
          asOf,
          value: money(value, currency, asOf),
          currency: said(currency),
        }),
      ),
    ),
    ...HELD.flatMap(({ company, vehicle, currency, company_ = [] }) =>
      company_.map(([periodEnd, ebitda, ev, debt], i) =>
        row('quarter', 'Company figures', {
          company,
          vehicle,
          periodEnd,
          revenueLtm: money(D(ebitda).times(5).toFixed(2), currency),
          ebitdaLtm: money(ebitda, currency),
          ev: money(ev, currency),
          netDebt: money(debt, currency),
          currency: said(currency),
          atEntry: i === 0 ? 'true' : null,
        }),
      ),
    ),
    ...DEALS.map(([deal, dealType, currency, targetCommitment]) =>
      row('deal', 'Deals', {
        name: deal,
        dealType,
        sponsor: 'Sample Fen Capital',
        receivedDate: '2025-05-30',
        currency: said(currency),
        targetCommitment: money(targetCommitment, currency),
      }),
    ),
  ];
}

/** A rate for every day an amount of the book has, for each quarter end and for each date asked for. */
function ratesOfAllDays(worth: Worth): GivenRow[] {
  const days = new Set<string>([...QUARTERS, LAST, ...DATES]);
  for (const { flows, marks, company_ = [] } of HELD) {
    for (const [day] of [...flows, ...company_]) days.add(day);
    for (const day of Object.keys(marks)) days.add(day);
  }
  for (const day of ['2023-09-29', '2024-10-31']) days.add(day);
  return [...days].flatMap((day) =>
    ['EUR', 'SEK', 'KWD'].map((currency) => rate(currency, day, worth(currency, day))),
  );
}

let apart: Harness;
let dollars: Harness;

/** Starts the two books before the tests around it, and ends them after. */
function withBooksAt(worth: Worth): void {
  beforeAll(async () => {
    apart = await startHarness({ emptyBook: true, bookReader: rowsReader });
    dollars = await startHarness({ emptyBook: true, bookReader: rowsReader });
    await takeAndApprove(bookAs(apart, 'ops.one'), [...rowsOf(null), ...ratesOfAllDays(worth)]);
    await takeAndApprove(bookAs(dollars, 'ops.one'), rowsOf(worth));
  });
  afterAll(async () => {
    await apart.close();
    await dollars.close();
  });
}

const bodyOf = async (h: Harness, path: string, who = 'ops.one'): Promise<unknown> =>
  (await h.http().get(`/api/v1${path}`).set('authorization', h.as(who)).expect(200))
    .body as unknown;

/**
 * The words that name a currency or a rate, and what a deal asks for, which stays in its own
 * currency: the only things in which the two books differ.
 */
const OF_CURRENCIES = new Set([
  'converted',
  'currency',
  'inBookCurrency',
  'exchangeRate',
  'targetCommitment',
  'pipeline',
]);
/** An answer without its ids and without those words, each amount written the one way. */
function plain(value: unknown, names: ReadonlyMap<string, string>): unknown {
  if (typeof value === 'string') {
    if (/^-?\d+(\.\d+)?$/.test(value)) return D(value).toString();
    return names.get(value) ?? value;
  }
  if (Array.isArray(value)) {
    return value
      .filter((v) => !(typeof v === 'string' && v.startsWith('Kept in another currency')))
      .filter((v) => (v as { need?: string } | null)?.need !== 'exchange_rate')
      .map((v) => plain(v, names));
  }
  if (value === null || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.entries(value)
      .filter(([key]) => !OF_CURRENCIES.has(key))
      .map(([key, v]) => [key, plain(v, names)]),
  );
}
/** Every id of a book by the name beside it, so that the same record reads the same in both. */
async function namesIn(h: Harness): Promise<Map<string, string>> {
  const rows = await h.runtime.db.query<{ id: string; name: string }>(
    `select id::text, investment_number as name from core.investment
     union all select id::text, name from core.vehicle
     union all select id::text, name from core.sponsor
     union all select id::text, name from core.sponsor_fund
     union all select id::text, name from core.client
     union all select id::text, name from core.portfolio_company
     union all select c.id::text, f.name || ' commitment' from core.commitment c
       join core.sponsor_fund f on f.id = c.sponsor_fund_id
     union all select l.id::text, c.name || ' in ' || v.name from core.lp_commitment l
       join core.client c on c.id = l.client_id join core.vehicle v on v.id = l.vehicle_id
     union all select id::text, name from deal.opportunity`,
  );
  return new Map(rows.map(({ id, name }) => [id, name]));
}
/** The id of a record in each of the two books. */
const idsOf = async (name: string): Promise<[string, string]> => {
  const idIn = async (h: Harness): Promise<string> =>
    [...(await namesIn(h))].find(([, its]) => its === name)?.[0] ?? '';
  return [await idIn(apart), await idIn(dollars)];
};
const both = async (path: string, other = path, who?: string): Promise<[unknown, unknown]> => [
  plain(await bodyOf(apart, path, who), await namesIn(apart)),
  plain(await bodyOf(dollars, other, who), await namesIn(dollars)),
];

/**
 * The sheets of "Everything" that are worked out, their rows in an order that rests on no id. The
 * key of a row is an id of this book, and is left out.
 */
async function workedOut(h: Harness, asOf: string): Promise<Map<string, SheetRow[]>> {
  const file = await takeEverything(h, 'ops.one', asOf);
  const names = await namesIn(h);
  return new Map(
    workedOutIn(file).map((sheet) => [
      sheet,
      rowsUnder(file, sheet)
        .map(({ Key: _key, ...row }) => plain(row, names) as SheetRow)
        .toSorted((a, b) => (JSON.stringify(a) < JSON.stringify(b) ? -1 : 1)),
    ]),
  );
}

/** What a page adds up, ranks or compares is the same in both books, whatever the rates do. */
function saysTheSameInBoth(): void {
  it.each(DATES)('every page that adds up says the same on %s', async (asOf) => {
    for (const path of [
      '/investments',
      '/commitments',
      '/clients',
      '/analytics/summary',
      '/analytics/pacing',
      '/reports/weekly',
      '/data/missing',
    ]) {
      const [mixed, inDollars] = await both(`${path}?asOf=${asOf}`);
      expect(mixed, path).toEqual(inDollars);
    }
  });

  it.each(DATES)(
    'each manager and each vehicle in US dollars says the same on %s',
    async (asOf) => {
      const pages = [
        ...[...new Set([...HELD, ...FUNDS].map(({ sponsor }) => sponsor))].map(
          (name) => ['sponsors', name] as const,
        ),
        ...[ONE, TWO, PROGRAM].map((name) => ['vehicles', name] as const),
      ];
      for (const [kind, name] of pages) {
        const [here, there] = await idsOf(name);
        const [mixed, inDollars] = await both(
          `/${kind}/${here}?asOf=${asOf}`,
          `/${kind}/${there}?asOf=${asOf}`,
        );
        expect(mixed, name).toEqual(inDollars);
      }
    },
  );

  it('a position beside its figures in US dollars says what it says in the book of dollars', async () => {
    for (const { company, currency } of HELD) {
      const number = `FA-00${String(HELD.findIndex((held) => held.company === company) + 1)}`;
      const [here, there] = await idsOf(number);
      const own = investmentDetail.parse(await bodyOf(apart, `/investments/${here}`));
      const inDollars = investmentDetail.parse(await bodyOf(dollars, `/investments/${there}`));
      const figures = ({
        invested,
        distributions,
        nav,
        grossMoic,
        grossIrr,
        irrFlag,
      }: Pick<
        InvestmentDetail,
        'invested' | 'distributions' | 'nav' | 'grossMoic' | 'grossIrr' | 'irrFlag'
      >): (string | null)[] => [invested, distributions, nav, grossMoic, grossIrr, irrFlag];
      expect(own.currency, company).toBe(currency === 'USD' ? undefined : currency);
      expect(figures(own.inBookCurrency ?? own), company).toEqual(figures(inDollars));
    }
  });

  it.each(DATES)('the file with everything says the same on %s', async (asOf) => {
    const [mixed, inDollars] = [await workedOut(apart, asOf), await workedOut(dollars, asOf)];
    const said: string[] = [];
    for (const [sheet, rows] of mixed) {
      // A vehicle has its figures in the currency it is kept in, as on its page.
      const isInDollars = ({ Vehicle }: SheetRow): boolean =>
        sheet !== 'Vehicle figures' || Vehicle !== THREE;
      const own = ({ 'Kept in': _keptIn, ...row }: SheetRow): SheetRow => row;
      expect(rows.filter(isInDollars).map(own), sheet).toEqual(
        inDollars.get(sheet)?.filter(isInDollars).map(own),
      );
      // Whoever adds up a column adds up one currency, and every row says which.
      expect(new Set(rows.filter(isInDollars).map((row) => row.Currency)), sheet).toEqual(
        new Set(['USD']),
      );
      said.push(...rows.flatMap((row) => row['Kept in'] ?? []));
    }
    expect([...new Set(said)].toSorted()).toEqual(['EUR', 'KWD', 'SEK', 'USD']);
  });

  it.each(DATES)('and has a vehicle in the currency of its page on %s', async (asOf) => {
    const [id] = await idsOf(THREE);
    const page = vehicleDetail.parse(await bodyOf(apart, `/vehicles/${id}?asOf=${asOf}`));
    const { invested, distributions, nav, dpi, rvpi, tvpi, grossIrr } = page.metrics;
    const rows = (await workedOut(apart, asOf)).get('Vehicle figures') ?? [];
    expect(rows.find(({ Vehicle }) => Vehicle === THREE)).toMatchObject(
      plain(
        {
          Currency: 'KWD',
          'Committed by clients': page.lpCommitmentsTotal,
          Invested: invested,
          Distributions: distributions,
          NAV: nav,
          DPI: dpi,
          RVPI: rvpi,
          TVPI: tvpi,
          'Gross IRR': grossIrr,
        },
        new Map(),
      ) as SheetRow,
    );
  });

  it('scores a deal by the same size against what we hold', async () => {
    for (const [name] of DEALS) {
      const [here, there] = await idsOf(name);
      const [mixed, inDollars] = await both(
        `/opportunities/${here}/fit`,
        `/opportunities/${there}/fit`,
        'deal.one',
      );
      expect(mixed, name).toEqual(inDollars);
    }
  });
}

describe('four currencies at rates far apart, and the same book in US dollars', () => {
  withBooksAt(still);
  saysTheSameInBoth();

  it.each(DATES)('the watchlist says the same on %s', async (asOf) => {
    const [mixed, inDollars] = await both(`/monitoring/watchlist?asOf=${asOf}`);
    expect(mixed).toEqual(inDollars);
  });

  it.each(DATES)('a vehicle kept in another currency says it in its own on %s', async (asOf) => {
    const [here, there] = await idsOf(THREE);
    const own = vehicleDetail.parse(await bodyOf(apart, `/vehicles/${here}?asOf=${asOf}`));
    const inDollars = vehicleDetail.parse(await bodyOf(dollars, `/vehicles/${there}?asOf=${asOf}`));
    expect(own.currency).toBe('KWD');
    const { invested, distributions, nav, ...ratios } = own.metrics;
    const worth = (amount: string | null): string | null =>
      amount === null ? null : D(amount).times(150).toFixed(6);
    const said = inDollars.metrics;
    expect([invested, distributions, nav].map(worth)).toEqual(
      [said.invested, said.distributions, said.nav].map((a) =>
        a === null ? null : D(a).toFixed(6),
      ),
    );
    for (const key of ['dpi', 'rvpi', 'tvpi', 'grossMoic', 'grossIrr'] as const)
      expect(ratios[key] === null ? null : Number(ratios[key]).toFixed(8), key).toBe(
        said[key] === null ? null : Number(said[key]).toFixed(8),
      );
    expect(own.navSeries.map((p) => worth(p.value))).toEqual(
      inDollars.navSeries.map((p) => (p.value === null ? null : D(p.value).toFixed(6))),
    );
  });

  it.each(DATES)(
    'splits our gain by the same drivers on %s, and the rate did nothing',
    async (asOf) => {
      const read = async (h: Harness) =>
        valueCreation.parse(await bodyOf(h, `/analytics/value-creation?asOf=${asOf}`));
      const [mixed, inDollars] = [await read(apart), await read(dollars)];
      // What the company says of itself stays in the currency it reports in: only our side is
      // compared, its parts to the hundredth of a cent (each travels at ten places in its own).
      type Parts = (typeof mixed)['portfolio']['gainByDriver'];
      const parts = (split: Parts): unknown =>
        split === null
          ? null
          : Object.entries(split)
              .filter(([driver]) => driver !== 'exchangeRate')
              .map(([driver, part]) => [driver, D(part ?? '0').toFixed(4)]);
      const ours = (view: typeof mixed, names: Map<string, string>): unknown =>
        plain(
          {
            ...view,
            portfolio: { ...view.portfolio, gainByDriver: parts(view.portfolio.gainByDriver) },
            positions: view.positions.map(
              ({ entry: _entry, current: _current, bridge: _, ...our }) => ({
                ...our,
                growth: { ...our.growth, netDebtChange: null },
                gainByDriver: parts(our.gainByDriver),
              }),
            ),
          },
          names,
        );
      expect(ours(mixed, await namesIn(apart))).toEqual(ours(inDollars, await namesIn(dollars)));
      const split = mixed.positions.filter(
        (p) => p.converted !== undefined && p.gainByDriver !== null,
      );
      expect(split.map((p) => p.gainByDriver?.exchangeRate)).toEqual(split.map(() => '0'));
      if (asOf === AS_OF) expect(split).toHaveLength(3);
    },
  );

  it('keeps what the deals of the pipeline ask for apart by currency, and adds no two', async () => {
    const { pipeline } = weeklyReport.parse(await bodyOf(apart, `/reports/weekly?asOf=${AS_OF}`));
    expect(pipeline?.stages.find(({ stage }) => stage === 'Sourced')?.totals).toEqual([
      { currency: 'EUR', total: '24000000' },
      { currency: 'SEK', total: '90000000' },
    ]);
  });

  it('has no record in another currency than what it belongs to, the closed deals included', async () => {
    expect(await recordsInAnotherCurrency(apart)).toEqual([]);
  });
});

describe('the same two books at rates that move from day to day', () => {
  withBooksAt(moving);
  saysTheSameInBoth();

  it('holds a value against the one before it in its own currency, whatever the rate did', async () => {
    const watched = async (h: Harness): Promise<unknown> => {
      const { items } = watchlist.parse(await bodyOf(h, `/monitoring/watchlist?asOf=${AS_OF}`));
      const flags = items.flatMap((item) => item.flags);
      return flags.filter(({ code }) => code === 'markdown').map(({ value }) => value);
    };
    // From 120 to 80 million kronor. In dollars the rate of the day took a hundredth more.
    expect(await watched(apart)).toEqual(['-0.3333333333']);
    expect(await watched(dollars)).toEqual(['-0.34']);
  });

  it.each(DATES)(
    'a vehicle kept in another currency adds up each amount at the rate of its own day on %s',
    async (asOf) => {
      const [id] = await idsOf(THREE);
      const { metrics } = vehicleDetail.parse(await bodyOf(apart, `/vehicles/${id}?asOf=${asOf}`));
      const inDinars = (amount: string, currency: string, day: string): ReturnType<typeof D> =>
        D(amount).times(moving(currency, day)).div(moving('KWD', day));
      const held = HELD.filter(({ vehicle }) => vehicle === THREE);
      const paid = (type: string): string =>
        held
          .flatMap(({ currency, flows }) =>
            flows
              .filter(([day, its]) => its === type && day <= asOf)
              .map(([day, , amount]) => inDinars(amount, currency, day)),
          )
          .reduce((sum, amount) => sum.plus(amount), D('0'))
          .toFixed(6);
      const worth = held
        .filter(({ exitDate = AS_OF }) => exitDate >= asOf)
        .map(({ currency, marks }) => {
          const [day, value] = Object.entries(marks).findLast(([on]) => on <= asOf) ?? ['', '0'];
          return inDinars(value, currency, day);
        })
        .reduce((sum, amount) => sum.plus(amount), D('0'))
        .toFixed(6);
      const { invested, distributions, nav } = metrics;
      expect([invested, distributions, nav].map((a) => D(a ?? '-1').toFixed(6))).toEqual([
        paid(IN),
        paid(OUT),
        worth,
      ]);
    },
  );
});
