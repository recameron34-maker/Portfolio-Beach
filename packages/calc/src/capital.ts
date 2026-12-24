import type { TypedCashFlow } from './cashflows.js';
import { summarizeFlows } from './cashflows.js';
import type { IsoDate } from './dates.js';
import { compareIso } from './dates.js';
import type { Decimal, DecimalInput } from './decimal.js';
import { CalcError, D, ONE, ZERO, travels } from './decimal.js';

/*
 * What a vehicle has left to invest (docs/08 section 27, rule 27.4, decision 0041 D27): what its
 * clients committed, less what everything it holds takes of that, less the deals it has agreed to
 * and the reserve it keeps. Everything is in the currency of the vehicle and exact to the cent.
 */

const invalid = (message: string): CalcError => new CalcError(message, 'invalid_capital');

function amountOf(raw: DecimalInput, what: string): Decimal {
  const amount = D(raw);
  if (amount.lt(ZERO)) throw invalid(`${what} cannot be below zero`);
  return amount;
}

const larger = (a: Decimal, b: Decimal): Decimal => (a.gte(b) ? a : b);
const smaller = (a: Decimal, b: Decimal): Decimal => (a.lte(b) ? a : b);
const sum = (parts: readonly Decimal[]): Decimal =>
  parts.reduce((total, part) => total.plus(part), ZERO);

/**
 * What is known of the payments of a holding by the day: each of them, or what they come to where
 * a statement says it without all of them (docs/08 section 18).
 */
export type PaymentsKnown =
  | { by: 'payments'; flows: readonly TypedCashFlow[] }
  | {
      by: 'totals';
      paidIn: DecimalInput;
      /** What may be called again of what came back; null where the statement does not say it. */
      recallable: DecimalInput | null;
      /** What came back since and may be called again, on record: at least that did. */
      backSince: DecimalInput;
    };

/** What one holding takes of what its vehicle has to invest. */
export interface Taken {
  /** Paid in, as its page shows it; null where that is not on record. */
  paidIn: string | null;
  /** Fees and expenses paid beside it. */
  fees: string;
  /** Of what came back, what may be called again. */
  cameBack: string;
  /** Still to be paid for it, what may be called again included; all it takes while `paidIn` is null. */
  promised: string;
  /** Paid in and fees, less what came back and may be called again, and what is still to be paid. */
  takes: string | null;
}

interface Paid {
  paidIn: Decimal;
  fees: Decimal;
  /** Null where only totals are stated and none says how much may be called again. */
  recallable: Decimal | null;
  /** What of it is on record then. */
  backSince: Decimal;
}

function paidOf(known: PaymentsKnown): Paid {
  if (known.by === 'payments') {
    const { contributions, recallable, feesAndExpenses } = summarizeFlows(known.flows);
    return { paidIn: contributions, fees: feesAndExpenses, recallable, backSince: ZERO };
  }
  // A total may hold the fees already, so none on record is counted beside it.
  return {
    paidIn: amountOf(known.paidIn, 'what was paid in'),
    fees: ZERO,
    recallable:
      known.recallable === null ? null : amountOf(known.recallable, 'what may be called again'),
    backSince: amountOf(known.backSince, 'what came back since'),
  };
}

/**
 * What came back and may be called again. Where nobody says it, it is what is still open beyond the
 * rest of what was committed, never more than what is open at all, and at least what is on record.
 */
function backOf(
  { paidIn, recallable, backSince }: Paid,
  committed: Decimal | null,
  open: Decimal | null,
): Decimal {
  if (recallable !== null) return recallable;
  if (committed === null || open === null) return backSince;
  return larger(backSince, smaller(open, paidIn.plus(open).minus(committed)));
}

/** One of which nobody knows what was paid: it counts whole, or leaves a gap where nothing says what that is. */
const unpaid = (whole: Decimal | null): Taken => ({
  paidIn: null,
  fees: '0',
  cameBack: '0',
  promised: travels(whole ?? ZERO),
  takes: travels(whole),
});

