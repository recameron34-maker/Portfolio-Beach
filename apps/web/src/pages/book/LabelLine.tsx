import { useState } from 'react';
import type { ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import type { LabelCommand, Principal, RememberedLabel } from '@pb/contracts';
import { Badge } from '../../components/ui.js';
import { CommandButtons, ReasonDialog } from '../../components/WorkflowActions.js';
import type { ActionLog } from '../../lib/workflow.js';
import {
  DONE_WORDS,
  hiddenWords,
  IS_TRIED,
  labelName,
  STATE_TONES,
  STATE_WORDS,
  STEP_WORDS,
  stepsOf,
  trialWords,
  TRYING,
  whoWords,
  whyWords,
} from './labels.js';
import { useLabelCommand, whyNoStep } from './labels-api.js';

/** A paper that is kept, at the page it is meant for. */
function PaperLink({
  paper: { documentId, title, page },
}: {
  paper: NonNullable<RememberedLabel['seenOn']>;
}): ReactNode {
  return (
    <Link to="/documents/$id" params={{ id: documentId }} search={page === null ? {} : { page }}>
      {title}
      {page === null ? '' : `, page ${page}`}
    </Link>
  );
}

/** What the label would read that nobody has on record: a person looks at it before it is in use. */
function MoreRead({ label: { trial } }: { label: RememberedLabel }): ReactNode {
  const { more, moreHidden } = trial;
  if (more.length === 0 && moreHidden === 0) return null;
  return (
    <>
      {more.length === 0 ? null : (
        <p>
          It would also give a figure that is not on record. Look at{' '}
          {more.length === 1 ? 'it' : 'each'} before you put it in use:
        </p>
      )}
      {more.length === 0 ? null : (
        <ul className="pb-label-more">
          {more.map((paper) => (
            <li key={`${paper.documentId} ${paper.field.key}`}>
              {paper.field.label} on <PaperLink paper={paper} />
            </li>
          ))}
        </ul>
      )}
      {moreHidden === 0 ? null : <p>{hiddenWords(moreHidden)}</p>}
    </>
  );
}

/** The steps this person may take with it, and why it was taken out of use where that is asked. */
function Steps({
  label,
  me,
  log,
}: {
  label: RememberedLabel;
  me: Pick<Principal, 'userId' | 'roles'>;
  log: ActionLog;
}): ReactNode {
  const step = useLabelCommand();
  const [asking, setAsking] = useState<LabelCommand | null>(null);
  const steps = stepsOf(label, me);
  if (steps.length === 0) return null;
  const take = (command: LabelCommand, reason?: string): void =>
    step.mutate(
      { label, body: reason === undefined ? { command } : { command, reason } },
      {
        onSuccess: (now) => log.record('good', DONE_WORDS[command](now)),
        onError: (error) => log.record('bad', whyNoStep(error)),
      },
    );
  return (
    <span className="pb-command-buttons">
      <CommandButtons
        options={steps}
        busy={step.isPending}
        context={labelName(label)}
        appearance="secondary"
        primary="approve"
        label={({ command }) => STEP_WORDS[command]}
        onIssue={({ command, needsReason }) => (needsReason ? setAsking(command) : take(command))}
      />
      <span aria-live="polite" className="pb-meta">
        {step.isPending && IS_TRIED.has(step.variables.body.command) ? TRYING : ''}
      </span>
      {asking === null ? null : (
        <ReasonDialog
          title={STEP_WORDS[asking]}
          subject={whyWords(label)}
          onCancel={() => setAsking(null)}
          onSubmit={(reason) => {
            setAsking(null);
            take(asking, reason);
          }}
        />
      )}
    </span>
  );
}

/**
 * A label of a manager's papers (docs/18 section 29): what it is read as, how it stands, what came
 * of trying it on the papers on record, and the steps the reader may take with it.
 */
export function LabelLine({
  label,
  me,
  log,
  alone = false,
}: {
  label: RememberedLabel;
  me: Pick<Principal, 'userId' | 'roles'>;
  log: ActionLog;
  /** It stands under the name of its manager and its field already. */
  alone?: boolean;
}): ReactNode {
  const { manager, paper, field, seenOn, state, trial, decisionReason } = label;
  return (
    <div className="pb-label" data-testid={`label-${label.id}`} data-state={state}>
      <div className="pb-checked-head">
        <div className="pb-gap-what">
          <span className="pb-gap-name">
            &quot;{label.label}&quot; is read as {field.label}
          </span>
          {alone ? null : (
            <span className="pb-meta-list">
              <Link to="/sponsors/$id" params={{ id: manager.id }}>
                {manager.name}
              </Link>
              <span>{paper}</span>
            </span>
          )}
        </div>
        <Badge tone={STATE_TONES[state]}>{STATE_WORDS[state]}</Badge>
      </div>
      <div className="pb-book-under">
        <p>{trialWords(trial)}</p>
        <MoreRead label={label} />
        {decisionReason === null ? null : <p>Why: {decisionReason}</p>}
        <p className="pb-meta-list">
          {whoWords(label).map((words) => (
            <span key={words}>{words}</span>
          ))}
          {seenOn === null ? null : (
            <span>
              Seen on <PaperLink paper={seenOn} />
            </span>
          )}
        </p>
      </div>
      <Steps label={label} me={me} log={log} />
    </div>
  );
}
