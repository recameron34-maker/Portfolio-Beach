import { and, asc, eq, lte, sql } from 'drizzle-orm';
import {
  ZERO,
  containingQuarterEnd,
  exchanged,
  latestQuarterEndOnOrBefore,
  nextQuarterEnd,
  ratesMissing,
  summarizeFlows,
  toSignedFlows,
} from '@pb/calc';
import type { Decimal, DecimalInput, Exchanged, RateNeeded } from '@pb/calc';
import {
  BOOK_RECORDS_AT_ONCE,
  CURRENCY_COLUMN,
  KEPT_IN_COLUMN,
  RELATION_KINDS,
} from '@pb/contracts';
import type {
  BookKind,
  BookRecord,
  DataSheet,
  PooledMetrics,
  RatesMissing,
  SeriesPoint,
  ValueKind,
} from '@pb/contracts';
import { schema } from '@pb/db';
import type { Tx } from '@pb/db';
import {
  BOOK_KIND_ORDER,
  BOOK_KIND_SPECS,
  bookField,
  countryNameOf,
  valueKindOf,
} from '@pb/validation';
import type { BookField, BookLists } from '@pb/validation';
import { loadRecords } from '../book/records.js';
import { sponsorFundCount, vehicleLpCommitmentTotal } from '../common/subqueries.js';
import { commitmentTotals, loadCommitments } from '../portfolio/commitments.js';
import type { LoadedCommitment } from '../portfolio/commitments.js';
import { figuresInput, loadInvestmentsWithMetrics } from '../portfolio/loaders.js';
import type { FlowRow } from '../portfolio/metrics.js';
import type { LoadedPosition } from '../portfolio/loaders.js';
import { askedIn, loadExchange, ratesInWords } from '../portfolio/money.js';
import type { BookCurrency } from '../portfolio/money.js';
import {
  isEntryDateKnown,
  lockedNavSeries,
  pooledPositionMetrics,
  str,
  typedFlows,
} from '../portfolio/metrics.js';
import { committedAsAsked, shareOf } from '../vehicles/vehicles.service.js';

/*
 * "Everything, for your own models" (decision 0041, D31), sheet by sheet: what the portal works out
 * from the record as of a date, and then the record itself. Each sheet asks what the pages ask, by
 * the same loaders and as the person who takes the file, so it holds what their pages show and
 * nothing beside it.
 *
 * The names are a promise to every model that finds its figures by them: a released sheet or column
 * keeps its name and its place, and a new one comes after it. The test that has them written down
 * (test/everything.test.ts) fails when one changes, and when a new one is not written down yet.
 */
export const EVERYTHING_VERSION = 1;

/** What the sheets are filled from: one reader's own, read once in one transaction. */
export interface Read {
  tx: Tx;
  asOf: string;
  today: string;
  /** The time zone a moment on record becomes a day in. */
  zone: string;
  /** How far a period end may sit from its quarter end (definitions.priorYearPeriodEndToleranceDays). */
  toleranceDays: number;
  lists: BookLists;
  /** What each term of the taxonomy is called, by its code. */
  terms: ReadonlyMap<string, string>;
  /** What every amount below is in, as on each page over more than one vehicle (docs/08 rule 19.2). */
  inBook: BookCurrency;
  positions: readonly LoadedPosition[];
  commitments: readonly LoadedCommitment[];
}

type Value = string | number | null | undefined;
/** A column: its name for good, how its value is written, what it holds, and the value in a row. */
type Column<Row> = readonly [
  name: string,
  kind: ValueKind,
  says: string,
  of: (row: Row, read: Read) => Value,
];

export interface Sheet extends DataSheet {
  /** The list of the portal whose readers read this sheet, by its route. */
  route: string;
  /** The kind of record it holds: not everyone who reads the records reads each of them. */
  kind?: BookKind;
  lines: (read: Read) => Promise<(string | null)[][]>;
}

function sheetOf<Row>(
  { name, says, route, kind }: Pick<Sheet, 'name' | 'says' | 'route' | 'kind'>,
  columns: readonly Column<Row>[],
  rowsOf: (read: Read) => Promise<readonly Row[]> | readonly Row[],
): Sheet {
  return {
    name,
    says,
    route,
    ...(kind === undefined ? {} : { kind }),
    columns: columns.map(([column, kind, holds]) => ({ name: column, kind, says: holds })),
    lines: async (read) =>
      (await rowsOf(read)).map((row) =>
        columns.map(([, , , of]) => {
          const value = of(row, read);
          return value === null || value === undefined || value === '' ? null : String(value);
        }),
      ),
  };
}

const KEY_SAYS = 'The same in every file, whatever the row is called: what a model finds it by.';
const AS_OF_SAYS = 'The day every figure of the row is worked out at.';
const termOf = (code: string | null, { terms }: Read): string | null =>
  code === null ? null : (terms.get(code) ?? code);
const nameOfCountry = (code: string | null): string | null =>
  code === null ? null : countryNameOf(code);

/* ---- What the portal works out ---- */

/** A return that is open or means little stays out of a column of figures, and its reason stands beside it. */
const NO_IRR: Readonly<Record<NonNullable<PooledMetrics['irrFlag']>, string>> = {
  short_period: 'Not meaningful: the cash flows cover less than a year',
  multiple_irr: 'Not meaningful: more than one rate solves it',
  no_root: 'No rate solves it',
  same_sign: 'The cash flows all go one way',
  insufficient_flows: 'Too few cash flows',
  no_convergence: 'No rate was found',
  no_valuation: 'Something still held has no Locked value',
  payments_missing: 'A payment is missing from the record',
  undated_flows: 'Payments are known only as totals, without their dates',
  rate_missing: 'An exchange rate is missing from the record',
};
interface Return {
  irr: string | null;
  irrFlag: PooledMetrics['irrFlag'];
}
const irrColumns = <Row>(name: string, of: (row: Row) => Return): Column<Row>[] => [
  [
    name,
    'percent',
    'A year, over the dated cash flows and the value. Empty with a reason in the next column.',
    (row) => (of(row).irrFlag === null ? of(row).irr : null),
  ],
  [
    'Why there is no IRR',
    'text',
    'Said where the IRR is empty.',
    (row) => {
      const { irrFlag } = of(row);
      return irrFlag === null ? null : NO_IRR[irrFlag];
    },
  ],
];

/** What figures wait for that are on record in another currency (docs/08 rules 19.5 and 19.6). */
interface Waiting {
  ratesMissing?: readonly RatesMissing[] | undefined;
  /** Payments known as a total alone, which no rate fits: that there are, or of how many. */
  withoutDay?: true | number | undefined;
}
type AllWaiting = readonly (Waiting | null | undefined)[];
function whyNotConverted(waiting: AllWaiting): string | null {
  const needed = waiting.flatMap((one) =>
    (one?.ratesMissing ?? []).flatMap(({ currency, days }) =>
      days.map((day) => ({ currency, day })),
    ),
  );
  const why = [
    ...(needed.length === 0 ? [] : [`No exchange rate for ${ratesInWords(ratesMissing(needed))}`]),
    ...(waiting.some((one) => Boolean(one?.withoutDay)) ? [NO_IRR.undated_flows] : []),
  ];
  return why.length === 0 ? null : why.join('. ');
}
const notConverted = <Row>(waits: (row: Row) => AllWaiting): Column<Row> => [
  'Not converted because',
  'text',
  'Said where a figure is empty that is on record in another currency: the exchange rates that are missing, each with its day, or payments whose days nobody gave.',
  (row) => whyNotConverted(waits(row)),
];
/**
 * The last columns of a sheet whose rows are of more than one vehicle. Its amounts are in one
 * currency, so that whoever adds up a column adds up no two, and beside them stands what the
 * record of a row is kept in.
 */
