import { useState } from 'react';
import type { ReactNode } from 'react';
import { Link, useNavigate, useParams } from '@tanstack/react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '@fluentui/react-components';
import type { BookReading, BookRow } from '@pb/contracts';
import { previewMode } from '../../app/env.js';
import { describeActionError } from '../../app/mutations.js';
import { meQuery } from '../../app/queries.js';
import {
  Card,
  EmptyLine,
  Notice,
  PageHeader,
  PageSkeleton,
  RowsSkeleton,
  SectionHeader,
} from '../../components/ui.js';
import { ActionStatus, ReasonDialog } from '../../components/WorkflowActions.js';
import { useNarrowScreen } from '../../lib/media.js';
import { blockedTitle, useActionLog } from '../../lib/workflow.js';
import { bookFileQuery, useBookWrite } from './api.js';
import { arriveWith } from './arrival.js';
import {
  addable,
  BOOK_ROLES,
  canUse,
  changesLocked,
  count,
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
import { sayRowLeftOut, saySheetUsed } from './choices.js';
import { useFileDrop } from './file-drop.js';
import { bodyOf, markTaken, say, startAgain, useHeldFile, useReading } from './held-files.js';
import type { HeldFile } from './held-files.js';
import { HowReadSection } from './HowRead.js';
import { KeepPlace } from './KeepPlace.js';
import { LeftOutSection } from './LeftOut.js';
import { OwnDataOnly } from './OwnDataOnly.js';
import { usePanelClose } from './panel-close.js';
import { RecordResult } from './RecordButton.js';
import { EFFECT_VIEWS, useShowRows } from './row-views.js';
import { RowsSection } from './Rows.js';
import { SettleSection } from './Settle.js';
import { takeIn, whatIsLeft } from './take-in.js';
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
  reading: BookReading,
  roles: readonly string[],
  settled: boolean,
  isAsked: boolean,
): string | null {
  if (!canUse(roles, 'take')) return blockedTitle({ allowed: false, roles: BOOK_ROLES.take });
  const { rows, forApprover, toSettle } = addable(reading.rows, roles);
  if (!settled) return 'Reading the file again with your answers.';
  if (rows.length > 0) return null;
  if (forApprover.length > 0)
    return 'It only changes values that are locked. Send it for review: an approver adds it.';
  if (isAsked || toSettle.length > 0) return 'Settle what is below first.';
  return reading.rows.length === 0
    ? 'There is nothing in it to add.'
    : 'Everything in it is on record already.';
}

function AddBar({
  file,
  reading,
  settled,
  roles,
}: {
  file: HeldFile;
  reading: BookReading;
  settled: boolean;
  roles: readonly string[];
}): ReactNode {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const log = useActionLog();
  const [asking, setAsking] = useState(false);
  const take = useBookWrite(takeIn);
  const { rows, forApprover } = addable(reading.rows, roles);
  const left = whatIsLeft(reading, roles);
  const isAsked = thingsToSettle(reading, file.choices) > 0;
  const blocked = whyBlocked(reading, roles, settled, isAsked);
  const mayTake = canUse(roles, 'take');
  // Someone who may take a file in and not add its rows sends it to those who may.
  const mayAdd = mayTake && canUse(roles, 'decide');
  const ready = rows.length + forApprover.length;
  const issue = (review: boolean, reason?: string): void => {
    const body = bodyOf(file, file.choices);
    if (body === null) return;
    setAsking(false);
    take.mutate(
      { body, shown: reading.rows, roles, review, ...(reason === undefined ? {} : { reason }) },
      {
        onSuccess: (taken) => {
          const { fileId } = taken.arrival;
          // The file's own page opens with what is known of it already.
          queryClient.setQueryData(bookFileQuery(fileId).queryKey, taken.file);
          arriveWith(taken.arrival);
          markTaken(file.key, { fileId, words: taken.words }, taken.leftToSettle);
          void navigate({ to: '/data/files/$id', params: { id: fileId } });
        },
        onError: (error) => log.record('bad', `Nothing was added. ${describeActionError(error)}`),
      },
    );
  };
  const nothingToDo = settled && mayTake && ready === 0 && left === null && !isAsked;
  const addWords = left === null ? 'Add to the book' : `Add ${rowsText(rows.length)}`;
  const note = (
    <span id="book-bar-note" className="pb-meta pb-book-bar-note" aria-live="polite">
      {blocked ?? left}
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
                aria-describedby="book-bar-note"
                disabledFocusable={blocked !== null || take.isPending}
                onClick={() => {
                  if (rows.some(changesLocked)) setAsking(true);
                  else issue(false);
                }}
              >
                {take.isPending ? 'Adding' : rows.length === 0 ? 'Add to the book' : addWords}
              </Button>
            ) : null}
            {mayTake ? (
              <Button
                appearance={mayAdd ? 'secondary' : 'primary'}
                disabledFocusable={!settled || ready === 0 || take.isPending}
                title="Its rows wait for someone else to check and add them."
                onClick={() => issue(true)}
              >
                Send for review
              </Button>
            ) : null}
          </span>
        )}
        {narrow ? null : note}
      </div>
      {narrow ? note : null}
      <ActionStatus latest={log.latest} testId="reading-status" />
      {asking ? (
        <ReasonDialog
          title={addWords}
          subject={`${rowsText(rows.filter(changesLocked).length)} of this file ${
            rows.filter(changesLocked).length === 1
              ? 'changes a value that is locked'
              : 'change values that are locked'
          }. Your reason is kept with the change.`}
          onCancel={() => setAsking(false)}
          onSubmit={(reason) => issue(false, reason)}
        />
      ) : null}
    </>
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

