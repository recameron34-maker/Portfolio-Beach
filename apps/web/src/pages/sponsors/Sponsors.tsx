import type { ReactNode } from 'react';
import { Link, useParams } from '@tanstack/react-router';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import type { FundTerms, SponsorDetail, SponsorSummary } from '@pb/contracts';
import { ApiError } from '../../api/client.js';
import { sponsorQuery, sponsorsFoundQuery, sponsorsQuery } from '../../app/queries.js';
import { HorizontalBars } from '../../components/charts/index.js';
import { CoverageNote } from '../../components/CoverageNote.js';
import { TablesOf } from '../../components/DownloadTable.js';
import { EntryCell, FigureCells } from '../../components/FigureCells.js';
import { ListBar } from '../../components/ListBar.js';
import { ListSearch } from '../../components/ListSearch.js';
import { HeadLogo, RecordLogo } from '../../components/RecordLogo.js';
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
  ReasonCell,
  RowsSkeleton,
  SectionHeader,
  StatTile,
} from '../../components/ui.js';
import { anyConverted, inBookCurrency, keptIn } from '../../lib/currency-words.js';
import {
  formatMoic,
  formatMoneyM,
  irrDisplay,
  labelOf,
  MISSING,
  plural,
} from '../../lib/format.js';
import { irrFlagHint } from '../../lib/labels.js';
import { useListAddress } from '../../lib/list-address.js';
import { isBehind } from '../../lib/pages.js';
import { positionColumns, positionLines } from '../../lib/position-file.js';
import { tableFile, underFilters } from '../../lib/table-file.js';
import type { FileColumn } from '../../lib/table-file.js';
import { chargesWords, fundEnds, termsColumns } from '../../lib/terms.js';
import { useActionLog } from '../../lib/workflow.js';
import { AddFilesLine } from '../book/AddFilesLine.js';
import { EditRecordButton, RecordButton, RecordResult } from '../book/RecordButton.js';
import {
  COMMITMENT_RETURNS,
  CommitmentFigures,
  CommitmentHeads,
} from '../capital/commitment-figures.js';
import { commitmentColumns, commitmentLines } from '../capital/commitment-file.js';
import { NO_CASH_FLOW_NOTE } from '../portfolio/vehicle-ui.js';
import { RecordComments } from '../work/Comments.js';
import { RecordTasks } from '../work/Tasks.js';
import {
  NAV_BASIS,
  openReasons,
  openTotals,
  POOLED_IRR_BASIS,
  pooledNavWords,
  salesAmong,
} from '../../lib/value-words.js';
import {
  chartedWords,
  committedWaits,
  fundSizeLabel,
  fundWaits,
  ourCommitment,
  navByPosition,
  RELATIONSHIP_WORDS,
  sponsorCountLabel,
  tierTone,
} from './sponsor-ui.js';
import { FundCompaniesCard } from './FundCompanies.js';
import { SponsorRelationships } from './Relationships.js';
import { SponsorComingBackCard, SponsorOffersCard } from './SponsorOffers.js';
import './sponsors.css';
import { balanceTiles } from '../../lib/tiles.js';

/* ---- Sponsors directory (/sponsors) ---- */

const SPONSORS: readonly FileColumn<SponsorSummary>[] = [
  ['Name', 'text', (s) => s.name],
  ['Tier', 'text', (s) => labelOf(s.tier)],
  ['HQ', 'text', (s) => labelOf(s.hqGeography)],
  ['Funds', 'count', (s) => s.fundCount],
  ['Active positions', 'count', (s) => s.activeInvestments],
];

function SponsorsTable({ items }: { items: SponsorSummary[] }): ReactNode {
  return (
    <TableWrap label="Sponsors" file="above">
      <table className="pb-table" aria-label="Sponsors">
        <thead>
          <tr>
            <th>Name</th>
            <th>Tier</th>
            <th>HQ</th>
            <th className="num">Funds</th>
            <th className="num">Active positions</th>
          </tr>
        </thead>
        <tbody>
          {items.map((s) => (
            <tr key={s.id}>
              <td className="pb-nowrap">
                <RecordLogo of="sponsor" name={s.name} />
                <Link to="/sponsors/$id" params={{ id: s.id }}>
                  {s.name}
                </Link>
              </td>
              <td>
                <Badge plain tone={tierTone(s.tier)}>
                  {labelOf(s.tier)}
                </Badge>
              </td>
              <td className={s.hqGeography === null ? 'is-missing' : 'pb-nowrap'}>
                {labelOf(s.hqGeography)}
              </td>
              <NumCell>{String(s.fundCount)}</NumCell>
              <NumCell>{String(s.activeInvestments)}</NumCell>
            </tr>
          ))}
        </tbody>
      </table>
    </TableWrap>
  );
}

