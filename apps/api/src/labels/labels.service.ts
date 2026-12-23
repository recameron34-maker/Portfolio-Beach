import { Inject, Injectable } from '@nestjs/common';
import { and, eq, inArray } from 'drizzle-orm';
import type { AdapterSet, Principal } from '@pb/adapters';
import type {
  GivenByHand,
  LabelCommandBody,
  LabelProposalBody,
  LabelsOfFile,
  PaperKind,
  PapersByManager,
  PapersOfManager,
  RememberedLabel,
} from '@pb/contracts';
import { schema } from '@pb/db';
import type { Tx } from '@pb/db';
import { fieldsRemembered, labelWords } from '@pb/statements';
import type { RememberedLabel as Label } from '@pb/statements';
import { pageOfPlace } from '@pb/validation';
import { attempt, rememberedLabelMachine } from '@pb/workflows';
import type { RememberedLabelCommand, RememberedLabelState } from '@pb/workflows';
import type { BookFileInput, BookFileReader } from '../book/reader.js';
import { loadManagerOf } from '../book/remembered.js';
import type { ManagerOf } from '../book/remembered.js';
import { bookSettingsOf } from '../book/settings.js';
import type { BookDefinitions } from '../book/settings.js';
import { compareText } from '../common/order.js';
import { isUniqueViolationOn } from '../common/pg-errors.js';
import { ProblemError, workflowProblem } from '../common/problem.js';
import { requireFreshRow } from '../common/row-version.js';
import { ADAPTERS, BOOK_READER, DEFINITIONS } from '../common/tokens.js';
import { requireUuid } from '../common/validate.js';
import { DbService } from '../db/db.service.js';
import type { AuditWriter } from '../db/db.service.js';
import { DocumentsService } from '../documents/documents.service.js';
import { documentSettingsOf } from '../documents/settings.js';
import { answered } from './answer.js';
import { figuresOf, loadPaperRows } from './load.js';
import type { Manager, PaperRow } from './load.js';
import { PapersAgain, loadTrialPapers } from './trial.js';
import type { TrialOf, TrialOutcome, TrialPaper, TrialPapers } from './trial.js';
import { LABEL_REFUSALS, fieldOf, paperLabel, readsOtherwise } from './words.js';

const { rememberedLabel: table } = schema;
type Row = typeof table.$inferSelect;
const ENTITY = 'doc.remembered_label';

const refused = (message: string): ProblemError =>
  new ProblemError(422, 'workflow-precondition', message);
const notFound = (message: string): ProblemError => new ProblemError(404, 'not-found', message);

/** The names of a paper that say who manages it: without them no label of its manager is looked for. */
const SAYS_WHOSE: ReadonlySet<string> = new Set(['fund', 'sponsor', 'company']);

/**
 * What the papers of a manager call a figure (docs/18 section 29, decision 0041 D41). A person who
 * gave a figure by hand has its label remembered; it is tried on the papers of the manager that are
 * on record, waits for an approver, and is in use until somebody switches it off. A trial reads
 * papers, so it runs between two transactions: the first says what to read, the second writes only
 * if nothing moved meanwhile. An event names the manager, the kind of paper and the counts, and
 * never the words of a label: the trail is read outside the walls.
 */
@Injectable()
export class LabelsService {
  constructor(
    private readonly db: DbService,
    @Inject(ADAPTERS) private readonly adapters: AdapterSet,
    @Inject(DEFINITIONS) private readonly definitions: BookDefinitions,
    @Inject(BOOK_READER) private readonly reader: BookFileReader,
    private readonly documents: DocumentsService,
  ) {}

  /** The papers figures were taken from, by manager and kind, and every label. */
  async byManager(principal: Principal, requestId: string): Promise<PapersByManager> {
    return this.db.run(principal, requestId, async (tx, audit) => {
      const rows = await loadPaperRows(tx);
      const labels = await answered(tx, await tx.select().from(table));
      await audit({ action: 'label.read', entity: ENTITY });
      return { papers: countsOf(rows), labels: labels.sort(byState) };
    });
  }

