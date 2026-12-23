import { useEffect, useId, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import {
  Button,
  Dialog,
  DialogActions,
  DialogBody,
  DialogContent,
  DialogSurface,
  DialogTitle,
} from '@fluentui/react-components';
import type { UnderwritingWaitingCase } from '@pb/contracts';
import { privateMode } from '../../app/env.js';
import { meQuery } from '../../app/queries.js';
import { TablesOf } from '../../components/DownloadTable.js';
import { dialogSurfaceMotion, useReducedMotion } from '../../components/motion.js';
import { UnavailableState } from '../../components/UnavailableState.js';
import { TableWrap } from '../../components/TableWrap.js';
import {
  Card,
  KeyValueTable,
  NumCell,
  SectionHeader,
  SimulatedBadge,
} from '../../components/ui.js';
import { ActionStatus } from '../../components/WorkflowActions.js';
import { formatDate, formatMoic, formatMultiple, formatPct } from '../../lib/format.js';
import { useNarrowScreen } from '../../lib/media.js';
import { tableFile } from '../../lib/table-file.js';
import { resultSuffix, useActionLog } from '../../lib/workflow.js';
import { PlanTable, SourceValue } from '../deal/CaseParts.js';
import { useConfirmCases, waitingCasesQuery } from '../deal/underwriting-api.js';
import { planGapNote } from '../deal/underwriting-form.js';
import { byLine, ownNote } from '../deal/underwriting.js';
import {
  confirmAllLabel,
  confirmedWords,
  heldLines,
  HELD_WORDS,
  leftOutWords,
  notConfirmed,
  planLabel,
  plansLabel,
  SECOND_LOOK,
  WAITING_FILE,
  WAITING_TITLE,
  whatItIs,
} from './waiting.js';

const STATUS_ID = 'waiting-cases-status';

/** What the row has no room for: the plan by date, where the figures are from, and why the case was made again. */
function CaseDetail({ waiting }: { waiting: UnderwritingWaitingCase }): ReactNode {
  const { companyName, investmentNumber, case: draft } = waiting;
  const gap = planGapNote(draft.form, draft);
  const note = ownNote(draft);
  return (
    <div className="pb-monitoring-case">
      <TablesOf id={draft.investmentId} name={`${investmentNumber} ${companyName}`}>
        <PlanTable version={draft} label={`Plan of ${companyName}`} />
      </TablesOf>
      {gap === null ? null : <p className="pb-meta">{gap}</p>}
      <KeyValueTable
        label={`Source of the case of ${companyName}`}
        columns={1}
        rows={[
          ...(draft.form === 'credit'
            ? [
                { label: 'Underwritten yield', value: formatPct(draft.underwrittenYield, 2) },
                { label: 'Annual loss rate', value: formatPct(draft.annualLossRate, 2) },
              ]
            : []),
          { label: 'Source', value: <SourceValue source={draft.source} /> },
          ...(note === null ? [] : [{ label: 'Note', value: note }]),
          ...(draft.revisionReason === null
            ? []
            : [{ label: 'Why it was made again', value: draft.revisionReason }]),
        ]}
      />
    </div>
  );
}

function CaseRows({
  waiting,
  isOpen,
  mayConfirm,
  isNarrow,
  busy,
  onToggle,
  onConfirm,
}: {
  waiting: UnderwritingWaitingCase;
  isOpen: boolean;
  /** Whether the reader confirms base cases at all: for anyone else there is no column of buttons. */
  mayConfirm: boolean;
  /** On a phone the end of a row is out of sight, so what confirms it stands under its name. */
  isNarrow: boolean;
  busy: boolean;
  onToggle: () => void;
  onConfirm: () => void;
}): ReactNode {
  const detailId = useId();
  const { companyName, investmentNumber, vehicleName, held, case: draft } = waiting;
  const what = whatItIs(draft);
  const plan = planLabel(draft.points.length);
  const act = !mayConfirm ? null : held === null ? (
    <Button
      size="small"
      aria-label={`Confirm, ${companyName}`}
      disabledFocusable={busy}
      onClick={onConfirm}
    >
      Confirm
    </Button>
  ) : (
    <span className="pb-meta">{HELD_WORDS[held]}</span>
  );
  return (
    <>
      <tr className={isOpen ? 'pb-monitoring-opened' : undefined}>
        <td className="pb-monitoring-company">
          <Link to="/portfolio/$id/performance" params={{ id: draft.investmentId }}>
            {companyName}
          </Link>{' '}
          <span className="pb-key">{investmentNumber}</span>
          <span className="pb-cell-sub">{vehicleName}</span>
          {isNarrow && act !== null ? <div className="pb-monitoring-act">{act}</div> : null}
        </td>
        <td className="pb-nowrap">
          {formatDate(draft.caseDate)}
          {what === null ? null : <span className="pb-cell-sub">{what}</span>}
        </td>
        <td className="pb-nowrap">{formatDate(draft.plannedExitDate)}</td>
        <NumCell>{formatMultiple(draft.exitMultiple)}</NumCell>
        <NumCell>{formatMoic(draft.grossMoic)}</NumCell>
        <NumCell>{formatPct(draft.grossIrr)}</NumCell>
        <td className="pb-nowrap">
          <Button
            size="small"
            appearance="subtle"
            className="pb-monitoring-plan"
            aria-expanded={isOpen}
            aria-controls={detailId}
            aria-label={`${plan}, ${companyName}`}
            onClick={onToggle}
          >
            {plan}
          </Button>
        </td>
        <td>{byLine(draft.enteredBy, draft.enteredAt)}</td>
        {isNarrow || act === null ? null : <td className="pb-nowrap">{act}</td>}
      </tr>
      <tr id={detailId} hidden={!isOpen}>
        <td colSpan={isNarrow || act === null ? 8 : 9}>
          {isOpen ? <CaseDetail waiting={waiting} /> : null}
        </td>
      </tr>
    </>
  );
}

/** Asks once before many are confirmed, and says which of the list are not among them. */
function ConfirmAllDialog({
  label,
  leftOut,
  onCancel,
  onConfirm,
}: {
  label: string;
  leftOut: string | null;
  onCancel: () => void;
  onConfirm: () => void;
}): ReactNode {
  const motion = dialogSurfaceMotion(useReducedMotion());
  return (
    <Dialog
      open
      surfaceMotion={motion}
      onOpenChange={(_e, d) => {
        if (!d.open) onCancel();
      }}
    >
      <DialogSurface className="pb-dialog" backdrop={{ className: 'pb-dialog-backdrop' }}>
        <DialogBody>
          <DialogTitle>{label}</DialogTitle>
          <DialogContent className="pb-dialog-content">
            <p>
              You say that the figures of each are those of its source. Every one is recorded under
              your name, and its investment is compared with it from then on.
            </p>
            {leftOut === null ? null : <p className="pb-meta">{leftOut}</p>}
          </DialogContent>
          <DialogActions>
            <Button appearance="secondary" onClick={onCancel}>
              Cancel
            </Button>
            <Button appearance="primary" onClick={onConfirm}>
              {label}
            </Button>
          </DialogActions>
        </DialogBody>
      </DialogSurface>
    </Dialog>
  );
}

/**
 * The base cases that wait for a second person (docs/04 M9, docs/18 section 13, SEC-5.6): each
 * with its figures, its plan and its source, confirmed one by one or all at once. A file brings
 * in thirty of them, and opening thirty pages is no way to confirm them. The list is open for
 * whoever may confirm one; for anyone else it is a line that says they wait. What was shown is
 * what is confirmed: the API takes all of them or none.
 */
export function WaitingCases(): ReactNode {
  const me = useQuery(meQuery);
  const waiting = useQuery(waitingCasesQuery());
  const confirm = useConfirmCases();
  const log = useActionLog();
  const isNarrow = useNarrowScreen();
  const [picked, setPicked] = useState<boolean | null>(null);
  const [opened, setOpened] = useState<ReadonlySet<string>>(new Set());
  const [asking, setAsking] = useState(false);
  // The dialog has no trigger of its own: when it is left, focus goes back to what opened it.
  const askButton = useRef<HTMLButtonElement | null>(null);
  const isLeft = useRef(false);
  useEffect(() => {
    if (asking || !isLeft.current) return;
    isLeft.current = false;
    askButton.current?.focus();
  }, [asking]);
  // Confirming takes away the button that was used, so focus goes to what came of it.
  const { latest } = log;
  useEffect(() => {
    if (latest !== null) document.getElementById(STATUS_ID)?.focus();
  }, [latest]);

  if (waiting.data === undefined)
    return waiting.isError ? (
      <Card testId="waiting-cases">
        <SectionHeader>{WAITING_TITLE}</SectionHeader>
        <UnavailableState inline error={waiting.error} subject="The base cases that wait" />
      </Card>
    ) : null;
  const { items } = waiting.data;
  const status = <ActionStatus latest={latest} testId="waiting-cases-status" id={STATUS_ID} />;
  if (items.length === 0)
    return latest === null ? null : (
      <Card testId="waiting-cases">
        <SectionHeader>{WAITING_TITLE}</SectionHeader>
        {status}
        <p className="pb-meta">No base case waits.</p>
      </Card>
    );

  const mine = items.filter(({ held }) => held === null);
  const mayConfirm = items.some(({ held }) => held !== 'role');
  const isShown = picked ?? mine.length > 0;
  const allLabel = confirmAllLabel(mine.length, items.length);
  const isAllOpen = items.every(({ case: { id } }) => opened.has(id));
  const isOwner = privateMode && (me.data?.roles.includes('platform_admin') ?? false);
  const toggle = (id: string): void => {
    const next = new Set(opened);
    if (!next.delete(id)) next.add(id);
    setOpened(next);
  };
  const run = (cases: readonly UnderwritingWaitingCase[]): void => {
    // What is left afterwards stays in sight, with what keeps it there.
    setPicked(true);
    confirm.mutate(
      cases.map(({ case: { id, rowVersion } }) => ({ id, rowVersion })),
      {
        onSuccess: () => log.record('good', `${confirmedWords(cases)} ${resultSuffix()}`),
        onError: (error) => log.record('bad', notConfirmed(error)),
      },
    );
  };
  return (
    <Card testId="waiting-cases">
      <SectionHeader aside={`${items.length} waiting`}>{WAITING_TITLE}</SectionHeader>
      {status}
      <p className="pb-meta">
        An investment is compared with its plan once a second person has confirmed its base case.
      </p>
      <div className="pb-actions pb-monitoring-waiting">
        {isShown && mine.length > 1 ? (
          <Button
            // Fluent's Button infers its ref element from a slot union: a typed callback.
            ref={(el: HTMLButtonElement | null) => {
              askButton.current = el;
            }}
            appearance="primary"
            disabledFocusable={confirm.isPending}
            onClick={() => setAsking(true)}
          >
            {allLabel}
          </Button>
        ) : null}
        {isShown ? (
          <Button
            appearance="subtle"
            onClick={() => setOpened(isAllOpen ? new Set() : new Set(items.map((i) => i.case.id)))}
          >
            {plansLabel(isAllOpen, items.length)}
          </Button>
        ) : null}
        <Button appearance="subtle" aria-expanded={isShown} onClick={() => setPicked(!isShown)}>
          {isShown ? 'Hide the list' : 'Show the list'}
        </Button>
        {mayConfirm ? <SimulatedBadge /> : null}
      </div>
      {isShown ? (
        <TableWrap
          label={WAITING_TITLE}
          file={tableFile('cases_waiting', WAITING_FILE, items)}
          tall
        >
          <table className="pb-table" aria-label={WAITING_TITLE}>
            <thead>
              <tr>
                <th>Company</th>
                <th>Case date</th>
                <th>Planned exit</th>
                <th className="num">Exit multiple</th>
                <th className="num">Gross MOIC</th>
                <th className="num">Gross IRR</th>
                <th>Plan</th>
                <th>Entered by</th>
                {mayConfirm && !isNarrow ? (
                  <th>
                    <span className="pb-visually-hidden">Confirm</span>
                  </th>
                ) : null}
              </tr>
            </thead>
            <tbody>
              {items.map((one) => (
                <CaseRows
                  key={one.case.id}
                  waiting={one}
                  isOpen={opened.has(one.case.id)}
                  mayConfirm={mayConfirm}
                  isNarrow={isNarrow}
                  busy={confirm.isPending}
                  onToggle={() => toggle(one.case.id)}
                  onConfirm={() => run([one])}
                />
              ))}
            </tbody>
          </table>
        </TableWrap>
      ) : null}
      {heldLines(items).map((line) => (
        <p key={line} className="pb-note">
          {line}
        </p>
      ))}
      {isOwner && items.some(({ held }) => held === 'own_figures') ? (
        <p className="pb-note">{SECOND_LOOK}</p>
      ) : null}
      {asking ? (
        <ConfirmAllDialog
          label={allLabel}
          leftOut={leftOutWords(items.length - mine.length)}
          onCancel={() => {
            isLeft.current = true;
            setAsking(false);
          }}
          onConfirm={() => {
            setAsking(false);
            run(mine);
          }}
        />
      ) : null}
    </Card>
  );
}
