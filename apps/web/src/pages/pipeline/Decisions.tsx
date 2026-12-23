import type { ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Button } from '@fluentui/react-components';
import { decisionWord } from '@pb/contracts';
import type { DecisionList, DecisionRow, ListAddress } from '@pb/contracts';
import { PIPELINE_TABS } from '../../app/nav.js';
import { DayFilter } from '../../components/DayFilter.js';
import { FilterField } from '../../components/FilterFields.js';
import { ListBar } from '../../components/ListBar.js';
import { ListSearch } from '../../components/ListSearch.js';
import { TableWrap } from '../../components/TableWrap.js';
import { UnavailableState } from '../../components/UnavailableState.js';
import {
  Badge,
  Card,
  EmptyState,
  NumCell,
  PageHeader,
  RowsSkeleton,
  SectionHeader,
  TabNav,
} from '../../components/ui.js';
import { formatDate, formatMoneyMIn, labelOf, MISSING, plural } from '../../lib/format.js';
import { useListAddress } from '../../lib/list-address.js';
import type { NarrowBy } from '../../lib/list-address.js';
import { everyRow, isBehind } from '../../lib/pages.js';
import { tableFile, underFilters } from '../../lib/table-file.js';
import { AddFilesLine } from '../book/AddFilesLine.js';
import { CommitteeCard } from './Committee.js';
import { decisionsPage, decisionsQuery } from './deal-api.js';
import { DECISIONS } from './deal-files.js';
import { DECISION, undatedWords, voteCounts, whyDecided } from './deal-words.js';
import { decisionSearch, NO_DECISION_SEARCH } from './pipeline.js';
import './pipeline.css';

const META =
  'Every decision of the committee and every deal we passed on, with who decided, the reason and the conditions.';

/** The conditions of an approval one under the other; whatever else says why, in one line. */
function Why({ row }: { row: DecisionRow }): ReactNode {
  if (row.decision === 'passed' || row.conditions.length === 0) return whyDecided(row) ?? '';
  return (
    <ul className="pb-list">
      {row.conditions.map((condition, i) => (
        <li key={i}>{condition}</li>
      ))}
    </ul>
  );
}

/**
 * The day it was decided. A deal brought in finished without that day had been decided by the day
 * it was recorded here, and the cell says no more than that.
 */
function DayCell({ decidedOn, recordedOn }: DecisionRow): ReactNode {
  if (decidedOn !== null) return <td className="pb-col-fit">{formatDate(decidedOn)}</td>;
  if (recordedOn === null)
    return <td className="pb-col-fit is-missing">{undatedWords(recordedOn)}</td>;
  return (
    <td
      className="pb-col-fit"
      title={`Its day was not given: it was decided by ${formatDate(recordedOn)}, when it was recorded here`}
    >
      {undatedWords(recordedOn)}
    </td>
  );
}

function Rows({ rows }: { rows: readonly DecisionRow[] }): ReactNode {
  return (
    <TableWrap label="Decisions" tall file="above">
      <table className="pb-table" aria-label="Decisions">
        <thead>
          <tr>
            <th className="pb-col-fit">Decided on</th>
            <th>Deal</th>
            <th>Sponsor</th>
            <th className="pb-col-fit">Decision</th>
            <th className="num">Amount</th>
            <th>Reason or conditions</th>
            <th className="pb-col-fit">Votes</th>
            <th className="pb-col-fit">Recorded by</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} data-testid={`decision-row-${r.id}`}>
              <DayCell {...r} />
              <td className="pb-col-text">
                <Link to="/pipeline/$id" params={{ id: r.opportunityId }}>
                  {r.dealName}
                </Link>
                <span className="pb-cell-sub">
                  {r.companyName}, {labelOf(r.dealType)}
                </span>
              </td>
              <td className="pb-col-text">
                <Link to="/sponsors/$id" params={{ id: r.sponsor.id }}>
                  {r.sponsor.name}
                </Link>
              </td>
              <td className="pb-col-fit">
                <Badge tone={DECISION[r.decision].tone}>{DECISION[r.decision].text}</Badge>
              </td>
              <NumCell>{formatMoneyMIn(r.amount, r.currency)}</NumCell>
              <td className="pb-col-text">
                <Why row={r} />
              </td>
              <td className="pb-col-fit">{r.votes === null ? '' : voteCounts(r.votes)}</td>
              <td className="pb-col-fit">{r.by?.name ?? MISSING}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </TableWrap>
  );
}

const WORDS = decisionWord.options.map((value) => ({ value, label: DECISION[value].text }));

