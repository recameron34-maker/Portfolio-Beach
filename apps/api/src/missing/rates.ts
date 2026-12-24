import {
  addMonths,
  alignedQuarterEnd,
  containingQuarterEnd,
  exchanged,
  inCurrency,
  latestQuarterEndOnOrBefore,
  openIn,
  summarizeFlows,
} from '@pb/calc';
import type { PositionOnDate, RateNeeded, RateUsed, TypedCashFlow } from '@pb/calc';
import type { HeldBack } from '@pb/contracts';
import { fmtDate } from '../common/dates.js';
import { joinList, plural } from '../common/format.js';
import type { NavSeriesOptions } from '../portfolio/metrics.js';
import type { Exchanges } from '../portfolio/money.js';

/*
 * The exchange rates that the figures of the pages stand on (docs/08 section 19, decision 0041
 * D26): each day that an amount kept in one currency and shown in another counts at, with whose it
 * is and what is not shown without it. Whether a rate is there is said by the rules the figures go
 * by. Pure.
 */

/** Whose amounts are in one currency and shown in others. */
export interface InAnotherCurrency {
  /** What its lines call it: the number of a position, the name of a fund or a client. */
  name: string;
  vehicleName: string;
  currency: string;
  /** The other currencies a page shows it in: the book's, and that of its vehicle. */
  shownIn: readonly string[];
  /** Its own figures on the date, with the flows behind them and which of them are known. */
  figures: {
    on: PositionOnDate;
    flows: readonly TypedCashFlow[];
    known: readonly HeldBack[];
  } | null;
  /** Its Locked values by the date. */
  marks: readonly { day: string; value: string }[];
  /** What was committed, and whether what may still be called is known. */
  committed: { amount: string; unfunded: boolean } | null;
  /** The company's quarter at entry, where it is reported in another currency than the position's. */
  entryQuarter: { day: string; currency: string } | null;
}

export interface RateRules {
  exchanges: Exchanges;
  /** Which quarter ends a page shows the NAV of. */
  series: NavSeriesOptions;
  /** How old the rate of what is still open may be, in days. */
  openDaysBack: number;
}

/** What an amount is, as the line of its rate says it. */
const AMOUNTS = {
  payment: 'a payment of',
  value: 'the value of',
  by_quarter: 'the NAV by quarter of',
  entry_quarter: 'the company figures at entry of',
  committed: 'what was committed to or by',
} as const;
type Amount = keyof typeof AMOUNTS;
const IN_ORDER = Object.keys(AMOUNTS) as Amount[];

interface Use {
  currency: string;
  /** Null for what is still open, which counts at the last rate there is. */
  day: string | null;
  isKnown: boolean;
  amount: Amount;
  holdsBack: readonly HeldBack[];
}

/** One rate that some figure stands on. */
export interface RateAsked {
  currency: string;
  day: string | null;
  isKnown: boolean;
  vehicleNames: string[];
  /** What it is for, in words. */
  why: string;
  holdsBack: HeldBack[];
}

const usesOf = (
  { used, needed }: { used: readonly RateUsed[]; needed: readonly RateNeeded[] },
  amount: Amount,
  holdsBack: readonly HeldBack[],
): Use[] => {
  const use =
    (isKnown: boolean) =>
    ({ currency, day }: RateNeeded): Use => ({
      currency,
      day: amount === 'committed' ? null : day,
      isKnown,
      amount,
      holdsBack,
    });
  return [...used.map(use(true)), ...needed.map(use(false))];
};

/** The rates behind the figures of the date, each for the payments and the value of its day. */
function ofFigures(
  { on, flows, known }: NonNullable<InAnotherCurrency['figures']>,
  asOf: string,
  exchange: ReturnType<Exchanges>,
): Use[] {
  const { conversion } = inCurrency(on, flows, asOf, exchange);
  if (conversion === undefined) return [];
  // The IRR ends on the value: a payment made after it waits for no return (docs/08 section 2).
  const { reported } = on;
  const irrEndsOn = reported === null || reported.usedUp ? asOf : reported.countedFrom;
  return usesOf(conversion, 'payment', []).flatMap((use): Use[] => {
    const paid = flows.filter(({ date }) => date === use.day);
    const each: { amount: Amount; holdsBack: HeldBack[] }[] = [];
    if (paid.length > 0) {
      const { contributions, distributions } = summarizeFlows(paid);
      const holdsBack: HeldBack[] = [];
      if (!contributions.isZero()) holdsBack.push('paid_in');
      if (!distributions.isZero()) holdsBack.push('received');
      if (holdsBack.length > 0) holdsBack.push('multiple');
      if (paid.some(({ date }) => date <= irrEndsOn)) holdsBack.push('irr');
      each.push({ amount: 'payment', holdsBack });
    }
    if (reported?.date === use.day)
      each.push({ amount: 'value', holdsBack: ['value', 'multiple', 'irr'] });
    return each.map(({ amount, holdsBack }) => ({
      ...use,
      amount,
      holdsBack: holdsBack.filter((figure) => known.includes(figure)),
    }));
  });
}

