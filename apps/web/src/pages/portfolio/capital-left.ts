import { D } from '@pb/calc';
import type { CapitalLeftDetail, CapitalLeftRow } from '@pb/contracts';
import {
  formatDate,
  formatMoneyMIn,
  formatPct,
  joinList,
  lowerFirst,
  MISSING,
  plural,
} from '../../lib/format.js';
import { recordPath } from '../../lib/record-path.js';
import { amountText } from '../book/book.js';

/*
 * What a vehicle has left to invest, as its page and the list of vehicles show it (docs/08 rule
 * 27.4; decision 0041, D27): each line of it with what it is made of, and the words for what it
 * rests on and for what is missing. Every figure is the API's. Pure.
 */

type Investment = CapitalLeftDetail['investments'][number];
type Commitment = CapitalLeftDetail['commitments'][number];
type Holding = Pick<Investment, 'paidIn' | 'fees' | 'cameBack' | 'promised' | 'takes'>;

const isMore = (value: string | null): value is string => value !== null && D(value).gt(0);
/** A figure of the API to the cent, as a table of single records shows it. */
const inFull = (value: string, currency: string): string =>
  amountText(D(value).toFixed(2), currency);
/** In millions, or in full where that would round to nothing. */
const money = (value: string, currency: string): string => {
  const text = formatMoneyMIn(value, currency);
  return /[1-9]/.test(text) || D(value).isZero() ? text : inFull(value, currency);
};
/** The same for a figure that may be open. */
export const inMillions = (value: string | null, currency: string): string =>
  value === null ? MISSING : money(value, currency);
/** What comes off: with its minus, and none on nothing. */
const off = (value: string, currency: string): string =>
  `${D(value).isZero() ? '' : '-'}${money(value, currency)}`;

/* ---- What is missing ---- */

/** Why there is no figure of what is left, a sentence each; empty where there is one. */
export function missingFor(
  row: Pick<CapitalLeftRow, 'clientsMissing' | 'shares' | 'withoutPayments'>,
): string[] {
  const { clientsMissing, shares, withoutPayments } = row;
  return [
    ...(clientsMissing === 'none' ? ['What its clients committed is not on record.'] : []),
    ...(clientsMissing !== 'not_whole'
      ? []
      : D(shares ?? '0').lt(1)
        ? [
            `The clients on record hold ${formatPct(shares)} of it: what the others committed is not on record.`,
          ]
        : [
            `The shares of its clients come to ${formatPct(shares)}, more than the whole: one of them is not right.`,
          ]),
    ...(withoutPayments === 0
      ? []
      : [`What was paid for ${String(withoutPayments)} of its holdings is not on record.`]),
  ];
}

/** Said wherever such a figure stands: a wall may keep a holding from its reader, and nothing tells of the wall. */
export const RESTS_ON = 'Worked out from the investments, commitments and deals you may open.';

/* ---- The figures at the top ---- */

/** Everything its holdings and its deals take, before the reserve; null while that is not known. */
export const investedAndPromised = ({
  taken,
  reserve,
}: Pick<CapitalLeftRow, 'taken' | 'reserve'>): string | null =>
  taken === null
    ? null
    : D(taken)
        .minus(reserve ?? 0)
        .toString();

/** What is left, and what that is of what its clients committed. */
export function leftWords(row: Pick<CapitalLeftRow, 'left' | 'leftShare' | 'currency'>): {
  value: string;
  hint: string;
  tone?: 'bad';
} {
  const { left, leftShare, currency } = row;
  if (left === null) return { value: MISSING, hint: 'What is missing stands below' };
  const value = money(left, currency);
  if (D(left).lt(0))
    return { value, hint: 'More is taken than its clients committed', tone: 'bad' };
  const share = leftShare === null ? 'Of' : `${formatPct(leftShare)} of`;
  return { value, hint: `${share} what its clients committed` };
}

