import type { ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import type { InvestmentPage, InvestmentPerformance, InvestmentSummary } from '@pb/contracts';
import {
  investmentPerformanceQuery,
  investmentsPage,
  investmentsQuery,
} from '../../app/queries.js';
import { TablesOf } from '../../components/DownloadTable.js';
import { LineChart } from '../../components/charts/index.js';
import { UnavailableState } from '../../components/UnavailableState.js';
import { TableWrap } from '../../components/TableWrap.js';
import {
  Badge,
  Card,
  EmptyState,
  KeyValueTable,
  NumCell,
  PageContext,
  PageSkeleton,
  ReasonCell,
  RowsSkeleton,
  SectionHeader,
  StatTile,
  Subhead,
} from '../../components/ui.js';
import { AmountsCurrency, useAmounts } from '../../lib/amounts.js';
import { anyConverted, BOOK_CURRENCY, inBookCurrency, keptIn } from '../../lib/currency-words.js';
import {
  formatDate,
  formatMoic,
  formatMoneyM,
  formatMonthYearShort,
  formatMultiple,
  formatPct,
  irrDisplay,
  labelOf,
  plural,
} from '../../lib/format.js';
import { creditStatusTone } from '../../lib/labels.js';
import { everyRow } from '../../lib/pages.js';
import { AMORTIZATION } from '../../lib/position-file.js';
import { tableFile } from '../../lib/table-file.js';
import { CREDIT_BOOK } from './analytics-files.js';
import { CREDIT_POSITIONS } from './constants.js';
import { balanceTiles } from '../../lib/tiles.js';
import { openReasons } from '../../lib/value-words.js';

type CreditBlock = NonNullable<InvestmentPerformance['credit']>;

function BookTable({ page }: { page: InvestmentPage }): ReactNode {
  return (
    <TableWrap
      label="Credit positions"
      file={tableFile(
        'credit_book',
        CREDIT_BOOK,
        () => everyRow([page], (cursor) => investmentsPage({ ...CREDIT_POSITIONS, cursor })),
        { asOf: page.asOf },
      )}
    >
      <table className="pb-table" aria-label="Credit positions">
        <thead>
          <tr>
            <th>Inv #</th>
            <th>Company</th>
            <th>Sponsor fund</th>
            <th>Vehicle</th>
            <th className="num">Funded</th>
            <th className="num">Fair value</th>
            <th className="num">Distributions</th>
            <th className="num">Gross MOIC</th>
            <th className="num">Gross IRR</th>
            <th>Status</th>
          </tr>
        </thead>
        <tbody>
          {page.items.map((i) => {
            const why = openReasons(i);
            return (
              <tr key={i.id}>
                <td>
                  <span className="pb-key">{i.investmentNumber}</span>
                </td>
                <td className="pb-col-text">
                  <Link to="/portfolio/$id" params={{ id: i.id }}>
                    {i.companyName}
                  </Link>
                  {i.converted === undefined ? null : (
                    <span className="pb-cell-sub">{keptIn(i.converted)}</span>
                  )}
                </td>
                <td className="pb-col-text">{i.sponsorFundName ?? i.sponsorName}</td>
                <td className="pb-col-text">{i.vehicleName}</td>
                <ReasonCell text={formatMoneyM(i.invested)} why={why.invested} />
                <ReasonCell text={formatMoneyM(i.nav)} why={why.nav} />
                <ReasonCell text={formatMoneyM(i.distributions)} why={why.distributions} />
                <ReasonCell text={formatMoic(i.grossMoic)} why={why.grossMoic} />
                <ReasonCell text={irrDisplay(i)} why={why.grossIrr} />
                <td>
                  {i.isActive ? (
                    <Badge tone="brand">Active</Badge>
                  ) : (
                    <Badge tone="neutral">Realized</Badge>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </TableWrap>
  );
}

function TermsTable({ credit }: { credit: CreditBlock }): ReactNode {
  const { money } = useAmounts();
  const t = credit.terms;
  return (
    <KeyValueTable
      label="Credit terms"
      rows={[
        { label: 'Facility', value: labelOf(t.facilityType) },
        { label: 'Seniority', value: `Rank ${t.seniorityRank}` },
        { label: 'Base rate', value: labelOf(t.baseRate) },
        { label: 'Spread', value: formatPct(t.spread, 2) },
        { label: 'Floor', value: formatPct(t.floor, 2) },
        {
          label: 'Coupon (cash / PIK)',
          value: `${formatPct(t.cashCoupon, 2)} / ${formatPct(t.pikCoupon, 2)}`,
        },
        { label: 'All-in coupon', value: formatPct(t.allInCoupon, 2) },
        { label: 'Yield to maturity', value: formatPct(t.yieldToMaturity, 2) },
        { label: 'OID', value: formatPct(t.oid, 2) },
        { label: 'Upfront fee', value: formatPct(t.upfrontFee, 2) },
        { label: 'Commitment', value: money(t.commitmentAmount) },
        { label: 'Effective', value: formatDate(t.effectiveDate) },
        {
          label: 'Maturity',
          value: (
            <>
              {formatDate(t.maturityDate)}
              {t.pastMaturity ? (
                <>
                  {' '}
                  <Badge tone="bad">Past maturity</Badge>
                </>
              ) : null}
            </>
          ),
        },
        { label: 'Payment frequency', value: labelOf(t.paymentFrequency) },
        {
          label: 'Call protection',
          value:
            t.callProtection.length === 0
              ? 'None recorded'
              : t.callProtection
                  .map((c) => `${formatPct(c.premium, 2)} until ${formatDate(c.until)}`)
                  .join('; '),
        },
        {
          label: 'Covenants',
          value:
            t.covenants.length === 0
              ? 'None recorded'
              : t.covenants
                  .map(
                    (c) =>
                      `${c.name} ${formatMultiple(c.level)} (${labelOf(c.test).toLowerCase()})`,
                  )
                  .join('; '),
        },
      ]}
    />
  );
}

function LatestQuarter({ credit }: { credit: CreditBlock }): ReactNode {
  const { money } = useAmounts();
  const latest = credit.quarters[credit.quarters.length - 1];
  if (latest === undefined) {
    return (
      <EmptyState
        title="No quarterly credit metrics"
        detail="Par, fair value, yield, coverage and leverage appear once a quarter is approved."
      />
    );
  }
  const period = `Latest quarter, ${formatDate(latest.periodEnd)}`;
  return (
    <>
      <div ref={balanceTiles} className="pb-tiles pb-credit-strip">
        <StatTile label="Par" value={money(latest.parValue)} hint={period} />
        <StatTile label="Fair value" value={money(latest.fairValue)} hint={period} />
        <StatTile label="Current yield" value={formatPct(latest.currentYield, 2)} />
        <StatTile label="Interest coverage" value={formatMultiple(latest.interestCoverage)} />
        <StatTile
          label="Leverage through tranche"
          value={formatMultiple(latest.leverageThroughTranche)}
        />
        <StatTile label="LTV" value={formatPct(latest.loanToValue)} />
      </div>
      {/* The two states of the latest quarter, on one line under its figures. */}
      <p className="pb-meta-list pb-credit-states">
        <span>
          <Badge tone={creditStatusTone(latest.covenantStatus)}>
            Covenants: {labelOf(latest.covenantStatus)}
          </Badge>
        </span>
        <span>
          <Badge tone={creditStatusTone(latest.paymentStatus)}>
            Payments: {labelOf(latest.paymentStatus)}
          </Badge>
        </span>
      </p>
    </>
  );
}

function ValueSeries({ credit, company }: { credit: CreditBlock; company: string }): ReactNode {
  const { money, label, named } = useAmounts();
  const quarters = credit.quarters;
  const last = quarters[quarters.length - 1];
  if (last === undefined) return null;
  const numberOf = (v: string | null): number | null => (v === null ? null : Number(v));
  return (
    <LineChart
      title="Fair value and par"
      subtitle={`Approved quarters${named}`}
      x={quarters.map((q) => formatMonthYearShort(q.periodEnd))}
      series={[
        { name: 'Fair value', values: quarters.map((q) => numberOf(q.fairValue)) },
        { name: 'Par', values: quarters.map((q) => numberOf(q.parValue)) },
      ]}
      kind="money"
      format={label}
      baselineZero={false}
      summary={`Fair value and par for ${company} over ${plural(quarters.length, 'quarter')}; the latest fair value is ${money(last.fairValue)} against par of ${money(last.parValue)}.`}
    />
  );
}

function AmortizationTable({ credit }: { credit: CreditBlock }): ReactNode {
  const { money } = useAmounts();
  const schedule = credit.terms.amortization;
  if (schedule.length === 0) {
    return <p className="pb-meta">No scheduled amortization on record.</p>;
  }
  return (
    <TableWrap
      label="Amortization schedule"
      file={tableFile('deal.amortization', AMORTIZATION, schedule)}
    >
      <table className="pb-table is-compact" aria-label="Amortization schedule">
        <thead>
          <tr>
            <th>Date</th>
            <th className="num">Amount</th>
          </tr>
        </thead>
        <tbody>
          {schedule.map((a, i) => (
            <tr key={`${a.date}-${i}`}>
              <td>{formatDate(a.date)}</td>
              <NumCell>{money(a.amount)}</NumCell>
            </tr>
          ))}
        </tbody>
      </table>
    </TableWrap>
  );
}

function CreditPositionCard({ item }: { item: InvestmentSummary }): ReactNode {
  const q = useQuery({
    ...investmentPerformanceQuery(item.id),
    placeholderData: keepPreviousData,
  });
  let body: ReactNode;
  if (q.isPending) {
    body = <RowsSkeleton rows={4} label={`Loading performance for ${item.companyName}`} />;
  } else if (q.isError) {
    body = <UnavailableState inline error={q.error} subject="The performance series" />;
  } else if (q.data.credit === null) {
    body = (
      <EmptyState
        title="No credit terms recorded"
        detail="This direct loan has no facility terms on record."
      />
    );
  } else {
    const credit = q.data.credit;
    body = (
      // A loan is described in the currency it is kept in; the book above is all in one.
      <AmountsCurrency value={item.converted?.from ?? BOOK_CURRENCY}>
        <TablesOf id={item.id} name={item.companyName}>
          <TermsTable credit={credit} />
          <LatestQuarter credit={credit} />
          <ValueSeries credit={credit} company={item.companyName} />
          <Subhead>Amortization schedule</Subhead>
          <AmortizationTable credit={credit} />
        </TablesOf>
      </AmountsCurrency>
    );
  }
  return (
    <Card testId={`credit-${item.investmentNumber}`}>
      <SectionHeader
        aside={
          <span className="pb-meta-list">
            <span>{item.vehicleName}</span>
            <span>{item.sponsorFundName ?? item.sponsorName}</span>
            <span>
              <Link to="/portfolio/$id" params={{ id: item.id }}>
                Open one-pager
              </Link>
            </span>
          </span>
        }
      >
        {/* The number leads, quiet; the company is the title. */}
        <span className="pb-credit-key">{item.investmentNumber}</span> {item.companyName}
      </SectionHeader>
      {body}
    </Card>
  );
}

export function CreditTab(): ReactNode {
  const q = useQuery({ ...investmentsQuery(CREDIT_POSITIONS), placeholderData: keepPreviousData });
  if (q.isPending) return <PageSkeleton rows={6} />;
  if (q.isError) return <UnavailableState error={q.error} subject="Credit positions" />;
  const items = q.data.items;
  return (
    <>
      <PageContext
        heading="Credit book"
        items={[
          `As of ${formatDate(q.data.asOf)}`,
          plural(items.length, 'position'),
          ...inBookCurrency(anyConverted(items)),
        ]}
      />
      <Card>
        {items.length === 0 ? (
          <EmptyState
            title="No direct loans"
            detail="A loan made directly to a borrower appears here with its terms and quarterly figures."
          />
        ) : (
          <BookTable page={q.data} />
        )}
        {q.data.nextCursor !== null ? (
          <p className="pb-meta">
            Showing the first {items.length} credit positions; the full list is on the Portfolio
            grid.
          </p>
        ) : null}
      </Card>
      {items.map((item) => (
        <CreditPositionCard key={item.id} item={item} />
      ))}
    </>
  );
}
