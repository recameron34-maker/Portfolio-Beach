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
const afterQuarter = (days: number): string => `${plural(days, 'day')} after a quarter ends`;

/** Every configured limit a reader of the pages meets, in the order in which the pages come. */
export function limitsInWords(definitions: Readonly<Record<string, unknown>>): Limit[] {
  const of = (group: string): Readonly<Record<string, unknown>> => {
    const settings = definitions[group];
    return isGroup(settings) ? settings : {};
  };
  const irr = of('irr');
  const watch = of('watchlist');
  const plan = of('underwriting');
  const notices = of('capitalActivity');
  const papers = of('documents');
  const stages = of('pipeline').stageAgingDays;
  return [
    ...limit(
      'IRR of a short holding',
      [irr.minHoldYearsForDisplay],
      (years) => `Shown as NM, not meaningful, under ${plural(years, 'year')}`,
    ),
    ...limit(
      'Same quarter a year earlier',
      [definitions.priorYearPeriodEndToleranceDays],
      (days) => `Quarter ends up to ${plural(days, 'day')} apart count as the same quarter`,
    ),
    ...limit(
      'A value that moved',
      [definitions.valuationVarianceFlag],
      (by) => `Flagged from ${share(by)} up or down against the value before`,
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
      [notices.dueSoonBusinessDays],
      (days) => `From ${plural(days, 'business day')} before its due date`,
    ),
    ...limit(
      'A notice paid',
      [notices.settlementDaysAfterDue],
      (days) => `By a payment of the same amount up to ${plural(days, 'day')} after its due date`,
    ),
    ...limit(
      'The same payment twice',
      [of('book').sameFlowDays],
      (days) =>
        `Pointed out when a payment of the same type and amount lies within ${plural(days, 'day')}`,
    ),
    ...limit(
      'Expected documents',
      [papers.expectedDueDaysAfterQuarterEnd, papers.lateAfterDays, papers.missingAfterDays],
      (due, late, missing) =>
        `Due ${afterQuarter(due)}, late more than ${plural(late, 'day')} after that, missing more than ${missing}`,
    ),
    ...(isGroup(stages)
      ? limit('A deal that stands still', Object.values(stages), (first, ...rest) => {
          const names = Object.keys(stages);
          return `More than ${joinList([`${plural(first, 'day')} in ${names[0] ?? ''}`, ...rest.map((days, at) => `${days} in ${names[at + 1] ?? ''}`)])}`;
        })
      : []),
  ];
}
