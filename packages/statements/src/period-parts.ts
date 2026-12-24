import { D } from '@pb/calc';
import type { DecimalValue } from '@pb/calc';
import { DASH, doubtsOf, undoubted } from './answers.js';
import { AFTER_ITS_COSTS, BEFORE_ITS_COSTS } from './balances.js';
import { gap, NOT_STATED } from './reading.js';
import type { PaperReading, ReadFigure } from './reading.js';

/*
 * The gain and the fees of a period where a statement prints only their parts (decision 0041,
 * D41). The parts are added up when the account closes with just these, to the cent: from its
 * opening balance, with what was paid in and out, to its closing balance. Then no line is
 * missing and none counts twice. Where it does not, both stay open, with the parts in words.
 */

interface Part {
  key: string;
  /** A cost, which is taken off a gain. */
  isOff?: true;
}
/** A figure of the record, and what a statement prints of it apart. */
interface Total {
  field: string;
  key: string;
  parts: readonly Part[];
}
const GAIN: Total = {
  field: 'gainInPeriod',
  key: 'net_gain_loss',
  parts: [
    { key: 'investment_income' },
    { key: 'realized_gain' },
    { key: 'unrealized_gain' },
    { key: 'carried_interest', isOff: true },
  ],
};
const FEES: Total = {
  field: 'feesInPeriod',
  key: 'fees_in_period',
  parts: [{ key: 'management_fees' }, { key: 'partnership_expenses' }],
};

/** What a figure of the period counts as once the account is seen to close with it. */
export interface OfPeriod {
  field: string;
  figure: ReadFigure;
  isOff: boolean;
}

export function settlePeriod({ kind, figures }: PaperReading): ReadonlyMap<string, OfPeriod> {
  const none = new Map<string, OfPeriod>();
  if (kind !== 'capital_account') return none;
  const flow = (key: string): DecimalValue | null =>
    isNought(figures[key]) ? D('0') : amountOf(figures[key]);
  const change = sum([
    amountOf(figures.ending_capital_balance),
    negated(amountOf(figures.beginning_capital_balance)),
    negated(flow('contributions_in_period')),
    flow('distributions_in_period'),
  ]);
  const [gain, fees] = [linesOf(GAIN, figures), linesOf(FEES, figures)];
  if (change === null || gain === null) return none;
  // The fees stand beside the gain, or its income is given after them.
  const isApart = isSame(sum([gain.amount, negated(fees?.amount ?? null)]), change);
  if (!isApart && !isSame(gain.amount, change)) return none;
  const made = [gain, ...(isApart && fees !== null ? [fees] : [])];
  return new Map(
    made.flatMap(({ total: { key, field, parts }, lines }) => {
      const isWhole = lines.some((line) => line.key === key);
      const own = lines.map((line) => {
        const { isOff = false } = parts.find((part) => part.key === line.key) ?? {};
        const figure = settled(line.figure);
        return [line.key, { field, isOff, figure: isOff ? takenOff(figure) : figure }] as const;
      });
      return isWhole ? own : [[key, { field, isOff: false, figure: gap() }] as const, ...own];
    }),
  );
}

/** A total as it is printed, or the parts of it that are, with what they come to. */
interface Lines {
  total: Total;
  lines: readonly { key: string; figure: ReadFigure }[];
  amount: DecimalValue;
}
function linesOf(total: Total, figures: PaperReading['figures']): Lines | null {
  const printed = ({ key }: { key: string }): { key: string; figure: ReadFigure }[] => {
    const figure = figures[key];
    return figure === undefined || figure.value === null ? [] : [{ key, figure }];
  };
  const whole = printed(total);
  const lines = whole.length > 0 ? whole : total.parts.flatMap(printed);
  const amount = sum(
    lines.map(({ key, figure }) => {
      const one = amountOf(figure);
      return total.parts.some((part) => part.key === key && part.isOff) ? negated(one) : one;
    }),
  );
  return amount === null || lines.length === 0 ? null : { total, lines, amount };
}

/** Nought, for what moved in an account that closes: the paper has no line of it, or a dash. */
const isNought = (figure: ReadFigure | undefined): boolean =>
  figure === undefined ||
  (figure.value === null && (figure.why === NOT_STATED || figure.why === DASH));

/** What may be said of a figure that the account itself answers. */
const answered = (rest: string | null): boolean =>
  rest === null || rest === AFTER_ITS_COSTS || rest.startsWith(BEFORE_ITS_COSTS);

/** A figure in whole units, when nothing speaks against it. The unit and the currency are the paper's. */
function amountOf(figure: ReadFigure | undefined): DecimalValue | null {
  const { value = null, amount = null, why = null } = figure ?? {};
  if (value === null || amount === null) return null;
  return answered(doubtsOf(why).rest) ? D(amount) : null;
}
const settled = (figure: ReadFigure): ReadFigure =>
  undoubted(figure, [doubtsOf(figure.why).rest ?? '']);

/** A cost as it counts in a gain. */
const takenOff = (figure: ReadFigure): ReadFigure => {
  const of = (value: string | null): string | null =>
    value === null ? null : D(value).negated().toFixed();
  return { ...figure, value: of(figure.value), amount: of(figure.amount) };
};

const isSame = (one: DecimalValue | null, other: DecimalValue): boolean =>
  one?.minus(other).abs().lt('0.01') === true;
const negated = (amount: DecimalValue | null): DecimalValue | null => amount?.negated() ?? null;
function sum(amounts: readonly (DecimalValue | null)[]): DecimalValue | null {
  let all = D('0');
  for (const amount of amounts) {
    if (amount === null) return null;
    all = all.plus(amount);
  }
  return all;
}
