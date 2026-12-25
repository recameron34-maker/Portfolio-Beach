import { useState } from 'react';
import type { ReactNode } from 'react';
import { Link, useParams } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { Button } from '@fluentui/react-components';
import type { DoubleCommandBody, DoublePair as Shown, DoubleSide } from '@pb/contracts';
import { previewMode } from '../../app/env.js';
import { meQuery } from '../../app/queries.js';
import { TableWrap } from '../../components/TableWrap.js';
import { Card, EmptyLine, Notice, PageHeader, PageSkeleton, Subhead } from '../../components/ui.js';
import { ActionStatus, ReasonDialog } from '../../components/WorkflowActions.js';
import { joinList, MISSING } from '../../lib/format.js';
import { useActionLog, useFocusOnDone, useOneAtATime } from '../../lib/workflow.js';
import { AnswerChoice } from './AnswerButtons.js';
import { pairQuery, usePairCommand, whyNotDone } from './api.js';
import type { PairIds } from './api.js';
import { canUse } from './book.js';
import { CouldNotLoad, MayBeBehind, UntilKnown } from './CouldNotLoad.js';
import {
  askedWords,
  choicesOf,
  decidedWords,
  doneWords,
  fieldLabel,
  goesBackWords,
  isDoubleKind,
  namesOf,
  oneOf,
  PAIR_CRUMBS,
  pairTitle,
  sideText,
  STANDS,
  wasAsked,
} from './doubles.js';
import { OwnDataOnly } from './OwnDataOnly.js';
import { APPROVER_DECIDES, OwnRequest } from './OwnRequest.js';
import { RecordsForOthers } from './Records.js';
import { groupWords, titlesWords } from './take-back.js';
import { Groups } from './TakeBack.js';
import './book.css';

/*
 * Two records side by side (decision 0041 D39, docs/18 section 28): what each says and what names
 * it, what joining them would do before anybody asks for it, and once they are joined, what undoing
 * it would. Nothing is guessed: which of the two stays, and what it says where they differ, is
 * chosen here.
 */

const STATUS_ID = 'pair-status';

/** What names one of the two, each sort counted, the first of them by name. */
function Holds({ side }: { side: DoubleSide }): ReactNode {
  const { holds, holdsUnseen } = side;
  if (holds.length === 0 && !holdsUnseen) return 'Nothing';
  return (
    <>
      {holds.map((group) => {
        const titles = titlesWords(group);
        return (
          <span key={group.called} className="pb-book-under">
            {groupWords(group)}
            {titles === '' ? '' : `: ${titles}`}
          </span>
        );
      })}
      {holdsUnseen ? (
        <span className="pb-book-under">
          {holds.length === 0 ? 'Records' : 'And records'} you have no access to
        </span>
      ) : null}
    </>
  );
}

/** Both records, a line for each thing one of them says. */
function SideBySide({ shown }: { shown: Shown }): ReactNode {
  const { kind, stays, leaves, isJoined, fields } = shown;
  const says = `The two ${oneOf(kind) === 'person' ? 'people' : 'records'} side by side`;
  const line = (label: string, of: (side: DoubleSide) => string | null): ReactNode => {
    const [here, there] = [of(stays), of(leaves)];
    return here === null && there === null ? null : (
      <tr>
        <th scope="row">{label}</th>
        <td>{here ?? MISSING}</td>
        <td>{there ?? MISSING}</td>
      </tr>
    );
  };
  return (
    <TableWrap label={says} file={{ none: 'a form' }}>
      <table className="pb-table pb-pair" aria-label={says}>
        <thead>
          <tr>
            <td />
            <th scope="col">
              {stays.name}
              <span className="pb-cell-sub">{isJoined ? 'Stands for both' : 'Stays'}</span>
            </th>
            <th scope="col">
              {leaves.name}
              <span className="pb-cell-sub">
                {isJoined ? 'Closed' : 'Closes, and its name stays as another name'}
              </span>
            </th>
          </tr>
        </thead>
        <tbody>
          {line('Sponsor', ({ sponsor }) => sponsor)}
          {line(kind === 'contact' ? 'Other addresses' : 'Also known as', ({ otherNames }) =>
            otherNames.length === 0 ? null : joinList(otherNames),
          )}
          {fields.map((field) => (
            <tr key={field.field}>
              <th scope="row">{fieldLabel(kind, field.field)}</th>
              <td>{sideText(shown, field, 'stays')}</td>
              <td>
                {sideText(shown, field, 'leaves')}
                {!isJoined && field.takes && field.choice === null ? (
                  <span className="pb-cell-sub">Goes over to the one that stays</span>
                ) : null}
              </td>
            </tr>
          ))}
          <tr>
            <th scope="row">{isJoined ? 'With it once they are two' : 'On record with it'}</th>
            <td>
              <Holds side={stays} />
            </td>
            <td>
              <Holds side={leaves} />
            </td>
          </tr>
        </tbody>
      </table>
    </TableWrap>
  );
}

