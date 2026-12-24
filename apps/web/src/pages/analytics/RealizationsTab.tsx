import type { ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import type { InvestmentPage, InvestmentSummary, PooledMetrics } from '@pb/contracts';
import { analyticsQuery, everyInvestmentQuery } from '../../app/queries.js';
import { CoverageNote } from '../../components/CoverageNote.js';
import { EntryCell } from '../../components/FigureCells.js';
import { UnavailableState } from '../../components/UnavailableState.js';
import { TableWrap } from '../../components/TableWrap.js';
import {
  Card,
  EmptyState,
  PageContext,
  PageSkeleton,
  ReasonCell,
  StatTile,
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
import { tableFile } from '../../lib/table-file.js';
import { openReasons, owedOn, saleBasis, stillOwed } from '../../lib/value-words.js';
import { AddFilesLine } from '../book/AddFilesLine.js';
import { POSITIONS } from '../book/nothing-on-record.js';
import { FigureTraces, TracedTile } from '../trace/FigureTraces.js';
import { realizedColumns, somethingOwed } from './analytics-files.js';
import { REALIZED_POSITIONS } from './constants.js';
import { balanceTiles } from '../../lib/tiles.js';

function RealizedTiles({ realized, count }: { realized: PooledMetrics; count: number }): ReactNode {
  return (
    <FigureTraces of="portfolio" positions="realized">
      <div ref={balanceTiles} className="pb-tiles" data-testid="realizations-tiles">
        <StatTile label="Realized positions" value={String(count)} />
        <TracedTile figure="invested" label="Invested" value={formatMoneyM(realized.invested)} />
        <TracedTile
          figure="distributions"
          label="Distributions"
          value={formatMoneyM(realized.distributions)}
        />
        {stillOwed(realized.nav) === null ? null : (
          <TracedTile
            figure="nav"
            label="Still owed"
            value={formatMoneyM(realized.nav)}
            hint="Counted in the gross MOIC"
          />
        )}
        <TracedTile
          figure="dpi"
          label="DPI"
          value={formatMoic(realized.dpi)}
          hint="Distributions / invested"
        />
        <TracedTile figure="grossMoic" label="Gross MOIC" value={formatMoic(realized.grossMoic)} />
        <TracedTile
          figure="grossIrr"
          label="Gross IRR"
          value={irrDisplay(realized)}
          hint={irrFlagHint(realized.irrFlag) ?? 'Pooled cash flows, XIRR'}
        />
      </div>
      <CoverageNote metrics={realized} />
    </FigureTraces>
  );
}

/**
 * The figures of a sale, one cell a column. One that is not known shows the placeholder with its
 * reason, and so does what is still owed where nobody says what the sale brought.
 */
function SaleFigures({ sale, owed }: { sale: InvestmentSummary; owed: boolean }): ReactNode {
  const why = openReasons(sale);
  return (
    <>
      <ReasonCell
        text={formatYears(sale.holdingPeriodYears)}
        why={
          sale.payments === 'dated'
            ? why.invested
            : 'Not all payments are on record, and no investment date was given'
        }
      />
      <ReasonCell text={formatMoneyM(sale.invested)} why={why.invested} />
      <ReasonCell text={formatMoneyM(sale.distributions)} why={why.distributions} />
      {owed ? <ReasonCell text={formatMoneyM(owedOn(sale))} why={saleBasis(sale)} /> : null}
      <ReasonCell text={formatMoic(sale.grossMoic)} why={why.grossMoic} />
      <ReasonCell text={irrDisplay(sale)} why={why.grossIrr} />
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
  const owed = somethingOwed(page.items);
  return (
    <TableWrap
      label="Realized positions"
      file={tableFile('realized', realizedColumns, page.items, { asOf: page.asOf })}
    >
      <table
        className={owed ? 'pb-table pb-analytics-dense' : 'pb-table'}
        aria-label="Realized positions"
      >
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
            {owed ? <th className="num">Still owed</th> : null}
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
              <SaleFigures sale={i} owed={owed} />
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
    ...everyInvestmentQuery(REALIZED_POSITIONS),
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