/** The reserve in force and since when, or that none is on record. */
export function reserveWords(
  { reserve, currency }: Pick<CapitalLeftRow, 'reserve' | 'currency'>,
  reserves: CapitalLeftDetail['reserves'],
): { value: string; hint: string } {
  const force = reserves.find(({ state }) => state === 'in_force');
  if (reserve === null || force === undefined)
    return { value: MISSING, hint: 'None on record: what is left is before one' };
  return { value: money(reserve, currency), hint: `Kept since ${formatDate(force.asOf)}` };
}

/** Until when it invests in something new, and what that says of what is left. */
export function periodWords(
  end: string | null,
  asOf: string,
): { value: string; hint: string; hasEnded: boolean } {
  if (end === null)
    return {
      value: MISSING,
      hint: 'The end of its investment period is not on record',
      hasEnded: false,
    };
  const hasEnded = end < asOf;
  return {
    value: formatDate(end),
    hint: hasEnded ? 'It has ended: nothing new is invested' : 'The end of its investment period',
    hasEnded,
  };
}

/* ---- The lines ---- */

/** One of the things a line is made of. */
export interface LeftPart {
  key: string;
  name: string;
  /** The page of it; null for one that has none. */
  path: string | null;
  note: string;
  /** The placeholder where it is not on record. */
  amount: string;
}

export interface LeftLine {
  key:
    | 'committed'
    | 'paidIn'
    | 'fees'
    | 'cameBack'
    | 'promised'
    | 'countedWhole'
    | 'deals'
    | 'reserve';
  label: string;
  /** What it says beside its figure: how many parts it has, or why it has none. */
  note: string;
  /** As it counts in what is left: with a minus where it comes off. */
  amount: string;
  parts: LeftPart[];
}

const FROM_A_TOTAL = 'from a stated total';

/** One investment or commitment under a line: what it is, where it is shown, and what it brings to it. */
interface Named extends Holding {
  id: string;
  name: string;
  path: string | null;
  /** What tells it from another: its number, or that it is a commitment. */
  what: string;
  isSold: boolean;
  isStated: boolean;
  /** Why something is still to be paid for it, or what it counts with while its payments are not on record. */
  why: string;
}

/** Whose word it is what a vehicle committed to an investment. */
const committedWords = (one: Investment): string =>
  one.committedBy === 'deal' ? 'the vehicle got of its deal' : 'committed to it';

function whyPromised(one: Investment, currency: string): string {
  const { promised, called, open, committed, cameBack, paidIn } = one;
  if (D(promised).eq(called)) return 'Called and not paid yet';
  if (open !== null) return 'What may still be called, as its last schedule says';
  const net = D(paidIn ?? '0').minus(cameBack);
  if (committed !== null && D(committed).minus(net).eq(promised))
    return `The rest of the ${money(committed, currency)} ${committedWords(one)}`;
  return 'Came back and may be called again';
}
/** One whose payments are not on record counts with what was committed to it, or with its cost where that is more. */
function whyWhole(one: Investment, currency: string): string {
  const { committed, called, takes } = one;
  if (committed === null || takes === null) return '';
  if (D(takes).eq(committed))
    return one.committedBy === 'deal'
      ? 'What the vehicle got of its deal'
      : 'What was committed to it';
  const withCall = isMore(called) ? ' and what was called since' : '';
  return `Its cost${withCall}, more than the ${money(committed, currency)} ${committedWords(one)}`;
}
const namedInvestment = (one: Investment, currency: string): Named => ({
  ...one,
  name: one.companyName,
  path: recordPath({ entity: 'core.investment', id: one.id, under: null }),
  what: one.investmentNumber,
  isStated: one.knownBy === 'totals',
  why: one.paidIn === null ? whyWhole(one, currency) : whyPromised(one, currency),
});
const namedCommitment = (one: Commitment, currency: string): Named => ({
  ...one,
  name: one.fund.name,
  path:
    one.investment === null
      ? recordPath({ entity: 'core.commitment', id: one.id, under: null })
      : recordPath({ entity: 'core.investment', id: one.investment.id, under: null }),
  what: `Commitment of ${money(one.amount, currency)}`,
  isStated: one.knownBy === 'totals',
  why:
    one.paidIn === null
      ? 'What was committed to it'
      : isMore(one.cameBack)
        ? `Of ${money(one.amount, currency)} committed, with what came back and may be called again`
        : `Of ${money(one.amount, currency)} committed`,
});

