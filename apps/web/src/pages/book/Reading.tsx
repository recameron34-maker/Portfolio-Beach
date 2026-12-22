import { useState } from 'react';
import type { ReactNode } from 'react';
import { Link, useNavigate, useParams } from '@tanstack/react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '@fluentui/react-components';
import type { BookReading, BookRow } from '@pb/contracts';
import { previewMode } from '../../app/env.js';
import { meQuery } from '../../app/queries.js';
import {
  Card,
  EmptyLine,
  Notice,
  PageHeader,
  RowsSkeleton,
  SectionHeader,
} from '../../components/ui.js';
import { ActionStatus, ReasonDialog } from '../../components/WorkflowActions.js';
import { useNarrowScreen } from '../../lib/media.js';
import { blockedTitle, useActionLog } from '../../lib/workflow.js';
import { bookFileQuery, useBookWrite, whyNotDone } from './api.js';
import { arriveWith } from './arrival.js';
import {
  addable,
  BOOK_ROLES,
  canUse,
  changesLocked,
  count,
  isFromAnswer,
  isPaper,
  isUnknown,
  noticeTone,
  openedByParty,
  partyCount,
  readingSentence,
  rowsText,
  thingsToSettle,
  totalsApart,
  whyNoRows,
} from './book.js';
import { sayExcept, sayRowLeftOut, saySheetUsed } from './choices.js';
import { UntilKnown } from './CouldNotLoad.js';
import { useFileDrop } from './file-drop.js';
import {
  bodyOf,
  failTaking,
  markTaken,
  say,
  sayTotals,
  startAgain,
  startTaking,
  TAKING_WORDS,
  useHeldFile,
  useReading,
} from './held-files.js';
import type { HeldFile, ReadingNow } from './held-files.js';
import { HowReadSection } from './HowRead.js';
import { useIsHere } from './is-here.js';
import { KeepPlace } from './KeepPlace.js';
import { LeftOutSection } from './LeftOut.js';
import { OwnDataOnly } from './OwnDataOnly.js';
import { usePanelClose } from './panel-close.js';
import { RecordResult } from './RecordButton.js';
import { FROM_ANSWER, READING_VIEWS, useShowRows } from './row-views.js';
import { RowsSection } from './Rows.js';
import { SettleSection } from './Settle.js';
import { addedBefore, takeIn, whatIsLeft, whatStaysOpen } from './take-in.js';
import { apartNote, isPartial, openTotals, reasonSubject } from './totals.js';
import type { TotalsNow } from './totals.js';
import { TotalsSection } from './Totals.js';
import { useTotals } from './use-totals.js';
import './book.css';

const CRUMBS = [{ label: 'Add files', to: '/data/add' }];

/* ---- Records that will be opened ---- */

const FIRST_NAMES = 12;

function OpenedNames({ names }: { names: readonly string[] }): ReactNode {
  const [all, setAll] = useState(false);
  const shown = all ? names : names.slice(0, FIRST_NAMES);
  return (
    <>
      {shown.join(', ')}
      {shown.length < names.length ? (
        <button type="button" className="pb-btn-quiet" onClick={() => setAll(true)}>
          and {count(names.length - shown.length)} more
        </button>
      ) : null}
    </>
  );
}

/** The records that do not exist yet and will, by sort: nothing appears that was not shown here. */
function OpensSection({ opens }: { opens: BookReading['opens'] }): ReactNode {
  const sorts = openedByParty(opens);
  if (sorts.length === 0) return null;
  return (
    <Card testId="opens">
      <SectionHeader>Records that will be opened</SectionHeader>
      <dl className="pb-book-opens">
        {sorts.map(({ party, names }) => (
          <div key={party}>
            <dt>{partyCount(party, names.length)}</dt>
            <dd>
              <OpenedNames names={names} />
            </dd>
          </div>
        ))}
      </dl>
    </Card>
  );
}

/* ---- Adding it ---- */

/** Why nothing can be added now, in words that say what to do, or null when something can. */
function whyBlocked(
  file: HeldFile,
  { reading, settled, problem, before }: Current,
  roles: readonly string[],
): string | null {
  if (!canUse(roles, 'take')) return blockedTitle({ allowed: false, roles: BOOK_ROLES.take });
  if (file.taking !== null) return TAKING_WORDS[file.taking];
  if (problem !== null) return 'Nothing can be added until it is read again.';
  if (!settled) return 'Reading the file again with your answers.';
  if (before === null) return 'Looking up what was added from this file before.';
  const { rows, forApprover, toSettle } = addable(reading.rows, roles);
  if (rows.length > 0) return null;
  if (forApprover.length > 0)
    return 'It only changes values that are locked. Send it for review: an approver adds it.';
  if (thingsToSettle(reading, file.choices) > 0 || toSettle.length > 0)
    return 'Settle what is below first.';
  return reading.rows.length === 0
    ? 'There is nothing in it to add.'
    : 'Everything in it is on record already.';
}

