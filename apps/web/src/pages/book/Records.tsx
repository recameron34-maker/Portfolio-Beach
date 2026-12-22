import type { ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import type { UseQueryResult } from '@tanstack/react-query';
import { Button } from '@fluentui/react-components';
import { ArrowDownload16Regular } from '@fluentui/react-icons';
import type { BookKind, BookRecord } from '@pb/contracts';
import { BOOK_KIND_ORDER, BOOK_KIND_SPECS } from '@pb/validation';
import { previewMode } from '../../app/env.js';
import { meQuery } from '../../app/queries.js';
import { EmptyLine, PageHeader, PageSkeleton, TableWrap } from '../../components/ui.js';
import { ActionStatus } from '../../components/WorkflowActions.js';
import { downloadStartedWords } from '../../lib/download.js';
import { useActionLog } from '../../lib/workflow.js';
import type { ActionLog } from '../../lib/workflow.js';
import { AddFilesLine } from './AddFilesLine.js';
import { everyRecordQuery } from './api.js';
import { canUse, count } from './book.js';
import { downloadEverything } from './downloads.js';
import { OwnDataOnly } from './OwnDataOnly.js';
import { RecordButton } from './RecordButton.js';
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

/** Everything on record as one workbook, in the shape Add files reads back in. */
function DownloadEverything({ log }: { log: ActionLog }): ReactNode {
  const queryClient = useQueryClient();
  const download = useMutation({
    mutationFn: () => downloadEverything(queryClient),
    onSuccess: ({ fileName, records }) =>
      log.record(
        'good',
        `${downloadStartedWords(fileName)}, ${count(records)} ${records === 1 ? 'record' : 'records'}.`,
      ),
    onError: (error) => log.record('bad', `Nothing was downloaded: ${error.message}`),
  });
  return (
    <Button
      icon={<ArrowDownload16Regular />}
      disabledFocusable={download.isPending}
      onClick={() => download.mutate()}
    >
      {download.isPending ? 'Making the workbook' : 'Download everything as Excel'}
    </Button>
  );
}

/** How many are on record, or why that is not known. */
function CountCell({ records }: { records: UseQueryResult<BookRecord[]> }): ReactNode {
  if (records.isError)
    return (
      <td className="num is-missing">
        Not counted
        <span className="pb-cell-sub">{records.error.message}</span>
      </td>
    );
  return <td className="num">{records.isPending ? null : count(records.data.length)}</td>;
}

function KindLine({
  kind,
  records,
  onSaid,
}: {
  kind: BookKind;
  records: UseQueryResult<BookRecord[]>;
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
      <CountCell records={records} />
      <td className="pb-col-fit">
        <RecordButton kind={kind} quiet onSaid={onSaid} />
      </td>
    </tr>
  );
}

function Kinds({ log }: { log: ActionLog }): ReactNode {
  const kinds = useQueries({ queries: BOOK_KIND_ORDER.map(everyRecordQuery) });
  const isEmpty = kinds.every((records) => records.data?.length === 0);
  return (
    <>
      <PageHeader
        title="Records"
        meta="Everything the portal holds, by kind. Add or change one here, or many at once from a file."
        actions={isEmpty ? undefined : <DownloadEverything log={log} />}
      />
      <ActionStatus latest={log.latest} testId="records-status" />
      {isEmpty ? (
        <>
          <EmptyLine title="Nothing is on record yet" />
          <AddFilesLine />
        </>
      ) : null}
      <TableWrap label="Kinds of record" busy={kinds.some((records) => records.isPending)}>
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
            {BOOK_KIND_ORDER.map((kind, at) => {
              const records = kinds[at];
              return records === undefined ? null : (
                <KindLine key={kind} kind={kind} records={records} onSaid={log.record} />
              );
            })}
          </tbody>
        </table>
      </TableWrap>
    </>
  );
}

function Records(): ReactNode {
  const me = useQuery(meQuery);
  const log = useActionLog();
  if (me.isPending) return <PageSkeleton rows={8} />;
  if (canUse(me.data?.roles ?? [], 'records')) return <Kinds log={log} />;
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
