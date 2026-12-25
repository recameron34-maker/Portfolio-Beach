import { useId } from 'react';
import type { ReactNode } from 'react';
import { Link, useParams } from '@tanstack/react-router';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import type {
  InvestmentSummary,
  PooledMetrics,
  VehicleDetail,
  VehicleSummary,
} from '@pb/contracts';
import { ApiError } from '../../api/client.js';
import { PORTFOLIO_TABS } from '../../app/nav.js';
import { vehicleQuery, vehiclesFoundQuery } from '../../app/queries.js';
import { HorizontalBars } from '../../components/charts/index.js';
import { pictureFor } from '../../components/marks/fund-picture.js';
import { FundStamp } from '../../components/marks/Stamp.js';
import { CoverageNote } from '../../components/CoverageNote.js';
import { TablesOf } from '../../components/DownloadTable.js';
import { EntryCell, FigureCells } from '../../components/FigureCells.js';
import { ListBar } from '../../components/ListBar.js';
import { ListSearch } from '../../components/ListSearch.js';
import { NavTrendCard } from '../../components/NavTrendCard.js';
import { InvestmentLogo, RecordLogo } from '../../components/RecordLogo.js';
import { UnavailableState } from '../../components/UnavailableState.js';
import { TableWrap } from '../../components/TableWrap.js';
import {
  Badge,
  Breadcrumbs,
  Card,
  EmptyState,
  ErrorState,
  NumCell,
  PageHeader,
  PageSkeleton,
  SectionHeader,
  StatTile,
  TabNav,
} from '../../components/ui.js';
import { AmountsCurrency, useAmounts } from '../../lib/amounts.js';
import { BOOK_CURRENCY, keptIn } from '../../lib/currency-words.js';
import {
  formatDate,
  formatMoic,
  formatMoneyMIn,
  formatPct,
  irrDisplay,
  labelOf,
  MISSING,
  plural,
} from '../../lib/format.js';
import { irrFlagHint } from '../../lib/labels.js';
import { useListAddress } from '../../lib/list-address.js';
import { isBehind } from '../../lib/pages.js';
import { positionColumns, positionLines } from '../../lib/position-file.js';
import { eachInItsOwn, tableFile, underFilters } from '../../lib/table-file.js';
import type { FileColumn } from '../../lib/table-file.js';
import { fundEnds } from '../../lib/terms.js';
import { useActionLog } from '../../lib/workflow.js';
import { AddFilesLine } from '../book/AddFilesLine.js';
import { EditRecordButton, RecordButton, RecordResult } from '../book/RecordButton.js';
import {
  COMMITMENT_RETURNS,
  CommitmentFigures,
  CommitmentHeads,
  FundTermsLines,
} from '../capital/commitment-figures.js';
import { commitmentColumns, commitmentLines } from '../capital/commitment-file.js';
import {
  openReasons,
  openTotals,
  POOLED_IRR_BASIS,
  pooledNavWords,
  salesAmong,
} from '../../lib/value-words.js';
import { RecordComments } from '../work/Comments.js';
import { RecordTasks } from '../work/Tasks.js';
import {
  activePositionBars,
  CLIENT_DATA_VISIBILITY,
  closingsLabel,
  finalCloseLabel,
  NO_CASH_FLOW_NOTE,
} from './vehicle-ui.js';
import './vehicles.css';
import { balanceTiles } from '../../lib/tiles.js';

/* ---- Vehicles list (/portfolio/vehicles) ---- */

const VEHICLES = eachInItsOwn<VehicleSummary>(
  [
    ['Name', 'text', (v) => v.name],
    ['Type', 'text', (v) => labelOf(v.vehicleType)],
    ['Vintage', 'year', (v) => v.vintage],
    ['Active positions', 'count', (v) => v.activeInvestments],
    ['LP commitments', 'money', (v) => v.lpCommitmentsTotal],
  ],
  (v) => v.currency,
);

function VehiclesTable({ items }: { items: VehicleSummary[] }): ReactNode {
  return (
    <TableWrap label="Vehicles" file="above">
      <table className="pb-table" aria-label="Vehicles">
        <thead>
          <tr>
            <th>Name</th>
            <th>Type</th>
            <th className="num">Vintage</th>
            <th className="num">Active positions</th>
            <th className="num">LP commitments</th>
          </tr>
        </thead>
        <tbody>
          {items.map((v) => (
            <tr key={v.id}>
              <td className="pb-nowrap">
                <span className="pb-vehicles-name">
                  <FundStamp picture={pictureFor(v.vehicleType)} vintage={v.vintage} size={20} />
                  <Link to="/portfolio/vehicles/$id" params={{ id: v.id }}>
                    {v.name}
                  </Link>
                </span>
              </td>
              <td className="pb-nowrap">{labelOf(v.vehicleType)}</td>
              <NumCell>{v.vintage === null ? MISSING : String(v.vintage)}</NumCell>
              <NumCell>{String(v.activeInvestments)}</NumCell>
              <NumCell>{formatMoneyMIn(v.lpCommitmentsTotal, v.currency ?? BOOK_CURRENCY)}</NumCell>
            </tr>
          ))}
        </tbody>
      </table>
    </TableWrap>
  );
}

