import type { Principal } from '@pb/adapters';
import type { DiligenceTemplates, IntakeFile, UnderwritingRevenueBounds } from '@pb/contracts';
import type { Tx } from '@pb/db';
import type { SettlementRule } from '@pb/workflows';
import { forTheTrail } from '../audit/records.js';
import type { Change, NamedKind } from '../audit/records.js';
import { ProblemError } from '../common/problem.js';
import { systemStep } from '../common/system-step.js';
import type { AuditEntry, AuditWriter } from '../db/db.service.js';
import type { SuggestionDerivationService } from '../suggestions/derivation.service.js';
import { locatorOf } from './staged.js';
import { FIGURE_KINDS } from './model.js';
import { pageOf } from './paper.js';
import type {
  DraftRow,
  Entity,
  FactWrite,
  Facts,
  Party,
  PartyKind,
  PlannedRow,
  Text,
} from './model.js';

/*
 * One approval as one unit of work (decision 0041, D6). The rows of a file name the same records
 * over and over, so what they say is gathered first and each record is written once: by the first
 * approved row that says it, in the order a new book is filled. Every record touched has an audit
 * event with the values before and after and the file, the sheet and the row it came from.
 */

export interface ApprovedRow extends PlannedRow {
  /** Its row in stg.intake_row. */
  stagedId: string;
}

export interface Approval {
  tx: Tx;
  audit: AuditWriter;
  /** The person who approves. */
  principal: Principal;
  /** `documentId` is the document that keeps it, whoever may open that; null for a form and most workbooks. */
  file: Pick<IntakeFile, 'id' | 'source' | 'fileName'> & { documentId: Text };
  /** What the person said, or the file the rows came from. */
  reason: string;
  /** What the person said, when they said anything: a figure that is locked is changed for a reason. */
  given: Text;
  at: Date;
  currency: string;
  today: string;
  /** The revenue a plan may hold, as the page of an investment takes it. */
  revenueBounds: UnderwritingRevenueBounds;
  clientIds: readonly string[];
  suggestions: SuggestionDerivationService;
  settlement: SettlementRule;
  templates: DiligenceTemplates;
  rows: readonly ApprovedRow[];
}

type EntityOf<K extends Entity['kind']> = K extends PartyKind
  ? Party
  : Extract<Entity, { kind: K }>;
export interface NewRecord<E> {
  entity: E;
  /** The row that opens it. */
  row: ApprovedRow;
}
/** A fact that changes, and the row that brings it. */
export interface NewFact {
  write: FactWrite;
  row: ApprovedRow;
}

export class Work {
  /** Each new record with the row that opens it, what it depends on first. */
  readonly opened = new Map<Entity, ApprovedRow>();
  /** Each record on file that changes: the facts, and the row that brings each. */
  readonly changed = new Map<Entity, NewFact[]>();
  readonly events: AuditEntry[] = [];
  /** The figure a row became, when it is about one: a flow, a value, a statement. */
  readonly figures = new Map<ApprovedRow, string>();
  /** The row that wrote each record last, by the record's id. */
  readonly writtenBy = new Map<string, ApprovedRow>();

  constructor(readonly approval: Approval) {
    for (const row of approval.rows) {
      for (const entity of row.opens) this.open(entity, row);
      for (const write of row.writes)
        if (write.what === 'fact' && write.entity.onRecord) this.change(write, row);
    }
  }

  private open(entity: Entity, row: ApprovedRow): void {
    if (entity.onRecord || this.opened.has(entity)) return;
    for (const first of dependsOn(entity)) this.open(first, row);
    this.opened.set(entity, row);
  }

  private change(write: FactWrite, row: ApprovedRow): void {
    const facts = this.changed.get(write.entity) ?? [];
    if (facts.some((f) => f.write.field === write.field)) return;
    facts.push({ write, row });
    this.changed.set(write.entity, facts);
  }

  /** The new records of one kind, in the order they are opened. */
  newOf<K extends Entity['kind']>(kind: K): NewRecord<EntityOf<K>>[] {
    const out: NewRecord<EntityOf<K>>[] = [];
    for (const [entity, row] of this.opened)
      if (entity.kind === kind) out.push({ entity: entity as EntityOf<K>, row });
    return out;
  }

  /** The records of one kind on file that change, with the facts that do. */
  changesOf<K extends Entity['kind']>(kind: K): { entity: EntityOf<K>; facts: NewFact[] }[] {
    const out: { entity: EntityOf<K>; facts: NewFact[] }[] = [];
    for (const [entity, facts] of this.changed)
      if (entity.kind === kind) out.push({ entity: entity as EntityOf<K>, facts });
    return out;
  }

