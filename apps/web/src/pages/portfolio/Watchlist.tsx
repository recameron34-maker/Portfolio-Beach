import type { ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Dropdown, Label, Option } from '@fluentui/react-components';
import type { Watchlist, WatchlistItem, WatchlistPosition } from '@pb/contracts';
import { PORTFOLIO_TABS } from '../../app/nav.js';
import { watchlistQuery } from '../../app/queries.js';
import { ListBar } from '../../components/ListBar.js';
import { UnavailableState } from '../../components/UnavailableState.js';
import { WatchLimits } from '../../components/WatchLimits.js';
import { TableWrap } from '../../components/TableWrap.js';
import {
  Badge,
  Card,
  EmptyState,
  Field,
  PageHeader,
  PageSkeleton,
  SectionHeader,
  StatTile,
  TabNav,
} from '../../components/ui.js';
import { formatDate, labelOf, plural } from '../../lib/format.js';
import { watchFlagLabel } from '../../lib/labels.js';
import { useListAddress } from '../../lib/list-address.js';
import { useNarrowScreen } from '../../lib/media.js';
import { tableFile, underFilters } from '../../lib/table-file.js';
import { balanceTiles } from '../../lib/tiles.js';
import { checkedCount, cleanTitle, cleanWords, WHERE_ON_RECORD } from '../../lib/watch-words.js';
import { AddFilesLine } from '../book/AddFilesLine.js';
import { POSITIONS } from '../book/nothing-on-record.js';
import { FLAGGED, POSITION } from './watchlist-files.js';

const SEVERITY_LABELS = { bad: 'Needs action', watch: 'Watch' } as const;
type Severity = keyof typeof SEVERITY_LABELS;

/**
 * What raises a flag with no limit to set. With it, and with where a limit is tested at all, the
 * page says everything a clean list was checked for.
 */
const CHECKED_WITHOUT_A_LIMIT =
  'Also flagged: no value on record or none left, payments missing from the record, EBITDA at or below zero, and for a loan a covenant breached or waived, a payment not current or a maturity passed.';

/** A loan's quarters have no way in yet: the book turns them away with the same words (is_loan). */
const LOAN = 'deal_type.private_credit';

const needsAction = (item: WatchlistItem): boolean => item.flags.some((f) => f.severity === 'bad');

function PositionCell({ item }: { item: WatchlistPosition }): ReactNode {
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
    <TableWrap label="Flagged positions" file="above">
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

/**
 * The positions that owe the figures of their company or loan and have given none since entry,
 * flagged for something else or not. No figure is late there that was ever on record, so it is no
 * flag; and nobody could look at what they report, so they are named.
 */
function WithoutFigures({ list }: { list: Watchlist }): ReactNode {
  const { withoutFigures: positions, counts, due } = list;
  const flagged = positions.length - counts.unknown;
  const loans = positions.filter((p) => p.dealType === LOAN).length;
  return (
    <Card>
      <SectionHeader
        aside={`${plural(positions.length, 'position')}${flagged > 0 ? `, ${flagged} of them flagged above` : ''}`}
      >
        Positions without figures
      </SectionHeader>
      <TableWrap
        label="Positions without figures"
        file={tableFile('without_figures', POSITION, positions, { asOf: list.asOf })}
      >
        <table className="pb-table" aria-label="Positions without figures">
          <thead>
            <tr>
              <th>Position</th>
            </tr>
          </thead>
          <tbody>
            {positions.map((p) => (
              <tr key={p.investmentId}>
                <td>
                  <PositionCell item={p} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <p className="pb-meta">
        No quarter since entry is on record here, so what these companies report could not be
        checked. The figures due now are those for {formatDate(due.financials.quarterEnd)}.
        {loans > 0 ? ' The quarters of a loan cannot be put in from a file or a form yet.' : ''}
      </p>
      {loans < positions.length ? <AddFilesLine purpose="with their quarters" /> : null}
    </Card>
  );
}

function WatchlistBody({ data }: { data: Watchlist }): ReactNode {
  const [address, narrowBy] = useListAddress('flagged');
  const { severity } = address;
  const shown =
    severity === undefined
      ? data.items
      : data.items.filter((i) => (severity === 'bad' ? needsAction(i) : !needsAction(i)));
  const checked = checkedCount(data);
  const { bad, watch, clear, unknown } = data.counts;
  const none = data.items.length === 0;
  const outOf = none
    ? `None of ${plural(checked, 'position')}`
    : `${shown.length} of ${data.items.length} flagged`;
  return (
    <>
      {/* How many positions were looked at comes first: the counts after it add up to it. Under a
          zero the words say that there is none: what a tile counts would read as found. */}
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
          hint={clear === 0 && checked > 0 ? 'No position is clear' : 'No flags'}
          tone={clear > 0 ? 'good' : undefined}
        />
        {unknown > 0 ? (
          <StatTile
            label="No figures"
            value={String(unknown)}
            hint="No flags, and no quarterly figures to check"
          />
        ) : null}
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
            <ListBar
              views="/portfolio/watchlist"
              file={
                shown.length === 0
                  ? null
                  : tableFile('flagged', FLAGGED, shown, {
                      ...underFilters('flagged', address, { severity: (s) => SEVERITY_LABELS[s] }),
                      asOf: data.asOf,
                    })
              }
              busy={false}
            >
              <Field>
                <Label htmlFor="watchlist-severity">Severity</Label>
                <Dropdown
                  id="watchlist-severity"
                  value={severity === undefined ? 'All' : SEVERITY_LABELS[severity]}
                  selectedOptions={[severity ?? '']}
                  onOptionSelect={(_e, d) => narrowBy({ severity: d.optionValue ?? '' })}
                >
                  <Option value="">All</Option>
                  {(Object.keys(SEVERITY_LABELS) as Severity[]).map((key) => (
                    <Option key={key} value={key}>
                      {SEVERITY_LABELS[key]}
                    </Option>
                  ))}
                </Dropdown>
              </Field>
            </ListBar>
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
          {WHERE_ON_RECORD} {CHECKED_WITHOUT_A_LIMIT}
        </p>
      </Card>
      {data.withoutFigures.length > 0 ? <WithoutFigures list={data} /> : null}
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
