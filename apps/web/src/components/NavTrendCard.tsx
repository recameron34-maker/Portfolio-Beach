import type { ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import type { SeriesPoint } from '@pb/contracts';
import { useAmounts } from '../lib/amounts.js';
import { ratesWords } from '../lib/currency-words.js';
import { formatQuarter, joinList, plural } from '../lib/format.js';
import { LineChart } from './charts/index.js';
import { Card, EmptyState, SectionHeader } from './ui.js';

/** Quarters the note under the chart names one by one; more than this are counted instead. */
const NAMED_GAPS = 3;

/** Which quarters a line breaks in, by name or, when there are many, by their number. */
function notCalculableFor(gaps: readonly SeriesPoint[]): string | null {
  const quarters = gaps.map((p) => formatQuarter(p.periodEnd));
  if (quarters.length === 0) return null;
  return `Not calculable for ${quarters.length <= NAMED_GAPS ? joinList(quarters) : plural(quarters.length, 'quarter')}`;
}

/**
 * NAV by quarter wherever the app charts it (Home, Analytics > Performance, a vehicle), from the
 * API's one series rule: every position held at a quarter end at its latest Locked mark with the
 * cash since, and what was still owed for one sold by then (docs/08 section 2). A quarter in which
 * one of them has no Locked mark yet is not calculable, nor is one before the first day on record
 * of a position nobody says when it was bought, nor one in which a value in another currency has no
 * exchange rate (section 19): the line breaks there and the note under the chart names it, never a
 * partial sum or the nearest quarter's figure (CLAUDE.md rule 10). Two calculable quarters are the
 * least that makes a trend.
 * The chart's own title is the section's heading (an h2), with no second heading over it; with no
 * trend yet, the same words head the section over the empty state, and a trend that waits for an
 * exchange rate says for which.
 */
export function NavTrendCard({
  points,
  testId,
  emptyTestId,
}: {
  points: readonly SeriesPoint[];
  testId: string;
  emptyTestId?: string | undefined;
}): ReactNode {
  const { money, label, named } = useAmounts();
  const known = points.filter((p): p is SeriesPoint & { value: string } => p.value !== null);
  const first = known[0];
  const last = known[known.length - 1];
  const gaps = points.filter((p) => p.value === null);
  const unmarked = notCalculableFor(gaps.filter((p) => p.ratesMissing === undefined));
  const unrated = notCalculableFor(gaps.filter((p) => p.ratesMissing !== undefined));
  const waits =
    unrated === null ? null : (
      <p className="pb-meta" data-testid={`${testId}-rates`}>
        {unrated}: no exchange rate for {ratesWords(gaps.flatMap((p) => p.ratesMissing ?? []))}.{' '}
        <Link to="/data/missing">See what is missing</Link>.
      </p>
    );
  return (
    <Card>
      {known.length < 2 || first === undefined || last === undefined ? (
        <>
          <SectionHeader>NAV by quarter</SectionHeader>
          <EmptyState
            title="No NAV trend yet"
            detail={`The trend needs at least two quarters in which every position held has a Locked mark${waits === null ? '' : ', and an exchange rate for one in another currency'}. A position with no investment date on record counts as held.`}
            testId={emptyTestId}
          />
          {waits}
        </>
      ) : (
        <>
          <LineChart
            title="NAV by quarter"
            heading
            subtitle={`Each at its latest Locked mark with cash since, last ${plural(points.length, 'quarter')}${named}`}
            x={points.map((p) => formatQuarter(p.periodEnd))}
            series={[
              {
                name: 'NAV',
                values: points.map((p) => (p.value === null ? null : Number(p.value))),
              },
            ]}
            kind="money"
            format={label}
            summary={`NAV by quarter over ${plural(points.length, 'quarter')}, from ${money(first.value)} in ${formatQuarter(first.periodEnd)} to ${money(last.value)} in ${formatQuarter(last.periodEnd)}.${[unmarked, unrated].map((words) => (words === null ? '' : ` ${words}.`)).join('')}`}
            testId={testId}
          />
          {unmarked === null ? null : (
            <p className="pb-meta" data-testid={`${testId}-gaps`}>
              {unmarked}: a position held then, or one with no investment date on record, had no
              Locked mark for that quarter or an earlier one.
            </p>
          )}
          {waits}
        </>
      )}
    </Card>
  );
}
