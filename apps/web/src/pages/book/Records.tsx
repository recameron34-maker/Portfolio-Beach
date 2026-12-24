import type { ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { EVERYTHING } from '@pb/contracts';
import type { BookKind } from '@pb/contracts';
import { BOOK_KIND_ORDER, BOOK_KIND_SPECS } from '@pb/validation';
import { previewMode } from '../../app/env.js';
import { meQuery } from '../../app/queries.js';
import { TableWrap } from '../../components/TableWrap.js';
import { EmptyLine, PageHeader } from '../../components/ui.js';
import { ActionStatus } from '../../components/WorkflowActions.js';
import { tableFile } from '../../lib/table-file.js';
import { useActionLog } from '../../lib/workflow.js';
import type { ActionLog } from '../../lib/workflow.js';
import { AddFilesLine } from './AddFilesLine.js';
import { recordCountsQuery } from './api.js';
import { canUse, count } from './book.js';
import { CouldNotLoad, UntilKnown } from './CouldNotLoad.js';
import { DoublesLine } from './DoublesLine.js';
import { DownloadButton } from './DownloadButton.js';
import { everythingOnRecord } from './downloads.js';
import { OwnDataOnly } from './OwnDataOnly.js';
import { RecordButton } from './RecordButton.js';
import { TakeBacksWaiting } from './TakeBacksWaiting.js';
import './book.css';

/** Who reads the records, for a role that does not. */
export function RecordsForOthers(): ReactNode {
  return (
    <EmptyLine
      title="Records are kept by operations, the deal team and approvers"
      detail="Auditors can read them here."
    />
  );
}

/** How many are on record. While that is asked for the cell is empty; why it is not known is said once, over the table. */
function CountCell({
  records,
  isUnknown,
}: {
  records: number | undefined;
  isUnknown: boolean;
}): ReactNode {
  if (isUnknown) return <td className="num is-missing">Not counted</td>;
  return <td className="num">{records === undefined ? null : count(records)}</td>;
}

function KindLine({
  kind,
  records,
  isUnknown,
  onSaid,
}: {
  kind: BookKind;
  records: number | undefined;
  isUnknown: boolean;
  onSaid: (tone: 'good' | 'bad', words: string) => void;
}): ReactNode {
  const { plural, says } = BOOK_KIND_SPECS[kind];
  return (
    <tr>
      <td>
        <Link to="/data/records/$kind" params={{ kind }}>
          {plural}
        </Link>
        <span className="pb-cell-sub">{says}</span>
      </td>
      <CountCell records={records} isUnknown={isUnknown} />
      <td className="pb-col-fit">
        <RecordButton kind={kind} quiet onSaid={onSaid} />
      </td>
    </tr>
  );
}

function Kinds({ log }: { log: ActionLog }): ReactNode {
  const queryClient = useQueryClient();
  const counts = useQuery(recordCountsQuery);
  const onRecord = new Map(counts.data?.kinds.map((kind) => [kind.kind, kind.count]));
  const isEmpty = counts.data?.kinds.every((kind) => kind.count === 0) ?? false;
  return (
    <>
      <PageHeader
        title="Records"
        meta="Everything the portal holds, by kind. Add or change one here, or many at once from a file."
        actions={
          // In the shape Add files reads back in.
          isEmpty ? undefined : (
            <DownloadButton
              label="Download everything as Excel"
              file={everythingOnRecord(queryClient)}
              onSaid={log.record}
            />
          )
        }
      />
      <ActionStatus latest={log.latest} testId="records-status" />
      <TakeBacksWaiting />
      {isEmpty ? null : <DoublesLine />}
      {isEmpty ? (
        <>
          <EmptyLine title="Nothing is on record yet" />
          <AddFilesLine />
        </>
      ) : null}
      {counts.isError ? (
        <CouldNotLoad query={counts} subject="The number of records" inline />
      ) : null}
      <TableWrap
        label="Kinds of record"
        busy={counts.isPending}
        file={tableFile(
          'record_kinds',
          [
            ['Kind', 'text', (kind) => BOOK_KIND_SPECS[kind].plural],
            ['What it holds', 'text', (kind) => BOOK_KIND_SPECS[kind].says],
            ['On record', 'count', (kind) => onRecord.get(kind)],
          ],
          BOOK_KIND_ORDER,
        )}
      >
        <table className="pb-table" aria-label="Kinds of record">
          <thead>
            <tr>
              <th scope="col">Kind</th>
              <th scope="col" className="num">
                On record
              </th>
              <th scope="col">
                <span className="pb-visually-hidden">Add one</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {BOOK_KIND_ORDER.map((kind) => (
              <KindLine
                key={kind}
                kind={kind}
                records={onRecord.get(kind)}
                isUnknown={counts.data === undefined && counts.isError}
                onSaid={log.record}
              />
            ))}
          </tbody>
        </table>
      </TableWrap>
      {isEmpty ? null : (
        <p className="pb-note">
          For a model or a dashboard of your own there is another file, with what the portal works
          out beside the records and with names that stay the same:{' '}
          <Link to="/data/dictionary">{EVERYTHING.title}</Link>.
        </p>
      )}
    </>
  );
}

function Records(): ReactNode {
  const me = useQuery(meQuery);
  const log = useActionLog();
  if (me.data === undefined) return <UntilKnown me={me} rows={8} />;
  if (canUse(me.data.roles, 'records')) return <Kinds log={log} />;
  return (
    <>
      <PageHeader title="Records" />
      <RecordsForOthers />
    </>
  );
}

/**
 * Records (decision 0041, D6): every kind of record with how many there are, a form for one more
 * of each, and everything at once as a workbook that can be read back in.
 */
export function RecordsPage(): ReactNode {
  return previewMode ? <OwnDataOnly title="Records" /> : <Records />;
}
