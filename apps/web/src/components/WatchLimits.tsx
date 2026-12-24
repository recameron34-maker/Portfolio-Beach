import type { ReactNode } from 'react';
import type { Watchlist } from '@pb/contracts';
import { formatDate, plural } from '../lib/format.js';
import { limitText } from '../lib/limits.js';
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
