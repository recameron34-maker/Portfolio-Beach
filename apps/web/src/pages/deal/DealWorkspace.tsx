import type { ReactNode } from 'react';
import { Outlet, useParams } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import type { FundCommitmentRow, InvestmentDetail } from '@pb/contracts';
import { ApiError } from '../../api/client.js';
import { DEAL_TABS, SECURITIES_TAB } from '../../app/nav.js';
import { commitmentsQuery, investmentQuery, meQuery } from '../../app/queries.js';
import { TablesOf } from '../../components/DownloadTable.js';
import { InvestmentLogo } from '../../components/RecordLogo.js';
import {
  Badge,
  ErrorState,
  PageHeader,
  PageSkeleton,
  StatTile,
  TabNav,
} from '../../components/ui.js';
import { AmountsCurrency, useAmounts } from '../../lib/amounts.js';
import { BOOK_CURRENCY } from '../../lib/currency-words.js';
import {
  formatDate,
  formatMoic,
  formatMonthYear,
  formatPct,
  irrDisplay,
  labelOf,
} from '../../lib/format.js';
import { irrFlagHint, isFundPosition } from '../../lib/labels.js';
import { useActionLog } from '../../lib/workflow.js';
import { InvestmentActions } from '../book/InvestmentActions.js';
import { RecordResult } from '../book/RecordButton.js';
import { openBasis } from '../../lib/stated-words.js';
import {
  entryDay,
  irrBasis,
  NO_COMMITMENT_DATE,
  NO_INVESTMENT_DATE,
  noMoicReason,
  openReasons,
  paidInBasis,
  PAYMENTS_MISSING,
  saleBasis,
  valueBasis,
} from '../../lib/value-words.js';
import { isOverCalled } from '../capital/notices.js';
import { canReadClasses, holdsClasses } from '../securities/api.js';
import { amountBeside, ratioBeside } from './beside.js';
import { RatesLine } from './InBookCurrency.js';
import './deal.css';
import { balanceTiles } from '../../lib/tiles.js';

/**
 * The workspace header (docs/06 section 2): the trail (Portfolio, then the position's vehicle),
 * the company with its investment number and its state beside the title, and one meta line with
 * the deal type, the investment date and the as-of date. Every tab shares it, and with it what
 * those who keep the records may change or add.
 */
function DealBanner({
  detail: d,
  actions,
}: {
  detail: InvestmentDetail;
  actions: ReactNode;
}): ReactNode {
  const bought = entryDay(d);
  // Of a position with neither a value nor a quarter of its company, the header names no day.
  const day =
    d.navDate !== null
      ? `Last valued ${formatDate(d.navDate)}`
      : d.latestPeriodEnd !== null
        ? `As of ${formatDate(d.latestPeriodEnd)}`
        : null;
  return (
    <PageHeader
      testId="detail-banner"
      crumbs={[
        { label: 'Portfolio', to: '/portfolio' },
        { label: d.vehicleName, to: `/portfolio/vehicles/${d.vehicleId}` },
      ]}
      title={d.companyName}
      titleAside={
        <>
          <InvestmentLogo investment={d} place="head" />
          <span className="pb-deal-number">{d.investmentNumber}</span>
          {d.isActive ? <Badge tone="brand">Active</Badge> : <Badge tone="neutral">Realized</Badge>}
        </>
      }
      meta={
        <span className="pb-meta-list">
          <span>{labelOf(d.dealType)}</span>
          <span>
            {bought === null ? NO_INVESTMENT_DATE : `Investment date ${formatMonthYear(bought)}`}
          </span>
          {day === null ? null : <span>{day}</span>}
          {d.currency === undefined ? null : <span>{`Kept in ${d.currency}`}</span>}
        </span>
      }
      actions={actions}
    />
  );
}

/**
 * The commitment of a fund position as the workspace holds it: its row in the position's currency,
 * with the one of the list where that is another, or why there is none.
 */
type FundCommitment =
  { row: FundCommitmentRow; inBook?: FundCommitmentRow | undefined } | { missing: string };

/** Why Called and Unfunded are empty on a commitment that has its row: nothing is approved yet. */
const NO_FLOWS_YET = 'No approved cash flows on this commitment yet';