const inTheBooksCurrency = <Row>(
  waits: (row: Row) => AllWaiting,
  keptIn: ((row: Row) => string) | null,
): Column<Row>[] => [
  [
    CURRENCY_COLUMN,
    'text',
    'What the amounts of the row are in, as its code.',
    (_row, { inBook }) => inBook.currency,
  ],
  ...(keptIn === null
    ? []
    : [
        [
          KEPT_IN_COLUMN,
          'text',
          'The currency of the record itself, as its code. Where that is another one, each payment and each value counts at the exchange rate of its own day, and what is still open at the last one on record by the day.',
          keptIn,
        ] satisfies Column<Row>,
      ]),
  notConverted(waits),
];

const PAYMENTS = {
  dated: 'Each one on record',
  stated: 'As a statement or a schedule totals them',
  missing: 'Some are missing from the record',
} as const;
const PAYMENTS_SAYS =
  'How the payments behind the figures are known: each one on record, as a statement or a schedule totals them, or some are missing.';

const POSITIONS = sheetOf<LoadedPosition>(
  {
    name: 'Positions',
    says: 'One investment of one vehicle, as it stands on the day.',
    route: '/investments',
  },
  [
    ['Key', 'text', KEY_SAYS, ({ row }) => row.id],
    ['As of', 'day', AS_OF_SAYS, (_p, { asOf }) => asOf],
    ['Investment number', 'text', 'Our number for it.', ({ row }) => row.investmentNumber],
    ['Company', 'text', 'What was invested in.', ({ row }) => row.companyName],
    ['Vehicle', 'text', 'Our fund or account that holds it.', ({ row }) => row.vehicleName],
    ['Sponsor', 'text', 'The manager behind it.', ({ row }) => row.sponsorName],
    [
      'Sponsor fund',
      'text',
      "The manager's fund, where one is on record.",
      ({ row }) => row.sponsorFundName,
    ],
    ['Deal type', 'text', 'A term of the taxonomy.', ({ row }, read) => termOf(row.dealType, read)],
    ['Sector', 'text', 'A term of the taxonomy.', ({ row }, read) => termOf(row.sector, read)],
    [
      'Geography',
      'text',
      'A term of the taxonomy.',
      ({ row }, read) => termOf(row.geography, read),
    ],
    [
      'Fund strategy',
      'text',
      'Of a position that is a fund; empty for a company.',
      ({ summary }, read) => termOf(summary.fundStrategy ?? null, read),
    ],
    ['City', 'text', 'Where the head office of the company is.', ({ summary }) => summary.hq?.city],
    [
      'Country',
      'text',
      'Where the head office of the company is.',
      ({ summary }) => nameOfCountry(summary.hq?.country ?? null),
    ],
    [
      'Vintage',
      'year',
      'The year of the investment date.',
      ({ summary }) => (summary.entryDateKnown ? summary.vintage : null),
    ],
    [
      'Investment date',
      'day',
      'Empty where nobody gave it and the payments do not show it.',
      ({ summary }) => (summary.entryDateKnown ? summary.entryDate : null),
    ],
    ['Exit date', 'day', 'Empty while it is held.', ({ row }) => row.exitDate],
    [
      'Status',
      'text',
      'Active or Realized, on the day.',
      ({ row }) => (row.isActive ? 'Active' : 'Realized'),
    ],
    [
      'Years held',
      'number',
      'To the day, or to the exit.',
      ({ summary }) => summary.holdingPeriodYears,
    ],
    [
      'Invested',
      'money',
      'Everything paid in by the day, fees and expenses aside.',
      ({ summary }) => summary.invested,
    ],
    [
      'Distributions',
      'money',
      'Everything received by the day.',
      ({ summary }) => summary.distributions,
    ],
    [
      'NAV',
      'money',
      'Our value on the day: the latest Locked value with the cash that moved since. 0 once realized.',
      ({ summary }) => summary.nav,
    ],
    [
      'Value reported for',
      'day',
      'The date of that Locked value.',
      ({ summary }) => summary.reported?.date,
    ],
    [
      'Value reported',
      'money',
      'That Locked value, before the cash since.',
      ({ summary }) => summary.reported?.amount,
    ],
    [
      'Gross MOIC',
      'multiple',
      'What came back and the NAV, over what was paid in.',
      ({ summary }) => summary.grossMoic,
    ],
    ...irrColumns<LoadedPosition>('Gross IRR', ({ summary }) => ({
      irr: summary.grossIrr,
      irrFlag: summary.irrFlag,
    })),
    ['Payments', 'text', PAYMENTS_SAYS, ({ summary }) => PAYMENTS[summary.payments]],
    [
      'Company key',
      'text',
      'The key of its row on the sheet Companies.',
      ({ row }) => row.companyId,
    ],
    [
      'Vehicle key',
      'text',
      'The key of its row on the sheets of vehicles.',
      ({ row }) => row.vehicleId,
    ],
    [
      'Sponsor key',
      'text',
      'The key of its row on the sheets of sponsors.',
      ({ row }) => row.sponsorId,
    ],
    [
      'Sponsor fund key',
      'text',
      'The key of its row on the sheet Sponsor funds.',
      ({ row }) => row.sponsorFundId,
    ],
    [
      'Commitment key',
      'text',
      'The key of its row on the sheets of commitments, for a position that is a fund.',
      ({ row }) => row.commitmentId,
    ],
    ...inTheBooksCurrency<LoadedPosition>(
      ({ summary }) => [summary.converted],
      ({ row }) => row.currency,
    ),
  ],
  ({ positions }) => positions,
);

/** The figures of a set of positions together, the same columns for a vehicle and for a sponsor. */
const pooledColumns = <Row extends { pooled: PooledMetrics; held: number }>(): Column<Row>[] => [
  ['Positions', 'count', 'How many the figures are over.', ({ pooled }) => pooled.count],
  ['Positions held', 'count', 'Those not exited by the day.', ({ held }) => held],
  [
    'Invested',
    'money',
    'Everything paid in to the positions. Empty where a payment of one is missing.',
    ({ pooled }) => pooled.invested,
  ],
  [
    'Distributions',
    'money',
    'Everything received from the positions. Empty where a payment of one is missing.',
    ({ pooled }) => pooled.distributions,
  ],
  [
    'NAV',
    'money',
    'The values of the positions on the day. Empty where one still held has no Locked value.',
    ({ pooled }) => pooled.nav,
  ],
  ['DPI', 'multiple', 'Distributions over invested.', ({ pooled }) => pooled.dpi],
  ['RVPI', 'multiple', 'NAV over invested.', ({ pooled }) => pooled.rvpi],
  ['TVPI', 'multiple', 'Distributions and NAV over invested.', ({ pooled }) => pooled.tvpi],
  ...irrColumns<Row>('Gross IRR', ({ pooled }) => ({
    irr: pooled.grossIrr,
    irrFlag: pooled.irrFlag,
  })),
];

/** The positions of each, pooled as its page pools them; one without any has nothing to pool. */
function poolBy(
  { positions, asOf }: Read,
  of: (position: LoadedPosition) => string,
): (id: string) => { pooled: PooledMetrics; held: number } {
  const sets = new Map<string, LoadedPosition[]>();
  for (const position of positions) {
    const set = sets.get(of(position));
    if (set === undefined) sets.set(of(position), [position]);
    else set.push(position);
  }
  return (id) => {
    const set = sets.get(id) ?? [];
    return {
      pooled: pooledPositionMetrics(set.map(figuresInput), asOf),
      held: set.filter(({ row }) => row.isActive).length,
    };
  };
}

/** What our vehicles committed to funds, added up as on every page, and what of it waits for a rate. */
const committed = ({ commitments }: Read, isOf: (commitment: LoadedCommitment) => boolean) => {
  const rows = commitments.filter(isOf).map(({ row }) => row);
  return { ...commitmentTotals(rows), waits: rows.map(({ converted }) => converted) };
};
/** What the figures of a vehicle or a sponsor wait for: those of its positions and its commitments. */
const poolWaits = ({
  pooled,
  toFunds,
}: {
  pooled: PooledMetrics;
  toFunds: ReturnType<typeof committed>;
}): AllWaiting => [pooled.coverage, ...toFunds.waits];

