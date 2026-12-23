import type { ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import type { InvestmentDetail } from '@pb/contracts';
import {
  Badge,
  Card,
  EmptyState,
  KeyValueTable,
  NumCell,
  PageSkeleton,
  SectionHeader,
  TableWrap,
} from '../components/ui.js';
import {
  formatDate,
  formatMoneyM,
  formatMultiple,
  formatPct,
  labelOf,
  MISSING,
} from '../lib/format.js';
import { headOfficeText } from '../lib/head-office.js';
import { creditStatusTone, isFundPosition } from '../lib/labels.js';
import { humanizeState, valuationTone } from '../lib/states.js';
import { PositionGaps } from './book/PositionGaps.js';
import { AsStatedCard } from './deal/AsStatedCard.js';
import { PartsSoldCard } from './deal/PartsSoldCard.js';
import { CashFlowTable } from './deal/CashFlowTable.js';
import { useDealDetail } from './deal/data.js';
import { heldAs } from './securities/words.js';
import { RecordComments } from './work/Comments.js';

function OperatingTable({ detail }: { detail: InvestmentDetail }): ReactNode {
  const o = detail.operating;
  if (o === null) return <p>No approved quarterly financials for this position.</p>;
  // The prior year is the same fiscal quarter a year earlier, exactly, or nothing (docs/08 section 5).
  const p = o.priorYear;
  const rows: [string, string, string, string][] = [
    [
      'Revenue (LTM)',
      formatMoneyM(o.revenueLtm),
      formatMoneyM(p?.revenueLtm),
      formatPct(o.revenueYoy),
    ],
    ['EBITDA (LTM)', formatMoneyM(o.ebitdaLtm), formatMoneyM(p?.ebitdaLtm), formatPct(o.ebitdaYoy)],
    ['EBITDA margin', formatPct(o.ebitdaMargin), formatPct(p?.ebitdaMargin), MISSING],
    ['Enterprise value', formatMoneyM(o.ev), formatMoneyM(p?.ev), MISSING],
    ['EV / EBITDA', formatMultiple(o.evToEbitda), formatMultiple(p?.evToEbitda), MISSING],
    [
      'Net debt / EBITDA',
      formatMultiple(o.netDebtToEbitda),
      formatMultiple(p?.netDebtToEbitda),
      MISSING,
    ],
  ];
  return (
    <>
      <TableWrap label="Financial performance">
        <table className="pb-table pb-table-short" aria-label="Financial performance">
          <thead>
            <tr>
              <th>Metric</th>
              <th className="num">LTM / Current ({formatDate(o.periodEnd)})</th>
              <th className="num">
                Prior year ({p === null ? 'not on record' : formatDate(p.periodEnd)})
              </th>
              <th className="num">YoY</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(([metric, current, prior, yoy]) => (
              <tr key={metric}>
                <td className="pb-nowrap">{metric}</td>
                <NumCell>{current}</NumCell>
                <NumCell>{prior}</NumCell>
                <NumCell>{yoy}</NumCell>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      {p === null ? (
        <p className="pb-meta">
          Year on year growth is not calculable: the same quarter a year earlier is not on record.
        </p>
      ) : null}
    </>
  );
}

function CreditTerms({ detail }: { detail: InvestmentDetail }): ReactNode {
  const c = detail.credit;
  if (c === null) return null;
  const l = c.latest;
  return (
    <Card>
      <SectionHeader>Credit terms</SectionHeader>
      <KeyValueTable
        label="Credit terms"
        rows={[
          { label: 'Facility', value: labelOf(c.facilityType) },
          { label: 'Base rate', value: labelOf(c.baseRate) },
          { label: 'Spread', value: formatPct(c.spread, 2) },
          {
            label: 'Cash / PIK coupon',
            value: `${formatPct(c.cashCoupon, 2)} / ${formatPct(c.pikCoupon, 2)}`,
          },
          { label: 'Maturity', value: formatDate(c.maturityDate) },
          { label: 'Current yield', value: formatPct(l?.currentYield ?? null, 2) },
          { label: 'Interest coverage', value: formatMultiple(l?.interestCoverage ?? null) },
          {
            label: 'Leverage through tranche',
            value: formatMultiple(l?.leverageThroughTranche ?? null),
          },
          { label: 'LTV', value: formatPct(l?.loanToValue ?? null) },
          {
            label: 'Covenant / payment status',
            value: (
              <>
                <Badge tone={creditStatusTone(l?.covenantStatus ?? null)}>
                  {labelOf(l?.covenantStatus ?? null)}
                </Badge>{' '}
                <Badge tone={creditStatusTone(l?.paymentStatus ?? null)}>
                  {labelOf(l?.paymentStatus ?? null)}
                </Badge>
              </>
            ),
          },
        ]}
      />
    </Card>
  );
}

/**
 * Overview tab: the one-pager body (docs/06 section 2). The banner and the stat tiles sit in
 * DealWorkspace so every tab shares them; the workspace also owns the loading and not-found states
 * and renders this tab only once the position has loaded.
 *
 * A fund commitment's position is our account in a fund, not a holding in one company: its details
 * name the fund, its manager and its strategy, and it has no company section (no sector, no
 * country, no operating figures) and no loan terms. Its marks and cash flows read as for any
 * position.
 */
export function InvestmentDetailPage(): ReactNode {
  const q = useDealDetail();
  if (q.data === undefined) return q.isPending ? <PageSkeleton rows={6} /> : null;
  const d = q.data;
  const isCredit = d.credit !== null;
  const isFund = isFundPosition(d);
  return (
    <>
      <Card>
        <SectionHeader>Deal details</SectionHeader>
        {/* The state is in the header on every tab, and a realized position's exit date in the
            NAV figure's hint, so the details do not repeat them. */}
        <KeyValueTable
          label="Deal details"
          rows={
            isFund
              ? [
                  { label: 'Fund', value: d.sponsorFundName ?? MISSING },
                  { label: 'Manager', value: d.sponsorName },
                  { label: 'Strategy', value: labelOf(d.fundStrategy) },
                  { label: 'Investment number', value: d.investmentNumber },
                ]
              : [
                  {
                    label: 'Company',
                    // Whoever else holds it, its quarters and its documents are on its own page.
                    value:
                      d.companyId === null ? (
                        d.companyName
                      ) : (
                        <Link to="/portfolio/companies/$id" params={{ id: d.companyId }}>
                          {d.companyName}
                        </Link>
                      ),
                  },
                  { label: 'Sponsor', value: d.sponsorName },
                  { label: 'Sponsor fund', value: d.sponsorFundName ?? MISSING },
                  { label: 'Sector', value: labelOf(d.sector) },
                  { label: 'Geography', value: labelOf(d.geography) },
                  {
                    label: 'Head office',
                    value: d.hq === null ? MISSING : headOfficeText(d.hq),
                  },
                  { label: 'Investment number', value: d.investmentNumber },
                  // The classes of the company, for the roles that read them; a loan has none.
                  ...(d.heldAs === null
                    ? []
                    : [
                        {
                          label: 'Held as',
                          value: (
                            <Link to="/portfolio/$id/securities" params={{ id: d.id }}>
                              {heldAs(d.heldAs)}
                            </Link>
                          ),
                        },
                      ]),
                ]
          }
        />
      </Card>
      <PositionGaps key={d.id} investmentId={d.id} />
      {isFund ? null : isCredit ? (
        <CreditTerms detail={d} />
      ) : (
        <Card>
          <SectionHeader>Financial performance</SectionHeader>
          <OperatingTable detail={d} />
        </Card>
      )}
      <AsStatedCard statements={d.statements} />
      <PartsSoldCard detail={d} />
      <Card>
        <SectionHeader aside={d.valuations.length > 8 ? 'latest 8' : undefined}>
          Valuations
        </SectionHeader>
        {d.valuations.length === 0 ? (
          <EmptyState
            title="No valuation on record"
            detail="Versions appear here once operations prepare a valuation for this position."
          />
        ) : (
          <TableWrap label="Valuations">
            <table className="pb-table" aria-label="Valuations">
              <thead>
                <tr>
                  <th>Period end</th>
                  <th>Version</th>
                  <th>State</th>
                  <th>Method</th>
                  <th className="num">Fair value</th>
                </tr>
              </thead>
              <tbody>
                {[...d.valuations]
                  .reverse()
                  .slice(0, 8)
                  .map((v) => (
                    <tr key={`${v.periodEnd}-${v.version}`}>
                      <td className="pb-nowrap">{formatDate(v.periodEnd)}</td>
                      <td>{v.version}</td>
                      <td>
                        <Badge tone={valuationTone(v.state)}>{humanizeState(v.state)}</Badge>
                      </td>
                      <td>{labelOf(v.method)}</td>
                      <NumCell>{formatMoneyM(v.fairValue)}</NumCell>
                    </tr>
                  ))}
              </tbody>
            </table>
          </TableWrap>
        )}
      </Card>
      <Card>
        <SectionHeader
          actions={
            d.cashFlows.length === 0 ? undefined : (
              <Link to="/capital-activity/cash-flows" search={{ investment: d.id }}>
                Where each came from
              </Link>
            )
          }
        >
          Cash flows
        </SectionHeader>
        <CashFlowTable flows={d.cashFlows} />
      </Card>
      <RecordComments about={{ entity: 'core.investment', id: d.id }} />
    </>
  );
}