/**
 * Stat tiles every tab shares. Equity: invested capital, current NAV, gross MOIC and gross IRR.
 * A direct loan (docs/06 section 2): funded, par, fair value, current yield and gross IRR. A fund
 * commitment's position: committed, called and unfunded, each the figure of its commitment's own
 * row, and the NAV its Locked mark and the cash since give. A figure the row cannot give shows the
 * placeholder with the reason, never a zero, and an unfunded figure below zero carries the
 * over-called word, as on the Commitments board. A position that is kept in another currency than
 * the book's shows its own figures first, and the book's beside each (docs/08 rule 19.2).
 */
function DealTiles({
  detail: d,
  commitment,
}: {
  detail: InvestmentDetail;
  commitment: FundCommitment | null;
}): ReactNode {
  const { money, words: inIts } = useAmounts();
  const book = d.inBookCurrency;
  const latest = d.credit?.latest ?? null;
  // A sold position is worth what is still owed (docs/08 section 2): its hint says what that is,
  // or what to add where the sale's money is missing.
  const navHint = inIts(d.isActive ? valueBasis(d.reported) : saleBasis(d));
  if (commitment !== null) {
    const { row = null, inBook } = 'row' in commitment ? commitment : {};
    const hint = (words: string): string => ('missing' in commitment ? commitment.missing : words);
    // The totals of a statement, or payments that are missing, say so in place of the words that
    // describe a figure worked out from every payment. A figure of the flows is empty until a cash
    // flow is approved: the tile says that too, in place of the words for a figure that is there.
    const basis = row === null ? null : paidInBasis(row, [row.called, row.distributed]);
    const ofFlows = (figure: string | null, words: string): string =>
      hint(figure === null ? (basis ?? NO_FLOWS_YET) : words);
    const overCalled = row !== null && isOverCalled(row);
    // What may still be called is a statement's own word, or worked out from what was called.
    const open = row?.unfunded ?? null;
    const statedOpen = row === null ? null : openBasis(row, d.statements);
    const openWords =
      statedOpen === null
        ? 'Committed less called, plus recallable'
        : row?.called === null
          ? `${statedOpen}. ${PAYMENTS_MISSING}`
          : statedOpen;
    return (
      <div ref={balanceTiles} className="pb-tiles pb-deal-tiles" data-testid="deal-tiles">
        <StatTile
          label="Committed"
          value={money(row?.amount)}
          figure={amountBeside(inBook?.amount)}
          hint={hint(
            row?.commitmentDateKnown === false
              ? NO_COMMITMENT_DATE
              : `Commitment of ${formatDate(row?.commitmentDate ?? null)}`,
          )}
        />
        <StatTile
          label="Called"
          value={money(row?.called)}
          figure={amountBeside(inBook?.called)}
          hint={ofFlows(row?.called ?? null, basis ?? 'Contributions to date')}
        />
        <StatTile
          label="Unfunded"
          value={money(open)}
          figure={amountBeside(inBook?.unfunded)}
          hint={
            overCalled
              ? 'Over-called: called beyond the commitment amount'
              : ofFlows(open, openWords)
          }
          tone={overCalled ? 'watch' : undefined}
        />
        <StatTile
          label="NAV"
          value={money(d.nav)}
          figure={amountBeside(book?.nav)}
          hint={navHint}
        />
      </div>
    );
  }
  const unpaid = openReasons(d).invested;
  const paid = paidInBasis(d, [d.invested, d.distributions]) ?? unpaid;
  const irr = (
    <StatTile
      label="Gross IRR"
      value={irrDisplay(d)}
      figure={ratioBeside(book === undefined ? undefined : irrDisplay(book))}
      hint={irrFlagHint(d.irrFlag) ?? irrBasis(d.reported)}
    />
  );
  if (d.credit !== null) {
    const quarter = latest === null ? undefined : `As of ${formatDate(latest.periodEnd)}`;
    return (
      <div ref={balanceTiles} className="pb-tiles pb-deal-tiles" data-testid="deal-tiles">
        <StatTile
          label="Funded"
          value={money(d.invested)}
          figure={amountBeside(book?.invested)}
          hint={paid ?? 'Contributions to date'}
        />
        <StatTile label="Par" value={money(latest?.parValue)} hint={quarter} />
        <StatTile
          label="Fair value"
          value={money(d.nav)}
          figure={amountBeside(book?.nav)}
          hint={navHint}
        />
        <StatTile
          label="Current yield"
          value={formatPct(latest?.currentYield ?? null, 2)}
          hint={quarter}
        />
        {irr}
      </div>
    );
  }
  return (
    <div ref={balanceTiles} className="pb-tiles pb-deal-tiles" data-testid="deal-tiles">
      <StatTile
        label="Invested capital"
        value={money(d.invested)}
        figure={amountBeside(book?.invested)}
        hint={paid}
      />
      <StatTile
        label="Current NAV"
        value={money(d.nav)}
        figure={amountBeside(book?.nav)}
        hint={navHint}
      />
      <StatTile
        label="Gross MOIC"
        value={formatMoic(d.grossMoic)}
        figure={ratioBeside(formatMoic(book?.grossMoic))}
        hint={noMoicReason(d) ?? unpaid}
      />
      {irr}
    </div>
  );
}

