import { D, sumOfAll, toDecimalString } from '@pb/calc';
import type { Decimal } from '@pb/calc';
import type {
  AnalyticsSummary,
  ConvertedFigure,
  ExposureBucket,
  InvestmentSummary,
  PoolCoverage,
  PooledMetrics,
  ReportedValue,
} from '@pb/contracts';
import {
  formatDate,
  formatMoic,
  formatMoneyM,
  formatPct,
  formatWholeDollars,
  joinList,
  lowerFirst,
  plural,
} from './format.js';
import { poolLacks, rowLacks, unconverted } from './currency-words.js';
import type { Lack } from './currency-words.js';
import { irrFlagHint } from './labels.js';

/*
 * What stands behind a value, in words (docs/08 section 2, "Value on a date"): a page shows the
 * latest Locked valuation with the cash since, so the line under it says which valuation, and what
 * moved. And what stands behind what was paid in and received (docs/08 section 18): every payment
 * on record, or the totals a schedule or a capital account statement states. The figures are the
 * API's; the one sum made here is of what the sales among listed positions still owe.
 */

/** Under a value pooled over positions: each one's Locked mark with its own cash since. */
export const NAV_BASIS = 'Locked marks, with cash since';

/** Under an IRR pooled over positions: each one's flows end at the date its value is counted from. */
export const POOLED_IRR_BASIS = 'Pooled cash flows to each Locked mark, XIRR';

/** Under a figure that needs every payment, when one is neither on record nor stated. */
export const PAYMENTS_MISSING = 'Payments missing from the record';

/** Under a figure that needs a value, while something still held has none. */
export const NO_LOCKED_VALUATION = 'No Locked valuation';

/** Under a figure that needs what came back, where only what was paid in is known. */
export const RECEIVED_NOT_ON_RECORD = 'What was received is not on record';

/** What a position of a set lacks, where only what was paid into it is known. */
export const NOTHING_SAID_RECEIVED = 'no figure for what was received';

/** In place of the day a position was bought, where nobody gave it and no payment shows it. */
export const NO_INVESTMENT_DATE = 'No investment date on record';

/** What leaves a NAV open though every position held has a value. */
const SALE_WITHOUT_VALUE = 'a sale with no value on record yet';
const SALE_WITHOUT_RATE = 'a sale whose value waits for an exchange rate';

/**
 * The day a position was bought; null where the record has only the first day it knows of the
 * position, which is no day we bought anything on (docs/08 rule 18.8).
 */
export const entryDay = ({
  entryDate,
  entryDateKnown,
}: Pick<InvestmentSummary, 'entryDate' | 'entryDateKnown'>): string | null =>
  entryDateKnown ? entryDate : null;

/** In place of the day a commitment was made, where nobody gave it: its first call does not show it. */
export const NO_COMMITMENT_DATE = 'No commitment date on record';

/** What moved since a value, as `format` shows an amount; nothing for one it shows as nothing. */
function movedSince(
  { paidInSince, receivedSince }: ReportedValue,
  format: (value: string) => string,
): string {
  const shown = (value: string): string | null =>
    format(value) === format('0') ? null : format(value);
  const paidIn = shown(paidInSince);
  const received = shown(receivedSince);
  return joinList([
    ...(paidIn === null ? [] : [`plus ${paidIn} paid in`]),
    ...(received === null ? [] : [`less ${received} received`]),
  ]);
}

/** The line under a position's value: when it was Locked and, once cash has moved, how much was. */
export function valueBasis(reported: ReportedValue | null): string {
  if (reported === null) return NO_LOCKED_VALUATION;
  const date = formatDate(reported.date);
  const locked = `${formatMoneyM(reported.amount)} Locked ${date}`;
  if (reported.usedUp)
    return `No value left: ${formatMoneyM(reported.receivedSince)} received since the ${locked}`;
  const moved = movedSince(reported, formatMoneyM);
  return moved === '' ? `Locked ${date}` : `${locked}, ${moved} since`;
}

/** What stands behind the figures of a record in the currency of its list, where it is kept in another. */
type InList = Pick<Partial<InvestmentSummary>, 'converted'>;

