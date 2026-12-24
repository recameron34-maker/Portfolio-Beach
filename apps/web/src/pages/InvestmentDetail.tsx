import type { ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import type { InvestmentDetail } from '@pb/contracts';
import { TableWrap } from '../components/TableWrap.js';
import {
  Badge,
  Card,
  EmptyState,
  KeyValueTable,
  NumCell,
  PageSkeleton,
  SectionHeader,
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
import { as, tableFile } from '../lib/table-file.js';
import { PositionGaps } from './book/PositionGaps.js';
import { AsStatedCard } from './deal/AsStatedCard.js';
import { PartsSoldCard } from './deal/PartsSoldCard.js';
import { CashFlowTable } from './deal/CashFlowTable.js';
import { useDealDetail, versionsNewestFirst } from './deal/data.js';
import { recordedVersionsFile } from './deal/versions-file.js';
import { heldAs } from './securities/words.js';
import { RecordComments } from './work/Comments.js';

const SHOWN = { money: formatMoneyM, percent: formatPct, multiple: formatMultiple };
type Figure = string | null | undefined;
type OperatingLine = readonly [
  metric: string,
  kind: keyof typeof SHOWN,
  current: Figure,
  prior: Figure,
  yoy: Figure,
];

function OperatingTable({ detail }: { detail: InvestmentDetail }): ReactNode {
  const o = detail.operating;
  if (o === null) return <p>No approved quarterly financials for this position.</p>;
  // The prior year is the same fiscal quarter a year earlier, exactly, or nothing (docs/08 section 5).
  const p = o.priorYear;
  const rows: OperatingLine[] = [
    ['Revenue (LTM)', 'money', o.revenueLtm, p?.revenueLtm, o.revenueYoy],
    ['EBITDA (LTM)', 'money', o.ebitdaLtm, p?.ebitdaLtm, o.ebitdaYoy],
    ['EBITDA margin', 'percent', o.ebitdaMargin, p?.ebitdaMargin, null],
    ['Enterprise value', 'money', o.ev, p?.ev, null],
    ['EV / EBITDA', 'multiple', o.evToEbitda, p?.evToEbitda, null],
    ['Net debt / EBITDA', 'multiple', o.netDebtToEbitda, p?.netDebtToEbitda, null],
  ];
  const nowHead = `LTM / Current (${formatDate(o.periodEnd)})`;
  const priorHead = `Prior year (${p === null ? 'not on record' : formatDate(p.periodEnd)})`;
  return (
    <>
      <TableWrap
        label="Financial performance"
        file={tableFile<OperatingLine>(
          'deal.performance',
          [
            ['Metric', 'text', ([metric]) => metric],
            [nowHead, 'money', ([, kind, current]) => as(kind, current)],
            [priorHead, 'money', ([, kind, , prior]) => as(kind, prior)],
            ['YoY', 'percent', ([, , , , yoy]) => yoy],
          ],
          rows,
          { asOf: o.periodEnd },
        )}
      >
        <table className="pb-table pb-table-short" aria-label="Financial performance">
          <thead>
            <tr>
              <th>Metric</th>
              <th className="num">{nowHead}</th>
              <th className="num">{priorHead}</th>
              <th className="num">YoY</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(([metric, kind, current, prior, yoy]) => (
              <tr key={metric}>
                <td className="pb-nowrap">{metric}</td>
                <NumCell>{SHOWN[kind](current)}</NumCell>
                <NumCell>{SHOWN[kind](prior)}</NumCell>
                <NumCell>{formatPct(yoy)}</NumCell>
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
  const versions = versionsNewestFirst(d.valuations);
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
        <SectionHeader aside={versions.length > 8 ? 'latest 8' : undefined}>
          Valuations
        </SectionHeader>
        {versions.length === 0 ? (
          <EmptyState
            title="No valuation on record"
            detail="Versions appear here once operations prepare a valuation for this position."
          />
        ) : (
          <TableWrap label="Valuations" file={recordedVersionsFile(versions)}>
            <table className="pb-table" aria-label="Valuations">
              <thead>
                <tr>
                  <th>Period</th>
                  <th>Version</th>
                  <th>State</th>
                  <th>Method</th>
                  <th className="num">Fair value</th>
                </tr>
              </thead>
              <tbody>
                {versions.slice(0, 8).map((v) => (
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
              <Link to="/capital-activity/cash-flows" search={{ investment: d.id } as never}>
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
