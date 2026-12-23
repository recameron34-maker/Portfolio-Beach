import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import {
  Button,
  Dialog,
  DialogActions,
  DialogBody,
  DialogContent,
  DialogSurface,
  DialogTitle,
  Field as FluentField,
  Textarea,
} from '@fluentui/react-components';
import type {
  QaFindingRow,
  ReportPackageCommandBody,
  ReportPackageDetail,
  ReportPackageState,
} from '@pb/contracts';
import type { ReportingPackageCommand } from '@pb/workflows';
import { CommandButtons, ReasonDialog } from '../../../components/WorkflowActions.js';
import { SimulatedBadge } from '../../../components/ui.js';
import { commandLabel } from '../../../lib/states.js';
import type { CommandOption } from '../../../lib/states.js';
import { resultSuffix } from '../../../lib/workflow.js';
import type { ActionLog } from '../../../lib/workflow.js';
import { ApiError } from '../../../api/client.js';
import { describePackageError, usePackageCommand } from './api.js';
import {
  commandResultWords,
  explanationProblem,
  openFailures,
  overrideSubject,
  personCommands,
  positionWords,
  regenerateBody,
  sendBackSubject,
  tieOutWords,
  unexplainedTieOuts,
} from './packages.js';
import type { HeldStep, PositionNames } from './packages.js';
import { dialogSurfaceMotion, useReducedMotion } from '../../../components/motion.js';

type PackageOption = CommandOption<ReportPackageState, ReportingPackageCommand>;

/**
 * The commands that step back: never where focus lands after a move. They are drawn as the other
 * commands are, bordered, since a quiet one beside them read as a label.
 */
const STEPS_BACK: readonly ReportingPackageCommand[] = ['sendBack'];

/**
 * Asks, before a regeneration, why a begin NAV differs from the last released package: one
 * optional box for each position whose tie-out failed with no explanation on record, beside
 * the two figures the check compared. A box left empty sends nothing for its position (the
 * record is to be fixed instead); one that is filled in is checked against the contract before
 * anything is sent. An explanation stays on the package, and the dialog says so first.
 */
function ExplanationsDialog({
  gaps,
  content,
  names,
  onCancel,
  onSubmit,
}: {
  /** The failed tie-out findings, one per position. */
  gaps: readonly QaFindingRow[];
  /** What was compared: it names the currency of this package, and of the last one released. */
  content: ReportPackageDetail['content'];
  names: PositionNames;
  onCancel: () => void;
  onSubmit: (body: ReportPackageCommandBody) => void;
}): ReactNode {
  const [drafts, setDrafts] = useState<Readonly<Record<string, string>>>({});
  const [touched, setTouched] = useState(false);
  const body = regenerateBody(drafts);
  const motion = dialogSurfaceMotion(useReducedMotion());
  return (
    <Dialog
      surfaceMotion={motion}
      open
      onOpenChange={(_e, d) => {
        if (!d.open) onCancel();
      }}
    >
      <DialogSurface className="pb-dialog" backdrop={{ className: 'pb-dialog-backdrop' }}>
        <form
          // The dialog says what a box needs in its own words.
          noValidate
          data-testid="package-explanations-form"
          onSubmit={(e) => {
            e.preventDefault();
            setTouched(true);
            if (body !== null) onSubmit(body);
          }}
        >
          <DialogBody>
            <DialogTitle>Regenerate</DialogTitle>
            <DialogContent className="pb-dialog-content">
              <p className="pb-meta">
                {gaps.length === 1
                  ? 'The begin NAV of 1 position does'
                  : `The begin NAVs of ${gaps.length} positions do`}{' '}
                not tie to the last released package. Explain a difference that is expected; leave a
                field empty where the record is to be fixed instead. An explanation stays on the
                package and cannot be removed.
              </p>
              {gaps.map((gap) => {
                // Read as an own key only: a position number is data, never a property name.
                const text = Object.hasOwn(drafts, gap.entityRef)
                  ? (drafts[gap.entityRef] ?? '')
                  : '';
                const problem = touched ? explanationProblem(text) : null;
                return (
                  <FluentField
                    key={gap.entityRef}
                    label={positionWords(gap.entityRef, names)}
                    hint={`${tieOutWords(gap, content)} Optional, 3 to 500 characters.`}
                    {...(problem === null
                      ? {}
                      : { validationState: 'error' as const, validationMessage: problem })}
                  >
                    <Textarea
                      value={text}
                      resize="vertical"
                      onChange={(_e, d) =>
                        setDrafts((prev) => ({ ...prev, [gap.entityRef]: d.value }))
                      }
                      onBlur={() => setTouched(true)}
                    />
                  </FluentField>
                );
              })}
            </DialogContent>
            <DialogActions>
              <Button appearance="secondary" onClick={onCancel}>
                Cancel
              </Button>
              <Button appearance="primary" type="submit" disabled={touched && body === null}>
                Regenerate
              </Button>
            </DialogActions>
          </DialogBody>
        </form>
      </DialogSurface>
    </Dialog>
  );
}

/**
 * The commands of the release gate (docs/18 section 5): one button for each step a person may
 * take from the package's state, live for the roles the transition table names and disabled,
 * with the role it needs, for everyone else. Every command carries the row version of the
 * package as the page shows it, so one that somebody moved meanwhile is refused instead of
 * being moved twice. What the API alone can judge is left to it and its refusal is shown: an
 * approver is offered Approve whoever prepared the package (SEC-5.6). An override asks for its
 * reason first; a regeneration asks for explanations only when a tie-out failed unexplained. The
 * send back (decision 0031, D18) is shown only to whoever may take it, after the step that moves
 * the package on and drawn quiet, and asks for its reason in the same dialog as an override.
 * The one precondition the page judges is the one it holds the whole answer to: a step held back
 * while an override is newer than the latest generation (`held`, heldStep) is disabled, and its
 * button points to the page's notice of it, which says the sentence of the refusal.
 *
 * Keyboard focus follows the package. A command that moves it replaces the button that sent it,
 * so focus goes to the first command the person may take from the new state (a step back is not
 * one to land on), or to the page's result line (`statusId`) when there is none; a dialog that
 * is cancelled gives focus back to the button that opened it. Focus never falls to the document.
 */
