import type { ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Button, Dropdown, Label, Option } from '@fluentui/react-components';
import type { ClosingMonth, ClosingMonthRow } from '@pb/contracts';
import { PIPELINE_TABS } from '../../app/nav.js';
import { describeActionError } from '../../app/mutations.js';
import { meQuery } from '../../app/queries.js';
import { TableWrap } from '../../components/TableWrap.js';
import { UnavailableState } from '../../components/UnavailableState.js';
import { ActionStatus } from '../../components/WorkflowActions.js';
import {
  Badge,
  Card,
  EmptyState,
  Field,
  NumCell,
  PageHeader,
  RowsSkeleton,
  SectionHeader,
  TabNav,
  Toolbar,
} from '../../components/ui.js';
import { dayOf } from '../../lib/day.js';
import { formatDate, formatMoneyMIn, formatMonthYear, joinList, plural } from '../../lib/format.js';
import { useListAddress } from '../../lib/list-address.js';
import { isBehind } from '../../lib/pages.js';
import { closingTone, humanizeState } from '../../lib/states.js';
import { tableFile, underFilters } from '../../lib/table-file.js';
import { resultSuffix, useActionLog } from '../../lib/workflow.js';
import type { ActionLog } from '../../lib/workflow.js';
import { lowerFirst } from '../book/book.js';
import { DownloadButton } from '../book/DownloadButton.js';
import { closedTo, closingMemo, closingMonthQuery, useConfirmClosing } from './deal-api.js';
import { CLOSINGS } from './deal-files.js';
import { lookedAtWords } from './deal-words.js';
import './pipeline.css';

const META =
  'The closings of a month, each to be looked at once and confirmed: the date, the amount and the vehicles.';

const monthWords = (month: string): string => formatMonthYear(`${month}-01`);

/** Operations say on the closing itself first that the papers and the money are in. */
const waitsFor = (row: ClosingMonthRow): string | null =>
  row.state === 'OpsConfirmed' ? null : 'After operations confirm it';

/** What the look at a closing says now: still right, changed since, or not looked at. */
function LookedAt({ row }: { row: ClosingMonthRow }): ReactNode {
  const { confirmed } = row;
  const by = confirmed === null ? null : `${confirmed.by.name}, ${formatDate(dayOf(confirmed.at))}`;
  const beside =
    confirmed === null
      ? waitsFor(row)
      : confirmed.isCurrent
        ? by
        : `${by} confirmed ${formatDate(confirmed.closedOn)}, ${formatMoneyMIn(confirmed.commitmentAmount, row.currency)}`;
  return (
    <>
      <Badge tone={confirmed?.isCurrent === true ? 'good' : 'watch'}>{lookedAtWords(row)}</Badge>
      {beside === null ? null : <span className="pb-cell-sub">{beside}</span>}
    </>
  );
}

function ConfirmButton({
  row,
  closed,
  log,
}: {
  row: ClosingMonthRow;
  closed: string | null;
  log: ActionLog;
}): ReactNode {
  const confirm = useConfirmClosing();
  const why = closed ?? waitsFor(row);
  return (
    <Button
      size="small"
      appearance="outline"
      aria-label={`Confirm, ${row.dealName}`}
      disabled={why !== null || confirm.isPending}
      {...(why === null ? {} : { title: why })}
      onClick={() =>
        confirm.mutate(
          {
            id: row.closingId,
            body: { closeDate: row.closeDate, commitmentAmount: row.commitmentAmount },
          },
          {
            onSuccess: () =>
              log.record('good', `${row.dealName} confirmed for the month ${resultSuffix()}`),
            onError: (error) =>
              log.record('bad', `Confirm ${row.dealName}: ${describeActionError(error)}`),
          },
        )
      }
    >
      Confirm
    </Button>
  );
}