function Lines({ lines, label }: { lines: readonly string[]; label: string }): ReactNode {
  return (
    <ul className="pb-item-list" aria-label={label}>
      {lines.map((line) => (
        <li key={line}>{line}</li>
      ))}
    </ul>
  );
}

/** What joining the two would do beyond what the table says, or undoing it. */
function WhatItDoes({ shown }: { shown: Shown }): ReactNode {
  const { isJoined, doubled, names: other, notes } = shown;
  const { stays, leaves, isOneName } = namesOf(shown);
  const returns = isJoined ? goesBackWords(shown) : [];
  const lines = [
    isJoined
      ? `${isOneName ? 'The one that was closed' : leaves} opens again, and what came from it goes back to it.`
      : `What names ${leaves} names ${stays} from then on.`,
    ...other.map((name) =>
      isJoined
        ? `${name} is no other name of ${stays} any more.`
        : `${name} stays as another name of ${stays}: a file or a paper with it finds the one that stays.`,
    ),
    ...notes,
  ];
  return (
    <>
      <Subhead>{isJoined ? 'If they are made two again' : 'If they are joined'}</Subhead>
      <Lines lines={lines} label={isJoined ? 'If they are made two again' : 'If they are joined'} />
      {returns.length === 0 ? null : (
        <>
          <Subhead>Goes back to what it said before</Subhead>
          <Lines lines={returns} label="Goes back to what it said before" />
        </>
      )}
      {doubled.length === 0 ? null : (
        <>
          <Subhead>
            {isJoined ? 'Comes back to the book' : `Both have it, so it is kept once`}
          </Subhead>
          <Groups
            groups={doubled}
            label={isJoined ? 'Comes back to the book' : 'Both have it, so it is kept once'}
          />
        </>
      )}
    </>
  );
}

/** What the one that stays says where the two differ: to be chosen, or as it was asked. */
function Choices({
  shown,
  takes,
  onTakes,
}: {
  shown: Shown;
  takes: ReadonlySet<string>;
  /** Left out once somebody asked: then what is said is what they chose. */
  onTakes: ((takes: ReadonlySet<string>) => void) | undefined;
}): ReactNode {
  const choices = choicesOf(shown);
  if (choices.length === 0) return null;
  return (
    <>
      <Subhead>What it says where the two differ</Subhead>
      {onTakes === undefined ? (
        <Lines
          label="What it says where the two differ"
          lines={choices.map(
            ({ choice, label, stays, leaves }) => `${label}: ${takes.has(choice) ? leaves : stays}`,
          )}
        />
      ) : (
        <div className="pb-pair-choices">
          {choices.map(({ choice, label, stays, leaves }) => (
            <AnswerChoice
              key={choice}
              label={label}
              answers={[
                { value: 'stays', words: stays },
                { value: 'leaves', words: leaves },
              ]}
              given={takes.has(choice) ? 'leaves' : 'stays'}
              onAnswer={(value) => {
                const next = new Set(takes);
                if (value === 'leaves') next.add(choice);
                else next.delete(choice);
                onTakes(next);
              }}
            />
          ))}
        </div>
      )}
    </>
  );
}

