import { useState } from 'react';
import type { ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Button, Dropdown, Field as FluentField, Input, Option } from '@fluentui/react-components';
import type { GivenTo, RecordRef, TaskCreateBody } from '@pb/contracts';
import { meQuery } from '../../app/queries.js';
import { dayHere, today } from '../../lib/day.js';
import { formatDate } from '../../lib/format.js';
import type { ActionLog } from '../../lib/workflow.js';
import { describeTaskError, peopleQuery, useAddTask, useTaskCommand } from './api.js';
import { RecordField } from './RecordField.js';
import type { RecordChoice } from './records.js';
import { givenToWords } from './words.js';
import './work.css';

/** A task as its form changes it. */
export interface ChangedTask {
  id: string;
  rowVersion: number;
  title: string;
  /** Whoever has it now, which the list of the people does not always say: they may have left. */
  owner: GivenTo | null;
  dueDate: string | null;
}

/** The value of the choice that gives a task to nobody yet. */
const NOBODY = '';

function PersonField({
  value,
  given,
  onChange,
}: {
  value: string | null;
  given: GivenTo | null;
  onChange: (id: string | null) => void;
}): ReactNode {
  const me = useQuery(meQuery).data?.userId;
  const people = useQuery(peopleQuery);
  const named = (id: string, name: string): string => (id === me ? `${name} (you)` : name);
  const chosen = people.data?.items.find(({ id }) => id === value);
  const said = (): string => {
    if (value === null) return 'Nobody yet';
    if (value === given?.id && (given.gone === true || chosen === undefined))
      return named(value, givenToWords(given));
    return chosen === undefined ? 'You' : named(value, chosen.name);
  };
  return (
    <FluentField
      label="For whom"
      {...(people.isLoadingError
        ? {
            validationState: 'warning' as const,
            validationMessage: 'The people could not be read. The task can be given to one later.',
          }
        : {})}
    >
      <Dropdown
        value={said()}
        selectedOptions={[value ?? NOBODY]}
        onOptionSelect={(_e, d) =>
          onChange(d.optionValue === undefined || d.optionValue === NOBODY ? null : d.optionValue)
        }
      >
        <Option value={NOBODY}>Nobody yet</Option>
        {(people.data?.items ?? []).map(({ id, name }) => (
          <Option key={id} value={id} text={named(id, name)}>
            {named(id, name)}
          </Option>
        ))}
      </Dropdown>
    </FluentField>
  );
}

/**
 * A task: what, for whom, by when and about what. On the page of a record it is about that record;
 * about a client it can say who there asked, which makes it their question. With `task` it changes
 * one that exists.
 */
export function TaskForm({
  about,
  task,
  asOf,
  log,
  onDone,
  onCancel,
}: {
  about?: RecordRef;
  task?: ChangedTask;
  /** The day of the portal, which a question is not asked after. */
  asOf?: string;
  log: ActionLog;
  onDone: () => void;
  onCancel: () => void;
}): ReactNode {
  const me = useQuery(meQuery).data?.userId ?? null;
  const add = useAddTask();
  const change = useTaskCommand();
  const [title, setTitle] = useState(task?.title ?? '');
  const [ownerId, setOwnerId] = useState(task === undefined ? me : (task.owner?.id ?? null));
  const [dueDate, setDueDate] = useState(task?.dueDate ?? '');
  const [picked, setPicked] = useState<RecordChoice | null>(null);
  const [askedBy, setAskedBy] = useState('');
  const [askedOn, setAskedOn] = useState(() => (asOf === undefined ? today() : dayHere(asOf)));
  const [touched, setTouched] = useState(false);
  const record = about ?? picked;
  const ofClient = record?.entity === 'core.client';
  const asked = ofClient && askedBy.trim() !== '';
  const missing = title.trim() === '';
  const busy = add.isPending || change.isPending;

  const send = (): void => {
    setTouched(true);
    if (missing || (asked && askedOn === '')) return;
    const facts = { title: title.trim(), ownerId, dueDate: dueDate === '' ? null : dueDate };
    if (task !== undefined)
      return change.mutate(
        { id: task.id, rowVersion: task.rowVersion, body: { command: 'change', ...facts } },
        {
          onSuccess: (done) => {
            log.record('good', `"${done.title}" was changed.`);
            onDone();
          },
          onError: (error) => log.record('bad', `Change: ${describeTaskError(error)}`),
        },
      );
    const body: TaskCreateBody = {
      ...facts,
      about:
        record === null ? null : { entity: record.entity as RecordChoice['entity'], id: record.id },
      question: asked ? { askedBy: askedBy.trim(), askedOn } : null,
    };
    add.mutate(body, {
      onSuccess: (done) => {
        const whom =
          done.owner === null
            ? 'Nobody has it yet'
            : done.owner.id === me
              ? 'It is yours'
              : `${done.owner.name} has it`;
        log.record(
          'good',
          `"${done.title}" was added. ${whom}${done.dueDate === null ? '' : `, due ${formatDate(done.dueDate)}`}.`,
        );
        onDone();
      },
      onError: (error) => log.record('bad', `Add a task: ${describeTaskError(error)}`),
    });
  };

  return (
    <form
      className="pb-work-form"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        send();
      }}
    >
      <FluentField
        label="What"
        required
        {...(touched && missing
          ? { validationState: 'error' as const, validationMessage: 'Say what is to be done.' }
          : {})}
      >
        {/* The button that opened the form went as it came: the keyboard goes on in here. */}
        <Input autoFocus value={title} maxLength={200} onChange={(_e, d) => setTitle(d.value)} />
      </FluentField>
      <div className="pb-work-fields">
        <PersonField value={ownerId} given={task?.owner ?? null} onChange={setOwnerId} />
        <FluentField label="Due">
          <Input type="date" value={dueDate} onChange={(_e, d) => setDueDate(d.value)} />
        </FluentField>
        {task !== undefined || about !== undefined ? null : (
          <RecordField value={picked} onChange={setPicked} />
        )}
      </div>
      {ofClient ? (
        <div className="pb-work-fields">
          <FluentField
            label="Asked by"
            hint="Who at the client asked, if it is a question of theirs."
          >
            <Input value={askedBy} maxLength={200} onChange={(_e, d) => setAskedBy(d.value)} />
          </FluentField>
          {asked ? (
            <FluentField
              label="Asked on"
              required
              {...(touched && askedOn === ''
                ? {
                    validationState: 'error' as const,
                    validationMessage: 'Give the day they asked.',
                  }
                : {})}
            >
              <Input type="date" value={askedOn} onChange={(_e, d) => setAskedOn(d.value)} />
            </FluentField>
          ) : null}
        </div>
      ) : null}
      <span className="pb-command-buttons">
        <Button size="small" appearance="primary" type="submit" disabledFocusable={busy}>
          {task === undefined ? 'Add the task' : 'Save the change'}
        </Button>
        <Button size="small" appearance="subtle" onClick={onCancel}>
          Cancel
        </Button>
      </span>
    </form>
  );
}