  /**
   * What was given by hand of a file whose rows are on record and a label can be remembered for,
   * each with the one proposed for it.
   */
  async ofFile(principal: Principal, requestId: string, fileId: string): Promise<LabelsOfFile> {
    requireUuid(fileId, LABEL_REFUSALS.noFile);
    return this.db.run(principal, requestId, async (tx) => {
      const { intakeFile: f } = schema;
      const file = (await tx.select({ id: f.id }).from(f).where(eq(f.id, fileId)))[0];
      if (file === undefined) throw notFound(LABEL_REFUSALS.noFile);
      const rows = (await loadPaperRows(tx, { fileId })).flatMap((row) => {
        const able = fieldsRemembered(row.paperKind);
        const byHand = row.byHand.filter((field) => able.includes(field));
        return byHand.length === 0 ? [] : [{ ...row, byHand }];
      });
      const hash = rows[0]?.file.hash ?? null;
      const documentId = hash === null ? null : await this.documents.holding(tx, hash);
      const managers = [...new Set(rows.flatMap(({ manager }) => manager?.id ?? []))];
      const theirs =
        managers.length === 0
          ? []
          : await tx.select().from(table).where(inArray(table.sponsorId, managers));
      const labels = new Map((await answered(tx, theirs)).map((one) => [one.id, one]));
      const items = rows.flatMap((row) =>
        row.byHand.map((field): GivenByHand => {
          const own = labelFor(theirs, row, field, documentId);
          return {
            rowId: row.id,
            field: fieldOf(row.paperKind, field),
            manager: row.manager,
            remembered: own === undefined ? null : (labels.get(own.id) ?? null),
          };
        }),
      );
      return { items, kept: documentId !== null };
    });
  }

  /** "Read it here next time": the label beside a figure, tried and proposed. */
  async propose(
    principal: Principal,
    requestId: string,
    fileId: string,
    { rowId, field }: LabelProposalBody,
  ): Promise<RememberedLabel> {
    requireUuid(fileId, LABEL_REFUSALS.noFile);
    const { row, manager, papers, managerOf } = await this.db.run(
      principal,
      requestId,
      async (tx) => {
        this.step(principal, NEW, 'propose');
        const given = (await loadPaperRows(tx, { fileId })).find(({ id }) => id === rowId);
        if (given === undefined) throw notFound(LABEL_REFUSALS.noRow);
        if (!given.byHand.includes(field)) throw refused(LABEL_REFUSALS.notByHand);
        if (given.manager === null) throw refused(LABEL_REFUSALS.noManager);
        const about = { managerId: given.manager.id, paperKind: given.paperKind, seenIn: fileId };
        return {
          ...{ row: given, manager: given.manager },
          papers: await this.papersFor(tx, about),
          managerOf: await loadManagerOf(tx),
        };
      },
    );
    const seenOn = papers.papers.find(({ file }) => file.id === fileId);
    if (seenOn === undefined) throw refused(LABEL_REFUSALS.notKept);
    const again = this.again(papers);
    const label = await labelBeside(again, seenOn, { row, manager, field, managerOf });
    const outcome = await again.attempt(label, this.adapters.clock.now());
    if (outcome.wrong.length > 0)
      throw refused(readsOtherwise(label, outcome.wrong, 'is not remembered'));
    const state = this.step(principal, NEW, 'propose', { outcome });
    return this.write(principal, requestId, { label: label.label, manager }, async (tx, audit) => {
      const [written] = await tx
        .insert(table)
        .values({
          ...{ sponsorId: manager.id, paperKind: label.paperKind, label: label.label },
          ...{ labelWords: labelWords(label.label), readsAs: label.readsAs, field, state },
          documentId: seenOn.documentId,
          page: pageOfPlace(row.approved.cells[field] ?? ''),
          trial: outcome.trial,
          proposedBy: principal.userId,
          proposedAt: new Date(this.adapters.clock.now()),
        })
        .returning();
      if (written === undefined) throw new Error('the insert of a label returned no row');
      const details = detailsOf(written, outcome);
      await audit({ action: 'label.propose', entity: ENTITY, entityId: written.id, details });
      return written;
    });
  }