type Asking = 'ask' | 'refuse' | null;

function Commands({
  shown,
  takes,
  mayDecide,
  pending,
  run,
}: {
  shown: Shown;
  takes: ReadonlySet<string>;
  /** Whether the person decides on what somebody else asked for. */
  mayDecide: boolean;
  pending: boolean;
  run: (body: DoubleCommandBody) => void;
}): ReactNode {
  const [asking, setAsking] = useState<Asking>(null);
  const { kind, stays, leaves, isJoined, open, stops, digest } = shown;
  const askWords = isJoined ? 'Ask to make them two again' : 'Ask to join them';
  // Who may not settle what waits does not settle it this way either.
  const mayPart = !isJoined && (open === null || open.isOwn || mayDecide);
  return (
    <>
      {stops.length === 0 ? null : (
        <Notice tone="watch" testId="pair-stops">
          {stops.join(' ')}
        </Notice>
      )}
      {open?.changed === true ? (
        <Notice tone="watch" testId="pair-changed">
          What it would do has changed since it was asked for.{' '}
          {open.isOwn
            ? 'Withdraw it, and ask again for what is shown here.'
            : 'Refuse it, and have it asked for again.'}
        </Notice>
      ) : null}
      {open?.isOwn === true && !open.changed ? <OwnRequest testId="pair-own" /> : null}
      <p className="pb-actions">
        {/* Each a button of its own: whoever asked is not left on the one that withdraws it. */}
        {open === null ? (
          stops.length > 0 ? null : (
            <Button
              key="ask"
              appearance="primary"
              disabledFocusable={pending}
              onClick={() => setAsking('ask')}
            >
              {askWords}
            </Button>
          )
        ) : open.isOwn ? (
          <Button
            key="withdraw"
            disabledFocusable={pending}
            onClick={() => run({ command: 'withdraw' })}
          >
            Withdraw the request
          </Button>
        ) : !mayDecide ? (
          <span className="pb-meta">{APPROVER_DECIDES}</span>
        ) : (
          <>
            {open.changed || stops.length > 0 ? null : (
              <Button
                appearance="primary"
                disabledFocusable={pending}
                onClick={() => run({ command: 'approve', digest })}
              >
                {isJoined ? 'Approve: make them two again' : 'Approve: join them'}
              </Button>
            )}
            <Button disabledFocusable={pending} onClick={() => setAsking('refuse')}>
              Refuse
            </Button>
          </>
        )}
        {mayPart ? (
          <Button disabledFocusable={pending} onClick={() => run({ command: 'apart' })}>
            They are two
          </Button>
        ) : null}
        {isJoined || open !== null ? null : (
          <Link
            to="/data/doubles/$kind/$stays/$leaves"
            params={{ kind, stays: leaves.id, leaves: stays.id }}
          >
            {leaves.name === stays.name
              ? 'Keep the other one instead'
              : `Keep ${leaves.name} instead`}
          </Link>
        )}
      </p>
      {asking === null ? null : (
        <ReasonDialog
          title={asking === 'ask' ? askWords : 'Refuse'}
          subject={
            asking === 'ask'
              ? 'Somebody else reads your reason and decides. Until then the book stays as it is.'
              : 'The book stays as it is. Your reason is kept with the request.'
          }
          onCancel={() => setAsking(null)}
          onSubmit={(reason) => {
            const command = asking;
            setAsking(null);
            run(
              command === 'refuse'
                ? { command, reason }
                : { command, reason, digest, ...(isJoined ? {} : { takes: [...takes] }) },
            );
          }}
        />
      )}
    </>
  );
}