const taken = (
  { paidIn, fees }: Pick<Paid, 'paidIn' | 'fees'>,
  cameBack: Decimal,
  promised: Decimal,
): Taken => ({
  paidIn: travels(paidIn),
  fees: travels(fees),
  cameBack: travels(cameBack),
  promised: travels(promised),
  takes: travels(paidIn.plus(fees).minus(cameBack).plus(promised)),
});

/**
 * The most that was ever paid in, net of what came back and may be called again, at the end of any
 * day: money that came back stays promised until it is called again, and a call uses it up first.
 */
function mostPaidIn(flows: readonly TypedCashFlow[]): Decimal {
  let net = ZERO;
  let most = ZERO;
  const byDay = [...flows].sort((a, b) => compareIso(a.date, b.date));
  byDay.forEach(({ date, kind, amount }, at) => {
    if (kind === 'contribution') net = net.plus(D(amount).abs());
    if (kind === 'recallable') net = net.minus(D(amount).abs());
    if (byDay[at + 1]?.date !== date) most = larger(most, net);
  });
  return most;
}

/** An investment of a vehicle in a company. */
export interface InvestmentHeld {
  /** Its payments by the day; null where none is known, or some are missing and nobody states what they come to. */
  paid: PaymentsKnown | null;
  /** What the vehicle committed to it: as a schedule says, or what it got of the deal; null where neither does. */
  committed: DecimalInput | null;
  /** What a schedule or a statement says may still be called for it, brought to the day; null where none does. */
  open: DecimalInput | null;
  /**
   * What is still invested in it at cost; null where that is not on record. What it takes needs it
   * only while `paid` is null; what it counts against a limit always (rule 27.5).
   */
  atCost: DecimalInput | null;
  /** Called for it and not paid yet. */
  called: DecimalInput;
  isSold: boolean;
}

/** Rule 27.4 for an investment in a company. */
export function investmentTakes(held: InvestmentHeld): Taken {
  const called = amountOf(held.called, 'a call');
  const committed =
    held.committed === null ? null : amountOf(held.committed, 'what was committed to it');
  if (held.paid === null) {
    if (held.isSold || committed === null) return unpaid(null);
    // A cost may hold expenses beyond what was committed: at least that was paid.
    const atCost = held.atCost === null ? ZERO : amountOf(held.atCost, 'a cost');
    return unpaid(larger(committed, atCost.plus(called)));
  }
  const paid = paidOf(held.paid);
  const open = held.open === null ? null : larger(D(held.open), ZERO);
  const cameBack = backOf(paid, committed, open);
  // Once it is sold nothing of it is owed any more but what was called before.
  if (held.isSold) return taken(paid, cameBack, called);
  if (open !== null) return taken(paid, cameBack, larger(open, called));
  const net = paid.paidIn.minus(cameBack);
  const most = held.paid.by === 'payments' ? mostPaidIn(held.paid.flows) : paid.paidIn;
  const whole = larger(larger(most, committed ?? ZERO), net.plus(called));
  return taken(paid, cameBack, whole.minus(net));
}

/** A commitment of a vehicle to a fund. */
export interface CommitmentHeld {
  amount: DecimalInput;
  /** As of an investment. While it is null the commitment counts whole, as still to be paid. */
  paid: PaymentsKnown | null;
  /** What may still be called, as its page shows it: below zero where more was called than committed. */
  unfunded: DecimalInput | null;
  isSold: boolean;
}

/** Rule 27.4 for a commitment to a fund: the whole of it, or what was called where that is more. */
export function commitmentTakes(held: CommitmentHeld): Taken {
  const amount = amountOf(held.amount, 'a commitment');
  if (held.paid === null) return unpaid(held.isSold ? null : amount);
  const paid = paidOf(held.paid);
  const open = held.unfunded === null ? null : larger(D(held.unfunded), ZERO);
  const cameBack = backOf(paid, amount, open);
  if (held.isSold) return taken(paid, cameBack, ZERO);
  const rest = larger(amount.minus(paid.paidIn).plus(cameBack), ZERO);
  return taken(paid, cameBack, open ?? rest);
}

/** The commitment of one client to a vehicle. */
export interface ClientOfVehicle {
  amount: DecimalInput;
  date: IsoDate;
  /** Its share of the vehicle; null where it is not on record. */
  share: DecimalInput | null;
}

