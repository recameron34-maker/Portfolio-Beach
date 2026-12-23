import type { ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import type { AnalyticsSummary, PooledMetrics } from '@pb/contracts';
import { analyticsQuery } from '../../app/queries.js';
import { HorizontalBars, LineChart, SharedScale } from '../../components/charts/index.js';
import { CoverageNote } from '../../components/CoverageNote.js';
import { NavTrendCard } from '../../components/NavTrendCard.js';
import { UnavailableState } from '../../components/UnavailableState.js';
import { TableWrap } from '../../components/TableWrap.js';
import {
  Card,
  EmptyState,
  ReasonCell,
  PageContext,
  PageSkeleton,
  SectionHeader,
  StatTile,
} from '../../components/ui.js';
import {
  formatDate,
  formatMoic,
  formatMoneyM,
  formatPct,
  irrDisplay,
  lowerFirst,
  moneyLabel,
  plural,
} from '../../lib/format.js';
import { inBookCurrency, keptIn, noRateWords } from '../../lib/currency-words.js';
import { irrFlagHint } from '../../lib/labels.js';
import {
  leftOutNote,
  NOTHING_SAID_RECEIVED,
  openReasons,
  POOLED_IRR_BASIS,
  pooledNavWords,
  salesInNav,
  valuesWithoutRate,
} from '../../lib/value-words.js';
import { useNarrowScreen } from '../../lib/media.js';
import { tableFile } from '../../lib/table-file.js';
import { balanceTiles } from '../../lib/tiles.js';
import { AddFilesLine } from '../book/AddFilesLine.js';
import { toNumber } from '../deal/data.js';
import { CASH_YEARS, LARGEST } from './analytics-files.js';

/**
 * Whose payments the flows by year do not hold: they are totals without dates, or missing, or
 * only what was received is, as for a sale whose money is not on record.
 */
function flowsLeftOut(coverage: PooledMetrics['coverage']): string | null {
  if (coverage === null) return null;
  const { withoutDates, withoutPayments, withoutDistributions } = coverage;
  const have = (n: number, what: string): string[] =>
    n === 0 ? [] : [`${plural(n, 'position')} ${n === 1 ? 'has' : 'have'} ${what}`];
  const parts = [
    ...have(withoutDates, 'payments known only as totals, without their dates'),
    ...have(withoutPayments, 'payments missing from the record'),
    ...have(withoutDistributions, NOTHING_SAID_RECEIVED),
  ];
  return parts.length === 0
    ? null
    : `Only dated payments are in these figures. ${parts.join(', and ')}.`;
}

type YearOfFlows = AnalyticsSummary['flowsByYear'][number];

/** Why a figure of a year is open: an exchange rate no payment of another currency has (docs/08 section 19). */
const waitsFor = (years: readonly YearOfFlows[]): string | undefined => {
  const missing = years.flatMap((y) => y.ratesMissing ?? []);
  return missing.length === 0 ? undefined : noRateWords(missing);
};

/** Where the running total ends, or from which year on it has none and why. */
function runningWords(years: readonly YearOfFlows[]): string {
  const last = years[years.length - 1];
  const open = years.find((y) => y.cumulativeNet === null);
  if (open === undefined)
    return `Cumulative net cash flow ends at ${formatMoneyM(last?.cumulativeNet)} in ${last?.period ?? ''}.`;
  return `Cumulative net cash flow is not calculable from ${open.period} on: ${lowerFirst(waitsFor(years) ?? NO_FIGURE)}.`;
}
const NO_FIGURE = 'A payment has no figure';

function CashFlowsCard({ summary }: { summary: AnalyticsSummary }): ReactNode {
  const leftOut = flowsLeftOut(summary.totals.coverage);
  const years = summary.flowsByYear;
  const last = years[years.length - 1];
  if (last === undefined) {
    return (
      <Card>
        <SectionHeader>Cash flows</SectionHeader>
        <EmptyState
          title="No cash flows"
          detail={`Approved investment-level cash flows appear here by calendar year.${leftOut === null ? '' : ` ${leftOut}`}`}
        />
        <AddFilesLine />
      </Card>
    );
  }
  return (
    <Card>
      <SectionHeader aside="Approved investment-level cash flows by calendar year">
        Cash flows
      </SectionHeader>
      <div className="pb-two-col">
        <SharedScale>
          <HorizontalBars
            title="Contributions by year"
            data={years.map((y) => ({
              label: y.period,
              value: Number(y.contributions),
              display: formatMoneyM(y.contributions),
            }))}
            kind="money"
            valueColumn="Contributions"
            summary={`Contributions by year over ${years.length} years, ${years[0]?.period ?? ''} to ${last.period}.`}
            testId="performance-contributions"
          />
          <HorizontalBars
            title="Distributions by year"
            data={years.map((y) => ({
              label: y.period,
              value: Number(y.distributions),
              display: formatMoneyM(y.distributions),
            }))}
            kind="money"
            valueColumn="Distributions"
            summary={`Distributions by year over ${years.length} years, ${years[0]?.period ?? ''} to ${last.period}.`}
            testId="performance-distributions"
          />
        </SharedScale>
      </div>
      <LineChart
        title="Cumulative net cash flow"
        subtitle="Distributions less contributions, running total"
        x={years.map((y) => y.period)}
        series={[{ name: 'Cumulative net', values: years.map((y) => toNumber(y.cumulativeNet)) }]}
        kind="money"
        format={moneyLabel}
        summary={runningWords(years)}
        testId="performance-cumulative"
      />
      <TableWrap
        label="Cash flows by year"
        file={tableFile('cash_years', CASH_YEARS, years, { asOf: summary.asOf })}
      >
        <table className="pb-table pb-analytics-flows" aria-label="Cash flows by year">
          <thead>
            <tr>
              <th>Year</th>
              <th className="num">Contributions</th>
              <th className="num">Distributions</th>
              <th className="num">Net</th>
              <th className="num">Cumulative net</th>
            </tr>
          </thead>
          <tbody>
            {years.map((y, i) => {
              const why = waitsFor([y]);
              return (
                <tr key={y.period}>
                  <td>{y.period}</td>
                  <ReasonCell text={formatMoneyM(y.contributions)} why={why} />
                  <ReasonCell text={formatMoneyM(y.distributions)} why={why} />
                  <ReasonCell text={formatMoneyM(y.net)} why={why} />
                  <ReasonCell
                    text={formatMoneyM(y.cumulativeNet)}
                    why={waitsFor(years.slice(0, i + 1))}
                  />
                </tr>
              );
            })}
          </tbody>
        </table>
      </TableWrap>
      <p className="pb-meta pb-analytics-note" data-testid="flows-count-fees">
        The contributions of a year count fees and expenses too. Invested leaves them out.
      </p>
      {leftOut === null ? null : (
        <p className="pb-meta pb-analytics-note" data-testid="flows-left-out">
          {leftOut}
        </p>
      )}
      {waitsFor(years) === undefined ? null : (
        <p className="pb-meta pb-analytics-note" data-testid="flows-wait-for-rates">
          {waitsFor(years)}. <Link to="/data/missing">See what is missing</Link>.
        </p>
      )}
    </Card>
  );
}

/** A share is of the NAV of every position that has a value, so only a NAV of zero leaves it open. */
const NO_SHARE = 'Not calculable: the NAV is zero';

function largestWords(first: AnalyticsSummary['topPositions'][number]): string {
  if (first.nav === null)
    return first.converted === undefined
      ? 'No active position has a Locked valuation.'
      : 'No active position has a value here.';
  const share = first.navShare === null ? '' : `, ${formatPct(first.navShare)} of NAV`;
  return `The largest position is ${first.companyName} at ${formatMoneyM(first.nav)}${share}.`;
}

function TopPositionsCard({ summary }: { summary: AnalyticsSummary }): ReactNode {
  const top = summary.topPositions;
  const first = top[0];
  // How many positions have no value, and so are in no share, is said under the table. What the
  // positions together lack counts a rate for a payment too, which takes none out of a share.
  const { withoutValue = 0 } = summary.active.coverage ?? {};
  const withoutRate = valuesWithoutRate(summary.exposures);
  const leftOut = leftOutNote([{ withoutValue, withoutPayments: 0, withoutRate }], false);
  // A phone holds one identity cell (the company, its number under it): two narrow columns
  // wrapped every company to a word a line and held only the number in view.
  const narrow = useNarrowScreen();
  return (
    <Card>
      <SectionHeader {...(first === undefined ? {} : { aside: `Top ${top.length} by NAV` })}>
        Largest positions
      </SectionHeader>
      {first === undefined ? (
        <EmptyState
          title="No active positions"
          detail="The largest positions by NAV appear here."
        />
      ) : (
        <>
          {/* The section's title names the chart: its own title is for its name and table view. */}
          <HorizontalBars
            title="NAV of the largest positions"
            hideCaption
            data={top.map((p, i) => ({
              label: p.companyName,
              value: Number(p.nav ?? '0'),
              display: formatMoneyM(p.nav),
              emphasis: i === 0,
            }))}
            kind="money"
            valueColumn="NAV"
            summary={largestWords(first)}
            testId="performance-top-positions"
          />
          <TableWrap
            label="Largest positions"
            file={tableFile('largest', LARGEST, top, { asOf: summary.asOf })}
          >
            <table className="pb-table" aria-label="Largest positions">
              <thead>
                <tr>
                  {narrow ? null : <th>Inv #</th>}
                  <th>Company</th>
                  <th>Vehicle</th>
                  <th className="num">NAV</th>
                  <th className="num">Share of NAV</th>
                  <th className="num">Gross MOIC</th>
                </tr>
              </thead>
              <tbody>
                {top.map((p) => {
                  const why = openReasons({ ...p, irrFlag: null });
                  const under = [narrow ? p.investmentNumber : null, keptIn(p.converted)].filter(
                    (part) => part !== null,
                  );
                  return (
                    <tr key={p.id}>
                      {narrow ? null : (
                        <td>
                          <span className="pb-key">{p.investmentNumber}</span>
                        </td>
                      )}
                      <td className={narrow ? 'pb-col-text' : undefined}>
                        <Link to="/portfolio/$id" params={{ id: p.id }}>
                          {p.companyName}
                        </Link>
                        {under.length === 0 ? null : (
                          <span className="pb-cell-sub">{under.join('. ')}</span>
                        )}
                      </td>
                      <td className={narrow ? 'pb-col-text' : undefined}>{p.vehicleName}</td>
                      <ReasonCell text={formatMoneyM(p.nav)} why={why.nav} />
                      <ReasonCell text={formatPct(p.navShare)} why={why.nav ?? NO_SHARE} />
                      <ReasonCell text={formatMoic(p.grossMoic)} why={why.grossMoic} />
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </TableWrap>
          {leftOut === null ? null : (
            <p className="pb-meta" data-testid="largest-left-out">
              {leftOut}
            </p>
          )}
        </>
      )}
    </Card>
  );
}

export function PerformanceAnalyticsTab(): ReactNode {
  const analytics = useQuery({ ...analyticsQuery, placeholderData: keepPreviousData });
  if (analytics.isPending) return <PageSkeleton tiles={8} rows={4} />;
  if (analytics.isError) {
    return <UnavailableState error={analytics.error} subject="Portfolio analytics" />;
  }
  const summary = analytics.data;
  const t = summary.totals;
  return (
    <>
      <PageContext
        items={[
          `As of ${formatDate(summary.asOf)}`,
          `Pooled over ${plural(t.count, 'position')} visible to you`,
          'Active and realized',
          ...inBookCurrency(summary.exposures.currency !== undefined),
        ]}
      />
      <div ref={balanceTiles} className="pb-tiles" data-testid="performance-tiles">
        <StatTile label="Invested" value={formatMoneyM(t.invested)} hint="Contributions to date" />
        <StatTile label="Distributions" value={formatMoneyM(t.distributions)} />
        <StatTile
          label="NAV"
          value={formatMoneyM(t.nav)}
          {...pooledNavWords(salesInNav(summary))}
        />
        <StatTile label="DPI" value={formatMoic(t.dpi)} hint="Distributions / invested" />
        <StatTile label="RVPI" value={formatMoic(t.rvpi)} hint="NAV / invested" />
        <StatTile label="TVPI" value={formatMoic(t.tvpi)} hint="Total value / invested" />
        <StatTile label="Gross MOIC" value={formatMoic(t.grossMoic)} />
        <StatTile
          label="Gross IRR"
          value={irrDisplay(t)}
          hint={irrFlagHint(t.irrFlag) ?? POOLED_IRR_BASIS}
        />
      </div>
      <CoverageNote metrics={t} />
      <NavTrendCard points={summary.navSeries} testId="performance-nav-series" />
      <CashFlowsCard summary={summary} />
      <TopPositionsCard summary={summary} />
    </>
  );
}
