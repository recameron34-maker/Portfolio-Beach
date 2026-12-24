import type { ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import type { InvestmentDetail, SponsorDetail } from '@pb/contracts';
import { sponsorQuery } from '../../app/queries.js';
import { CoverageNote } from '../../components/CoverageNote.js';
import { UnavailableState } from '../../components/UnavailableState.js';
import { TableWrap } from '../../components/TableWrap.js';
import {
  Badge,
  Card,
  EmptyState,
  NumCell,
  PageSkeleton,
  ReasonCell,
  SectionHeader,
  StatTile,
} from '../../components/ui.js';
import { AmountsCurrency } from '../../lib/amounts.js';
import { BOOK_CURRENCY } from '../../lib/currency-words.js';
import { formatMoic, formatMoneyM, labelOf, MISSING, plural } from '../../lib/format.js';
import { statusWord } from '../../lib/position-file.js';
import { tableFile } from '../../lib/table-file.js';
import type { FileColumn } from '../../lib/table-file.js';
import { SponsorRelationships } from '../sponsors/Relationships.js';
import { useDealDetail } from './data.js';
import './deal.css';
import { balanceTiles } from '../../lib/tiles.js';
import { pooledNavWords, salesAmong } from '../../lib/value-words.js';
import { fundSizeLabel, fundWaits, ourCommitment } from '../sponsors/sponsor-ui.js';

type SponsorFund = SponsorDetail['funds'][number];

function SponsorCard({ sponsor: s }: { sponsor: SponsorDetail }): ReactNode {
  return (
    <Card testId="deal-sponsor">
      <SectionHeader aside={`${s.fundCount} ${s.fundCount === 1 ? 'fund' : 'funds'} on record`}>
        Sponsor
      </SectionHeader>
      <p className="pb-deal-sponsor-name">
        <Link to="/sponsors/$id" params={{ id: s.id }}>
          {s.name}
        </Link>
        <Badge plain>{`${labelOf(s.tier)} tier`}</Badge>
      </p>
      <p className="pb-meta-list">
        <span>Headquarters {labelOf(s.hqGeography)}</span>
        <span>
          {s.activeInvestments} active {s.activeInvestments === 1 ? 'position' : 'positions'} with
          us
        </span>
      </p>
      {s.description !== null ? (
        <p className="pb-deal-sponsor-description">{s.description}</p>
      ) : (
        <p className="pb-meta pb-deal-note">No description on record.</p>
      )}
    </Card>
  );
}

function MetricsCard({ sponsor: s }: { sponsor: SponsorDetail }): ReactNode {
  const m = s.metrics;
  return (
    <Card testId="deal-sponsor-metrics">
      <SectionHeader aside="Pooled over the positions you can see">
        Across our positions with this sponsor
      </SectionHeader>
      <div ref={balanceTiles} className="pb-tiles pb-deal-tiles">
        <StatTile label="Positions" value={String(m.count)} hint="Active and realized" />
        <StatTile label="Invested" value={formatMoneyM(m.invested)} hint="Contributions to date" />
        <StatTile
          label="NAV"
          value={formatMoneyM(m.nav)}
          {...pooledNavWords(salesAmong(s.positions))}
        />
        <StatTile
          label="Gross MOIC"
          value={formatMoic(m.grossMoic)}
          hint="(Distributions + NAV) / invested"
        />
      </div>
      <CoverageNote metrics={m} irr={false} />
    </Card>
  );
}

/** Final size when the fund has closed; otherwise the target, marked as such. In the fund's own currency. */
function SizeCell({ fund }: { fund: SponsorFund }): ReactNode {
  if (fund.sizeFinal !== null)
    return <NumCell>{fundSizeLabel(fund.sizeFinal, fund.currency)}</NumCell>;
  if (fund.sizeTarget === null) return <NumCell>{MISSING}</NumCell>;
  return (
    <td className="num">
      {fundSizeLabel(fund.sizeTarget, fund.currency)} <span className="pb-meta">target</span>
    </td>
  );
}

const fundColumns = (funds: readonly SponsorFund[]): readonly FileColumn<SponsorFund>[] => [
  ['Name', 'text', (f) => f.name],
  ['Vintage', 'year', (f) => f.vintage],
  ['Strategy', 'text', (f) => labelOf(f.strategy)],
  ['Fund currency', 'text', (f) => f.currency],
  ['Size', 'money', (f) => f.sizeFinal ?? f.sizeTarget],
  // The target of a fund that has not closed is no size it has.
  ['Size is', 'text', (f) => (f.sizeFinal !== null ? 'final' : f.sizeTarget && 'target')],
  ['Our positions', 'count', (f) => f.ourPositions],
  ourCommitment(funds),
];
const OTHER_POSITIONS: readonly FileColumn<SponsorDetail['positions'][number]>[] = [
  ['Company', 'text', (p) => p.companyName],
  ['Status', 'text', (p) => statusWord(p.isActive)],
  ['Vehicle', 'text', (p) => p.vehicleName],
  ['Deal type', 'text', (p) => labelOf(p.dealType)],
];

function FundsCard({
  sponsor: s,
  detail,
}: {
  sponsor: SponsorDetail;
  detail: InvestmentDetail;
}): ReactNode {
  return (
    <Card testId="deal-sponsor-funds">
      <SectionHeader aside="Our positions and commitments per fund">Funds</SectionHeader>
      {s.funds.length === 0 ? (
        <EmptyState
          title="No funds on record"
          detail="The sponsor's funds appear here with their vintage, strategy and size."
        />
      ) : (
        <TableWrap
          label="Sponsor funds"
          file={tableFile('deal.sponsor_funds', fundColumns(s.funds), s.funds)}
        >
          <table className="pb-table" aria-label="Sponsor funds">
            <thead>
              <tr>
                <th>Name</th>
                <th className="num">Vintage</th>
                <th>Strategy</th>
                <th className="num">Size</th>
                <th className="num">Our positions</th>
                <th className="num">Our commitment</th>
              </tr>
            </thead>
            <tbody>
              {s.funds.map((f) => (
                <tr key={f.id}>
                  <td>
                    <span className="pb-deal-period">
                      {f.name}
                      {f.id === detail.sponsorFundId ? (
                        <Badge tone="brand">This position</Badge>
                      ) : null}
                    </span>
                  </td>
                  <NumCell>{f.vintage === null ? MISSING : String(f.vintage)}</NumCell>
                  <td>{labelOf(f.strategy)}</td>
                  <SizeCell fund={f} />
                  <NumCell>{String(f.ourPositions)}</NumCell>
                  <ReasonCell text={formatMoneyM(f.ourCommitment)} why={fundWaits(s, f)} />
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      )}
    </Card>
  );
}

function OtherPositionsCard({
  sponsor: s,
  detail,
}: {
  sponsor: SponsorDetail;
  detail: InvestmentDetail;
}): ReactNode {
  const others = s.positions.filter((p) => p.id !== detail.id);
  return (
    <Card testId="deal-sponsor-positions">
      <SectionHeader aside={others.length > 0 ? plural(others.length, 'position') : undefined}>
        Other positions with this sponsor
      </SectionHeader>
      {others.length === 0 ? (
        <EmptyState
          title="No other positions with this sponsor"
          detail="This is the only position with this sponsor that you can see."
        />
      ) : (
        <TableWrap
          label="Other positions with this sponsor"
          file={tableFile('deal.sponsor_positions', OTHER_POSITIONS, others)}
        >
          <table className="pb-table" aria-label="Other positions with this sponsor">
            <thead>
              <tr>
                <th>Company</th>
                <th>Vehicle</th>
                <th>Deal type</th>
              </tr>
            </thead>
            <tbody>
              {others.map((p) => (
                <tr key={p.id}>
                  <td>
                    <span className="pb-deal-period">
                      <Link to="/portfolio/$id" params={{ id: p.id }}>
                        {p.companyName}
                      </Link>
                      {p.isActive ? null : <Badge tone="neutral">Realized</Badge>}
                    </span>
                  </td>
                  <td>{p.vehicleName}</td>
                  <td>{labelOf(p.dealType)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      )}
    </Card>
  );
}

/**
 * Sponsor and contacts tab (docs/04 M6, Sponsor 360 in brief): who the sponsor is, how our
 * positions with them have done, their contacts and the latest interactions with them in brief,
 * their funds, and the other positions we hold with them.
 */
export function SponsorTab(): ReactNode {
  const detail = useDealDetail();
  const d = detail.data;
  const q = useQuery({ ...sponsorQuery(d?.sponsorId ?? ''), enabled: d !== undefined });
  if (d === undefined) return detail.isPending ? <PageSkeleton tiles={4} rows={4} /> : null;
  if (q.isPending) return <PageSkeleton tiles={4} rows={4} />;
  if (q.isLoadingError) {
    return (
      <UnavailableState
        card
        error={q.error}
        subject="The sponsor"
        errorTitle="The sponsor could not load"
        testId="deal-sponsor-unavailable"
      />
    );
  }
  const s = q.data;
  return (
    // Everything we hold with a manager, whatever the currency of this position.
    <AmountsCurrency value={BOOK_CURRENCY}>
      <SponsorCard sponsor={s} />
      <MetricsCard sponsor={s} />
      <SponsorRelationships sponsor={s} brief />
      <FundsCard sponsor={s} detail={d} />
      <OtherPositionsCard sponsor={s} detail={d} />
    </AmountsCurrency>
  );
}