/** What the words of a sale read of a position. */
type Sale = Pick<InvestmentSummary, 'exitDate' | 'nav' | 'reported' | 'payments' | 'invested'> &
  InList;

/** Whether what a sale brought in is not on record; what was paid in is known all the same. */
const saleMissing = ({
  payments,
  invested,
  converted,
}: Pick<Sale, 'payments' | 'invested' | 'converted'>): boolean =>
  payments === 'missing' && (invested !== null || unconverted(converted, 'paid_in') !== undefined);

/**
 * The line under the value of a position sold by the as-of date (docs/08 section 2, "After a
 * sale"): what is still owed and when it was valued, that the last value stands until the money
 * is on record, or what to add where the sale's money is missing. Once nothing is owed, the day
 * it was sold.
 */
export function saleBasis(position: Sale): string {
  const { exitDate, nav, reported } = position;
  const sold = `Sold on ${formatDate(exitDate)}.`;
  if (saleMissing(position))
    return `${sold} What was received is not on record: add the payment, or a value of zero if nothing was.`;
  const waits = unconverted(position.converted, 'value');
  if (waits !== undefined) return `${sold} ${waits}.`;
  if (nav === null)
    return `${sold} No value is on record: add the payment, or a value for what is still owed.`;
  if (reported === null || Number(nav) === 0) return `Realized ${formatDate(exitDate)}`;
  const valued = formatWholeDollars(reported.amount);
  const on = formatDate(reported.date);
  if (exitDate !== null && reported.date < exitDate)
    return `${sold} Its last value stands until the money is on record.`;
  const moved = movedSince(reported, formatWholeDollars);
  return moved === ''
    ? `${sold} ${formatWholeDollars(nav)} is still owed, valued on ${on}.`
    : `${sold} ${formatWholeDollars(nav)} is still owed: ${valued} valued on ${on}, ${moved} since.`;
}

/**
 * What is still owed for one sale, as a list of them shows it: what the position is worth, and not
 * known while nobody says what the sale brought, where a zero would say that nothing is owed.
 */
export const owedOn = (
  position: Pick<Sale, 'nav' | 'payments' | 'invested' | 'converted'>,
): string | null => (saleMissing(position) ? null : position.nav);

/** What the sales of a set of positions still owe, for the line under its value; null for nothing. */
export function stillOwed(nav: string | null): string | null {
  const text = formatMoneyM(nav ?? '0');
  return text === formatMoneyM('0') ? null : `${text} still owed on sales`;
}

/**
 * What the sales add to the NAV of all positions: the money still owed, or a sale with no value
 * yet, which leaves that NAV open though every position held has one. Null when they add nothing.
 */
export function salesInNav({
  totals,
  active,
  realized,
}: Pick<AnalyticsSummary, 'totals' | 'active' | 'realized'>): string | null {
  if (totals.nav !== null || active.nav === null || realized.nav !== null)
    return stillOwed(realized.nav);
  return realized.coverage?.withoutValue === 0 ? SALE_WITHOUT_RATE : SALE_WITHOUT_VALUE;
}

/**
 * The same for a page that lists the positions its NAV is of: what its sales still owe, summed as
 * the pool sums them, so one with no value leaves it open and never makes a partial sum.
 */
export function salesAmong(
  positions: readonly (Pick<InvestmentSummary, 'isActive' | 'nav'> & InList)[],
): string | null {
  const navOf = (active: boolean): Decimal | null =>
    sumOfAll(
      positions.filter((p) => p.isActive === active).map((p) => (p.nav === null ? null : D(p.nav))),
    );
  const sales = navOf(false);
  if (sales !== null) return stillOwed(toDecimalString(sales));
  if (navOf(true) === null) return null;
  const unvalued = positions.filter((p) => !p.isActive && p.nav === null);
  return unvalued.every((p) => unconverted(p.converted, 'value') !== undefined)
    ? SALE_WITHOUT_RATE
    : SALE_WITHOUT_VALUE;
}

/** Under a NAV of several positions: how it is made, or what its sales add with that behind it. */
export const pooledNavWords = (sales: string | null): { hint: string; title?: string } =>
  sales === null ? { hint: NAV_BASIS } : { hint: `Includes ${sales}`, title: NAV_BASIS };

