import type { Principal } from '@pb/adapters';
import { mayRecordKind } from '@pb/contracts';
import type { BookLink, BookNameChoice, DiligenceTemplates } from '@pb/contracts';
import { SYSTEM_USER_ID } from '@pb/db';
import type { Tx } from '@pb/db';
import { attempt, stagingMachine } from '@pb/workflows';
import type { SettlementRule } from '@pb/workflows';
import { isUniqueViolation } from '../common/pg-errors.js';
import { ProblemError, workflowProblem } from '../common/problem.js';
import type { AuditWriter } from '../db/db.service.js';
import type { SuggestionDerivationService } from '../suggestions/derivation.service.js';
import { compareRows } from './compare.js';
import type { Against } from './compare.js';
import { changesLocked } from './finish.js';
import type { Planned } from './finish.js';
import type { PlannedRow } from './model.js';
import { inFillOrder } from './plan.js';
import type { RowInput } from './plan.js';
import type { StagedBookRow } from './staged.js';
import { writeApproved } from './write.js';
import type { Approval, ApprovedRow } from './work.js';

/*
 * The approval of staged rows. The record is read again and every row of the file that still
 * waits is compared with it once more, so a row finds what another row of the file opened or an
 * earlier approval wrote. A row is written only when it would still do what the person was shown;
 * the check is the same for one row from a form and for a file of thousands.
 */

export interface ApproveInput {
  principal: Principal;
  file: Approval['file'];
  /** Every row of the file, the ones the person may not read included. */
  every: readonly StagedBookRow[];
  /** The rows the person approves. */
  taking: readonly StagedBookRow[];
  /** What the approval is recorded with: what the person said, else where the rows came from. */
  reason: string;
  /** What the person said. */
  given: string | null;
  at: Date;
  against: Against;
  suggestions: SuggestionDerivationService;
  /** Which payment on record answers a capital notice. */
  settlement: SettlementRule;
  /** The tasks a deal at Diligence starts with. */
  templates: DiligenceTemplates;
  /** The comparison, when it was made a moment ago in the same transaction. */
  planned?: Planned;
}

/** The record moved since the rows were read: nothing is written and the rows are compared again. */
export class ComparedAgain extends ProblemError {
  constructor(row: StagedBookRow) {
    super(
      422,
      'workflow-precondition',
      `${where(row)}: the record has changed since the file was read, so nothing was written. The rows now show what adding them would change. Look at them once more, then approve.`,
    );
  }
}

const where = (row: StagedBookRow): string => `Row ${row.payload.row} of ${row.payload.sheet}`;

/** A staged row as the plan takes it again: what was read of it, and nothing of what was worked out then. */
export const inputOf = (row: StagedBookRow): RowInput => ({
  no: row.no,
  sheet: row.payload.sheet,
  row: row.payload.row,
  kind: row.payload.kind,
  recordId: row.payload.recordId,
  given: new Set(row.payload.given),
  unsaid: row.payload.unsaid,
  values: row.payload.values,
  cells: row.payload.cells,
  words: row.payload.words,
  findings: row.payload.read,
  done: row.status === 'promoted',
});

/** Rows that count beside the ones approved: a rejected row says nothing any more. */
export const stillSpeaks = (row: StagedBookRow): boolean => row.status !== 'rejected';

export const choicesOf = (rows: readonly StagedBookRow[]): BookNameChoice[] => {
  const all = new Map<string, BookNameChoice>();
  for (const row of rows)
    for (const choice of row.payload.names) all.set(`${choice.party}|${choice.name}`, choice);
  return [...all.values()];
};

/** Writes the rows approved, and answers how the file stood when they were. */
export async function approveRows(
  tx: Tx,
  audit: AuditWriter,
  input: ApproveInput,
): Promise<Planned> {
  const { principal, every, taking, against } = input;
  const approver = principal.roles.includes('approver');
  for (const status of new Set(taking.map((row) => row.status))) {
    const approved = attempt(stagingMachine, status, 'approve', {
      actorId: principal.userId,
      actorRoles: principal.roles,
      record: {},
    });
    if (!approved.ok) throw workflowProblem(approved);
    const promoted = attempt(stagingMachine, approved.to, 'promote', {
      actorId: SYSTEM_USER_ID,
      actorRoles: ['service'],
      record: {},
    });
    if (!promoted.ok) throw workflowProblem(promoted);
  }
  const rows = every.filter(stillSpeaks);
  const planned =
    input.planned ??
    (await compareRows(tx, {
      rows: rows.map(inputOf),
      names: choicesOf(rows),
      ...against,
      taking: new Set(taking.map((row) => row.no)),
    }));
  const now = new Map(planned.rows.map((row) => [row.no, row]));
  const notTheirs = taking.find((row) => !mayRecordKind(row.payload.kind, principal.roles));
  if (notTheirs !== undefined)
    throw new ProblemError(
      403,
      'forbidden',
      input.file.source === 'entry'
        ? 'The deal team records a base case, and you are not on it.'
        : `${where(notTheirs)} records a base case. The deal team does that.`,
    );
  const approvedRows = taking.map((shown): ApprovedRow => {
    const row = now.get(shown.no);
    if (row === undefined) throw new ComparedAgain(shown);
    holdAgainst(shown, row);
    if (changesLocked(row)) mayChangeLocked(shown, approver, input.given);
    else if (row.needsApprover && !approver)
      throw new ProblemError(403, 'forbidden', `${where(shown)} is for an approver to add.`);
    return Object.assign(row, { stagedId: shown.id });
  });
  try {
    await writeApproved({
      tx,
      audit,
      principal,
      file: input.file,
      reason: input.reason,
      given: input.given,
      at: input.at,
      currency: against.currency,
      today: against.today,
      revenueBounds: against.revenueBounds,
      clientIds: against.sees.clientIds,
      suggestions: input.suggestions,
      settlement: input.settlement,
      templates: input.templates,
      // As they are written, not as the file has them: a record is opened by the row that is about it.
      rows: inFillOrder(approvedRows),
    });
    return planned;
  } catch (error) {
    if (!isUniqueViolation(error)) throw error;
    throw new ProblemError(
      409,
      'conflict',
      'Someone else added the same record a moment ago, so nothing was written. Open the file again.',
    );
  }
}

