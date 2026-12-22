import type { ReactNode } from 'react';
import type { Watchlist } from '@pb/contracts';
import { formatDate, formatMultiple, formatPct, plural } from '../lib/format.js';
import { KeyValueTable } from './ui.js';

/** Readable names for the limits; an unknown one shows as it came. */
const LIMIT_LABELS: Record<string, string> = {
  netDebtToEbitdaMax: 'Net debt / EBITDA, maximum',
  ebitdaYoYDeclinePct: 'EBITDA decline year on year',
  markdownPct: 'Markdown against the prior Locked mark',
  missingFinancialsDays: 'Quarterly figures due',
  missingValuationDays: 'Valuations due',
  maturityWithinMonths: 'Maturity within',
};

/** The limits that are a number of days after a quarter ends, and the quarter each asks for. */
const DUE_BY: Record<string, keyof Watchlist['due']> = {
  missingFinancialsDays: 'financials',
  missingValuationDays: 'valuation',
};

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
function limitText(key: string, value: number | string): string {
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

/** When a quarter is due, and which one is due on the day the list was judged. */
function DueText({ due }: { due: Watchlist['due'][keyof Watchlist['due']] }): ReactNode {
  return (
    <>
      {plural(due.days, 'day')} after a quarter ends
      <span className="pb-cell-sub">
        Due now: {formatDate(due.quarterEnd)}, since {formatDate(due.since)}
      </span>
    </>
  );
}

/**
 * The limits the watchlist was judged by, each in the reader's units, with the quarter that is due
 * by the day of the list. On Home it stands in for the flagged positions when there are none, so
 * a clean list says against what it is clean; the watchlist page always shows it.
 */
export function WatchLimits({ list, columns }: { list: Watchlist; columns?: 1 | 2 }): ReactNode {
  return (
    <KeyValueTable
      label="Monitoring thresholds"
      columns={columns ?? 2}
      rows={Object.entries(list.thresholds).map(([key, value]) => {
        const item = DUE_BY[key];
        return {
          label: LIMIT_LABELS[key] ?? key,
          value: item === undefined ? limitText(key, value) : <DueText due={list.due[item]} />,
        };
      })}
    />
  );
}