/**
 * What a list says of a position's NAV; nothing for a sale that is settled, or for a value that
 * came without the mark behind it (an answer recorded before the API gave it).
 */
export function navBasis(position: Sale & Pick<InvestmentSummary, 'isActive'>): string | null {
  const { isActive, nav, reported } = position;
  if (!isActive)
    return reported === null && nav !== null && !saleMissing(position) ? null : saleBasis(position);
  const waits = unconverted(position.converted, 'value');
  return waits ?? (reported !== null || nav === null ? valueBasis(reported) : null);
}

/**
 * The line under a position's gross IRR: its flows up to the date its value is counted from, or
 * every flow when it holds nothing any more (realized, or a value the cash since used up).
 */
export function irrBasis(reported: ReportedValue | null): string {
  return reported === null || reported.usedUp
    ? 'Position cash flows, XIRR'
    : `Position cash flows to ${formatDate(reported.countedFrom)}, XIRR`;
}

/**
 * The line under what was paid into a position and received from it, where the figures are not
 * simply its payments: the totals of a schedule or a statement, with the payments recorded since
 * once the figures say more than it did, or that payments are missing. Null when every payment is
 * on record. `figures` are the two amounts the page shows.
 */
export function paymentsBasis(
  { payments, stated }: Pick<InvestmentSummary, 'payments' | 'stated'>,
  figures: readonly [invested: string | null, distributions: string | null],
): string | null {
  if (payments === 'missing')
    return figures[0] === null ? PAYMENTS_MISSING : RECEIVED_NOT_ON_RECORD;
  if (payments === 'dated' || stated === null) return null;
  const words = `Stated for ${formatDate(stated.asOf)}`;
  const moved = differs(figures[0], stated.paidIn) || differs(figures[1], stated.distributions);
  return moved ? `${words}, with the payments since` : words;
}

/**
 * The same line beside what was paid in alone. Where only what was received is missing it says
 * nothing: what was paid in is right as it stands, and the figure that is missing says so itself.
 */
export function paidInBasis(...of: Parameters<typeof paymentsBasis>): string | null {
  const words = paymentsBasis(...of);
  return words === RECEIVED_NOT_ON_RECORD ? null : words;
}

/** Whether two amounts of one position are not the same; one that is not known says nothing. */
export const differs = (shown: string | null, stated: string | null): boolean =>
  shown !== null && stated !== null && Number(shown) !== Number(stated);

/**
 * Why a position has no gross MOIC, where it is its payments and not its value: the line under the
 * value says when no valuation is Locked, so this says nothing of it.
 */
export function noMoicReason({
  payments,
  invested,
  distributions,
  grossMoic,
  converted,
}: Pick<InvestmentSummary, 'payments' | 'invested' | 'distributions' | 'grossMoic'> & InList):
  string | null {
  if (grossMoic !== null) return null;
  const waits = unconverted(converted, 'paid_in') ?? unconverted(converted, 'received');
  if (waits !== undefined) return waits;
  if (invested !== null) return distributions === null ? RECEIVED_NOT_ON_RECORD : null;
  return payments === 'missing' ? PAYMENTS_MISSING : null;
}

/** Why there is no figure where nothing was paid in yet: a fee may be on record all the same. */
export const NO_CONTRIBUTION = 'No contribution on record';

/** Why an IRR is open or means nothing: the exchange rate it waits for by its day, else its flag. */
export const noIrrReason = ({
  irrFlag,
  converted,
}: Pick<InvestmentSummary, 'irrFlag'> & InList): string | undefined =>
  (irrFlag === 'rate_missing' ? unconverted(converted, 'irr') : undefined) ?? irrFlagHint(irrFlag);

/**
 * Why each figure of a position is open, for the cell that shows the placeholder in its place
 * (docs/06 section 3), a word on the value included: a row has no line under its NAV. Undefined
 * where the figure is there. One that is known in the currency the position is kept in, and open in
 * the one of the page, names the exchange rate it waits for.
 */
