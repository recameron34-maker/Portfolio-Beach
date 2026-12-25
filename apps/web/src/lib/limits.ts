import { SHORT_PERIOD_DAYS } from '@pb/calc';
import { roundingWords } from '@pb/workflows';
import { formatMultiple, formatPct, joinList, plural } from './format.js';

/** The decimals a plain decimal carries ("6.25" has two); null for any other spelling. */
function decimalsOf(text: string): number | null {
  const m = /^\d+(?:\.(\d+))?$/.exec(text);
  return m === null ? null : (m[1]?.length ?? 0);
}

/**
 * A limit in the reader's units, from the unit its name carries: a share as a percentage, months
 * as words, the leverage limit as a multiple. Any other value shows as recorded. A limit is never
 * rounded: the flags were tested against the value as configured, so 6.25 reads "6.25x" and
 * 0.1275 reads "12.75%". One decimal is the least shown ("6.0x", "15.0%").
 */
export function limitText(key: string, value: number | string): string {
  const text = String(value);
  const decimals = decimalsOf(text);
  if (key.endsWith('Pct'))
    return decimals === null ? text : formatPct(text, Math.max(1, decimals - 2));
  if (key === 'netDebtToEbitdaMax')
    return decimals === null ? text : decimals <= 1 ? formatMultiple(text) : `${text}x`;
  const n = typeof value === 'number' ? value : Number.NaN;
  if (Number.isInteger(n) && key.endsWith('Months')) return plural(n, 'month');
  if (Number.isInteger(n) && key.endsWith('Days')) return plural(n, 'day');
  return text;
}

/** What a figure or a record is judged by: a configured limit, in words. */
export interface Limit {
  name: string;
  says: string;
}

const isGroup = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** One limit, or nothing where a setting it rests on is not a number of the configuration. */
function limit(
  name: string,
  settings: readonly unknown[],
  say: (...values: number[]) => string,
): Limit[] {
  const values = settings.filter((value) => typeof value === 'number');
  return values.length === settings.length ? [{ name, says: say(...values) }] : [];
}

const share = (value: number): string => limitText('Pct', value);

/** A setting written as a plain decimal in quotes, as shares and amounts are; else null. */
const decimal = (value: unknown): number | null =>
  typeof value === 'string' && decimalsOf(value) !== null ? Number(value) : null;
const afterQuarter = (days: number): string => `${plural(days, 'day')} after a quarter ends`;

/** The most days of a list of reminders before a due date: the pages count from the first of them. */
const longest = (days: unknown): unknown => {
  const list: readonly unknown[] = Array.isArray(days) ? days : [];
  const known = list.filter((n) => typeof n === 'number');
  return known.length === 0 ? null : Math.max(...known);
};

/**
 * The limits a reader of the pages meets, in the order in which the pages come: each configured
 * one, and the days of a short holding, which are a rule of the calculation library.
 */