  /**
   * approve and switch_on put a label in use once it was tried again: papers were approved since it
   * was proposed. turn_down and switch_off take it out of the way at once.
   */
  async command(
    principal: Principal,
    requestId: string,
    id: string,
    { command, reason }: LabelCommandBody,
    ifMatch: readonly number[] | undefined,
  ): Promise<RememberedLabel> {
    requireUuid(id, LABEL_REFUSALS.notFound);
    const comesIntoUse = command === 'approve' || command === 'switch_on';
    // What refuses it whatever a trial says is asked first, so that nobody waits for one in vain.
    const { target, papers, manager } = await this.db.run(principal, requestId, async (tx) => {
      const found = await mustFind(tx, id);
      requireFreshRow(ifMatch, found.rowVersion, 'label');
      this.step(principal, found, command, { reason });
      const about = { managerId: found.sponsorId, paperKind: found.paperKind };
      return {
        target: found,
        manager: theOne(await answered(tx, [found])).manager,
        papers: comesIntoUse ? await this.papersFor(tx, about) : null,
      };
    });
    const label: Label = {
      ...{ paperKind: target.paperKind, label: target.label, readsAs: target.readsAs },
    };
    const outcome =
      papers === null
        ? undefined
        : await this.again(papers).attempt(label, this.adapters.clock.now());
    if (outcome !== undefined && outcome.wrong.length > 0)
      throw refused(readsOtherwise(label, outcome.wrong, 'cannot be put in use'));
    const state = this.step(principal, target, command, { reason, outcome });
    return this.write(principal, requestId, { label: label.label, manager }, async (tx, audit) => {
      const [written] = await tx
        .update(table)
        .set({
          ...{ state, decidedBy: principal.userId, decisionReason: reason ?? null },
          decidedAt: new Date(this.adapters.clock.now()),
          ...(outcome === undefined ? {} : { trial: outcome.trial }),
        })
        .where(and(eq(table.id, id), eq(table.rowVersion, target.rowVersion)))
        .returning();
      if (written === undefined)
        throw new ProblemError(409, 'workflow-transition', LABEL_REFUSALS.raced);
      await audit({
        ...{ action: `label.${command}`, entity: ENTITY, entityId: id },
        ...(reason === undefined ? {} : { reason }),
        details: {
          ...detailsOf(written, outcome),
          state: { before: target.state, after: state },
        },
      });
      return written;
    });
  }

  /** Writes a label with its event, and answers it. Two live labels of the same words are one too many. */
  private async write(
    principal: Principal,
    requestId: string,
    { label, manager }: { label: string; manager: Manager },
    fn: (tx: Tx, audit: AuditWriter) => Promise<Row>,
  ): Promise<RememberedLabel> {
    try {
      return await this.db.run(principal, requestId, async (tx, audit) =>
        theOne(await answered(tx, [await fn(tx, audit)])),
      );
    } catch (error) {
      if (!isUniqueViolationOn(error, 'remembered_label_live_key')) throw error;
      throw new ProblemError(409, 'conflict', LABEL_REFUSALS.live(label, manager.name));
    }
  }

  /** Moves a label by its table. Before a trial, only what refuses it whatever the trial says is asked. */
  private step(
    principal: Principal,
    { state, proposedBy }: { state: RememberedLabelState; proposedBy: string | null },
    command: RememberedLabelCommand,
    { reason, outcome }: { reason?: string | undefined; outcome?: TrialOutcome | undefined } = {},
  ): Exclude<RememberedLabelState, 'none'> {
    const moved = attempt(rememberedLabelMachine, state, command, {
      actorId: principal.userId,
      actorRoles: principal.roles,
      record: {
        readsWrong: (outcome?.wrong.length ?? 0) > 0,
        people: proposedBy === null ? [] : [proposedBy],
      },
      ...(reason === undefined ? {} : { reason }),
    });
    if (!moved.ok) throw workflowProblem(moved);
    if (moved.to === 'none') throw new Error('no command takes a label off the record');
    return moved.to;
  }

  private papersFor(tx: Tx, about: TrialOf): Promise<TrialPapers> {
    return loadTrialPapers(tx, about, documentSettingsOf(this.definitions).labelTrials);
  }

  private again(papers: TrialPapers): PapersAgain {
    const { currency, maxRows } = bookSettingsOf(this.definitions);
    const { maxPdfBytes, maxPages } = documentSettingsOf(this.definitions);
    const limits: BookFileInput['limits'] = { maxRows, maxPdfBytes, maxPages };
    return new PapersAgain(this.adapters.documents, this.reader, papers, {
      bookCurrency: currency,
      limits,
    });
  }
}

/** A label that is not on record yet. */
const NEW = { state: 'none', proposedBy: null } as const;

async function mustFind(tx: Tx, id: string): Promise<Row> {
  const found = (await tx.select().from(table).where(eq(table.id, id)))[0];
  if (found === undefined) throw notFound(LABEL_REFUSALS.notFound);
  return found;
}