export function openReasons(
  p: Pick<
    InvestmentSummary,
    'payments' | 'invested' | 'distributions' | 'nav' | 'grossMoic' | 'irrFlag'
  > &
    InList,
): Record<'invested' | 'distributions' | 'nav' | 'grossMoic' | 'grossIrr', string | undefined> {
  const unpaid = p.payments === 'missing' ? PAYMENTS_MISSING : NO_CONTRIBUTION;
  const invested =
    p.invested === null ? (unconverted(p.converted, 'paid_in') ?? unpaid) : undefined;
  const received = unconverted(p.converted, 'received') ?? invested ?? RECEIVED_NOT_ON_RECORD;
  const distributions = p.distributions === null ? received : undefined;
  const nav =
    p.nav === null ? (unconverted(p.converted, 'value') ?? NO_LOCKED_VALUATION) : undefined;
  return {
    invested,
    distributions,
    nav,
    // With all three there, a multiple is only open over nothing paid in.
    grossMoic:
      p.grossMoic === null
        ? (invested ?? distributions ?? nav ?? 'Nothing was paid in')
        : undefined,
    grossIrr: noIrrReason(p),
  };
}

/** What a sale lacks, its own words say, with what to add. */
const SAID_OF_A_SALE: readonly string[] = [RECEIVED_NOT_ON_RECORD, NO_LOCKED_VALUATION];

/**
 * The same words on one line, for a row of a file, where no cell can say anything under the
 * pointer: what its amounts rest on and why a figure or the investment date is open, each once,
 * and then what a sale still owes or lacks. Empty where all of it is on record.
 */
export function rowNotes(p: InvestmentSummary): string {
  const why = openReasons(p);
  // What the other figures lack is said of them already: payments, a valuation or a rate.
  const said =
    p.irrFlag === 'payments_missing' ||
    p.irrFlag === 'no_valuation' ||
    [why.invested, why.distributions, why.nav].includes(why.grossIrr);
  // An exchange rate that no other figure waits for is one of a fee, which is part of the return.
  const open = p.irrFlag === 'rate_missing' ? 'Gross IRR not calculable:' : 'Gross IRR';
  const irr = said || why.grossIrr === undefined ? [] : [`${open} ${lowerFirst(why.grossIrr)}`];
  const owed = owedOn(p);
  const sale = p.isActive || (owed !== null && Number(owed) === 0) ? null : saleBasis(p);
  const notes = [
    paymentsBasis(p, [p.invested, p.distributions]),
    why.invested,
    why.distributions,
    why.nav,
    why.grossMoic,
    ...irr,
    entryDay(p) === null ? NO_INVESTMENT_DATE : null,
  ]
    .flatMap((note) => note ?? [])
    .filter((note) => sale === null || !SAID_OF_A_SALE.includes(note));
  const line = [...new Set(notes)].map((note, i) => (i === 0 ? note : lowerFirst(note))).join('; ');
  return [line, sale].filter((part) => part !== null && part !== '').join('. ');
}

const hasOrHave = (n: number): string => (n === 1 ? 'has' : 'have');

/** "2 of 40 positions have", and for a set of one position "The one position has". */
const have = (open: number, all: number, noun = 'position'): string =>
  all === 1 ? `The one ${noun} has` : `${open} of ${plural(all, noun)} ${hasOrHave(open)}`;

/**
 * Which positions of a set have nothing to go into a figure, by what each lacks: "1 of 4 positions
 * has no Locked valuation and 2 have payments missing from the record". Null when none lacks any.
 */
export function openNote(count: number, lacks: readonly Lack[], noun?: string): string | null {
  const open = lacks.filter((o) => o.n > 0);
  if (open.length === 0) return null;
  // Everything the one position of a set lacks goes in one breath.
  const next = (n: number): string => (count === 1 ? '' : `${n} ${hasOrHave(n)} `);
  return joinList(
    open.map(({ n, what }, i) => `${i === 0 ? `${have(n, count, noun)} ` : next(n)}${what}`),
  );
}

/** The same as the reason in the cell of a total they leave open; undefined where nothing does. */
export const notCalculable = (note: string | null): string | undefined =>
  note === null ? undefined : `Not calculable: ${lowerFirst(note)}`;