/** The sponsor directory (M6): firm-side data only until contacts and interactions arrive in Phase 5. */
export function SponsorsPage(): ReactNode {
  const [address, narrowBy] = useListAddress('sponsors');
  const words = address.q ?? '';
  const q = useQuery({ ...sponsorsQuery, placeholderData: keepPreviousData });
  const found = useQuery({ ...sponsorsFoundQuery(words), placeholderData: keepPreviousData });
  const log = useActionLog();
  if (q.isPending) return <PageSkeleton rows={8} />;
  const items = q.isError ? [] : q.data.items;
  const listed = !q.isError && items.length > 0;
  const page = found.data;
  const file =
    page === undefined || page.items.length === 0
      ? null
      : tableFile('sponsors', SPONSORS, page.items, underFilters('sponsors', address));
  return (
    <>
      <PageHeader
        title="Sponsors"
        meta={
          <span className="pb-meta-list">
            {listed ? (
              <span data-testid="sponsors-count">
                {sponsorCountLabel(page?.items.length ?? items.length, items.length)}
              </span>
            ) : null}
            <span>Funds, positions and commitments by sponsor</span>
            <span>{RELATIONSHIP_WORDS.both} on each sponsor&apos;s page</span>
          </span>
        }
        actions={<RecordButton kind="sponsor" primary onSaid={log.record} />}
      />
      <RecordResult log={log} />
      {q.isError ? (
        <UnavailableState card error={q.error} subject="Sponsors" testId="sponsors-unavailable" />
      ) : items.length === 0 ? (
        <Card>
          <EmptyState
            title="No sponsors visible"
            detail="Sponsors appear here once operations adds them."
            testId="sponsors-empty"
          />
          <AddFilesLine />
        </Card>
      ) : (
        <Card>
          <ListBar views="/sponsors" file={file} busy={isBehind(found)}>
            <ListSearch words={address.q} narrowBy={narrowBy} placeholder="Search sponsors" />
          </ListBar>
          {found.isError ? (
            <UnavailableState error={found.error} subject="Sponsors" />
          ) : page === undefined ? (
            <RowsSkeleton rows={8} />
          ) : page.items.length === 0 ? (
            <EmptyState
              title={`No sponsor matches "${words}"`}
              detail="Clear the search to see every sponsor."
              testId="sponsors-no-match"
            />
          ) : (
            <SponsorsTable items={page.items} />
          )}
        </Card>
      )}
    </>
  );
}

/* ---- Sponsor 360 (/sponsors/$id) ---- */

const SPONSOR_TRAIL = [{ label: 'Sponsors', to: '/sponsors' }];

/** A section with nothing to list says so in one muted line, with what would fill it. */
function EmptyLine({ testId, children }: { testId?: string; children: ReactNode }): ReactNode {
  return (
    <p className="pb-meta" data-testid={testId}>
      {children}
    </p>
  );
}

function StatusBadge({ active }: { active: boolean }): ReactNode {
  return active ? <Badge tone="brand">Active</Badge> : <Badge tone="neutral">Realized</Badge>;
}

function CommittedTile({ sponsor }: { sponsor: SponsorDetail }): ReactNode {
  const n = sponsor.commitments.length;
  return (
    <StatTile
      label="Committed"
      value={formatMoneyM(sponsor.totalCommitted)}
      hint={
        committedWaits(sponsor.commitments) ??
        (n === 0 ? 'No commitments to its funds' : plural(n, 'commitment'))
      }
    />
  );
}

/**
 * Pooled figures over our positions with the sponsor plus our commitments to its funds. Without a
 * visible position nothing pools, so only the count and the commitments show, as a short strip
 * whose cells are as wide as they need (no blank figures).
 */
