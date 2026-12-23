import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Link, useParams, useSearch } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { Button } from '@fluentui/react-components';
import { mayRecordKind } from '@pb/contracts';
import type { BookCommandBody, BookFile, BookRow } from '@pb/contracts';
import { ApiError } from '../../api/client.js';
import { previewMode } from '../../app/env.js';
import { fetchDocumentPaper, meQuery } from '../../app/queries.js';
import { EmptyLine, Notice, PageHeader, PageSkeleton } from '../../components/ui.js';
import { ActionStatus, ReasonDialog } from '../../components/WorkflowActions.js';
import { plural } from '../../lib/format.js';
import { rolesLabel } from '../../lib/states.js';
import { useActionLog } from '../../lib/workflow.js';
import { waitingCasesQuery } from '../deal/underwriting-api.js';
import { FileActions } from '../documents/FileActions.js';
import { dayOf } from '../intake/intake.js';
import { bookFileQuery, reasonWanted, takenInQuery, useFileCommand, whyNotDone } from './api.js';
import type { TakenInFile as FileInList } from './api.js';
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
  count,
  fileSentence,
  isFromAnswer,
  isPaper,
  isWaiting,
  lowerFirst,
  noticeTone,
  rowsText,
  turnedDownBy,
} from './book.js';
import { CouldNotLoad, MayBeBehind, UntilKnown } from './CouldNotLoad.js';
import { DownloadButton } from './DownloadButton.js';
import { downloadTotals } from './downloads.js';
import { FiguresSection } from './Figures.js';
import { useFileDrop } from './file-drop.js';
import { useHeldFiles } from './held-files.js';
import { useIsHere } from './is-here.js';
import { LeftOutSection, TotalsNotice } from './LeftOut.js';
import { OwnDataOnly } from './OwnDataOnly.js';
import { usePanelClose } from './panel-close.js';
import { PaperBeside } from './Paper.js';
import { FILE_VIEWS, FROM_ANSWER, goTo } from './row-views.js';
import { RowsSection } from './Rows.js';
import { PanelRefusal } from './SidePanel.js';
import { setAsideWords, takeBackTitle, takenBackWords } from './take-back.js';
import { addedBefore } from './take-in.js';
import { TAKE_BACK_ID, TakeBackSection } from './TakeBack.js';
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
          <Button disabledFocusable={pending} onClick={() => setAsking({ for: 'turn down' })}>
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
          {mayRecordKind(row.kind, roles)
            ? `It changes a value that is locked, so it is added by the ${rolesLabel(BOOK_ROLES.unlock)} role, with a reason.`
            : `A base case is added by the ${rolesLabel(['deal_team'])} role.`}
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

/* ---- Other files of the same name ---- */

/** The other files of this name whose rows are in the book or wait for it, the newest first. */
function useOthersOfThisName(file: BookFile, isAsked: boolean): readonly FileInList[] {
  const files = useQuery({ ...takenInQuery, enabled: isAsked });
  return (files.data?.items ?? []).filter(
    ({ id, fileName, outcome }) =>
      fileName === file.fileName && id !== file.id && outcome !== 'taken_back',
  );
}

/**
 * That rows which wait here as new were added from another file of this name. A file read another
 * way adds its cash flows beside themselves, and who checks the rows did not see it being read.
 */
function AddedFromAnother({
  file,
  roles,
}: {
  file: BookFile;
  roles: readonly string[];
}): ReactNode {
  const waiting = file.rows.filter(isWaiting);
  const isAsked = waiting.some(({ effect }) => effect === 'new') && canUse(roles, 'list');
  const other = useOthersOfThisName(file, isAsked).find(({ counts }) => counts.promoted > 0);
  const then = useQuery({ ...bookFileQuery(other?.id ?? ''), enabled: other !== undefined });
  if (other === undefined || then.isPending) return null;
  const twice = then.data === undefined ? null : addedBefore(waiting, then.data.rows);
  if (twice === 0) return null;
  return (
    <Notice tone="watch" testId="added-from-another">
      Another file of this name was taken in on {dayOf(other.receivedAt)}.{' '}
      {twice === null
        ? 'Whether its rows are the ones here could not be looked up: compare the two before you add them.'
        : `If this is the same file, read another way, ${count(twice)} of the rows here ${twice === 1 ? 'is' : 'are'} in the book already: added again, ${twice === 1 ? 'it' : 'they'} would be there twice.`}{' '}
      <Link to="/data/files/$id" params={{ id: other.id }}>
        Open the other one
      </Link>
    </Notice>
  );
}