/**
 * Why a total of the rows of a list is open where every row has the figure, one of them in its own
 * currency alone (docs/08 rule 19.6): how many wait, and for which exchange rates. Undefined where
 * none does.
 */
export const totalWaits = (
  rows: readonly InList[],
  figure: ConvertedFigure,
  noun: string,
): string | undefined => {
  const { day, rate } = rowLacks(rows, figure);
  return notCalculable(openNote(rows.length, [day, rate], noun));
};

type LeftOut = Pick<
  ExposureBucket,
  'withoutValue' | 'withoutPayments' | 'withoutRate' | 'investedWithoutRate'
>;

/** How many positions the sums of a cut leave out for one reason. A cut holds each position once. */
const leftOutOf = (groups: readonly LeftOut[], of: keyof LeftOut): number =>
  groups.reduce((n, group) => n + (group[of] ?? 0), 0);

/** The active positions that are in no NAV because their value waits for an exchange rate. */
export const valuesWithoutRate = ({
  sector,
}: Pick<AnalyticsSummary['exposures'], 'sector'>): number => leftOutOf(sector, 'withoutRate');

/**
 * What sums by group leave out, for the line under them (docs/08 section 18): a position with no
 * value is in no NAV, and one with payments missing in no invested figure; nor is a value, or what
 * was paid in, in another currency that no exchange rate is on record for (section 19). Null when
 * every position is in every sum. The groups are those of one cut; `invested` is false where the
 * page shows their values alone.
 */
export function leftOutNote(groups: readonly LeftOut[], invested = true): string | null {
  const notIn = (n: number, figure: string): string =>
    `${n === 1 ? 'it is' : 'they are'} in no ${figure} here`;
  const paid = (of: keyof LeftOut): number => (invested ? leftOutOf(groups, of) : 0);
  const notes = [
    { n: leftOutOf(groups, 'withoutValue'), what: 'no Locked valuation', figure: 'NAV' },
    {
      n: paid('withoutPayments'),
      what: 'payments missing from the record',
      figure: 'invested figure',
    },
    {
      n: leftOutOf(groups, 'withoutRate'),
      what: 'a value in another currency with no exchange rate',
      figure: 'NAV',
    },
    {
      n: paid('investedWithoutRate'),
      what: 'payments in another currency with no exchange rate',
      figure: 'invested figure',
    },
  ]
    .filter(({ n }) => n > 0)
    .map(
      ({ n, what, figure }) =>
        `${plural(n, 'active position')} ${hasOrHave(n)} ${what}, so ${notIn(n, figure)}.`,
    );
  return notes.length === 0 ? null : notes.join(' ');
}

/** A set of positions as the words on what it leaves open need it. */
type OpenSet = Pick<PooledMetrics, 'count' | 'coverage'> & Partial<Pick<PooledMetrics, 'invested'>>;

/**
 * Why each total of a set of positions is open, for its cell: how many positions leave it so. The
 * line under the set's figures says what the others come to. Undefined where nothing is open.
 *
 * An exchange rate is named where nothing else is what leaves the total open: the set counts the
 * positions that wait for one and not for which of their figures. The line under it names them all.
 */
export function openTotals(
  set: Pick<PooledMetrics, 'count' | 'coverage' | 'invested' | 'nav' | 'irrFlag'>,
): ReturnType<typeof openReasons> {
  const { value, payments, paid, received, day, rate } = lacks(set);
  const why = (...of: Lack[]): string | undefined => notCalculable(openNote(set.count, of));
  const noRate = (isOpen: boolean): string | undefined => (isOpen ? why(rate) : undefined);
  const open = { paid: set.invested === null, value: set.nav === null };
  return {
    invested: why(payments, paid, day) ?? noRate(open.paid),
    distributions: why(payments, paid, received, day) ?? noRate(open.paid),
    nav: why(value) ?? noRate(open.value),
    grossMoic: why(value, payments, paid, received, day) ?? noRate(open.paid || open.value),
    grossIrr: (set.irrFlag === 'rate_missing' ? why(rate) : undefined) ?? irrFlagHint(set.irrFlag),
  };
}

