import { useRef } from 'react';
import type { ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Dropdown, Field, Input, Option, Textarea } from '@fluentui/react-components';
import {
  SCHEDULE_NOTE_MAX,
  SCHEDULE_PLACE_MAX,
  SCHEDULE_TITLE_MAX,
  scheduleKind,
  scheduleRepeat,
} from '@pb/contracts';
import type { Person, ScheduleEntryRow } from '@pb/contracts';
import { awayDuring } from '@pb/workflows';
import { Notice } from '../../components/ui.js';
import { today } from '../../lib/day.js';
import { useFormStart } from '../book/form-start.js';
import { usePanelClose } from '../book/panel-close.js';
import { RecordField } from '../work/RecordField.js';
import type { RecordChoice } from '../work/records.js';
import { calendarQuery } from './api.js';
import {
  awayWords,
  drafted,
  factsOf,
  KIND_CHOICES,
  kindChoice,
  monthsOf,
  REPEAT_CHOICES,
  repeatChoice,
  repeatWords,
  whomWords,
} from './entry.js';
import type { EntryDraft, EntryField, EntryProblems } from './entry.js';

/** The value of the choice that names nobody: an entry of the whole team. */
const TEAM = 'team';
/** More people away than this are counted, not named. */
const NAMED_AWAY = 5;

const problemOf = (
  words: string | undefined,
): { validationState?: 'error'; validationMessage?: string } =>
  words === undefined ? {} : { validationState: 'error', validationMessage: words };

/** Several people or everybody: naming somebody takes the whole team off, and the other way round. */
function WhomField({
  whom,
  people,
  me,
  problem,
  onWhom,
}: {
  whom: EntryDraft['whom'];
  people: readonly Person[];
  me: string | null;
  problem: string | undefined;
  onWhom: (whom: EntryDraft['whom']) => void;
}): ReactNode {
  const chosen: readonly string[] = whom === 'team' ? [TEAM] : whom;
  const named = people.filter(({ id }) => chosen.includes(id));
  return (
    <Field className="is-long" label="For whom" required {...problemOf(problem)}>
      <Dropdown
        multiselect
        placeholder="Choose people, or the whole team"
        value={whom === 'team' ? 'The whole team' : named.length === 0 ? '' : whomWords(named, me)}
        selectedOptions={[...chosen]}
        onOptionSelect={(_e, { optionValue, selectedOptions }) =>
          onWhom(
            optionValue !== TEAM
              ? selectedOptions.filter((one) => one !== TEAM)
              : selectedOptions.includes(TEAM)
                ? 'team'
                : [],
          )
        }
      >
        <Option value={TEAM}>The whole team</Option>
        {people.map((person) => (
          <Option key={person.id} value={person.id} text={whomWords([person], me)}>
            {whomWords([person], me)}
          </Option>
        ))}
      </Dropdown>
    </Field>
  );
}

/** Who of those it is for is away then. It is said before the entry is saved, and stops nobody. */
function WhoIsAway({
  draft,
  entry,
  people,
  me,
}: {
  draft: EntryDraft;
  entry: ScheduleEntryRow | null;
  people: readonly Person[];
  me: string | null;
}): ReactNode {
  const months = draft.kind === 'away' ? null : monthsOf(draft);
  const q = useQuery({
    ...calendarQuery({
      month: months?.month,
      months: months?.months ?? 1,
      on: today(),
      kind: 'team',
    }),
    enabled: months !== null,
  });
  if (months === null) return null;
  if (q.isLoadingError)
    return <p className="pb-meta is-long">Whether anybody is away then could not be read.</p>;
  const { data } = q;
  if (data === undefined) return null;
  const away = awayDuring(
    factsOf(draft, null, entry?.leftOut),
    data.entries.filter(({ id }) => id !== entry?.id),
    data,
  );
  if (away.length === 0) return null;
  const name = (id: string): string | null => people.find((one) => one.id === id)?.name ?? null;
  const more = away.length - NAMED_AWAY;
  return (
    <div className="is-long">
      <Notice tone="watch" testId="entry-away">
        {awayWords(away.slice(0, NAMED_AWAY), name, me).join(' ')}
        {more > 0 ? ` So ${more === 1 ? 'is 1 other' : `are ${String(more)} others`}.` : ''}
        {' You can save it all the same.'}
      </Notice>
    </div>
  );
}

/**
 * What the team writes on its schedule (docs/18 section 26): what, from when to when, for whom,
 * where, about what and how often. A change gives the whole entry and is of every day it comes on.
 */
