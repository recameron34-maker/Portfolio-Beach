import { useState } from 'react';
import type { ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Dropdown, Label, Option } from '@fluentui/react-components';
import type { Watchlist, WatchlistItem } from '@pb/contracts';
import { PORTFOLIO_TABS } from '../../app/nav.js';
import { watchlistQuery } from '../../app/queries.js';
import { UnavailableState } from '../../components/UnavailableState.js';
import { WatchLimits } from '../../components/WatchLimits.js';
import {
  Badge,
  Card,
  EmptyState,
  Field,
  PageHeader,
  PageSkeleton,
  SectionHeader,
  StatTile,
  TableWrap,
  TabNav,
  Toolbar,
} from '../../components/ui.js';
import { formatDate, labelOf, plural } from '../../lib/format.js';
import { watchFlagLabel } from '../../lib/labels.js';
import { useNarrowScreen } from '../../lib/media.js';
import { balanceTiles } from '../../lib/tiles.js';
import { checkedCount, cleanTitle, cleanWords } from '../../lib/watch-words.js';
import { AddFilesLine } from '../book/AddFilesLine.js';
import { POSITIONS } from '../book/nothing-on-record.js';

type Severity = 'all' | 'bad' | 'watch';

const SEVERITY_LABELS: Record<Severity, string> = {
  all: 'All',
  bad: 'Needs action',
  watch: 'Watch',
};

/**
 * What the table of limits cannot say: a figure that is not on record is not tested, and what
 * raises a flag with no limit to set. With it the page says everything a clean list was checked for.
 */
const CHECKED_WITHOUT_A_LIMIT =
  'A limit is tested where the figures for it are on record. Also flagged: no value on record or none left, payments missing from the record, EBITDA at or below zero, and for a loan a covenant breached or waived, a payment not current or a maturity passed.';

const needsAction = (item: WatchlistItem): boolean => item.flags.some((f) => f.severity === 'bad');

function isSeverity(value: string): value is Severity {
  return value === 'all' || value === 'bad' || value === 'watch';
}

function PositionCell({ item }: { item: WatchlistItem }): ReactNode {
  return (
    <>
      <Link to="/portfolio/$id" params={{ id: item.investmentId }}>
        {item.companyName}
      </Link>
      <span className="pb-cell-sub">
        {[item.investmentNumber, item.vehicleName, labelOf(item.dealType)].join(' \u00B7 ')}
      </span>
    </>
  );
}

function FlagList({ item }: { item: WatchlistItem }): ReactNode {
  return (
    <ul className="pb-flag-list">
      {item.flags.map((f) => (
        <li key={f.code}>
          <Badge tone={f.severity}>{watchFlagLabel(f.code)}</Badge>
          <span className="pb-flag-message">{f.message}</span>
        </li>
      ))}
    </ul>
  );
}

/**
 * The flagged positions in two columns: the position (the company, then its number, vehicle and
 * deal type on a second line) and its flags (each a dot, the flag in words, then the message). On
 * a phone the flags sit under the position in one column, still one table.
 */
