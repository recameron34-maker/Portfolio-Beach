import type { ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Dropdown, Label, Option } from '@fluentui/react-components';
import type { DataException, DataExceptionPage, ListAddress } from '@pb/contracts';
import { LIST_LIMIT } from '../../app/queries.js';
import { ListBar } from '../../components/ListBar.js';
import { codeWords } from '../../components/plain-words.js';
import { UnavailableState } from '../../components/UnavailableState.js';
import { TableWrap } from '../../components/TableWrap.js';
import {
  Badge,
  Card,
  EmptyState,
  Field,
  PageHeader,
  PageSkeleton,
  SectionHeader,
} from '../../components/ui.js';
import { MISSING, plural } from '../../lib/format.js';
import { useListAddress } from '../../lib/list-address.js';
import type { NarrowBy } from '../../lib/list-address.js';
import { everyRow } from '../../lib/pages.js';
import { tableFile, underFilters } from '../../lib/table-file.js';
import type { FileColumn } from '../../lib/table-file.js';
import { exceptionsPage, exceptionsQuery } from './exceptions-queries.js';
import type { ExceptionFilters } from './exceptions-queries.js';
import {
  ageLabel,
  contextLink,
  EXCEPTION_STATES,
  EXCEPTIONS_FORBIDDEN,
  EXCEPTIONS_META,
  exceptionStateWord,
  knownSources,
  positionText,
  rowText,
  SEVERITIES,
  severityLabel,
  severityTone,
  sourceLabel,
} from './exceptions.js';
import './exceptions.css';

/**
 * Where the exception came from, on one line: the run or the file (a link where it can be read)
 * and the row; the position, when the reader may see it, on a muted line under it.
 */
function ContextCell({ x }: { x: DataException }): ReactNode {
  const link = contextLink(x);
  const row = rowText(x);
  const position = positionText(x);
  return (
    <td className="pb-exceptions-context">
      <span className="pb-nowrap">
        {link === null ? (
          <span>{x.context.intakeFileName ?? x.entity}</span>
        ) : (
          <Link to={link.to} params={link.params}>
            {link.label}
          </Link>
        )}
        {row === null ? null : `, ${row.toLowerCase()}`}
      </span>
      {position === null ? null : (
        <span className="pb-cell-sub">
          {x.context.investmentId === null ? (
            <span>{position}</span>
          ) : (
            <Link to="/portfolio/$id" params={{ id: x.context.investmentId }}>
              {position}
            </Link>
          )}
        </span>
      )}
    </td>
  );
}

const exceptionColumns = (now: Date): readonly FileColumn<DataException>[] => [
  ['Rule', 'text', (x) => x.ruleId],
  ['Source', 'text', (x) => sourceLabel(x.source)],
  ['Context', 'text', (x) => contextLink(x)?.label ?? x.context.intakeFileName ?? x.entity],
  ['Row', 'text', rowText],
  ['Position', 'text', positionText],
  ['Expected', 'text', (x) => (x.expected === null ? null : codeWords(x.expected))],
  ['Actual', 'text', (x) => (x.actual === null ? null : codeWords(x.actual))],
  ['Severity', 'text', (x) => severityLabel(x.severity)],
  ['State', 'text', (x) => exceptionStateWord(x.state)],
  ['Owner', 'text', (x) => x.owner ?? 'Unassigned'],
  ['Ticket', 'text', (x) => x.externalTicket ?? 'None'],
  ['Age', 'text', (x) => ageLabel(x.createdAt, now)],
  ['Opened', 'moment', (x) => x.createdAt],
];