/** The same book in the currency that some vehicles are kept in, and only what is in those. */
async function ofVehiclesKeptIn(currency: string, read: Read): Promise<Read> {
  const { tx, asOf, inBook } = read;
  if (currency === inBook.currency) return read;
  const asked = askedIn(inBook, currency);
  const isKeptIn = eq(schema.vehicle.currency, currency);
  return {
    ...read,
    positions: await loadInvestmentsWithMetrics(tx, asOf, asked, isKeptIn),
    commitments: await loadCommitments(tx, asOf, asked, isKeptIn),
  };
}
/** The figures of each vehicle, as on its page in the currency it is kept in. */
const vehicleFigures = (read: Read) => {
  const poolOf = poolBy(read, ({ row }) => row.vehicleId);
  return (id: string) => ({
    ...poolOf(id),
    toFunds: committed(read, ({ row: { vehicleId } }) => vehicleId === id),
  });
};

async function vehiclesOf(read: Read) {
  const v = schema.vehicle;
  const rows = await read.tx
    .select({
      id: v.id,
      name: v.name,
      vehicleType: v.vehicleType,
      vintage: v.vintage,
      currency: v.currency,
      finalCloseDate: v.finalCloseDate,
      fromClients: vehicleLpCommitmentTotal,
    })
    .from(v)
    .orderBy(asc(v.name), asc(v.id));
  const figuresIn = new Map<string, ReturnType<typeof vehicleFigures>>();
  for (const { currency } of rows)
    if (!figuresIn.has(currency))
      figuresIn.set(currency, vehicleFigures(await ofVehiclesKeptIn(currency, read)));
  return rows.map((row) => ({ ...row, ...figuresIn.get(row.currency)!(row.id) }));
}
const VEHICLE_FIGURES = sheetOf<Awaited<ReturnType<typeof vehiclesOf>>[number]>(
  {
    name: 'Vehicle figures',
    says: 'One of our funds or accounts, with the figures of its positions together on the day.',
    route: '/vehicles',
  },
  [
    ['Key', 'text', KEY_SAYS, ({ id }) => id],
    ['As of', 'day', AS_OF_SAYS, (_v, { asOf }) => asOf],
    ['Vehicle', 'text', 'What it is called.', ({ name }) => name],
    [
      'Type',
      'text',
      'A term of the taxonomy.',
      ({ vehicleType }, read) => termOf(vehicleType, read),
    ],
    ['Vintage', 'year', 'The year of its first closing.', ({ vintage }) => vintage],
    [
      CURRENCY_COLUMN,
      'text',
      'The currency it keeps its books in, as its code: every amount of the row is in it.',
      ({ currency }) => currency,
    ],
    [
      'Final close',
      'day',
      'Empty while it is open to clients.',
      ({ finalCloseDate }) => finalCloseDate,
    ],
    [
      'Committed by clients',
      'money',
      'What the clients you may read committed to it. Empty for a reader of no client.',
      ({ fromClients }) => fromClients,
    ],
    [
      'Committed to funds',
      'money',
      "What it committed to sponsors' funds.",
      ({ toFunds }) => toFunds.amount,
    ],
    [
      'Called by funds',
      'money',
      'What those funds called by the day.',
      ({ toFunds }) => toFunds.called,
    ],
    [
      'Distributed by funds',
      'money',
      'What those funds paid back by the day.',
      ({ toFunds }) => toFunds.distributed,
    ],
    [
      'Unfunded to funds',
      'money',
      'What those funds may still call.',
      ({ toFunds }) => toFunds.unfunded,
    ],
    ...pooledColumns<Awaited<ReturnType<typeof vehiclesOf>>[number]>(),
    notConverted(poolWaits),
  ],
  vehiclesOf,
);

async function sponsorsOf(read: Read) {
  const s = schema.sponsor;
  const rows = await read.tx
    .select({
      id: s.id,
      name: s.name,
      tier: s.tier,
      hqGeography: s.hqGeography,
      funds: sponsorFundCount,
    })
    .from(s)
    .orderBy(asc(s.name), asc(s.id));
  const poolOf = poolBy(read, ({ row }) => row.sponsorId);
  return rows.map((row) => ({
    ...row,
    ...poolOf(row.id),
    toFunds: committed(read, ({ row: { sponsorId } }) => sponsorId === row.id),
  }));
}
const SPONSOR_FIGURES = sheetOf<Awaited<ReturnType<typeof sponsorsOf>>[number]>(
  {
    name: 'Sponsor figures',
    says: 'One manager, with the figures of our positions with it together on the day.',
    route: '/sponsors',
  },
  [
    ['Key', 'text', KEY_SAYS, ({ id }) => id],
    ['As of', 'day', AS_OF_SAYS, (_s, { asOf }) => asOf],
    ['Sponsor', 'text', 'What it is called.', ({ name }) => name],
    ['Tier', 'text', 'A term of the taxonomy.', ({ tier }, read) => termOf(tier, read)],
    [
      'Headquarters region',
      'text',
      'A term of the taxonomy.',
      ({ hqGeography }, read) => termOf(hqGeography, read),
    ],
    ['Funds', 'count', 'How many of its funds are on record.', ({ funds }) => funds],
    [
      'Committed to its funds',
      'money',
      'What our vehicles and accounts committed.',
      ({ toFunds }) => toFunds.amount,
    ],
    [
      'Called by its funds',
      'money',
      'What its funds called by the day.',
      ({ toFunds }) => toFunds.called,
    ],
    [
      'Distributed by its funds',
      'money',
      'What its funds paid back by the day.',
      ({ toFunds }) => toFunds.distributed,
    ],
    [
      'Unfunded to its funds',
      'money',
      'What its funds may still call.',
      ({ toFunds }) => toFunds.unfunded,
    ],
    ...pooledColumns<Awaited<ReturnType<typeof sponsorsOf>>[number]>(),
    ...inTheBooksCurrency(poolWaits, null),
  ],
  sponsorsOf,
);

async function clientSharesOf(read: Read) {
  const l = schema.lpCommitment;
  const rows = await read.tx
    .select({
      id: l.id,
      clientId: l.clientId,
      clientName: schema.client.name,
      vehicleId: l.vehicleId,
      vehicleName: schema.vehicle.name,
      amount: l.amount,
      currency: l.currency,
      closingNumber: l.closingNumber,
      ownershipPct: l.ownershipPct,
      commitmentDate: l.commitmentDate,
    })
    .from(l)
    .innerJoin(schema.client, eq(schema.client.id, l.clientId))
    .innerJoin(schema.vehicle, eq(schema.vehicle.id, l.vehicleId))
    .orderBy(asc(schema.client.name), asc(schema.vehicle.name), asc(l.closingNumber), asc(l.id));
  const poolOf = poolBy(read, ({ row }) => row.vehicleId);
  const pools = new Map<string, PooledMetrics>();
  const exchangeFrom = await loadExchange(
    read.tx,
    read.inBook,
    rows.map(({ currency }) => currency),
  );
  return rows.map(({ amount, ...row }) => {
    const pooled = pools.get(row.vehicleId) ?? poolOf(row.vehicleId).pooled;
    pools.set(row.vehicleId, pooled);
    return {
      ...row,
      ...committedAsAsked(amount, read.asOf, exchangeFrom(row.currency)),
      share: shareOf(pooled, row.ownershipPct),
    };
  });
}
const CLIENT_FIGURES = sheetOf<Awaited<ReturnType<typeof clientSharesOf>>[number]>(
  {
    name: 'Client figures',
    says: "One commitment of a client to one of our vehicles, with the client's share of the vehicle's figures on the day.",
    route: '/clients',
  },
  [
    [
      'Key',
      'text',
      `${KEY_SAYS} The key of its row on the sheet Client commitments.`,
      ({ id }) => id,
    ],
    ['As of', 'day', AS_OF_SAYS, (_c, { asOf }) => asOf],
    ['Client', 'text', 'What it is called.', ({ clientName }) => clientName],
    ['Vehicle', 'text', 'Our fund or account.', ({ vehicleName }) => vehicleName],
    ['Closing', 'count', 'The closing it committed in.', ({ closingNumber }) => closingNumber],
    ['Commitment', 'money', 'What it committed.', ({ commitment }) => commitment],
    ['Commitment date', 'day', 'When it committed.', ({ commitmentDate }) => commitmentDate],
    [
      'Share of the vehicle',
      'percent',
      "What every share below is worked out with. Empty until the vehicle's final close.",
      ({ ownershipPct }) => ownershipPct,
    ],
    [
      'Invested',
      'money',
      "The client's share of what was paid in to the positions.",
      ({ share }) => share.invested,
    ],
    [
      'Distributions',
      'money',
      "The client's share of what was received.",
      ({ share }) => share.distributions,
    ],
    ['NAV', 'money', "The client's share of the values on the day.", ({ share }) => share.nav],
    [
      'Gross MOIC',
      'multiple',
      'What came back and the NAV, over what was paid in.',
      ({ share }) => share.grossMoic,
    ],
    ['Client key', 'text', 'The key of its row on the sheet Clients.', ({ clientId }) => clientId],
    [
      'Vehicle key',
      'text',
      'The key of its row on the sheets of vehicles.',
      ({ vehicleId }) => vehicleId,
    ],
    ...inTheBooksCurrency<Awaited<ReturnType<typeof clientSharesOf>>[number]>(
      ({ converted, share }) => [converted, share.coverage],
      ({ currency }) => currency,
    ),
  ],
  clientSharesOf,
);