function SponsorTiles({ sponsor }: { sponsor: SponsorDetail }): ReactNode {
  const m = sponsor.metrics;
  if (m.count === 0) {
    return (
      <div ref={balanceTiles} className="pb-tiles is-compact" data-testid="sponsor-tiles">
        <StatTile label="Positions" value="0" hint="No positions with this sponsor" />
        <CommittedTile sponsor={sponsor} />
      </div>
    );
  }
  return (
    <>
      <div ref={balanceTiles} className="pb-tiles pb-sponsors-tiles" data-testid="sponsor-tiles">
        <StatTile
          label="Positions"
          value={String(m.count)}
          hint={`${sponsor.activeInvestments} active`}
        />
        <StatTile label="Invested" value={formatMoneyM(m.invested)} hint="Contributions to date" />
        <StatTile
          label="NAV"
          value={formatMoneyM(m.nav)}
          {...pooledNavWords(salesAmong(sponsor.positions))}
        />
        <StatTile
          label="Gross MOIC"
          value={formatMoic(m.grossMoic)}
          hint="(Distributions + NAV) / invested"
        />
        <StatTile
          label="Gross IRR"
          value={irrDisplay(m)}
          hint={irrFlagHint(m.irrFlag) ?? POOLED_IRR_BASIS}
        />
        <CommittedTile sponsor={sponsor} />
      </div>
      <CoverageNote metrics={m} />
    </>
  );
}

/** NAV per position: those held with a Locked mark, and the sales with something still owed. */
function ExposureCard({ sponsor }: { sponsor: SponsorDetail }): ReactNode {
  const { bars, sold, withoutNav, withoutRate } = navByPosition(sponsor.positions);
  const top = bars[0];
  return (
    <Card>
      <SectionHeader
        aside={
          sold === 0 ? 'Active positions' : 'Active positions, and sales with money still owed'
        }
      >
        Exposure
      </SectionHeader>
      {top === undefined ? (
        <EmptyLine testId="sponsor-nav-empty">
          No active position with a NAV. NAV by position appears once an active position with this
          sponsor has a Locked valuation.
        </EmptyLine>
      ) : (
        <HorizontalBars
          title="NAV by position"
          subtitle={NAV_BASIS}
          data={bars}
          kind="money"
          valueColumn="NAV"
          summary={`NAV by position across ${chartedWords(bars.length, sold)}; the largest is ${top.label} at ${top.display}.`}
          testId="sponsor-nav-by-position"
        />
      )}
      {withoutNav > 0 ? (
        <p className="pb-note">
          {withoutNav} active {withoutNav === 1 ? 'position has' : 'positions have'} no Locked
          valuation and {withoutNav === 1 ? 'is' : 'are'} not shown.
        </p>
      ) : null}
      {withoutRate > 0 ? (
        <p className="pb-note">
          {withoutRate} active {withoutRate === 1 ? 'position has' : 'positions have'} no exchange
          rate for {withoutRate === 1 ? 'its' : 'their'} value and{' '}
          {withoutRate === 1 ? 'is' : 'are'} not shown.
        </p>
      ) : null}
    </Card>
  );
}

const fundColumns = (
  funds: SponsorDetail['funds'],
): readonly FileColumn<SponsorDetail['funds'][number]>[] => [
  ['Name', 'text', (f) => f.name],
  ['Vintage', 'year', (f) => f.vintage],
  ['Strategy', 'text', (f) => labelOf(f.strategy)],
  ['Fund currency', 'text', (f) => f.currency],
  ['Target size', 'money', (f) => f.sizeTarget],
  ['Final size', 'money', (f) => f.sizeFinal],
  ...termsColumns<SponsorDetail['funds'][number]>((f) => f.terms),
  ['Aliases', 'text', (f) => f.aliases.join(', ')],
  ['Holdings', 'count', (f) => f.holdings],
  ['Our positions', 'count', (f) => f.ourPositions],
  ourCommitment(funds),
];

/** What a fund charges, with when it stops investing and ends under it. */
function TermsCell({ terms, asOf }: { terms: FundTerms; asOf: string }): ReactNode {
  const charges = chargesWords(terms);
  const ends = fundEnds(terms, asOf);
  if (charges === null && ends.length === 0) return <td className="is-missing">{MISSING}</td>;
  return (
    <td className="pb-nowrap">
      {charges}
      {ends.map((end) => (
        <span key={end} className="pb-sponsors-sub">
          {end}
        </span>
      ))}
    </td>
  );
}