/* ---- What became of it ---- */

/** The same file as it was taken in at other times, or under another name. */
function SameFile({ file }: { file: BookFile }): ReactNode {
  const same = (file.sameAs ?? []).filter(({ id }) => id !== file.setAside?.replacedBy);
  if (same.length === 0) return null;
  return (
    <p className="pb-meta" data-testid="same-file">
      The same file was also taken in on{' '}
      {same.map(({ id, fileName, receivedAt }, at) => (
        <Fragment key={id}>
          {at === 0 ? '' : ', '}
          <Link to="/data/files/$id" params={{ id }}>
            {dayOf(receivedAt)}
            {fileName === file.fileName ? '' : ` as ${fileName}`}
          </Link>
        </Fragment>
      ))}
      .
    </p>
  );
}

/** That it was taken back or set aside since it was taken in, by whom and why. */
function WhatBecameOfIt({ file, roles }: { file: BookFile; roles: readonly string[] }): ReactNode {
  const { takenBack, setAside } = file;
  return (
    <>
      {takenBack === undefined ? null : (
        <Notice testId="taken-back">
          {takenBackWords(takenBack, file.source)}
          {file.source === 'book' && canUse(roles, 'take') ? (
            <>
              {' '}
              <Link to="/data/add">Add another file</Link>
            </>
          ) : null}
        </Notice>
      )}
      {setAside === undefined ? null : (
        <Notice testId="set-aside">
          {setAsideWords(setAside)}
          {setAside.replacedBy === null ? null : (
            <>
              {' '}
              <Link to="/data/files/$id" params={{ id: setAside.replacedBy }}>
                Open the newer one
              </Link>
            </>
          )}
        </Notice>
      )}
      <SameFile file={file} />
    </>
  );
}

/* ---- What is left ---- */

/** A case by what it is known by: its investment and the day it was made. */
const madeOn = (investmentId: string, caseDate: string): string => `${investmentId} ${caseDate}`;

/** The case an added row is of. A year is a row of its plan, which a file may bring in alone. */
function caseOf({ kind, status, recordId, values, links }: BookRow): string[] {
  if (status !== 'promoted') return [];
  if (kind === 'base_case') return recordId ? [recordId] : [];
  const { caseDate } = values;
  if (kind !== 'base_case_year' || !caseDate) return [];
  return links.flatMap(({ party, recordId: of }) =>
    party === 'investment' && of !== null ? [madeOn(of, caseDate)] : [],
  );
}

/** The base cases this file added to that still wait: nothing is compared with one before that. */
function CasesToConfirm({ file }: { file: BookFile }): ReactNode {
  const added = new Set(file.rows.flatMap(caseOf));
  const waiting = useQuery({ ...waitingCasesQuery(), enabled: added.size > 0 });
  const n = (waiting.data?.items ?? []).filter(
    ({ case: { id, investmentId, caseDate } }) =>
      added.has(id) || added.has(madeOn(investmentId, caseDate)),
  ).length;
  if (n === 0) return null;
  return (
    <Notice tone="watch" testId="cases-to-confirm">
      {plural(n, 'base case')} {n === 1 ? 'waits' : 'wait'} for a second person to confirm{' '}
      {n === 1 ? 'it' : 'them'}, one by one or all at once.{' '}
      <Link to="/portfolio/monitoring">Confirm under Monitoring</Link>
    </Notice>
  );
}