const COMMITMENT_FIGURES = sheetOf<LoadedCommitment>(
  {
    name: 'Commitment figures',
    says: "One commitment of a vehicle or a client's own account to a sponsor's fund, as it stands on the day.",
    route: '/commitments',
  },
  [
    [
      'Key',
      'text',
      `${KEY_SAYS} The key of its row on the sheet Fund commitments.`,
      ({ row }) => row.id,
    ],
    ['As of', 'day', AS_OF_SAYS, (_c, { asOf }) => asOf],
    ['Vehicle', 'text', 'Our fund or account that committed.', ({ row }) => row.vehicleName],
    ['Sponsor', 'text', 'The manager of the fund.', ({ row }) => row.sponsorName],
    ['Sponsor fund', 'text', "The manager's fund.", ({ row }) => row.sponsorFundName],
    [
      'Client',
      'text',
      "Whose own account it is; empty for a vehicle's commitment.",
      ({ row }) => row.clientName,
    ],
    ['Vintage', 'year', 'Of the fund.', ({ row }) => row.vintage],
    [
      'Strategy',
      'text',
      'Of the fund, a term of the taxonomy.',
      ({ row }, read) => termOf(row.strategy, read),
    ],
    ['Commitment', 'money', 'What was committed.', ({ row }) => row.amount],
    [
      'Commitment date',
      'day',
      'Empty where nobody gave it.',
      ({ row }) => (row.commitmentDateKnown ? row.commitmentDate : null),
    ],
    ['Called', 'money', 'What the fund called by the day.', ({ row }) => row.called],
    ['Distributed', 'money', 'What the fund paid back by the day.', ({ row }) => row.distributed],
    ['Recallable', 'money', 'What of that the fund may call again.', ({ row }) => row.recallable],
    ['Unfunded', 'money', 'What the fund may still call.', ({ row }) => row.unfunded],
    [
      'NAV',
      'money',
      'Our value in the fund on the day: the latest value on record with the cash that moved since.',
      ({ row }) => row.nav,
    ],
    ['Value reported for', 'day', 'The date of that value.', ({ row }) => row.reported?.date],
    ['DPI', 'multiple', 'Distributed over called.', ({ row }) => row.dpi],
    ['TVPI', 'multiple', 'Distributed and NAV over called.', ({ row }) => row.tvpi],
    ...irrColumns<LoadedCommitment>('IRR', ({ row }) => ({ irr: row.irr, irrFlag: row.irrFlag })),
    ['Payments', 'text', PAYMENTS_SAYS, ({ row }) => PAYMENTS[row.payments]],
    [
      'Position key',
      'text',
      'The key of its row on the sheet Positions.',
      ({ row }) => row.positionId,
    ],
    [
      'Vehicle key',
      'text',
      'The key of its row on the sheets of vehicles.',
      ({ row }) => row.vehicleId,
    ],
    [
      'Sponsor key',
      'text',
      'The key of its row on the sheets of sponsors.',
      ({ row }) => row.sponsorId,
    ],
    [
      'Sponsor fund key',
      'text',
      'The key of its row on the sheet Sponsor funds.',
      ({ row }) => row.sponsorFundId,
    ],
    ...inTheBooksCurrency<LoadedCommitment>(
      ({ row }) => [row.converted],
      ({ exchange }) => exchange.from,
    ),
  ],
  ({ commitments }) => commitments,
);

/**
 * The NAV of a position at each quarter end it was held on, by the one rule of every NAV by quarter
 * (lockedNavSeries), so the positions of a vehicle add up to the vehicle's own series. Held and not
 * yet valued is a row without a NAV, never a quarter that is not there. Nothing was held yet at a
 * quarter end to come, also in a file as of a later day.
 */
function navByQuarter(
  position: LoadedPosition,
  { asOf, today, toleranceDays }: Read,
): SeriesPoint[] {
  const input = figuresInput(position);
  const { entryDate, exitDate } = input;
  const until = asOf < today ? asOf : today;
  const series = lockedNavSeries([input], until, {
    quarters: Number.MAX_SAFE_INTEGER,
    toleranceDays,
  });
  const valued = new Map(series.map((point) => [point.periodEnd, point]));
  const known = isEntryDateKnown(input, until);
  const first = containingQuarterEnd(
    known || series[0] === undefined || series[0].periodEnd > entryDate
      ? entryDate
      : series[0].periodEnd,
  );
  const last = latestQuarterEndOnOrBefore(until);
  const points: SeriesPoint[] = [];
  for (let at = first; at <= last && (exitDate === null || at < exitDate); at = nextQuarterEnd(at))
    points.push(valued.get(at) ?? { periodEnd: at, value: null });
  return points;
}
const NAV_BY_QUARTER = sheetOf<SeriesPoint & { of: LoadedPosition['row'] }>(
  {
    name: 'NAV by quarter',
    says: "One position at one quarter end it was held on. A vehicle's NAV in this currency is the sum of its rows, and open where one of them is empty.",
    route: '/vehicles/{id}',
  },
  [
    [
      'Key',
      'text',
      'The key of the position and the quarter end, with a space between: the same in every file.',
      ({ of, periodEnd }) => `${of.id} ${periodEnd}`,
    ],
    ['Quarter end', 'day', 'The last day of a calendar quarter.', ({ periodEnd }) => periodEnd],
    ['Investment number', 'text', 'Our number for it.', ({ of }) => of.investmentNumber],
    ['Company', 'text', 'What was invested in.', ({ of }) => of.companyName],
    ['Vehicle', 'text', 'Our fund or account that holds it.', ({ of }) => of.vehicleName],
    [
      'NAV',
      'money',
      'The latest Locked value by the quarter end with the cash that moved since. Empty before the first one.',
      ({ value }) => value,
    ],
    ['Position key', 'text', 'The key of its row on the sheet Positions.', ({ of }) => of.id],
    [
      'Vehicle key',
      'text',
      'The key of its row on the sheets of vehicles.',
      ({ of }) => of.vehicleId,
    ],
    ...inTheBooksCurrency<SeriesPoint & { of: LoadedPosition['row'] }>(
      (point) => [point],
      ({ of }) => of.currency,
    ),
  ],
  (read) =>
    read.positions.flatMap((position) =>
      navByQuarter(position, read).map((point) => ({ ...point, of: position.row })),
    ),
);

