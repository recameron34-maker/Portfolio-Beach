import { useState } from 'react';
import type { ReactNode } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { Dropdown, Label, Option } from '@fluentui/react-components';
import type { CommitmentList, FundCommitmentRow } from '@pb/contracts';
import { CAPITAL_TABS } from '../../app/nav.js';
import { commitmentsQuery } from '../../app/queries.js';
import { HorizontalBars } from '../../components/charts/index.js';
import { UnavailableState } from '../../components/UnavailableState.js';
import {
  Badge,
  Card,
  EmptyLine,
  EmptyState,
  Field,
  NumCell,
  PageHeader,
  PageSkeleton,
  SectionHeader,
  StatTile,
  TableWrap,
  TabNav,
  Toolbar,
} from '../../components/ui.js';
import { formatDate, formatMoneyM, labelOf, MISSING, plural } from '../../lib/format.js';
import { noMarkTitle } from '../../lib/labels.js';
import { retryUnlessUnavailable } from '../../lib/unavailable.js';
import { useActionLog } from '../../lib/workflow.js';
import { RecordButton, RecordResult } from '../book/RecordButton.js';
import { distinctNames, isOverCalled, unfundedCaveats, unfundedChart } from './notices.js';
import './capital.css';
import { AddFilesLine } from '../book/AddFilesLine.js';
import { balanceTiles } from '../../lib/tiles.js';

/** Unfunded, with the over-called word on the figure's line when called beyond the commitment. */
function UnfundedCell({ row }: { row: FundCommitmentRow }): ReactNode {
  if (!isOverCalled(row)) return <NumCell>{formatMoneyM(row.unfunded)}</NumCell>;
  return (
    <td className="num">
      <span className="pb-cap-overcalled" title="Called beyond the commitment amount">
        <Badge tone="watch">Over-called</Badge>
      </span>
      {formatMoneyM(row.unfunded)}
    </td>
  );
}

/**
 * The value of a commitment: the latest Locked mark of its position, with the date the mark is
 * for under it. A commitment with no value shows the missing placeholder, never a zero, and says
 * why to a pointer and to a screen reader: it has no position, its position has no Locked mark,
 * or it is client-directed and no mark is kept for it.
 */
function NavCell({ row }: { row: FundCommitmentRow }): ReactNode {
  const why = row.nav === null ? (noMarkTitle(row.markReason) ?? 'No value on record.') : null;
  if (why !== null)
    return (
      <td className="num is-missing">
        <span title={why}>
          <span aria-hidden="true">{MISSING}</span>
          <span className="pb-visually-hidden">{why}</span>
        </span>
      </td>
    );
  return (
    <td className="num">
      {formatMoneyM(row.nav)}
      <span className="pb-cell-sub">Locked {formatDate(row.navDate)}</span>
    </td>
  );
}

/**
 * What identifies a sponsor fund under its name: the sponsor, the vintage and the strategy. A
 * vintage or strategy the record lacks shows the missing placeholder (docs/06), named for a screen
 * reader and in its title, since the line has no column header to name it.
 */
function fundDetail(row: FundCommitmentRow): ReactNode[] {
  const missing = (what: string): ReactNode => (
    <span title={`${what} not recorded`}>
      <span aria-hidden="true">{MISSING}</span>
      <span className="pb-visually-hidden">{what} not recorded</span>
    </span>
  );
  return [
    row.sponsorName,
    row.vintage === null ? missing('Vintage') : String(row.vintage),
    row.strategy === null ? missing('Strategy') : labelOf(row.strategy),
  ];
}

function UnfundedCard({ list, noted }: { list: CommitmentList; noted: number }): ReactNode {
  const chart = unfundedChart(list.items);
  const caveats = unfundedCaveats(chart);
  // The note under the tiles names the commitments with no recorded cash flow: when they are the
  // ones the chart leaves out, the visible caveats do not say so again. The summary keeps it all.
  const shown = chart.omitted === noted ? unfundedCaveats({ ...chart, omitted: 0 }) : caveats;
  const largest = chart.bars[0];
  return (
    <Card testId="unfunded-card">
      <SectionHeader aside={`By sponsor fund, as of ${formatDate(list.asOf)}`}>
        Unfunded
      </SectionHeader>
      {largest === undefined ? (
        <EmptyLine
          title="No unfunded figures yet"
          detail="Unfunded is known once a commitment has a recorded cash flow; none has one yet."
        />
      ) : (
        <>
          <HorizontalBars
            title="Unfunded by sponsor fund"
            subtitle="Commitments with recorded cash flows"
            data={chart.bars}
            kind="money"
            valueColumn="Unfunded"
            summary={[
              `Unfunded by sponsor fund across ${plural(chart.bars.length, 'commitment')}; the largest is ${largest.label} at ${largest.display}.`,
              ...caveats,
            ].join(' ')}
            testId="unfunded-chart"
          />
          {shown.length > 0 ? (
            <p className="pb-meta" data-testid="unfunded-caveats">
              {shown.join(' ')}
            </p>
          ) : null}
        </>
      )}
    </Card>
  );
}

