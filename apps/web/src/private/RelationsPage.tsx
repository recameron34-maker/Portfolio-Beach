import { useState } from 'react';
import type { ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import { useQueries, useQuery } from '@tanstack/react-query';
import type { UseQueryResult } from '@tanstack/react-query';
import { RELATION_KINDS } from '@pb/contracts';
import type { BookKind, BookRecord, RelationKind } from '@pb/contracts';
import { BOOK_KIND_SPECS } from '@pb/validation';
import { meQuery } from '../app/queries.js';
import { TableWrap } from '../components/TableWrap.js';
import {
  Badge,
  Card,
  EmptyLine,
  PageHeader,
  RowsSkeleton,
  SectionHeader,
} from '../components/ui.js';
import { ActionStatus } from '../components/WorkflowActions.js';
import { today as todayHere } from '../lib/day.js';
import { formatDate, labelOf, MISSING, plural } from '../lib/format.js';
import { tableFile } from '../lib/table-file.js';
import type { FileColumn } from '../lib/table-file.js';
import { useActionLog } from '../lib/workflow.js';
import type { ActionLog } from '../lib/workflow.js';
import { everyRecordQuery } from '../pages/book/api.js';
import { canUse } from '../pages/book/book.js';
import { CouldNotLoad, UntilKnown } from '../pages/book/CouldNotLoad.js';
import { useMayEnter } from '../pages/book/may.js';
import { RecordButton } from '../pages/book/RecordButton.js';
import { RecordView } from '../pages/book/RecordList.js';
import { RecordPanel } from '../pages/book/RecordPanel.js';
import { RecordsForOthers } from '../pages/book/Records.js';
import {
  DAYS_AFTER,
  DAYS_AHEAD,
  dueOf,
  lastContacts,
  openRequests,
} from '../pages/reporting/relations.js';
import type { Due } from '../pages/reporting/relations.js';
import { INVESTORS_LINK, RELATIONS_LINK } from './nav.js';
import '../pages/book/book.css';
import './private.css';

/** What the page reads: every client, and what is kept of all of them. */
const KEPT = [
  'client_meeting',
  'client_request',
  'client_term',
  'client_interest',
  'client_date',
  'client_answer',
] as const satisfies readonly RelationKind[];

interface Kept {
  records: Record<(typeof KEPT)[number], readonly BookRecord[]>;
  isPending: boolean;
  /** The first list that could not be loaded. */
  failed: UseQueryResult<BookRecord[]> | null;
}

/** All of it in one answer: a part of what is due would look like the whole. */
function useKept(): Kept {
  return useQueries({
    queries: KEPT.map((kind) => everyRecordQuery(kind)),
    combine: (all): Kept => ({
      records: Object.fromEntries(
        KEPT.map((kind, at) => [kind, all[at]?.data ?? []]),
      ) as unknown as Kept['records'],
      isPending: all.some((one) => one.isPending),
      failed: all.find((one) => one.isError) ?? null,
    }),
  });
}

const DUE_COLUMNS: readonly FileColumn<Due>[] = [
  ['Due', 'day', ({ on }) => on],
  ['Sort', 'text', ({ what }) => what],
  ['What', 'text', ({ text }) => text],
  ['Client', 'text', ({ client }) => client],
  ['In whose hands', 'text', ({ who }) => who],
];

function DueTable({
  due,
  idOf,
  today,
  log,
}: {
  due: readonly Due[];
  /** The id of a client by its name, for the way to its page. */
  idOf: ReadonlyMap<string, string>;
  today: string;
  log: ActionLog;
}): ReactNode {
  const [open, setOpen] = useState<Due | null>(null);
  const mayEnter = useMayEnter('client_request');
  if (due.length === 0)
    return (
      <EmptyLine
        title="Nothing is due"
        detail="Open requests stand here, and next steps and dates once they are near."
      />
    );
  return (
    <>
      <TableWrap label="Due with clients" file={tableFile('relations_due', DUE_COLUMNS, due)}>
        <table className="pb-table" aria-label="Due with clients">
          <thead>
            <tr>
              {DUE_COLUMNS.map(([heading]) => (
                <th key={heading} scope="col">
                  {heading}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {due.map((one) => {
              const id = one.client === null ? undefined : idOf.get(one.client);
              return (
                <tr key={`${one.record.id} ${one.what}`}>
                  <td className="pb-nowrap">
                    {one.on === null ? 'No day given' : formatDate(one.on)}
                    {one.on !== null && one.on < today ? (
                      <span className="pb-cell-sub">
                        <Badge tone="bad">Overdue</Badge>
                      </span>
                    ) : null}
                  </td>
                  <td className="pb-nowrap">{one.what}</td>
                  <td className="pb-book-row-what">
                    <button
                      type="button"
                      className="pb-book-row-name"
                      aria-haspopup="dialog"
                      onClick={() => setOpen(one)}
                    >
                      {one.text}
                    </button>
                  </td>
                  <td>
                    {id === undefined ? (
                      (one.client ?? 'All clients')
                    ) : (
                      <Link to="/reporting/clients/$id" params={{ id }}>
                        {one.client}
                      </Link>
                    )}
                  </td>
                  <td>{one.who ?? MISSING}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </TableWrap>
      {open === null ? null : mayEnter ? (
        <RecordPanel
          key={open.record.id}
          kind={open.kind}
          record={open.record}
          onSaid={log.record}
          onClosed={() => setOpen(null)}
        />
      ) : (
        <RecordView
          key={open.record.id}
          kind={open.kind}
          record={open.record}
          onClosed={() => setOpen(null)}
        />
      )}
    </>
  );
}

interface ClientRow {
  id: string;
  name: string;
  status: string | null;
  investorType: string | null;
  lookedAfterBy: string | null;
  lastContact: string | null;
  openRequests: number;
}
const CLIENT_COLUMNS: readonly FileColumn<ClientRow>[] = [
  ['Client', 'text', ({ name }) => name],
  ['Status', 'text', ({ status }) => status && labelOf(status)],
  ['Investor type', 'text', ({ investorType }) => investorType && labelOf(investorType)],
  ['Looked after by', 'text', ({ lookedAfterBy }) => lookedAfterBy],
  ['Last contact', 'day', ({ lastContact }) => lastContact],
  ['Open requests', 'count', ({ openRequests }) => openRequests],
];

function ClientTable({ rows }: { rows: readonly ClientRow[] }): ReactNode {
  return (
    <TableWrap label="Clients and prospects" file={tableFile('relations', CLIENT_COLUMNS, rows)}>
      <table className="pb-table" aria-label="Clients and prospects">
        <thead>
          <tr>
            {CLIENT_COLUMNS.map(([heading, sort]) => (
              <th key={heading} scope="col" className={sort === 'count' ? 'num' : undefined}>
                {heading}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id}>
              <td>
                <Link to="/reporting/clients/$id" params={{ id: row.id }}>
                  {row.name}
                </Link>
              </td>
              <td className="pb-nowrap">{row.status === null ? MISSING : labelOf(row.status)}</td>
              <td className="pb-nowrap">
                {row.investorType === null ? MISSING : labelOf(row.investorType)}
              </td>
              <td>{row.lookedAfterBy ?? MISSING}</td>
              <td className="pb-nowrap">{formatDate(row.lastContact)}</td>
              <td className="num">{row.openRequests}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </TableWrap>
  );
}

/** The lists behind the page, each found by name and with a file of its own. */
const LISTS: readonly BookKind[] = ['client', 'client_commitment', ...RELATION_KINDS];

/**
 * The portion of investor relations (decision 0041 D40): what is due with the clients, every client
 * and prospect with the way to its page, and the lists of everything kept of them.
 */
export default function RelationsPage(): ReactNode {
  const me = useQuery(meQuery);
  if (me.data === undefined) return <UntilKnown me={me} rows={8} />;
  if (canUse(me.data.roles, 'records')) return <Relations />;
  return (
    <>
      <PageHeader title={RELATIONS_LINK.label} />
      <RecordsForOthers />
    </>
  );
}

function Relations(): ReactNode {
  const log = useActionLog();
  const today = todayHere();
  const clients = useQuery(everyRecordQuery('client'));
  const { records, isPending, failed } = useKept();
  const last = lastContacts(records.client_meeting, today);
  const open = openRequests(records.client_request);
  const rows = (clients.data ?? []).map(({ id, title, values }): ClientRow => ({
    id,
    name: values.client ?? title,
    status: values.status ?? null,
    investorType: values.investorType ?? null,
    lookedAfterBy: values.lookedAfterBy ?? null,
    lastContact: last.get(values.client ?? title) ?? null,
    openRequests: open.get(values.client ?? title) ?? 0,
  }));
  const idOf = new Map(rows.map(({ id, name }) => [name, id]));
  const waiting = clients.isPending || isPending;
  const broken = clients.isError ? clients : failed;
  return (
    <>
      <PageHeader
        title={RELATIONS_LINK.label}
        meta="Who your clients are, what was said and agreed, and what they wait for."
        actions={
          <RecordButton
            kind="client"
            label="Add a client or prospect"
            primary
            onSaid={log.record}
          />
        }
      />
      <ActionStatus latest={log.latest} testId="relations-status" />
      {broken === null ? null : (
        <CouldNotLoad query={broken} subject="The records of the clients" />
      )}
      {waiting && broken === null ? (
        <RowsSkeleton rows={8} label="Loading the records of the clients" />
      ) : null}
      {waiting || broken !== null ? null : (
        <>
          <Card testId="relations-due">
            <SectionHeader aside={`Open requests, and what falls within ${DAYS_AHEAD} days`}>
              What is due
            </SectionHeader>
            <DueTable due={dueOf(records, today)} idOf={idOf} today={today} log={log} />
            <p className="pb-meta">
              {`A request stays until it is answered or withdrawn. A next step or a special term leaves the list ${DAYS_AFTER} days after its day.`}
            </p>
          </Card>
          <Card testId="relations-clients">
            <SectionHeader aside={plural(rows.length, 'client')}>
              Clients and prospects
            </SectionHeader>
            {rows.length === 0 ? (
              <EmptyLine
                title="No client is on record yet"
                detail="Add one here, or many at once from the workbook."
              />
            ) : (
              <ClientTable rows={rows} />
            )}
          </Card>
          <Card>
            <SectionHeader>Fill it, and look things up</SectionHeader>
            <p>
              <Link to={INVESTORS_LINK.to}>Prompts and a blank workbook</Link> collect what stands
              about your clients in your own mail and files. Load the filled workbook under{' '}
              <Link to="/data/add">Add files</Link>.
            </p>
            <ul className="pb-client-rules" aria-label="The lists">
              {LISTS.map((kind) => (
                <li key={kind}>
                  <Link to="/data/records/$kind" params={{ kind }}>
                    {BOOK_KIND_SPECS[kind].plural}
                  </Link>
                  {`: ${BOOK_KIND_SPECS[kind].says}`}
                </li>
              ))}
            </ul>
          </Card>
        </>
      )}
    </>
  );
}
