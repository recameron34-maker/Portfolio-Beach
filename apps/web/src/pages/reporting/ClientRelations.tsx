import { useState } from 'react';
import type { ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { BookRecord, RelationKind } from '@pb/contracts';
import { BOOK_KIND_SPECS } from '@pb/validation';
import { Card, KeyValueTable, RowsSkeleton, SectionHeader } from '../../components/ui.js';
import { ActionStatus } from '../../components/WorkflowActions.js';
import { tableFile } from '../../lib/table-file.js';
import { useActionLog } from '../../lib/workflow.js';
import { oneRecordQuery, recordsOfClientQuery } from '../book/api.js';
import { currencyOf, fieldsUsed, lowerFirst, recordColumns, valueText } from '../book/book.js';
import { CouldNotLoad } from '../book/CouldNotLoad.js';
import { useMay, useMayEnter } from '../book/may.js';
import { EditRecordButton, RecordButton } from '../book/RecordButton.js';
import { RecordTable, RecordView } from '../book/RecordList.js';
import { RecordPanel } from '../book/RecordPanel.js';
import { useRowKeys } from '../book/row-keys.js';
import { inOrder, nameBeside, OF_A_CLIENT } from './relations.js';

interface OfClient {
  client: { id: string; name: string };
  onSaid: (tone: 'good' | 'bad', words: string) => void;
}

/** One kind of what is kept of the client: its records in a table, and a form for one more. */
function Relations({ kind, client, onSaid }: OfClient & { kind: RelationKind }): ReactNode {
  const { plural, says } = BOOK_KIND_SPECS[kind];
  const query = useQuery(recordsOfClientQuery(kind, client.id));
  const records = inOrder(kind, query.data ?? []);
  const mayEnter = useMayEnter(kind);
  const [open, setOpen] = useState<BookRecord | null>(null);
  const { list, onFocus, onKeyDown, stop } = useRowKeys(records.map(({ id }) => id));
  return (
    <Card testId={`client-${kind}`}>
      <SectionHeader
        actions={<RecordButton kind={kind} fixed={{ client: client.name }} onSaid={onSaid} />}
      >
        {plural}
      </SectionHeader>
      {query.isPending ? (
        <RowsSkeleton rows={2} label={`Loading the ${lowerFirst(plural)}`} />
      ) : query.isError ? (
        <CouldNotLoad query={query} subject={plural} inline />
      ) : records.length === 0 ? (
        <p className="pb-meta">{says}</p>
      ) : (
        <div ref={list} onFocus={onFocus} onKeyDown={onKeyDown}>
          <RecordTable
            kind={kind}
            records={records}
            open={open?.id ?? null}
            stop={stop}
            busy={false}
            file={tableFile('client.records', (all) => recordColumns(kind, all), records, {
              title: plural,
            })}
            nameOf={(record) => nameBeside(record, client.name)}
            onOpen={setOpen}
          />
        </div>
      )}
      {open === null ? null : mayEnter ? (
        <RecordPanel
          key={open.id}
          kind={kind}
          record={open}
          onSaid={onSaid}
          onClosed={() => setOpen(null)}
        />
      ) : (
        <RecordView key={open.id} kind={kind} record={open} onClosed={() => setOpen(null)} />
      )}
    </Card>
  );
}

/** Who the client is, beside its name: only what somebody said. */
function AboutClient({ client, onSaid }: OfClient): ReactNode {
  const query = useQuery(oneRecordQuery('client', client.id, client.name));
  const record = query.data ?? null;
  const facts =
    record === null ? [] : fieldsUsed('client', [record]).filter(({ key }) => key !== 'client');
  return (
    <Card testId="client-about">
      <SectionHeader
        actions={
          <EditRecordButton
            kind="client"
            id={client.id}
            name={client.name}
            label={`Edit ${client.name}`}
            onSaid={onSaid}
          />
        }
      >
        About
      </SectionHeader>
      {query.isPending ? (
        <RowsSkeleton rows={2} label="Loading what is known of this client" />
      ) : query.isError ? (
        <CouldNotLoad query={query} subject="What is known of this client" inline />
      ) : facts.length === 0 ? (
        <p className="pb-meta">
          The sort of investor, who here looks after it, how it decides and what it invests in.
        </p>
      ) : (
        <KeyValueTable
          label="About the client"
          rows={facts.map((field) => ({
            label: field.label,
            value: valueText(field, record?.values[field.key], record ? currencyOf(record) : null),
          }))}
        />
      )}
    </Card>
  );
}

/**
 * What investor relations keeps of one client (decision 0041 D40): who it is, its people, what was
 * said, asked, promised and agreed, and the dates to keep in mind. The demo keeps nobody's records,
 * and a role that does not read the records sees none of it.
 */
export function ClientRelations({ client }: Pick<OfClient, 'client'>): ReactNode {
  const mayRead = useMay('records');
  const log = useActionLog();
  if (!mayRead) return null;
  return (
    <>
      <ActionStatus latest={log.latest} testId="client-records-status" />
      <AboutClient client={client} onSaid={log.record} />
      {OF_A_CLIENT.map((kind) => (
        <Relations key={kind} kind={kind} client={client} onSaid={log.record} />
      ))}
    </>
  );
}