/**
 * One row a commitment, folded to its figures: the sponsor fund with what identifies it under its
 * name, the vehicle with the client a separate account is for, then the figures, its NAV and the
 * date it was committed. The total row is the API's, and it totals no NAV.
 */
function CommitmentsTable({
  rows,
  list,
  showTotal,
}: {
  rows: readonly FundCommitmentRow[];
  list: CommitmentList;
  showTotal: boolean;
}): ReactNode {
  const t = list.totals;
  return (
    <TableWrap label="Commitments">
      <table className="pb-table pb-cap-commitments" aria-label="Commitments">
        <thead>
          <tr>
            <th>Sponsor fund</th>
            <th>Vehicle</th>
            <th className="num">Committed</th>
            <th className="num">Called</th>
            <th className="num">Distributed</th>
            <th className="num">Recallable</th>
            <th className="num">Unfunded</th>
            <th className="num">NAV</th>
            <th>Committed on</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id}>
              <td className="pb-cap-fund">
                {r.sponsorFundName}
                <span className="pb-cell-sub pb-cap-fund-detail">
                  {fundDetail(r).map((part, i) => (
                    <span key={i}>{part}</span>
                  ))}
                </span>
              </td>
              <td className="pb-cap-vehicle">
                {/* The API names a client only for a separate account the reader may see; a
                    pooled vehicle has no one client, so no line stands in for one. */}
                {r.vehicleName}
                {r.clientName === null ? null : <span className="pb-cell-sub">{r.clientName}</span>}
              </td>
              <NumCell>{formatMoneyM(r.amount)}</NumCell>
              <NumCell>{formatMoneyM(r.called)}</NumCell>
              <NumCell>{formatMoneyM(r.distributed)}</NumCell>
              <NumCell>{formatMoneyM(r.recallable)}</NumCell>
              <UnfundedCell row={r} />
              <NavCell row={r} />
              <td className="pb-nowrap">{formatDate(r.commitmentDate)}</td>
            </tr>
          ))}
        </tbody>
        {showTotal ? (
          <tfoot>
            <tr>
              <th scope="row">Total</th>
              <td />
              <NumCell>{formatMoneyM(t.amount)}</NumCell>
              <NumCell>{formatMoneyM(t.called)}</NumCell>
              <NumCell>{formatMoneyM(t.distributed)}</NumCell>
              <td />
              <NumCell>{formatMoneyM(t.unfunded)}</NumCell>
              {/* The API totals no NAV, and the page never sums money. */}
              <td />
              <td />
            </tr>
          </tfoot>
        ) : null}
      </table>
    </TableWrap>
  );
}

/**
 * Commitments and unfunded (docs/04 M17): what each vehicle committed to each sponsor fund, what
 * the approved cash flows say was called, distributed and recalled, and what stays unfunded.
 * Totals come from the API (docs/08); the page never sums money.
 */
