import { useEffect, useId, useState } from 'react';
import type { ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '@fluentui/react-components';
import type { Person, ScheduleCommandBody, ScheduleEntryRow } from '@pb/contracts';
import { scheduleTimes } from '@pb/workflows';
import { meQuery } from '../../app/queries.js';
import { UnavailableState } from '../../components/UnavailableState.js';
import { KeyValueTable, RowsSkeleton, Subhead } from '../../components/ui.js';
import { formatDate } from '../../lib/format.js';
import { recordPath } from '../../lib/record-path.js';
import type { ActionLog } from '../../lib/workflow.js';
import { useIsHere } from '../book/is-here.js';
import { useLeaveQuestion } from '../book/leave-question.js';
import { usePanelClose } from '../book/panel-close.js';
import { FormCommands, LeaveQuestion } from '../book/RecordPanel.js';
import { PanelRefusal, SidePanel } from '../book/SidePanel.js';
import { peopleQuery } from '../work/api.js';
import { mayWriteTasks } from '../work/list.js';
import type { RecordChoice } from '../work/records.js';
import {
  entryQuery,
  entryRefusal,
  isChangedMeanwhile,
  useAddEntry,
  useEntryCommand,
} from './entry-api.js';
import {
  bodyOf,
  calledOf,
  daysWords,
  draftFaults,
  draftOf,
  isEntryField,
  kindChoice,
  nameOf,
  newDraft,
  repeatWords,
  savedWords,
  whomWords,
} from './entry.js';
import type { EntryDraft, EntryProblems } from './entry.js';
import { EntryForm } from './EntryForm.js';

/** What the panel is opened for: an entry, on the day of it that was chosen, or a new one on a day. */
export interface OpenedEntry {
  id: string | null;
  on: string;
}

/** The form while somebody writes in it. */
interface Writing {
  start: EntryDraft;
  draft: EntryDraft;
  about: RecordChoice | null;
  /** The version of the entry the person was shown, which the change is of. */
  rowVersion: number | null;
}

/** The form of a new entry before anything is typed. */
function blank(me: string, on: string): Writing {
  const start = newDraft(me, on);
  return { start, draft: start, about: null, rowVersion: null };
}

/** Everything an entry says, and which of its days are left out. */
function EntryFacts({
  entry,
  on,
  me,
  onPutBack,
}: {
  entry: ScheduleEntryRow;
  on: string;
  me: string | null;
  /** Null for a reader who cannot. */
  onPutBack: ((day: string) => void) | null;
}): ReactNode {
  const then = scheduleTimes(entry, { from: on, to: on }).find((time) => time.on === on);
  const again = repeatWords(entry);
  const path = entry.about === null ? null : recordPath(entry.about);
  const by = (day: string, person: Person | null): string =>
    `${formatDate(day)}${person === null ? '' : ` by ${person.name}`}`;
  const isChanged = entry.rowVersion > 1 && entry.cancelled === null;
  return (
    <>
      <KeyValueTable
        columns={1}
        label="What the schedule says of it"
        rows={[
          {
            label: 'When',
            value: daysWords({
              ...entry,
              ...(then ?? { on: entry.firstDay, until: entry.lastDay }),
            }),
          },
          ...(again === null
            ? []
            : [{ label: 'Repeats', value: `${again}, first on ${formatDate(entry.firstDay)}` }]),
          ...(entry.place === null ? [] : [{ label: 'Place', value: entry.place }]),
          { label: 'For whom', value: whomWords(entry.people, me) },
          ...(entry.about === null
            ? []
            : [
                {
                  label: 'About',
                  value:
                    path === null ? entry.about.name : <Link to={path}>{entry.about.name}</Link>,
                },
              ]),
          ...(entry.note === null
            ? []
            : [
                {
                  label: 'Note',
                  value: <span className="pb-entry-note">{entry.note}</span>,
                },
              ]),
          { label: 'Added', value: by(entry.createdOn, entry.createdBy) },
          ...(isChanged
            ? [{ label: 'Last changed', value: by(entry.changedOn, entry.changedBy) }]
            : []),
          ...(entry.cancelled === null
            ? []
            : [
                {
                  label: 'Taken off the schedule',
                  value: by(entry.cancelled.on, entry.cancelled.by),
                },
              ]),
        ]}
      />
      {entry.leftOut.length === 0 ? null : (
        <>
          <Subhead>Days left out</Subhead>
          <ul className="pb-entry-left-out">
            {entry.leftOut.map((day) => (
              <li key={day}>
                {formatDate(day)}
                {onPutBack === null ? null : (
                  <Button
                    size="small"
                    appearance="subtle"
                    aria-label={`Put back ${formatDate(day)}`}
                    onClick={() => onPutBack(day)}
                  >
                    Put back
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}

/** What can be done with an entry that is read; taking it off is asked about once more. */
function EntryCommands({
  entry,
  on,
  busy,
  onChange,
  onCommand,
}: {
  entry: ScheduleEntryRow;
  on: string;
  busy: boolean;
  onChange: () => void;
  onCommand: (body: ScheduleCommandBody) => void;
}): ReactNode {
  const [asking, setAsking] = useState(false);
  const repeated = entry.repeats !== 'never';
  if (asking)
    return (
      <>
        <p className="pb-meta" id="entry-asking">
          {repeated
            ? 'This takes it off the schedule on every day it comes. Later it can only be added again.'
            : 'Later it can only be added again.'}
        </p>
        <span className="pb-actions">
          <Button
            appearance="primary"
            autoFocus
            aria-describedby="entry-asking"
            disabledFocusable={busy}
            onClick={() => onCommand({ command: 'cancel' })}
          >
            Take it off
          </Button>
          <Button onClick={() => setAsking(false)}>Keep it</Button>
        </span>
      </>
    );
  return (
    <span className="pb-actions">
      <Button appearance="primary" onClick={onChange}>
        Change
      </Button>
      {repeated && scheduleTimes(entry, { from: on, to: on }).some((time) => time.on === on) ? (
        <Button
          disabledFocusable={busy}
          onClick={() => onCommand({ command: 'leave_out', day: on })}
        >
          Leave out {formatDate(on)}
        </Button>
      ) : null}
      <Button onClick={() => setAsking(true)}>Take it off the schedule</Button>
    </span>
  );
}

/** The commands of the panel, which close it once they are done. */
function Foot({ children }: { children: (close: () => void) => ReactNode }): ReactNode {
  return children(usePanelClose());
}

/**
 * One entry of the team in a side panel over the page (docs/18 section 26, decision 0041 D50): read
 * by everyone who sees it, and added, changed, left out on a day or taken off by whoever writes on
 * the schedule. What came of it is said on the page, through `onSaid`; what the API refuses is said
 * here, and nothing typed is lost to it.
 */
export function EntryPanel({
  opened: { id, on },
  onSaid,
  onClosed,
  onFocusLost,
}: {
  opened: OpenedEntry;
  onSaid: ActionLog['record'];
  onClosed: () => void;
  /** The entry that opened the panel is off the page: the page gives the keyboard a place. */
  onFocusLost?: () => void;
}): ReactNode {
  const formId = useId();
  const queryClient = useQueryClient();
  const reader = useQuery(meQuery).data;
  const me = reader?.userId ?? null;
  const team = useQuery(peopleQuery).data?.items ?? [];
  const q = useQuery({ ...entryQuery(id ?? ''), enabled: id !== null });
  const entry = q.data ?? null;
  const add = useAddEntry();
  const command = useEntryCommand();
  const isHere = useIsHere();
  const [typed, setWriting] = useState<Writing | null>(null);
  const writing = typed ?? (id === null && reader !== undefined ? blank(reader.userId, on) : null);
  /** How often the person tried to send it: from the first try on, what is missing is said. */
  const [tries, setTries] = useState(0);
  const [refused, setRefused] = useState<{ fields: EntryProblems; rest: string[] } | null>(null);
  const busy = add.isPending || command.isPending;
  const touched =
    writing !== null &&
    (writing.about !== null || JSON.stringify(writing.draft) !== JSON.stringify(writing.start));
  const { leaving, mayClose, stay, goOn } = useLeaveQuestion(() => !busy && touched);

  // Somebody an entry names who has left the team since can stay on it, and be taken off.
  const people = [
    ...team,
    ...(entry?.people ?? []).filter((one) => !team.some((other) => other.id === one.id)),
  ];
  const faults =
    writing === null
      ? {}
      : draftFaults(writing.draft, entry?.about ?? writing.about, entry?.leftOut);
  const problems: EntryProblems = { ...refused?.fields, ...(tries === 0 ? {} : faults) };
  const marked = Object.keys(problems).length;
  const nothing = entry !== null && writing !== null && !touched;

  // To the first field that needs another look, after each try and each answer.
  useEffect(() => {
    if (tries > 0)
      document.getElementById(formId)?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [tries, refused, formId]);

  /** Sends a write, says on the page what came of it and closes the panel; a refusal stays here. */
  const send = (
    written: Promise<ScheduleEntryRow>,
    done: (row: ScheduleEntryRow) => string,
    close: () => void,
  ): void => {
    setRefused(null);
    written.then(
      (row) => {
        onSaid('good', done(row));
        close();
      },
      async (error: unknown) => {
        const refusal = isChangedMeanwhile(error)
          ? {
              fields: {},
              rest: [
                writing === null
                  ? 'Somebody changed this first, so nothing was done. Here it is as it stands now.'
                  : 'Somebody changed this first, so nothing was saved. What you typed is still here: save it again to put it over theirs.',
              ],
            }
          : entryRefusal(error, isEntryField);
        if (!isHere.current)
          return onSaid('bad', [...Object.values(refusal.fields), ...refusal.rest].join(' '));
        if (id !== null && isChangedMeanwhile(error)) {
          const now = await queryClient
            .fetchQuery({ ...entryQuery(id), staleTime: 0 })
            .catch(() => null);
          if (now !== null)
            setWriting((was) => (was === null ? null : { ...was, rowVersion: now.rowVersion }));
        }
        setRefused(refusal);
      },
    );
  };

  const save = (close: () => void): void => {
    if (writing === null || busy) return;
    setTries((n) => n + 1);
    if (nothing || Object.keys(faults).length > 0) return;
    const { draft, about, rowVersion } = writing;
    if (id === null || rowVersion === null)
      send(
        add.mutateAsync({
          ...bodyOf(draft),
          about:
            about === null || draft.kind === 'away' ? null : { entity: about.entity, id: about.id },
        }),
        (row) => savedWords(row, 'added'),
        close,
      );
    else
      send(
        command.mutateAsync({ id, rowVersion, body: { command: 'change', ...bodyOf(draft) } }),
        (row) => savedWords(row, 'changed'),
        close,
      );
  };

  const move = (body: ScheduleCommandBody, close: () => void): void => {
    if (entry === null || busy) return;
    send(
      command.mutateAsync({ id: entry.id, rowVersion: entry.rowVersion, body }),
      (row) =>
        body.command === 'leave_out'
          ? `${nameOf(row)} is left out on ${formatDate(body.day)}. Its other days stay.`
          : body.command === 'put_back'
            ? `${nameOf(row)} is back on ${formatDate(body.day)}.`
            : `${nameOf(row)} is off the schedule.`,
      close,
    );
  };

  const title =
    id === null
      ? 'Add to the schedule'
      : entry === null
        ? 'On the schedule'
        : writing === null
          ? calledOf(entry)
          : `Change: ${calledOf(entry)}`;
  const words = leaving
    ? ['What you typed is not saved.']
    : [
        ...(marked === 0
          ? []
          : [
              marked === 1
                ? 'Nothing was saved: 1 field needs another look.'
                : `Nothing was saved: ${String(marked)} fields need another look.`,
            ]),
        ...(problems.leftOut === undefined ? [] : [problems.leftOut]),
        ...(tries > 0 && nothing ? ['Nothing is changed yet.'] : []),
        ...(refused?.rest ?? []),
      ];
  const writes = mayWriteTasks(reader?.roles ?? []);
  return (
    <SidePanel
      title={title}
      {...(entry === null || writing !== null ? {} : { meta: kindChoice(entry.kind) })}
      mayClose={mayClose}
      onClosed={onClosed}
      onFocusLost={onFocusLost}
      foot={
        writing === null ? (
          entry === null || !writes || entry.cancelled !== null ? undefined : (
            <Foot>
              {(close) => (
                <>
                  <PanelRefusal words={words} />
                  <EntryCommands
                    entry={entry}
                    on={on}
                    busy={busy}
                    onChange={() => {
                      const start = draftOf(entry);
                      setRefused(null);
                      setWriting({
                        start,
                        draft: start,
                        about: null,
                        rowVersion: entry.rowVersion,
                      });
                    }}
                    onCommand={(body) => move(body, close)}
                  />
                </>
              )}
            </Foot>
          )
        ) : (
          <>
            <PanelRefusal words={words} />
            {leaving ? (
              <LeaveQuestion onStay={stay} />
            ) : (
              <FormCommands
                formId={formId}
                label={id === null ? 'Add to the schedule' : 'Save changes'}
                pending={busy}
                mayClose={mayClose}
              />
            )}
          </>
        )
      }
    >
      {writing !== null ? (
        <EntryForm
          id={formId}
          title={title}
          entry={entry}
          draft={writing.draft}
          about={writing.about}
          people={people}
          me={me}
          problems={problems}
          onDraft={(draft, fields) => {
            setWriting({ ...writing, draft });
            // What was refused stands only as long as the field holds what was sent.
            setRefused((now) =>
              now === null
                ? null
                : {
                    ...now,
                    fields: Object.fromEntries(
                      Object.entries(now.fields).filter(
                        ([path]) => !fields.some((f) => f === path),
                      ),
                    ),
                  },
            );
            goOn();
          }}
          onAbout={(about) => {
            setWriting({ ...writing, about });
            goOn();
          }}
          onSubmit={save}
        />
      ) : entry !== null ? (
        <Foot>
          {(close) => (
            <EntryFacts
              entry={entry}
              on={on}
              me={me}
              onPutBack={
                writes && entry.cancelled === null
                  ? (day) => move({ command: 'put_back', day }, close)
                  : null
              }
            />
          )}
        </Foot>
      ) : q.isLoadingError ? (
        <UnavailableState inline error={q.error} subject="This entry" />
      ) : (
        <RowsSkeleton rows={4} label="Loading the entry" />
      )}
    </SidePanel>
  );
}
