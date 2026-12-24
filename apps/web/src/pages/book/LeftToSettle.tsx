import { useState } from 'react';
import type { ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import type { BookFile, BookRow } from '@pb/contracts';
import { BOOK_KIND_SPECS } from '@pb/validation';
import { DownloadTable, TablesOf } from '../../components/DownloadTable.js';
import { Card, SectionHeader } from '../../components/ui.js';
import { ReasonDialog } from '../../components/WorkflowActions.js';
import { joinList } from '../../lib/format.js';
import { tableFile } from '../../lib/table-file.js';
import type { FileColumn } from '../../lib/table-file.js';
import type { TakenInFile as FileInList } from './api.js';
import { canUse, isWaiting, RECORD_LACKED, rowsText, rowsToSettle } from './book.js';
import { useHeldFiles } from './held-files.js';
import './book.css';

/** What holds a row back, as its own panel says it. */
const whatIsWrong = ({ links, findings }: BookRow): string =>
  [
    ...links.flatMap(({ state, name, candidates }) =>
      state === 'near'
        ? [`"${name}" is close to ${joinList(candidates.map((one) => `"${one.name}"`))}.`]
        : [],
    ),
    ...findings.flatMap(({ severity, message }) => (severity === 'error' ? [message] : [])),
  ].join(' ');

const whatHelps = ({ links, findings }: BookRow): string => {
  if (links.some(({ state }) => state === 'near'))
    return 'Add the file again and say whether the two names are one.';
  if (
    findings.some(
      ({ severity, code }) => severity === 'error' && Object.hasOwn(RECORD_LACKED, code),
    )
  )
    return 'Add the file again and have what is not on record opened, or add it under Records first.';
  return 'Correct it in the file and add the file again, or leave the row out there.';
};

const COLUMNS: readonly FileColumn<BookRow>[] = [
  ['Sheet', 'text', ({ sheet }) => sheet],
  ['Row', 'count', ({ row }) => row],
  ['What it is', 'text', ({ kind }) => BOOK_KIND_SPECS[kind].label],
  ['Record', 'text', ({ title }) => title],
  ['What is wrong', 'text', whatIsWrong],
  ['What helps', 'text', whatHelps],
];

/**
 * The rows of a file that wait for an answer, once it was taken in (decision 0041, D52): that
 * nothing else waits for them, what settles them, and a list of them to correct in the file.
 */
export function LeftToSettle({
  file,
  roles,
  later,
  pending,
  onTurnDown,
}: {
  file: BookFile;
  roles: readonly string[];
  /** A file of this name that was taken in after it. */
  later: FileInList | undefined;
  /** A command of this file is on its way. */
  pending: boolean;
  /** Turns them down, with why; null for who may not. */
  onTurnDown: ((reason: string) => void) | null;
}): ReactNode {
  const [asking, setAsking] = useState(false);
  const held = useHeldFiles().find((one) => one.taken?.fileId === file.id && one.status === 'held');
  const rows = rowsToSettle(file);
  if (rows.length === 0) return null;
  const one = rows.length === 1;
  const them = one ? 'it' : 'them';
  const ready = file.rows.some((row) => isWaiting(row) && row.effect !== 'unchanged');
  const added = file.rows.some(({ status }) => status === 'promoted');
  return (
    <Card testId="left-to-settle">
      <SectionHeader
        actions={
          <TablesOf id={file.id} name={file.fileName}>
            <DownloadTable file={tableFile('file.left', COLUMNS, rows)} />
          </TablesOf>
        }
      >
        {rowsText(rows.length)} {one ? 'waits' : 'wait'} for an answer
      </SectionHeader>
      <p className="pb-book-waits">
        {ready
          ? `The others can be added without ${them}. `
          : added
            ? `What could be added is in the book and works without ${them}. `
            : ''}
        {held !== undefined
          ? null
          : later !== undefined
            ? `A file of this name was taken in later. What was settled there is added there and stays open here${onTurnDown === null ? '' : ': turn it down here once it is'}.`
            : canUse(roles, 'take')
              ? `To settle ${them}, add the same file again: it asks ${one ? 'what it has to know' : 'about them in a few questions'}, and nothing that is in the book is added twice.`
              : null}
      </p>
      <span className="pb-actions">
        {held !== undefined ? (
          <Link className="pb-link-button" to="/data/add/$key" params={{ key: held.key }}>
            Settle {them}
          </Link>
        ) : later !== undefined ? (
          <Link className="pb-link-button" to="/data/files/$id" params={{ id: later.id }}>
            Open the later one
          </Link>
        ) : canUse(roles, 'take') ? (
          <Link className="pb-link-button" to="/data/add">
            Add the file again
          </Link>
        ) : null}
        {onTurnDown === null ? null : (
          <button
            type="button"
            className="pb-btn-quiet"
            aria-disabled={pending}
            onClick={() => {
              if (!pending) setAsking(true);
            }}
          >
            Turn {them} down
          </button>
        )}
      </span>
      {asking && onTurnDown !== null ? (
        <ReasonDialog
          title={`Turn down ${rowsText(rows.length)}`}
          subject={`Nothing of ${them} is added to the book. The rows stay with the file, with your reason.`}
          onCancel={() => setAsking(false)}
          onSubmit={(reason) => {
            setAsking(false);
            onTurnDown(reason);
          }}
        />
      ) : null}
    </Card>
  );
}
