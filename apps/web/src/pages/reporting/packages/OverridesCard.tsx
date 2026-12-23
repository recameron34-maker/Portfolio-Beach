import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type { ReportPackageDetail } from '@pb/contracts';
import { reportOverrideMachine } from '@pb/workflows';
import type { ReportOverrideCommand } from '@pb/workflows';
import { CommandButtons, ReasonDialog } from '../../../components/WorkflowActions.js';
import { TableWrap } from '../../../components/TableWrap.js';
import { Card, EmptyLine, SectionHeader } from '../../../components/ui.js';
import { tableFile } from '../../../lib/table-file.js';
import type { FileColumn } from '../../../lib/table-file.js';
import { plural } from '../../../lib/format.js';
import { commandOptions } from '../../../lib/states.js';
import { resultSuffix } from '../../../lib/workflow.js';
import type { ActionLog } from '../../../lib/workflow.js';
import { describeOverrideError, usePackageOverride } from './api.js';
import type { OverrideMove } from './api.js';
import {
  FILE_REFUSAL_WORDS,
  mayOverride,
  OVERRIDE_COMMAND_WORDS,
  overrideDialogSubject,
  overrideResultWords,
  overrideRows,
  overridesWaiting,
  OVERRIDES_BEFORE_BOXES,
  OVERRIDES_FIRST,
  OVERRIDES_IN_FORCE,
  OVERRIDES_NEXT,
  OVERRIDES_NONE,
  OVERRIDES_NOTE,
  OVERRIDES_WAITING,
  OVERRIDES_WHEN,
  positionWords,
  REALIZATION_CHOICES,
  takesOverrides,
} from './packages.js';
import type { OverrideRow, PositionNames } from './packages.js';

/** A refusal of the files that leaves a package with no deck, so with no box to override. */
const NO_BOXES = ['net_basis', 'template_missing', 'content_before_files'] as const;

/**
 * The box a row's position shows: its words and where they came from, or the placeholder with its
 * reason under it. A text column, so at phone width it never folds to a word a line.
 */
function BoxCell({ row }: { row: OverrideRow }): ReactNode {
  if (row.box.why !== undefined)
    return (
      <td className="is-missing pb-col-text">
        <span aria-hidden="true">{row.box.text}</span>
        <span className="pb-cell-sub"> {row.box.why}</span>
      </td>
    );
  return (
    <td className="pb-col-text">
      {row.box.text}
      {row.from === null ? null : <span className="pb-meta">, {row.from}</span>}
    </td>
  );
}

function BoxesTable({
  label,
  rows,
  names,
  actions,
}: {
  label: string;
  rows: readonly OverrideRow[];
  names: PositionNames;
  /** The buttons of a row, for a reader who may set and withdraw; none for anyone else. */
  actions?: ((row: OverrideRow) => ReactNode) | undefined;
}): ReactNode {
  const columns: readonly FileColumn<OverrideRow>[] = [
    ['Position', 'text', (row) => row.ref],
    ['Company', 'text', (row) => names.get(row.ref)],
    ['In the files', 'text', (row) => (row.box.why === undefined ? row.box.text : null)],
    ['Written by', 'text', (row) => row.from],
    ['Override in force', 'text', (row) => row.live?.value ?? 'None'],
    ['Set by', 'text', (row) => row.live?.by],
    ['Reason', 'text', (row) => row.live?.reason],
  ];
  return (
    <TableWrap label={label} file={tableFile('package.overrides', columns, rows)}>
      <table
        className={actions === undefined ? 'pb-table' : 'pb-table pb-pkg-boxes'}
        aria-label={label}
      >
        <thead>
          <tr>
            <th>Position</th>
            <th>In the files</th>
            <th>Override in force</th>
            <th>Set by</th>
            <th>Reason</th>
            {actions === undefined ? null : <th className="pb-col-fit">Actions</th>}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const name = names.get(row.ref);
            return (
              <tr key={row.elementId}>
                <th scope="row" className="pb-col-text">
                  <span className="pb-key pb-nowrap">{row.ref}</span>
                  {name === undefined ? null : ` ${name}`}
                </th>
                <BoxCell row={row} />
                <td className="pb-nowrap">
                  {row.live?.value ?? 'None'}
                  {row.next ? (
                    <span className="pb-meta">, from the next generation</span>
                  ) : row.live !== null && !row.shown ? (
                    <span className="pb-meta">, not in the files</span>
                  ) : null}
                </td>
                <td className="pb-col-text">{row.live?.by}</td>
                <td className="pb-pkg-detail">{row.live?.reason}</td>
                {actions === undefined ? null : <td>{actions(row)}</td>}
              </tr>
            );
          })}
        </tbody>
      </table>
    </TableWrap>
  );
}

/**
 * The realization boxes of a package and their overrides (decision 0031, S24). While the
 * package is Draft or QA failed: each position of its latest content with the box that
 * generation wrote and the override in force, who set it, when and why; investor relations of
 * the client override a box with a value of its closed list and a reason, or withdraw an
 * override with a reason, in the reason dialog, and the card says that a change shows from the
 * next generation (decision 3). In any other state it lists the overrides in force on it, read
 * only, each marked when no file shows it. The reasons show to every reader of the package, never
 * in a file (decision 5).
 */