/**
 * What positions of a set lack, by kind, with how many of them do. No figure for what was paid in,
 * no payment missing and none that waits for an exchange rate means that nothing was paid into any
 * of them yet.
 */
function lacks({
  count,
  coverage,
  invested,
}: OpenSet): Record<'value' | 'payments' | 'paid' | 'received' | 'day' | 'rate', Lack> {
  const withoutPayments = coverage?.withoutPayments ?? 0;
  const { day, rate } = poolLacks(coverage);
  const isExplained = withoutPayments + day.n + rate.n > 0;
  return {
    value: { n: coverage?.withoutValue ?? 0, what: 'no Locked valuation' },
    payments: { n: withoutPayments, what: 'payments missing from the record' },
    paid: { n: invested === null && !isExplained ? count : 0, what: lowerFirst(NO_CONTRIBUTION) },
    received: { n: coverage?.withoutDistributions ?? 0, what: NOTHING_SAID_RECEIVED },
    day,
    rate,
  };
}

/** The IRR of the others in words, when they have one that means something. */
function rateOf(over: PoolCoverage['irrOver']): string | null {
  if (over?.irrFlag !== null) return null;
  return over.grossIrr === null ? null : formatPct(over.grossIrr);
}

/** "The other 35", and "the other one" for a single position. */
const numberOrOne = (n: number): string => (n === 1 ? 'one' : String(n));

/** What the positions that have all of it come to: each figure there is, or that nothing was paid. */
function othersCome(over: NonNullable<PoolCoverage['multiplesOver']>, rate: string | null): string {
  const others = `The other ${numberOrOne(over.count)}`;
  if (over.invested === null)
    return `${others} ${hasOrHave(over.count)} ${lowerFirst(NO_CONTRIBUTION)}.`;
  return `${others}: ${joinList([
    `${formatMoneyM(over.invested)} invested`,
    `${formatMoneyM(over.distributions)} distributed`,
    `NAV of ${formatMoneyM(over.nav)}`,
    ...(over.grossMoic === null ? [] : [`gross MOIC of ${formatMoic(over.grossMoic)}`]),
    ...(rate === null ? [] : [`gross IRR of ${rate}`]),
  ])}.`;
}

/**
 * What a set of positions leaves open and what the rest of it comes to, one sentence or two each,
 * for the line under its figures (docs/08 section 18): a figure the whole set does not have shows
 * the placeholder, and this says which positions keep it from one and what the others come to.
 * Nothing when every position has all of it, and nothing of the IRR where the page shows none.
 */
export function coverageNotes(set: OpenSet, irr = true): string[] {
  const { count, coverage } = set;
  const { value, payments, paid, received, day, rate: noRate } = lacks(set);
  const missing = openNote(count, [value, payments, paid, received, day, noRate]);
  if (coverage === null) return missing === null ? [] : [`${missing}.`];
  const { multiplesOver, irrOver } = coverage;
  const rate = irr ? rateOf(irrOver) : null;
  const notes: string[] = [];
  if (missing !== null) {
    const same = irrOver?.count === multiplesOver?.count;
    // Where nobody has paid in yet, the others come to nothing either.
    const rest =
      multiplesOver === null || paid.n > 0
        ? ''
        : ` ${othersCome(multiplesOver, same ? rate : null)}`;
    notes.push(`${missing}.${rest}`);
  }
  if (!irr) return notes;
  if (coverage.withoutDates === count) {
    const values = coverage.withoutValue === 0 ? '' : ' and a Locked valuation of each position';
    notes.push(
      `Payments are known only as totals, without their dates, so there is no gross IRR. The dated cash flows${values} would give one.`,
    );
  } else if (coverage.withoutDates > 0) {
    const over =
      rate === null || irrOver === null
        ? ''
        : ` Over the ${numberOrOne(irrOver.count)} with ${coverage.withoutValue === 0 ? '' : 'a value and '}dated payments it is ${rate}.`;
    notes.push(
      `${have(coverage.withoutDates, count)} payments known only as totals, without their dates, so no gross IRR covers them all.${over}`,
    );
  }
  return notes;
}
