import type { FlowSummary, TypedCashFlow } from './cashflows.js';
import { summarizeFlows } from './cashflows.js';
import type { IsoDate } from './dates.js';
import { addDays, isQuarterEnd, laterOf, yearOf } from './dates.js';
import type { Decimal, DecimalInput } from './decimal.js';
import { CalcError, D, ZERO, travels } from './decimal.js';
import { accountChecks, openOnDate, recordCheck } from './fund.js';
import type { StatedTotals } from './payments.js';
import {
  COUNTED_AHEAD_DAYS,
  STATEMENT_SOURCES,
  onRecordAfter,
  paymentsOnDate,
  totalsHeldOn,
} from './payments.js';
import { previousQuarterEnd } from './suggestion.js';
import type { StatementTolerances } from './suggestion.js';

/*
 * A statement against our record, line by line (docs/08 section 28, decision 0041 D41): what an
 * approved capital account statement or a row of a schedule states of one account, each line
 * beside what our own record gives for it. The checks of rule 13.5 are called, not copied; this
 * adds the lines of the statement's own period, the notices due in it, and which of several
 * differences is the same one told again. Nothing is corrected, and nothing of the statement that
 * is compared is in our figure: what is on record are payments, notices, a commitment, the values
 * Locked and, for what no payment on record tells, the statements before it.
 */

/** The lines, in the order they are shown. */
export const STATEMENT_LINES = [
  'committed',
  'opening',
  'contributions',
  'distributions',
  'paid_in',
  'received',
  'recallable',
  'unfunded',
  'closing',
] as const;
export type StatementLine = (typeof STATEMENT_LINES)[number];

/**
 * What stands behind our figure of a line: `statement_and_payments` is the statement before it with
 * the payments since, for an account whose older payments are known as totals only (section 18).
 */
export const LINE_BASES = [
  'commitment',
  'statement',
  'mark',
  'payments',
  'statement_and_payments',
] as const;
export type LineBasis = (typeof LINE_BASES)[number];

/** `not_compared` where the record cannot say: a gap of the record, never a difference. */
export const LINE_ANSWERS = ['agrees', 'differs', 'not_compared'] as const;
export type LineAnswer = (typeof LINE_ANSWERS)[number];

/**
 * What the two amounts alone do not say. It agrees: with a payment of up to 30 days later that the
 * statement counted already, with the fees on record, less the capital that was returned and may be
 * called again, or as the year to date. It differs: by as much as a line above it, of which it is
 * the same difference; or from the payments and not from the notices. It is not compared: for each
 * thing the record or the statement does not say, `older_payments` where our payments come to less
 * than it and nothing on record says that none was made before them: no statement before it, and no
 * day we first invested with its payment.
 */
export const LINE_REASONS = [
  'counted_ahead',
  'with_fees',
  'net_of_returned',
  'year_to_date',
  'same_difference',
  'as_noticed',
  'no_period',
  'no_payments',
  'older_payments',
  'no_closing',
  'no_commitment',
  'no_value',
] as const;
export type LineReason = (typeof LINE_REASONS)[number];

/** What a statement states of one account, each amount without a sign of its own but the balances. */
export interface StatedAccount {
  asOf: IsoDate;
  /** The first day of the period its movements are for; null when it does not say. */
  periodStart: IsoDate | null;
  committed: DecimalInput | null;
  opening: DecimalInput | null;
  contributionsInPeriod: DecimalInput | null;
  distributionsInPeriod: DecimalInput | null;
  /** Paid in and received to its date. */
  paidIn: DecimalInput | null;
  distributions: DecimalInput | null;
  recallable: DecimalInput | null;
  unfunded: DecimalInput | null;
  value: DecimalInput | null;
}

/** An approved statement of the same account, as the one after it is set against it. */
export type StatementOnRecord = StatedTotals & { value: DecimalInput | null };

/** What a notice calls or announces, on the day it is due. */
export interface Noticed {
  date: IsoDate;
  way: 'called' | 'paid_out';
  amount: DecimalInput;
}

/** Our record of an account. */
export interface AccountOnRecord {
  /** Null where nothing was committed: a direct deal. */
  committed: DecimalInput | null;
  /** The day we first invested, where the record states one; null where it knows our first payment only. */
  began: IsoDate | null;
  /** The approved payments, those after the statement's date too. */
  flows: readonly TypedCashFlow[];
  notices: readonly Noticed[];
  /** Every approved statement of it. */
  statements: readonly StatementOnRecord[];
  /** The values Locked for it. */
  marks: readonly { asOf: IsoDate; value: DecimalInput }[];
}

