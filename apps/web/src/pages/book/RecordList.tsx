import { useState } from 'react';
import type { ReactNode } from 'react';
import { Link, useParams } from '@tanstack/react-router';
import { keepPreviousData, useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { Button } from '@fluentui/react-components';
import type { BookKind, BookRecord } from '@pb/contracts';
import { BOOK_KIND_SPECS } from '@pb/validation';
import type { BookField } from '@pb/validation';
import { previewMode } from '../../app/env.js';
import { meQuery } from '../../app/queries.js';
import { ListBar } from '../../components/ListBar.js';
import { ListSearch } from '../../components/ListSearch.js';
import { RecordLogo } from '../../components/RecordLogo.js';
import { TableWrap } from '../../components/TableWrap.js';
import { Card, EmptyLine, KeyValueTable, PageHeader, RowsSkeleton } from '../../components/ui.js';
import { UnavailableState } from '../../components/UnavailableState.js';
import { ActionStatus } from '../../components/WorkflowActions.js';
import { dayOf } from '../../lib/day.js';
import { formatDate, MISSING } from '../../lib/format.js';
import { useListAddress } from '../../lib/list-address.js';
import { everyRow } from '../../lib/pages.js';
import { tableFile, underFilters } from '../../lib/table-file.js';
import type { TableFile } from '../../lib/table-file.js';
import { useActionLog } from '../../lib/workflow.js';
import { AddFilesLine } from './AddFilesLine.js';
import { recordsPage, recordsQuery } from './api.js';
import {
  canUse,
  countOf,
  currencyOf,
  fieldsUsed,
  isBookKind,
  isFigure,
  lowerFirst,
  mayEnterKind,
  readsKind,
  recordColumns,
  saysOf,
  toldColumns,
  valueText,
} from './book.js';
import { CouldNotLoad, UntilKnown } from './CouldNotLoad.js';
import { alsoCalled, foundBy } from './doubles.js';
import { Origins } from './Origins.js';
import { OwnDataOnly } from './OwnDataOnly.js';
import { RecordButton } from './RecordButton.js';
import { AboutRecord, RecordPanel } from './RecordPanel.js';
import { RecordsForOthers } from './Records.js';
import { useRowKeys } from './row-keys.js';
import { RowKeysHint } from './RowKeysHint.js';
import { SidePanel } from './SidePanel.js';
import './book.css';

const RECORDS_CRUMB = [{ label: 'Records', to: '/data/records' }];

/** Everything one record holds, for a role that reads the records and does not change them. */
export function RecordView({
  kind,
  record,
  onClosed,
}: {
  kind: BookKind;
  record: BookRecord;
  onClosed: () => void;
}): ReactNode {
  return (
    <SidePanel
      title={record.title}
      meta={<AboutRecord kind={kind} record={record} />}
      onClosed={onClosed}
    >
      <KeyValueTable
        label="What it holds"
        columns={1}
        rows={fieldsUsed(kind, [record]).map((field) => ({
          label: field.label,
          value: valueText(field, record.values[field.key], currencyOf(record)),
        }))}
      />
      <Origins kind={kind} recordId={record.id} />
    </SidePanel>
  );
}

/** Words somebody wrote take more than a line; a figure, a day and a word of a list do not. */
const cellClass = (field: BookField): string => {
  if (isFigure(field)) return 'num';
  return field.type === 'text' ? 'pb-book-words' : 'pb-nowrap';
};

function FoundBy({ kind, names }: { kind: BookKind; names: readonly string[] }): ReactNode {
  return names.length === 0 ? null : (
    <span className="pb-book-under">{alsoCalled(kind, names)}</span>
  );
}

/** The logo of a sponsor or a company in its own list; a sponsor's fund has its sponsor's. */
function ListedLogo({ kind, record }: { kind: BookKind; record: BookRecord }): ReactNode {
  if (kind !== 'sponsor' && kind !== 'fund' && kind !== 'company') return null;
  const of = kind === 'company' ? 'company' : 'sponsor';
  const name = record.values[of];
  return <RecordLogo of={of} name={typeof name === 'string' ? name : null} />;
}

/** The records of the list, each with the figures its kind is told by. Its name opens it. */
export function RecordTable({
  kind,
  records,
  sought = '',
  open,
  stop,
  busy,
  file = 'above',
  nameOf = ({ title }) => title,
  onOpen,
}: {
  kind: BookKind;
  records: readonly BookRecord[];
  /** What was looked for: a record found by another name of it says so. */
  sought?: string;
  /** The record whose panel is open. */
  open: string | null;
  /** The record Tab stops at: the arrow keys go to the others. */
  stop: string | undefined;
  busy: boolean;
  /** The file of the table, on a page that has several of them. There it says no more than the kind is told by. */
  file?: TableFile | 'above';
  /** What a record is called on a page that says the rest of its name. */
  nameOf?: (record: BookRecord) => string;
  onOpen: (record: BookRecord) => void;
}): ReactNode {
  const isWhole = file === 'above';
  const { label, plural } = BOOK_KIND_SPECS[kind];
  const columns = toldColumns(kind, (key) =>
    records.some((record) => typeof record.values[key] === 'string'),
  );
  return (
    <TableWrap label={plural} busy={busy} file={file}>
      <table className="pb-table" aria-label={plural}>
        <thead>
          <tr>
            <th scope="col">{label}</th>
            {columns.map((field) => (
              <th key={field.key} scope="col" className={isFigure(field) ? 'num' : undefined}>
                {field.label}
              </th>
            ))}
            {isWhole ? (
              <>
                <th scope="col">Came from</th>
                <th scope="col">Last changed</th>
              </>
            ) : null}
          </tr>
        </thead>
        <tbody>
          {records.map((record) => (
            <tr key={record.id} className={record.id === open ? 'is-selected' : undefined}>
              <td className="pb-book-row-what">
                <ListedLogo kind={kind} record={record} />
                <button
                  type="button"
                  className="pb-book-row-name"
                  aria-haspopup="dialog"
                  tabIndex={record.id === stop ? 0 : -1}
                  onClick={() => onOpen(record)}
                >
                  {nameOf(record)}
                </button>
                <FoundBy kind={kind} names={foundBy(record, sought)} />
              </td>
              {columns.map((field) => (
                <td key={field.key} className={cellClass(field)}>
                  {valueText(field, record.values[field.key], currencyOf(record))}
                </td>
              ))}
              {isWhole ? (
                <>
                  <td className="pb-book-source">{record.source ?? MISSING}</td>
                  <td className="pb-nowrap">
                    {record.updatedAt === null ? MISSING : formatDate(dayOf(record.updatedAt))}
                  </td>
                </>
              ) : null}
            </tr>
          ))}
        </tbody>
      </table>
    </TableWrap>
  );
}

/** How many the list shows: "12 cash flows", "1 company matches "harbor"", "The first 100 clients, by name". */
function howMany(kind: BookKind, n: number, sought: string, more: boolean): string {
  const many = countOf(kind, n);
  const matches = sought === '' ? '' : ` ${n === 1 ? 'matches' : 'match'} "${sought}"`;
  if (!more) return `${many}${matches}`;
  return sought === '' ? `The first ${many}, by name` : `The first ${many} that match "${sought}"`;
}

function RecordList({ kind, roles }: { kind: BookKind; roles: readonly string[] }): ReactNode {
  const { label, plural } = BOOK_KIND_SPECS[kind];
  const says = saysOf(kind);
  const log = useActionLog();
  const [address, narrowBy] = useListAddress('records');
  const { q: sought = '' } = address;
  const list = useInfiniteQuery({
    ...recordsQuery(kind, sought),
    placeholderData: keepPreviousData,
  });
  const records = list.data?.pages.flatMap((page) => page.items) ?? [];
  const [open, setOpen] = useState<BookRecord | null>(null);
  const {
    list: table,
    onFocus,
    onKeyDown,
    stop,
    goOn,
  } = useRowKeys(records.map((record) => record.id));
  const shown = records.length;

  const mayEnter = mayEnterKind(roles, kind);
  const isSearching = list.isPlaceholderData;
  const isEmpty = !list.isPending && !list.isError && shown === 0 && sought === '';
  const add = <RecordButton kind={kind} primary onSaid={log.record} />;
  return (
    <>
      <PageHeader
        crumbs={RECORDS_CRUMB}
        title={plural}
        meta={mayEnter && !isEmpty ? `${says} Open one to change it.` : says}
        actions={mayEnter ? add : undefined}
      />
      <ActionStatus latest={log.latest} testId="record-status" />
      <Card>
        {isEmpty ? (
          <>
            <EmptyLine title={`No ${lowerFirst(plural)} on record yet`} />
            <AddFilesLine />
          </>
        ) : (
          <ListBar
            file={
              shown === 0
                ? null
                : tableFile(
                    'records',
                    (all) => recordColumns(kind, all),
                    () =>
                      everyRow(list.data?.pages ?? [], (cursor) =>
                        recordsPage(kind, sought, cursor),
                      ),
                    {
                      ...underFilters('records', { kind, ...address }, { kind: () => plural }),
                      title: plural,
                    },
                  )
            }
            busy={isSearching}
            count={
              <span aria-live="polite">
                {list.isPending || list.isError
                  ? ''
                  : isSearching
                    ? 'Searching'
                    : shown === 0
                      ? ''
                      : howMany(kind, shown, sought, list.hasNextPage)}
              </span>
            }
          >
            <ListSearch
              label="Search by name"
              className="pb-w-l"
              words={sought}
              narrowBy={narrowBy}
            />
          </ListBar>
        )}
        {list.isPending ? (
          <RowsSkeleton rows={8} label={`Loading the ${lowerFirst(plural)}`} />
        ) : list.isError && !list.isFetchNextPageError ? (
          <CouldNotLoad query={list} subject={plural} inline />
        ) : isEmpty ? null : shown === 0 ? (
          <EmptyLine
            title={`No ${lowerFirst(label)} matches "${sought}"`}
            detail="Clear the search to see all of them."
          />
        ) : (
          <div className="pb-book-group" ref={table} onFocus={onFocus} onKeyDown={onKeyDown}>
            <RecordTable
              kind={kind}
              records={records}
              sought={sought}
              open={open?.id ?? null}
              stop={stop}
              busy={isSearching}
              onOpen={setOpen}
            />
            {shown > 1 ? <RowKeysHint /> : null}
            {list.isFetchNextPageError ? (
              <UnavailableState error={list.error} subject="The rest of the list" inline />
            ) : null}
            {list.hasNextPage ? (
              <p>
                <Button
                  disabledFocusable={list.isFetchingNextPage}
                  onClick={() => {
                    goOn();
                    void list.fetchNextPage();
                  }}
                >
                  {list.isFetchingNextPage ? 'Loading more' : 'Show more'}
                </Button>
              </p>
            ) : null}
          </div>
        )}
      </Card>
      {open === null ? null : mayEnter ? (
        <RecordPanel
          key={open.id}
          kind={kind}
          record={open}
          onSaid={log.record}
          onClosed={() => setOpen(null)}
        />
      ) : (
        <RecordView key={open.id} kind={kind} record={open} onClosed={() => setOpen(null)} />
      )}
    </>
  );
}

function KindInAddress(): ReactNode {
  const { kind } = useParams({ from: '/app/data/records/$kind' });
  const me = useQuery(meQuery);
  if (me.data === undefined) return <UntilKnown me={me} rows={8} />;
  if (!isBookKind(kind))
    return (
      <>
        <PageHeader crumbs={RECORDS_CRUMB} title="Records" />
        <EmptyLine title="There is no such kind of record" />
        <p>
          <Link to="/data/records">See every kind</Link>
        </p>
      </>
    );
  const { roles } = me.data;
  if (canUse(roles, 'records') && !readsKind(kind, roles))
    return (
      <>
        <PageHeader crumbs={RECORDS_CRUMB} title={BOOK_KIND_SPECS[kind].plural} />
        <EmptyLine
          title={`Approvers and auditors read the ${lowerFirst(BOOK_KIND_SPECS[kind].plural)}`}
          detail="An approver adds to them here, and takes in the rows of a file that holds them."
        />
      </>
    );
  if (canUse(roles, 'records')) return <RecordList key={kind} kind={kind} roles={roles} />;
  return (
    <>
      <PageHeader crumbs={RECORDS_CRUMB} title={BOOK_KIND_SPECS[kind].plural} />
      <RecordsForOthers />
    </>
  );
}

/** The records of one kind (decision 0041, D6): found by name, and each opened to be changed. */
export function RecordListPage(): ReactNode {
  return previewMode ? <OwnDataOnly title="Records" /> : <KindInAddress />;
}