  /** The record a row became, kept on the staged row (stg.intake_row.target_id). */
  targetOf(row: ApprovedRow): string | null {
    const about = FIGURE_KINDS.has(row.kind) ? null : row.subject;
    return this.figures.get(row) ?? row.figure ?? about?.id ?? null;
  }

  /** Where a figure came from, for an audit event (CLAUDE.md rule 6). */
  source(row: ApprovedRow): Record<string, unknown> {
    return {
      intakeFileId: this.approval.file.id,
      intakeRowId: row.stagedId,
      fileName: this.approval.file.fileName,
      sheet: row.sheet,
      row: row.row,
    };
  }

  /** The document, the page and the row a figure came from, as the lineage columns of a table keep them. */
  lineage(row: DraftRow): {
    sourceDocumentId: Text;
    sourcePage: number | null;
    sourceLocator: string;
  } {
    const { id, documentId } = this.approval.file;
    return {
      sourceDocumentId: documentId,
      sourcePage: documentId === null ? null : pageOf(row.kind, row.cells),
      sourceLocator: locatorOf(id, row.no),
    };
  }

  event(
    action: string,
    entity: NamedKind,
    entityId: string,
    row: ApprovedRow,
    details: Record<string, unknown>,
    reason = this.approval.reason,
  ): void {
    this.writtenBy.set(entityId, row);
    this.events.push({
      action,
      entity,
      entityId,
      reason,
      details: { ...details, ...this.source(row) },
    });
  }

  /**
   * One event for each row that brings facts of the record, with each fact before and after. What
   * was written with them and stands in no row is told with the last of them.
   */
  changeEvents(
    action: string,
    entity: NamedKind,
    id: string,
    facts: readonly NewFact[],
    along: Readonly<Record<string, Change>> = {},
  ): void {
    const byRow = new Map<ApprovedRow, Record<string, Change>>();
    for (const { write, row } of facts) {
      const details = byRow.get(row) ?? {};
      details[write.field] = { before: write.before, after: write.after };
      byRow.set(row, details);
    }
    const last = facts.at(-1)?.row;
    for (const [row, details] of byRow) {
      const told = row === last ? { ...details, ...along } : details;
      this.event(action, entity, id, row, forTheTrail(entity, told));
    }
  }

  /** For what is written by a part of the app that has its own events: they join the others, with the reason. */
  readonly audit: AuditWriter = (entry) => {
    for (const event of 'action' in entry ? [entry] : entry)
      this.events.push({ reason: this.approval.reason, ...event });
    return Promise.resolve();
  };

  /** Runs the promotion's writes as the system, on the person's command and stamped with them. */
  asSystem<T>(fn: () => Promise<T>, clientIds: readonly string[] = []): Promise<T> {
    const { tx, principal, clientIds: read } = this.approval;
    return systemStep(tx, principal, fn, { clientIds: [...new Set([...read, ...clientIds])] });
  }
}

/** What has to be on record before a record that points at it. */
function dependsOn(entity: Entity): Entity[] {
  const named = (...parties: (Entity | null)[]): Entity[] => parties.filter((p) => p !== null);
  switch (entity.kind) {
    case 'fund':
      return named(entity.sponsor);
    case 'investment':
      return named(entity.vehicle, entity.company, entity.fund, entity.sponsor);
    case 'commitment':
      return named(entity.vehicle, entity.fund, entity.client);
    case 'client_commitment':
      return [entity.client, entity.vehicle];
    case 'fund_holding':
      return [entity.fund, entity.company];
    case 'base_case':
      return [entity.position];
    case 'contact':
      return [entity.sponsor];
    case 'client_record':
      return named(entity.client);
    case 'deal':
      return named(entity.sponsor, entity.fund, entity.previousFund);
    case 'security_class':
      return [entity.position];
    case 'vehicle':
    case 'sponsor':
    case 'company':
    case 'client':
    case 'restricted_name':
      return [];
  }
}

/** Every value a new record starts with, as an audit event keeps a value that was not there before. */
export const asNew = (facts: Readonly<Facts>): Record<string, { before: null; after: string }> => {
  const out: Record<string, { before: null; after: string }> = {};
  for (const [field, value] of Object.entries(facts))
    if (value !== null) out[field] = { before: null, after: value };
  return out;
};

/** A record that was there a moment ago and is not written now: the whole approval stops. */
export const notWritten = (what: string): ProblemError =>
  new ProblemError(409, 'conflict', `${what} was changed by someone else. Open the file again.`);
