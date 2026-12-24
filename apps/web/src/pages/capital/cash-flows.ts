import type { CashFlowApart, CashFlowRow, CashFlowTotals, ListAddress } from '@pb/contracts';
import { D } from '@pb/calc';
import { formatDate, labelOf, lowerFirst, plural } from '../../lib/format.js';
import { amountText, paymentsText } from '../book/book.js';
import type { RecordChoice } from '../work/records.js';

/*
 * The ledger as its page shows it (decision 0041, D27): what it is asked for, a payment in words,
 * and how the payments of a list come to what the other pages show as invested and distributed.
 * Every sum is the API's. Pure.
 */

/** What the payments are narrowed by, as the address of the page has it. */
export type LedgerAddress = ListAddress<'cash_flows'>;
type LedgerFilter = keyof LedgerAddress;

/** What the request calls each filter of the address. */
const ASKED = {
  q: 'q',
  vehicle: 'vehicleId',
  investment: 'investmentId',
  fund: 'sponsorFundId',
  sponsor: 'sponsorId',
  type: 'flowType',
  from: 'from',
  to: 'to',
} as const satisfies Record<LedgerFilter, string>;
const FILTERS = Object.keys(ASKED) as LedgerFilter[];

export const isNarrowed = (address: LedgerAddress): boolean => Object.keys(address).length > 0;

/** The request for a page of the payments of an address. */
export function cashFlowsPath(
  address: LedgerAddress,
  limit: number,
  cursor: string | null,
): string {
  const params = new URLSearchParams({ limit: String(limit) });
  for (const key of FILTERS) {
    const value = address[key];
    if (value !== undefined) params.set(ASKED[key], value);
  }
  if (cursor !== null) params.set('cursor', cursor);
  return `/api/v1/cash-flows?${params.toString()}`;
}

/* ---- What a payment belongs to ---- */

/** The three ways to name what a payment is of. The list is narrowed by one of them. */
const OF = {
  'core.investment': 'investment',
  'core.sponsor_fund': 'fund',
  'core.sponsor': 'sponsor',
} as const satisfies Partial<Record<RecordChoice['entity'], LedgerFilter>>;
export type OfEntity = keyof typeof OF;
const OF_ENTITIES = Object.keys(OF) as OfEntity[];
export const isOf = (choice: RecordChoice): choice is RecordChoice & { entity: OfEntity } =>
  choice.entity in OF;

/** The one of the three the address names. */
export function chosenOf(address: LedgerAddress): { entity: OfEntity; id: string } | null {
  for (const entity of OF_ENTITIES) {
    const id = address[OF[entity]];
    if (id !== undefined) return { entity, id };
  }
  return null;
}

/** The change of the address that narrows the list to one of the three, or to none; empty text takes a filter away. */
export const narrowedTo = (
  choice: { entity: OfEntity; id: string } | null,
): Record<(typeof OF)[OfEntity], string> => ({
  investment: '',
  fund: '',
  sponsor: '',
  ...(choice === null ? {} : { [OF[choice.entity]]: choice.id }),
});

/** The company of an investment, or the fund of a commitment, whose payments name no company. */
export const subjectOf = (
  row: Pick<CashFlowRow, 'companyName' | 'sponsorFundName' | 'sponsorName'>,
): string => row.companyName ?? row.sponsorFundName ?? row.sponsorName;

/** What tells it from another: the number and the fund of an investment, the sponsor of a fund. */
export const subjectDetail = (row: CashFlowRow): string[] =>
  row.companyName === null
    ? [row.sponsorName]
    : [row.investmentNumber, row.sponsorFundName].filter((part) => part !== null);

/** What the rows call the one the list is narrowed to, for every one of them is of it. */
export function nameOfChosen(entity: OfEntity, row: CashFlowRow | undefined): string {
  if (entity === 'core.sponsor') return row?.sponsorName ?? 'One sponsor';
  if (entity === 'core.sponsor_fund') return row?.sponsorFundName ?? 'One fund';
  return row === undefined ? 'One investment' : `${subjectOf(row)}, ${row.vehicleName}`;
}

/** Words that all stand in the names of the payment's record, which a form finds it by. */
export const nameInBook = (row: CashFlowRow): string =>
  row.investmentNumber ??
  [row.companyName ?? row.sponsorFundName, row.vehicleName]
    .filter((name) => name !== null)
    .join(' ');

/** What a payment added under these filters starts with: what every payment of the list is of. */
export function begunWith(
  address: LedgerAddress,
  row: CashFlowRow | undefined,
): Record<string, string> {
  if (row === undefined) return {};
  const of =
    address.investment === undefined
      ? { fund: address.fund === undefined ? null : row.sponsorFundName }
      : { investmentNumber: row.investmentNumber };
  const all = { ...of, vehicle: address.vehicle === undefined ? null : row.vehicleName };
  return Object.fromEntries(
    Object.entries(all).filter((given): given is [string, string] => given[1] !== null),
  );
}