/** What a row says when, by what is on record, its figure would count beside the same money or not at all. */
const WHAT_COUNTS: ReadonlySet<string> = new Set([
  'same_money',
  'taken_out',
  'left_out_of_sheet',
  'other_account',
  'also_held',
  'after_it_ended',
  'before_it_began',
]);

/** A row does now what it was shown to do, or less; anything else is shown again first. */
function holdAgainst(shown: StagedBookRow, now: PlannedRow): void {
  const error = now.findings.find((f) => f.severity === 'error');
  if (error !== undefined)
    throw new ProblemError(
      422,
      'workflow-precondition',
      `${where(shown)} cannot be added: ${error.message}`,
    );
  if (now.needsApprover && !shown.payload.needsApprover) throw new ComparedAgain(shown);
  if (now.effect === 'new' && shown.payload.effect !== 'new') throw new ComparedAgain(shown);
  if (!staysWhereShown(shown, now)) throw new ComparedAgain(shown);
  // Read in another currency than the person saw, as when the vehicle's was changed since.
  if ((now.values.currency ?? null) !== (shown.payload.values.currency ?? null))
    throw new ComparedAgain(shown);
  const told = new Set(shown.findings.map((f) => f.message));
  if (now.findings.some((f) => WHAT_COUNTS.has(f.code) && !told.has(f.message)))
    throw new ComparedAgain(shown);
  for (const change of now.changes) {
    if (change.derived === true) continue;
    const seen = shown.changes.some(
      (c) =>
        c.field === change.field &&
        c.label === change.label &&
        c.before === change.before &&
        c.after === change.after,
    );
    const fillsGap = change.before === null && shown.payload.effect !== 'unchanged';
    if (!seen && !fillsGap) throw new ComparedAgain(shown);
  }
}

/**
 * A row goes to the investment or the fund account the person was shown, and to no other: a number
 * given to another investment, an exit, or a commitment added since may lead the same words
 * elsewhere. One that was not on record then is known by the name the row was shown under.
 */
function staysWhereShown(shown: StagedBookRow, now: PlannedRow): boolean {
  if (now.kind === 'quarter' && now.holders.length > 1) return everyVehicleShown(shown, now);
  const before = heldBy(shown.payload.links);
  if (before.length === 0) return now.title === shown.payload.title;
  const after = heldBy(now.links);
  return after.length > 0 && after.every((id) => before.includes(id));
}

/** The investments and fund accounts on record that a row is linked to. */
const heldBy = (links: readonly BookLink[]): string[] =>
  links.flatMap(({ party, recordId }) =>
    (party === 'investment' || party === 'commitment') && recordId !== null ? [recordId] : [],
  );

/** A company quarter goes to every vehicle that holds it: to none the person was not shown. */
function everyVehicleShown(shown: StagedBookRow, now: PlannedRow): boolean {
  const names = new Set(
    shown.payload.links.flatMap((link) =>
      link.party === 'vehicle' ? [link.recordName ?? link.name] : [],
    ),
  );
  return now.holders.every((holder) => names.has(holder.vehicle.name));
}

/**
 * A figure that is locked is changed by an approver, who says why (docs/18 section 1). So is what
 * an investment is measured from (docs/18 section 2).
 */
function mayChangeLocked(row: StagedBookRow, approver: boolean, reason: string | null): void {
  const [what, whose] =
    row.payload.kind === 'quarter'
      ? ['the quarter an investment is measured from', 'the figures at entry change']
      : ['a value that is locked', 'the locked value changes'];
  if (!approver)
    throw new ProblemError(
      403,
      'forbidden',
      `${where(row)} changes ${what}. An approver does that, with a reason.`,
    );
  if (reason === null)
    throw new ProblemError(
      422,
      'workflow-precondition',
      `${where(row)} changes ${what}. Say why it changes.`,
      [{ path: 'reason', message: `Say why ${whose}.` }],
    );
}
