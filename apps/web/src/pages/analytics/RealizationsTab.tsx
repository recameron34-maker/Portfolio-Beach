import type { ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import type { InvestmentPage, InvestmentSummary, PooledMetrics } from '@pb/contracts';
import { analyticsQuery, investmentsPage, investmentsQuery } from '../../app/queries.js';
import { CoverageNote } from '../../components/CoverageNote.js';
import { EntryCell } from '../../components/FigureCells.js';
import { UnavailableState } from '../../components/UnavailableState.js';
import {
  Card,
  EmptyState,
  PageContext,
  PageSkeleton,
  ReasonCell,
  StatTile,
  TableWrap,
} from '../../components/ui.js';
import {
  formatDate,
  formatMoic,
  formatMoneyM,
  formatYears,
  irrDisplay,
  labelOf,
} from '../../lib/format.js';
import { irrFlagHint } from '../../lib/labels.js';
import { everyRow } from '../../lib/pages.js';
import { tableFile } from '../../lib/table-file.js';
import { AddFilesLine } from '../book/AddFilesLine.js';
import { POSITIONS } from '../book/nothing-on-record.js';
import { REALIZED } from './analytics-files.js';
import { REALIZED_POSITIONS } from './constants.js';
import { balanceTiles } from '../../lib/tiles.js';
import { openReasons } from '../../lib/value-words.js';

function RealizedTiles({ realized, count }: { realized: PooledMetrics; count: number }): ReactNode {
  return (
    <>
      <div ref={balanceTiles} className="pb-tiles" data-testid="realizations-tiles">
        <StatTile label="Realized positions" value={String(count)} />
        <StatTile label="Invested" value={formatMoneyM(realized.invested)} />
        <StatTile label="Distributions" value={formatMoneyM(realized.distributions)} />
        <StatTile label="DPI" value={formatMoic(realized.dpi)} hint="Distributions / invested" />
        <StatTile label="Gross MOIC" value={formatMoic(realized.grossMoic)} />
        <StatTile
          label="Gross IRR"
          value={irrDisplay(realized)}
          hint={irrFlagHint(realized.irrFlag) ?? 'Pooled cash flows, XIRR'}
        />
      </div>
      <CoverageNote metrics={realized} />
    </>
  );
}

/** A sold position's figures, without a NAV: it holds nothing any more. */
function RealizedFigures({ of }: { of: InvestmentSummary }): ReactNode {
  const why = openReasons(of);
  return (
    <>
      <ReasonCell
        text={formatYears(of.holdingPeriodYears)}
        why={
          of.payments === 'dated'
            ? why.invested
            : 'Not all payments are on record, and no investment date was given'
        }
      />
      <ReasonCell text={formatMoneyM(of.invested)} why={why.invested} />
      <ReasonCell text={formatMoneyM(of.distributions)} why={why.distributions} />
      <ReasonCell text={formatMoic(of.grossMoic)} why={why.grossMoic} />
      <ReasonCell text={irrDisplay(of)} why={why.grossIrr} />
    </>
  );
}

function RealizedTable({ page }: { page: InvestmentPage }): ReactNode {
  if (page.items.length === 0) {
    return (
      <>
        <EmptyState
          title="No realized positions"
          detail="Positions appear here once they are marked realized with an exit date."
        />
        <AddFilesLine without={POSITIONS} />
      </>
    );
  }
  return (
    <TableWrap
      label="Realized positions"
      file={tableFile(
        'realized',
        REALIZED,
        () => everyRow([page], (cursor) => investmentsPage({ ...REALIZED_POSITIONS, cursor })),
        { asOf: page.asOf },
      )}
    >
      <table className="pb-table" aria-label="Realized positions">
        <thead>
          <tr>
            <th>Inv #</th>
            <th>Company</th>
            <th>Vehicle</th>
            <th>Deal type</th>
            <th>Entry</th>
            <th>Exit</th>
            <th className="num">Holding period</th>
            <th className="num">Invested</th>
            <th className="num">Distributions</th>
            <th className="num">Gross MOIC</th>
            <th className="num">Gross IRR</th>
          </tr>
        </thead>
        <tbody>
          {page.items.map((i) => (
            <tr key={i.id}>
              <td>
                <span className="pb-key">{i.investmentNumber}</span>
              </td>
              <td className="pb-col-text">
                <Link to="/portfolio/$id" params={{ id: i.id }}>
                  {i.companyName}
                </Link>
              </td>
              <td className="pb-col-text">{i.vehicleName}</td>
              <td className="pb-col-text">{labelOf(i.dealType)}</td>
              <EntryCell of={i} />
              <td className="pb-nowrap">{formatDate(i.exitDate)}</td>
              <RealizedFigures of={i} />
            </tr>
          ))}
        </tbody>
      </table>
    </TableWrap>
  );
}

export function RealizationsTab(): ReactNode {
  const analytics = useQuery({ ...analyticsQuery, placeholderData: keepPreviousData });
  const realized = useQuery({
    ...investmentsQuery(REALIZED_POSITIONS),
    placeholderData: keepPreviousData,
  });
  if (analytics.isPending || realized.isPending) return <PageSkeleton tiles={6} rows={4} />;
  // The date the figures are as of: the list's, or the summary's when the list cannot be read.
  const asOf = realized.data?.asOf ?? analytics.data?.asOf;
  return (
    <>
      {asOf === undefined ? null : (
        <PageContext
          heading="Realized positions"
          items={[`As of ${formatDate(asOf)}`, 'Realized positions visible to you']}
          note="A holding period runs to the exit from the first contribution, or from the investment date where payments are not all on record, in 365-day years."
        />
      )}
      {analytics.isError ? (
        <UnavailableState error={analytics.error} subject="Portfolio analytics" />
      ) : analytics.data.realizedInvestments === 0 ? null : (
        <RealizedTiles
          realized={analytics.data.realized}
          count={analytics.data.realizedInvestments}
        />
      )}
      <Card>
        {realized.isError ? (
          <UnavailableState inline error={realized.error} subject="Realized positions" />
        ) : (
          <RealizedTable page={realized.data} />
        )}
      </Card>
    </>
  );
}
