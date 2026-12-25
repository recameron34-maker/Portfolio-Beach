import { useId } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { Link, useNavigate } from '@tanstack/react-router';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Button, Dropdown, Label, Option } from '@fluentui/react-components';
import { Add16Regular } from '@fluentui/react-icons';
import type { DealStage, OpportunityBoardRow, OpportunityRow } from '@pb/contracts';
import { dealStageMachine } from '@pb/workflows';
import { PIPELINE_TABS } from '../../app/nav.js';
import { meQuery } from '../../app/queries.js';
import { FilterField } from '../../components/FilterFields.js';
import { ListBar } from '../../components/ListBar.js';
import { ListSearch } from '../../components/ListSearch.js';
import { RecordLogo } from '../../components/RecordLogo.js';
import { UnavailableState } from '../../components/UnavailableState.js';
import { TableWrap } from '../../components/TableWrap.js';
import {
  Badge,
  Card,
  CountTile,
  EmptyState,
  Field,
  NumCell,
  PageHeader,
  PageSkeleton,
  SectionHeader,
  Subhead,
  TabNav,
} from '../../components/ui.js';
import { WorkflowSpec } from '../../components/WorkflowSpec.js';
import { formatMoneyMIn, labelOf, MISSING, plural } from '../../lib/format.js';
import { useListAddress } from '../../lib/list-address.js';
import { humanizeState } from '../../lib/states.js';
import { isBehind } from '../../lib/pages.js';
import { tableFile, underFilters } from '../../lib/table-file.js';
import { blockedTitle } from '../../lib/workflow.js';
import { balanceTiles } from '../../lib/tiles.js';
import { AddFilesLine } from '../book/AddFilesLine.js';
import { everyOpportunityQuery, opportunitiesFoundQuery } from './api.js';
import { DueLine } from './DealNext.js';
import {
  agingHint,
  broughtInHint,
  daysWords,
  agingTone,
  BOARD_FILE,
  dealTypeOptions,
  filterOpportunities,
  FIT_FLAG_NOTE,
  fitFlagText,
  groupByStage,
  isAging,
  isUndated,
  mayUse,
  ownerOptions,
  PIPELINE_ROLES,
  sponsorText,
  STAGES,
} from './pipeline.js';
import './pipeline.css';

const META =
  'Every deal from first look to close: one column a stage in flight, with the deal that is due first on top, then the closed deals. The deals we passed on stand under Decisions with their reason.';

/** The stages drawn as columns, Sourced through Closing; closed deals follow as a table, passed ones stand under Decisions. */
const BOARD_STAGES: readonly DealStage[] = STAGES.filter((s) => s !== 'Closed' && s !== 'Passed');

/** The deals as the page draws them, and as its file lists them: stage by stage, then the closed ones. */
function drawnOf(rows: readonly OpportunityBoardRow[]): {
  columns: Map<DealStage, OpportunityBoardRow[]>;
  closed: OpportunityBoardRow[];
} {
  const byStage = groupByStage(rows);
  return {
    columns: new Map(BOARD_STAGES.map((stage) => [stage, byStage.get(stage) ?? []])),
    closed: rows.filter((r) => r.stage === 'Closed'),
  };
}

/** The target commitment; a deal with none says so to a screen reader and shows the placeholder. */
function Target({
  deal: { targetCommitment: value, currency },
}: {
  deal: Pick<OpportunityRow, 'targetCommitment' | 'currency'>;
}): ReactNode {
  return value === null ? (
    <span className="pb-pipe-target is-missing">
      <span aria-hidden="true">{MISSING}</span>
      <span className="pb-visually-hidden">Target not recorded</span>
    </span>
  ) : (
    <span className="pb-pipe-target">
      <span className="pb-visually-hidden">Target </span>
      {formatMoneyMIn(value, currency)}
    </span>
  );
}

/**
 * How many days a deal has sat in its stage. Past the stage's guide it reads as a watch dot and the
 * days in the watch ink, with the guide in its title; within the guide it is plain text.
 */
function DaysInStage({ row }: { row: OpportunityRow }): ReactNode {
  const words = (
    <>
      {daysWords(row)}
      <span className="pb-visually-hidden"> in stage</span>
    </>
  );
  const hint = agingHint(row.stage, row.daysInStage);
  if (hint === null)
    return (
      <span className="pb-pipe-days" title={broughtInHint(row) ?? undefined}>
        {words}
      </span>
    );
  return (
    <span className="pb-pipe-days" title={hint}>
      <Badge tone="watch">{words}</Badge>
    </span>
  );
}

