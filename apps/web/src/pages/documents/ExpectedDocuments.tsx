import { useId, useState } from 'react';
import type { ComponentProps, ReactNode } from 'react';
import { Link, useSearch } from '@tanstack/react-router';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Button, Dropdown, Input, Label, Option } from '@fluentui/react-components';
import type { ExpectedDocument } from '@pb/contracts';
import { describeActionError, useGenerateExpectedDocuments } from '../../app/mutations.js';
import { DOCUMENTS_TABS } from '../../app/nav.js';
import {
  expectedDocumentsPage,
  expectedDocumentsQuery,
  LIST_LIMIT,
  meQuery,
} from '../../app/queries.js';
import type { ExpectedDocumentFilters } from '../../app/queries.js';
import { DayFilter } from '../../components/DayFilter.js';
import { ListBar } from '../../components/ListBar.js';
import { TableWrap } from '../../components/TableWrap.js';
import { UnavailableState } from '../../components/UnavailableState.js';
import {
  Badge,
  Card,
  EmptyState,
  Field,
  PageHeader,
  PageSkeleton,
  RowsSkeleton,
  SectionHeader,
  SimulatedBadge,
  TabNav,
} from '../../components/ui.js';
import { ActionStatus } from '../../components/WorkflowActions.js';
import { formatDate, MISSING, plural } from '../../lib/format.js';
import { useListAddress } from '../../lib/list-address.js';
import { everyRow, isBehind } from '../../lib/pages.js';
import { expectedStatusTone } from '../../lib/states.js';
import { tableFile, underFilters } from '../../lib/table-file.js';
import { resultSuffix, useActionLog } from '../../lib/workflow.js';
import { EXPECTED } from './document-files.js';
import { LateByManager } from './LateByManager.js';
import {
  ageTitle,
  docTypeLabel,
  EXPECTED_META,
  EXPECTED_STATUSES,
  expectedWord,
  followedText,
  generateResultText,
  mayGenerate,
  mayRemind,
  NOTHING_EXPECTED,
  olderQuarter,
  quarterEndProblem,
} from './documents.js';
import './documents.css';

/**
 * From when on quarters are followed, and for operations the way to open one from before that: a
 * quarter whose reports are still wanted although the book was only begun later.
 */
function QuartersCard({ from, isOps }: { from: string | null; isOps: boolean }): ReactNode {
  const inputId = useId();
  const [picked, setPicked] = useState<string | null>(null);
  const periodEnd = picked ?? olderQuarter(from);
  const log = useActionLog();
  const generator = useGenerateExpectedDocuments();
  const problem = quarterEndProblem(periodEnd, from);
  const busy = generator.isPending;

  const open = (): void => {
    if (problem !== null) return;
    generator.mutate(
      { periodEnd: periodEnd.trim() },
      {
        onSuccess: (result) =>
          log.record('good', `${generateResultText(result)} ${resultSuffix()}`),
        onError: (error) => log.record('bad', `Open the quarter: ${describeActionError(error)}`),
      },
    );
  };

  return (
    <Card testId="expected-quarters">
      <SectionHeader>Quarters followed</SectionHeader>
      <p className="pb-meta">{followedText(from)}</p>
      {isOps ? (
        <>
          <div className="pb-documents-form">
            <div className="pb-field">
              <Label htmlFor={inputId}>An older quarter, by its last day</Label>
              <Input
                id={inputId}
                type="date"
                className="pb-documents-filter"
                value={periodEnd}
                disabled={busy}
                onChange={(_e, d) => setPicked(d.value)}
              />
            </div>
            <span className="pb-actions">
              <Button
                size="small"
                disabledFocusable={problem !== null || busy}
                {...(problem === null ? {} : { title: problem })}
                onClick={open}
              >
                Open this quarter
              </Button>
              <SimulatedBadge />
            </span>
          </div>
          <ActionStatus latest={log.latest} testId="expected-action-status" />
        </>
      ) : null}
    </Card>
  );
}

