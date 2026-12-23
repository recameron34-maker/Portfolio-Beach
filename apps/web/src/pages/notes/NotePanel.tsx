import { useEffect, useId, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import {
  Button,
  Checkbox,
  Dropdown,
  Field,
  Input,
  Option,
  Textarea,
} from '@fluentui/react-components';
import { Add16Regular } from '@fluentui/react-icons';
import { useQuery } from '@tanstack/react-query';
import { LONGEST_NOTE, NOTE_KINDS } from '@pb/contracts';
import type { SponsorInteraction } from '@pb/contracts';
import { sponsorContactsQuery } from '../../app/queries.js';
import { dayHere } from '../../lib/day.js';
import type { ActionLog } from '../../lib/workflow.js';
import { AnswerChoice } from '../book/AnswerButtons.js';
import { lowerFirst } from '../book/book.js';
import { useFormStart } from '../book/form-start.js';
import { useIsHere } from '../book/is-here.js';
import { useLeaveQuestion } from '../book/leave-question.js';
import { usePanelClose } from '../book/panel-close.js';
import { FormCommands, LeaveQuestion } from '../book/RecordPanel.js';
import { PanelRefusal, SidePanel } from '../book/SidePanel.js';
import { useWriteNote } from './api.js';
import type { NoteAbout, Person } from './api.js';
import {
  KIND_WORDS,
  bodyOf,
  draftOf,
  isTouched,
  nameOfNote,
  problemsOf,
  refusalOf,
  writtenWords,
} from './notes.js';
import type { NoteDraft, NoteField, Problems, StepDraft } from './notes.js';
import './notes.css';

const KINDS = NOTE_KINDS.map((kind) => ({ value: kind, words: KIND_WORDS[kind] }));

/** From here on the field says how much room is left. */
const NEAR_THE_END = LONGEST_NOTE - 500;

const problemOf = (
  words: string | undefined,
): { validationState?: 'error'; validationMessage?: string } =>
  words === undefined ? {} : { validationState: 'error', validationMessage: words };

/** The sponsor's contacts, each with a box: those who were there. */
function WhoWasThere({
  sponsor,
  chosen,
  problem,
  onChosen,
}: {
  sponsor: NoteAbout['sponsor'];
  chosen: readonly string[];
  problem: string | undefined;
  onChosen: (contactIds: readonly string[]) => void;
}): ReactNode {
  const contacts = useQuery(sponsorContactsQuery(sponsor.id));
  const problemId = useId();
  return (
    <fieldset
      className="pb-notes-who is-long"
      {...(problem === undefined ? {} : { 'aria-describedby': problemId })}
    >
      <legend>Who was there</legend>
      {contacts.isPending ? (
        <p className="pb-meta">Loading the contacts</p>
      ) : contacts.isLoadingError ? (
        <p className="pb-meta">
          The contacts of {sponsor.name} could not load. You can say who was there later.
        </p>
      ) : contacts.data.items.length === 0 ? (
        <p className="pb-meta">
          No contacts of {sponsor.name} are on record. Once one is added on its page you can say
          here that they were there.
        </p>
      ) : (
        <div className="pb-notes-contacts">
          {contacts.data.items.map(({ id, fullName, title }) => (
            <Checkbox
              key={id}
              label={title === null ? fullName : `${fullName}, ${title}`}
              checked={chosen.includes(id)}
              onChange={(_e, { checked }) =>
                onChosen(checked === true ? [...chosen, id] : chosen.filter((one) => one !== id))
              }
            />
          ))}
        </div>
      )}
      {problem === undefined ? null : (
        <p id={problemId} className="pb-notes-problem">
          {problem}
        </p>
      )}
    </fieldset>
  );
}

/** What has to happen next: nothing is asked until somebody says there is something. */
function NextStepFields({
  step,
  occurredOn,
  people,
  writer,
  problems,
  onStep,
}: {
  step: StepDraft | null;
  occurredOn: string;
  people: readonly Person[];
  writer: Person;
  problems: Problems;
  onStep: (step: StepDraft | null, field?: NoteField) => void;
}): ReactNode {
  /** The person pressed one of the two buttons: the focus goes on to what came in its place. */
  const [pressed, setPressed] = useState(false);
  const press = (next: StepDraft | null): void => {
    setPressed(true);
    onStep(next);
  };
  if (step === null)
    return (
      <div className="is-long">
        <Button
          icon={<Add16Regular />}
          autoFocus={pressed}
          onClick={() => press({ title: '', dueDate: '', ownerId: writer.id })}
        >
          Add a next step
        </Button>
      </div>
    );
  const words = ({ id, name }: Person): string => (id === writer.id ? `${name} (you)` : name);
  const owner = people.find(({ id }) => id === step.ownerId);
  return (
    <fieldset className="pb-notes-next is-long">
      <legend>Next step</legend>
      <div className="pb-form-grid pb-book-form">
        <Field
          className="is-long"
          label="What has to happen"
          required
          {...problemOf(problems['nextStep.title'])}
        >
          <Input
            value={step.title}
            autoComplete="off"
            autoFocus={pressed}
            onChange={(_e, { value }) => onStep({ ...step, title: value }, 'nextStep.title')}
          />
        </Field>
        <Field label="By" required {...problemOf(problems['nextStep.dueDate'])}>
          <Input
            type="date"
            min={occurredOn}
            value={step.dueDate}
            onChange={(_e, { value }) => onStep({ ...step, dueDate: value }, 'nextStep.dueDate')}
          />
        </Field>
        <Field
          label="Who does it"
          required
          hint="It becomes a task of theirs."
          {...problemOf(problems['nextStep.ownerId'])}
        >
          <Dropdown
            value={owner === undefined ? '' : words(owner)}
            selectedOptions={[step.ownerId]}
            onOptionSelect={(_e, { optionValue }) => {
              if (optionValue !== undefined)
                onStep({ ...step, ownerId: optionValue }, 'nextStep.ownerId');
            }}
          >
            {people.map((person) => (
              <Option key={person.id} value={person.id} text={words(person)}>
                {words(person)}
              </Option>
            ))}
          </Dropdown>
        </Field>
      </div>
      <Button appearance="subtle" onClick={() => press(null)}>
        Leave the next step out
      </Button>
    </fieldset>
  );
}

function NoteForm({
  id,
  title,
  about,
  draft,
  today,
  people,
  writer,
  problems,
  onChange,
  onSubmit,
}: {
  id: string;
  title: string;
  about: NoteAbout;
  draft: NoteDraft;
  today: string;
  people: readonly Person[];
  writer: Person;
  problems: Problems;
  /** What the form holds now, and the field that was changed. */
  onChange: (draft: NoteDraft, field?: NoteField) => void;
  onSubmit: (close: () => void) => void;
}): ReactNode {
  const close = usePanelClose();
  const form = useRef<HTMLFormElement>(null);
  useFormStart(form);
  const { length } = draft.note.trim();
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
      <div className="pb-form-grid pb-book-form pb-notes-form">
        <AnswerChoice
          label="What it was"
          answers={KINDS}
          given={draft.type}
          onAnswer={(value) => {
            const type = NOTE_KINDS.find((kind) => kind === value);
            if (type !== undefined) onChange({ ...draft, type });
          }}
        />
        <Field label="Day" required {...problemOf(problems.occurredOn)}>
          <Input
            type="date"
            max={today}
            value={draft.occurredOn}
            onChange={(_e, { value }) => onChange({ ...draft, occurredOn: value }, 'occurredOn')}
          />
        </Field>
        <WhoWasThere
          sponsor={about.sponsor}
          chosen={draft.contactIds}
          problem={problems.contactIds}
          onChosen={(contactIds) => onChange({ ...draft, contactIds }, 'contactIds')}
        />
        <Field
          className="is-long"
          label="What was said"
          required
          hint={
            length < NEAR_THE_END
              ? 'In your own words. The text of an email does not belong here.'
              : `${length.toLocaleString('en-US')} of ${LONGEST_NOTE.toLocaleString('en-US')} characters.`
          }
          {...problemOf(problems.note)}
        >
          <Textarea
            value={draft.note}
            rows={8}
            resize="vertical"
            onChange={(_e, { value }) => onChange({ ...draft, note: value }, 'note')}
          />
        </Field>
        <NextStepFields
          step={draft.step}
          occurredOn={draft.occurredOn}
          people={people}
          writer={writer}
          problems={problems}
          onStep={(step, field) => onChange({ ...draft, step }, field)}
        />
      </div>
    </form>
  );
}

