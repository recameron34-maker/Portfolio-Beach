import { D, RATES_ARE_IN, daysBetween } from '@pb/calc';
import type { BookKind } from '@pb/contracts';
import { isWrongWayRound } from '@pb/validation';
import { fmtDate } from '../common/dates.js';
import { joinList } from '../common/format.js';
import { finding, hasError, labelOf } from './model.js';
import type { DraftRow, Facts, RateOnRecord } from './model.js';
import type { KindPlanner, Plan } from './plan.js';
import { keptAsOne } from './stated.js';

/*
 * What one unit of a currency was worth in US dollars on a day (docs/08 section 19, decision 0041
 * D26): one rate for a currency and a day. A rate that differs takes the place of the one on
 * record, which is kept as it was. None is ever worked out from another, turned round or taken for
 * another day: where one looks like a slip, the person is asked and nothing is changed for them.
 */

export const EXCHANGE_RATE_PLANNERS = {
  exchange_rate: { link: linkRate, compare: compareRate, settle: askAboutFarOnes },
} satisfies Partial<Record<BookKind, KindPlanner>>;

const WRONG_WAY = 'wrong_way_round';
const FAR_FROM_OTHERS = 'far_from_others';

/** What of a rate looks like a slip: a file shows it before it is added, a form asks about it first. */
export const RATE_DOUBTS: ReadonlySet<string> = new Set([WRONG_WAY, FAR_FROM_OTHERS]);

function linkRate(plan: Plan, row: DraftRow): void {
  plan.notYet(row, 'date');
}

function compareRate(plan: Plan, row: DraftRow): void {
  const { date = null, currency = null, dollars = null } = row.values;
  if (date === null || currency === null || dollars === null) return;
  if (currency === RATES_ARE_IN) return ofTheDollar(row, dollars);
  const { exchangeRates } = plan.input.record;
  const held = exchangeRates.find(({ id }) => id === row.recordId) ?? null;
  const about = `${currency} on ${fmtDate(date)}`;
  if (held !== null && (held.currency !== currency || held.date !== date)) {
    const [field, other] =
      held.currency === currency ? (['date', 'day'] as const) : (['currency', 'currency'] as const);
    return finding(
      row,
      'error',
      'other_record',
      `This form is about the rate of ${held.currency} on ${fmtDate(held.date)}. Add the one of another ${other} as a new one.`,
      field,
    );
  }
  const key = `rate|${currency}|${date}`;
  const isSaid = plan.agrees(row, key, dollars, { field: 'dollars', label: 'rate', about });
  if (!isSaid) return;
  if (isWrongWayRound(currency, dollars, date))
    finding(
      row,
      'warning',
      WRONG_WAY,
      `This says that one ${currency} was worth ${dollars} US dollars. It looks like how many ${currency} one US dollar bought: if it is, write 1 divided by it.`,
      'dollars',
    );
  const replaces =
    exchangeRates.find((rate) => rate.currency === currency && rate.date === date) ?? null;
  row.figureIsNew = replaces === null;
  row.figure = replaces?.id ?? null;
  const twin = plan.twinOf(row, key);
  if (twin !== null) keptAsOne(row, twin, 'rate');
  const figures: Facts = {};
  for (const field of ['dollars', 'note'] as const) {
    if (!plan.speaks(row, field)) continue;
    const after = row.values[field] ?? null;
    const say = { field, label: 'note', about: `the rate of ${about}`, isText: true };
    if (field === 'note' && !plan.agrees(row, `${key}|note`, after, say)) continue;
    const before = replaces?.figures[field] ?? null;
    if (before === after) continue;
    figures[field] = after;
    if (replaces !== null)
      row.changes.push({
        label: `${labelOf(row, field)} on ${fmtDate(date)}`,
        field,
        before,
        after,
      });
  }
  if (Object.keys(figures).length === 0) return;
  row.writes.push({ what: 'rate', currency, date, figures, replaces });
}

/** A list of rates often names the dollar itself, at one: that says nothing the book does not know. */
function ofTheDollar(row: DraftRow, dollars: string): void {
  row.figureIsNew = false;
  if (D(dollars).eq('1'))
    finding(
      row,
      'note',
      'rate_of_the_dollar',
      'US dollars need no rate, so nothing is added for them.',
      'currency',
    );
  else
    finding(
      row,
      'error',
      'rate_of_the_dollar',
      'One US dollar is worth one US dollar on every day. Give the other currency here, such as EUR.',
      'currency',
    );
}

/** Rates further apart than this say little of one another. */
const NEAR_DAYS = 366;

/** A rate beside the others of its currency, whether it is on record or a row brings it. */
interface Rate extends Pick<RateOnRecord, 'date'> {
  dollars: string;
  row: DraftRow | null;
}

/**
 * A rate that is many times the ones before and after it is asked about: the point slipped, or the
 * row names another currency. One that agrees with either neighbour is left alone, so a slip in one
 * row is not laid at the door of the next.
 */
function askAboutFarOnes(plan: Plan): void {
  const byCurrency = new Map<string, Map<string, Rate>>();
  const keep = (currency: string, rate: Rate): void => {
    const rates = byCurrency.get(currency) ?? new Map<string, Rate>();
    byCurrency.set(currency, rates.set(rate.date, rate));
  };
  for (const { currency, date, figures } of plan.input.record.exchangeRates)
    keep(currency, { date, dollars: figures.dollars ?? '0', row: null });
  for (const row of plan.rows)
    for (const write of row.writes)
      if (write.what === 'rate' && !hasError(row) && (write.figures.dollars ?? null) !== null)
        keep(write.currency, { date: write.date, dollars: write.figures.dollars ?? '0', row });
  const { askAboveTimes } = plan.input;
  const isFar = (a: Rate, b: Rate): boolean => {
    const [low, high] = D(a.dollars).lt(b.dollars) ? [a, b] : [b, a];
    return D(high.dollars).gt(D(low.dollars).mul(askAboveTimes));
  };
  for (const [currency, rates] of byCurrency) {
    const inOrder = [...rates.values()].sort((a, b) => (a.date < b.date ? -1 : 1));
    inOrder.forEach((rate, i) => {
      const { row } = rate;
      if (row === null || row.findings.some(({ code }) => code === WRONG_WAY)) return;
      const beside = [inOrder[i - 1], inOrder[i + 1]].flatMap((other) =>
        other === undefined || Math.abs(daysBetween(other.date, rate.date)) > NEAR_DAYS
          ? []
          : [other],
      );
      if (beside.length === 0 || !beside.every((other) => isFar(rate, other))) return;
      const those = joinList(beside.map(({ date, dollars }) => `${dollars} on ${fmtDate(date)}`));
      finding(
        row,
        'warning',
        FAR_FROM_OTHERS,
        `This is far from the nearest rate${beside.length === 1 ? '' : 's'} of ${currency}: ${those}. Check the point and the currency.`,
        'dollars',
      );
    });
  }
}