function ActivePositionsCard({ items }: { items: VehicleSummary[] }): ReactNode {
  const bars = activePositionBars(items);
  const top = bars[0];
  const total = bars.reduce((sum, b) => sum + b.value, 0);
  return (
    <Card>
      {/* The chart's own title is the section's heading: no second heading over it. */}
      {top === undefined || top.value === 0 ? (
        <>
          <SectionHeader>Active positions</SectionHeader>
          <EmptyState
            title="No active positions"
            detail="No vehicle you can see holds an active position."
          />
        </>
      ) : (
        <HorizontalBars
          title="Active positions by vehicle"
          heading
          subtitle="Realized positions are not counted"
          data={bars}
          kind="count"
          valueColumn="Active positions"
          summary={`${plural(total, 'active position')} across ${plural(bars.length, 'vehicle')}; the most any one vehicle holds is ${top.display}.`}
          testId="vehicles-active-positions"
        />
      )}
    </Card>
  );
}

function VehiclesBody({ items, busy }: { items: VehicleSummary[]; busy: boolean }): ReactNode {
  const [address, narrowBy] = useListAddress('vehicles');
  if (items.length === 0 && address.q === undefined) {
    return (
      <Card>
        <EmptyState
          title="No vehicles visible"
          detail="Vehicles appear here once operations sets them up."
          testId="vehicles-empty"
        />
        <AddFilesLine />
      </Card>
    );
  }
  const noClientData = items.every((v) => v.lpCommitmentsTotal === null);
  // The table and its chart side by side on a wide screen (the chart a third), else stacked.
  return (
    <div className="pb-two-col pb-vehicles-split">
      <Card>
        <SectionHeader aside={plural(items.length, 'vehicle')}>Funds and vehicles</SectionHeader>
        <ListBar
          views="/portfolio/vehicles"
          file={
            items.length === 0
              ? null
              : tableFile('vehicles', VEHICLES, items, underFilters('vehicles', address))
          }
          busy={busy}
        >
          <ListSearch words={address.q} narrowBy={narrowBy} placeholder="Search vehicles" />
        </ListBar>
        {items.length === 0 ? (
          <EmptyState
            title={`No vehicle matches "${address.q ?? ''}"`}
            detail="Clear the search to see every vehicle."
          />
        ) : (
          <>
            <VehiclesTable items={items} />
            <p className="pb-meta pb-vehicles-note" data-testid="vehicles-client-note">
              {noClientData
                ? `${CLIENT_DATA_VISIBILITY}.`
                : 'LP commitments total the client commitments you are entitled to see.'}
            </p>
          </>
        )}
      </Card>
      <ActivePositionsCard items={items} />
    </div>
  );
}

/** Every firm vehicle with its type, vintage, active positions and, for entitled roles, LP commitments (M17). */
export function VehiclesPage(): ReactNode {
  const [{ q: words = '' }] = useListAddress('vehicles');
  const q = useQuery({ ...vehiclesFoundQuery(words), placeholderData: keepPreviousData });
  const log = useActionLog();
  if (q.isPending) return <PageSkeleton rows={6} />;
  return (
    <>
      <PageHeader
        title="Vehicles"
        meta="The firm's funds and vehicles. Open one for its schedule of investments, commitments and closings."
        actions={<RecordButton kind="vehicle" primary onSaid={log.record} />}
      />
      <TabNav label="Portfolio" items={PORTFOLIO_TABS} />
      <RecordResult log={log} />
      {q.isError ? (
        <UnavailableState card error={q.error} subject="Vehicles" testId="vehicles-unavailable" />
      ) : (
        <VehiclesBody items={q.data.items} busy={isBehind(q)} />
      )}
    </>
  );
}

/* ---- Vehicle detail (/portfolio/vehicles/$id) ---- */

/** Where a vehicle's page sits: Portfolio, then the list of vehicles. */
const VEHICLE_TRAIL = [
  { label: 'Portfolio', to: '/portfolio' },
  { label: 'Vehicles', to: '/portfolio/vehicles' },
];

