import { useCallback, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Link, useParams } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { Button } from '@fluentui/react-components';
import type { BookCommandBody, BookFile, BookRow } from '@pb/contracts';
import { BOOK_KIND_SPECS } from '@pb/validation';
import { ApiError } from '../../api/client.js';
import { previewMode } from '../../app/env.js';
import { describeActionError } from '../../app/mutations.js';
import { meQuery } from '../../app/queries.js';
import { EmptyLine, Notice, PageHeader, PageSkeleton } from '../../components/ui.js';
import { UnavailableState } from '../../components/UnavailableState.js';
import { ActionStatus, ReasonDialog } from '../../components/WorkflowActions.js';
import { rolesLabel } from '../../lib/states.js';
import { useActionLog } from '../../lib/workflow.js';
import { dayOf } from '../intake/intake.js';
import { bookFileQuery, useFileCommand, wantsReason } from './api.js';
import { useArrival } from './arrival.js';
import {
  addable,
  addedSince,
  addedWords,
  approveBody,
  BOOK_ROLES,
  canUse,
  changesLocked,
  isPaper,
  isWaiting,
  noticeTone,
  rowsText,
  takenWords,
  turnedDownBy,
  whatAndHowMany,
} from './book.js';
import { useFileDrop } from './file-drop.js';
import { useHeldFiles } from './held-files.js';
import { LeftOutSection } from './LeftOut.js';
import { OwnDataOnly } from './OwnDataOnly.js';
import { usePanelClose } from './panel-close.js';
import { STANDING_VIEWS } from './row-views.js';
import { RowsSection } from './Rows.js';
import { PanelRefusal } from './SidePanel.js';
import './book.css';

const STATUS_ID = 'book-file-status';

/** Said over the reason a locked value changes for: what it is for, and how many it is about. */
const lockedSubject = (rows: readonly BookRow[]): string => {
  const n = rows.filter(changesLocked).length;
  const what =
    n === 0
      ? 'A value that is locked would change'
      : `${rowsText(n)} ${n === 1 ? 'changes a value that is locked' : 'change values that are locked'}`;
  return `${what}. Your reason is kept with the change.`;
};

/** What a command did, from the answer: counted from the rows, never from what was asked. */
function resultWords(before: readonly BookRow[], after: BookFile, body: BookCommandBody): string {
  if (body.command === 'approve') {
    const added = addedSince(before, after.rows);
    const waits = after.rows.some((row) => isWaiting(row) && row.effect !== 'unchanged');
    return added === 0 && waits
      ? 'Nothing was added: what still waits here is added by someone else.'
      : addedWords(added);
  }
  const down = (rows: readonly BookRow[]): number =>
    rows.filter((row) => row.status === 'rejected').length;
  return `${rowsText(down(after.rows) - down(before))} turned down.`;
}

interface Outcome {
  done: (words: string) => void;
  failed: (words: string) => void;
  /** A value that is locked would change, and the command did not say why. */
  ask: () => void;
}

/** Issues commands on one file and says what each did. */
function useCommands(file: BookFile): {
  pending: boolean;
  issue: (body: BookCommandBody, outcome: Outcome) => void;
} {
  const command = useFileCommand();
  return {
    pending: command.isPending,
    issue: (body, { done, failed, ask }) => {
      const before = file.rows;
      command.mutate(
        { id: file.id, body },
        {
          onSuccess: (after) => done(resultWords(before, after, body)),
          onError: (error) => {
            if (body.reason === undefined && wantsReason(error)) ask();
            else
              failed(
                `${body.command === 'approve' ? 'Nothing was added.' : 'Nothing was turned down.'} ${describeActionError(error)}`,
              );
          },
        },
      );
    },
  };
}

/* ---- The whole file ---- */