/**
 * A deal on the board: the same rows on every card, in the same order, so cards compare down a
 * column: the deal, what it is due first and its next step where they are on record, the company,
 * the sponsor and fund, the deal type, the deal lead, then the figures (the target on the left, the
 * days in stage on the right), and last the fund-fit flag when the API answered one (a draft
 * measure, decision 0033). Each line wraps rather than being cut short, so nothing on a card is
 * lost at any width. The whole card opens the deal.
 */
function OpportunityCard({ row }: { row: OpportunityBoardRow }): ReactNode {
  const flag = fitFlagText(row.fitFlags);
  return (
    <li
      className="pb-pipe-card"
      data-testid={`opportunity-card-${row.id}`}
      data-tone={agingTone(row.stage, row.daysInStage)}
    >
      <RecordLogo of="sponsor" name={row.sponsor.name} place="head" />
      <Link className="pb-pipe-card-name" to="/pipeline/$id" params={{ id: row.id }}>
        {row.name}
      </Link>
      {row.due === null ? null : (
        <span className="pb-pipe-card-line" data-testid="card-due">
          <DueLine due={row.due} />
        </span>
      )}
      {row.nextStep === null ? null : (
        <span className="pb-pipe-card-line" data-testid="card-next">
          Next: {row.nextStep}
        </span>
      )}
      <span className="pb-pipe-card-line">{row.companyName}</span>
      <span className="pb-pipe-card-line">{sponsorText(row)}</span>
      <span className="pb-pipe-card-line">{labelOf(row.dealType)}</span>
      <span className="pb-pipe-card-line">
        {row.owner === null ? 'No deal lead' : row.owner.name}
      </span>
      <span className="pb-pipe-card-row">
        <Target deal={row} />
        <DaysInStage row={row} />
      </span>
      {flag === null ? null : (
        <span className="pb-pipe-card-flag" data-testid="fit-flag">
          {flag}
        </span>
      )}
    </li>
  );
}

function Column({
  stage,
  rows,
  index,
}: {
  stage: DealStage;
  rows: readonly OpportunityBoardRow[];
  index: number;
}): ReactNode {
  const name = humanizeState(stage);
  return (
    <li
      className="pb-pipe-column"
      data-testid={`pipeline-column-${stage}`}
      style={{ '--i': index } as CSSProperties}
    >
      <h3>
        <span>{name}</span>
        <span className="pb-pipe-count">{rows.length}</span>
      </h3>
      {rows.length === 0 ? (
        <p className="pb-pipe-empty">None</p>
      ) : (
        <ul className="pb-pipe-cards" aria-label={`${name} deals`}>
          {rows.map((r) => (
            <OpportunityCard key={r.id} row={r} />
          ))}
        </ul>
      )}
    </li>
  );
}

/**
 * The closed deals, with the fields of a card, as one open table after the board; the passed ones
 * stand under Decisions. A deal's days count from the move to Closed, not from the closing's close
 * date, which can differ, and a deal closed years ago is not stalled: the column says what it
 * counts. A deal brought in finished counts from its decision, and one without a decision date has
 * no days. A deal with no target commitment shows the placeholder with its reason.
 */