/** Every rate the figures of one of them stand on, wherever a page shows them. */
function ratesOf(one: InAnotherCurrency, asOf: string, rules: RateRules): Use[] {
  const { exchanges, series } = rules;
  const { figures, marks, committed, entryQuarter } = one;
  const lastQuarter = latestQuarterEndOnOrBefore(asOf);
  const firstShown = containingQuarterEnd(addMonths(lastQuarter, -3 * (series.quarters - 1)));
  return [
    ...one.shownIn.flatMap((to) => {
      const exchange = exchanges(one.currency, to);
      return [
        ...(figures === null ? [] : ofFigures(figures, asOf, exchange)),
        ...marks
          .filter(({ day }) => alignedQuarterEnd(day, series.toleranceDays) >= firstShown)
          .flatMap(({ day, value }) =>
            usesOf(exchanged(value, day, exchange), 'by_quarter', ['nav_by_quarter']),
          ),
        ...(committed === null
          ? []
          : usesOf(openIn(committed.amount, asOf, exchange), 'committed', [
              'committed',
              ...(committed.unfunded ? (['unfunded'] as const) : []),
            ])),
      ];
    }),
    ...(entryQuarter === null
      ? []
      : usesOf(
          exchanged('1', entryQuarter.day, exchanges(entryQuarter.currency, one.currency)),
          'entry_quarter',
          ['value_creation'],
        )),
  ];
}

/** How many of those that wait for one rate its line names. */
const NAMED = 3;

const named = (names: ReadonlySet<string>): string => {
  const [each, rest] = [[...names].slice(0, NAMED), names.size - NAMED];
  return joinList(rest > 0 ? [...each, plural(rest, 'other')] : each);
};

/**
 * Every rate that a figure of these stands on, each once: those that are missing first in the
 * order of what waits for them, then by day. `figures` is the order what they hold back is said in.
 */
export function ratesAsked(
  each: readonly InAnotherCurrency[],
  asOf: string,
  rules: RateRules,
  figures: readonly HeldBack[],
): RateAsked[] {
  interface Gathered {
    use: Use;
    by: Map<Amount, Set<string>>;
    names: Set<string>;
    vehicles: Set<string>;
    holdsBack: Set<HeldBack>;
  }
  const all = new Map<string, Gathered>();
  for (const one of each)
    for (const use of ratesOf(one, asOf, rules)) {
      const key = `${use.currency} ${use.day ?? ''}`;
      const kept: Gathered = all.get(key) ?? {
        use,
        by: new Map(),
        names: new Set(),
        vehicles: new Set(),
        holdsBack: new Set(),
      };
      all.set(key, kept);
      kept.by.set(use.amount, (kept.by.get(use.amount) ?? new Set()).add(one.name));
      kept.names.add(one.name);
      kept.vehicles.add(one.vehicleName);
      for (const figure of use.holdsBack) kept.holdsBack.add(figure);
    }
  const whyOf = ({ by, use }: Gathered): string => {
    const amounts = IN_ORDER.flatMap((amount) => {
      const names = by.get(amount);
      return names === undefined ? [] : [`${AMOUNTS[amount]} ${named(names)}`];
    });
    return use.day === null
      ? `For ${joinList(amounts)}: the last rate on record counts, at most ${String(rules.openDaysBack)} days old.`
      : `For ${joinList(amounts)}.`;
  };
  return [...all.values()]
    .sort(
      (a, b) =>
        b.names.size - a.names.size ||
        (a.use.currency < b.use.currency ? -1 : a.use.currency > b.use.currency ? 1 : 0) ||
        ((a.use.day ?? '') < (b.use.day ?? '') ? -1 : 1),
    )
    .map((one) => ({
      currency: one.use.currency,
      day: one.use.day,
      isKnown: one.use.isKnown,
      vehicleNames: [...one.vehicles].sort(),
      why: whyOf(one),
      holdsBack: figures.filter((figure) => one.holdsBack.has(figure)),
    }));
}

/** What a line about a rate is called: "EUR on Jun 30, 2022", "EUR, the latest rate". */
export const rateName = ({ currency, day }: Pick<RateAsked, 'currency' | 'day'>): string =>
  day === null ? `${currency}, the latest rate` : `${currency} on ${fmtDate(day)}`;