function QueueTable({
  items,
  now,
  busy,
}: {
  items: readonly DataException[];
  now: Date;
  busy: boolean;
}): ReactNode {
  return (
    <TableWrap label="Data exceptions" busy={busy} file="above">
      <table
        className="pb-table pb-exceptions-table"
        aria-label="Data exceptions"
        data-testid="exceptions-table"
      >
        <thead>
          <tr>
            <th>Rule</th>
            <th>Source</th>
            <th>Context</th>
            <th>Expected</th>
            <th>Actual</th>
            <th>Severity</th>
            <th>State</th>
            <th>Owner</th>
            <th>Ticket</th>
            <th>Age</th>
          </tr>
        </thead>
        <tbody>
          {items.map((x) => (
            <tr key={x.id}>
              <td className="pb-nowrap">
                <Link to="/data/exceptions/$id" params={{ id: x.id }} className="pb-rule-id">
                  {x.ruleId}
                </Link>
              </td>
              <td className="pb-nowrap">{sourceLabel(x.source)}</td>
              <ContextCell x={x} />
              <td className="pb-exceptions-text">
                {x.expected === null ? MISSING : codeWords(x.expected)}
              </td>
              <td className="pb-exceptions-text">
                {x.actual === null ? MISSING : codeWords(x.actual)}
              </td>
              <td className="pb-nowrap">
                <Badge tone={severityTone(x.severity)}>{severityLabel(x.severity)}</Badge>
              </td>
              <td className="pb-nowrap">{exceptionStateWord(x.state)}</td>
              <td className="pb-nowrap">
                {x.owner ?? <span className="pb-exceptions-none">Unassigned</span>}
              </td>
              <td className="pb-nowrap">
                {x.externalTicket ?? <span className="pb-exceptions-none">None</span>}
              </td>
              <td className="pb-nowrap">{ageLabel(x.createdAt, now)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </TableWrap>
  );
}

/** The address as the API takes it: a run or a staged file, when the queue was opened from one. */
const filtersAsked = ({ file, ...filters }: ListAddress<'exceptions'>): ExceptionFilters => ({
  ...filters,
  intakeFileId: file,
});

function QueueCard({
  page,
  address,
  busy,
  narrowBy,
}: {
  page: DataExceptionPage;
  address: ListAddress<'exceptions'>;
  busy: boolean;
  narrowBy: NarrowBy<'exceptions'>;
}): ReactNode {
  // Opened from a run or a staged file, the API answered that file's exceptions alone.
  const fileName = page.items[0]?.context.intakeFileName ?? null;
  const { state, source, severity, file } = address;
  const narrowed = Object.keys(address).length > 0;
  const now = new Date();
  return (
    <Card testId="exceptions-card">
      <SectionHeader aside={plural(page.items.length, 'exception')}>Queue</SectionHeader>
      <ListBar
        views="/data/exceptions"
        file={
          page.items.length === 0
            ? null
            : tableFile(
                'exceptions',
                exceptionColumns(now),
                () => everyRow([page], (cursor) => exceptionsPage(filtersAsked(address), cursor)),
                underFilters('exceptions', address, {
                  state: exceptionStateWord,
                  source: sourceLabel,
                  severity: severityLabel,
                  file: () => fileName ?? undefined,
                }),
              )
        }
        busy={busy}
      >
        <Field>
          <Label htmlFor="exceptions-state">State</Label>
          <Dropdown
            id="exceptions-state"
            className="pb-exceptions-filter"
            value={state === undefined ? 'All states' : exceptionStateWord(state)}
            selectedOptions={[state ?? '']}
            onOptionSelect={(_e, d) => narrowBy({ state: d.optionValue ?? '' })}
          >
            <Option value="">All states</Option>
            {EXCEPTION_STATES.map((s) => (
              <Option key={s} value={s}>
                {exceptionStateWord(s)}
              </Option>
            ))}
          </Dropdown>
        </Field>
        <Field>
          <Label htmlFor="exceptions-source">Source</Label>
          <Dropdown
            id="exceptions-source"
            className="pb-exceptions-filter"
            value={source === undefined ? 'All sources' : sourceLabel(source)}
            selectedOptions={[source ?? '']}
            onOptionSelect={(_e, d) => narrowBy({ source: d.optionValue ?? '' })}
          >
            <Option value="">All sources</Option>
            {knownSources(page.items).map((s) => (
              <Option key={s} value={s}>
                {sourceLabel(s)}
              </Option>
            ))}
          </Dropdown>
        </Field>
        <Field>
          <Label htmlFor="exceptions-severity">Severity</Label>
          <Dropdown
            id="exceptions-severity"
            className="pb-exceptions-filter"
            value={severity === undefined ? 'All severities' : severityLabel(severity)}
            selectedOptions={[severity ?? '']}
            onOptionSelect={(_e, d) => narrowBy({ severity: d.optionValue ?? '' })}
          >
            <Option value="">All severities</Option>
            {SEVERITIES.map((s) => (
              <Option key={s} value={s}>
                {severityLabel(s)}
              </Option>
            ))}
          </Dropdown>
        </Field>
      </ListBar>
      {file === undefined ? null : (
        <p className="pb-notice" data-testid="exceptions-file-note">
          Showing the exceptions of {fileName ?? 'one run'}.{' '}
          <Link to="/data/exceptions" search={{}}>
            Show every exception
          </Link>
        </p>
      )}
      {page.items.length === 0 ? (
        <EmptyState
          title="No exceptions match"
          detail={
            narrowed
              ? 'Clear a filter, or pick another state, source or severity.'
              : 'Nothing is waiting for a person. Each intake opens an exception for what it cannot decide, and it appears here.'
          }
          testId="exceptions-empty"
        />
      ) : (
        <QueueTable items={page.items} now={now} busy={busy} />
      )}
      {page.nextCursor !== null ? (
        <p className="pb-meta" data-testid="exceptions-truncated">
          Showing the first {LIST_LIMIT} exceptions; more exist.
        </p>
      ) : null}
    </Card>
  );
}

/**
 * Data exceptions (docs/04 M1 Data Health, docs/18 section 9): what the intakes could not decide,
 * newest first, filtered by state, source and severity on the API; opened from a reconcile run
 * or a staged file, the queue asks the API for that file's exceptions alone (intakeFileId). Each
 * exception is worked on its own page.
 */
export function ExceptionsPage(): ReactNode {
  const [address, narrowBy] = useListAddress('exceptions');
  const q = useQuery({
    ...exceptionsQuery(filtersAsked(address)),
    placeholderData: keepPreviousData,
  });
  if (q.isPending) return <PageSkeleton rows={6} />;
  if (q.isError) {
    return (
      <>
        <PageHeader title="Exceptions" meta={EXCEPTIONS_META} />
        <UnavailableState
          card
          error={q.error}
          subject="Exceptions"
          forbidden={EXCEPTIONS_FORBIDDEN}
          errorTitle="Exceptions unavailable"
          testId="exceptions-unavailable"
        />
      </>
    );
  }
  return (
    <>
      <PageHeader title="Exceptions" meta={EXCEPTIONS_META} />
      <QueueCard page={q.data} address={address} busy={q.isPlaceholderData} narrowBy={narrowBy} />
    </>
  );
}