interface RunningFlow {
  id: string;
  flow: FlowRow;
  /** What moved, below zero where it left us. Like the totals, open while a rate is missing. */
  signed: Decimal | null;
  paidIn: Decimal | null;
  received: Decimal | null;
  fees: Decimal | null;
  /** The exchange rates that this one waits for, and those before it whose totals it goes on. */
  needed: readonly RateNeeded[];
  keptIn: string;
  of: {
    investmentNumber: string | null;
    company: string | null;
    sponsorFund: string | null;
    vehicle: string;
    client: string | null;
    positionId: string | null;
    commitmentId: string | null;
  };
}

/** A total to date with one more amount: open from the first one on that has no exchange rate. */
const withThis = (before: Decimal | null, { amount }: Exchanged): Decimal | null =>
  before === null || amount === null ? null : before.plus(amount);

/**
 * Every payment on record by the day, each with what was paid in and received up to it. A payment
 * belongs to the position it is keyed by, else to the one its commitment names, else to the
 * commitment (loadPositionFlows), so the last row of a position says what its row on Positions does:
 * each one counts at the exchange rate of its own day (docs/08 rule 19.3).
 */
async function runningFlows({ tx, asOf, positions, commitments }: Read): Promise<RunningFlow[]> {
  const f = schema.cashFlow;
  const flows = await tx
    .select({
      id: f.id,
      investmentId: f.investmentId,
      commitmentId: f.commitmentId,
      flowDate: f.flowDate,
      flowType: f.flowType,
      amount: f.amount,
    })
    .from(f)
    .where(and(eq(f.status, 'record_status.approved'), lte(f.flowDate, asOf)))
    .orderBy(asc(f.flowDate), asc(f.id));
  const positionBy = new Map(positions.map((one) => [one.row.id, one]));
  const commitmentBy = new Map(commitments.map((one) => [one.row.id, one]));
  const totals = new Map<string, Pick<RunningFlow, 'paidIn' | 'received' | 'fees' | 'needed'>>();
  const running: (RunningFlow & { place: string })[] = [];
  for (const { id, investmentId, commitmentId, ...flow } of flows) {
    const its = commitmentId === null ? undefined : commitmentBy.get(commitmentId);
    const commitment = its?.row;
    const positionId = investmentId ?? commitment?.positionId ?? null;
    const held = positionId === null ? undefined : positionBy.get(positionId);
    const position = held?.row;
    // What it belongs to is not this reader's to see, so neither is it.
    const exchange = (positionId === null ? its : held)?.exchange;
    if (exchange === undefined) continue;
    const place = positionId ?? commitment?.id ?? id;
    const put = (amount: DecimalInput): Exchanged => exchanged(amount, flow.flowDate, exchange);
    const typed = typedFlows([flow]);
    const one = summarizeFlows(typed);
    const signed = put(toSignedFlows(typed)[0]?.amount ?? flow.amount);
    const before = totals.get(place) ?? { paidIn: ZERO, received: ZERO, fees: ZERO, needed: [] };
    const after = {
      paidIn: withThis(before.paidIn, put(one.contributions)),
      received: withThis(before.received, put(one.distributions)),
      fees: withThis(before.fees, put(one.feesAndExpenses)),
      needed: [...before.needed, ...signed.needed],
    };
    totals.set(place, after);
    running.push({
      id,
      flow,
      signed: signed.amount,
      ...after,
      keptIn: exchange.from,
      place,
      of: {
        investmentNumber: position?.investmentNumber ?? null,
        company: position?.companyName ?? null,
        sponsorFund: position?.sponsorFundName ?? commitment?.sponsorFundName ?? null,
        vehicle: position?.vehicleName ?? commitment?.vehicleName ?? '',
        client: commitment?.clientName ?? null,
        positionId,
        commitmentId: commitmentId ?? position?.commitmentId ?? null,
      },
    });
  }
  // One place after the other, each from its first payment on.
  const order = new Map([...totals.keys()].map((place, i) => [place, i]));
  return running.sort((a, b) => (order.get(a.place) ?? 0) - (order.get(b.place) ?? 0));
}
const RUNNING_TOTALS = sheetOf<RunningFlow>(
  {
    name: 'Flows with totals',
    says: 'One payment on record by the day, with what was paid in and received up to it, of its position or its commitment.',
    route: '/investments/{id}/performance',
  },
  [
    ['Key', 'text', `${KEY_SAYS} The key of its row on the sheet Cash flows.`, ({ id }) => id],
    ['Date', 'day', 'When it moved.', ({ flow }) => flow.flowDate],
    ['Investment number', 'text', 'Our number for the position.', ({ of }) => of.investmentNumber],
    ['Company', 'text', 'What was invested in.', ({ of }) => of.company],
    [
      'Sponsor fund',
      'text',
      "The manager's fund, where one is on record.",
      ({ of }) => of.sponsorFund,
    ],
    ['Vehicle', 'text', 'Our fund or account.', ({ of }) => of.vehicle],
    [
      'Client',
      'text',
      "Whose own account it moved for; empty for a vehicle's.",
      ({ of }) => of.client,
    ],
    ['Type', 'text', 'A term of the taxonomy.', ({ flow }, read) => termOf(flow.flowType, read)],
    ['Amount', 'money', 'Below zero where it left us.', ({ signed }) => str(signed)],
    [
      'Paid in to date',
      'money',
      'With this one, fees and expenses aside.',
      ({ paidIn }) => str(paidIn),
    ],
    ['Received to date', 'money', 'With this one.', ({ received }) => str(received)],
    [
      'Fees and expenses to date',
      'money',
      'With this one. They count in no multiple.',
      ({ fees }) => str(fees),
    ],
    [
      'Position key',
      'text',
      'The key of its row on the sheet Positions.',
      ({ of }) => of.positionId,
    ],
    [
      'Commitment key',
      'text',
      'The key of its row on the sheets of commitments.',
      ({ of }) => of.commitmentId,
    ],
    ...inTheBooksCurrency<RunningFlow>(
      ({ needed }) => [{ ratesMissing: ratesMissing(needed) }],
      ({ keptIn }) => keptIn,
    ),
  ],
  runningFlows,
);

/* ---- What is on record ---- */

/** Whoever reads the records of the book reads these sheets. */
export const RECORDS_ROUTE = '/book/records/{kind}';

/** What a column of a record is called and, where its field's type does not say it, what it holds. */
type RecordColumn = readonly [name: string, says?: string];
/** The sheet of a kind of record: its name and its columns, by the keys of the fields. */
interface RecordNames {
  name: string;
  columns: Readonly<Record<string, RecordColumn>>;
  /** Those that came once the sheet was released: they stand last, so that none of the others moves. */
  later?: Readonly<Record<string, RecordColumn>>;
  /** Fields only a file or a form has: on record they never hold anything. */
  onlyAsked?: readonly string[];
  /** What else its column "Came from" says. */
  cameFrom?: string;
}

const OUR_NUMBER = 'Our number for the investment.';
const INVESTED_IN = 'What was invested in.';
const OUR_ACCOUNT = 'Our fund or account that holds it.';
const MANAGER = 'The manager behind it.';
const IN_WORDS = 'In the words of whoever recorded it.';
const INVESTMENT_PERIOD_END = 'The last day it can make new investments.';
const TERM_END = 'The day it ends, without extensions.';
const NOT_CONFIRMED = 'A case that waits to be confirmed says so there.';
const CLASS = 'As its documents call it.';
const OWN_ACCOUNT = "Whose own account it is; empty for a vehicle's.";
const AS_STATED =
  'As its source states it: it stands beside our own figure and never in its place.';
const STATED_ON =
  'The latest day anybody stated anything of it. The figures after it are of that day, and one that was not stated for it is empty.';
const STATED: Readonly<Record<string, RecordColumn>> = {
  statedMultiple: ['Stated multiple', AS_STATED],
  statedIrr: ['Stated IRR', AS_STATED],
  note: ['Note', IN_WORDS],
};

