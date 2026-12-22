import { useCallback, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Link, useParams } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { Button } from '@fluentui/react-components';
import type { BookCommandBody, BookFile, BookRow } from '@pb/contracts';
import { BOOK_KIND_SPECS } from '@pb/validation';
import { ApiError } from '../../api/client.js';
import { previewMode } from '../../app/env.js';
import { meQuery } from '../../app/queries.js';
import { EmptyLine, Notice, PageHeader, PageSkeleton } from '../../components/ui.js';
import { ActionStatus, ReasonDialog } from '../../components/WorkflowActions.js';
import { rolesLabel } from '../../lib/states.js';
import { useActionLog } from '../../lib/workflow.js';
import { FileActions } from '../documents/FileActions.js';
import { dayOf } from '../intake/intake.js';
import { bookFileQuery, reasonWanted, takenInQuery, useFileCommand, whyNotDone } from './api.js';
import { arriveWith, useArrival } from './arrival.js';
import type { Arrival } from './arrival.js';
import {
  addable,
  addedSince,
  addedWords,
  approveBody,
  BOOK_ROLES,
  canUse,
  changesLocked,
  isFromAnswer,
  isPaper,
  isWaiting,
  lowerFirst,
  noticeTone,
  rowsText,
  takenWords,
  turnedDownBy,
  whatAndHowMany,
} from './book.js';
import { CouldNotLoad, MayBeBehind, UntilKnown } from './CouldNotLoad.js';
import { DownloadButton } from './DownloadButton.js';
import { downloadTotals } from './downloads.js';
import { FiguresSection } from './Figures.js';
import { useFileDrop } from './file-drop.js';
import { useHeldFiles } from './held-files.js';
import { useIsHere } from './is-here.js';
import { LeftOutSection } from './LeftOut.js';
import { OwnDataOnly } from './OwnDataOnly.js';
import { usePanelClose } from './panel-close.js';
import { FILE_VIEWS, FROM_ANSWER } from './row-views.js';
import { RowsSection } from './Rows.js';
import { PanelRefusal } from './SidePanel.js';
import { isPartial, openTotals, reasonSubject } from './totals.js';
import type { Held } from './totals.js';
import { TotalsSection } from './Totals.js';
import { useKeptTotals, useTotals } from './use-totals.js';
import './book.css';

const STATUS_ID = 'book-file-status';

/** What a command did, from the answer: counted from the rows it was for, never from what was asked. */
function resultWords(before: BookFile, after: BookFile, body: BookCommandBody): string {
  const its = ({ rows }: BookFile): BookRow[] =>
    rows.filter(({ id }) => body.rowIds === undefined || (id !== null && body.rowIds.includes(id)));
  if (body.command === 'approve') {
    const added = addedSince(its(before), its(after));
    const waits = after.rows.some((row) => isWaiting(row) && row.effect !== 'unchanged');
    return added === 0 && waits
      ? 'Nothing was added: what still waits here is added by someone else.'
      : addedWords(added);
  }
  const down = (file: BookFile): number =>
    its(file).filter((row) => row.status === 'rejected').length;
  return `${rowsText(down(after) - down(before))} turned down.`;
}

interface Outcome {
  done: (words: string) => void;
  failed: (words: string) => void;
  /** It needs a reason that nobody was asked for here, and the portal says what for. */
  ask: (why: string) => void;
}

/** The totals of a file as an approval meets them. */
interface Apart {
  /** The ones that differ and that nobody has said why of. */
  open: readonly Held[];
  /** Once what was typed is kept: rows are held against it. */
  settled: () => Promise<void>;
}

/** Issues commands on one file and says what each did, also when what issued it has gone by then. */
function useCommands(
  file: BookFile,
  apart: Apart,
): {
  pending: boolean;
  issue: (body: BookCommandBody, outcome: Outcome) => void;
} {
  const command = useFileCommand();
  const isHere = useIsHere();
  return {
    pending: command.isPending,
    issue: (body, { done, failed, ask }) => {
      command.mutateAsync({ file, body, after: apart.settled() }).then(
        (after) => done(resultWords(file, after, body)),
        (error: unknown) => {
          const wanted = body.reason === undefined ? reasonWanted(error) : null;
          if (isHere.current && wanted !== null) ask(wanted);
          else
            failed(
              whyNotDone(
                error,
                body.command === 'approve' ? 'Nothing was added.' : 'Nothing was turned down.',
              ),
            );
        },
      );
    },
  };
}

/** What a reason is asked for, with what the portal said when it was the first to ask. */
type Asking = { for: 'add'; why?: string } | { for: 'turn down' } | null;

/** What stands over the reason for adding rows. */
const addSubject = (
  rows: readonly BookRow[],
  file: BookFile,
  apart: Apart,
  why?: string,
): string =>
  why === undefined
    ? reasonSubject(rows, file.sheets, apart.open)
    : `${why} Your reason is kept with what you add.`;