function FlaggedTable({ items }: { items: WatchlistItem[] }): ReactNode {
  const narrow = useNarrowScreen();
  return (
    <TableWrap label="Flagged positions">
      <table className="pb-table pb-watchlist" aria-label="Flagged positions">
        <thead>
          <tr>
            {narrow ? (
              <th>Position and flags</th>
            ) : (
              <>
                <th>Position</th>
                <th>Flags</th>
              </>
            )}
          </tr>
        </thead>
        <tbody>
          {items.map((item) => (
            <tr key={item.investmentId}>
              {narrow ? (
                <td>
                  <PositionCell item={item} />
                  <FlagList item={item} />
                </td>
              ) : (
                <>
                  <td className="pb-watchlist-position">
                    <PositionCell item={item} />
                  </td>
                  <td>
                    <FlagList item={item} />
                  </td>
                </>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </TableWrap>
  );
}

function WatchlistBody({ data }: { data: Watchlist }): ReactNode {
  const [severity, setSeverity] = useState<Severity>('all');
  const shown =
    severity === 'all'
      ? data.items
      : data.items.filter((i) => (severity === 'bad' ? needsAction(i) : !needsAction(i)));
  const checked = checkedCount(data);
  const { bad, watch, clear } = data.counts;
  const none = data.items.length === 0;
  const outOf = none
    ? `None of ${plural(checked, 'position')}`
    : `${shown.length} of ${data.items.length} flagged`;
  return (
    <>
      {/* How many positions were looked at comes first: the three counts after it add up to it.
          Under a zero the words say that there is none: what a tile counts would read as found. */}
      <div ref={balanceTiles} className="pb-tiles" data-testid="watchlist-tiles">
        <StatTile
          label="Positions checked"
          value={String(checked)}
          hint={`Held on ${formatDate(data.asOf)}`}
        />
        <StatTile
          label="Needs action"
          value={String(bad)}
          hint={bad > 0 ? 'At least one flag needs action' : 'No position needs action'}
          tone={bad > 0 ? 'bad' : undefined}
        />
        <StatTile
          label="Watch"
          value={String(watch)}
          hint={watch > 0 ? 'Watch-level flags only' : 'No position at watch level'}
          tone={watch > 0 ? 'watch' : undefined}
        />
        <StatTile
          label="Clear"
          value={String(clear)}
          hint={clear === 0 && checked > 0 ? 'Every position has a flag' : 'No flags'}
          tone={clear > 0 ? 'good' : undefined}
        />
      </div>
      <Card>
        <SectionHeader aside={checked === 0 ? undefined : outOf}>Flagged positions</SectionHeader>
        {none ? (
          <>
            <EmptyState title={cleanTitle(data)} detail={cleanWords(data, true)} />
            {checked === 0 ? <AddFilesLine without={POSITIONS} /> : null}
          </>
        ) : (
          <>
            <Toolbar>
              <Field>
                <Label htmlFor="watchlist-severity">Severity</Label>
                <Dropdown
                  id="watchlist-severity"
                  value={SEVERITY_LABELS[severity]}
                  selectedOptions={[severity]}
                  onOptionSelect={(_e, d) => {
                    if (d.optionValue !== undefined && isSeverity(d.optionValue)) {
                      setSeverity(d.optionValue);
                    }
                  }}
                >
                  {(Object.keys(SEVERITY_LABELS) as Severity[]).map((key) => (
                    <Option key={key} value={key}>
                      {SEVERITY_LABELS[key]}
                    </Option>
                  ))}
                </Dropdown>
              </Field>
            </Toolbar>
            {shown.length === 0 ? (
              <EmptyState
                title="Nothing at this severity"
                detail="Choose another severity to see the other flagged positions."
              />
            ) : (
              <FlaggedTable items={shown} />
            )}
          </>
        )}
      </Card>
      <Card>
        <SectionHeader>Monitoring thresholds</SectionHeader>
        <WatchLimits list={data} />
        <p className="pb-meta">
          {none ? '' : 'Each flag above names the limit it was tested against. '}
          {CHECKED_WITHOUT_A_LIMIT}
        </p>
      </Card>
    </>
  );
}

export function WatchlistPage(): ReactNode {
  const q = useQuery({ ...watchlistQuery, placeholderData: keepPreviousData });
  if (q.isPending) return <PageSkeleton tiles={4} rows={4} />;
  return (
    <>
      <PageHeader
        title="Watchlist"
        meta={
          q.data !== undefined
            ? `As of ${formatDate(q.data.asOf)}. Active positions tested against the monitoring thresholds.`
            : 'Active positions tested against the monitoring thresholds.'
        }
      />
      <TabNav label="Portfolio" items={PORTFOLIO_TABS} />
      {q.isError ? (
        <UnavailableState error={q.error} subject="The watchlist" />
      ) : (
        <WatchlistBody data={q.data} />
      )}
    </>
  );
}