function ClosedTable({ rows }: { rows: readonly OpportunityRow[] }): ReactNode {
  return (
    <>
      <Subhead>Closed</Subhead>
      <TableWrap label="Closed" file="above">
        <table className="pb-table" aria-label="Closed">
          <thead>
            <tr>
              <th>Deal</th>
              <th>Company</th>
              <th>Sponsor and fund</th>
              <th>Deal type</th>
              <th className="num">Target</th>
              <th>Deal lead</th>
              <th className="num">Days since closed</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} data-testid={`opportunity-row-${r.id}`}>
                <td className="pb-nowrap">
                  <Link to="/pipeline/$id" params={{ id: r.id }}>
                    {r.name}
                  </Link>
                </td>
                <td className="pb-col-text">{r.companyName}</td>
                <td className="pb-col-text">{sponsorText(r)}</td>
                <td>{labelOf(r.dealType)}</td>
                {r.targetCommitment === null ? (
                  <td className="num is-missing">
                    <span aria-hidden="true">{MISSING}</span>
                    <span className="pb-cell-sub">Not recorded</span>
                  </td>
                ) : (
                  <NumCell>{formatMoneyMIn(r.targetCommitment, r.currency)}</NumCell>
                )}
                <td className="pb-nowrap">{r.owner === null ? 'No deal lead' : r.owner.name}</td>
                {isUndated(r) ? (
                  <td className="num is-missing">
                    <span aria-hidden="true">{MISSING}</span>
                    <span className="pb-cell-sub">No decision date</span>
                  </td>
                ) : (
                  <NumCell>{String(r.daysInStage)}</NumCell>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
    </>
  );
}

interface Counts {
  live: number;
  aging: number;
  closing: number;
  passed: number;
}

/** Counts of deals (never money): in flight, aging past the guide, at Closing, and Passed. */
function counts(rows: readonly OpportunityRow[]): Counts {
  const c: Counts = { live: 0, aging: 0, closing: 0, passed: 0 };
  for (const r of rows) {
    if (r.stage === 'Passed') c.passed += 1;
    else if (r.stage !== 'Closed') c.live += 1;
    if (r.stage === 'Closing') c.closing += 1;
    if (isAging(r.stage, r.daysInStage)) c.aging += 1;
  }
  return c;
}

function Board({
  deals,
  roles,
}: {
  deals: readonly OpportunityBoardRow[];
  roles: readonly string[];
}): ReactNode {
  const navigate = useNavigate();
  const [address, narrowBy] = useListAddress('deals');
  // With no words these are the deals themselves, asked once: the tiles count every deal either way.
  const found = useQuery({
    ...opportunitiesFoundQuery(address.q),
    placeholderData: keepPreviousData,
  });
  const canCreate = mayUse(roles, PIPELINE_ROLES.createOpportunity);
  const newBlocked = blockedTitle({ allowed: canCreate, roles: PIPELINE_ROLES.createOpportunity });
  const newReasonId = useId();
  // The card draws the deals in flight and the closed ones; the passed ones stand under Decisions,
  // so neither the card's count nor its filters read them.
  const onBoard = (every: readonly OpportunityBoardRow[]): OpportunityBoardRow[] =>
    every.filter((r) => r.stage !== 'Passed');
  const drawn = onBoard(deals);
  const asked = found.data?.items ?? deals;
  const rows = filterOpportunities(onBoard(asked), address);
  // Of those the words find, once they are found: until then every deal there is stands here.
  const passedToo =
    address.q === undefined || found.data === undefined
      ? 0
      : filterOpportunities(found.data.items, address).length - rows.length;
  const { columns, closed } = drawnOf(rows);
  const owners = ownerOptions(drawn);
  const dealTypes = dealTypeOptions(drawn);
  const owner = owners.find((o) => o.id === address.lead);
  const c = counts(deals);
  return (
    <>
      <PageHeader
        title="Pipeline"
        meta={META}
        actions={
          <>
            <Button
              size="small"
              appearance="primary"
              icon={<Add16Regular />}
              disabled={newBlocked !== null}
              {...(newBlocked === null
                ? {}
                : { title: newBlocked, 'aria-describedby': newReasonId })}
              onClick={() => void navigate({ to: '/pipeline/new' })}
            >
              New opportunity
            </Button>
            {/* A touch screen shows no title: the reason is in words beside the button too. */}
            {newBlocked === null ? null : (
              <span className="pb-meta" id={newReasonId}>
                {newBlocked}
              </span>
            )}
          </>
        }
      />
      <TabNav label="Pipeline" items={PIPELINE_TABS} />
      <div ref={balanceTiles} className="pb-tiles" data-testid="pipeline-tiles">
        <CountTile label="In pipeline" count={c.live} hint="Sourced through Closing" />
        <CountTile
          label="Aging"
          count={c.aging}
          hint="Longer in a stage than its guide"
          tone={c.aging > 0 ? 'watch' : undefined}
        />
        <CountTile label="At closing" count={c.closing} hint="Checklist and tie-out in progress" />
        <CountTile label="Passed" count={c.passed} hint="With their reason under Decisions" />
      </div>
      <Card testId="pipeline-card">
        <SectionHeader
          aside={found.isError ? undefined : `${rows.length} of ${plural(drawn.length, 'deal')}`}
        >
          Board
        </SectionHeader>
        <ListBar
          views="/pipeline"
          file={
            rows.length === 0
              ? null
              : tableFile(
                  'deals',
                  BOARD_FILE,
                  [...columns.values(), closed].flat(),
                  underFilters('deals', address, { lead: () => owner?.name }),
                )
          }
          busy={isBehind(found)}
        >
          <ListSearch words={address.q} narrowBy={narrowBy} placeholder="Search deals" />
          <FilterField
            id="pipeline-owner"
            className="pb-pipe-filter"
            label="Deal lead"
            all="All deal leads"
            options={owners.map((o) => ({ value: o.id, label: o.name }))}
            value={address.lead ?? ''}
            onPick={(lead) => narrowBy({ lead })}
          />
          <Field>
            <Label htmlFor="pipeline-deal-type">Deal type</Label>
            <Dropdown
              id="pipeline-deal-type"
              className="pb-pipe-filter"
              value={address.dealType === undefined ? 'All deal types' : labelOf(address.dealType)}
              selectedOptions={[address.dealType ?? '']}
              onOptionSelect={(_e, d) => narrowBy({ dealType: d.optionValue ?? '' })}
            >
              <Option value="">All deal types</Option>
              {dealTypes.map((code) => (
                <Option key={code} value={code} text={labelOf(code)}>
                  {labelOf(code)}
                </Option>
              ))}
            </Dropdown>
          </Field>
        </ListBar>
        {found.isError ? (
          <UnavailableState
            inline
            error={found.error}
            subject="The deals of this search"
            errorTitle="The search could not be done"
            testId="pipeline-search-unavailable"
          />
        ) : deals.length === 0 ? (
          <>
            <EmptyState
              title="No opportunities yet"
              detail="Deals appear here once the deal team logs a new opportunity."
              testId="pipeline-empty"
            />
            <AddFilesLine />
          </>
        ) : drawn.length === 0 ? (
          <EmptyState
            title="No deal is in flight or closed"
            detail="Every deal on record was passed: Decisions lists them with their reason."
            testId="pipeline-empty"
          />
        ) : rows.length === 0 ? (
          <EmptyState
            title="No deals match these filters"
            detail="Try the start of another word, another deal lead or another deal type."
            testId="pipeline-empty"
          />
        ) : (
          <>
            <ol className="pb-pipe-board" data-testid="pipeline-board" aria-label="Pipeline board">
              {[...columns].map(([stage, deals], i) => (
                <Column key={stage} stage={stage} rows={deals} index={i} />
              ))}
            </ol>
            {rows.some((r) => fitFlagText(r.fitFlags) !== null) ? (
              <p className="pb-meta pb-pipe-note" data-testid="pipeline-fit-note">
                {FIT_FLAG_NOTE}
              </p>
            ) : null}
            {closed.length === 0 ? null : <ClosedTable rows={closed} />}
          </>
        )}
        {address.q === undefined || passedToo === 0 ? null : (
          <p className="pb-meta pb-pipe-note" data-testid="pipeline-passed-too">
            {passedToo === 1
              ? 'One deal we passed on matches too'
              : `${passedToo} deals we passed on match too`}
            : see{' '}
            <Link to="/pipeline/decisions" search={{ q: address.q, decision: 'passed' }}>
              Decisions
            </Link>
            .
          </p>
        )}
      </Card>
      <WorkflowSpec
        machine={dealStageMachine}
        title="Deal stages"
        summary="How a deal moves between stages"
        detail="Every deal moves from sourcing to close through these stages, with the IC gate and the closing checks in the table."
      />
    </>
  );
}

/**
 * The pipeline board (docs/04 M5): one column per live stage in the order of docs/18 section 4, a
 * card per deal with its days in stage against the aging guide, then the closed deals as a table
 * with the same fields; filters by deal lead and deal type over both, the way in to a new
 * opportunity for the deal team, and how a deal moves between stages, folded. The deals that were
 * passed stand under Decisions.
 */
export function PipelinePage(): ReactNode {
  const me = useQuery(meQuery);
  const board = useQuery(everyOpportunityQuery);
  if (board.isPending) return <PageSkeleton tiles={4} rows={8} />;
  if (board.isError) {
    return (
      <>
        <PageHeader title="Pipeline" meta={META} />
        <UnavailableState
          card
          error={board.error}
          subject="The pipeline board"
          errorTitle="Pipeline board unavailable"
          testId="pipeline-unavailable"
        />
      </>
    );
  }
  return <Board deals={board.data.items} roles={me.data?.roles ?? []} />;
}