/** What is known of a file that has been read at least once. */
interface Current extends Pick<ReadingNow, 'settled' | 'problem'> {
  reading: BookReading;
  before: Before;
}

/**
 * How many of its new rows are in the book already, as the file was read when it was taken in
 * before: null until that has been looked up, and unknown when it cannot be.
 */
type Before = number | null | 'unknown';

function useBefore(reading: BookReading | null, roles: readonly string[]): Before {
  const isAsked =
    reading !== null && reading.fileId !== null && reading.counts.new > 0 && canUse(roles, 'open');
  const file = useQuery({ ...bookFileQuery(reading?.fileId ?? ''), enabled: isAsked });
  if (!isAsked) return 0;
  if (file.data !== undefined) return addedBefore(reading.rows, file.data.rows);
  return file.isError ? 'unknown' : null;
}

function AddBar({
  file,
  now,
  totals,
  roles,
}: {
  file: HeldFile;
  now: Current;
  totals: TotalsNow | null;
  roles: readonly string[];
}): ReactNode {
  const { reading, before } = now;
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [asking, setAsking] = useState(false);
  const take = useBookWrite(takeIn);
  const isHere = useIsHere();
  const { rows, forApprover } = addable(reading.rows, roles);
  const left = whatIsLeft(reading, roles);
  const blocked = whyBlocked(file, now, roles);
  const mayTake = canUse(roles, 'take');
  // Someone who may take a file in and not add its rows sends it to those who may.
  const mayAdd = mayTake && canUse(roles, 'decide');
  const ready = rows.length + forApprover.length;
  const current = now.settled && now.problem === null && file.taking === null && before !== null;
  const issue = (review: boolean, reason?: string): void => {
    const body = bodyOf(file, file.choices);
    if (body === null) return;
    setAsking(false);
    startTaking(file.key, review ? 'review' : 'add');
    const { expected } = file;
    const request = {
      body: expected.length === 0 ? body : { ...body, expected: [...expected] },
      shown: reading.rows,
      roles,
      review,
    };
    // What came of it is kept with the file, wherever the person is by then.
    take.mutateAsync(reason === undefined ? request : { ...request, reason }).then(
      (taken) => {
        const { fileId } = taken.arrival;
        const stayed = isHere.current;
        // The file's own page opens with what is known of it already.
        queryClient.setQueryData(bookFileQuery(fileId).queryKey, taken.file);
        arriveWith(taken.arrival);
        markTaken(file.key, taken.file);
        if (stayed) void navigate({ to: '/data/files/$id', params: { id: fileId } });
      },
      (error: unknown) =>
        failTaking(
          file.key,
          whyNotDone(error, review ? 'It was not sent for review.' : 'Nothing was added.'),
        ),
    );
  };
  const isAsked = thingsToSettle(reading, file.choices) > 0;
  const nothingToDo = current && mayTake && ready === 0 && left === null && !isAsked;
  const again = before === rows.length ? ' again' : '';
  const addWords =
    left === null && again === '' ? 'Add to the book' : `Add ${rowsText(rows.length)}${again}`;
  const open = whatStaysOpen(reading, file.choices);
  const apart = totals === null ? [] : openTotals(reading, totals);
  const note = (
    <span id="book-bar-note" className="pb-meta pb-book-bar-note" aria-live="polite">
      {blocked ?? [left, open, apartNote(apart)].filter((words) => words !== null).join(' ')}
    </span>
  );
  // On a phone only the buttons stay in sight: the note would take a fifth of the window with them.
  const narrow = useNarrowScreen();
  return (
    <>
      <div className="pb-book-bar" data-testid="add-bar">
        {nothingToDo ? null : (
          <span className="pb-actions">
            {mayAdd || !mayTake ? (
              <Button
                appearance="primary"
                aria-describedby={`book-bar-note ${TAKEN_BEFORE_ID}`}
                disabledFocusable={blocked !== null}
                onClick={() => {
                  if (rows.some(changesLocked) || apart.length > 0) setAsking(true);
                  else issue(false);
                }}
              >
                {file.taking === 'add'
                  ? 'Adding'
                  : rows.length === 0
                    ? 'Add to the book'
                    : addWords}
              </Button>
            ) : null}
            {mayTake ? (
              <Button
                appearance={mayAdd ? 'secondary' : 'primary'}
                disabledFocusable={!current || ready === 0}
                title="Its rows wait for someone else to check and add them."
                onClick={() => issue(true)}
              >
                {file.taking === 'review' ? 'Sending' : 'Send for review'}
              </Button>
            ) : null}
          </span>
        )}
        {narrow ? null : note}
      </div>
      {narrow ? note : null}
      <ActionStatus
        latest={file.notTaken === null ? null : { id: 0, tone: 'bad', text: file.notTaken }}
        testId="reading-status"
      />
      {asking ? (
        <ReasonDialog
          title={addWords}
          subject={reasonSubject(rows, reading.sheets, apart)}
          onCancel={() => setAsking(false)}
          onSubmit={(reason) => issue(false, reason)}
        />
      ) : null}
    </>
  );
}

