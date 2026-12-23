import { useEffect, useId, useState } from 'react';
import type { ReactNode } from 'react';
import {
  Button,
  Dialog,
  DialogActions,
  DialogBody,
  DialogContent,
  DialogSurface,
  DialogTitle,
  Dropdown,
  Field as FluentField,
  Input,
  Option,
} from '@fluentui/react-components';
import { dialogSurfaceMotion, useReducedMotion } from './motion.js';
import { Badge, Card, SectionHeader } from './ui.js';
import { commandLabel } from '../lib/states.js';
import type { CommandOption } from '../lib/states.js';
import { blockedTitle, isReason, MIN_REASON_LENGTH } from '../lib/workflow.js';
import type { ActionEntry } from '../lib/workflow.js';

/**
 * One small button per command the transition table lists from the record's state, under the
 * binding action rules (workflow.ts). `context` names the record so each button has a distinct
 * accessible name in a table of rows. With no command the cell stays blank to the eye and says
 * "No actions" to a screen reader. `primary` marks the one command the page leads with; a page
 * with a single group of commands may show why a command is blocked (`showBlockedReason`): the
 * reason sits under the button it explains, from that button's edge (blocked buttons side by side
 * with the same reason share one line), and each blocked button points to its own. A page that
 * says in full, elsewhere, why a command is blocked names that element (`reasonAt`): the button
 * points there and no reason is repeated under it. `label` words a
 * command more fully than its name ("Advance to IC"); `size` is medium for a page's own commands
 * in its header. `quiet` draws the commands that step back (send back, reopen) as subtle buttons,
 * so the one that moves the record on reads first.
 */
export function CommandButtons<S extends string, C extends string>({
  options,
  busy,
  context,
  notAllowedTitle,
  reasonAt,
  appearance = 'subtle',
  primary,
  quiet,
  showBlockedReason = false,
  label: labelFor,
  size = 'small',
  onIssue,
}: {
  options: readonly CommandOption<S, C>[];
  busy: boolean;
  context?: string | undefined;
  notAllowedTitle?: ((option: CommandOption<S, C>) => string | undefined) | undefined;
  /** The id of the element where the page itself says why a blocked command is blocked. */
  reasonAt?: ((option: CommandOption<S, C>) => string | undefined) | undefined;
  appearance?: 'subtle' | 'outline' | 'secondary';
  primary?: C | undefined;
  quiet?: readonly C[] | undefined;
  showBlockedReason?: boolean;
  label?: ((option: CommandOption<S, C>) => string) | undefined;
  size?: 'small' | 'medium';
  onIssue: (option: CommandOption<S, C>) => void;
}): ReactNode {
  const reasonId = useId();
  if (options.length === 0) return <span className="pb-visually-hidden">No actions</span>;
  const blocked = options.map((o) => blockedTitle(o, notAllowedTitle?.(o)));
  // Where the page says a blocked command's reason itself: nothing is repeated under its button.
  const elsewhere = options.map((o, i) => (blocked[i] === null ? undefined : reasonAt?.(o)));
  const reasons = showBlockedReason
    ? [...new Set(blocked.filter((b, i): b is string => b !== null && elsewhere[i] === undefined))]
    : [];
  const button = (o: CommandOption<S, C>, i: number): ReactNode => {
    const at = elsewhere[i];
    const why = blocked[i] ?? null;
    const label = labelFor?.(o) ?? commandLabel(o.command);
    return (
      <Button
        key={`${o.command}-${o.to}`}
        size={size}
        appearance={
          o.command === primary
            ? 'primary'
            : quiet?.includes(o.command) === true
              ? 'subtle'
              : appearance
        }
        disabled={why !== null || busy}
        {...(why === null ? {} : { title: why })}
        {...(at !== undefined
          ? { 'aria-describedby': at }
          : why !== null && reasons.includes(why)
            ? { 'aria-describedby': `${reasonId}-${reasons.indexOf(why)}` }
            : {})}
        {...(context === undefined ? {} : { 'aria-label': `${label}, ${context}` })}
        onClick={() => onIssue(o)}
      >
        {label}
      </Button>
    );
  };
  if (reasons.length === 0) {
    return <span className="pb-command-buttons">{options.map(button)}</span>;
  }
  // Runs of buttons side by side: a reason's first run of blocked buttons carries the reason under
  // it, from its first button's edge, so the words sit under the command they explain; every other
  // button stands alone (a later button blocked for the same reason points to the same line).
  const runs: { reason: number | null; buttons: ReactNode[] }[] = [];
  const shown = new Set<number>();
  options.forEach((o, i) => {
    const why = blocked[i] ?? null;
    const r = why === null || elsewhere[i] !== undefined ? -1 : reasons.indexOf(why);
    const last = runs[runs.length - 1];
    if (r >= 0 && last?.reason === r) last.buttons.push(button(o, i));
    else if (r >= 0 && !shown.has(r)) {
      shown.add(r);
      runs.push({ reason: r, buttons: [button(o, i)] });
    } else runs.push({ reason: null, buttons: [button(o, i)] });
  });
  return (
    <span className="pb-command-buttons pb-command-group">
      {runs.flatMap((run): ReactNode[] =>
        run.reason === null
          ? run.buttons
          : [
              <span key={`reason-${run.reason}`} className="pb-command-item">
                <span className="pb-command-run">{run.buttons}</span>
                <span className="pb-meta pb-command-reason" id={`${reasonId}-${run.reason}`}>
                  {reasons[run.reason]}
                </span>
              </span>,
            ],
      )}
    </span>
  );
}

