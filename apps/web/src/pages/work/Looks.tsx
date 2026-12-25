import { useId, useState } from 'react';
import type { ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Button, Field as FluentField, Textarea } from '@fluentui/react-components';
import type { ValuationCommand, ValuationState, WorkLine } from '@pb/contracts';
import { valuationMachine } from '@pb/workflows';
import { describeActionError, useValuationCommand } from '../../app/mutations.js';
import { UnavailableState } from '../../components/UnavailableState.js';
import { KeyValueTable, RowsSkeleton } from '../../components/ui.js';
import { CommandButtons, ReasonDialog } from '../../components/WorkflowActions.js';
import { BOOK_CURRENCY } from '../../lib/currency-words.js';
import {
  formatDate,
  formatMoneyMIn,
  formatPct,
  labelOf,
  MISSING,
  plural,
} from '../../lib/format.js';
import { commandLabel, commandOptions, humanizeState } from '../../lib/states.js';
import type { CommandOption } from '../../lib/states.js';
import { resultSuffix } from '../../lib/workflow.js';
import type { ActionLog } from '../../lib/workflow.js';
import { useNextPlace } from '../book/next-place.js';
import { CaseBlock } from '../deal/UnderwritingCard.js';
import { STALE_CASE } from '../deal/underwriting.js';
import {
  isStaleCase,
  underwritingQuery,
  useUnderwritingCommand,
} from '../deal/underwriting-api.js';
import {
  describeDisclosureError,
  disclosureLibraryQuery,
  useDisclosureCommand,
} from '../reporting/disclosures-api.js';
import { approvalHeld, scopeWords, versionDays, versionOrigin } from '../reporting/disclosures.js';
import {
  describeStatisticError,
  statisticRegisterQuery,
  useStatisticCommand,
} from '../reporting/statistics-api.js';
import { statisticFacts, statisticValue } from '../reporting/statistics.js';
import { useNextStepCommand } from '../notes/api.js';
import {
  describeValuationError,
  useRefreshIfVersionTaken,
  valuationDetailQuery,
} from '../valuations/api.js';
import { aboveVarianceFlag, VARIANCE_TITLE, versionLabel } from '../valuations/board.js';
import { startedFromSentence, suggestionOnDraft } from '../valuations/suggestions.js';
import { describeTaskError, useTaskCommand } from './api.js';
import { mayWriteTasks } from './list.js';
import type { LookKind } from './list.js';
import { TaskForm } from './TaskForm.js';
import { titleOf } from './words.js';

/*
 * What a person looks at before a step they can take from the list itself (decision 0041 D32): the
 * record's facts, read when they ask for them, and the same commands its own page has. A step that
 * needs more than a look is taken on that page.
 */

interface LookProps {
  line: WorkLine;
  roles: readonly string[];
  log: ActionLog;
  /** The step was taken, or there is nothing left to take: the look closes. */
  onDone: () => void;
}

type ValuationOption = CommandOption<ValuationState, ValuationCommand>;
const FORWARD: readonly ValuationCommand[] = ['prepare', 'dealTeamApprove', 'lock'];

/** A value for its approval or its lock: what it is, what it was, and who prepared it. */
function ValueLook({ line, roles, log, onDone }: LookProps): ReactNode {
  const q = useQuery(valuationDetailQuery(line.id));
  const command = useValuationCommand();
  const refreshIfVersionTaken = useRefreshIfVersionTaken();
  const [reasonFor, setReasonFor] = useState<ValuationOption | null>(null);
  if (q.isPending) return <RowsSkeleton rows={3} label="Loading the value" />;
  if (q.isLoadingError || q.data === undefined)
    return <UnavailableState inline error={q.error} subject="This value" testId="work-look-none" />;
  const detail = q.data;
  const subject = versionLabel(detail);
  const options = commandOptions(valuationMachine, detail.state, roles);
  const started = suggestionOnDraft(detail.inputs);
  const changes = detail.openChangeRequests.length;
  const issue = (option: ValuationOption, reason?: string): void =>
    command.mutate(
      {
        id: detail.id,
        body:
          reason === undefined ? { command: option.command } : { command: option.command, reason },
      },
      {
        onSuccess: (updated) => {
          log.record('good', `${subject} is now ${humanizeState(updated.state)} ${resultSuffix()}`);
          onDone();
        },
        onError: (error) => {
          refreshIfVersionTaken(error);
          log.record(
            'bad',
            `${commandLabel(option.command)} for ${subject}: ${describeValuationError(error)}`,
          );
        },
      },
    );
  return (
    <>
      <KeyValueTable
        label={`${subject}, figures`}
        rows={[
          {
            label: 'Fair value',
            value: formatMoneyMIn(detail.fairValue, detail.currency ?? BOOK_CURRENCY),
          },
          {
            label: 'Prior quarter, Locked',
            value: formatMoneyMIn(detail.priorFairValue, detail.currency ?? BOOK_CURRENCY),
          },
          {
            label: 'Change',
            value: aboveVarianceFlag(detail.changePct)
              ? `${formatPct(detail.changePct)}. ${VARIANCE_TITLE}.`
              : formatPct(detail.changePct),
          },
          { label: 'Method', value: labelOf(detail.method) },
          { label: 'Prepared by', value: detail.preparedBy ?? MISSING },
          { label: 'Approved for the deal team by', value: detail.dealTeamApprovedBy ?? MISSING },
        ]}
      />
      {started === null ? null : <p className="pb-meta">{startedFromSentence(started)}</p>}
      {changes === 0 ? null : (
        <p className="pb-meta">
          {plural(changes, 'change request')} of this position {changes === 1 ? 'is' : 'are'} still
          open.
        </p>
      )}
      <CommandButtons
        options={options}
        busy={command.isPending}
        context={subject}
        appearance="secondary"
        primary={options.find((o) => FORWARD.includes(o.command))?.command}
        quiet={['sendBack']}
        onIssue={(option) => (option.needsReason ? setReasonFor(option) : issue(option))}
      />
      {reasonFor === null ? null : (
        <ReasonDialog
          title={commandLabel(reasonFor.command)}
          subject={subject}
          onCancel={() => setReasonFor(null)}
          onSubmit={(reason) => {
            issue(reasonFor, reason);
            setReasonFor(null);
          }}
        />
      )}
    </>
  );
}