export function OverridesCard({
  detail,
  names,
  me,
  statusId,
  log,
}: {
  detail: ReportPackageDetail;
  names: PositionNames;
  /** The signed-in reader, once known: investor relations entitled to the client set and withdraw. */
  me: { roles: readonly string[]; clientIds: readonly string[] } | undefined;
  /** The page's result line: where focus goes once a change has answered. */
  statusId: string;
  log: ActionLog;
}): ReactNode {
  const write = usePackageOverride();
  const [asking, setAsking] = useState<{ row: OverrideRow; command: ReportOverrideCommand } | null>(
    null,
  );
  // The button that opened a dialog takes focus back when the dialog is cancelled.
  const opener = useRef<HTMLElement | null>(null);
  const returning = useRef(false);
  useEffect(() => {
    if (asking !== null || !returning.current) return;
    returning.current = false;
    opener.current?.focus();
  }, [asking]);
  const canOverride = mayOverride(me, detail.client.id);
  const editable = takesOverrides(detail.state);
  const rows = overrideRows(detail);
  const inForce = rows.filter((row) => row.live !== null);
  const refused = NO_BOXES.find((refusal) => refusal === detail.fileRefusal);
  const boxed = detail.content?.lines.some((line) => line.realization !== undefined) ?? false;

  const send = (row: OverrideRow, move: OverrideMove): void => {
    const label = `${OVERRIDE_COMMAND_WORDS[move.command]}, ${positionWords(row.ref, names)}`;
    write.mutate(
      { id: detail.id, rowVersion: detail.rowVersion, elementId: row.elementId, move },
      {
        onSuccess: () =>
          log.record('good', `${overrideResultWords(row.ref, move, names)} ${resultSuffix()}`),
        onError: (error) =>
          log.record('bad', `${label}: ${describeOverrideError(error, move.command)}`),
        // The row's button changes with the answer: focus goes to the result line.
        onSettled: () => document.getElementById(statusId)?.focus(),
      },
    );
  };

  const body = ((): ReactNode => {
    if (detail.content === null)
      return <EmptyLine title="Not generated yet" detail={OVERRIDES_FIRST} />;
    if (refused !== undefined)
      return <EmptyLine title="No realization boxes" detail={FILE_REFUSAL_WORDS[refused]} />;
    if (!editable)
      return inForce.length === 0 ? (
        <EmptyLine title="No overrides" detail={boxed ? OVERRIDES_NONE : OVERRIDES_WHEN} />
      ) : (
        <>
          <p className="pb-meta pb-pkg-note">{OVERRIDES_IN_FORCE}</p>
          <BoxesTable label="Overrides in force" rows={inForce} names={names} />
        </>
      );
    if (!boxed)
      return <EmptyLine title="No realization boxes yet" detail={OVERRIDES_BEFORE_BOXES} />;
    return (
      <>
        <p className="pb-meta pb-pkg-note">{OVERRIDES_NOTE}</p>
        <p className="pb-meta pb-pkg-note" data-testid="package-overrides-next">
          {overridesWaiting(detail) ? `${OVERRIDES_NEXT} ${OVERRIDES_WAITING}` : OVERRIDES_NEXT}
        </p>
        <BoxesTable
          label="Realization boxes"
          rows={rows}
          names={names}
          actions={
            canOverride
              ? (row) => (
                  <CommandButtons
                    options={commandOptions(
                      reportOverrideMachine,
                      row.live === null ? 'NotSet' : 'Set',
                      me?.roles ?? [],
                    )}
                    busy={write.isPending}
                    appearance="secondary"
                    context={positionWords(row.ref, names)}
                    label={(option) => OVERRIDE_COMMAND_WORDS[option.command]}
                    onIssue={(option) => {
                      opener.current =
                        document.activeElement instanceof HTMLElement
                          ? document.activeElement
                          : null;
                      setAsking({ row, command: option.command });
                    }}
                  />
                )
              : undefined
          }
        />
      </>
    );
  })();

  return (
    <Card testId="package-overrides">
      <SectionHeader
        aside={inForce.length === 0 ? undefined : `${plural(inForce.length, 'override')} in force`}
      >
        Overrides
      </SectionHeader>
      {body}
      {asking === null ? null : (
        <ReasonDialog
          title={OVERRIDE_COMMAND_WORDS[asking.command]}
          subject={overrideDialogSubject(asking.row, asking.command, names)}
          {...(asking.command === 'set'
            ? { choice: { label: 'Realization', options: REALIZATION_CHOICES } }
            : {})}
          onCancel={() => {
            returning.current = true;
            setAsking(null);
          }}
          onSubmit={(reason, chosen) => {
            setAsking(null);
            // The dialog asks for the value of a setting before it sends: there is always one.
            if (asking.command === 'withdraw') send(asking.row, { command: 'withdraw', reason });
            else if (chosen !== undefined)
              send(asking.row, { command: 'set', value: chosen, reason });
          }}
        />
      )}
    </Card>
  );
}