/**
 * The deal workspace (docs/06 section 2): loads the position once, shows the header and the
 * figures every tab shares, then the tab bar, which stays in view under the top bar while the tab
 * scrolls, and the active tab. The tabs read the same cached query.
 */
export function DealWorkspace(): ReactNode {
  const { id } = useParams({ from: '/app/portfolio/$id' });
  // Keyed by the position: a background refetch keeps the data on its own, and holding the
  // previous key's data would show one position's figures under another position's address.
  const q = useQuery(investmentQuery(id));
  // A fund commitment's position shows its commitment's figures, so the list of commitments is
  // read for it and for no other position, and not for a fund position no commitment is linked
  // to. A failed read is not tried again while the page waits: the tiles say the figures could
  // not load and the rest of the workspace stands.
  const isFund = q.data !== undefined && isFundPosition(q.data);
  const commitments = useQuery({
    ...commitmentsQuery,
    enabled: isFund && q.data.commitmentId !== null,
    retry: false,
  });
  const me = useQuery(meQuery);
  const log = useActionLog();
  if (q.isPending || commitments.isLoading) return <PageSkeleton tiles={4} rows={6} />;
  // A 404 or 403 hides the position even when a refetch fails over cached data: after an
  // identity change the cache may still hold what the previous user was allowed to see.
  if (q.error instanceof ApiError && (q.error.status === 404 || q.error.status === 403))
    return (
      <ErrorState
        title="Position not found or not visible to you"
        detail="Investment not found in the positions you are entitled to see. The link may be out of date, or the position may sit behind an information wall you are not on."
      />
    );
  if (q.isLoadingError)
    return <ErrorState title="Could not load this position" detail={q.error.message} />;
  const d = q.data;
  const listed = commitments.data?.items.find((c) => c.id === d.commitmentId);
  // A fund position in another currency brings its commitment along in that one; the list has it
  // in the book's, as it has every other.
  const row = d.commitment ?? listed;
  // Whoever reads a position may read the commitment linked to it, so a row that is not there is
  // never a matter of access: no commitment is linked, the list failed, or the row is not on it.
  const commitment: FundCommitment | null = !isFund
    ? null
    : d.commitmentId === null
      ? { missing: 'No commitment is linked to this position' }
      : row !== undefined
        ? { row, inBook: d.commitment === undefined ? undefined : listed }
        : commitments.isError
          ? { missing: 'Commitments could not load' }
          : { missing: 'Its commitment is not on the commitments list' };
  // A fund commitment and a loan hold no shares of a company, and not every role sees them.
  const hasClasses = holdsClasses(d) && canReadClasses(me.data?.roles ?? []);
  return (
    <AmountsCurrency value={d.currency ?? BOOK_CURRENCY}>
      <DealBanner detail={d} actions={<InvestmentActions detail={d} onSaid={log.record} />} />
      <RecordResult log={log} />
      <DealTiles detail={d} commitment={commitment} />
      <RatesLine detail={d} commitment={listed} />
      <TabNav
        label="Deal workspace"
        className="pb-deal-tabs"
        items={DEAL_TABS.filter((t) => t.path !== SECURITIES_TAB || hasClasses).map((t) => ({
          to: `/portfolio/${id}${t.path}`,
          label: t.label,
          exact: t.path === '',
        }))}
      />
      <TablesOf id={d.id} name={`${d.investmentNumber} ${d.companyName}`}>
        <Outlet />
      </TablesOf>
    </AmountsCurrency>
  );
}