/**
 * What a paper is about: the company, or the fund, with its number after it and under it the
 * vehicle of ours it is for.
 */
function SubjectCell({ row }: { row: ExpectedDocument }): ReactNode {
  return (
    <td className="pb-documents-subject">
      {row.investmentId !== null ? (
        <Link to="/portfolio/$id" params={{ id: row.investmentId }}>
          {row.sponsorFundName ?? row.companyName ?? MISSING}
        </Link>
      ) : (
        <Link to="/sponsors/$id" params={{ id: row.sponsorId }}>
          {row.sponsorFundName ?? MISSING}
        </Link>
      )}
      {row.investmentNumber === null ? null : (
        <>
          {' '}
          <span className="pb-key">{row.investmentNumber}</span>
        </>
      )}
      {row.vehicleName === null ? null : (
        <span className="pb-cell-sub pb-meta">{row.vehicleName}</span>
      )}
    </td>
  );
}

/** "-45": the days from the due date, signed, for the timing's title. */
function signedDays(ageDays: number): string {
  return ageDays > 0 ? `+${ageDays}` : String(ageDays);
}

/** What answered the line: a document to open, or figures that are on record without one. */
function AnswerCell({ row }: { row: ExpectedDocument }): ReactNode {
  if (row.receivedDocumentId === null)
    return row.receivedOn === null ? (
      <td className="is-missing">{MISSING}</td>
    ) : (
      <td>Figures on record since {formatDate(row.receivedOn)}</td>
    );
  return (
    <td>
      <Link to="/documents/$id" params={{ id: row.receivedDocumentId }}>
        Open document
      </Link>
      {row.fundOnly ? (
        <span className="pb-cell-sub pb-meta">Names the fund, not whose account it is</span>
      ) : null}
    </td>
  );
}

export function ExpectedTable({
  items,
  busy,
  file,
  ofOne = false,
}: Pick<ComponentProps<typeof TableWrap>, 'file'> & {
  items: readonly ExpectedDocument[];
  busy: boolean;
  /** Every line is about the same position, whose page this stands on. */
  ofOne?: boolean;
}): ReactNode {
  return (
    <TableWrap label="Expected documents" busy={busy} file={file}>
      <table
        className="pb-table pb-documents-expected"
        aria-label="Expected documents"
        data-testid="expected-table"
      >
        <thead>
          <tr>
            {ofOne ? null : <th>Company or fund</th>}
            <th>Type</th>
            <th>Period</th>
            <th>Due</th>
            <th>Status</th>
            <th className="num">Timing</th>
            <th>Document</th>
          </tr>
        </thead>
        <tbody>
          {items.map((row) => (
            <tr key={row.id}>
              {ofOne ? null : <SubjectCell row={row} />}
              <td className="pb-nowrap">{docTypeLabel(row.docType)}</td>
              <td className="pb-nowrap">{formatDate(row.periodEnd)}</td>
              <td className="pb-nowrap">
                {formatDate(row.dueDate)}
                {row.usualOn === null || row.status === 'received' ? null : (
                  <span className="pb-cell-sub pb-meta">usually {formatDate(row.usualOn)}</span>
                )}
              </td>
              <td>
                <Badge tone={expectedStatusTone(row.status)}>{expectedWord(row.status)}</Badge>
              </td>
              <td className="num" title={`${signedDays(row.ageDays)} days from the due date`}>
                {ageTitle(row)}
                {row.reminded === null || row.status === 'received' ? null : (
                  <span className="pb-cell-sub pb-meta" title={`${row.reminded.by} asked for it`}>
                    asked {formatDate(row.reminded.on)}
                  </span>
                )}
              </td>
              <AnswerCell row={row} />
            </tr>
          ))}
        </tbody>
      </table>
    </TableWrap>
  );
}

/**
 * The tracker: every line the reader may see, newest due date first, judged on the as-of day (the
 * API's today unless set). Every page of it says from which quarter on they are followed, which
 * the card below it tells.
 */
