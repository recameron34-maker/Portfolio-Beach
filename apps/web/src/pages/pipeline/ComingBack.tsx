import type { ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import type { ComingBackList, ComingBackRow } from '@pb/contracts';
import { PIPELINE_TABS } from '../../app/nav.js';
import { TableWrap } from '../../components/TableWrap.js';
import { UnavailableState } from '../../components/UnavailableState.js';
import { ActionStatus } from '../../components/WorkflowActions.js';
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
import { formatDate, formatMoneyMIn, MISSING, plural } from '../../lib/format.js';
import { tableFile } from '../../lib/table-file.js';
import { useActionLog } from '../../lib/workflow.js';
import type { ActionLog } from '../../lib/workflow.js';
import { AddFilesLine } from '../book/AddFilesLine.js';
import { useMay } from '../book/may.js';
import { EditRecordButton } from '../book/RecordButton.js';
import { comingBackQuery } from './deal-api.js';
import { comingBackColumns } from './deal-files.js';
import { lastDecisionWords, rateWords, wantedWords, whenWords } from './deal-words.js';
import './pipeline.css';

const META =
  'When each manager is expected to raise its next fund, how much of the last one is invested, who decided then and what they wanted to see.';

function NextDeal({ row }: { row: ComingBackRow }): ReactNode {
  if (row.nextDeal !== null)
    return (
      <Link to="/pipeline/$id" params={{ id: row.nextDeal.id }}>
        {row.nextDeal.name}
      </Link>
    );
  return <span className="pb-meta">Not here yet</span>;
}

/** The funds and when their managers come back; the page of one sponsor does not name it in each row. */
export function ComingBackTable({
  rows,
  asOf,
  list = 'coming_back',
  onSaid,
}: {
  rows: readonly ComingBackRow[];
  /** The day the rows are of. */
  asOf: string;
  list?: 'coming_back' | 'sponsor.coming_back';
  /** Says what came of an edit of a fund, in the page's one status line. */
  onSaid: ActionLog['record'];
}): ReactNode {
  const mayEnter = useMay('enter');
  const withSponsor = list === 'coming_back';
  return (
    <TableWrap
      label="Funds coming back"
      file={tableFile(list, comingBackColumns(withSponsor), rows, { asOf })}
    >
      <table className="pb-table" aria-label="Funds coming back">
        <thead>
          <tr>
            <th className="pb-col-fit">Next fund expected</th>
            <th>Fund</th>
            {withSponsor ? <th>Sponsor</th> : null}
            <th className="num">Share invested</th>
            <th className="num">Our commitment</th>
            <th>Decided last time</th>
            <th>What they wanted to see</th>
            <th>The next deal</th>
            {mayEnter ? <th className="pb-col-fit">Actions</th> : null}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const when = whenWords(r);
            const decided = lastDecisionWords(r.lastDecision, r.decidedBy);
            return (
              <tr key={r.fund.id} data-testid={`coming-back-${r.fund.id}`}>
                <td className={r.when === 'unknown' ? 'pb-col-fit is-missing' : 'pb-col-fit'}>
                  {r.when === 'unknown' ? (
                    <>
                      {MISSING}
                      <span className="pb-cell-sub">No month on record</span>
                    </>
                  ) : (
                    <Badge tone={when.tone}>{when.text}</Badge>
                  )}
                </td>
                <td className="pb-col-text">
                  {r.fund.name}
                  <span className="pb-cell-sub">
                    {r.vintage === null ? 'Vintage not on record' : `Vintage ${r.vintage}`}
                  </span>
                </td>
                {withSponsor ? (
                  <td className="pb-col-text">
                    <Link to="/sponsors/$id" params={{ id: r.sponsor.id }}>
                      {r.sponsor.name}
                    </Link>
                  </td>
                ) : null}
                <td className={r.investedShare === null ? 'num is-missing' : 'num'}>
                  {rateWords(r.investedShare)}
                  {r.investedAsOf === null ? null : (
                    <span className="pb-cell-sub">{formatDate(r.investedAsOf)}</span>
                  )}
                </td>
                <NumCell>{formatMoneyMIn(r.ourCommitment, r.currency)}</NumCell>
                <td className="pb-col-text">
                  {r.lastDecision === null ? (
                    (decided ?? MISSING)
                  ) : (
                    <Link to="/pipeline/$id" params={{ id: r.lastDecision.opportunityId }}>
                      {decided}
                    </Link>
                  )}
                </td>
                <td className="pb-col-text">
                  {wantedWords(r.wantedToSee, r.lastDecision) ?? MISSING}
                </td>
                <td className="pb-col-text">
                  <NextDeal row={r} />
                </td>
                {mayEnter ? (
                  <td className="pb-col-fit">
                    <EditRecordButton
                      kind="fund"
                      id={r.fund.id}
                      name={r.fund.name}
                      beginAt="nextRaise"
                      label={`Edit ${r.fund.name}`}
                      quiet
                      onSaid={onSaid}
                    />
                  </td>
                ) : null}
              </tr>
            );
          })}
        </tbody>
      </table>
    </TableWrap>
  );
}

/** How many are due or come within the months the team looks ahead, in words. */
function aheadWords({ items, soonMonths }: ComingBackList): string {
  const near = items.filter((r) => r.when === 'due' || r.when === 'soon').length;
  return near === 0
    ? `None within ${plural(soonMonths, 'month')}`
    : `${near} now or within ${plural(soonMonths, 'month')}`;
}

/** The funds whose managers come back to the market (docs/04 M5), the nearest first. */
export function ComingBackPage(): ReactNode {
  const list = useQuery(comingBackQuery);
  const log = useActionLog();
  const mayEnter = useMay('enter');
  return (
    <>
      <PageHeader title="Pipeline" meta={META} />
      <TabNav label="Pipeline" items={PIPELINE_TABS} />
      <Card testId="coming-back">
        <SectionHeader
          aside={
            list.data === undefined || list.data.items.length === 0
              ? undefined
              : aheadWords(list.data)
          }
        >
          Coming back to market
        </SectionHeader>
        <ActionStatus latest={log.latest} testId="coming-back-status" />
        {list.isPending ? (
          <RowsSkeleton rows={5} label="Reading the funds" />
        ) : list.isError ? (
          <UnavailableState
            inline
            error={list.error}
            subject="The funds that come back"
            testId="coming-back-unavailable"
          />
        ) : list.data.items.length === 0 ? (
          <>
            <EmptyState
              title="No fund we committed to, and none with a next raise, is on record"
              detail={
                mayEnter
                  ? 'Give a fund the month its next raise is expected, how much of it is invested and what the committee wanted to see: in the Funds sheet, or by editing the fund.'
                  : 'Each fund stands here with the month its next raise is expected, how much of it is invested and what the committee wanted to see.'
              }
              testId="coming-back-empty"
            />
            <AddFilesLine />
          </>
        ) : (
          <>
            <ComingBackTable rows={list.data.items} asOf={list.data.asOf} onSaid={log.record} />
            <p className="pb-note">
              {mayEnter
                ? 'A month, a share or a wish that is missing here is added in the Funds sheet, or by editing the fund. '
                : ''}
              When a deal for the next fund is logged, name the fund before it, and the record of
              that fund stands beside the deal.
            </p>
          </>
        )}
      </Card>
    </>
  );
}