const RECORD_NAMES: Readonly<Partial<Record<BookKind, RecordNames>>> = {
  vehicle: {
    name: 'Vehicles',
    columns: {
      vehicle: ['Vehicle', 'What it is called.'],
      vehicleType: ['Type'],
      vintage: ['Vintage', 'The year of its first closing.'],
      currency: ['Currency', 'The currency it keeps its books in, as its code.'],
      finalCloseDate: ['Final close', 'Empty while it is open to clients.'],
      investmentPeriodEnd: ['Investment period end', INVESTMENT_PERIOD_END],
      termEnd: ['Term end', TERM_END],
    },
  },
  client: { name: 'Clients', columns: { client: ['Client', 'What it is called.'] } },
  sponsor: {
    name: 'Sponsors',
    columns: {
      sponsor: ['Sponsor', 'What it is called.'],
      tier: ['Tier'],
      geography: ['Headquarters region'],
      description: ['Description', IN_WORDS],
    },
  },
  fund: {
    name: 'Sponsor funds',
    columns: {
      fund: ['Sponsor fund', 'What it is called.'],
      sponsor: ['Sponsor', MANAGER],
      vintage: ['Vintage', 'The year the fund is counted under.'],
      strategy: ['Strategy'],
      sizeTarget: ['Target size', 'What its manager set out to raise.'],
      sizeHardCap: ['Hard cap', 'The most it may raise.'],
      sizeFinal: ['Final size', 'What it raised.'],
      currency: ['Currency'],
      managementFee: ['Management fee', "A year, as the fund's documents state it."],
      carriedInterest: ['Carried interest', "The manager's share of the profit."],
      preferredReturn: [
        'Preferred return',
        'What investors earn a year before the manager shares in the profit.',
      ],
      investmentPeriodEnd: ['Investment period end', INVESTMENT_PERIOD_END],
      termEnd: ['Term end', TERM_END],
    },
    later: {
      nextRaise: ['Expected to raise next', 'When its manager should be in the market again.'],
      investedShare: ['Share invested', 'How much of the fund is invested.'],
      investedAsOf: ['Invested as of', 'The day of that share.'],
      decidedBy: ['Who decided last time', 'Who took the decision on this fund here.'],
      wantedToSee: ['What they wanted to see', 'What has to have happened before the next fund.'],
    },
  },
  company: {
    name: 'Companies',
    columns: {
      company: ['Company', 'What it is called.'],
      sector: ['Sector'],
      geography: ['Geography'],
      description: ['Description', IN_WORDS],
      alsoKnownAs: ['Also known as', 'Another name that files use for it.'],
      headOfficeCity: ['Head office city', 'Where its head office is.'],
      headOfficeCountry: ['Head office country', 'Where its head office is.'],
    },
  },
  client_commitment: {
    name: 'Client commitments',
    columns: {
      client: ['Client', 'Who committed.'],
      vehicle: ['Vehicle', 'Our fund or account it committed to.'],
      committed: ['Commitment', 'What it committed.'],
      currency: ['Currency'],
      commitmentDate: ['Commitment date', 'When it committed.'],
      closingNumber: ['Closing', 'The closing it committed in, by its number.'],
      ownership: [
        'Share of the vehicle',
        "How much of the vehicle is the client's. Empty until the vehicle's final close.",
      ],
    },
  },
  commitment: {
    name: 'Fund commitments',
    columns: {
      vehicle: ['Vehicle', 'Our fund or account that committed.'],
      fund: ['Sponsor fund', "The manager's fund it committed to."],
      sponsor: ['Sponsor', MANAGER],
      client: ['Client', OWN_ACCOUNT],
      committed: ['Commitment', 'What was committed.'],
      currency: ['Currency'],
      commitmentDate: ['Commitment date', 'When it was made. Empty where nobody gave it.'],
      vintage: ['Vintage', 'Of the fund.'],
      strategy: ['Strategy', 'Of the fund, a term of the taxonomy.'],
      asOf: ['As of', STATED_ON],
      paidIn: ['Paid in to date', 'What the fund called since the start.'],
      distributions: ['Distributions to date', 'What the fund paid back since the start.'],
      recallable: ['Recallable distributions to date', 'What of that the fund may call again.'],
      unfunded: ['Unfunded', 'What the fund may still call.'],
      value: ['Value', 'Our capital account in the fund.'],
      ...STATED,
    },
  },
  holding: {
    name: 'Holdings',
    columns: {
      investmentNumber: ['Investment number', OUR_NUMBER],
      company: ['Company', INVESTED_IN],
      vehicle: ['Vehicle', OUR_ACCOUNT],
      sponsor: ['Sponsor', MANAGER],
      fund: ['Sponsor fund', "The manager's fund, where one is on record."],
      dealType: ['Deal type'],
      entryDate: ['Investment date', 'When it was bought. Empty where nobody gave it.'],
      exitDate: ['Exit date', 'When it was sold. Empty while it is held.'],
      sector: ['Sector'],
      geography: ['Geography'],
      currency: ['Currency'],
      asOf: ['As of', STATED_ON],
      committed: ['Commitment', 'What was committed to it.'],
      cost: ['Cost', 'What is still invested, at cost.'],
      paidIn: ['Paid in to date', 'Everything paid in since the start.'],
      distributions: ['Distributions to date', 'Everything received since the start.'],
      unfunded: ['Unfunded', 'What may still be called for it.'],
      value: ['Value', 'Its fair value.'],
      ownership: ['Ownership', 'How much of the company is ours, as a share of one.'],
      ...STATED,
    },
  },
  fund_holding: {
    name: 'Fund holdings',
    columns: {
      fund: ['Sponsor fund', "The manager's fund that holds it."],
      company: ['Company', 'What it holds.'],
      sponsor: ['Sponsor', MANAGER],
      sector: ['Sector'],
      geography: ['Geography'],
      asOf: [
        'As of',
        'The latest day its figures were stated for. The three after it are of that day.',
      ],
      cost: ["Fund's cost", 'What the whole fund invested in the company, not our part of it.'],
      value: ["Fund's value", "What the whole fund's stake was worth on that day."],
      ownership: ["Fund's ownership", "The fund's share of the company, as a share of one."],
      currency: ['Currency'],
    },
  },
  cash_flow: {
    name: 'Cash flows',
    columns: {
      date: ['Date', 'When it moved.'],
      investmentNumber: ['Investment number', OUR_NUMBER],
      company: ['Company', INVESTED_IN],
      fund: ['Sponsor fund', "The manager's fund, where one is on record."],
      vehicle: ['Vehicle', 'Our fund or account.'],
      client: ['Client', "Whose own account it moved for; empty for a vehicle's."],
      flowType: ['Type'],
      amount: [
        'Amount',
        'Without a sign: the type says which way it went. The sheet Flows with totals has it with one, in the currency of the book.',
      ],
      currency: ['Currency'],
      note: ['Note', IN_WORDS],
    },
    // A file may have a column for each type; a payment on record has its type and one amount.
    onlyAsked: ['contribution', 'distribution', 'recallable', 'fee', 'expense'],
  },
  mark: {
    name: 'Values',
    columns: {
      investmentNumber: ['Investment number', OUR_NUMBER],
      company: ['Company', INVESTED_IN],
      fund: ['Sponsor fund', "The manager's fund, where one is on record."],
      vehicle: ['Vehicle', OUR_ACCOUNT],
      asOf: ['As of', 'The day it is the value on.'],
      value: ['Value', 'What it was worth, as it was approved and Locked.'],
      currency: ['Currency'],
      method: ['Method', 'How it was arrived at, a term of the taxonomy.'],
      note: ['Note', IN_WORDS],
    },
  },
  statement: {
    name: 'Capital account statements',
    columns: {
      investmentNumber: ['Investment number', OUR_NUMBER],
      fund: ['Sponsor fund', "The manager's fund it is about."],
      company: ['Company', 'The company it is about, where it is not about a fund.'],
      vehicle: ['Vehicle', 'Our fund or account it is about.'],
      client: ['Client', OWN_ACCOUNT],
      asOf: ['Period end', 'The last day of the period.'],
      periodStart: ['Period start', 'The first day of the period.'],
      currency: ['Currency'],
      opening: ['Opening balance', 'What the account stood at when the period began.'],
      contributionsInPeriod: ['Contributions in the period', 'What was paid in during the period.'],
      distributionsInPeriod: ['Distributions in the period', 'What was paid out in the period.'],
      feesInPeriod: ['Fees and expenses in the period', 'What was charged in the period.'],
      gainInPeriod: [
        'Net gain or loss in the period',
        'What the account gained in the period, below zero where it lost.',
      ],
      value: ['Closing balance', 'What the account stood at when the period ended.'],
      committed: ['Commitment', 'What we committed, as the statement has it.'],
      paidIn: ['Contributions to date', 'Everything paid in since the start.'],
      distributions: ['Distributions to date', 'Everything paid out since the start.'],
      recallable: ['Recallable distributions to date', 'What of that may be called again.'],
      unfunded: ['Unfunded', 'What may still be called.'],
      ...STATED,
    },
  },
  quarter: {
    name: 'Company quarters',
    columns: {
      investmentNumber: ['Investment number', OUR_NUMBER],
      company: ['Company', 'Whose figures they are.'],
      vehicle: ['Vehicle', OUR_ACCOUNT],
      periodEnd: ['Quarter end'],
      revenueLtm: ['Revenue, last twelve months', 'Of the twelve months to the quarter end.'],
      ebitdaLtm: [
        'EBITDA, last twelve months',
        'Of the twelve months to the quarter end, below zero for a loss.',
      ],
      ev: ['Enterprise value', 'What the whole company was worth, its debt included.'],
      netDebt: ['Net debt', 'What it owed less its cash, below zero where the cash was more.'],
      cash: ['Cash', 'What it held.'],
      totalEquity: ['Total equity value', 'What all of its shares were worth.'],
      currency: ['Currency'],
      commentary: ['Commentary', IN_WORDS],
      atEntry: ['At entry', 'Yes for the one quarter the investment is measured from.'],
    },
  },
  notice: {
    name: 'Capital notices',
    columns: {
      noticeType: ['Type'],
      investmentNumber: ['Investment number', OUR_NUMBER],
      fund: ['Sponsor fund', "The manager's fund it is about."],
      company: ['Company', 'The company it is about, where it is not about a fund.'],
      vehicle: ['Vehicle', 'Our fund or account it was sent to.'],
      issueDate: ['Notice date', 'When it was sent.'],
      dueDate: ['Due date', 'When the money is due.'],
      amount: ['Amount', 'What is called or paid out: the type says which.'],
      currency: ['Currency'],
      note: ['Note', IN_WORDS],
    },
  },
  contact: {
    name: 'Contacts',
    columns: {
      fullName: ['Name', 'What the person is called.'],
      sponsor: ['Sponsor', 'The manager the person works for.'],
      email: ['Email', 'Where the person is written to.'],
      title: ['Title', 'What the person does there.'],
    },
  },
  deal: {
    name: 'Deals',
    columns: {
      name: ['Deal name', 'What we call it.'],
      company: ['Company', 'The company it is about.'],
      sponsor: ['Sponsor', MANAGER],
      fund: ['Sponsor fund', "The manager's fund, where one is on record."],
      dealType: ['Deal type'],
      sector: ['Sector'],
      geography: ['Geography'],
      receivedDate: ['Date received', 'When it reached us.'],
      targetCommitment: ['Target commitment', 'What we aim to commit.'],
      currency: ['Currency'],
      source: ['Source', 'Where it came from, in the words of whoever recorded it.'],
      stage: ['Stage', 'Where it stands in the pipeline, a term of the taxonomy.'],
      note: ['Note', 'What was said when it came to that stage.'],
    },
    later: {
      answerBy: ['Answer by', 'The day the manager wants to hear from us.'],
      expectedClose: ['Expected close', 'When somebody expects it to close.'],
      nextStep: ['Next step', 'What happens next.'],
      owner: ['Deal lead', 'Who leads it.'],
      parkedUntil: ['Parked until', 'The day we look at it again.'],
      strategy: ['Strategy'],
      roundSize: ['Size of the round', 'The whole round, or the whole fund.'],
      offeredAmount: ['Offered to us', 'How much of it we may take.'],
      offeredFee: ['Fee offered', 'The management fee a year.'],
      offeredCarry: ['Carry offered', "The manager's share of our profit."],
      offeredCostShare: ['Our share of costs', "How much of the deal's costs we would carry."],
      termsFrom: ['Terms from', 'The letter or the paper that says so.'],
      previousFund: ['Fund before it', "The same manager's fund before this one, for a new fund."],
      outcome: ['Outcome', 'How it ended: taken or passed. Empty while it is open.'],
      decidedOn: ['Decision date', 'The day it was taken or passed.'],
      passReason: ['Pass reason', 'Why we passed on it, a term of the taxonomy.'],
      askedAmount: ['Amount asked for', 'What we asked for.'],
      receivedAmount: ['Amount received', 'What we were given of it.'],
    },
  },
  base_case: {
    name: 'Base cases',
    columns: {
      investmentNumber: ['Investment number', OUR_NUMBER],
      company: ['Company', INVESTED_IN],
      vehicle: ['Vehicle', OUR_ACCOUNT],
      caseDate: ['Case date', 'The day the case was made.'],
      plannedExit: ['Planned exit', 'The day of the exit in the case.'],
      exitMultiple: ['Exit multiple', 'Enterprise value over EBITDA at the planned exit.'],
      moic: ['Gross multiple', 'The multiple of our money in the case, before fees.'],
      irr: ['Gross IRR', 'The IRR in the case, before fees.'],
      currency: ['Currency'],
      note: ['Note', IN_WORDS],
    },
    cameFrom: NOT_CONFIRMED,
  },
  base_case_year: {
    name: 'Base case years',
    columns: {
      investmentNumber: ['Investment number', OUR_NUMBER],
      company: ['Company', INVESTED_IN],
      vehicle: ['Vehicle', OUR_ACCOUNT],
      caseDate: ['Case date', 'The day the case it belongs to was made.'],
      periodEnd: ['Period end', 'The day the plan is for.'],
      revenueLtm: ['Revenue, last twelve months', 'Planned for the twelve months to that day.'],
      ebitdaLtm: [
        'EBITDA, last twelve months',
        'Planned for the twelve months to that day, below zero for a loss.',
      ],
      netDebt: [
        'Net debt',
        'What it was planned to owe less its cash, below zero where the cash is more.',
      ],
      currency: ['Currency'],
    },
    cameFrom: NOT_CONFIRMED,
  },
  commitment_plan: {
    name: 'Commitment plan',
    columns: {
      vehicle: ['Vehicle', 'Our fund or account that plans to commit.'],
      year: ['Year', 'The vintage year of the funds.'],
      planned: ['Planned commitments', 'What it plans to commit to funds of that year.'],
      currency: ['Currency'],
    },
  },
  exchange_rate: {
    name: 'Exchange rates',
    columns: {
      date: ['Date', 'The day of the rate.'],
      currency: ['Currency', 'The one it is the rate of, as its code.'],
      dollars: ['US dollars for one unit', 'What one unit of the currency was worth that day.'],
      note: ['Note', IN_WORDS],
    },
  },
  security: {
    name: 'Securities',
    columns: {
      investmentNumber: ['Investment number', OUR_NUMBER],
      company: ['Company', 'Whose shares or notes they are.'],
      vehicle: ['Vehicle', OUR_ACCOUNT],
      securityClass: ['Class', CLASS],
      securityType: ['Type'],
      termsFrom: ['Terms from', 'The day the terms of the row took effect.'],
      sharesHeld: ['Shares held', 'Ours, from that day on. For a note, its face amount.'],
      cost: ['Cost', 'What we paid for them in total.'],
      costPerShare: ['Cost per share', 'The cost over the shares held.'],
      issuePrice: ['Issue price', 'What the company sold each share for.'],
      seniorityRank: [
        'Rank in a sale',
        '1 is paid first. Classes that are paid side by side share a number.',
      ],
      preferenceMultiple: [
        'Liquidation preference',
        'How many times its base the class gets back first.',
      ],
      preferenceBase: ['Preference on'],
      statedAmount: [
        'Stated amount',
        'For each share, where the preference is on an amount the documents state.',
      ],
      accruedInPreference: [
        'Unpaid dividends in the preference',
        'Yes where dividends that have built up are paid with the preference.',
      ],
      participation: ['Participation'],
      participationCap: ['Participation cap', 'As a multiple of the issue price.'],
      capCounts: ['What the cap counts'],
      dividendRate: [
        'Dividend or interest rate',
        'A year, as a share of one. 0 where there is none.',
      ],
      cumulative: ['Cumulative', 'Yes where a dividend that is not paid stays owed.'],
      dividendForm: ['Dividend form'],
      formUnlessChosen: [
        'Form when nobody chooses',
        'Of a dividend that is paid in cash or in kind, as chosen each time.',
      ],
      compounding: ['Compounding'],
      dayCount: ['Day count'],
      accruesFrom: ['Accrues from', 'The day a dividend or interest starts to build up.'],
      firstCompounding: [
        'First compounding date',
        'The first day on which what has built up is added.',
      ],
      convertible: ['Convertible'],
      conversionPrice: [
        'Conversion price',
        'The price it converts at: the issue price divided by it is how many common shares one share becomes.',
      ],
      conversionRatio: ['Conversion ratio', 'Common shares for one share of the class.'],
      convertsInto: ['Converts into', 'The class it becomes, or that a warrant or an option buys.'],
      accruedOnConversion: ['Accrued on conversion'],
      antiDilution: ['Anti-dilution'],
      exercisePrice: ['Exercise price', 'What one share costs, for an option or a warrant.'],
      expiryDate: ['Expiry', 'For an option or a warrant.'],
      maturityDate: ['Maturity', 'For a note.'],
      votesPerShare: ['Votes per share', '0 where it does not vote.'],
      sharesOutstanding: [
        'Shares outstanding',
        'All shares of the class on that day, not only ours.',
      ],
      currency: ['Currency'],
      note: ['Note', IN_WORDS],
    },
  },
  security_right: {
    name: 'Security rights',
    columns: {
      investmentNumber: ['Investment number', OUR_NUMBER],
      company: ['Company', 'Whose shares or notes they are.'],
      vehicle: ['Vehicle', OUR_ACCOUNT],
      securityClass: ['Class', 'The class the right comes with, as the sheet Securities has it.'],
      rightType: ['Right'],
      summary: ['Summary', 'What the holders may do, and when.'],
      affectsWaterfall: [
        'Changes who is paid what',
        'Yes where it changes what a class receives in a sale.',
      ],
      note: ['Note', IN_WORDS],
    },
  },
  restricted_name: {
    name: 'Restricted names',
    columns: {
      name: ['Name', 'What nobody may invest in before an approver has looked at it.'],
      reason: ['Reason', IN_WORDS],
      startsOn: ['From', 'The first day it holds. Empty when it always did.'],
      endsOn: ['To', 'The last day it holds. Empty when it has no end.'],
    },
  },
};