export function EntryForm({
  id,
  title,
  entry,
  draft,
  about,
  people,
  me,
  problems,
  onDraft,
  onAbout,
  onSubmit,
}: {
  id: string;
  title: string;
  /** The one that is changed; null for a new one. */
  entry: ScheduleEntryRow | null;
  draft: EntryDraft;
  /** What a new one is about: that is said once and never changes. */
  about: RecordChoice | null;
  people: readonly Person[];
  me: string | null;
  problems: EntryProblems;
  onDraft: (draft: EntryDraft, fields: readonly EntryField[]) => void;
  onAbout: (about: RecordChoice | null) => void;
  onSubmit: (close: () => void) => void;
}): ReactNode {
  const close = usePanelClose();
  const form = useRef<HTMLFormElement>(null);
  useFormStart(form);
  const set = (change: Partial<EntryDraft>, ...fields: EntryField[]): void =>
    onDraft(drafted(draft, change), fields);
  const isAway = draft.kind === 'away';
  const again = entry === null ? null : repeatWords(entry);
  return (
    <form
      ref={form}
      tabIndex={-1}
      id={id}
      noValidate
      aria-label={title}
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit(close);
      }}
    >
      {again === null ? null : (
        <Notice testId="entry-every-day">
          {again}: what you change here changes on every day it comes. To leave out one day alone,
          close this and open that day.
        </Notice>
      )}
      <div className="pb-form-grid pb-book-form">
        <Field label="Kind">
          <Dropdown
            value={kindChoice(draft.kind)}
            selectedOptions={[draft.kind]}
            onOptionSelect={(_e, { optionValue }) => {
              const kind = scheduleKind.safeParse(optionValue);
              if (kind.success) set({ kind: kind.data }, 'kind', 'title', 'about');
            }}
          >
            {KIND_CHOICES.map(([kind, words]) => (
              <Option key={kind} value={kind}>
                {words}
              </Option>
            ))}
          </Dropdown>
        </Field>
        <Field
          className="is-long"
          label="What"
          required={!isAway}
          hint={
            isAway
              ? 'No reason is needed. Everybody on the team can see that somebody is away.'
              : 'It goes into calendar files as well, so name no client here.'
          }
          {...problemOf(problems.title)}
        >
          <Input
            value={draft.title}
            maxLength={SCHEDULE_TITLE_MAX}
            autoComplete="off"
            onChange={(_e, { value }) => set({ title: value }, 'title')}
          />
        </Field>
        <Field label="From" required {...problemOf(problems.firstDay)}>
          <Input
            type="date"
            value={draft.firstDay}
            onChange={(_e, { value }) =>
              set({ firstDay: value }, 'firstDay', 'lastDay', 'startsAt', 'repeatsUntil')
            }
          />
        </Field>
        <Field label="To" required {...problemOf(problems.lastDay)}>
          <Input
            type="date"
            min={draft.firstDay}
            value={draft.lastDay}
            onChange={(_e, { value }) => set({ lastDay: value }, 'lastDay', 'startsAt', 'repeats')}
          />
        </Field>
        {draft.firstDay === '' || draft.lastDay !== draft.firstDay ? null : (
          <>
            <Field label="Starts at" {...problemOf(problems.startsAt)}>
              <Input
                type="time"
                value={draft.startsAt}
                onChange={(_e, { value }) => set({ startsAt: value }, 'startsAt', 'endsAt')}
              />
            </Field>
            <Field label="Ends at" {...problemOf(problems.endsAt)}>
              <Input
                type="time"
                value={draft.endsAt}
                onChange={(_e, { value }) => set({ endsAt: value }, 'startsAt', 'endsAt')}
              />
            </Field>
          </>
        )}
        <WhomField
          whom={draft.whom}
          people={people}
          me={me}
          problem={problems.people}
          onWhom={(whom) => set({ whom }, 'people')}
        />
        <WhoIsAway draft={draft} entry={entry} people={people} me={me} />
        {isAway && draft.place === '' ? null : (
          <Field
            className="is-long"
            label="Place"
            hint="It goes into calendar files too."
            {...problemOf(problems.place)}
          >
            <Input
              value={draft.place}
              maxLength={SCHEDULE_PLACE_MAX}
              autoComplete="off"
              onChange={(_e, { value }) => set({ place: value }, 'place')}
            />
          </Field>
        )}
        {entry !== null ? (
          entry.about === null ? null : (
            <Field
              className="is-long"
              label="About"
              hint="This stays as it is. For another one, take this off the schedule and add it again."
              {...problemOf(problems.about)}
            >
              <Input value={entry.about.name} readOnly />
            </Field>
          )
        ) : isAway ? null : (
          <div className="is-long">
            <RecordField value={about} onChange={onAbout} />
          </div>
        )}
        <Field label="Repeats" {...problemOf(problems.repeats)}>
          <Dropdown
            value={repeatChoice(draft.repeats)}
            selectedOptions={[draft.repeats]}
            onOptionSelect={(_e, { optionValue }) => {
              const repeats = scheduleRepeat.safeParse(optionValue);
              if (repeats.success) set({ repeats: repeats.data }, 'repeats', 'repeatsUntil');
            }}
          >
            {REPEAT_CHOICES.map(([repeats, words]) => (
              <Option key={repeats} value={repeats}>
                {words}
              </Option>
            ))}
          </Dropdown>
        </Field>
        {draft.repeats === 'never' ? null : (
          <Field
            label="Until"
            hint="Empty: it goes on without an end."
            {...problemOf(problems.repeatsUntil)}
          >
            <Input
              type="date"
              min={draft.firstDay}
              value={draft.repeatsUntil}
              onChange={(_e, { value }) => set({ repeatsUntil: value }, 'repeatsUntil', 'leftOut')}
            />
          </Field>
        )}
        <Field
          className="is-long"
          label="Note"
          hint="For the team. It never goes into a calendar file."
          {...problemOf(problems.note)}
        >
          <Textarea
            value={draft.note}
            maxLength={SCHEDULE_NOTE_MAX}
            rows={3}
            resize="vertical"
            onChange={(_e, { value }) => set({ note: value }, 'note')}
          />
        </Field>
      </div>
    </form>
  );
}