/* ---- A payment in words ---- */

/** The amount as its record and its form have it: without a sign, for its type says which way it went. */
export const amountOnRecord = ({ amount }: Pick<CashFlowRow, 'amount'>): string =>
  D(amount).abs().toFixed(2);

/** The amount in the column that says which way it went, so it carries no sign there either. */
export const paidOrReceived = (
  row: Pick<CashFlowRow, 'amount'>,
): { paidOut: string | null; received: string | null } =>
  D(row.amount).isNegative()
    ? { paidOut: amountOnRecord(row), received: null }
    : { paidOut: null, received: amountOnRecord(row) };

/** "Capital call due Jun 16, 2025". */
export const noticeWords = ({ noticeType, dueDate }: NonNullable<CashFlowRow['notice']>): string =>
  `${labelOf(noticeType)} due ${formatDate(dueDate)}`;

/** What a payment is said to come from: its file with the row, its form, or the document it was read from. */
export const sourceOf = ({
  source,
  document,
}: Pick<CashFlowRow, 'source' | 'document'>): string | null =>
  source ?? (document === undefined ? null : 'Its document');

/** "Contribution of $1,800,000 on Dec 15, 2026, Trial Cedar Holdings in Sample Beach Co-Invest I". */
export const paymentWords = (row: CashFlowRow): string =>
  `${labelOf(row.flowType)} of ${amountText(amountOnRecord(row), row.currency)} on ${formatDate(row.date)}, ${subjectOf(row)} in ${row.vehicleName}`;

/** What is said once a payment is taken out. */
export const takenOutWords = (row: CashFlowRow): string =>
  `Taken out: ${lowerFirst(paymentWords(row))}. It counts nowhere any more, and its history is kept.`;

/* ---- What they come to ---- */

/** Why no figure of a page counts some of the payments listed. */
const APART: Readonly<Record<CashFlowApart, (asOf: string) => string>> = {
  client_account: () => "Less those of clients' own commitments",
  no_investment: () => 'Less those of commitments with no value on record yet',
  after_the_day: (asOf) => `Less those after ${formatDate(asOf)} or of later investments`,
};

export interface TieLine {
  label: string;
  /** How many payments, or of how many investments. */
  of: string;
  /** Null where it is open, as on the pages. */
  invested: string | null;
  distributed: string | null;
}

/** How the payments listed stand to what the other pages show of the same investments. */
export interface Tie {
  /** The one sentence that says it. */
  words: string;
  /** Every step from one to the other, or none where the two are the same. */
  lines: TieLine[];
}

const less = (amount: string): string => D(amount).negated().toFixed();

/**
 * How the payments listed come to what the investment, the vehicle and Home show as invested and
 * distributed on the same day; null when no page has a figure of just these payments.
 */
export function tieOf({ shown, apart, ...all }: CashFlowTotals): Tie | null {
  if (shown === null) return null;
  const { asOf, investments, missing, stated } = shown;
  if (missing > 0)
    return {
      words: `The pages show no total here: payments of ${plural(missing, 'investment')} are missing from the record.`,
      lines: [],
    };
  const of = `${plural(investments, 'investment')} on ${formatDate(asOf)}`;
  const steps: TieLine[] = [
    ...apart.map((sums): TieLine => ({
      label: APART[sums.why](asOf),
      of: paymentsText(sums.count),
      invested: less(sums.paidIn),
      distributed: less(sums.received),
    })),
    ...(stated === null
      ? []
      : [
          {
            label: 'Plus totals stated without all of their payments',
            of: plural(stated.investments, 'investment'),
            invested: stated.paidIn,
            distributed: stated.received,
          },
        ]),
  ];
  const money = (amount: string): string => amountText(amount, all.currency);
  const figures =
    shown.paidIn === null
      ? 'no total'
      : shown.received === null
        ? `${money(shown.paidIn)} invested`
        : `${money(shown.paidIn)} invested and ${money(shown.received)} distributed`;
  const open =
    shown.paidIn !== null && shown.received === null
      ? ' What was distributed is open: a statement does not say it.'
      : '';
  if (steps.length === 0)
    return { words: `The pages show the same for ${of}: ${figures}.${open}`, lines: [] };
  return {
    words: `The pages show ${figures} for ${of}.${open}`,
    lines: [
      {
        label: 'The payments listed',
        of: paymentsText(all.count),
        invested: all.paidIn,
        distributed: all.received,
      },
      ...steps,
      {
        label: 'What the pages show',
        of: plural(investments, 'investment'),
        invested: shown.paidIn,
        distributed: shown.received,
      },
    ],
  };
}