/** What a field holds where nothing here says more: by what it is. */
const HOLDS: Readonly<Record<BookField['type'], (field: BookField) => string>> = {
  text: ({ label }) => `${label}, as it was written.`,
  name: ({ party }) => `The name of the ${party ?? 'record'}, as its own sheet has it.`,
  amount: () => 'In the currency of its row.',
  signed: () => 'In the currency of its row, below zero where it is negative.',
  percent: () => 'As a share of one: 0.125 is 12.5%.',
  multiple: () => 'As a source states it.',
  count: () => 'A whole number.',
  year: () => 'A year.',
  date: () => 'A day.',
  quarter_end: () => 'The last day of a calendar quarter.',
  currency: () => 'The currency of the amounts of its row, as its code.',
  flag: () => 'Yes or No.',
  term: () => 'A term of the taxonomy.',
  email: () => 'An address.',
  country: () => 'A country.',
  quantity: () => 'A number of shares, or an amount for each of them.',
};

function recordValue(field: BookField, value: string | null, read: Read): Value {
  if (value === null) return null;
  if (field.type === 'term') return termOf(value, read);
  if (field.type === 'country') return nameOfCountry(value);
  if (field.type === 'flag') return value === 'true' ? 'Yes' : value === 'false' ? 'No' : value;
  return value;
}

