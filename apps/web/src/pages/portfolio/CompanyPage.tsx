import type { ReactNode } from 'react';
import { Link, useParams } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import type { CompanyDetail, CompanyFund, CompanyQuarter } from '@pb/contracts';
import { ApiError } from '../../api/client.js';
import { companyQuery } from '../../app/queries.js';
import { CoverageNote } from '../../components/CoverageNote.js';
import { TablesOf } from '../../components/DownloadTable.js';
import { EntryCell, FigureCells } from '../../components/FigureCells.js';
import { FlagList } from '../../components/FlagList.js';
import { NavTrendCard } from '../../components/NavTrendCard.js';
import { TableWrap } from '../../components/TableWrap.js';
import { UnavailableState } from '../../components/UnavailableState.js';
import {
  Badge,
  Breadcrumbs,
  Card,
  EmptyState,
  ErrorState,
  NumCell,
  PageHeader,
  PageSkeleton,
  ReasonCell,
  SectionHeader,
  StatTile,
} from '../../components/ui.js';
import {
  formatDate,
  formatMoic,
  formatMoneyM,
  formatMoneyMIn,
  formatMultiple,
  formatPct,
  irrDisplay,
  labelOf,
  MISSING,
  plural,
} from '../../lib/format.js';
import { headOfficeText } from '../../lib/head-office.js';
import { irrFlagHint } from '../../lib/labels.js';
import { stageTone } from '../../lib/states.js';
import { tableFile } from '../../lib/table-file.js';
import { balanceTiles } from '../../lib/tiles.js';
import {
  openReasons,
  openTotals,
  pooledNavWords,
  POOLED_IRR_BASIS,
  salesAmong,
} from '../../lib/value-words.js';
import { useActionLog } from '../../lib/workflow.js';
import type { ActionLog } from '../../lib/workflow.js';
import { EditRecordButton, RecordButton, RecordResult } from '../book/RecordButton.js';
import { DocumentsCard } from '../documents/DocumentsCard.js';
import { RecordComments } from '../work/Comments.js';
import { RecordTasks } from '../work/Tasks.js';
import { isOlder, ofFinalSize, openPartWords, throughWords, yoyText } from './companies.js';
import {
  asFlagged,
  DEALS,
  HOLDING_FUNDS,
  OUR_POSITIONS,
  ourPositions,
  QUARTERS,
} from './company-files.js';
import { FLAGGED } from './watchlist-files.js';
import './companies.css';

/** Where a company's page sits: Portfolio, then the list of companies. */
const COMPANY_TRAIL = [
  { label: 'Portfolio', to: '/portfolio' },
  { label: 'Companies', to: '/portfolio/companies' },
];

function Tiles({ company }: { company: CompanyDetail }): ReactNode {
  const { direct, through, metrics, positions } = company;
  const { withoutValue, withoutCost } = direct;
  return (
    <div ref={balanceTiles} className="pb-tiles" data-testid="company-tiles">
      <StatTile
        label="Held directly"
        value={formatMoneyM(direct.value)}
        {...(withoutValue === 0
          ? pooledNavWords(salesAmong(positions))
          : { hint: `${plural(withoutValue, 'position')} without a value on record` })}
      />
      <StatTile
        label="Share of NAV"
        value={formatPct(direct.share)}
        hint="Of the whole NAV, funds included"
      />
      <StatTile
        label="Remaining cost"
        value={formatMoneyM(direct.cost)}
        hint={
          withoutCost === 0
            ? 'Still invested in it'
            : `${plural(withoutCost, 'position')} without a cost on record`
        }
      />
      <StatTile
        label="Gross MOIC"
        value={formatMoic(metrics.grossMoic)}
        hint="Of all our positions, sold ones too"
      />
      <StatTile
        label="Gross IRR"
        value={irrDisplay(metrics)}
        hint={irrFlagHint(metrics.irrFlag) ?? POOLED_IRR_BASIS}
      />
      {through.funds.length === 0 ? null : (
        <StatTile
          label="Through funds, estimated"
          value={formatMoneyM(through.value)}
          hint={
            through.estimated === 0
              ? 'What is missing stands below'
              : `${throughWords(company).sub ?? ''}, in no NAV`
          }
        />
      )}
    </div>
  );
}