const TAKEN_BEFORE_ID = 'taken-before';

/** That a file was taken in before, and that adding a row again would put it in the book twice. */
function TakenBefore({
  file,
  reading,
  before,
  roles,
}: {
  file: HeldFile;
  reading: BookReading;
  before: Before;
  roles: readonly string[];
}): ReactNode {
  const fileId = file.taken?.fileId ?? reading.fileId;
  if (fileId === null) return null;
  const isTwice = typeof before === 'number' && before > 0;
  return (
    <div id={TAKEN_BEFORE_ID}>
      <Notice tone={isTwice || before === 'unknown' ? 'watch' : 'info'} testId="taken-before">
        {file.taken === null
          ? 'This file was taken in before.'
          : `You took this file in: ${file.taken.words}. What you settle here is added to the book.`}{' '}
        {isTwice
          ? `${rowsText(before)} ${before === 1 ? 'is' : 'are'} in the book already, as the file was read then: added again, ${before === 1 ? 'it' : 'they'} would be there twice. `
          : before === 'unknown'
            ? 'What was added then could not be looked up: see that its rows are not in the book already. '
            : null}
        {canUse(roles, 'open') ? (
          <Link to="/data/files/$id" params={{ id: fileId }}>
            See what became of it
          </Link>
        ) : null}
      </Notice>
    </div>
  );
}

/** A total that does not match its rows is worth a look before anything is added. */
function TotalsNotice({ apart }: { apart: number }): ReactNode {
  if (apart === 0) return null;
  return (
    <Notice tone="watch" testId="totals-apart">
      {apart === 1
        ? 'A total in the file is not what its rows add up to.'
        : `${count(apart)} totals in the file are not what their rows add up to.`}{' '}
      <button
        type="button"
        className="pb-btn-quiet pb-notice-action"
        onClick={() => document.getElementById('left-out')?.scrollIntoView({ block: 'start' })}
      >
        See {apart === 1 ? 'it' : 'them'} under Left out
      </button>
    </Notice>
  );
}

/**
 * Leaves one row out of what is added, or one paper of several; how it was read takes it back in.
 * A payment made from an answer is left out by taking the answer back for its holding, which stays.
 */
function LeaveOutButton({
  file,
  reading,
  row,
}: {
  file: HeldFile;
  reading: BookReading;
  row: BookRow;
}): ReactNode {
  const close = usePanelClose();
  const sheet = reading.sheets.find((one) => one.name === row.sheet);
  const paper = isPaper(reading);
  // The companies of a fund's report are taken together: its reader leaves none of them out.
  if (sheet === undefined || (paper && sheet.rowCount > 1)) return null;
  const made = isFromAnswer(row);
  return (
    <Button
      onClick={() => {
        say(file.key, (choices) =>
          paper
            ? saySheetUsed(choices, sheet, false)
            : made
              ? sayExcept(choices, sheet, 'paidOnce', row.row, true)
              : sayRowLeftOut(choices, sheet, row.row, true),
        );
        close();
      }}
    >
      Leave this {paper ? 'paper' : made ? 'payment' : 'row'} out
    </Button>
  );
}

/* ---- The page ---- */