/** The two tolerances of rule 13.5: the rounding of its unit, and the share a total may be off by. */
export type LineTolerances = Pick<
  StatementTolerances,
  'tieToleranceUsd' | 'contributionsTolerancePct'
>;

export interface LineCheck {
  line: StatementLine;
  stated: string;
  /** Null where the record gives none. */
  ours: string | null;
  /** Stated less ours. */
  difference: string | null;
  answer: LineAnswer;
  because: LineReason | null;
  /** For a line of the period: what the notices due in it come to; null with none, and for any other line. */
  noticed: string | null;
  /** The days ours is for: a period's two, that of the statement a total rests on, or the one it is at. */
  from: IsoDate | null;
  to: IsoDate | null;
  basis: LineBasis | null;
}

/** The lines a person has to look at: what is the same difference told again is not one of them. */
export const linesThatDiffer = (checks: readonly LineCheck[]): LineCheck[] =>
  checks.filter(({ answer, because }) => answer === 'differs' && because !== 'same_difference');

/** The days the movements of a statement are for, and those its opening balance may be of. */
interface Period {
  from: IsoDate;
  opensOn: readonly IsoDate[];
  /** False for the quarter that ends on its date, where it does not say when the period began. */
  isStated: boolean;
}

function periodOf({ asOf, periodStart }: StatedAccount): Period | null {
  if (periodStart !== null) {
    if (periodStart > asOf)
      throw new CalcError('the period of the statement starts after its date', 'period_order');
    // Some print the day of the opening balance as the first of the period.
    return { from: periodStart, opensOn: [addDays(periodStart, -1), periodStart], isStated: true };
  }
  if (!isQuarterEnd(asOf)) return null;
  const end = previousQuarterEnd(asOf);
  return { from: addDays(end, 1), opensOn: [end], isStated: false };
}

const bySource = (a: StatementOnRecord, b: StatementOnRecord): number =>
  STATEMENT_SOURCES.indexOf(a.source) - STATEMENT_SOURCES.indexOf(b.source);

/** The statements that close where a period opens: the day before it first, and of a day the one that counts first. */
const closingWhereItOpens = (
  statements: readonly StatementOnRecord[],
  { opensOn }: Period,
): StatementOnRecord[] =>
  opensOn.flatMap((day) => statements.filter(({ asOf }) => asOf === day).sort(bySource));

/** Which sum of the payments a line is set against. */
type Sum = (sums: FlowSummary) => Decimal;
const paidInOf: Sum = ({ contributions }) => contributions;
const withFeesOf: Sum = ({ contributions, feesAndExpenses }) => contributions.plus(feesAndExpenses);
const receivedOf: Sum = ({ distributions }) => distributions;

/**
 * Each line a statement states beside our record of the account (docs/08 section 28).
 *
 * A balance agrees within the tie tolerance, and so does what moved in the period; a total to date
 * and what may still be called agree within that or within the share config gives, as in rule 13.5.
 * Where the payments do not come to it as they are, they are asked once more each way a manager may
 * have counted: with the fees on record, less returned capital that may be called again, and with
 * the payments of up to 30 days after its date.
 */
