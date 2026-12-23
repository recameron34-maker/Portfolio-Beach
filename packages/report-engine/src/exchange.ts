import {
  D,
  ONE,
  dateWords,
  exchanged,
  ratesMissing,
  ratesOnce,
  toCents,
  toDecimalString,
} from '@pb/calc';
import type {
  Decimal,
  Exchange,
  Exchanged,
  IsoDate,
  MovedInCurrency,
  RateNeeded,
  RateUsed,
  RatesMissing,
  Unconverted,
} from '@pb/calc';

/*
 * The line of a position that is kept in another currency than its package (docs/08 section 7 and
 * rule 19.8, decision 0041 D26): its figures in the package's currency, the rates behind them and
 * what waits for one, and the sentence that says so on a page and in a file.
 */

/** The figures of a line that stand on an amount of the record. The gain or loss stands on them. */
export type LineFigure = 'beginNav' | 'contributions' | 'distributions' | 'endNav';

/** A rate that counted: the currency, the day it was asked for, the day it is of and its US dollars. */
export interface RateOnRecord {
  currency: string;
  day: string;
  date: string;
  dollars: string;
}

/** How a line was put into the currency of its package (content version 6). */
export interface LineExchange {
  /** The currency the position is kept in. */
  from: string;
  /** Every rate it took, each once, by day. */
  rates: readonly RateOnRecord[];
  /** What is known in the position's own currency and open here, and why. */
  open: readonly { figure: LineFigure; why: Unconverted }[];
  /** The rates that are missing, by currency. */
  ratesMissing: readonly { currency: string; days: readonly string[] }[];
  /** All of it in a sentence, which the page shows and the notes of a file print. */
  note: string;
}

/** The amounts of a line in the position's own currency, with the days the two values are of. */
export interface OwnFigures {
  /** Null where there is none on record, and for a line that starts from nothing. */
  begin: { nav: Decimal; day: IsoDate } | null;
  end: { nav: Decimal; day: IsoDate } | null;
  /** Entered in the quarter: the line starts from nothing, and its gain asks for no begin. */
  startsFromNothing: boolean;
}

/** The same amounts in the currency of the package. */
export interface FiguresInCurrency {
  begin: Decimal | null;
  paidIn: Decimal | null;
  received: Decimal | null;
  end: Decimal | null;
  exchange: LineExchange;
}

const FIGURE_WORDS: Readonly<Record<LineFigure, string>> = {
  beginNav: 'begin NAV',
  contributions: 'contributions',
  distributions: 'distributions',
  endNav: 'end NAV',
};