/**
 * A call, a meeting or a note written down by hand, or one put right by who wrote it, in a side
 * panel over the page (docs/18 section 27, decision 0041 D24). What came of it is said on the
 * page, through `onSaid`; what the API refuses is said here, and nothing typed is lost to it.
 */
export function NotePanel({
  about,
  note: given = null,
  contactId,
  asOf,
  people,
  writer,
  onSaid,
  onClosed,
}: {
  about: NoteAbout;
  /** The one to put right; left out for a new one. */
  note?: SponsorInteraction | null | undefined;
  /** The contact it was opened for, who was there then. */
  contactId?: string | undefined;
  /** The day of the list it opens from. */
  asOf: string;
  people: readonly Person[];
  writer: Person;
  onSaid: ActionLog['record'];
  onClosed: () => void;
}): ReactNode {
  const formId = useId();
  // As it stood when the form opened: what somebody does with its next step meanwhile is no change
  // of this person's, and is not sent as one.
  const [note] = useState(given);
  const [today] = useState(() => dayHere(asOf));
  const [start] = useState(() => draftOf(note, { today, contactId }));
  const [draft, setDraft] = useState(start);
  /** How often the person tried to send it: from the first try on, what is missing is said. */
  const [tries, setTries] = useState(0);
  const [refused, setRefused] = useState<ReturnType<typeof refusalOf> | null>(null);
  const write = useWriteNote(about, note?.id ?? null);
  const isHere = useIsHere();
  const { leaving, mayClose, stay, goOn } = useLeaveQuestion(
    () => !write.isPending && isTouched(draft, start),
  );

  const title = note === null ? 'Add a note' : `Correct: ${lowerFirst(nameOfNote(note))}`;
  const nothing = note !== null && !isTouched(draft, start);
  const problems = { ...refused?.fields, ...(tries === 0 ? {} : problemsOf(draft, today)) };
  const marked = Object.keys(problems).length;
  // Somebody inside a wall can hold the step without the reader being told who else is in it.
  const owner = note?.nextStep?.owner;
  const offered =
    owner === undefined || people.some(({ id }) => id === owner.id) ? people : [...people, owner];

  // To the first field that needs another look, after each try and each answer.
  useEffect(() => {
    if (tries > 0)
      document.getElementById(formId)?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [tries, refused, formId]);

  const submit = (close: () => void): void => {
    if (write.isPending) return;
    setTries((n) => n + 1);
    setRefused(null);
    if (nothing || Object.keys(problemsOf(draft, today)).length > 0) return;
    write.mutateAsync(bodyOf(draft, note)).then(
      (written) => {
        onSaid('good', writtenWords(written, note === null, writer.id));
        close();
      },
      (error: unknown) => {
        const refusal = refusalOf(error);
        if (isHere.current) setRefused(refusal);
        else
          onSaid(
            'bad',
            [
              note === null ? 'The note was not added.' : `${nameOfNote(note)} was not corrected.`,
              ...Object.values(refusal.fields),
              ...refusal.rest,
            ].join(' '),
          );
      },
    );
  };

  const words = leaving
    ? ['What you typed is not saved.']
    : [
        ...(marked === 0
          ? []
          : [
              marked === 1
                ? 'Nothing was saved: 1 field needs another look.'
                : `Nothing was saved: ${marked} fields need another look.`,
            ]),
        ...(tries > 0 && nothing ? ['Nothing is changed yet.'] : []),
        ...(refused?.rest ?? []),
      ];
  const subject = note?.about?.name ?? about.name;
  return (
    <SidePanel
      title={title}
      meta={
        subject === about.sponsor.name ? subject : `${subject}, kept with ${about.sponsor.name}`
      }
      mayClose={mayClose}
      onClosed={onClosed}
      foot={
        <>
          <PanelRefusal words={words} />
          {leaving ? (
            <LeaveQuestion onStay={stay} />
          ) : (
            <FormCommands
              formId={formId}
              label={note === null ? title : 'Save changes'}
              pending={write.isPending}
              mayClose={mayClose}
            />
          )}
        </>
      }
    >
      <NoteForm
        id={formId}
        title={title}
        about={about}
        draft={draft}
        today={today}
        people={offered}
        writer={writer}
        problems={problems}
        onChange={(next, field) => {
          setDraft(next);
          // What was refused stands only as long as the field holds what was sent.
          setRefused((now) =>
            now === null
              ? null
              : {
                  ...now,
                  fields: Object.fromEntries(
                    Object.entries(now.fields).filter(([path]) => path !== field),
                  ),
                },
          );
          goOn();
        }}
        onSubmit={submit}
      />
    </SidePanel>
  );
}
