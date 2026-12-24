import type {
  AccountInCurrency,
  BridgePoint,
  CommitmentAccountInput,
  Conversion,
  ExchangeRate,
  Exchange,
  GainInCurrency,
  IsoDate,
  MovedInCurrency,
  PoolCoverage,
  PooledFigures,
  PositionOnDate,
  PositionOnDateInput,
  RateNeeded,
  RateOfADay,
  RateTable,
  RateUsed,
  ReportedFacts,
} from '../index.js';
import {
  ZERO,
  commitmentAccountIn,
  exchanged,
  gainByDriver,
  gainInCurrency,
  inCurrency,
  movedInCurrency,
  poolCoverage,
  pooledFigures,
  pooledOnDate,
  positionOnDate,
  rateOn,
  rateTable,
  reportedAsItTravels,
  toDecimalString,
  totalGain,
  valueCreationBridge,
} from '../index.js';

/*
 * The answers of docs/08 section 19 as they travel, for golden file 56 and for the random books the
 * Python twin recomputes: one rendering, so that both ask for the same things.
 */

/** A position in its own currency. */
export type PositionInCurrency = Omit<PositionOnDateInput, 'asOf'> & { currency: string };

interface Asked {
  asOf: IsoDate;
  /** The currency the figures are asked for in. */
  to: string;
  daysBack: number;
  /** Rates that are taken away for this question, as `EUR 2022-06-30`. */
  without?: readonly string[];
}

export interface CurrencyQuestions {
  rates: readonly ExchangeRate[];
  positions: Record<string, PositionInCurrency>;
  lookups: readonly { currency: string; day: IsoDate; daysBack: number }[];
  amounts: readonly { amount: string; from: string; to: string; day: IsoDate; daysBack: number }[];
  cases: readonly (Asked & { position: string })[];
  pools: readonly (Asked & { positions: readonly string[] })[];
  gains: readonly (Asked & {
    position: string;
    entry: BridgePoint;
    current: BridgePoint;
  })[];
  /** Commitments, whose own amount and unfunded part are open (rule 19.4). */
  accounts: readonly (Asked &
    CommitmentAccountInput & { currency: string; openDaysBack: number })[];
  /** What moved between the value of `from`, or the start, and that of the day asked for. */
  moves: readonly (Asked & { position: string; from: IsoDate | null })[];
}

interface RateSaid {
  date: IsoDate;
  dollars: string;
}

interface ConversionSaid extends Omit<Conversion, 'needed' | 'used' | 'valueAt'> {
  needed: RateNeeded[];
  used: (RateNeeded & RateSaid)[];
  valueAt: (RateNeeded & RateSaid)[];
}

export interface CurrencyAnswers {
  lookups: (RateSaid | null)[];
  amounts: { amount: string | null; used: (RateNeeded & RateSaid)[]; needed: RateNeeded[] }[];
  cases: (PooledFigures & {
    reported: ReportedFacts | null;
    conversion: ConversionSaid | null;
  })[];
  pools: (PooledFigures & { coverage: PoolCoverage | null })[];
  gains: (Record<string, string | null> | null)[];
  accounts: (Omit<AccountInCurrency, 'conversion'> & {
    conversion: Pick<ConversionSaid, 'from' | 'to' | 'undated' | 'needed' | 'valueAt'> & {
      openAt: (RateNeeded & RateSaid)[];
    };
  })[];
  moves: (Pick<MovedInCurrency, 'hasMoved' | 'open'> & {
    paidIn: string | null;
    received: string | null;
    needed: RateNeeded[];
    used: (RateNeeded & RateSaid)[];
  })[];
}

const said = (rate: RateOfADay): RateSaid => ({
  date: rate.date,
  dollars: toDecimalString(rate.dollars)!,
});
const usedAsItTravels = (used: readonly RateUsed[]): (RateNeeded & RateSaid)[] =>
  used.map((rate) => ({ currency: rate.currency, day: rate.day, ...said(rate) }));

function conversionAsItTravels(conversion: Conversion | undefined): ConversionSaid | null {
  if (conversion === undefined) return null;
  return {
    ...conversion,
    needed: [...conversion.needed],
    used: usedAsItTravels(conversion.used),
    valueAt: usedAsItTravels(conversion.valueAt),
  };
}

const PARTS = [
  'ebitdaGrowth',
  'multipleExpansion',
  'debtPaydown',
  'other',
  'revenueGrowth',
  'marginChange',
  'exchangeRate',
] as const satisfies readonly (keyof GainInCurrency)[];