/** A base case for its second person: its terms, its plan and where it is from. */
function CaseLook({ line, log, onDone }: LookProps): ReactNode {
  const investmentId = line.about?.id ?? '';
  const q = useQuery(underwritingQuery(investmentId));
  const command = useUnderwritingCommand(investmentId);
  if (q.isPending) return <RowsSkeleton rows={4} label="Loading the base case" />;
  if (q.isLoadingError)
    return (
      <UnavailableState inline error={q.error} subject="This base case" testId="work-look-none" />
    );
  const version = q.data?.versions.find(({ id }) => id === line.id);
  if (version === undefined) return <Gone />;
  const subject = titleOf(line);
  return (
    <CaseBlock version={version} label={subject} testId="work-case">
      <span className="pb-command-buttons">
        <Button
          size="small"
          appearance="primary"
          disabledFocusable={command.isPending}
          onClick={() =>
            command.mutate(
              { id: version.id, rowVersion: version.rowVersion, body: { command: 'confirm' } },
              {
                onSuccess: () => {
                  log.record('good', `${subject} was confirmed ${resultSuffix()}`);
                  onDone();
                },
                onError: (error) =>
                  log.record(
                    'bad',
                    isStaleCase(error) ? STALE_CASE : `Confirm: ${describeActionError(error)}`,
                  ),
              },
            )
          }
        >
          Confirm
        </Button>
      </span>
    </CaseBlock>
  );
}

/** A sentence reports print, in full, for an approver who did not write it. */
function WordingLook({ line, log, onDone }: LookProps): ReactNode {
  const q = useQuery(disclosureLibraryQuery());
  const command = useDisclosureCommand();
  if (q.isPending) return <RowsSkeleton rows={3} label="Loading the wording" />;
  if (q.isLoadingError || q.data === undefined)
    return (
      <UnavailableState inline error={q.error} subject="This wording" testId="work-look-none" />
    );
  const versions = q.data.codes.find(({ code }) => code === line.facts.code)?.versions ?? [];
  const wording = versions.find(({ id }) => id === line.id);
  if (wording === undefined) return <Gone />;
  const held = approvalHeld(wording, versions);
  const subject = titleOf(line);
  return (
    <>
      <blockquote className="pb-work-text">{wording.text}</blockquote>
      <p className="pb-meta">
        {versionDays(wording)}. {scopeWords(wording.appliesTo)} {versionOrigin(wording)}.
      </p>
      {held === null ? null : <p className="pb-meta">{held}</p>}
      <span className="pb-command-buttons">
        <Button
          size="small"
          appearance="primary"
          disabledFocusable={held !== null || command.isPending}
          onClick={() =>
            command.mutate(
              { id: wording.id, rowVersion: wording.rowVersion, body: { command: 'approve' } },
              {
                onSuccess: (done) => {
                  log.record(
                    'good',
                    `${subject} was approved: it is in effect from ${formatDate(done.effectiveFrom)}.`,
                  );
                  onDone();
                },
                onError: (error) => log.record('bad', `Approve: ${describeDisclosureError(error)}`),
              },
            )
          }
        >
          Approve
        </Button>
      </span>
    </>
  );
}