function Rows({
  list: { month, items },
  isOld,
  closed,
  log,
}: {
  list: ClosingMonth;
  /** Whether another month was chosen and is not here yet. */
  isOld: boolean;
  /** Why the reader may confirm none of them; null when they may. */
  closed: string | null;
  log: ActionLog;
}): ReactNode {
  return (
    <TableWrap
      label="Closings of the month"
      file={tableFile('closings', CLOSINGS, items, underFilters('closings', { month }))}
      busy={isOld}
    >
      <table className="pb-table" aria-label="Closings of the month">
        <thead>
          <tr>
            <th className="pb-col-fit">Close date</th>
            <th>Deal</th>
            <th>Sponsor</th>
            <th className="num">Commitment</th>
            <th>Vehicles</th>
            <th className="pb-col-fit">Closing</th>
            <th className="pb-col-fit">Looked at</th>
            <th className="pb-col-fit">Actions</th>
          </tr>
        </thead>
        <tbody>
          {items.map((r) => (
            <tr key={r.closingId} data-testid={`closing-month-${r.closingId}`}>
              <td className="pb-col-fit">{formatDate(r.closeDate)}</td>
              <td className="pb-col-text">
                {r.opportunityId === null ? (
                  r.dealName
                ) : (
                  <Link to="/pipeline/$id/closing" params={{ id: r.opportunityId }}>
                    {r.dealName}
                  </Link>
                )}
                <span className="pb-cell-sub">{r.companyName}</span>
              </td>
              <td className="pb-col-text">
                <Link to="/sponsors/$id" params={{ id: r.sponsor.id }}>
                  {r.sponsor.name}
                </Link>
              </td>
              <NumCell>{formatMoneyMIn(r.commitmentAmount, r.currency)}</NumCell>
              <td className="pb-col-text">
                {r.vehicles.length === 0 ? 'None on record' : joinList(r.vehicles)}
              </td>
              <td className="pb-col-fit">
                <Badge tone={closingTone(r.state)}>{humanizeState(r.state)}</Badge>
              </td>
              <td className="pb-col-fit">
                <LookedAt row={r} />
              </td>
              <td className="pb-col-fit">
                <span className="pb-command-buttons">
                  {r.confirmed?.isCurrent === true ? null : (
                    <ConfirmButton row={r} closed={closed} log={log} />
                  )}
                  <DownloadButton
                    isSmall
                    label="Memo"
                    about={r.dealName}
                    making="Making the memo"
                    file={closingMemo(r.closingId)}
                    onSaid={log.record}
                  />
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </TableWrap>
  );
}

function MonthChoice({
  list,
  onChange,
}: {
  list: ClosingMonth;
  onChange: (month: string) => void;
}): ReactNode {
  return (
    <Toolbar>
      <Field>
        <Label htmlFor="closing-month">Month</Label>
        <Dropdown
          id="closing-month"
          className="pb-pipe-filter"
          value={monthWords(list.month)}
          selectedOptions={[list.month]}
          onOptionSelect={(_e, d) => onChange(d.optionValue ?? '')}
        >
          {list.months.map(({ month, closings, open }) => {
            const text = `${monthWords(month)}: ${plural(closings, 'closing')}${open === 0 ? '' : `, ${open} to confirm`}`;
            return (
              <Option key={month} value={month} text={text}>
                {text}
              </Option>
            );
          })}
        </Dropdown>
      </Field>
    </Toolbar>
  );
}

/** The closings of a month, each for a person to look at and confirm (docs/04 M8). */
export function ClosingMonthPage(): ReactNode {
  const me = useQuery(meQuery);
  const log = useActionLog();
  const [{ month = '' }, narrowBy] = useListAddress('closings');
  const list = useQuery({ ...closingMonthQuery(month), placeholderData: keepPreviousData });
  const open = list.data?.items.filter((r) => r.confirmed?.isCurrent !== true).length ?? 0;
  const closed = closedTo(me.data?.roles ?? [], 'POST', '/closings/{id}/confirmations');
  return (
    <>
      <PageHeader title="Pipeline" meta={META} />
      <TabNav label="Pipeline" items={PIPELINE_TABS} />
      <Card testId="closing-month">
        <SectionHeader
          aside={
            list.data === undefined || list.data.items.length === 0
              ? undefined
              : `${plural(list.data.items.length, 'closing')}, ${open === 0 ? 'all confirmed' : `${open} to confirm`}`
          }
        >
          {list.data === undefined
            ? 'Closings by month'
            : `Closings in ${monthWords(list.data.month)}`}
        </SectionHeader>
        <ActionStatus latest={log.latest} testId="closing-month-status" />
        {list.isPending ? (
          <RowsSkeleton rows={4} label="Reading the closings" />
        ) : list.isError ? (
          <UnavailableState
            inline
            error={list.error}
            subject="The closings of the month"
            testId="closing-month-unavailable"
          />
        ) : list.data.months.length === 0 ? (
          <>
            <EmptyState
              title="No deal has closed yet"
              detail="When a deal reaches its closing, it stands here in the month it closes, for somebody to confirm."
              testId="closing-month-empty"
            />
            <p className="pb-meta">
              <Link to="/pipeline">Open the board</Link> to see which deals are on their way.
            </p>
          </>
        ) : (
          <>
            <MonthChoice list={list.data} onChange={(chosen) => narrowBy({ month: chosen })} />
            {list.data.items.length === 0 ? (
              <EmptyState
                title={`No closing in ${monthWords(list.data.month)}`}
                detail="Choose another month."
                testId="closing-month-none"
              />
            ) : (
              <Rows list={list.data} isOld={isBehind(list)} closed={closed} log={log} />
            )}
            <p className="pb-note">
              To confirm is to say that the date, the amount and the vehicles are right as they
              stand. When the date or the amount changes later, the closing is to confirm again.
              {closed === null ? '' : ` Confirming ${lowerFirst(closed)}.`}
            </p>
          </>
        )}
      </Card>
    </>
  );
}