function FileCommands({
  file,
  roles,
  onDone,
  onFailed,
}: {
  file: BookFile;
  roles: readonly string[];
  onDone: (words: string) => void;
  onFailed: (words: string) => void;
}): ReactNode {
  const [asking, setAsking] = useState<'add' | 'turn down' | null>(null);
  const { pending, issue } = useCommands(file);
  const turnDown = useRef<HTMLButtonElement | null>(null);
  const captureTurnDown = useCallback((el: HTMLButtonElement | null): void => {
    turnDown.current = el;
  }, []);
  const returnFocus = useRef(false);
  // The dialog has no trigger of its own: when it closes, focus goes back to what opened it.
  useEffect(() => {
    if (asking !== null || !returnFocus.current) return;
    returnFocus.current = false;
    turnDown.current?.focus();
  }, [asking]);
  const { rows } = addable(file.rows.filter(isWaiting), roles);
  const down = turnedDownBy(file.rows, roles);
  const mayAdd = canUse(roles, 'decide') && rows.length > 0;
  if (!mayAdd && down.length === 0) return null;
  const addWords = `Add ${rowsText(rows.length)}`;
  const downWords = `Turn down ${rowsText(down.length)}`;
  const outcome: Outcome = { done: onDone, failed: onFailed, ask: () => setAsking('add') };
  const add = (reason?: string): void => issue(approveBody(reason), outcome);
  return (
    <div className="pb-book-bar" data-testid="file-commands">
      <span className="pb-actions">
        {mayAdd ? (
          <Button
            appearance="primary"
            disabledFocusable={pending}
            onClick={() => {
              if (rows.some(changesLocked)) setAsking('add');
              else add();
            }}
          >
            {addWords}
          </Button>
        ) : null}
        {down.length === 0 ? null : (
          <Button
            ref={captureTurnDown}
            disabledFocusable={pending}
            onClick={() => {
              returnFocus.current = true;
              setAsking('turn down');
            }}
          >
            {downWords}
          </Button>
        )}
      </span>
      {asking === null ? null : (
        <ReasonDialog
          title={asking === 'add' ? addWords : downWords}
          subject={
            asking === 'add'
              ? lockedSubject(rows)
              : `Nothing of ${down.length === 1 ? 'it' : 'them'} is added to the book. The rows stay with the file, with your reason.`
          }
          onCancel={() => setAsking(null)}
          onSubmit={(reason) => {
            setAsking(null);
            if (asking === 'add') add(reason);
            else
              issue(
                {
                  command: 'reject',
                  rowIds: down.flatMap((row) => (row.id === null ? [] : [row.id])),
                  reason,
                },
                outcome,
              );
          }}
        />
      )}
    </div>
  );
}

/* ---- One row, at the foot of its panel ---- */

function RowCommands({
  file,
  row,
  roles,
  onDone,
}: {
  file: BookFile;
  row: BookRow;
  roles: readonly string[];
  onDone: (words: string) => void;
}): ReactNode {
  const [asking, setAsking] = useState<'add' | 'turn down' | null>(null);
  // Said here, beside the button, and not only at the top of the page behind the panel.
  const [failed, setFailed] = useState<string | null>(null);
  const { pending, issue } = useCommands(file);
  const close = usePanelClose();
  const { id } = row;
  const waiting = isWaiting(row) && row.effect !== 'unchanged';
  const ready = waiting && addable([row], roles).rows.length > 0 && canUse(roles, 'decide');
  const down = turnedDownBy([row], roles).length > 0;
  if (id === null || (!waiting && !down)) return null;
  const run = (body: BookCommandBody): void => {
    setAsking(null);
    setFailed(null);
    const done = (words: string): void => {
      onDone(words);
      close();
    };
    issue({ ...body, rowIds: [id] }, { done, failed: setFailed, ask: () => setAsking('add') });
  };
  return (
    <>
      <PanelRefusal words={failed === null ? [] : [failed]} />
      {waiting && !ready ? (
        <p className="pb-meta">
          It changes a value that is locked, so it is added by the {rolesLabel(BOOK_ROLES.unlock)}{' '}
          role, with a reason.
        </p>
      ) : null}
      <span className="pb-actions">
        {ready ? (
          <Button
            appearance="primary"
            disabledFocusable={pending}
            onClick={() => {
              if (changesLocked(row)) setAsking('add');
              else run({ command: 'approve' });
            }}
          >
            Add this row
          </Button>
        ) : null}
        {down ? (
          <Button disabledFocusable={pending} onClick={() => setAsking('turn down')}>
            Turn it down
          </Button>
        ) : null}
      </span>
      {asking === null ? null : (
        <ReasonDialog
          title={asking === 'add' ? 'Add this row' : 'Turn it down'}
          subject={
            asking === 'add'
              ? lockedSubject([row])
              : 'Nothing of it is added to the book. The row stays with the file, with your reason.'
          }
          onCancel={() => setAsking(null)}
          onSubmit={(reason) => run({ command: asking === 'add' ? 'approve' : 'reject', reason })}
        />
      )}
    </>
  );
}

/* ---- What is left ---- */

/** What still waits in the file and what moves it on, for the person who is reading. */
function WhatIsLeft({ file, roles }: { file: BookFile; roles: readonly string[] }): ReactNode {
  const held = useHeldFiles().find((one) => one.taken?.fileId === file.id && one.status === 'held');
  const { forApprover } = addable(file.rows.filter(isWaiting), roles);
  const toSettle = file.rows.filter((row) => row.status === 'flagged').length;
  const one = toSettle === 1;
  return (
    <>
      {forApprover.length === 0 ? null : (
        <Notice tone="watch" testId="for-approver">
          {rowsText(forApprover.length)}{' '}
          {forApprover.length === 1
            ? 'changes a value that is locked. It is'
            : 'change values that are locked. They are'}{' '}
          added by the {rolesLabel(BOOK_ROLES.unlock)} role, with a reason.
        </Notice>
      )}
      {toSettle === 0 ? null : (
        <Notice tone="watch" testId="left-to-settle">
          {rowsText(toSettle)} {one ? 'is' : 'are'} left to settle.{' '}
          {!canUse(roles, 'take') ? null : held === undefined ? (
            <>
              Add the file again, answer what it asks, and {one ? 'it is' : 'they are'} added.{' '}
              <Link to="/data/add">Go to Add files</Link>
            </>
          ) : (
            <Link to="/data/add/$key" params={{ key: held.key }}>
              Settle {one ? 'it' : 'them'}
            </Link>
          )}
        </Notice>
      )}
    </>
  );
}