function WhatWasRead({ file, roles }: { file: HeldFile; roles: readonly string[] }): ReactNode {
  const { reading, settled, problem, again } = useReading(file);
  const before = useBefore(reading, roles);
  const totals = useTotals(reading, file.expected);
  const [view, setView] = useState('all');
  const showRows = useShowRows();
  /** What came of a record that was added here, for a paper that lacked it. */
  const added = useActionLog();
  useFileDrop(null);
  const paper = isPaper({ fileName: file.name });
  // What a paper could not be told for is said with the question, right below, and not here too.
  const isAsked = paper && reading?.rows.length === 0 && reading.sheets.some(isUnknown);
  const header = (
    <PageHeader
      crumbs={CRUMBS}
      title={<span className="pb-book-title">{file.name}</span>}
      meta={reading === null || isAsked ? undefined : readingSentence(reading)}
    />
  );
  const isSaid = Object.keys(file.choices).length > 0;
  const failed =
    problem === null ? null : (
      <Notice tone={problem.help === 'again' ? 'watch' : 'bad'} testId="not-read">
        {problem.words}{' '}
        {problem.help === 'again' ? (
          <button type="button" className="pb-btn-quiet pb-notice-action" onClick={again}>
            Read again
          </button>
        ) : problem.help === 'over' && isSaid ? (
          <button
            type="button"
            className="pb-btn-quiet pb-notice-action"
            onClick={() => startAgain(file.key)}
          >
            Start over without my answers
          </button>
        ) : null}
      </Notice>
    );
  if (reading === null)
    return (
      <>
        {header}
        {failed ?? (
          <>
            <p className="pb-meta" aria-live="polite">
              Reading it and comparing it with what is on record.
            </p>
            <RowsSkeleton rows={6} label="Reading the file" />
          </>
        )}
      </>
    );
  // Why there are no rows is said under the title already.
  const why = whyNoRows(reading);
  const notes = reading.findings
    .filter((finding) => finding !== why)
    .map((finding, at) => (
      <Notice key={at} tone={noticeTone(finding)}>
        {finding.message}
      </Notice>
    ));
  return (
    <>
      {header}
      {failed}
      <AddBar
        file={file}
        now={{ reading, settled, problem, before }}
        totals={totals}
        roles={roles}
      />
      <RecordResult log={added} />
      <KeepPlace>
        <TakenBefore file={file} reading={reading} before={before} roles={roles} />
        {notes}
        <TotalsNotice apart={totalsApart(reading.sheets)} />
        <SettleSection
          file={file}
          reading={reading}
          settled={settled}
          onShow={(rows) => {
            setView(rows);
            showRows();
          }}
          onSaid={added.record}
        />
        {totals === null ? null : (
          <TotalsSection
            now={totals}
            sheets={reading.sheets}
            where="reading"
            partial={isPartial(reading)}
            made={reading.rows.filter(isFromAnswer).length}
            onGive={(said) => sayTotals(file.key, said)}
          />
        )}
        <OpensSection opens={reading.opens} />
        {reading.rows.length === 0 ? null : (
          <RowsSection
            title="Rows"
            rows={reading.rows}
            sheets={reading.sheets}
            paper={paper}
            by="effect"
            views={READING_VIEWS}
            view={view}
            onView={setView}
            empty={{
              new: 'No row is new',
              changed: 'No row changes a record',
              problem: 'Nothing is left to settle',
              unchanged: 'No row is on record already',
              [FROM_ANSWER]: 'No payment is made from your answer',
            }}
            foot={(row) => <LeaveOutButton file={file} reading={reading} row={row} />}
          />
        )}
        <HowReadSection file={file} reading={reading} />
        <LeftOutSection
          sheets={reading.sheets}
          rows={reading.rows}
          paper={paper}
          choices={file.choices}
          onSay={(next) => say(file.key, next)}
        />
      </KeepPlace>
    </>
  );
}

function Reading(): ReactNode {
  const { key } = useParams({ from: '/app/data/add/$key' });
  const me = useQuery(meQuery);
  const file = useHeldFile(key);
  if (me.data === undefined) return <UntilKnown me={me} rows={6} />;
  const { roles } = me.data;
  if (file?.status === 'taken' && file.taken !== null)
    return (
      <>
        <PageHeader crumbs={CRUMBS} title={<span className="pb-book-title">{file.name}</span>} />
        <EmptyLine
          title="This file was taken in"
          detail={`${file.taken.words}.`}
          testId="file-gone"
        />
        <p>
          <Link to="/data/files/$id" params={{ id: file.taken.fileId }}>
            See what became of it
          </Link>
        </p>
      </>
    );
  if (file?.status !== 'held')
    return (
      <>
        <PageHeader crumbs={CRUMBS} title="What was read" />
        <EmptyLine
          title="This file is no longer on the page"
          detail="Files wait on Add files until the tab is closed. Add it again to read it."
          testId="file-gone"
        />
        <p>
          <Link to="/data/add">Go to Add files</Link>
        </p>
      </>
    );
  return <WhatWasRead key={file.key} file={file} roles={roles} />;
}

/**
 * What was read (decision 0041, D7): one sentence and the button that adds it, then what the file
 * leaves open, what will be opened, every row, how each sheet was read and what was left out.
 */
export function ReadingPage(): ReactNode {
  return previewMode ? <OwnDataOnly title="What was read" /> : <Reading />;
}