/** What was asked about the two before, and what became of it. */
function Earlier({ shown: { earlier } }: { shown: Shown }): ReactNode {
  if (earlier.length === 0) return null;
  return (
    <>
      <Subhead>What was decided before</Subhead>
      <ul className="pb-item-list" aria-label="What was decided before">
        {earlier.map((request) => (
          <li key={request.id}>
            {wasAsked(request) ? askedWords(request) : decidedWords(request)}
            {wasAsked(request) ? (
              <span className="pb-book-under">{decidedWords(request)}</span>
            ) : null}
          </li>
        ))}
      </ul>
    </>
  );
}

function Pair({ ids, roles }: { ids: PairIds; roles: readonly string[] }): ReactNode {
  const mayJoin = canUse(roles, 'join');
  const query = useQuery(pairQuery(ids));
  const command = usePairCommand();
  const once = useOneAtATime();
  const log = useActionLog();
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set());
  const shown = query.data;
  const acted = useFocusOnDone(STATUS_ID, shown);
  if (shown === undefined)
    return query.isPending ? (
      <PageSkeleton rows={6} />
    ) : (
      <>
        <PageHeader crumbs={PAIR_CRUMBS} title="Two records" />
        <CouldNotLoad query={query} subject="These two records" />
      </>
    );
  const { open } = shown;
  const takes = open === null ? chosen : new Set(open.takes);
  const run = (body: DoubleCommandBody): void =>
    once(() =>
      command.mutateAsync({ ids, shown, body }).then(
        (after) => {
          acted();
          log.record('good', doneWords(body, after));
        },
        (error: unknown) => log.record('bad', whyNotDone(error, STANDS[body.command])),
      ),
    );
  return (
    <>
      <PageHeader
        crumbs={PAIR_CRUMBS}
        title={pairTitle(shown)}
        meta="Nothing is deleted. One person asks, another one decides, and it can be undone as long as nothing new was added."
      />
      <ActionStatus latest={log.latest} testId={STATUS_ID} id={STATUS_ID} />
      {query.isError ? (
        <MayBeBehind onAgain={() => void query.refetch()}>
          The portal did not answer when this was looked at again, so it may stand otherwise by now.
        </MayBeBehind>
      ) : null}
      {open === null ? null : (
        <Notice tone="watch" testId="pair-asked">
          {askedWords(open)}
        </Notice>
      )}
      <Card>
        <SideBySide shown={shown} />
        <WhatItDoes shown={shown} />
        {shown.isJoined ? null : (
          <Choices
            shown={shown}
            takes={takes}
            onTakes={open === null && mayJoin ? setChosen : undefined}
          />
        )}
        {mayJoin ? (
          <Commands
            shown={shown}
            takes={takes}
            mayDecide={canUse(roles, 'approve')}
            pending={command.isPending}
            run={run}
          />
        ) : null}
        <Earlier shown={shown} />
      </Card>
    </>
  );
}

function PairInAddress(): ReactNode {
  const { kind, stays, leaves } = useParams({ from: '/app/data/doubles/$kind/$stays/$leaves' });
  const me = useQuery(meQuery);
  if (me.data === undefined) return <UntilKnown me={me} rows={6} />;
  const { roles } = me.data;
  if (!canUse(roles, 'doubles'))
    return (
      <>
        <PageHeader crumbs={PAIR_CRUMBS} title="Two records" />
        <RecordsForOthers />
      </>
    );
  if (!isDoubleKind(kind))
    return (
      <>
        <PageHeader crumbs={PAIR_CRUMBS} title="Two records" />
        <EmptyLine title="Records of this kind are never joined" />
        <p>
          <Link to="/data/doubles">See what may be entered twice</Link>
        </p>
      </>
    );
  return (
    // Another pair is another page: what was chosen for the last one is not carried over.
    <Pair key={`${kind} ${stays} ${leaves}`} ids={{ kind, stays, leaves }} roles={roles} />
  );
}

/** Two records that may be one, or that were joined (decision 0041 D39). */
export function DoublePairPage(): ReactNode {
  return previewMode ? <OwnDataOnly title="Two records" /> : <PairInAddress />;
}