/** The parts of a line with the most first. */
function partsOf(
  named: readonly Named[],
  line: 'paidIn' | 'fees' | 'cameBack' | 'promised',
  currency: string,
  noteOf: (one: Named) => string,
): LeftPart[] {
  return named
    .filter((one) => isMore(one[line]))
    .toSorted((a, b) => D(b[line] ?? '0').comparedTo(D(a[line] ?? '0')))
    .map((one) => ({
      key: one.id,
      name: one.name,
      path: one.path,
      note: noteOf(one),
      amount: inFull(one[line] ?? '0', currency),
    }));
}

/** Those that leave the vehicle without a total: nobody says what was paid, nor what they come to. */
const openParts = (named: readonly Named[]): LeftPart[] =>
  named
    .filter(({ takes }) => takes === null)
    .map(({ id, name, path, what, isSold }) => ({
      key: id,
      name,
      path,
      note: isSold
        ? `${what}, sold, and what was paid for it is not on record`
        : `${what}, and neither what was paid for it nor what was committed to it is on record`,
      amount: MISSING,
    }));

const soldOr = (one: Named, words: string): string =>
  [words, ...(one.isSold ? ['sold'] : []), ...(one.isStated ? [FROM_A_TOTAL] : [])].join(', ');

const countOf = (
  parts: readonly LeftPart[],
  investments: ReadonlySet<string>,
  none: string,
): string => {
  const own = parts.filter(({ key }) => investments.has(key)).length;
  const inFunds = parts.length - own;
  const words = [
    ...(own === 0 ? [] : [plural(own, 'investment')]),
    ...(inFunds === 0 ? [] : [plural(inFunds, 'commitment')]),
  ];
  return words.length === 0 ? none : joinList(words);
};

