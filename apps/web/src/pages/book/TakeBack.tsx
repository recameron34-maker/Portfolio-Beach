import { useState } from 'react';
import type { ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { Button } from '@fluentui/react-components';
import { restsOnIt } from '@pb/contracts';
import type {
  BookFile,
  TakeBack as Shown,
  TakeBackCommandBody,
  TakeBackGroup,
  TakeBackReturn,
  TakeBackStay,
} from '@pb/contracts';
import { Card, Notice, RowsSkeleton, SectionHeader, Subhead } from '../../components/ui.js';
import { ReasonDialog } from '../../components/WorkflowActions.js';
import { useOneAtATime } from '../../lib/workflow.js';
import { takeBackQuery, useTakeBackCommand, whyNotDone } from './api.js';
import { canUse, count } from './book.js';
import { CouldNotLoad, MayBeBehind } from './CouldNotLoad.js';
import { APPROVER_DECIDES, OwnRequest } from './OwnRequest.js';
import {
  askedWords,
  decidedWords,
  doneWords,
  groupWords,
  STANDS,
  takeBackTitle,
  titlesWords,
} from './take-back.js';
import './book.css';

/*
 * Taking back what a file or a form wrote (decision 0041 D39, docs/18 section 28): everything it
 * would do, by name, before anybody asks for it, and the commands for the person who is reading.
 * It stands on the page of the file or the form, which the record's own page leads to.
 */

/** Records by their sorts, each counted, the first of them by name. */
export function Groups({
  groups,
  label,
}: {
  groups: readonly TakeBackGroup[];
  label: string;
}): ReactNode {
  return (
    <ul className="pb-item-list" aria-label={label}>
      {groups.map((group) => {
        const titles = titlesWords(group);
        return (
          <li key={group.called}>
            {groupWords(group)}
            {titles === '' ? null : <span className="pb-book-under">{titles}</span>}
          </li>
        );
      })}
    </ul>
  );
}

/** The records that go back, each with what it says again and what it says today. */
function Returns({ returns, all }: { returns: readonly TakeBackReturn[]; all: number }): ReactNode {
  return (
    <>
      <ul className="pb-item-list" aria-label="Goes back">
        {returns.map(({ title, changes }, at) => (
          <li key={at}>
            {title}
            <span className="pb-book-under">
              {changes.length === 0 ? (
                <span>It counts again as it did before.</span>
              ) : (
                changes.map(({ label, now, before }, n) => (
                  <span key={n}>
                    {label}: {before ?? 'no value'} (now {now ?? 'no value'})
                  </span>
                ))
              )}
            </span>
          </li>
        ))}
      </ul>
      {all > returns.length ? (
        <p className="pb-note">
          The first {count(returns.length)} of {count(all)} are named.
        </p>
      ) : null}
    </>
  );
}

/** What stays, each time under what rests on it, with the way to open that. */
function Stays({ stays, label }: { stays: readonly TakeBackStay[]; label: string }): ReactNode {
  return (
    <ul className="pb-item-list" aria-label={label}>
      {stays.map(({ words, fileId, pair, rows }, at) => (
        <li key={at}>
          {words}{' '}
          {fileId === null ? null : (
            <Link to="/data/files/$id" params={{ id: fileId }}>
              Open it
            </Link>
          )}
          {pair === undefined ? null : (
            <Link to="/data/doubles/$kind/$stays/$leaves" params={pair}>
              Open the two
            </Link>
          )}
          <span className="pb-book-under">
            {rows.map((group) => {
              const titles = titlesWords(group);
              return (
                <span key={group.called}>
                  {groupWords(group)}
                  {titles === '' ? '' : `: ${titles}`}
                </span>
              );
            })}
          </span>
        </li>
      ))}
    </ul>
  );
}

/** Everything taking it back would do now. */
function WhatItDoes({ shown }: { shown: Shown }): ReactNode {
  const { leaves, goesBack, goingBack, stays, stops } = shown;
  const resting = stays.filter((one) => restsOnIt([one]));
  const later = stays.filter((one) => !restsOnIt([one]));
  return (
    <>
      {stops === null && leaves.length + goingBack + stays.length === 0 ? (
        <p className="pb-meta">
          Nothing in the book changes: everything it says was on record already. Once it is taken
          back, those records no longer rest on it.
        </p>
      ) : null}
      {leaves.length === 0 ? null : (
        <>
          <Subhead>Leaves the book</Subhead>
          <Groups groups={leaves} label="Leaves the book" />
        </>
      )}
      {goingBack === 0 ? null : (
        <>
          <Subhead>Goes back to what it said before</Subhead>
          <Returns returns={goesBack} all={goingBack} />
        </>
      )}
      {resting.length === 0 ? null : (
        <>
          <Subhead>Stays, because later work rests on it</Subhead>
          <Stays stays={resting} label="Stays, because later work rests on it" />
        </>
      )}
      {later.length === 0 ? null : (
        <>
          <Subhead>Was changed again since, and stays as it is</Subhead>
          <Stays stays={later} label="Was changed again since" />
        </>
      )}
    </>
  );
}

/** A reason is asked for in a dialog; this is what for. */
type Asking = 'ask' | 'refuse' | null;

function Commands({
  shown,
  mayDecide,
  pending,
  run,
}: {
  shown: Shown;
  /** Whether the person decides on what somebody else asked for. */
  mayDecide: boolean;
  pending: boolean;
  run: (body: TakeBackCommandBody) => void;
}): ReactNode {
  const [asking, setAsking] = useState<Asking>(null);
  const { open, stops, stays, digest, source } = shown;
  const restOnly = restsOnIt(stays);
  const askWords = restOnly ? 'Ask to take back the rest only' : 'Ask to take it back';
  const dialog =
    asking === null ? null : (
      <ReasonDialog
        title={asking === 'ask' ? askWords : 'Refuse'}
        subject={
          asking === 'ask'
            ? `Somebody else reads your reason and decides. Until then the book stays as it is.${
                restOnly ? ' What later work rests on stays in it.' : ''
              }`
            : 'The book stays as it is. Your reason is kept with the request.'
        }
        onCancel={() => setAsking(null)}
        onSubmit={(reason) => {
          const command = asking;
          setAsking(null);
          run(command === 'ask' ? { command, reason, restOnly, digest } : { command, reason });
        }}
      />
    );
  if (open === null)
    return stops !== null ? (
      <Notice tone="watch" testId="take-back-stops">
        {stops}
      </Notice>
    ) : (
      <>
        {restOnly ? (
          <Notice tone="watch" testId="take-back-rests">
            To take back all of it, first take back what rests on it. Or take back the rest only:
            what stays can be taken back once nothing rests on it any more.
          </Notice>
        ) : null}
        <p className="pb-actions">
          <Button appearance="primary" disabledFocusable={pending} onClick={() => setAsking('ask')}>
            {askWords}
          </Button>
        </p>
        {dialog}
      </>
    );
  const { isOwn, changed } = open;
  return (
    <>
      {changed ? (
        <Notice tone="watch" testId="take-back-changed">
          What it would do has changed since it was asked for.{' '}
          {stops !== null
            ? `${stops} ${isOwn ? 'Withdraw' : 'Refuse'} the request.`
            : isOwn
              ? 'Withdraw it, and ask again for what is shown here.'
              : 'Refuse it, and have it asked for again.'}
        </Notice>
      ) : stops !== null ? (
        <Notice tone="watch" testId="take-back-stops">
          {stops}
        </Notice>
      ) : null}
      {isOwn && !changed ? <OwnRequest testId="take-back-own" /> : null}
      <p className="pb-actions">
        {isOwn ? (
          <Button disabledFocusable={pending} onClick={() => run({ command: 'withdraw' })}>
            Withdraw the request
          </Button>
        ) : !mayDecide ? (
          <span className="pb-meta">{APPROVER_DECIDES}</span>
        ) : (
          <>
            {changed || stops !== null ? null : (
              <Button
                appearance="primary"
                disabledFocusable={pending}
                onClick={() => run({ command: 'approve', digest })}
              >
                {open.restOnly
                  ? 'Approve: take back the rest'
                  : `Approve: ${source === 'entry' ? 'take it back' : 'take the file back'}`}
              </Button>
            )}
            <Button disabledFocusable={pending} onClick={() => setAsking('refuse')}>
              Refuse
            </Button>
          </>
        )}
      </p>
      {dialog}
    </>
  );
}

/** What taking a file or a form back would do, what was asked about it, and what can be done now. */
export function TakeBack({
  fileId,
  roles,
  onDone,
  onFailed,
}: {
  fileId: string;
  roles: readonly string[];
  onDone: (words: string, body: TakeBackCommandBody) => void;
  onFailed: (words: string) => void;
}): ReactNode {
  const query = useQuery(takeBackQuery(fileId));
  const command = useTakeBackCommand();
  const once = useOneAtATime();
  if (query.data === undefined)
    return query.isPending ? (
      <RowsSkeleton rows={3} label="Working out what it would do" />
    ) : (
      <CouldNotLoad query={query} subject="What taking it back would do" inline />
    );
  const shown = query.data;
  const { open, earlier } = shown;
  const run = (body: TakeBackCommandBody): void =>
    once(() =>
      command.mutateAsync({ shown, body }).then(
        (after) => onDone(doneWords(body, after), body),
        (error: unknown) => onFailed(whyNotDone(error, STANDS[body.command])),
      ),
    );
  return (
    <div className="pb-book-take-back">
      {query.isError ? (
        <MayBeBehind onAgain={() => void query.refetch()}>
          The portal did not answer when this was looked at again, so it may stand otherwise by now.
        </MayBeBehind>
      ) : null}
      {open === null ? null : (
        <Notice tone="watch" testId="take-back-asked">
          {askedWords(open)}
        </Notice>
      )}
      <WhatItDoes shown={shown} />
      {canUse(roles, 'takeBack') ? (
        <Commands
          shown={shown}
          mayDecide={canUse(roles, 'approve')}
          pending={command.isPending}
          run={run}
        />
      ) : null}
      {earlier.length === 0 ? null : (
        <>
          <Subhead>Asked for before</Subhead>
          <ul className="pb-item-list" aria-label="Asked for before">
            {earlier.map((request) => (
              <li key={request.id}>
                {askedWords(request)}
                <span className="pb-book-under">{decidedWords(request)}</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

/** What it is, under its heading. */
const SAYS =
  'Nothing is deleted. What it added leaves the book, what it changed goes back to what was there before, and this page keeps saying what happened. One person asks, another one decides.';

export const TAKE_BACK_ID = 'take-back';

/** The section on the page of a file or a form. */
export function TakeBackSection({
  file,
  onClose,
  ...rest
}: Omit<Parameters<typeof TakeBack>[0], 'fileId'> & {
  file: Pick<BookFile, 'id' | 'source' | 'takenBack'>;
  /** Puts it away again; left out while a request waits, which stays in sight. */
  onClose?: (() => void) | undefined;
}): ReactNode {
  return (
    <Card testId="take-back">
      <div id={TAKE_BACK_ID} tabIndex={-1} className="pb-book-part">
        <SectionHeader
          actions={
            onClose === undefined ? undefined : (
              <Button size="small" onClick={onClose}>
                Close
              </Button>
            )
          }
        >
          {takeBackTitle(file)}
        </SectionHeader>
        <p className="pb-note">{SAYS}</p>
        <TakeBack fileId={file.id} {...rest} />
      </div>
    </Card>
  );
}