export interface CapitalOfVehicle {
  asOf: IsoDate;
  /** Every commitment of a client on record, one made after the day too: together they show whether all are there. */
  clients: readonly ClientOfVehicle[];
  /** What each investment and each commitment takes. */
  holdings: readonly Taken[];
  /** What the vehicle takes of each deal that is agreed and not closed yet. */
  deals: readonly DecimalInput[];
  /** The reserve in force on the day; null while none is on record. */
  reserve: DecimalInput | null;
}

/** What shows that the commitments of its clients are not all on record. */
export type ClientsMissing = 'none' | 'not_whole';

export interface CapitalLeft {
  /** What its clients have committed by the day; null while a commitment of one is missing. */
  committed: string | null;
  /** The same as far as it is on record. */
  committedOnRecord: string;
  /** Why it is open: nothing is on record by the day, or the shares on record are not those of all. */
  clients: ClientsMissing | null;
  /** What the shares of its clients come to; null unless each of them has one. */
  shares: string | null;
  /** Of the holdings whose payments are known; null while nothing says what one of the others takes. */
  paidIn: string | null;
  fees: string;
  cameBack: string;
  /** Still to be paid for the holdings whose payments are known. */
  promised: string;
  /** What the others take: each counts with what was committed to it. */
  countedWhole: string;
  deals: string;
  reserve: string | null;
  /** Everything that comes off what was committed. */
  taken: string | null;
  /** Below zero where more is taken than was committed. */
  left: string | null;
  /** What is left as a share of what was committed. */
  leftShare: string | null;
}

/**
 * How far the shares of its clients may be from the whole of a vehicle before one is said to be
 * missing: shares given as rounded percentages do not come to exactly 1.
 */
export const SHARES_MAY_MISS = D('0.005');

/** Rule 27.4: what a vehicle has left to invest, with everything it is worked out from. */
export function capitalLeft(vehicle: CapitalOfVehicle): CapitalLeft {
  const { asOf, clients, holdings } = vehicle;
  const by = clients.filter(({ date }) => compareIso(date, asOf) <= 0);
  const onRecord = sum(by.map(({ amount }) => amountOf(amount, 'the commitment of a client')));
  const given = clients.flatMap(({ share }) =>
    share === null ? [] : amountOf(share, 'the share of a client'),
  );
  const shares = given.length > 0 && given.length === clients.length ? sum(given) : null;
  const isWhole = shares === null || shares.minus(ONE).abs().lte(SHARES_MAY_MISS);
  const missing: ClientsMissing | null = by.length === 0 ? 'none' : isWhole ? null : 'not_whole';
  const committed = missing === null ? onRecord : null;

  const of = (part: 'fees' | 'cameBack' | 'promised', from = holdings): Decimal =>
    sum(from.map((holding) => D(holding[part])));
  const deals = sum(vehicle.deals.map((deal) => amountOf(deal, 'what is taken of a deal')));
  const reserve = vehicle.reserve === null ? null : amountOf(vehicle.reserve, 'a reserve');
  const isKnown = holdings.every(({ takes }) => takes !== null);
  const paidIn = isKnown ? sum(holdings.map((holding) => D(holding.paidIn ?? ZERO))) : null;
  const all =
    paidIn === null
      ? null
      : sum(holdings.map(({ takes }) => D(takes ?? ZERO)))
          .plus(deals)
          .plus(reserve ?? ZERO);
  const left = committed === null || all === null ? null : committed.minus(all);
  return {
    committed: travels(committed),
    committedOnRecord: travels(onRecord),
    clients: missing,
    shares: travels(shares),
    paidIn: travels(paidIn),
    fees: travels(of('fees')),
    cameBack: travels(of('cameBack')),
    promised: travels(
      of(
        'promised',
        holdings.filter((held) => held.paidIn !== null),
      ),
    ),
    countedWhole: travels(
      of(
        'promised',
        holdings.filter((held) => held.paidIn === null),
      ),
    ),
    deals: travels(deals),
    reserve: travels(reserve),
    taken: travels(all),
    left: travels(left),
    leftShare:
      left === null || committed === null || committed.isZero()
        ? null
        : travels(left.div(committed)),
  };
}
