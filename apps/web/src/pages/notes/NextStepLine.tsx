import { useRef } from 'react';
import type { ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { NextStep, NextStepCommandBody } from '@pb/contracts';
import { ApiError } from '../../api/client.js';
import { previewMode } from '../../app/env.js';
import { describeActionError } from '../../app/mutations.js';
import { meQuery } from '../../app/queries.js';
import { Badge } from '../../components/ui.js';
import { formatDate } from '../../lib/format.js';
import { dueLabel, dueTone } from '../../lib/states.js';
import type { ActionLog } from '../../lib/workflow.js';
import { ALERT_DAYS_BEFORE_DUE } from '../deal/data.js';
import { useNextStepCommand } from './api.js';
import { ownerWords } from './notes.js';
import './notes.css';

type Command = NextStepCommandBody['command'];

const LABELS: Readonly<Record<Command, string>> = {
  complete: 'Done',
  cancel: 'Not needed',
  reopen: 'Open again',
};
const SAID: Readonly<Record<Command, string>> = {
  complete: 'is done.',
  cancel: 'is not needed any more.',
  reopen: 'is open again.',
};

/** What went wrong, where the API answers with the names of states. */
const whyNot = (error: unknown): string =>
  error instanceof ApiError && error.status === 409
    ? 'Somebody settled it first: it stands here as it is now.'
    : describeActionError(error);

/**
 * What has to happen next after a call, a meeting or a note: what, by when and by whom, and for
 * the person it is with, or who wrote the note, the way to settle it (docs/18 section 27).
 */
export function NextStepLine({
  step,
  from,
  onSaid,
}: {
  step: NextStep;
  /** What it came from, where the note does not stand above it. */
  from?: ReactNode;
  onSaid: ActionLog['record'];
}): ReactNode {
  const readerId = useQuery(meQuery).data?.userId ?? '';
  const command = useNextStepCommand();
  const line = useRef<HTMLDivElement>(null);
  const isOpen = step.state === 'open';
  const run = (name: Command): void =>
    command.mutate(
      { id: step.id, command: name },
      {
        onSuccess: () => onSaid('good', `"${step.title}" ${SAID[name]}`),
        onError: (error) => onSaid('bad', `"${step.title}" was not changed. ${whyNot(error)}`),
        // The button that was pressed goes, or was out of use; the step it is about stays.
        onSettled: () => line.current?.focus(),
      },
    );
  const offered: readonly Command[] = isOpen ? ['complete', 'cancel'] : ['reopen'];
  // Under a note it is told apart from what was said; a list of steps says what they are itself.
  const lead = from === undefined ? 'Next: ' : '';
  return (
    <div ref={line} tabIndex={-1} className="pb-notes-step">
      <p className="pb-notes-step-title">
        {isOpen ? `${lead}${step.title}` : `${step.title}: `}
        {isOpen ? null : (
          <Badge tone={step.state === 'done' ? 'good' : 'neutral'}>
            {step.state === 'done' ? 'Done' : 'Not needed'}
          </Badge>
        )}
      </p>
      <p className="pb-meta-list pb-notes-step-meta">
        <span>
          {isOpen ? 'With' : 'Was with'} {ownerWords(step, readerId)}
        </span>
        {isOpen ? (
          <span>
            By {formatDate(step.dueDate)}{' '}
            <Badge tone={dueTone(step.daysToDue, ALERT_DAYS_BEFORE_DUE)}>
              {dueLabel(step.daysToDue)}
            </Badge>
          </span>
        ) : null}
        {from === undefined ? null : <span>{from}</span>}
      </p>
      {step.isYours && !previewMode ? (
        <span className="pb-notes-commands">
          {offered.map((name) => (
            <button
              key={name}
              type="button"
              className="pb-btn-quiet"
              aria-label={`${LABELS[name]}, ${step.title}`}
              disabled={command.isPending}
              onClick={() => run(name)}
            >
              {LABELS[name]}
            </button>
          ))}
        </span>
      ) : null}
    </div>
  );
}