function PositionsCard({ company }: { company: CompanyDetail }): ReactNode {
  const { positions, metrics, direct } = company;
  if (positions.length === 0) return null;
  return (
    <Card testId="company-positions">
      <SectionHeader
        aside={
          direct.sold === 0 ? undefined : `${String(direct.held)} held, ${String(direct.sold)} sold`
        }
      >
        Our positions
      </SectionHeader>
      <TableWrap
        label="Our positions"
        file={tableFile('company.positions', OUR_POSITIONS, ourPositions(company), {
          asOf: company.asOf,
        })}
      >
        <table className="pb-table pb-companies" aria-label="Our positions">
          <thead>
            <tr>
              <th>Inv #</th>
              <th>Vehicle</th>
              <th>Entry</th>
              <th className="num">Invested</th>
              <th className="num">Distributed</th>
              <th className="num">NAV</th>
              <th className="num">Gross MOIC</th>
              <th className="num">Gross IRR</th>
              <th className="num">Remaining cost</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {positions.map((p) => (
              <tr key={p.id}>
                <td>
                  <Link to="/portfolio/$id" params={{ id: p.id }}>
                    {p.investmentNumber}
                  </Link>
                </td>
                <td>
                  <Link to="/portfolio/vehicles/$id" params={{ id: p.vehicleId }}>
                    {p.vehicleName}
                  </Link>
                  <span className="pb-cell-sub">{labelOf(p.dealType)}</span>
                </td>
                <EntryCell of={p} />
                <FigureCells of={p} why={openReasons(p)} />
                <ReasonCell
                  text={formatMoneyM(p.cost)}
                  why={
                    p.isActive
                      ? 'What was invested is not on record'
                      : 'Sold: nothing is invested in it any more'
                  }
                />
                <td>
                  {p.isActive ? (
                    <Badge tone="brand">Active</Badge>
                  ) : (
                    <Badge tone="neutral">Realized</Badge>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
          {positions.length === 1 ? null : (
            <tfoot>
              <tr>
                <th scope="row" colSpan={3}>
                  Total
                </th>
                <FigureCells of={metrics} why={openTotals(metrics)} />
                <NumCell>{formatMoneyM(direct.cost)}</NumCell>
                <td />
              </tr>
            </tfoot>
          )}
        </table>
      </TableWrap>
    </Card>
  );
}

/** What the watchlist says of each position held, as it says it there. */
function FlagsCard({ company: { positions, asOf } }: { company: CompanyDetail }): ReactNode {
  const flagged = positions.filter(({ flags }) => flags.length > 0);
  if (flagged.length === 0) return null;
  return (
    <Card testId="company-flags">
      <SectionHeader actions={<Link to="/portfolio/watchlist">Open the watchlist</Link>}>
        On the watchlist
      </SectionHeader>
      <TableWrap
        label="On the watchlist"
        file={tableFile('company.flags', FLAGGED, flagged.map(asFlagged), { asOf })}
      >
        <table className="pb-table pb-table-compact" aria-label="On the watchlist">
          <thead>
            <tr>
              <th>Inv #</th>
              <th>Vehicle</th>
              <th>Flags</th>
            </tr>
          </thead>
          <tbody>
            {flagged.map((p) => (
              <tr key={p.id}>
                <td>
                  <Link to="/portfolio/$id" params={{ id: p.id }}>
                    {p.investmentNumber}
                  </Link>
                </td>
                <td>{p.vehicleName}</td>
                <td>
                  <FlagList flags={p.flags} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
    </Card>
  );
}

/** What the page can do about an open part: the size of the fund, or what the fund states. */
function ClosesIt({
  fund,
  company,
  log,
}: {
  fund: CompanyFund;
  company: string;
  log: ActionLog;
}): ReactNode {
  const { reason } = fund.ours;
  if (reason === 'no_final_size')
    return (
      <EditRecordButton
        kind="fund"
        id={fund.id}
        name={fund.name}
        beginAt="sizeFinal"
        words="Add its final size"
        label={`Add its final size to ${fund.name}`}
        quiet
        onSaid={log.record}
      />
    );
  if (reason === 'not_stated' || reason === 'no_longer_stated')
    return (
      <RecordButton
        kind="fund_holding"
        // Whose figures they are is settled here, and what the company is stands on record.
        fixed={{ fund: fund.name, company, sponsor: null, sector: null, geography: null }}
        beginAt="asOf"
        about={`What ${fund.name} states of ${company} in its newest report: the figures of the whole fund.`}
        title="Add what the fund states"
        label={`Add what ${fund.name} states of ${company}`}
        quiet
        onSaid={log.record}
      />
    );
  return null;
}

/** The figures of a fund are the whole fund's; the last two columns are ours. */
function FundLine({
  fund,
  company,
  log,
}: {
  fund: CompanyFund;
  company: string;
  log: ActionLog;
}): ReactNode {
  const { sponsor, ours } = fund;
  const amount = (value: string | null): string =>
    fund.currency === null ? MISSING : formatMoneyMIn(value, fund.currency);
  const why = openPartWords(fund);
  return (
    <tr>
      <td>
        {fund.name}
        <span className="pb-cell-sub">
          <Link to="/sponsors/$id" params={{ id: sponsor.id }}>
            {sponsor.name}
          </Link>
        </span>
      </td>
      <td className={fund.asOf === null ? 'is-missing' : 'pb-nowrap'}>
        {formatDate(fund.asOf)}
        {isOlder(fund) ? <span className="pb-cell-sub">older</span> : null}
      </td>
      <NumCell>{amount(fund.cost)}</NumCell>
      <NumCell>{amount(fund.value)}</NumCell>
      <NumCell>{formatPct(fund.ownership)}</NumCell>
      <ReasonCell text={formatPct(ours.share)} why={why} sub={ofFinalSize(fund)} />
      {why === undefined ? (
        <NumCell>{amount(ours.value)}</NumCell>
      ) : (
        <td className="pb-companies-open">
          {why} <ClosesIt fund={fund} company={company} log={log} />
        </td>
      )}
    </tr>
  );
}

function FundsCard({ company, log }: { company: CompanyDetail; log: ActionLog }): ReactNode {
  const { funds, through } = company;
  if (funds.length === 0) return null;
  return (
    <Card testId="company-funds">
      <SectionHeader
        aside={
          through.value === null
            ? undefined
            : `Our part, estimated: ${formatMoneyM(through.value)}, in no NAV`
        }
      >
        Funds that hold it
      </SectionHeader>
      <TableWrap
        label="Funds that hold it"
        file={tableFile('company.funds', HOLDING_FUNDS, funds, { asOf: company.asOf })}
      >
        <table className="pb-table pb-companies" aria-label="Funds that hold it">
          <thead>
            <tr>
              <th>Fund</th>
              <th>As of</th>
              <th className="num">Fund&apos;s cost</th>
              <th className="num">Fund&apos;s value</th>
              <th className="num">Fund&apos;s ownership</th>
              <th className="num">Our share of the fund</th>
              <th className="num">Our part</th>
            </tr>
          </thead>
          <tbody>
            {funds.map((fund) => (
              <FundLine key={fund.id} fund={fund} company={company.name} log={log} />
            ))}
          </tbody>
        </table>
      </TableWrap>
      <p className="pb-meta pb-companies-note">
        Our part is an estimate: what our vehicles committed over the fund&apos;s final size, times
        the fund&apos;s value. The fund&apos;s fees, and what it holds besides, are not in it.
      </p>
    </Card>
  );
}

function DealsCard({ company: { deals } }: { company: CompanyDetail }): ReactNode {
  if (deals.length === 0) return null;
  return (
    <Card testId="company-deals">
      <SectionHeader>Deals about it</SectionHeader>
      <TableWrap label="Deals about it" file={tableFile('company.deals', DEALS, deals)}>
        <table className="pb-table pb-table-compact" aria-label="Deals about it">
          <thead>
            <tr>
              <th>Deal</th>
              <th>Stage</th>
              <th>Received</th>
            </tr>
          </thead>
          <tbody>
            {deals.map((deal) => (
              <tr key={deal.id}>
                <td>
                  <Link to="/pipeline/$id" params={{ id: deal.id }}>
                    {deal.name}
                  </Link>
                </td>
                <td>
                  <Badge tone={stageTone(deal.stage)}>{deal.stage}</Badge>
                </td>
                <td className="pb-nowrap">{formatDate(deal.receivedDate)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
    </Card>
  );
}

function QuarterLine({ of: q, whose }: { of: CompanyQuarter; whose: boolean }): ReactNode {
  return (
    <tr>
      <td className="pb-nowrap">{formatDate(q.periodEnd)}</td>
      <ReasonCell text={formatMoneyM(q.revenueLtm)} sub={yoyText(q.revenueYoy)} />
      <ReasonCell text={formatMoneyM(q.ebitdaLtm)} sub={yoyText(q.ebitdaYoy)} />
      <NumCell>{formatPct(q.ebitdaMargin)}</NumCell>
      <NumCell>{formatMoneyM(q.ev)}</NumCell>
      <NumCell>{formatMultiple(q.evToEbitda)}</NumCell>
      <NumCell>{formatMoneyM(q.netDebt)}</NumCell>
      <NumCell>{formatMultiple(q.netDebtToEbitda)}</NumCell>
      {whose ? (
        <td>
          <Link to="/portfolio/$id/performance" params={{ id: q.investment.id }}>
            {q.investment.investmentNumber}
          </Link>
        </td>
      ) : null}
    </tr>
  );
}

function QuartersCard({ company: { quarters, positions } }: { company: CompanyDetail }): ReactNode {
  if (positions.length === 0) return null;
  // With one position there is only one that can have given them.
  const whose = positions.length > 1;
  return (
    <Card testId="company-quarters">
      <SectionHeader
        aside={quarters.length === 0 ? undefined : 'The whole company, twelve months to each date'}
      >
        Its quarters
      </SectionHeader>
      {quarters.length === 0 ? (
        <EmptyState
          title="No quarter on record"
          detail="Its revenue, EBITDA and debt stand here once a quarter of one of our positions in it is added or read from a report."
        />
      ) : (
        <TableWrap label="Its quarters" file={tableFile('company.quarters', QUARTERS, quarters)}>
          <table className="pb-table" aria-label="Its quarters">
            <thead>
              <tr>
                <th>Quarter</th>
                <th className="num">Revenue</th>
                <th className="num">EBITDA</th>
                <th className="num">EBITDA margin</th>
                <th className="num">Enterprise value</th>
                <th className="num">EV / EBITDA</th>
                <th className="num">Net debt</th>
                <th className="num">Net debt / EBITDA</th>
                {whose ? <th>Given for</th> : null}
              </tr>
            </thead>
            <tbody>
              {quarters.map((quarter) => (
                <QuarterLine
                  key={`${quarter.periodEnd}-${quarter.investment.id}`}
                  of={quarter}
                  whose={whose}
                />
              ))}
            </tbody>
          </table>
        </TableWrap>
      )}
    </Card>
  );
}

function CompanyUnavailable({ error }: { error: Error }): ReactNode {
  const hidden = error instanceof ApiError && (error.status === 404 || error.status === 403);
  return (
    <>
      <Breadcrumbs items={COMPANY_TRAIL} />
      {hidden ? (
        <ErrorState
          title="Company not found or not visible to you"
          detail="Check the link, or open the company from the list of companies."
        />
      ) : (
        <UnavailableState
          card
          error={error}
          subject="This company"
          errorTitle="Could not load this company"
        />
      )}
    </>
  );
}

/**
 * One company, whoever holds it (docs/04 M9; decision 0041, D27): each position of ours and each
 * fund, our part of what the funds hold as an estimate apart, the deals about it, its quarters,
 * what we have had it at, and its documents.
 */
export function CompanyPage(): ReactNode {
  const { id } = useParams({ from: '/app/portfolio/companies/$id' });
  const log = useActionLog();
  const q = useQuery(companyQuery(id));
  if (q.isPending) return <PageSkeleton tiles={6} rows={6} />;
  if (q.isError) return <CompanyUnavailable error={q.error} />;
  const c = q.data;
  const isOurs = c.positions.length > 0;
  return (
    <TablesOf id={c.id} name={c.name}>
      <PageHeader
        testId="company-banner"
        crumbs={COMPANY_TRAIL}
        title={c.name}
        meta={
          <span className="pb-meta-list">
            {c.sector === null ? null : <span>{labelOf(c.sector)}</span>}
            {c.geography === null ? null : <span>{labelOf(c.geography)}</span>}
            {c.hq === null ? null : <span>Head office: {headOfficeText(c.hq)}</span>}
            <span>As of {formatDate(c.asOf)}</span>
          </span>
        }
        actions={<EditRecordButton kind="company" id={c.id} name={c.name} onSaid={log.record} />}
      />
      <RecordResult log={log} />
      {c.description === null ? null : <p className="pb-companies-about">{c.description}</p>}
      {isOurs ? (
        <>
          <Tiles company={c} />
          <CoverageNote metrics={c.metrics} />
        </>
      ) : (
        <p className="pb-meta pb-tiles-note" data-testid="company-not-held">
          {c.funds.length === 0
            ? 'No position you can see is in this company, and no fund you can see holds it.'
            : 'No position you can see is in this company.'}
        </p>
      )}
      <PositionsCard company={c} />
      <FlagsCard company={c} />
      <FundsCard company={c} log={log} />
      <DealsCard company={c} />
      <QuartersCard company={c} />
      {isOurs ? (
        <NavTrendCard
          points={c.values}
          testId="company-nav-series"
          emptyTestId="company-nav-empty"
        />
      ) : null}
      <DocumentsCard
        home={{ companyId: c.id }}
        empty={() => ({
          title: 'No documents about it',
          detail:
            'Documents are kept with a position or a deal: those of each one in this company stand here together.',
        })}
        testId="company-documents"
      />
      <RecordTasks
        about={{ entity: 'core.portfolio_company', id: c.id, name: c.name, under: null }}
        empty="A task about this company stands here until it is done."
      />
      <RecordComments about={{ entity: 'core.portfolio_company', id: c.id }} />
      <p className="pb-meta" data-testid="company-calc-version">
        Figures use calculation rules version {c.calcVersion}.
      </p>
    </TablesOf>
  );
}