function StatusBadge({ active }: { active: boolean }): ReactNode {
  return active ? <Badge tone="brand">Active</Badge> : <Badge tone="neutral">Realized</Badge>;
}

/**
 * The pooled figures in two labelled groups: what went in and what is held (capital), and what it
 * has returned (returns). Side by side on a wide screen, one over the other below that.
 */
function VehicleTiles({ vehicle }: { vehicle: VehicleDetail }): ReactNode {
  const { money, words } = useAmounts();
  const m = vehicle.metrics;
  const ids = { capital: useId(), returns: useId() };
  const nav = pooledNavWords(salesAmong(vehicle.positions));
  return (
    <div className="pb-tiles-groups" data-testid="vehicle-tiles">
      <div role="group" aria-labelledby={ids.capital} className="pb-tiles-group">
        <span className="pb-tiles-group-label" id={ids.capital}>
          Capital
        </span>
        <div ref={balanceTiles} className="pb-tiles pb-vehicles-tiles">
          <StatTile
            label="Positions"
            value={String(m.count)}
            hint={`${vehicle.activeInvestments} active`}
          />
          <StatTile label="Invested" value={money(m.invested)} hint="Contributions to date" />
          <StatTile label="Distributions" value={money(m.distributions)} />
          <StatTile label="NAV" value={money(m.nav)} {...nav} hint={words(nav.hint)} />
        </div>
      </div>
      <div role="group" aria-labelledby={ids.returns} className="pb-tiles-group">
        <span className="pb-tiles-group-label" id={ids.returns}>
          Returns
        </span>
        <div ref={balanceTiles} className="pb-tiles pb-vehicles-tiles">
          <StatTile label="DPI" value={formatMoic(m.dpi)} hint="Distributions / invested" />
          <StatTile
            label="TVPI"
            value={formatMoic(m.tvpi)}
            hint="(Distributions + NAV) / invested"
          />
          <StatTile
            label="Gross MOIC"
            value={formatMoic(m.grossMoic)}
            hint="Before fees and carry"
          />
          <StatTile
            label="Gross IRR"
            value={irrDisplay(m)}
            hint={irrFlagHint(m.irrFlag) ?? POOLED_IRR_BASIS}
          />
        </div>
      </div>
    </div>
  );
}