/** A number about the firm, with how it was counted, until when it may be cited, and who proposed it. */
function StatisticLook({ line, log, onDone }: LookProps): ReactNode {
  const q = useQuery(statisticRegisterQuery(true));
  const command = useStatisticCommand();
  const [asking, setAsking] = useState(false);
  if (q.isPending) return <RowsSkeleton rows={3} label="Loading the statistic" />;
  if (q.isLoadingError || q.data === undefined)
    return (
      <UnavailableState inline error={q.error} subject="This statistic" testId="work-look-none" />
    );
  const statistic = q.data.statistics.find(({ id }) => id === line.id);
  if (statistic === undefined) return <Gone />;
  const subject = titleOf(line);
  const withdraws = line.step === 'withdraw_statistic';
  const issue = (body: Parameters<typeof command.mutate>[0]['body'], done: string): void =>
    command.mutate(
      { id: statistic.id, rowVersion: statistic.rowVersion, body },
      {
        onSuccess: () => {
          log.record('good', `${subject} was ${done}.`);
          onDone();
        },
        onError: (error) =>
          log.record(
            'bad',
            `${withdraws ? 'Withdraw' : 'Approve'}: ${describeStatisticError(error)}`,
          ),
      },
    );
  return (
    <>
      <p className="pb-work-figure">{statisticValue(statistic)}</p>
      <p className="pb-meta">{statisticFacts(statistic, q.data.asOf).join('. ')}.</p>
      <span className="pb-command-buttons">
        <Button
          size="small"
          appearance="primary"
          disabledFocusable={command.isPending}
          onClick={() => (withdraws ? setAsking(true) : issue({ command: 'approve' }, 'approved'))}
        >
          {withdraws ? 'Withdraw' : 'Approve'}
        </Button>
      </span>
      {asking ? (
        <ReasonDialog
          title="Withdraw"
          subject={subject}
          onCancel={() => setAsking(false)}
          onSubmit={(reason) => {
            issue({ command: 'withdraw', reason }, 'withdrawn');
            setAsking(false);
          }}
        />
      ) : null}
    </>
  );
}

/**
 * A task, or a client's question: done, with what came of it for whoever asks later, or changed.
 * Whoever may write tasks may finish one that was given to somebody else, and change it; whoever
 * may not finishes their own.
 */
function TaskLook({ line, roles, log, onDone }: LookProps): ReactNode {
  const command = useTaskCommand();
  const [note, setNote] = useState('');
  const [changing, setChanging] = useState(false);
  const change = useId();
  useNextPlace(changing ? 1 : 0, [change]);
  const question = line.kind === 'question';
  if (changing)
    return (
      <TaskForm
        task={{
          id: line.id,
          rowVersion: line.rowVersion ?? 0,
          title: line.facts.text ?? '',
          owner: line.with.person,
          dueDate: line.due,
        }}
        log={log}
        onDone={onDone}
        onCancel={() => setChanging(false)}
      />
    );
  const finish = (): void => {
    const said = note.trim();
    command.mutate(
      {
        id: line.id,
        rowVersion: line.rowVersion ?? 0,
        body: { command: 'done', ...(said === '' ? {} : { note: said }) },
      },
      {
        onSuccess: (done) => {
          log.record('good', `"${done.title}" is done ${resultSuffix()}`);
          onDone();
        },
        onError: (error) => log.record('bad', `Mark as done: ${describeTaskError(error)}`),
      },
    );
  };
  return (
    <form
      className="pb-work-form"
      onSubmit={(event) => {
        event.preventDefault();
        finish();
      }}
    >
      <FluentField
        label={question ? 'What was answered' : 'Note'}
        hint={
          question
            ? 'It stays on the page of the client. Nothing is sent from here.'
            : 'If there is something to say about it. It stays with the task.'
        }
      >
        <Textarea value={note} maxLength={2000} onChange={(_e, d) => setNote(d.value)} />
      </FluentField>
      <span className="pb-command-buttons">
        <Button
          size="small"
          appearance="primary"
          type="submit"
          disabledFocusable={command.isPending}
        >
          Mark as done
        </Button>
        {mayWriteTasks(roles) ? (
          <Button id={change} size="small" appearance="subtle" onClick={() => setChanging(true)}>
            Change
          </Button>
        ) : null}
      </span>
    </form>
  );
}

/** What a call, a meeting or a note asked for next: done, or dropped where the note is. */
function StepLook({ line, log, onDone }: LookProps): ReactNode {
  const command = useNextStepCommand();
  const subject = titleOf(line);
  return (
    <span className="pb-command-buttons">
      <Button
        size="small"
        appearance="primary"
        disabledFocusable={command.isPending}
        onClick={() =>
          command.mutate(
            { id: line.id, command: 'complete' },
            {
              onSuccess: () => {
                log.record('good', `"${subject}" is done ${resultSuffix()}`);
                onDone();
              },
              onError: (error) => log.record('bad', `Mark as done: ${describeActionError(error)}`),
            },
          )
        }
      >
        Mark as done
      </Button>
    </span>
  );
}

/** Somebody else took the step while the list was on screen. */
function Gone(): ReactNode {
  return <p className="pb-meta">This has been settled since the list was read. Load it again.</p>;
}

const LOOKS: Readonly<Record<LookKind, (props: LookProps) => ReactNode>> = {
  value: ValueLook,
  base_case: CaseLook,
  wording: WordingLook,
  statistic: StatisticLook,
  task: TaskLook,
  step: StepLook,
};

/** What a step is taken from, by what it is about (lookOf in list.ts). */
export function Look({ kind, ...props }: LookProps & { kind: LookKind }): ReactNode {
  const Shown = LOOKS[kind];
  return <Shown {...props} />;
}