/** "a", "a and b", "a, b and c". */
const listed = (items: readonly string[]): string =>
  items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)!}`;

/** "EUR on Jun 30, 2025", for each day of each currency. */
export const missingRatesWords = (
  missing: readonly { currency: string; days: readonly string[] }[],
): string =>
  listed(missing.map(({ currency, days }) => `${currency} on ${listed(days.map(dateWords))}`));

/** "1.0850 US dollars for 1 EUR on Mar 28, 2025", with the day it stands for where that is another. */
function rateWords({ currency, day, date, dollars }: RateOnRecord): string {
  const figure = D(dollars);
  const rate = figure.toFixed(Math.max(4, figure.decimalPlaces()));
  const on = day === date ? '' : `, the last before ${dateWords(day)}`;
  return `${rate} US dollars for ${ONE.toFixed()} ${currency} on ${dateWords(date)}${on}`;
}

/** What is open of a line, in the order a line is read: the gain or loss waits for each of them. */
function openWords(open: readonly LineFigure[]): string {
  const isOpen = (figure: LineFigure): boolean => open.includes(figure);
  const read: readonly LineFigure[] = ['beginNav', 'contributions', 'distributions'];
  return listed([
    ...read.filter(isOpen).map((figure) => FIGURE_WORDS[figure]),
    'gain or loss',
    ...(isOpen('endNav') ? [FIGURE_WORDS.endNav] : []),
  ]);
}

function noteOf(to: string, line: Omit<LineExchange, 'note'>, hasGain: boolean): string {
  const { from, rates, open, ratesMissing: missing } = line;
  const of = (why: Unconverted): LineFigure[] =>
    open.filter((o) => o.why === why).map((o) => o.figure);
  const [noRate, noDay] = [of('no_rate'), of('no_day')];
  const taken =
    rates.length === 0
      ? `Kept in ${from} and shown in ${to}.`
      : `Kept in ${from} and shown in ${to} at the exchange rates on record: ${rates.map(rateWords).join('; ')}.`;
  return [
    taken,
    ...(hasGain ? ['The gain or loss holds what the exchange rate did.'] : []),
    ...(noRate.length === 0
      ? []
      : [
          `Not calculable in ${to}, for want of an exchange rate for ${missingRatesWords(missing)}: ${openWords(noRate)}.`,
        ]),
    ...(noDay.length === 0
      ? []
      : [
          `Not calculable in ${to}, as its payments are known as a total without their days: ${openWords(noDay)}.`,
        ]),
  ].join(' ');
}

/**
 * The amounts of a line in the currency of its package: each value at the rate of the day of the
 * mark behind it, and what moved between the two as rule 19.8 has it. Each is to the cent, rounded
 * half up once, as a package writes every amount (decision 0031, D16): a rate has up to eight
 * places, and a workbook's number keeps no more than fifteen digits.
 */
export function figuresIn(
  own: OwnFigures,
  moved: MovedInCurrency,
  exchange: Exchange,
): FiguresInCurrency {
  const at = (value: OwnFigures['begin']): Exchanged | null =>
    value === null ? null : exchanged(value.nav, value.day, exchange);
  const [begin, end] = [at(own.begin), at(own.end)];
  const values = [begin, end].filter((value) => value !== null);
  const needed: RateNeeded[] = ratesOnce([...values.flatMap((v) => v.needed), ...moved.needed]);
  const used: RateUsed[] = ratesOnce([...values.flatMap((v) => v.used), ...moved.used]);
  const isWaiting = (value: Exchanged | null): Unconverted | null =>
    value !== null && value.amount === null ? 'no_rate' : null;
  const whys: readonly (readonly [LineFigure, Unconverted | null])[] = [
    ['beginNav', isWaiting(begin)],
    ['contributions', moved.open.paidIn],
    ['distributions', moved.open.received],
    ['endNav', isWaiting(end)],
  ];
  const missing: RatesMissing[] = ratesMissing(needed);
  const line = {
    from: exchange.from,
    rates: used.map(({ currency, day, date, dollars }) => ({
      currency,
      day,
      date,
      dollars: toDecimalString(dollars)!,
    })),
    open: whys.flatMap(([figure, why]) => (why === null ? [] : [{ figure, why }])),
    ratesMissing: missing,
  };
  const written = (amount: Decimal | null): Decimal | null =>
    amount === null ? null : toCents(amount);
  const amounts = {
    begin: written(begin?.amount ?? null),
    paidIn: written(moved.paidIn),
    received: written(moved.received),
    end: written(end?.amount ?? null),
  };
  const hasGain =
    (own.startsFromNothing || amounts.begin !== null) &&
    [amounts.paidIn, amounts.received, amounts.end].every((amount) => amount !== null);
  return { ...amounts, exchange: { ...line, note: noteOf(exchange.to, line, hasGain) } };
}

/**
 * Whether a line has an end NAV in the position's own currency: one that waits for an exchange
 * rate is no position without a mark.
 */
export function hasEndNav(line: {
  endNav: string | null;
  exchange?: LineExchange | undefined;
}): boolean {
  return line.endNav !== null || whyOpen(line, 'endNav') !== null;
}

/** Why a figure of a line is open though the position's own currency has it; null where it does not. */
export function whyOpen(
  line: { exchange?: LineExchange | undefined },
  figure: LineFigure,
): Unconverted | null {
  return line.exchange?.open.find((o) => o.figure === figure)?.why ?? null;
}