function Tracker({ isOps }: { isOps: boolean }): ReactNode {
  const statusId = useId();
  const [address, narrowBy] = useListAddress('expected');
  const filters: ExpectedDocumentFilters = {
    periodEnd: address.period,
    status: address.status,
    asOf: address.asOf,
  };
  const q = useQuery({ ...expectedDocumentsQuery(filters), placeholderData: keepPreviousData });
  const narrowed = address.period !== undefined || address.status !== undefined;
  const page = q.data;
  const file =
    page === undefined || page.items.length === 0
      ? null
      : tableFile(
          'expected',
          EXPECTED,
          () => everyRow([page], (cursor) => expectedDocumentsPage(filters, cursor)),
          underFilters('expected', address, { status: expectedWord }),
        );
  return (
    <>
      <Card testId="expected-card">
        <SectionHeader
          aside={
            q.data === undefined || q.data.items.length === 0
              ? undefined
              : plural(q.data.items.length, 'row')
          }
        >
          Tracker
        </SectionHeader>
        <ListBar views="/documents/expected" file={file} busy={isBehind(q)}>
          <DayFilter
            label="Period end"
            className="pb-documents-filter"
            day={address.period}
            onDay={(period) => narrowBy({ period })}
          />
          <Field>
            <Label htmlFor={statusId}>Status</Label>
            <Dropdown
              id={statusId}
              className="pb-documents-filter"
              value={address.status === undefined ? 'All statuses' : expectedWord(address.status)}
              selectedOptions={[address.status ?? '']}
              onOptionSelect={(_e, d) => narrowBy({ status: d.optionValue ?? '' })}
            >
              <Option value="">All statuses</Option>
              {EXPECTED_STATUSES.map((s) => (
                <Option key={s} value={s}>
                  {expectedWord(s)}
                </Option>
              ))}
            </Dropdown>
          </Field>
          <DayFilter
            label="Judged as of"
            className="pb-documents-filter"
            day={address.asOf}
            onDay={(asOf) => narrowBy({ asOf })}
          />
        </ListBar>
        {q.isPending ? (
          <RowsSkeleton rows={4} label="Loading expected documents" />
        ) : q.isError ? (
          <UnavailableState
            error={q.error}
            subject="Expected documents"
            errorTitle="Expected documents unavailable"
            testId="expected-unavailable"
          />
        ) : q.data.items.length === 0 ? (
          <EmptyState
            title={narrowed ? 'No expected documents match' : 'No expected documents yet'}
            detail={
              narrowed ? 'Clear a filter, or pick another period or status.' : NOTHING_EXPECTED
            }
            testId="expected-empty"
          />
        ) : (
          <ExpectedTable items={q.data.items} busy={q.isPlaceholderData} file="above" />
        )}
        {q.data !== undefined && q.data.nextCursor !== null ? (
          <p className="pb-meta" data-testid="expected-truncated">
            Showing the first {LIST_LIMIT} rows; more exist.
          </p>
        ) : null}
      </Card>
      {q.data === undefined ? null : <QuartersCard from={q.data.followedFrom} isOps={isOps} />}
    </>
  );
}

/**
 * Expected documents (docs/04 M3, decision 0041 D32): what each quarter waits for and what of it
 * came (expected, received, late or missing, worked out from what is on file and never stored);
 * for the people who chase it, what is late by the manager to ask; and, at the end, which quarters
 * are followed.
 */
export function ExpectedDocumentsPage(): ReactNode {
  const { manager } = useSearch({ from: '/app/documents/expected' });
  const me = useQuery(meQuery);
  if (me.isPending) return <PageSkeleton rows={6} />;
  const roles = me.data?.roles ?? [];
  return (
    <>
      <PageHeader title="Expected documents" meta={EXPECTED_META} />
      <TabNav label="Documents" items={DOCUMENTS_TABS} />
      {mayRemind(roles) ? (
        <LateByManager key={manager} from={me.data?.displayName ?? ''} named={manager ?? null} />
      ) : null}
      <Tracker isOps={mayGenerate(roles)} />
    </>
  );
}