export function PackageActions({
  detail,
  roles,
  names,
  held = null,
  statusId,
  onLog,
}: {
  detail: ReportPackageDetail;
  /** The roles of the signed-in person; none while they are not known. */
  roles: readonly string[];
  names: PositionNames;
  /** The step not offered to this person, with the id of the notice that says why; null with none. */
  held?: (HeldStep & { id: string }) | null;
  /** The id of the page's result line: where focus goes when no command is left to land on. */
  statusId: string;
  onLog: ActionLog;
}): ReactNode {
  const command = usePackageCommand();
  const [overriding, setOverriding] = useState(false);
  const [explaining, setExplaining] = useState(false);
  const [sendingBack, setSendingBack] = useState(false);
  const options = personCommands(detail.state, roles).map((option) =>
    option.command === held?.command ? { ...option, allowed: false } : option,
  );
  const gaps = unexplainedTieOuts(detail);

  const group = useRef<HTMLDivElement | null>(null);
  // Where the package stood when a command was sent from here: once it stands elsewhere, the
  // buttons are the new state's and focus moves to them. Null when no command is being followed.
  const sentFrom = useRef<{ state: ReportPackageState; rowVersion: number } | null>(null);
  const { state, rowVersion } = detail;
  const busy = command.isPending;
  useEffect(() => {
    const from = sentFrom.current;
    if (from === null || busy) return;
    if (from.state === state && from.rowVersion === rowVersion) return;
    sentFrom.current = null;
    const back = new Set(STEPS_BACK.map(commandLabel));
    const next = [
      ...(group.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? []),
    ].find((button) => !back.has(button.textContent ?? ''));
    (next ?? document.getElementById(statusId))?.focus();
  }, [state, rowVersion, busy, statusId]);
  // The command whose dialog was closed without sending: its button takes focus back once the
  // dialog has left the page (a dialog opened from here has no trigger of its own to return to).
  const reopen = useRef<ReportingPackageCommand | null>(null);
  const dialogOpen = overriding || explaining || sendingBack;
  useEffect(() => {
    const back = reopen.current;
    if (dialogOpen || back === null) return;
    reopen.current = null;
    const label = commandLabel(back);
    [...(group.current?.querySelectorAll('button') ?? [])]
      .find((button) => button.textContent === label)
      ?.focus();
  }, [dialogOpen]);

  if (options.length === 0) return null;

  const send = (body: ReportPackageCommandBody): void => {
    sentFrom.current = { state: detail.state, rowVersion: detail.rowVersion };
    command.mutate(
      { id: detail.id, rowVersion: detail.rowVersion, body },
      {
        onSuccess: (answer) =>
          onLog.record('good', `${commandResultWords(body.command, answer)} ${resultSuffix()}`),
        onError: (error) => {
          // A refusal changes nothing and the button is still there, unless somebody moved the
          // package first: then the page reads it again and focus follows it to where it stands.
          if (!(error instanceof ApiError && error.status === 412)) sentFrom.current = null;
          onLog.record('bad', `${commandLabel(body.command)}: ${describePackageError(error)}`);
        },
      },
    );
  };
  const issue = (option: PackageOption): void => {
    switch (option.command) {
      case 'overrideQa':
        setOverriding(true);
        return;
      case 'regenerate':
        if (gaps.length > 0) setExplaining(true);
        else send({ command: 'regenerate' });
        return;
      case 'sendBack':
        setSendingBack(true);
        return;
      case 'generate':
      case 'submit':
      case 'approve':
      case 'release':
        send({ command: option.command });
        return;
      // The outcome of the checks is the system's to state: personCommands never offers it.
      case 'qaPass':
      case 'qaFail':
        return;
    }
  };
  return (
    <>
      <div className="pb-pkg-actions" data-testid="package-actions" ref={group}>
        <CommandButtons
          options={options}
          busy={command.isPending}
          appearance="secondary"
          showBlockedReason
          notAllowedTitle={(option) => (option.command === held?.command ? held.words : undefined)}
          reasonAt={(option) => (option.command === held?.command ? held.id : undefined)}
          onIssue={issue}
        />
        <SimulatedBadge />
      </div>
      {overriding ? (
        <ReasonDialog
          title="Override QA"
          subject={overrideSubject(openFailures(detail.findings))}
          onCancel={() => {
            reopen.current = 'overrideQa';
            setOverriding(false);
          }}
          onSubmit={(reason) => {
            send({ command: 'overrideQa', reason });
            setOverriding(false);
          }}
        />
      ) : null}
      {sendingBack ? (
        <ReasonDialog
          title={commandLabel('sendBack')}
          subject={sendBackSubject(detail.state)}
          onCancel={() => {
            reopen.current = 'sendBack';
            setSendingBack(false);
          }}
          onSubmit={(reason) => {
            send({ command: 'sendBack', reason });
            setSendingBack(false);
          }}
        />
      ) : null}
      {explaining ? (
        <ExplanationsDialog
          gaps={gaps}
          content={detail.content}
          names={names}
          onCancel={() => {
            reopen.current = 'regenerate';
            setExplaining(false);
          }}
          onSubmit={(body) => {
            send(body);
            setExplaining(false);
          }}
        />
      ) : null}
    </>
  );
}