function recordSheet(kind: BookKind): Sheet {
  const spec = BOOK_KIND_SPECS[kind];
  const {
    name,
    columns,
    later = {},
    onlyAsked = [],
    cameFrom,
  }: RecordNames = RECORD_NAMES[kind] ?? {
    name: spec.plural,
    columns: {},
  };
  const names = { ...columns, ...later };
  const column = (field: BookField): Column<BookRecord> => {
    const named = names[field.key];
    const holds = HOLDS[field.type](field);
    return [
      named?.[0] ?? field.label,
      valueKindOf(field),
      // One nobody has named here yet is described as its form describes it.
      named === undefined ? (field.help ?? holds) : (named[1] ?? holds),
      ({ values }, read) => recordValue(field, values[field.key] ?? null, read),
    ];
  };
  const columnsOf = (keys: readonly string[]): Column<BookRecord>[] =>
    keys.flatMap((key) => {
      const field = bookField(kind, key);
      return field === undefined ? [] : [column(field)];
    });
  return sheetOf<BookRecord>(
    { name, says: spec.says, route: RECORDS_ROUTE, kind },
    [
      ['Key', 'text', KEY_SAYS, ({ id }) => id],
      ...columnsOf(Object.keys(columns)),
      [
        'Came from',
        'text',
        [
          'The file with its sheet and row, the document with its page, or the form that gave it.',
          cameFrom,
        ]
          .filter((words) => words !== undefined)
          .join(' '),
        ({ source }) => source,
      ],
      [
        'Last changed (UTC)',
        'moment',
        'When the record was last changed.',
        ({ updatedAt }) => updatedAt,
      ],
      ...columnsOf(Object.keys(later)),
      // A field that has no name of its own here yet stands after those that have, so none moves.
      ...spec.fields
        .filter(({ key }) => !Object.hasOwn(names, key) && !onlyAsked.includes(key))
        .map(column),
    ],
    async ({ tx, lists, zone }) => {
      const records: BookRecord[] = [];
      let cursor: string | undefined;
      do {
        const asked = { limit: BOOK_RECORDS_AT_ONCE, cursor };
        const page = await loadRecords(tx, kind, asked, lists, zone);
        records.push(...page.items);
        cursor = page.nextCursor ?? undefined;
      } while (cursor !== undefined);
      return records;
    },
  );
}

/** Kinds of record that came after the file: their sheets stand after those it had. */
const CAME_LATER: readonly BookKind[] = ['exchange_rate', ...RELATION_KINDS, 'restricted_name'];
/** Each kind of record that has a sheet, in the order of the sheets. */
export const RECORDS: readonly BookKind[] = [
  ...BOOK_KIND_ORDER.filter((kind) => !CAME_LATER.includes(kind)),
  ...CAME_LATER,
];

/** Every sheet, what is worked out before what is on record. A new one comes last. */
export const SHEETS: readonly Sheet[] = [
  POSITIONS,
  VEHICLE_FIGURES,
  SPONSOR_FIGURES,
  CLIENT_FIGURES,
  COMMITMENT_FIGURES,
  NAV_BY_QUARTER,
  RUNNING_TOTALS,
  ...RECORDS.map(recordSheet),
];

/** What the taxonomy calls each of its terms, those no longer offered too: a record may still have one. */
export async function loadTerms(tx: Tx): Promise<ReadonlyMap<string, string>> {
  const t = schema.taxonomyTerm;
  const rows = await tx
    .select({ code: t.code, label: t.label })
    .from(t)
    .orderBy(sql`${t.code}`);
  return new Map(rows.map(({ code, label }) => [code, label]));
}