/** What still waits in the file and what moves it on, for the person who is reading. */
function WhatIsLeft({ file, roles }: { file: BookFile; roles: readonly string[] }): ReactNode {
  const held = useHeldFiles().find((one) => one.taken?.fileId === file.id && one.status === 'held');
  const { forApprover, forDealTeam } = addable(file.rows.filter(isWaiting), roles);
  const toSettle = file.rows.filter((row) => row.status === 'flagged').length;
  const one = toSettle === 1;
  // What is settled is added from the file as it is taken in then: the rows here stay as they were.
  const later = useOthersOfThisName(file, toSettle > 0 && canUse(roles, 'list')).find(
    ({ receivedAt }) => receivedAt > file.receivedAt,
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
      {forDealTeam.length === 0 ? null : (
        <Notice tone="watch" testId="for-deal-team">
          {rowsText(forDealTeam.length)}{' '}
          {forDealTeam.length === 1 ? 'is of a base case. It is' : 'are of base cases. They are'}{' '}
          added by the {rolesLabel(['deal_team'])} role.
        </Notice>
      )}
      <CasesToConfirm file={file} />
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

function TakenInFile({
  file,
  roles,
  cameToTakeBack,
  onAgain,
}: {
  file: BookFile;
  roles: readonly string[];
  /** The person came from a record to take back what this wrote. */
  cameToTakeBack: boolean;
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
  // A command takes its own button with it when nothing is left for it: focus goes to what it did. A
  // person who opened a row while it was on its way stays there.
  useEffect(() => {
    if (!acted.current) return;
    acted.current = false;
    if (document.activeElement === document.body) document.getElementById(STATUS_ID)?.focus();
  }, [file]);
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
  // Also of rows that say what was on record already: they hold on to it until they are taken back.
  const mayTakeBack =
    canUse(roles, 'takeBack') &&
    file.rows.some(({ status, takenBack }) => status === 'promoted' && takenBack !== true);
  const [isTaking, setIsTaking] = useState(cameToTakeBack && mayTakeBack);
  // A request that waits stays in sight: whoever decides on it comes here for that.
  const waits = file.takeBackAsked === true;
  const offersTakeBack = mayTakeBack && !waits && !isTaking;
  useEffect(() => {
    if (cameToTakeBack) goTo(document.getElementById(TAKE_BACK_ID));
  }, [cameToTakeBack]);
  const { documentId } = file;
  // Asked for each time the paper is shown, so that each reading of it is on the audit trail.
  const original = useCallback(() => fetchDocumentPaper(documentId ?? ''), [documentId]);
  const rows = (
    <>
      <AddedFromAnother file={file} roles={roles} />
      <WhatIsLeft file={file} roles={roles} />
      {file.rows.some(isWaiting) ? <TotalsNotice sheets={file.sheets} /> : null}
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
          onGive={canUse(roles, 'total') && file.takenBack === undefined ? kept.give : null}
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
          file.documentId === undefined && !offersTakeBack ? undefined : (
            <>
              {file.documentId === undefined ? null : (
                <FileActions
                  id={file.documentId}
                  fileName={file.fileName}
                  pdf={isPaper(file)}
                  log={log}
                />
              )}
              {offersTakeBack ? (
                <Button
                  onClick={() => {
                    setIsTaking(true);
                    requestAnimationFrame(() => goTo(document.getElementById(TAKE_BACK_ID)));
                  }}
                >
                  {takeBackTitle(file)}
                </Button>
              ) : null}
            </>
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
      <WhatBecameOfIt file={file} roles={roles} />
      {waits || isTaking ? (
        <TakeBackSection
          file={file}
          roles={roles}
          onDone={(words, { command }) => {
            // Asked for, it waits here for somebody else; otherwise it is over.
            if (command !== 'ask') setIsTaking(false);
            onDone(words);
          }}
          onFailed={onFailed}
          onClose={waits ? undefined : () => setIsTaking(false)}
        />
      ) : null}
      {isPaper(file) && documentId !== undefined ? (
        <PaperBeside name={file.fileName} read={original} hasOwnButton>
          {rows}
        </PaperBeside>
      ) : (
        rows
      )}
    </>
  );
}

function FileTakenIn(): ReactNode {
  const { id } = useParams({ from: '/app/data/files/$id' });
  const { takeBack } = useSearch({ from: '/app/data/files/$id' });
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
              detail:
                'Files taken in are read by operations, the deal team, approvers and auditors.',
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
      cameToTakeBack={takeBack === true}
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