function FundsCard({ sponsor }: { sponsor: SponsorDetail }): ReactNode {
  const funds = sponsor.funds;
  return (
    <Card>
      <SectionHeader
        aside={
          funds.length === 0
            ? undefined
            : "Sizes in each fund's own currency; holdings from look-through data"
        }
      >
        Funds
      </SectionHeader>
      {funds.length === 0 ? (
        <>
          <EmptyLine testId="sponsor-funds-empty">
            No funds recorded. Funds this sponsor raises appear here once operations records them.
          </EmptyLine>
          <AddFilesLine />
        </>
      ) : (
        <TableWrap label="Funds" file={tableFile('sponsor.funds', fundColumns(funds), funds)}>
          <table className="pb-table" aria-label="Funds">
            <thead>
              <tr>
                <th>Name</th>
                <th className="num">Vintage</th>
                <th>Strategy</th>
                <th className="num">Target size</th>
                <th className="num">Final size</th>
                <th>Terms</th>
                <th>Aliases</th>
                <th className="num">Holdings</th>
                <th className="num">Our positions</th>
                <th className="num">Our commitment</th>
              </tr>
            </thead>
            <tbody>
              {funds.map((f) => (
                <tr key={f.id}>
                  <td className="pb-nowrap">{f.name}</td>
                  <NumCell>{f.vintage === null ? MISSING : String(f.vintage)}</NumCell>
                  <td>{labelOf(f.strategy)}</td>
                  <NumCell>{fundSizeLabel(f.sizeTarget, f.currency)}</NumCell>
                  <NumCell>{fundSizeLabel(f.sizeFinal, f.currency)}</NumCell>
                  <TermsCell terms={f.terms} asOf={sponsor.asOf} />
                  <td>
                    {f.aliases.length === 0 ? (
                      <span className="pb-meta">None</span>
                    ) : (
                      f.aliases.join(', ')
                    )}
                  </td>
                  <NumCell>{String(f.holdings)}</NumCell>
                  <NumCell>{String(f.ourPositions)}</NumCell>
                  <ReasonCell text={formatMoneyM(f.ourCommitment)} why={fundWaits(sponsor, f)} />
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      )}
    </Card>
  );
}

function PositionsCard({ sponsor }: { sponsor: SponsorDetail }): ReactNode {
  const positions = sponsor.positions;
  const m = sponsor.metrics;
  return (
    <Card>
      <SectionHeader
        aside={
          positions.length === 0
            ? undefined
            : `${positions.length} ${positions.length === 1 ? 'position' : 'positions'}, ${sponsor.activeInvestments} active`
        }
      >
        Our positions
      </SectionHeader>
      {positions.length === 0 ? (
        <EmptyLine testId="sponsor-positions-empty">
          No positions with this sponsor. Positions appear here once one of our vehicles invests in
          a deal this sponsor leads.
        </EmptyLine>
      ) : (
        <TableWrap
          label="Our positions"
          file={tableFile(
            'sponsor.positions',
            positionColumns(['Vehicle'], { distributed: false }),
            positionLines(positions, m),
            { asOf: sponsor.asOf },
          )}
        >
          <table className="pb-table" aria-label="Our positions">
            <thead>
              <tr>
                <th>Inv #</th>
                <th>Company and vehicle</th>
                <th>Deal type</th>
                <th>Entry</th>
                <th className="num">Invested</th>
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
                    <Link to="/portfolio/$id" params={{ id: p.id }}>
                      {p.companyName}
                    </Link>
                    <span className="pb-sponsors-sub">
                      {[p.vehicleName, keptIn(p.converted)]
                        .filter((part) => part !== null)
                        .join('. ')}
                    </span>
                  </td>
                  <td>{labelOf(p.dealType)}</td>
                  <EntryCell of={p} />
                  <FigureCells of={p} why={openReasons(p)} distributions={false} />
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
                <FigureCells of={m} why={openTotals(m)} distributions={false} />
                <td />
              </tr>
            </tfoot>
          </table>
        </TableWrap>
      )}
    </Card>
  );
}

function CommitmentsCard({ sponsor }: { sponsor: SponsorDetail }): ReactNode {
  const rows = sponsor.commitments;
  const withClient = rows.some((c) => c.clientName !== null);
  const noFlows = rows.some((c) => c.called === null && c.payments !== 'missing');
  return (
    <Card>
      <SectionHeader
        aside={rows.length === 0 ? undefined : "Our vehicles' commitments to this sponsor's funds"}
      >
        Commitments
      </SectionHeader>
      {rows.length === 0 ? (
        <EmptyLine testId="sponsor-commitments-empty">
          No commitments to this sponsor&apos;s funds. Commitments from the primary program or a
          client account appear here.
        </EmptyLine>
      ) : (
        <>
          <TableWrap
            label="Commitments"
            file={tableFile(
              'sponsor.commitments',
              commitmentColumns([
                'Vehicle',
                'Sponsor fund',
                ...(withClient ? ['Client' as const] : []),
              ]),
              commitmentLines(rows, { amount: sponsor.totalCommitted }),
              { asOf: sponsor.asOf },
            )}
          >
            <table className="pb-table pb-cap-commitments" aria-label="Commitments">
              <thead>
                <tr>
                  <th>Vehicle</th>
                  <th>Sponsor fund</th>
                  {withClient ? <th>Client</th> : null}
                  <CommitmentHeads />
                </tr>
              </thead>
              <tbody>
                {rows.map((c) => (
                  <tr key={c.id}>
                    <td className="pb-nowrap">
                      <Link to="/portfolio/vehicles/$id" params={{ id: c.vehicleId }}>
                        {c.vehicleName}
                      </Link>
                    </td>
                    <td className="pb-nowrap">{c.sponsorFundName}</td>
                    {withClient ? (
                      <td className={c.clientName === null ? 'is-missing' : 'pb-nowrap'}>
                        {c.clientName ?? MISSING}
                      </td>
                    ) : null}
                    <CommitmentFigures row={c} />
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <th scope="row" colSpan={withClient ? 3 : 2}>
                    Total
                  </th>
                  <ReasonCell
                    text={formatMoneyM(sponsor.totalCommitted)}
                    why={committedWaits(rows)}
                  />
                  <td colSpan={6} />
                </tr>
              </tfoot>
            </table>
          </TableWrap>
          <p className="pb-note">
            {noFlows ? `${NO_CASH_FLOW_NOTE} ` : ''}
            {COMMITMENT_RETURNS}
          </p>
        </>
      )}
    </Card>
  );
}

function SponsorUnavailable({ error }: { error: Error }): ReactNode {
  const hidden = error instanceof ApiError && (error.status === 404 || error.status === 403);
  return (
    <>
      <Breadcrumbs items={SPONSOR_TRAIL} />
      {hidden ? (
        <ErrorState
          title="Sponsor not found or not visible to you"
          detail="Check the link, or open the sponsor from the directory."
        />
      ) : (
        <UnavailableState
          card
          error={error}
          subject="This sponsor"
          errorTitle="Could not load this sponsor"
        />
      )}
    </>
  );
}

/**
 * Sponsor 360 (docs/04 M6): the sponsor's figures, then its funds, our positions with the NAV of
 * each, our commitments, what its funds hold, and its contacts with what was said to them and by
 * whom.
 */
export function SponsorDetailPage(): ReactNode {
  const { id } = useParams({ from: '/app/sponsors/$id' });
  const log = useActionLog();
  const q = useQuery(sponsorQuery(id));
  if (q.isPending) return <PageSkeleton tiles={6} rows={6} />;
  if (q.isError) return <SponsorUnavailable error={q.error} />;
  const s = q.data;
  return (
    <>
      <PageHeader
        testId="sponsor-banner"
        crumbs={SPONSOR_TRAIL}
        title={s.name}
        titleAside={<HeadLogo of="sponsor" name={s.name} />}
        meta={
          <span className="pb-meta-list">
            <span>{labelOf(s.tier)} tier</span>
            <span>
              {s.hqGeography === null ? 'HQ not recorded' : `HQ ${labelOf(s.hqGeography)}`}
            </span>
            <span>
              {s.fundCount} {s.fundCount === 1 ? 'fund' : 'funds'}
            </span>
            {inBookCurrency(anyConverted([...s.positions, ...s.commitments])).map((words) => (
              <span key={words}>{words}</span>
            ))}
          </span>
        }
        actions={<EditRecordButton kind="sponsor" id={s.id} name={s.name} onSaid={log.record} />}
      />
      <RecordResult log={log} />
      {s.description !== null ? (
        <p className="pb-sponsors-lead" data-testid="sponsor-description">
          {s.description}
        </p>
      ) : null}
      <SponsorTiles sponsor={s} />
      <TablesOf id={s.id} name={s.name}>
        <FundsCard sponsor={s} />
        <SponsorComingBackCard id={s.id} />
        <PositionsCard sponsor={s} />
        {s.positions.length > 0 ? <ExposureCard sponsor={s} /> : null}
        <CommitmentsCard sponsor={s} />
        <SponsorOffersCard id={s.id} name={s.name} />
        <FundCompaniesCard sponsor={s} />
        <SponsorRelationships sponsor={s} />
      </TablesOf>
      <RecordTasks
        about={{ entity: 'core.sponsor', id: s.id, name: s.name, under: null }}
        empty="A task about this manager stands here until it is done."
      />
      <RecordComments about={{ entity: 'core.sponsor', id: s.id }} />
      <p className="pb-note" data-testid="sponsor-calc-version">
        Figures use calculation rules version {s.calcVersion}.
      </p>
    </>
  );
}