export function limitsInWords(definitions: Readonly<Record<string, unknown>>): Limit[] {
  const of = (group: string): Readonly<Record<string, unknown>> => {
    const settings = definitions[group];
    return isGroup(settings) ? settings : {};
  };
  const watch = of('watchlist');
  const plan = of('underwriting');
  const notices = of('capitalActivity');
  const rates = of('fx');
  const papers = of('documents');
  const deals = of('pipeline');
  const stages = deals.stageAgingDays;
  const within = (part: string): Readonly<Record<string, unknown>> => {
    const settings = deals[part];
    return isGroup(settings) ? settings : {};
  };
  const { roundTo } = within('split');
  return [
    {
      name: 'IRR of a short holding',
      says: `Shown as NM, not meaningful, while less than ${plural(SHORT_PERIOD_DAYS, 'day')} lie between the first payment and the last payment or value`,
    },
    ...limit(
      'Same quarter a year earlier',
      [definitions.priorYearPeriodEndToleranceDays],
      (days) => `Quarter ends up to ${plural(days, 'day')} apart count as the same quarter`,
    ),
    ...limit(
      'A value that moved',
      [definitions.valuationVarianceFlag],
      (by) =>
        `Flagged from ${share(by)} up or down against the approved value of the quarter before`,
    ),
    ...limit(
      'Watchlist, leverage',
      [watch.netDebtToEbitdaMax],
      (most) => `Net debt above ${limitText('netDebtToEbitdaMax', most)} EBITDA`,
    ),
    ...limit(
      'Watchlist, EBITDA',
      [watch.ebitdaYoYDeclinePct],
      (by) => `Down ${share(by)} or more on the same quarter a year earlier`,
    ),
    ...limit(
      'Watchlist, markdown',
      [watch.markdownPct],
      (by) => `A value more than ${share(by)} below that of the quarter before`,
    ),
    ...limit('Watchlist, figures due', [watch.missingFinancialsDays], afterQuarter),
    ...limit('Watchlist, value due', [watch.missingValuationDays], afterQuarter),
    ...limit(
      'On plan',
      [plan.onPlanTolerance, plan.irrTolerance],
      (by, points) =>
        `Within ${share(by)} of the base case, or ${share(points).replace(/%$/, ' points')} for an IRR`,
    ),
    ...limit(
      'A notice due soon',
      [longest(notices.alertDaysBeforeDue)],
      (days) => `From ${plural(days, 'day')} before its due date`,
    ),
    ...limit(
      'A notice paid',
      [notices.settlementDaysAfterDue, notices.settlementClearDays],
      (after, clear) =>
        `By the payment of its whole amount, alone or with others of the same day, from the day of the notice to ${plural(after, 'day')} after its due date. Where another payment fits and is less than ${plural(clear, 'day')} further from that date, the page of the notice asks which it is`,
    ),
    ...limit(
      'The same payment twice',
      [of('book').sameFlowDays],
      (days) =>
        `Pointed out when a payment of the same type and amount of the same investment lies within ${plural(days, 'day')}`,
    ),
    ...limit(
      'An exchange rate',
      [rates.daysBack, rates.openDaysBack],
      (back, openBack) =>
        `The one of the day of the payment or the value, or the last one up to ${plural(back, 'day')} before it. What is still to be paid counts at the last one up to ${plural(openBack, 'day')} before the day shown`,
    ),
    ...limit(
      'Expected documents',
      [papers.expectedDueDaysAfterQuarterEnd, papers.lateAfterDays, papers.missingAfterDays],
      (due, late, missing) =>
        `Due ${afterQuarter(due)}, late more than ${plural(late, 'day')} after that, missing more than ${plural(missing, 'day')} after it was due`,
    ),
    ...(isGroup(stages)
      ? limit('A deal that stands still', Object.values(stages), (first, ...rest) => {
          const names = Object.keys(stages);
          return `More than ${joinList([`${plural(first, 'day')} in ${names[0] ?? ''}`, ...rest.map((days, at) => `${days} in ${names[at + 1] ?? ''}`)])}`;
        })
      : []),
    ...limit(
      'A deal due soon',
      [within('reminders').dueSoonDays],
      (days) =>
        `From ${plural(days, 'day')} before an answer is due, before its expected close and before the day it was set aside until`,
    ),
    ...limit(
      'The votes of a committee',
      [decimal(within('committee').quorumAbove)],
      (above) =>
        `More members for than against, once more than ${share(above)} of its members voted, or as many as were set for it`,
    ),
    ...(typeof roundTo === 'string' && decimal(roundTo) !== null
      ? [
          {
            name: 'Shares of a deal',
            says: roundingWords({ order: [], roundTo }).replace(/\.$/, ''),
          },
        ]
      : []),
    ...limit(
      'A fund coming back soon',
      [within('comingBack').soonMonths],
      (months) => `Its manager is expected to raise again within ${plural(months, 'month')}`,
    ),
  ];
}