/** Leaves one row out of what is added, or one paper of several; how it was read takes it back in. */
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
  return (
    <Button
      onClick={() => {
        say(file.key, (choices) =>
          paper
            ? saySheetUsed(choices, sheet, false)
            : sayRowLeftOut(choices, sheet, row.row, true),
        );
        close();
      }}
    >
      Leave this {paper ? 'paper' : 'row'} out
    </Button>
  );
}

/* ---- The page ---- */

function WhatWasRead({ file, roles }: { file: HeldFile; roles: readonly string[] }): ReactNode {
  const { reading, settled, problem, again } = useReading(file);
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
  const failed =
    problem === null ? null : (
      <Notice tone="bad" testId="not-read">
        {problem.words}{' '}
        {problem.canRetry ? (
          <button type="button" className="pb-btn-quiet pb-notice-action" onClick={again}>
            Read again
          </button>
        ) : reading === null ? null : (
          <button
            type="button"
            className="pb-btn-quiet pb-notice-action"
            onClick={() => startAgain(file.key)}
          >
            Start over without my answers
          </button>
        )}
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
      <AddBar file={file} reading={reading} settled={settled && problem === null} roles={roles} />
      <RecordResult log={added} />
      <KeepPlace>
        {file.taken !== null ? (
          <Notice testId="taken-before">
            You took this file in: {file.taken.words}. What you settle here is added to it.{' '}
            <Link to="/data/files/$id" params={{ id: file.taken.fileId }}>
              See what was added
            </Link>
          </Notice>
        ) : reading.fileId !== null ? (
          <Notice testId="taken-before">
            This file was taken in before.{' '}
            {canUse(roles, 'open') ? (
              <Link to="/data/files/$id" params={{ id: reading.fileId }}>
                See what was added
              </Link>
            ) : null}
          </Notice>
        ) : null}
        {notes}
        <TotalsNotice apart={totalsApart(reading.sheets)} />
        <SettleSection
          file={file}
          reading={reading}
          settled={settled}
          onShowProblems={() => {
            setView('problem');
            showRows();
          }}
          onSaid={added.record}
        />
        <OpensSection opens={reading.opens} />
        {reading.rows.length === 0 ? null : (
          <RowsSection
            title="Rows"
            rows={reading.rows}
            sheets={reading.sheets}
            paper={paper}
            by="effect"
            views={EFFECT_VIEWS}
            view={view}
            onView={setView}
            empty={{
              new: 'No row is new',
              changed: 'No row changes a record',
              problem: 'Nothing is left to settle',
              unchanged: 'No row is on record already',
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
  if (me.isPending) return <PageSkeleton rows={6} />;
  const roles = me.data?.roles ?? [];
  if (file?.status !== 'held')
    return (
      <>
        <PageHeader crumbs={CRUMBS} title="What was read" />
        <EmptyLine
          title={
            file?.status === 'taken'
              ? 'This file is in the book'
              : 'This file is no longer on the page'
          }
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