export function statementAgainstRecord(
  said: StatedAccount,
  record: AccountOnRecord,
  tolerances: LineTolerances,
): LineCheck[] {
  const { asOf } = said;
  const { flows } = record;
  const committed = record.committed === null ? null : D(record.committed);
  const period = periodOf(said);
  const before = period === null ? [] : closingWhereItOpens(record.statements, period);
  const tie = D(tolerances.tieToleranceUsd);
  const near = (stated: Decimal, ours: Decimal): boolean => stated.minus(ours).abs().lte(tie);
  const nearTotal = (stated: Decimal, ours: Decimal): boolean =>
    recordCheck(stated, ours, tolerances).agrees;

  const between = (from: IsoDate | null, to: IsoDate): FlowSummary =>
    summarizeFlows(flows.filter(({ date }) => (from === null || date >= from) && date <= to));
  const ahead = [...new Set(flows.map(({ date }) => date))]
    .filter((day) => day > asOf && day <= addDays(asOf, COUNTED_AHEAD_DAYS))
    .sort();
  /** No payment was made by its date: none can differ from it, and only one counted ahead agrees. */
  const isBare = !flows.some(({ date }) => date <= asOf);

  const answered = (
    line: StatementLine,
    stated: Decimal,
    ours: Decimal,
    more: Pick<LineCheck, 'answer' | 'basis'> & Partial<LineCheck>,
  ): LineCheck => ({
    line,
    stated: travels(stated),
    ours: travels(ours),
    difference: travels(stated.minus(ours)),
    because: null,
    noticed: null,
    from: null,
    to: null,
    ...more,
  });
  const silent = (
    line: StatementLine,
    stated: Decimal,
    because: LineReason,
    more: Partial<LineCheck> = {},
  ): LineCheck => ({
    line,
    stated: travels(stated),
    ours: null,
    difference: null,
    answer: 'not_compared',
    because,
    noticed: null,
    from: null,
    to: null,
    basis: null,
    ...more,
  });
  const balance = (
    line: StatementLine,
    stated: Decimal,
    ours: Decimal,
    more: Pick<LineCheck, 'basis' | 'to'>,
  ): LineCheck =>
    answered(line, stated, ours, { answer: near(stated, ours) ? 'agrees' : 'differs', ...more });

  const lineOf = (
    amount: DecimalInput | null,
    of: (stated: Decimal) => LineCheck,
  ): LineCheck | null => (amount === null ? null : of(D(amount)));

  /* ---- The balances ---- */

  const opening = (stated: Decimal): LineCheck => {
    if (period === null) return silent('opening', stated, 'no_period');
    const closed = before.find(({ value }) => value !== null);
    if (closed !== undefined)
      return balance('opening', stated, D(closed.value ?? ZERO), {
        basis: 'statement',
        to: closed.asOf,
      });
    const locked = period.opensOn.flatMap((day) => record.marks.filter((one) => one.asOf === day));
    const [mark] = locked;
    return mark === undefined
      ? silent('opening', stated, 'no_closing', { to: period.opensOn[0] ?? null })
      : balance('opening', stated, D(mark.value), { basis: 'mark', to: mark.asOf });
  };
  const closing = (stated: Decimal): LineCheck => {
    const mark = record.marks.find((one) => one.asOf === asOf);
    return mark === undefined
      ? silent('closing', stated, 'no_value', { to: asOf })
      : balance('closing', stated, D(mark.value), { basis: 'mark', to: asOf });
  };

  /* ---- What moved in the period ---- */

  /** The first day of the period a side's payments count from: after those the statement before had counted. */
  const startOf = (side: 'paidIn' | 'received', { from }: Period): IsoDate => {
    const [last] = before;
    const first = last?.asOf === from ? addDays(from, 1) : from;
    const says = side === 'paidIn' ? 'paidIn' : 'distributions';
    const total = before.find((one) => one[says] !== null);
    const held = total === undefined ? null : totalsHeldOn(total, flows)[side];
    return held === null ? first : laterOf(first, addDays(held, 1));
  };
  /** Both lines are short by the capital that was returned and may be called again: rule 13.5 (d). */
  const isShortByReturned = (
    paid: DecimalInput | null,
    back: DecimalInput | null,
    ours: { paidIn: Decimal; received: Decimal; recallable: Decimal },
  ): boolean =>
    accountChecks(
      {
        beginningBalance: null,
        contributionsToDate: paid,
        distributionsToDate: back,
        unfunded: null,
        share: null,
      },
      {
        commitment: ZERO,
        paidIn: ours.paidIn,
        distributed: ours.received,
        recallable: ours.recallable,
        priorClose: null,
      },
      tolerances,
    ).returnedCapital !== null;
  const netsInPeriod = (): boolean => {
    if (period === null) return false;
    const paid = between(startOf('paidIn', period), asOf);
    const back = between(startOf('received', period), asOf);
    return isShortByReturned(said.contributionsInPeriod, said.distributionsInPeriod, {
      paidIn: paid.contributions,
      received: back.distributions,
      recallable: back.recallable,
    });
  };
  const moved = (line: 'contributions' | 'distributions', stated: Decimal): LineCheck => {
    if (period === null) return silent(line, stated, 'no_period', { to: asOf });
    const isPaid = line === 'contributions';
    const from = startOf(isPaid ? 'paidIn' : 'received', period);
    const due = record.notices.filter(
      ({ date, way }) => (way === 'called') === isPaid && date >= period.from && date <= asOf,
    );
    const noticed =
      due.length === 0 ? null : due.reduce((sum, { amount }) => sum.plus(D(amount).abs()), ZERO);
    const about = { noticed: travels(noticed), from, to: asOf };

    const ways: readonly Sum[] = isPaid ? [paidInOf, withFeesOf] : [receivedOf];
    const plain = (ways[0] ?? paidInOf)(between(from, asOf));
    const say = (ours: Decimal, more: Partial<LineCheck>): LineCheck =>
      answered(line, stated, ours, { answer: 'agrees', basis: 'payments', ...about, ...more });
    const comesTo = (first: IsoDate, to: IsoDate, because: LineReason | null): LineCheck | null => {
      for (const [at, way] of ways.entries()) {
        const ours = way(between(first, to));
        if (near(stated, ours))
          return say(ours, {
            because: because ?? (at === 0 ? null : 'with_fees'),
            from: first,
            to,
          });
      }
      return null;
    };
    const countedAhead = firstOf(ahead, (day) => comesTo(from, day, 'counted_ahead'));
    if (isBare) return countedAhead ?? silent(line, stated, 'no_payments', about);
    const agreed =
      comesTo(from, asOf, null) ??
      (netsInPeriod() ? say(plain, { because: 'net_of_returned' }) : null) ??
      countedAhead ??
      (period.isStated ? null : comesTo(`${String(yearOf(asOf))}-01-01`, asOf, 'year_to_date'));
    if (agreed !== null) return agreed;
    if (!period.isStated) return say(plain, { answer: 'not_compared', because: 'no_period' });
    const asNoticed = noticed !== null && near(stated, noticed);
    return say(plain, { answer: 'differs', because: asNoticed ? 'as_noticed' : null });
  };

  /* ---- The totals to its date ---- */

  const earlier = record.statements.filter((one) => one.asOf < asOf);
  /** What the record gives by a day without this statement: the payments, or an earlier one with those since. */
  const knownBy = (day: IsoDate): Known => {
    const payments = { flows, statements: earlier, asOf: day };
    const { paidIn, received, recallable, statement, addedAfter } = paymentsOnDate(payments);
    const { feesAndExpenses } = between(addedAfter && addDays(addedAfter.paidIn, 1), day);
    const since = addedAfter === null ? null : onRecordAfter(payments, addedAfter);
    const open = committed === null ? null : openOnDate(committed, payments);
    return {
      paid_in: [paidIn, paidIn.plus(feesAndExpenses)],
      received: received === null ? [] : [received],
      recallable: recallable === null ? [] : [recallable],
      unfunded: open === null ? [] : [open, open.minus(feesAndExpenses)],
      returned: since?.recallable ?? recallable ?? ZERO,
      rests: {
        from: addedAfter === null ? null : (statement?.asOf ?? null),
        basis: addedAfter === null ? 'payments' : 'statement_and_payments',
      },
      isFirst: statement === null,
    };
  };
  const known = knownBy(asOf);
  const [paidInNow = ZERO] = known.paid_in;
  const [receivedNow = null] = known.received;
  const nets =
    receivedNow !== null &&
    isShortByReturned(said.paidIn, said.distributions, {
      paidIn: paidInNow,
      received: receivedNow,
      recallable: known.returned,
    });
  /** Our payments hold what it says of a side: nothing older than them is missing of that. */
  const isWhole = (stated: DecimalInput | null, ours: Decimal | null): boolean =>
    stated !== null && ours !== null && nearTotal(D(stated), ours);

  /** What we paid on the day we first invested is on record: nothing is older than our payments. */
  const { began } = record;
  const isFromStart =
    began !== null && flows.some(({ kind, date }) => kind === 'contribution' && date <= began);
  /** With nothing on record of what came before them, what our payments fall short of may be older. */
  const mayBeOlder = (line: TotalLine, stated: Decimal, ours: Decimal): boolean => {
    if (!known.isFirst || isFromStart) return false;
    if (line === 'unfunded') return stated.lt(ours) && !isWhole(said.paidIn, paidInNow);
    if (line === 'recallable' && isWhole(said.distributions, receivedNow)) return false;
    return stated.gt(ours);
  };
  const total = (line: TotalLine, stated: Decimal): LineCheck => {
    const comesTo = (day: IsoDate, because: LineReason | null): LineCheck | null => {
      const by = knownBy(day);
      const at = by[line].findIndex((ours) => nearTotal(stated, ours));
      const ours = by[line][at];
      if (ours === undefined) return null;
      const reason = because ?? (at === 0 ? null : 'with_fees');
      return answered(line, stated, ours, {
        answer: 'agrees',
        because: reason,
        ...by.rests,
        to: day,
      });
    };
    const countedAhead = firstOf(ahead, (day) => comesTo(day, 'counted_ahead'));
    if (isBare) return countedAhead ?? silent(line, stated, 'no_payments', { to: asOf });
    const [ours] = known[line];
    if (ours === undefined)
      return silent(line, stated, 'older_payments', { from: known.rests.from, to: asOf });
    const isNet = nets && (line === 'paid_in' || line === 'received');
    const say = (more: Pick<LineCheck, 'answer' | 'because'>): LineCheck =>
      answered(line, stated, ours, { ...more, ...known.rests, to: asOf });
    return (
      comesTo(asOf, null) ??
      (isNet ? say({ answer: 'agrees', because: 'net_of_returned' }) : null) ??
      countedAhead ??
      (mayBeOlder(line, stated, ours)
        ? say({ answer: 'not_compared', because: 'older_payments' })
        : say({ answer: 'differs', because: null }))
    );
  };

  const found = [
    lineOf(said.committed, (stated) =>
      committed === null
        ? silent('committed', stated, 'no_commitment')
        : balance('committed', stated, committed, { basis: 'commitment', to: null }),
    ),
    lineOf(said.opening, opening),
    lineOf(said.contributionsInPeriod, (stated) => moved('contributions', stated)),
    lineOf(said.distributionsInPeriod, (stated) => moved('distributions', stated)),
    lineOf(said.paidIn, (stated) => total('paid_in', stated)),
    lineOf(said.distributions, (stated) => total('received', stated)),
    lineOf(said.recallable, (stated) => total('recallable', stated)),
    lineOf(said.unfunded, (stated) =>
      committed === null
        ? silent('unfunded', stated, 'no_commitment', { to: asOf })
        : total('unfunded', stated),
    ),
    lineOf(said.value, closing),
  ].flatMap((one) => (one === null ? [] : [one]));
  return toldOnce(found, near);
}