/** A closed list a step takes a value from beside its reason: an override's value (decision 0031, S24). */
export interface ReasonChoice {
  /** The field's label, a noun: "Realization". */
  label: string;
  /** Each value of the list with its words, in the order offered. */
  options: readonly { value: string; text: string }[];
}

/**
 * Asks for the reason a send back or reopen needs before the command is sent (docs/18). A step
 * that also takes a value from a closed list (`choice`) asks for it first, from the list alone,
 * and sends it beside the reason.
 */
export function ReasonDialog({
  title,
  subject,
  choice,
  onCancel,
  onSubmit,
}: {
  title: string;
  subject: string;
  choice?: ReasonChoice | undefined;
  onCancel: () => void;
  onSubmit: (reason: string, chosen?: string) => void;
}): ReactNode {
  const [reason, setReason] = useState('');
  const [chosen, setChosen] = useState<string | null>(null);
  const [touched, setTouched] = useState(false);
  const unchosen = choice !== undefined && chosen === null;
  const valid = isReason(reason) && !unchosen;
  const motion = dialogSurfaceMotion(useReducedMotion());
  // It has no trigger of its own: once it has gone, and holds the focus inside itself no longer,
  // focus goes back to what it was opened from.
  const [opener] = useState(() => document.activeElement);
  useEffect(
    () => () => {
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
    },
    [opener],
  );
  return (
    <Dialog
      open
      surfaceMotion={motion}
      onOpenChange={(_e, d) => {
        if (!d.open) onCancel();
      }}
    >
      <DialogSurface className="pb-dialog" backdrop={{ className: 'pb-dialog-backdrop' }}>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!valid) setTouched(true);
            else if (chosen === null) onSubmit(reason.trim());
            else onSubmit(reason.trim(), chosen);
          }}
        >
          <DialogBody>
            <DialogTitle>{title}</DialogTitle>
            <DialogContent className="pb-dialog-content">
              <p className="pb-meta">{subject}</p>
              {choice === undefined ? null : (
                <FluentField
                  label={choice.label}
                  required
                  {...(touched && unchosen
                    ? {
                        validationState: 'error' as const,
                        validationMessage: 'Choose a value from the list.',
                      }
                    : {})}
                >
                  <Dropdown
                    placeholder="Choose a value"
                    value={choice.options.find((o) => o.value === chosen)?.text ?? ''}
                    selectedOptions={chosen === null ? [] : [chosen]}
                    onOptionSelect={(_e, d) => setChosen(d.optionValue ?? null)}
                  >
                    {choice.options.map((o) => (
                      <Option key={o.value} value={o.value}>
                        {o.text}
                      </Option>
                    ))}
                  </Dropdown>
                </FluentField>
              )}
              <FluentField
                label="Reason"
                required
                hint={`At least ${MIN_REASON_LENGTH} characters. A reason is required at this step.`}
                {...(touched && !valid
                  ? {
                      validationState: 'error' as const,
                      validationMessage: `Give a reason of at least ${MIN_REASON_LENGTH} characters.`,
                    }
                  : {})}
              >
                <Input
                  value={reason}
                  onChange={(_e, d) => setReason(d.value)}
                  onBlur={() => setTouched(true)}
                />
              </FluentField>
            </DialogContent>
            <DialogActions>
              <Button appearance="secondary" onClick={onCancel}>
                Cancel
              </Button>
              <Button appearance="primary" type="submit" disabled={!valid}>
                {title}
              </Button>
            </DialogActions>
          </DialogBody>
        </form>
      </DialogSurface>
    </Dialog>
  );
}

/**
 * The one status region of a page, or of a part of one that takes its own actions (its tasks, its
 * comments): the latest action result, good or refused (AdminFlags pattern).
 * With an `id` it can take focus from a script (never on the way through the page with Tab): a
 * page moves focus here when a command leaves the person no button to land on.
 */
export function ActionStatus({
  latest,
  testId,
  id,
}: {
  latest: ActionEntry | null;
  testId: string;
  id?: string;
}): ReactNode {
  return (
    <div
      role="status"
      className="pb-action-status"
      data-testid={testId}
      {...(id === undefined ? {} : { id, tabIndex: -1 })}
    >
      {latest === null ? null : (
        <p
          key={latest.id}
          className={
            latest.tone === 'good' ? 'pb-notice pb-notice-good' : 'pb-notice pb-notice-bad'
          }
        >
          {latest.text}
        </p>
      )}
    </div>
  );
}

/** Every result this page session, newest first; kept in page memory only. */
export function ActionLogCard({ entries }: { entries: readonly ActionEntry[] }): ReactNode {
  return (
    <Card testId="action-log">
      <SectionHeader aside={entries.length === 0 ? undefined : `${entries.length} this session`}>
        Actions this session
      </SectionHeader>
      {entries.length === 0 ? (
        <p className="pb-meta">No actions yet</p>
      ) : (
        <ul className="pb-action-log" aria-label="Actions this session">
          {entries.map((e) => (
            <li key={e.id}>
              <Badge tone={e.tone}>{e.tone === 'good' ? 'Done' : 'Refused'}</Badge>
              <span>{e.text}</span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