/* ---- The whole file ---- */

function FileCommands({
  file,
  roles,
  apart,
  onDone,
  onFailed,
}: {
  file: BookFile;
  roles: readonly string[];
  apart: Apart;
  onDone: (words: string) => void;
  onFailed: (words: string) => void;
}): ReactNode {
  const [asking, setAsking] = useState<Asking>(null);
  const { pending, issue } = useCommands(file, apart);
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
  const outcome: Outcome = {
    done: onDone,
    failed: onFailed,
    ask: (why) => setAsking({ for: 'add', why }),
  };
  const add = (reason?: string): void => issue(approveBody(reason), outcome);
  return (
    <div className="pb-book-bar" data-testid="file-commands">
      <span className="pb-actions">
        {mayAdd ? (
          <Button
            appearance="primary"
            disabledFocusable={pending}
            onClick={() => {
              if (rows.some(changesLocked) || apart.open.length > 0) setAsking({ for: 'add' });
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
              setAsking({ for: 'turn down' });
            }}
          >
            {downWords}
          </Button>
        )}
      </span>
      {asking === null ? null : (
        <ReasonDialog
          title={asking.for === 'add' ? addWords : downWords}
          subject={
            asking.for === 'add'
              ? addSubject(rows, file, apart, asking.why)
              : `Nothing of ${down.length === 1 ? 'it' : 'them'} is added to the book. The rows stay with the file, with your reason.`
          }
          onCancel={() => setAsking(null)}
          onSubmit={(reason) => {
            setAsking(null);
            if (asking.for === 'add') add(reason);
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
  apart,
  onDone,
  onFailed,
}: {
  file: BookFile;
  row: BookRow;
  roles: readonly string[];
  apart: Apart;
  onDone: (words: string) => void;
  /** Said on the page, once the panel is closed or shows another row. */
  onFailed: (words: string) => void;
}): ReactNode {
  const [asking, setAsking] = useState<Asking>(null);
  // Said here, beside the button, and not only at the top of the page behind the panel.
  const [failed, setFailed] = useState<string | null>(null);
  const { pending, issue } = useCommands(file, apart);
  const close = usePanelClose();
  const isHere = useIsHere();
  const { id } = row;
  const waiting = isWaiting(row) && row.effect !== 'unchanged';
  const ready = waiting && addable([row], roles).rows.length > 0 && canUse(roles, 'decide');
  const down = turnedDownBy([row], roles).length > 0;
  if (id === null || (!waiting && !down)) return null;
  const run = (body: BookCommandBody): void => {
    setAsking(null);
    setFailed(null);
    issue(
      { ...body, rowIds: [id] },
      {
        done: (words) => {
          onDone(words);
          if (isHere.current) close();
        },
        failed: (words) => {
          if (isHere.current) setFailed(words);
          else onFailed(`${row.title}: ${lowerFirst(words)}`);
        },
        ask: (why) => setAsking({ for: 'add', why }),
      },
    );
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
              if (changesLocked(row) || apart.open.length > 0) setAsking({ for: 'add' });
              else run({ command: 'approve' });
            }}
          >
            Add this row
          </Button>
        ) : null}
        {down ? (
          <Button disabledFocusable={pending} onClick={() => setAsking({ for: 'turn down' })}>
            Turn it down
          </Button>
        ) : null}
      </span>
      {asking === null ? null : (
        <ReasonDialog
          title={asking.for === 'add' ? 'Add this row' : 'Turn it down'}
          subject={
            asking.for === 'add'
              ? addSubject([row], file, apart, asking.why)
              : 'Nothing of it is added to the book. The row stays with the file, with your reason.'
          }
          onCancel={() => setAsking(null)}
          onSubmit={(reason) =>
            run({ command: asking.for === 'add' ? 'approve' : 'reject', reason })
          }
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
  // What is settled is added from the file as it is taken in then: the rows here stay as they were.
  const files = useQuery({
    ...takenInQuery,
    enabled: toSettle > 0 && canUse(roles, 'list'),
  });
  const later = files.data?.items.find(
    ({ fileName, receivedAt }) => fileName === file.fileName && receivedAt > file.receivedAt,
  );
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
          {held !== undefined ? (
            <Link to="/data/add/$key" params={{ key: held.key }}>
              Settle {one ? 'it' : 'them'}
            </Link>
          ) : later !== undefined ? (
            <>
              A file of this name was taken in later. What was settled there is added there and
              stays open here
              {canUse(roles, 'turnDownUnsettled') ? ': turn it down here once it is' : ''}.{' '}
              <Link to="/data/files/$id" params={{ id: later.id }}>
                Open the later one
              </Link>
            </>
          ) : canUse(roles, 'take') ? (
            <>
              Add the file again, answer what it asks, and {one ? 'it is' : 'they are'} added.{' '}
              <Link to="/data/add">Go to Add files</Link>
            </>
          ) : null}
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

function TakenInFile({
  file,
  roles,
  onAgain,
}: {
  file: BookFile;
  roles: readonly string[];
  /** Asks for it again; null while what is shown is as it stands. */
  onAgain: (() => void) | null;
}): ReactNode {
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
  const kept = useKeptTotals(file);
  const totals = useTotals(file, kept.given);
  const apart: Apart = {
    open: totals === null ? [] : openTotals(file, totals),
    settled: kept.settled,
  };
  // The last command took the buttons with it: focus goes to what it did.
  useEffect(() => {
    if (open || !acted.current) return;
    acted.current = false;
    document.getElementById(STATUS_ID)?.focus();
  }, [open]);
  const isHere = useIsHere();
  /** Said here, or when the page is opened again if the person has left it meanwhile. */
  const say = (tone: Arrival['tone'], words: string): void => {
    if (isHere.current) log.record(tone, words);
    else arriveWith({ fileId: file.id, tone, words });
  };
  const onDone = (words: string): void => {
    acted.current = true;
    say('good', words);
  };
  const onFailed = (words: string): void => say('bad', words);
  return (
    <>
      <PageHeader
        crumbs={
          file.source === 'entry'
            ? [{ label: 'Records', to: '/data/records' }]
            : [{ label: 'Add files', to: '/data/add' }]
        }
        title={<span className="pb-book-title">{file.fileName}</span>}
        meta={
          file.documentId === undefined ? (
            fileSentence(file)
          ) : (
            <>
              {fileSentence(file)}{' '}
              <Link to="/documents/$id" params={{ id: file.documentId }}>
                Kept among the documents
              </Link>
            </>
          )
        }
        actions={
          file.documentId === undefined ? undefined : (
            <FileActions
              id={file.documentId}
              fileName={file.fileName}
              pdf={isPaper(file)}
              log={log}
            />
          )
        }
      />
      <FileCommands file={file} roles={roles} apart={apart} onDone={onDone} onFailed={onFailed} />
      <ActionStatus latest={log.latest} testId={STATUS_ID} id={STATUS_ID} />
      {onAgain === null ? null : (
        <MayBeBehind onAgain={onAgain}>
          The portal did not answer when this file was looked at again, so its rows may stand
          otherwise by now.
        </MayBeBehind>
      )}
      <WhatIsLeft file={file} roles={roles} />
      {file.findings.map((finding, at) => (
        <Notice key={at} tone={noticeTone(finding)}>
          {finding.message}
        </Notice>
      ))}
      <FiguresSection file={file} />
      {totals === null ? null : (
        <TotalsSection
          now={totals}
          sheets={file.sheets}
          where="file"
          partial={isPartial(file)}
          made={file.rows.filter(isFromAnswer).length}
          done={!open}
          failed={kept.failed}
          onGive={canUse(roles, 'total') ? kept.give : null}
          actions={
            <DownloadButton
              label="Download them"
              make={() => downloadTotals(file, fileSentence(file), totals)}
              onSaid={log.record}
            />
          }
        />
      )}
      <RowsSection
        title="Rows"
        rows={file.rows}
        sheets={file.sheets}
        paper={isPaper(file)}
        by="standing"
        views={FILE_VIEWS}
        view={view}
        onView={setView}
        empty={{
          changed: 'No row changes what was on record',
          waiting: 'No row is waiting',
          to_settle: 'Nothing is left to settle',
          added: 'No row was added',
          on_record: 'No row was on record already',
          turned_down: 'No row was turned down',
          [FROM_ANSWER]: 'No payment was made from an answer',
        }}
        foot={(row) => (
          <RowCommands
            key={row.id}
            file={file}
            row={row}
            roles={roles}
            apart={apart}
            onDone={onDone}
            onFailed={onFailed}
          />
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
  if (me.data === undefined) return <UntilKnown me={me} rows={6} />;
  if (file.isPending) return <PageSkeleton rows={6} />;
  // Rows that were read once stay in sight when they cannot be read again.
  if (file.data === undefined)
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
          <CouldNotLoad
            query={file}
            subject="File"
            forbidden={{
              title: 'You cannot open this file',
              detail: `Files taken in are read by ${rolesLabel(BOOK_ROLES.open)}.`,
            }}
          />
        )}
      </>
    );
  return (
    <TakenInFile
      key={file.data.id}
      file={file.data}
      roles={me.data.roles}
      onAgain={file.isError ? () => void file.refetch() : null}
    />
  );
}

/**
 * A file taken in (decision 0041, D6): its rows and what happened to each, and the commands for
 * those that wait. Nothing of it reaches the book until a person adds it here.
 */
export function FileTakenInPage(): ReactNode {
  return previewMode ? <OwnDataOnly title="File taken in" /> : <FileTakenIn />;
}