/** The lines that are a total to a date. */
type TotalLine = 'paid_in' | 'received' | 'recallable' | 'unfunded';

/** What the record gives of each total by a day: as it is, and with the fees where they may be in it. */
interface Known extends Record<TotalLine, readonly Decimal[]> {
  /** What came back and may be called again, of the payments that are added up here. */
  returned: Decimal;
  rests: Pick<LineCheck, 'from' | 'basis'>;
  /** No statement before it says what was paid in. */
  isFirst: boolean;
}

/** What the first of several days answers; null when none does. */
function firstOf<T>(days: readonly IsoDate[], answer: (day: IsoDate) => T | null): T | null {
  for (const day of days) {
    const found = answer(day);
    if (found !== null) return found;
  }
  return null;
}

/**
 * One payment that is missing is behind the period, the total and what may still be called. The
 * line that names it most closely tells it, and one below that is off by the same amount says so;
 * where that line is short of older payments, the one below is too.
 */
function toldOnce(
  checks: readonly LineCheck[],
  near: (one: Decimal, other: Decimal) => boolean,
): LineCheck[] {
  const off = new Map<StatementLine, Off>();
  for (const { line, answer, because, difference } of checks) {
    const isOlder = because === 'older_payments';
    if (difference !== null && (answer === 'differs' || isOlder))
      off.set(line, { by: D(difference), isOlder });
  }
  /** What the lines above a line leave it off by; null where none of them is off. */
  const explains = (line: StatementLine): Off | null => {
    if (line === 'paid_in') return off.get('contributions') ?? null;
    if (line === 'received') return off.get('distributions') ?? null;
    if (line !== 'unfunded') return null;
    const paid = off.get('paid_in') ?? off.get('contributions');
    const added = [off.get('committed'), off.get('recallable')].filter((one) => one !== undefined);
    if (paid === undefined && added.length === 0) return null;
    return {
      by: added.reduce((sum, one) => sum.plus(one.by), ZERO).minus(paid?.by ?? ZERO),
      isOlder: [paid, ...added].some((one) => one?.isOlder === true),
    };
  };
  // In their order: what a line is said to be decides what the ones below it are.
  return checks.map((check) => {
    const own = off.get(check.line);
    const told = explains(check.line);
    if (own === undefined || told === null || !near(own.by, told.by)) return check;
    off.set(check.line, { ...own, isOlder: told.isOlder });
    return told.isOlder
      ? { ...check, answer: 'not_compared', because: 'older_payments' }
      : { ...check, answer: 'differs', because: 'same_difference' };
  });
}

/** How far a line is from ours, and whether that may be what was paid before our first payment. */
interface Off {
  by: Decimal;
  isOlder: boolean;
}