/* ---- The page ---- */

/** "Holdings schedule, 42 rows: 41 added, 1 to settle. Taken in Dec 21, 2026 by Operations One." */
function fileSentence(file: BookFile): string {
  const by = `${dayOf(file.receivedAt)}${file.receivedBy === null ? '' : ` by ${file.receivedBy}`}`;
  const [first] = file.rows;
  if (file.source === 'entry')
    return `${first === undefined ? 'A record' : BOOK_KIND_SPECS[first.kind].label} entered in a form ${by}.`;
  return `${whatAndHowMany(file)}: ${takenWords(file.rows)}. Taken in ${by}.`;
}

function TakenInFile({ file, roles }: { file: BookFile; roles: readonly string[] }): ReactNode {
  const arrival = useArrival(file.id);
  const log = useActionLog();
  const [view, setView] = useState('all');
  const acted = useRef(false);
  const { record } = log;
  useEffect(() => {
    if (arrival === null) return;
    record(arrival.tone, arrival.words);
    document.getElementById(STATUS_ID)?.focus();
  }, [arrival, record]);
  const open = file.rows.some((row) => isWaiting(row) || row.status === 'flagged');
  // The last command took the buttons with it: focus goes to what it did.
  useEffect(() => {
    if (open || !acted.current) return;
    acted.current = false;
    document.getElementById(STATUS_ID)?.focus();
  }, [open]);
  const onDone = (words: string): void => {
    acted.current = true;
    log.record('good', words);
  };
  return (
    <>
      <PageHeader
        crumbs={
          file.source === 'entry'
            ? [{ label: 'Records', to: '/data/records' }]
            : [{ label: 'Add files', to: '/data/add' }]
        }
        title={<span className="pb-book-title">{file.fileName}</span>}
        meta={fileSentence(file)}
      />
      <FileCommands
        file={file}
        roles={roles}
        onDone={onDone}
        onFailed={(words) => log.record('bad', words)}
      />
      <ActionStatus latest={log.latest} testId={STATUS_ID} id={STATUS_ID} />
      <WhatIsLeft file={file} roles={roles} />
      {file.findings.map((finding, at) => (
        <Notice key={at} tone={noticeTone(finding)}>
          {finding.message}
        </Notice>
      ))}
      <RowsSection
        title="Rows"
        rows={file.rows}
        sheets={file.sheets}
        paper={isPaper(file)}
        by="standing"
        views={STANDING_VIEWS}
        view={view}
        onView={setView}
        empty={{
          waiting: 'No row is waiting',
          to_settle: 'Nothing is left to settle',
          added: 'No row was added',
          on_record: 'No row was on record already',
          turned_down: 'No row was turned down',
        }}
        foot={(row) => (
          <RowCommands key={row.id} file={file} row={row} roles={roles} onDone={onDone} />
        )}
      />
      {file.sheets.length === 0 ? null : (
        <LeftOutSection sheets={file.sheets} rows={file.rows} paper={isPaper(file)} choices={{}} />
      )}
    </>
  );
}

function FileTakenIn(): ReactNode {
  const { id } = useParams({ from: '/app/data/files/$id' });
  const me = useQuery(meQuery);
  const file = useQuery(bookFileQuery(id));
  useFileDrop(null);
  if (file.isPending || me.isPending) return <PageSkeleton rows={6} />;
  if (file.isError)
    return (
      <>
        <PageHeader crumbs={[{ label: 'Add files', to: '/data/add' }]} title="File taken in" />
        {file.error instanceof ApiError && file.error.status === 404 ? (
          <>
            <EmptyLine
              title="There is no file here"
              detail="It may belong to an earlier version of the book."
              testId="no-file"
            />
            <p>
              <Link to="/data/add">Go to Add files</Link>
            </p>
          </>
        ) : (
          <UnavailableState
            error={file.error}
            subject="File"
            forbidden={{
              title: 'You cannot open this file',
              detail: `Files taken in are read by ${rolesLabel(BOOK_ROLES.open)}.`,
            }}
          />
        )}
      </>
    );
  return <TakenInFile key={file.data.id} file={file.data} roles={me.data?.roles ?? []} />;
}

/**
 * A file taken in (decision 0041, D6): its rows and what happened to each, and the commands for
 * those that wait. Nothing of it reaches the book until a person adds it here.
 */
export function FileTakenInPage(): ReactNode {
  return previewMode ? <OwnDataOnly title="File taken in" /> : <FileTakenIn />;
}
