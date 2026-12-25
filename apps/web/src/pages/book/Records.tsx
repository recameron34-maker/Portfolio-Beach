import type { ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { EVERYTHING } from '@pb/contracts';
import type { BookKind } from '@pb/contracts';
import { BOOK_KIND_SPECS } from '@pb/validation';
import { previewMode } from '../../app/env.js';
import { meQuery } from '../../app/queries.js';
import { TableWrap } from '../../components/TableWrap.js';
import { Card, EmptyLine, PageHeader } from '../../components/ui.js';
import { ActionStatus } from '../../components/WorkflowActions.js';
import { privateMode } from '../../app/env.js';
import { joinList } from '../../lib/format.js';
import { tableFile } from '../../lib/table-file.js';
import { useActionLog } from '../../lib/workflow.js';
import { LOGOS_LINK } from '../../private/nav.js';
import type { ActionLog } from '../../lib/workflow.js';
import { AddFilesLine } from './AddFilesLine.js';
import { recordCountsQuery } from './api.js';
import { canUse, count, kindsRead, lowerFirst } from './book.js';
import { CouldNotLoad, UntilKnown } from './CouldNotLoad.js';
import { DoublesLine } from './DoublesLine.js';
import { DownloadButton } from './DownloadButton.js';
import { everythingOnRecord } from './downloads.js';
import { Folded } from './Folded.js';
import { OwnDataOnly } from './OwnDataOnly.js';
import { RECORD_GROUPS } from './record-groups.js';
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

function KindHeads(): ReactNode {
  return (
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
  );
}

const ORDER = RECORD_GROUPS.flatMap(({ kinds }) => kinds);
const NONE_YET = 'Nothing on record yet';
/** Names enough to know what is in there; the others by their number. */
const NAMED = 4;
const noneWords = (kinds: readonly BookKind[]): string => {
  const names = kinds.map((kind, at) => {
    const { plural } = BOOK_KIND_SPECS[kind];
    return at === 0 ? plural : lowerFirst(plural);
  });
  const more = names.length - NAMED;
  return more < 2 ? joinList(names) : joinList([...names.slice(0, NAMED), `${String(more)} more`]);
};

function Kinds({ roles, log }: { roles: readonly string[]; log: ActionLog }): ReactNode {
  const queryClient = useQueryClient();
  const kinds = kindsRead(roles);
  const counts = useQuery(recordCountsQuery);
  const onRecord = new Map(counts.data?.kinds.map((kind) => [kind.kind, kind.count]));
  const isEmpty = counts.data?.kinds.every((kind) => kind.count === 0) ?? false;
  /** The kinds nothing is on record of, folded away once there is something of the others. */
  const none =
    counts.data === undefined || isEmpty
      ? []
      : ORDER.filter((kind) => kinds.includes(kind) && (onRecord.get(kind) ?? 0) === 0);
  const groups = RECORD_GROUPS.map((group) => ({
    name: group.name,
    kinds: group.kinds.filter((kind) => kinds.includes(kind) && !none.includes(kind)),
  })).filter((group) => group.kinds.length > 0);
  const lineOf = (kind: BookKind): ReactNode => (
    <KindLine
      key={kind}
      kind={kind}
      records={onRecord.get(kind)}
      isUnknown={counts.data === undefined && counts.isError}
      onSaid={log.record}
    />
  );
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
              file={everythingOnRecord(queryClient, kinds)}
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
      <Card>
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
            groups.flatMap(({ kinds }) => kinds),
          )}
        >
          <table className="pb-table pb-record-kinds" aria-label="Kinds of record">
            <KindHeads />
            {groups.map(({ name, kinds }) => (
              <tbody key={name}>
                <tr className="pb-group-row">
                  <th colSpan={3} scope="rowgroup">
                    {name}
                  </th>
                </tr>
                {kinds.map(lineOf)}
              </tbody>
            ))}
          </table>
        </TableWrap>
        {none.length === 0 ? null : (
          <Folded title={NONE_YET} about={noneWords(none)}>
            <table className="pb-table pb-record-kinds" aria-label={NONE_YET}>
              <KindHeads />
              <tbody>{none.map(lineOf)}</tbody>
            </table>
          </Folded>
        )}
      </Card>
      {isEmpty ? null : (
        <p className="pb-note">
          For a model or a dashboard of your own there is another file, with what the portal works
          out beside the records and with names that stay the same:{' '}
          <Link to="/data/dictionary">{EVERYTHING.title}</Link>.
        </p>
      )}
      {isEmpty || !privateMode ? null : (
        <p className="pb-note">
          The logos of your sponsors and companies have a page of their own:{' '}
          <Link to={LOGOS_LINK.to}>{LOGOS_LINK.label}</Link>.
        </p>
      )}
    </>
  );
}

function Records(): ReactNode {
  const me = useQuery(meQuery);
  const log = useActionLog();
  if (me.data === undefined) return <UntilKnown me={me} rows={8} />;
  if (canUse(me.data.roles, 'records')) return <Kinds roles={me.data.roles} log={log} />;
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