function ScheduleTable({
  positions,
  metrics,
  asOf,
}: {
  positions: InvestmentSummary[];
  metrics: PooledMetrics;
  asOf: string;
}): ReactNode {
  return (
    <TableWrap
      label="Schedule of investments"
      file={tableFile(
        'vehicle.schedule',
        positionColumns(['Sponsor']),
        positionLines(positions, metrics),
        { asOf },
      )}
    >
      <table className="pb-table pb-vehicles-table" aria-label="Schedule of investments">
        <thead>
          <tr>
            <th>Inv #</th>
            <th>Company and sponsor</th>
            <th>Deal type</th>
            <th>Entry</th>
            <th className="num">Invested</th>
            <th className="num">Distributed</th>
            <th className="num">NAV</th>
            <th className="num">Gross MOIC</th>
            <th className="num">Gross IRR</th>
            <th>Status</th>
          </tr>
        </thead>
        <tbody>
          {positions.map((p) => (
            <tr key={p.id}>
              <td>
                <span className="pb-key">{p.investmentNumber}</span>
              </td>
              <td>
                <InvestmentLogo investment={p} />
                <Link to="/portfolio/$id" params={{ id: p.id }}>
                  {p.companyName}
                </Link>
                <span className="pb-vehicles-sub">{p.sponsorName}</span>
                {p.converted === undefined ? null : (
                  <span className="pb-vehicles-sub">{keptIn(p.converted)}</span>
                )}
              </td>
              <td>{labelOf(p.dealType)}</td>
              <EntryCell of={p} />
              <FigureCells of={p} why={openReasons(p)} />
              <td>
                <StatusBadge active={p.isActive} />
              </td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <th scope="row" colSpan={4}>
              Total
            </th>
            <FigureCells of={metrics} why={openTotals(metrics)} />
            <td />
          </tr>
        </tfoot>
      </table>
    </TableWrap>
  );
}

function ScheduleCard({ vehicle }: { vehicle: VehicleDetail }): ReactNode {
  const count = vehicle.positions.length;
  return (
    <Card>
      <SectionHeader
        aside={
          count === 0
            ? undefined
            : `${count} ${count === 1 ? 'position' : 'positions'}, ${vehicle.activeInvestments} active`
        }
      >
        Schedule of investments
      </SectionHeader>
      {count === 0 ? (
        <>
          <EmptyState
            title="No positions in this vehicle"
            detail={
              vehicle.fundCommitments.length > 0
                ? 'This vehicle holds commitments to sponsor funds rather than positions, so there are no pooled figures or NAV trend; the commitments are listed below.'
                : 'Positions, pooled figures and the NAV trend appear here once the vehicle invests.'
            }
            testId="vehicle-positions-empty"
          />
          {vehicle.fundCommitments.length > 0 ? null : <AddFilesLine />}
        </>
      ) : (
        <ScheduleTable
          positions={vehicle.positions}
          metrics={vehicle.metrics}
          asOf={vehicle.asOf}
        />
      )}
    </Card>
  );
}

function FundCommitmentsCard({ vehicle }: { vehicle: VehicleDetail }): ReactNode {
  const rows = vehicle.fundCommitments;
  return (
    <Card>
      <SectionHeader
        aside={
          rows.length === 0
            ? undefined
            : `${rows.length} ${rows.length === 1 ? 'commitment' : 'commitments'} to sponsor funds`
        }
      >
        Fund commitments
      </SectionHeader>
      {rows.length === 0 ? (
        <EmptyState
          title="No fund commitments"
          detail="Commitments this vehicle makes to sponsor funds appear here."
          testId="vehicle-fund-commitments-empty"
        />
      ) : (
        <>
          <TableWrap
            label="Fund commitments"
            file={tableFile(
              'vehicle.fund_commitments',
              commitmentColumns(['Sponsor fund', 'Sponsor', 'Vintage', 'Strategy'], {
                withTerms: true,
              }),
              commitmentLines(rows),
              { asOf: vehicle.asOf },
            )}
          >
            <table className="pb-table pb-cap-commitments" aria-label="Fund commitments">
              <thead>
                <tr>
                  <th>Sponsor fund</th>
                  <CommitmentHeads />
                </tr>
              </thead>
              <tbody>
                {rows.map((c) => (
                  <tr key={c.id}>
                    <td>
                      <RecordLogo of="sponsor" name={c.sponsorName} />
                      {c.sponsorFundName}
                      <span className="pb-cell-sub pb-cap-fund-detail">
                        <span>
                          <Link to="/sponsors/$id" params={{ id: c.sponsorId }}>
                            {c.sponsorName}
                          </Link>
                        </span>
                        <span>{c.vintage ?? MISSING}</span>
                        <span>{labelOf(c.strategy)}</span>
                      </span>
                      <FundTermsLines terms={c.terms} asOf={vehicle.asOf} />
                    </td>
                    <CommitmentFigures row={c} />
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
          <p className="pb-meta pb-vehicles-note">{NO_CASH_FLOW_NOTE}</p>
          <p className="pb-meta pb-vehicles-note">{COMMITMENT_RETURNS}</p>
        </>
      )}
    </Card>
  );
}

type ClientLine = NonNullable<VehicleDetail['lpCommitments']>[number] | { total: string | null };
const CLIENT_COMMITMENTS: readonly FileColumn<ClientLine>[] = [
  ['Client', 'text', (c) => ('total' in c ? 'Total' : c.clientName)],
  ['Closing', 'count', (c) => ('total' in c ? null : c.closingNumber)],
  ['Committed', 'money', (c) => ('total' in c ? c.total : c.amount)],
  ['Ownership', 'percent', (c) => ('total' in c ? null : c.ownershipPct)],
  ['Date', 'day', (c) => ('total' in c ? null : c.commitmentDate)],
];

function ClientCommitmentsCard({ vehicle }: { vehicle: VehicleDetail }): ReactNode {
  const { money } = useAmounts();
  const rows = vehicle.lpCommitments;
  return (
    <Card testId="vehicle-client-commitments">
      <SectionHeader
        aside={
          rows === null || rows.length === 0
            ? undefined
            : 'Closing number and ownership after each close'
        }
      >
        Client commitments
      </SectionHeader>
      {rows === null ? (
        <EmptyState title={CLIENT_DATA_VISIBILITY} testId="client-commitments-hidden" />
      ) : rows.length === 0 ? (
        <EmptyState
          title="No client commitments"
          detail="No client you can see has committed to this vehicle."
          testId="client-commitments-empty"
        />
      ) : (
        <TableWrap
          label="Client commitments"
          file={tableFile('vehicle.client_commitments', CLIENT_COMMITMENTS, [
            ...rows,
            { total: vehicle.lpCommitmentsTotal },
          ])}
        >
          <table className="pb-table pb-vehicles-table" aria-label="Client commitments">
            <thead>
              <tr>
                <th>Client</th>
                <th className="num">Closing</th>
                <th className="num">Committed</th>
                <th className="num">Ownership</th>
                <th>Date</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((c) => (
                <tr key={`${c.clientId}-${c.closingNumber}`}>
                  <td className="pb-nowrap">{c.clientName}</td>
                  <NumCell>{String(c.closingNumber)}</NumCell>
                  <NumCell>{money(c.amount)}</NumCell>
                  <NumCell>{formatPct(c.ownershipPct)}</NumCell>
                  <td className="pb-nowrap">{formatDate(c.commitmentDate)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <th scope="row" colSpan={2}>
                  Total
                </th>
                <NumCell>{money(vehicle.lpCommitmentsTotal)}</NumCell>
                <td />
                <td />
              </tr>
            </tfoot>
          </table>
        </TableWrap>
      )}
    </Card>
  );
}

function VehicleUnavailable({ error }: { error: Error }): ReactNode {
  const hidden = error instanceof ApiError && (error.status === 404 || error.status === 403);
  return (
    <>
      <Breadcrumbs items={VEHICLE_TRAIL} />
      {hidden ? (
        <ErrorState
          title="Vehicle not found or not visible to you"
          detail="Check the link, or open the vehicle from the list of vehicles."
        />
      ) : (
        <UnavailableState
          card
          error={error}
          subject="This vehicle"
          errorTitle="Could not load this vehicle"
        />
      )}
    </>
  );
}

/**
 * One vehicle (M17): pooled figures and the NAV trend when it holds positions, the schedule of
 * investments, its commitments to sponsor funds and, for entitled roles, the client commitments.
 * Its stamp (decision 0029) sits beside the title, as before its name in the list. All of it is in
 * the vehicle's own currency (docs/08 rule 19.2), and a row that is kept in another says which.
 */
export function VehicleDetailPage(): ReactNode {
  const { id } = useParams({ from: '/app/portfolio/vehicles/$id' });
  const log = useActionLog();
  const q = useQuery(vehicleQuery(id));
  if (q.isPending) return <PageSkeleton tiles={8} rows={6} />;
  if (q.isError) return <VehicleUnavailable error={q.error} />;
  const v = q.data;
  // Nothing pools without a visible position: the empty schedule says why instead of eight blank tiles.
  const pooled = v.metrics.count > 0;
  return (
    <AmountsCurrency value={v.currency}>
      <PageHeader
        testId="vehicle-banner"
        crumbs={VEHICLE_TRAIL}
        title={v.name}
        titleAside={
          <span className="pb-vehicles-stamp">
            <FundStamp picture={pictureFor(v.vehicleType)} vintage={v.vintage} size={48} />
          </span>
        }
        meta={
          <span className="pb-meta-list">
            <span>{labelOf(v.vehicleType)}</span>
            <span>Vintage {v.vintage ?? MISSING}</span>
            <span>{v.currency}</span>
            {v.closingCount === 0 ? null : <span>{closingsLabel(v.closingCount)}</span>}
            <span>{finalCloseLabel(v.finalCloseDate)}</span>
            {fundEnds(v, v.asOf).map((end) => (
              <span key={end}>{end}</span>
            ))}
            <span>As of {formatDate(v.asOf)}</span>
          </span>
        }
        actions={<EditRecordButton kind="vehicle" id={v.id} name={v.name} onSaid={log.record} />}
      />
      <RecordResult log={log} />
      {pooled ? <VehicleTiles vehicle={v} /> : null}
      {pooled ? <CoverageNote metrics={v.metrics} /> : null}
      {pooled ? (
        <NavTrendCard
          points={v.navSeries}
          testId="vehicle-nav-series"
          emptyTestId="vehicle-nav-empty"
        />
      ) : null}
      <TablesOf id={v.id} name={v.name}>
        <ScheduleCard vehicle={v} />
        <FundCommitmentsCard vehicle={v} />
        <ClientCommitmentsCard vehicle={v} />
      </TablesOf>
      <RecordTasks
        about={{ entity: 'core.vehicle', id: v.id, name: v.name, under: null }}
        empty="A task about this vehicle stands here until it is done."
      />
      <RecordComments about={{ entity: 'core.vehicle', id: v.id }} />
      <p className="pb-meta pb-vehicles-foot" data-testid="vehicle-calc-version">
        Figures use calculation rules version {v.calcVersion}.
      </p>
    </AmountsCurrency>
  );
}