/** The search over the decisions, and what there is to search by once it is read. */
function Search({
  list,
  isOld,
  address,
  narrowBy,
}: {
  list: DecisionList | undefined;
  /** Whether the rows are still those of another search. */
  isOld: boolean;
  address: ListAddress<'decisions'>;
  narrowBy: NarrowBy<'decisions'>;
}): ReactNode {
  const sponsors = list?.sponsors ?? [];
  const file =
    list === undefined || list.items.length === 0
      ? null
      : tableFile(
          'decisions',
          DECISIONS,
          () => everyRow([list], (cursor) => decisionsPage(decisionSearch(address), cursor)),
          underFilters('decisions', address, {
            sponsor: (id) => sponsors.find((s) => s.id === id)?.name,
            decision: (value) => DECISION[value].text,
          }),
        );
  return (
    <ListBar
      views="/pipeline/decisions"
      file={file}
      busy={isOld}
      action={
        <Button
          size="small"
          disabled={Object.keys(address).length === 0}
          onClick={() => narrowBy(NO_DECISION_SEARCH)}
        >
          Clear search
        </Button>
      }
    >
      <ListSearch
        label="Deal, company or words"
        className="pb-pipe-filter"
        words={address.q}
        narrowBy={narrowBy}
      />
      <FilterField
        id="decision-word"
        className="pb-pipe-filter"
        label="Decision"
        all="All decisions"
        options={WORDS}
        value={address.decision ?? ''}
        onPick={(decision) => narrowBy({ decision })}
      />
      <FilterField
        id="decision-sponsor"
        className="pb-pipe-filter"
        label="Sponsor"
        all="All sponsors"
        options={sponsors.map((s) => ({ value: s.id, label: s.name }))}
        value={address.sponsor ?? ''}
        onPick={(sponsor) => narrowBy({ sponsor })}
      />
      <FilterField
        id="decision-reason"
        className="pb-pipe-filter"
        label="Reason of a pass"
        all="All reasons"
        options={(list?.passReasons ?? []).map((code) => ({ value: code, label: labelOf(code) }))}
        value={address.reason ?? ''}
        onPick={(reason) => narrowBy({ reason })}
      />
      <DayFilter
        id="decision-from"
        label="Decided from"
        day={address.from}
        onDay={(from) => narrowBy({ from })}
      />
      <DayFilter
        id="decision-to"
        label="Decided to"
        day={address.to}
        onDay={(to) => narrowBy({ to })}
      />
    </ListBar>
  );
}

function Found({ list }: { list: DecisionList }): ReactNode {
  if (list.items.length === 0)
    return (
      <EmptyState
        title="No decision matches this search"
        detail="Try part of the deal or company name, another sponsor or reason, or a wider range of dates."
        testId="decisions-none-found"
      />
    );
  return (
    <>
      <Rows rows={list.items} />
      {list.found > list.items.length ? (
        <p className="pb-meta pb-pipe-note" data-testid="decisions-truncated">
          Showing the {list.items.length} newest of {list.found}; narrow the search to see the rest,
          or download them all.
        </p>
      ) : null}
    </>
  );
}

/**
 * Every decision (docs/04 M5): what the committee decided on each deal and every pass, searched by
 * name, sponsor, answer, reason and day; and, under them, who decides on a deal.
 */
export function DecisionsPage(): ReactNode {
  const [address, narrowBy] = useListAddress('decisions');
  const found = useQuery({
    ...decisionsQuery(decisionSearch(address)),
    placeholderData: keepPreviousData,
  });
  const list = found.data;
  return (
    <>
      <PageHeader title="Pipeline" meta={META} />
      <TabNav label="Pipeline" items={PIPELINE_TABS} />
      <Card testId="decisions">
        <SectionHeader
          aside={
            list === undefined || list.total === 0
              ? undefined
              : `${list.found} of ${plural(list.total, 'decision')}`
          }
        >
          Decisions
        </SectionHeader>
        {list?.total === 0 ? (
          <>
            <EmptyState
              title="No decision is on record yet"
              detail="Each decision of the committee and each deal we pass on is listed here with its reason. Old deals come with their answer in the Deals sheet."
              testId="decisions-empty"
            />
            <AddFilesLine without={['deal']} />
          </>
        ) : (
          <>
            <Search list={list} isOld={isBehind(found)} address={address} narrowBy={narrowBy} />
            {found.isError ? (
              <UnavailableState
                inline
                error={found.error}
                subject="The decisions"
                testId="decisions-unavailable"
              />
            ) : list === undefined ? (
              <RowsSkeleton rows={5} label="Reading the decisions" />
            ) : (
              <Found list={list} />
            )}
          </>
        )}
      </Card>
      <CommitteeCard />
    </>
  );
}