export function CommitmentsPage(): ReactNode {
  const [vehicle, setVehicle] = useState('');
  const q = useQuery({
    ...commitmentsQuery,
    placeholderData: keepPreviousData,
    retry: retryUnlessUnavailable,
  });
  const log = useActionLog();
  if (q.isPending) return <PageSkeleton tiles={4} rows={8} />;
  if (q.isError) {
    return (
      <>
        <PageHeader title="Commitments and unfunded" />
        <TabNav label="Capital activity" items={CAPITAL_TABS} />
        <UnavailableState
          card
          error={q.error}
          subject="Commitments"
          errorTitle="Commitments unavailable"
          testId="commitments-unavailable"
        />
      </>
    );
  }
  const list = q.data;
  const t = list.totals;
  const vehicles = distinctNames(list.items.map((r) => r.vehicleName));
  const rows = vehicle === '' ? list.items : list.items.filter((r) => r.vehicleName === vehicle);
  const header = (
    <>
      <PageHeader
        title="Commitments and unfunded"
        meta={`As of ${formatDate(list.asOf)}`}
        actions={
          <RecordButton kind="commitment" label="Add commitment" primary onSaid={log.record} />
        }
      />
      <TabNav label="Capital activity" items={CAPITAL_TABS} />
      <RecordResult log={log} />
    </>
  );
  if (list.items.length === 0)
    return (
      <>
        {header}
        <Card testId="commitments-card">
          <EmptyState
            title="No commitments to show"
            detail="No commitment to a sponsor fund that you may see is on record."
          />
          <AddFilesLine />
        </Card>
      </>
    );
  // A commitment with no recorded cash flow counts in Committed only. Each tile that leaves one
  // out says how many it covers (a count of rows, never a sum), so Committed less Called is not
  // read as Unfunded.
  const all = list.items.length;
  const basis = (hint: string, field: 'called' | 'distributed' | 'unfunded'): string => {
    const known = list.items.filter((r) => r[field] !== null).length;
    return known === all ? hint : `${hint}, ${known} of ${plural(all, 'commitment')}`;
  };
  const noFlow = list.items.filter(
    (r) => r.called === null && r.distributed === null && r.unfunded === null,
  ).length;
  return (
    <>
      {header}
      <div ref={balanceTiles} className="pb-tiles" data-testid="commitment-tiles">
        <StatTile
          label="Committed"
          value={formatMoneyM(t.amount)}
          hint={plural(all, 'commitment')}
        />
        <StatTile
          label="Called"
          value={formatMoneyM(t.called)}
          hint={basis('Contributions to date', 'called')}
        />
        <StatTile
          label="Distributed"
          value={formatMoneyM(t.distributed)}
          hint={basis('Distributions to date', 'distributed')}
        />
        <StatTile
          label="Unfunded"
          value={formatMoneyM(t.unfunded)}
          hint={basis('Committed less called, plus recallable', 'unfunded')}
        />
      </div>
      {noFlow === 0 ? null : (
        <p className="pb-meta pb-tiles-note" data-testid="commitment-tiles-basis">
          {plural(noFlow, 'commitment')} {noFlow === 1 ? 'has' : 'have'} no recorded cash flow:{' '}
          {noFlow === 1 ? 'it counts' : 'they count'} in Committed, not in Called, Distributed or
          Unfunded.
        </p>
      )}
      <UnfundedCard list={list} noted={noFlow} />
      <Card testId="commitments-card">
        <SectionHeader
          aside={
            vehicle === ''
              ? plural(rows.length, 'commitment')
              : `${rows.length} of ${plural(list.items.length, 'commitment')}`
          }
          actions={<Link to="/analytics/pacing">Commitments against plan</Link>}
        >
          Commitments
        </SectionHeader>
        <Toolbar>
          <Field>
            <Label htmlFor="commitment-vehicle">Vehicle</Label>
            <Dropdown
              id="commitment-vehicle"
              className="pb-cap-filter is-wide"
              value={vehicle === '' ? 'All vehicles' : vehicle}
              selectedOptions={[vehicle]}
              onOptionSelect={(_e, d) => setVehicle(d.optionValue ?? '')}
            >
              <Option value="">All vehicles</Option>
              {vehicles.map((v) => (
                <Option key={v} value={v}>
                  {v}
                </Option>
              ))}
            </Dropdown>
          </Field>
        </Toolbar>
        {rows.length === 0 ? (
          <EmptyState
            title="No commitments"
            detail="No commitment you are entitled to see is recorded for this selection."
          />
        ) : (
          <CommitmentsTable rows={rows} list={list} showTotal={vehicle === ''} />
        )}
        {vehicle === '' ? null : (
          <p className="pb-meta">
            The total covers every vehicle, so it shows only with All vehicles selected.
          </p>
        )}
        <p className="pb-meta" data-testid="commitments-note">
          Totals add the commitments whose figures are known; one with no recorded cash flow shows{' '}
          {MISSING}. Figures use calculation rules version {list.calcVersion}.
        </p>
      </Card>
    </>
  );
}