function theOne(labels: readonly RememberedLabel[]): RememberedLabel {
  const [one] = labels;
  if (one === undefined) throw new Error('the label is not there to its own writer');
  return one;
}

/** What the trail keeps of a step: the kind of paper and the counts, never the words of the label. */
function detailsOf(
  { paperKind, field }: Pick<Row, 'paperKind' | 'field'>,
  outcome: TrialOutcome | undefined,
): Record<string, unknown> {
  const about = { paper: paperLabel(paperKind), field };
  if (outcome === undefined) return about;
  const { tried, right, same, silent, more, unread, beyond } = outcome.trial;
  return { ...about, trial: { tried, right, same, silent, more: more.length, unread, beyond } };
}

/** The label of a figure on the paper it was given on, or the sentence that says why there is none. */
async function labelBeside(
  again: PapersAgain,
  seenOn: TrialPaper,
  given: { row: PaperRow; manager: Manager; field: string; managerOf: ManagerOf },
): Promise<Label> {
  const { row, manager, field, managerOf } = given;
  const paper = await again.open(seenOn);
  if (paper === null) throw refused(LABEL_REFUSALS.gone);
  const found = paper.labelOf(row.approved, field);
  if (found === null) throw refused(LABEL_REFUSALS.readAlready);
  if ('why' in found) throw refused(found.why);
  if (found.label.length > LONGEST) throw refused(LABEL_REFUSALS.tooLong);
  // The name that says whose paper it is cannot itself be looked for among the labels of its manager.
  const names = SAYS_WHOSE.has(field) ? again.namesOn(seenOn) : null;
  if (names !== null && managerOf(names) !== manager.id) throw refused(LABEL_REFUSALS.noOtherName);
  return found;
}
/** As long as a label may be (migration 0104). */
const LONGEST = 200;

/** The label that stands for a figure of a row: the one seen on this paper, or one of the manager that waits. */
function labelFor(
  labels: readonly Row[],
  { manager, paperKind }: PaperRow,
  field: string,
  documentId: string | null,
): Row | undefined {
  const theirs = labels
    .filter(
      (one) => one.sponsorId === manager?.id && one.paperKind === paperKind && one.field === field,
    )
    .toSorted((a, b) => b.proposedAt.getTime() - a.proposedAt.getTime());
  return (
    theirs.find((one) => one.documentId === documentId && documentId !== null) ??
    theirs.find(({ state }) => state === 'proposed')
  );
}

/* ---- The list by manager ---- */

function countsOf(rows: readonly PaperRow[]): PapersOfManager[] {
  interface Count {
    manager: Manager;
    paperKind: PaperKind;
    files: Set<string>;
    figures: number;
    fields: Map<string, number>;
  }
  const counts = new Map<string, Count>();
  for (const row of rows) {
    const { manager, paperKind, file, byHand } = row;
    if (manager === null) continue;
    const key = `${manager.id} ${paperKind}`;
    const count = counts.get(key) ?? {
      ...{ manager, paperKind, files: new Set<string>(), figures: 0 },
      fields: new Map<string, number>(),
    };
    counts.set(key, count);
    count.files.add(file.hash ?? file.id);
    count.figures += figuresOf(row).length;
    for (const field of byHand) count.fields.set(field, (count.fields.get(field) ?? 0) + 1);
  }
  return [...counts.values()]
    .map(({ manager, paperKind, files, figures, fields }) => ({
      ...{ manager, paperKind, paper: paperLabel(paperKind), papers: files.size, figures },
      byHand: [...fields.values()].reduce((sum, times) => sum + times, 0),
      fields: [...fields]
        .map(([key, times]) => ({ ...fieldOf(paperKind, key), times }))
        .toSorted((a, b) => b.times - a.times || compareText(a.label, b.label)),
    }))
    .toSorted(
      (a, b) =>
        b.byHand - a.byHand ||
        compareText(a.manager.name, b.manager.name) ||
        compareText(a.paper, b.paper),
    );
}

const RANK: Readonly<Record<RememberedLabel['state'], number>> = { proposed: 0, in_use: 1, off: 2 };
const byState = (a: RememberedLabel, b: RememberedLabel): number =>
  RANK[a.state] - RANK[b.state] ||
  compareText(a.manager.name, b.manager.name) ||
  compareText(a.paper, b.paper) ||
  compareText(a.label, b.label) ||
  compareText(a.id, b.id);