/** Every line from what its clients committed to its reserve, each with what it is made of. */
export function linesOf(v: CapitalLeftDetail): LeftLine[] {
  const { currency } = v;
  const investments = new Set(v.investments.map(({ id }) => id));
  const named = [
    ...v.investments.map((one) => namedInvestment(one, currency)),
    ...v.commitments.map((one) => namedCommitment(one, currency)),
  ];
  const known = named.filter((one) => one.paidIn !== null);
  const paidIn = [
    ...openParts(named),
    ...partsOf(known, 'paidIn', currency, (one) => soldOr(one, one.what)),
  ];
  const fees = partsOf(named, 'fees', currency, ({ what }) => what);
  const cameBack = partsOf(named, 'cameBack', currency, (one) =>
    one.isSold ? `${one.what}, sold` : `${one.what}, so it is still to be paid as well`,
  );
  const promised = partsOf(known, 'promised', currency, ({ why }) => why);
  const whole = partsOf(
    named.filter((one) => one.paidIn === null),
    'promised',
    currency,
    ({ why }) => why,
  );
  const counted = v.clients.filter(({ isLater }) => !isLater).length;
  const force = v.reserves.find(({ state }) => state === 'in_force');
  return [
    {
      key: 'committed',
      label: 'Committed by its clients',
      note:
        counted === 0
          ? 'None on record'
          : v.committed === null
            ? `${plural(counted, 'client')} on record, and not all of them`
            : plural(counted, 'client'),
      amount: counted === 0 ? MISSING : money(v.committedOnRecord, currency),
      parts: v.clients.map((one) => ({
        key: `${one.client.id}-${String(one.closingNumber)}`,
        name: one.client.name,
        path: recordPath({ entity: 'core.client', id: one.client.id, under: null }),
        note: [
          one.share === null ? 'Its share is not on record' : `${formatPct(one.share)} of it`,
          one.isLater
            ? `committed on ${formatDate(one.date)}, so not counted yet`
            : `committed on ${formatDate(one.date)}`,
        ].join(', '),
        amount: inFull(one.amount, currency),
      })),
    },
    {
      key: 'paidIn',
      label: 'Paid in',
      note: countOf(paidIn, investments, 'Nothing yet'),
      amount: v.paidIn === null ? MISSING : off(v.paidIn, currency),
      parts: paidIn,
    },
    // Lines most vehicles have nothing on stand only where there is something.
    ...(isMore(v.fees)
      ? [
          {
            key: 'fees' as const,
            label: 'Fees and expenses',
            note: countOf(fees, investments, ''),
            amount: off(v.fees, currency),
            parts: fees,
          },
        ]
      : []),
    ...(isMore(v.cameBack)
      ? [
          {
            key: 'cameBack' as const,
            label: 'Came back and may be called again',
            note: countOf(cameBack, investments, ''),
            amount: `+${money(v.cameBack, currency)}`,
            parts: cameBack,
          },
        ]
      : []),
    {
      key: 'promised',
      label: 'Still to be paid',
      note: countOf(promised, investments, 'Nothing is open'),
      amount: off(v.promised, currency),
      parts: promised,
    },
    ...(isMore(v.countedWhole)
      ? [
          {
            key: 'countedWhole' as const,
            label: 'Committed, and payments not on record',
            note: `${countOf(whole, investments, '')}, counted whole`,
            amount: off(v.countedWhole, currency),
            parts: whole,
          },
        ]
      : []),
    {
      key: 'deals',
      label: 'Deals agreed and not closed',
      note: v.agreedDeals.length === 0 ? 'None' : plural(v.agreedDeals.length, 'deal'),
      amount: off(v.deals, currency),
      parts: v.agreedDeals.map((deal) => ({
        key: deal.id,
        name: deal.name,
        path: recordPath({ entity: 'deal.opportunity', id: deal.id, under: null }),
        note: `${deal.stage}, ${deal.basis === 'received' ? 'what the vehicle got of it' : 'what was asked for'}`,
        amount: inFull(deal.amount, currency),
      })),
    },
    {
      key: 'reserve',
      label: 'Reserve',
      note:
        force === undefined
          ? v.reserves.length === 0
            ? 'None on record'
            : 'None in force yet'
          : `Since ${formatDate(force.asOf)}: ${force.reason}`,
      amount: v.reserve === null ? MISSING : off(v.reserve, currency),
      parts: v.reserves.map((one) => ({
        key: one.id,
        name: `From ${formatDate(one.asOf)}`,
        path: null,
        note: {
          in_force: one.reason,
          later: `${one.reason}, not in force yet`,
          replaced: `${one.reason}, replaced since`,
        }[one.state],
        amount: inFull(one.amount, currency),
      })),
    },
  ];
}

/* ---- What stands beside it ---- */

/** The deals no vehicle is named for, and one client's own commitments: neither is in the figure. */
export function besideWords(v: Pick<CapitalLeftDetail, 'outside' | 'currency'>): string | null {
  if (v.outside.length === 0) return null;
  const each = v.outside.map(
    ({ fund, client, amount }) => `${money(amount, v.currency)} to ${fund.name} for ${client.name}`,
  );
  return `Not counted, for it is one client's own and not paid from what they committed together: ${joinList(each)}.`;
}

export function unplacedWords(deals: readonly { name: string; stage: string }[]): string | null {
  if (deals.length === 0) return null;
  const names = joinList(deals.map(({ name, stage }) => `${name} (${lowerFirst(stage)})`));
  return deals.length === 1
    ? `${names} is agreed and names no vehicle yet, so it is in no figure here.`
    : `${names} are agreed and name no vehicle yet, so they are in no figure here.`;
}