/** Every question of a book in more than one currency, answered. */
export function currencyAnswers(asked: CurrencyQuestions): CurrencyAnswers {
  const tables = new Map<string, RateTable>();
  const ratesOf = ({ without = [] }: Pick<Asked, 'without'>): RateTable => {
    const key = without.join(' ');
    const table =
      tables.get(key) ??
      rateTable(asked.rates.filter((r) => !without.includes(`${r.currency} ${r.date}`)));
    tables.set(key, table);
    return table;
  };
  const named = (name: string): PositionInCurrency => {
    const position = asked.positions[name];
    if (position === undefined) throw new Error(`no position is named ${name}`);
    return position;
  };
  const exchangeOf = (name: string, question: Asked): Exchange => ({
    from: named(name).currency,
    to: question.to,
    rates: ratesOf(question),
    daysBack: question.daysBack,
  });
  const own = (name: string, asOf: IsoDate): PositionOnDate =>
    positionOnDate({ ...named(name), asOf });
  const held = (name: string, question: Asked): PositionOnDate =>
    inCurrency(
      own(name, question.asOf),
      named(name).flows,
      question.asOf,
      exchangeOf(name, question),
    );

  return {
    lookups: asked.lookups.map(({ currency, day, daysBack }) => {
      const rate = rateOn(ratesOf({}), currency, day, daysBack);
      return rate === null ? null : said(rate);
    }),
    amounts: asked.amounts.map(({ amount, day, ...exchange }) => {
      const answer = exchanged(amount, day, { ...exchange, rates: ratesOf({}) });
      return {
        amount: toDecimalString(answer.amount),
        used: usedAsItTravels(answer.used),
        needed: [...answer.needed],
      };
    }),
    cases: asked.cases.map((question) => {
      const answer = held(question.position, question);
      return {
        ...pooledFigures(pooledOnDate([answer])),
        reported: reportedAsItTravels(answer.reported),
        conversion: conversionAsItTravels(answer.conversion),
      };
    }),
    pools: asked.pools.map((question) => {
      const all = question.positions.map((name) => held(name, question));
      return { ...pooledFigures(pooledOnDate(all)), coverage: poolCoverage(all) };
    }),
    gains: asked.gains.map((question) => {
      const { totals, nav } = own(question.position, question.asOf);
      const there = held(question.position, question);
      const day = there.conversion?.partsOn ?? null;
      const bridge = valueCreationBridge(question.entry, question.current).value;
      if (day === null || bridge === null || totals.distributions === null || nav === null)
        return null;
      const gain = totalGain(there.totals.distributions!, there.nav!, there.totals.contributions!);
      const parts = gainByDriver(
        totalGain(totals.distributions, nav, totals.contributions!),
        totals.contributions,
        bridge,
      ).value;
      const split =
        parts === null || gain === null
          ? null
          : gainInCurrency(parts, gain, day, exchangeOf(question.position, question));
      if (split === null || gain === null) return null;
      // The five parts are the gain, to the last place.
      const sum = PARTS.filter(
        (part) => part !== 'revenueGrowth' && part !== 'marginChange',
      ).reduce((all, part) => all.plus(split[part]), ZERO);
      if (!sum.eq(gain)) throw new Error(`the parts of ${question.position} do not add up`);
      return {
        ...Object.fromEntries(PARTS.map((part) => [part, toDecimalString(split[part])])),
        gain: toDecimalString(gain),
      };
    }),
    accounts: asked.accounts.map((question) => {
      const { currency: from, to, daysBack, openDaysBack } = question;
      const { conversion, ...account } = commitmentAccountIn(question, {
        from,
        to,
        daysBack,
        openDaysBack,
        rates: ratesOf(question),
      });
      return {
        ...account,
        conversion: {
          ...conversion,
          needed: [...conversion.needed],
          valueAt: usedAsItTravels(conversion.valueAt),
          openAt: usedAsItTravels(conversion.openAt),
        },
      };
    }),
    moves: asked.moves.map((question) => {
      const { position, from, asOf } = question;
      const { flows, marks, exitDate, statements } = named(position);
      const moved = movedInCurrency(
        { flows, marks, exitDate, ...(statements === undefined ? {} : { statements }) },
        from,
        asOf,
        exchangeOf(position, question),
      );
      return {
        ...moved,
        paidIn: toDecimalString(moved.paidIn),
        received: toDecimalString(moved.received),
        needed: [...moved.needed],
        used: usedAsItTravels(moved.used),
      };
    }),
  };
}
