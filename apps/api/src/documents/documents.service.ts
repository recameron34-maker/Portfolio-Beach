import { Inject, Injectable } from '@nestjs/common';
import { and, asc, eq, isNull, lt, ne, or, sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import type { AdapterSet, DocumentRef, Principal } from '@pb/adapters';
import {
  AiError,
  buildInput,
  classifierOutputSchema,
  parseDocumentFileName,
  promptRef,
  redactPages,
} from '@pb/ai';
import type { ClassifierOutput, DocumentFileName } from '@pb/ai';
import { D } from '@pb/calc';
import type { Decimal } from '@pb/calc';
import {
  DOCUMENT_FILES,
  documentFileEnding,
  UNKNOWN_MEDIA_TYPE,
  UPLOADS_FOLDER,
} from '@pb/contracts';
import type {
  BookKeepAs,
  DocumentAddBody,
  DocumentAddResult,
  DocumentCommandBody,
  DocumentDetail,
  DocumentFacts,
  DocumentIndexResult,
  DocumentPage,
  DocumentPages,
  documentListQuery,
  pageQuery,
} from '@pb/contracts';
import { SYSTEM_USER_ID, asSystemActor, schema } from '@pb/db';
import type { Tx } from '@pb/db';
import type { PdfDocument } from '@pb/pdf';
import { EXPECTED_DOC_TYPES, statementHold } from '@pb/validation';
import { attempt, documentClassificationMachine } from '@pb/workflows';
import type { DocumentCommand, DocumentState } from '@pb/workflows';
import type { z } from 'zod';
import type { KeptFile } from '../common/attachment.js';
import { AT_ID_CURSOR, decodeAtIdCursor, encodeCursor } from '../common/cursor.js';
import type { Logger } from '../common/logging.js';
import { ProblemError, workflowProblem } from '../common/problem.js';
import { systemStep } from '../common/system-step.js';
import { ADAPTERS, DEFINITIONS, LOGGER } from '../common/tokens.js';
import { requireUuid } from '../common/validate.js';
import { holdsWords } from '../common/text-search.js';
import { DbService } from '../db/db.service.js';
import type { AuditEntry, AuditWriter } from '../db/db.service.js';
import { FlagsService } from '../flags/flags.service.js';
import { EXCEPTION_SEVERITY } from '../intake/stage.js';
import { loadDealOf } from '../pipeline/deal-positions.js';
import { matchExpectedDocument } from './expected.service.js';
import { UNLINKED, documentDirectory, linkDocument } from './link.js';
import type { DocumentDirectory, DocumentLinks, RecordLinks } from './link.js';
import { firstWordsOf } from './office.js';
import {
  excerptOf,
  isPdfError,
  readDocument,
  readStoredDocument,
  storeProblem,
  storedBytes,
  storedDocumentProblem,
  stripExtension,
  titleOf,
} from './read.js';
import { receivedFile, whyNotKept } from './receive.js';
import type { ReceivedFile } from './receive.js';
import {
  INBOX,
  NOT_FOUND,
  SOURCE_SYSTEM,
  d,
  latestRunsFor,
  loadDetail,
  loadDocuments,
  reviewStatusOf,
  toSummary,
} from './rows.js';
import { classifierThresholdOf, documentSettingsOf } from './settings.js';
import { aboutOf, nameable } from './suggest.js';
import type { DocumentDefinitions } from '@pb/contracts';

/*
 * The document hub (docs/04 M3, docs/18 section 6, decision 0012). The index scans the store's
 * inbox: an item already indexed under its path and hash is unchanged, an item whose bytes are
 * already indexed under another path is a Duplicate linked to the original, and a new item is
 * read with @pb/pdf and inserted as Received with the links its file name resolves (the
 * investment by exact company name, the sponsor fund by exact name or alias), so the wall of the
 * position it names holds from the first write on every path, with or without a model (SEC-5.3);
 * then classified through the model client (the keyword classifier in the prototype) when the
 * ai.classifier switch is on: the investment is linked again by the number the model read or the
 * name, and a confidence at or above definitions.classifierConfidenceThreshold classifies the
 * document, below it goes to the review queue with the evidence. A capital account statement
 * that names a position (a company in the file name, our reference on page one) which does not
 * come to exactly one position is held for a person whatever the confidence (statementHold of
 * @pb/validation): Classified is terminal, and a statement read as the wrong position's, or as a
 * fund's, could not be put right. With the switch off, a refused
 * or failed call, or an item the reader refuses, the document is flagged for review instead
 * (docs/18 section 6: nothing stays in Received), the unreadable one with a data exception
 * (DOC-READ-01). A document a person adds by hand (add) is kept in the same store and goes the
 * same way, except that a person who says what it is settles it: the model is then not asked. Of
 * a Word or PowerPoint file only the words it opens with are read. A file no figure was found in
 * on "Add files" is offered to be kept (keepAs), with what the same model and its name say of it.
 * Every state change goes through documentClassificationMachine; a new
 * document is written as the system actor inside the caller's transaction (migration 0011: walled
 * positions get their documents) and the caller's audit event records each change. Everything a
 * caller reads runs under their own row-level security: a document attached to a position past
 * their walls is not found, in the list, the search, the detail and the pages (SEC-8.5, M3 AC).
 * Every page is redacted before it reaches the model, and a model call is logged by its ids,
 * tokens and latency, never its content (SEC-8.7, SEC-8.9).
 */

export type DocumentListOptions = z.infer<typeof documentListQuery>;
export type PageOptions = z.infer<typeof pageQuery>;

/** The kill switch for classification during indexing (migration 0011, SEC-8.10). */
export const CLASSIFIER_SWITCH = 'ai.classifier';
const EXCEPTION_SOURCE = 'documents';
/** The rule of the data exception an unreadable item opens. */
export const UNREADABLE_RULE = 'DOC-READ-01';
const ENTITY = 'doc.document';
const SYSTEM = { actorId: SYSTEM_USER_ID, actorRoles: ['service'] } as const;
const machine = documentClassificationMachine;

/** What the index did with one item of the store. */
type IndexOutcome =
  | { kind: 'unchanged' }
  | { kind: 'duplicate'; id: string; duplicateOfId: string }
  | {
      kind: 'indexed';
      id: string;
      command: DocumentCommand | null;
      state: DocumentState;
      docType: string | null;
      reason: string | null;
    };

/** What the classifier is asked about. */
interface Asked {
  fileName: string;
  contentHash: string;
  pageCount: number;
  /** The text of each page, the first of them first. */
  pages: readonly string[];
}

/** A document the classifier is asked about. */
interface Classifiable extends Asked {
  id: string;
  fromName: DocumentFileName | null;
  /** It belongs to a deal, and stays there: its words say what it is, not whose it is. */
  ofDeal: boolean;
}

/** A file no row was read from, with the words of its pages. */
export interface UnreadFile {
  fileName: string;
  bytes: Uint8Array;
  contentHash: string;
  pages: readonly string[];
}

/** What the classifier said of a file, as it is offered to a person. */
type Said = Pick<BookKeepAs, 'docType' | 'sure' | 'periodEnd'>;
const NOTHING_SAID: Said = { docType: null, sure: false, periodEnd: null };
/** A type that says no more than that none of the others fits: a person is asked instead. */
const OTHER_TYPE = 'doc_type.other';
/** The files whose answer is remembered; a list of files held on a page is far below it. */
const REMEMBERED = 200;

/** What a person says a document is, its type among it: that settles it. */
type SaidType = DocumentFacts & { docType: string };

const saysType = (facts: DocumentFacts | null): facts is SaidType => facts?.docType !== undefined;

/** What a paper the book has read is filed as (apps/api/src/book/paper.ts). */
export interface PaperFiling {
  docType: string;
  periodEnd: string | null;
  links: RecordLinks;
}

/** A paper to file: where it is kept, what it is, and what the trail says of where it was added. */
export interface PaperToFile {
  file: ReceivedFile;
  ref: DocumentRef;
  filing: PaperFiling;
  from: Record<string, unknown>;
}

/** What the documents of one step are read and classified with. */
interface Reading {
  directory: DocumentDirectory;
  settings: DocumentDefinitions;
  threshold: Decimal;
  now: Date;
  /** Whether the ai.classifier switch is on. */
  classifierOn: boolean;
  /** What the person who adds the document says it is; null for one the index found. */
  filedAs: DocumentFacts | null;
}

/**
 * The links the file name alone resolves, before any model runs: `<period> <Fund> - <Type> -
 * <Company>.pdf` names the position exactly or not at all (never fuzzy), so a report of a walled
 * position is attached to it on every path, the classifier off, failed or the file unreadable.
 */
function linksFromName(
  fromName: DocumentFileName | null,
  directory: DocumentDirectory,
): DocumentLinks {
  return linkDocument(
    {
      investmentNumber: null,
      companyName: fromName?.companyName ?? null,
      sponsorFundName: fromName?.sponsorFundName ?? null,
    },
    directory,
  );
}

/** An item of the store on its way in: what its row says before anything of it is read. */
interface Incoming {
  row: Omit<typeof d.$inferInsert, 'title'>;
  fromName: DocumentFileName | null;
  /** The records it is written with: those its file name alone names, or those already known. */
  links: RecordLinks;
  /** What nearly matched, by reason only. */
  candidates: DocumentLinks['candidates'];
}

/** An item with the links its file name resolves. */
function incoming(ref: DocumentRef, directory: DocumentDirectory): Incoming {
  const fromName = parseDocumentFileName(ref.name);
  const { candidates, ...named } = linksFromName(fromName, directory);
  return { ...incomingWith(ref, { ...UNLINKED, ...named }), fromName, candidates };
}

/**
 * The links are written with the row on every path, so the wall of the position or the deal named
 * holds whether or not a model ever reads the document (SEC-5.3).
 */
function incomingWith(ref: DocumentRef, links: RecordLinks): Incoming {
  return {
    fromName: null,
    links,
    candidates: [],
    row: {
      sourceSystem: SOURCE_SYSTEM,
      sourceItemId: ref.id,
      fileName: ref.name,
      folder: ref.folder,
      contentHash: ref.contentHash,
      sizeBytes: ref.sizeBytes,
      receivedAt: new Date(ref.modifiedAt),
      ...links,
    },
  };
}

type Original = Pick<
  typeof d.$inferSelect,
  | 'id'
  | 'title'
  | 'pageCount'
  | 'docType'
  | 'reviewStatus'
  | 'investmentId'
  | 'sponsorFundId'
  | 'sponsorId'
  | 'opportunityId'
  | 'periodEnd'
>;

/**
 * The documents of one deal, or with null those of no deal. The same content is one document
 * within each (migration 0064): somebody outside the wall of a deal who adds the file the deal has
 * is given a document of their own, and is not told that the deal has it.
 */
const keptFor = (opportunityId: string | null): SQL =>
  opportunityId === null ? isNull(d.opportunityId) : eq(d.opportunityId, opportunityId);

/** One that nobody has said anything of yet: it takes the home the next person gives it. */
const WAITING = and(
  keptFor(null),
  eq(d.reviewStatus, 'NeedsReview'),
  isNull(d.investmentId),
  isNull(d.sponsorFundId),
);

/**
 * The document on record with this content, among those `within` when it is given: the earliest
 * that is not itself a copy, and one of no deal before a deal's.
 */
async function originalOf(tx: Tx, contentHash: string, within?: SQL): Promise<Original | null> {
  const rows = await tx
    .select({
      id: d.id,
      title: d.title,
      pageCount: d.pageCount,
      docType: d.docType,
      reviewStatus: d.reviewStatus,
      investmentId: d.investmentId,
      sponsorFundId: d.sponsorFundId,
      sponsorId: d.sponsorId,
      opportunityId: d.opportunityId,
      periodEnd: d.periodEnd,
    })
    .from(d)
    .where(and(eq(d.contentHash, contentHash), within))
    .orderBy(
      asc(sql`case when ${d.reviewStatus} = 'Duplicate' then 1 else 0 end`),
      asc(sql`${d.opportunityId} is not null`),
      asc(d.indexedAt),
      asc(d.id),
    )
    .limit(1);
  return rows[0] ?? null;
}

/**
 * Writes a document row and answers its id, or null when the store's key is already taken
 * (source_system and source_item_id, once for each deal and once for everything else): another
 * scan indexed the item between this scan's read and its write, and the item is then unchanged
 * for this scan (docs/17 section 3, idempotency).
 */
async function insertDocument(stx: Tx, values: typeof d.$inferInsert): Promise<string | null> {
  const inserted = await stx
    .insert(d)
    .values(values)
    .onConflictDoNothing({ target: [d.sourceSystem, d.sourceItemId, d.opportunityId] })
    .returning();
  return inserted[0]?.id ?? null;
}

/** A file name with the " (n)" a mail client adds to a second delivery taken out, so the original sorts first. */
const baseName = (name: string): string => name.replace(/ \(\d+\)(\.[^.]*)?$/, '$1');

/**
 * The order the index takes the store's items in: by name with any " (n)" suffix removed, then
 * the plainly named item before its renamed copies, then by name, compared by code unit so the
 * order never depends on a locale. "report.pdf" is indexed before "report (1).pdf" and is the
 * original of the pair; deterministic for the same inbox.
 */
export function indexOrder(refs: readonly DocumentRef[]): DocumentRef[] {
  const compare = (x: string, y: string): number => (x < y ? -1 : x > y ? 1 : 0);
  return [...refs].sort((a, b) => {
    const base = compare(baseName(a.name), baseName(b.name));
    if (base !== 0) return base;
    const plain = Number(a.name !== baseName(a.name)) - Number(b.name !== baseName(b.name));
    return plain !== 0 ? plain : compare(a.name, b.name);
  });
}

/** The caller's audit event for a document that came in, by the index or by hand. */
function newDocumentEvent(
  action: 'document.index' | 'document.add',
  fileName: string,
  outcome: Extract<IndexOutcome, { kind: 'indexed' }>,
  from: Record<string, unknown> = {},
): AuditEntry {
  return {
    action,
    entity: ENTITY,
    entityId: outcome.id,
    ...(outcome.reason === null ? {} : { reason: outcome.reason }),
    details: {
      fileName,
      command: outcome.command,
      state: { before: machine.initial, after: outcome.state },
      docType: outcome.docType,
      ...from,
    },
  };
}

/** The problem when a command finds the document already changed by another command. */
const conflict = (): ProblemError =>
  new ProblemError(409, 'conflict', 'document: another command changed it first; open it again');

/**
 * The documents of a position. The one that carries a fund commitment stands for our account in
 * the fund, whose statements and notices are the fund's and name no position (decision 0023). The
 * papers of the deal it came from are its own from the day the deal closes, without a copy
 * (decision 0041, D24); the deal is found as the caller may read it.
 */
async function ofPosition(tx: Tx, investmentId: string): Promise<SQL | undefined> {
  const { opportunityId } = await loadDealOf(tx, investmentId);
  return or(
    eq(d.investmentId, investmentId),
    sql`${d.investmentId} is null and ${d.sponsorFundId} in (
      select k.sponsor_fund_id from core.commitment k where k.position_id = ${investmentId}::uuid)`,
    opportunityId === null ? undefined : eq(d.opportunityId, opportunityId),
  );
}

/** Whether the caller may open a position. */
async function opensPosition(tx: Tx, investmentId: string): Promise<boolean> {
  const i = schema.investment;
  return (await tx.select({ id: i.id }).from(i).where(eq(i.id, investmentId)))[0] !== undefined;
}

@Injectable()
export class DocumentsService {
  /**
   * What was said of files read lately, by content and name: a file held on a page is read again
   * with every change of the book, and a model is asked about it once.
   */
  private readonly said = new Map<string, Said>();

  constructor(
    private readonly db: DbService,
    private readonly flags: FlagsService,
    @Inject(ADAPTERS) private readonly adapters: AdapterSet,
    @Inject(DEFINITIONS) private readonly definitions: unknown,
    @Inject(LOGGER) private readonly logger: Logger,
  ) {}

  /**
   * Scan the store (operations): every item of the inbox is indexed, linked to its original or
   * left as it is, in one transaction, with an audit event per document written and one with
   * the counts. Idempotent: a second scan over the same inbox changes nothing, and a scan that
   * overlaps another finds the items the other wrote first unchanged (the insert does nothing on
   * the store's key), never a unique violation (docs/17 section 3).
   */
  async index(principal: Principal, requestId: string): Promise<DocumentIndexResult> {
    const settings = documentSettingsOf(this.definitions);
    const threshold = classifierThresholdOf(this.definitions);
    const classifierOn = await this.flags.isEnabled(CLASSIFIER_SWITCH);
    const refs = indexOrder(await this.adapters.documents.list(INBOX));
    const now = new Date(this.adapters.clock.now());
    return this.db.run(principal, requestId, async (tx, audit) => {
      const reading: Reading = {
        directory: await asSystemActor(tx, documentDirectory),
        settings,
        threshold,
        now,
        classifierOn,
        filedAs: null,
      };
      const result: DocumentIndexResult = { indexed: 0, duplicates: 0, unchanged: 0 };
      for (const ref of refs) {
        const outcome = await asSystemActor(tx, (stx) => this.indexOne(stx, ref, reading));
        if (outcome.kind === 'unchanged') {
          result.unchanged += 1;
          continue;
        }
        if (outcome.kind === 'duplicate') {
          result.duplicates += 1;
          await audit({
            action: 'document.index',
            entity: ENTITY,
            entityId: outcome.id,
            details: {
              fileName: ref.name,
              command: 'markDuplicate',
              state: { before: machine.initial, after: 'Duplicate' },
              duplicateOfId: outcome.duplicateOfId,
            },
          });
          continue;
        }
        result.indexed += 1;
        await audit(newDocumentEvent('document.index', ref.name, outcome));
      }
      await audit({ action: 'documents.index', entity: ENTITY, details: { ...result } });
      return result;
    });
  }

  /** One item of the store, as the system actor: unchanged, a duplicate, or read and classified. */
  private async indexOne(stx: Tx, ref: DocumentRef, reading: Reading): Promise<IndexOutcome> {
    const existing = (
      await stx
        .select({ id: d.id, contentHash: d.contentHash })
        .from(d)
        .where(and(eq(d.sourceSystem, SOURCE_SYSTEM), eq(d.sourceItemId, ref.id)))
    )[0];
    if (existing !== undefined) {
      // An item whose bytes changed under an indexed path keeps its row: the index never
      // rewrites a classification, and the change is logged for operations to look at.
      if (existing.contentHash !== ref.contentHash)
        this.logger.warn(
          { document_id: existing.id },
          'an indexed item changed in the store; its row was left as it was',
        );
      return { kind: 'unchanged' };
    }
    const item = incoming(ref, reading.directory);
    // The same bytes indexed before: the copy is linked to the original and not read again.
    const original = await originalOf(stx, ref.contentHash);
    if (original !== null) {
      const marked = attempt(machine, machine.initial, 'markDuplicate', {
        ...SYSTEM,
        record: { sameHashAsExisting: true },
      });
      if (!marked.ok) throw workflowProblem(marked);
      // The duplicate carries the original's links (not its type: it is not classified), so the
      // wall on the original is the wall on the copy from the start, a deal's too; the classify
      // command keeps them aligned afterwards.
      const id = await insertDocument(stx, {
        ...item.row,
        title: original.title,
        pageCount: original.pageCount,
        reviewStatus: marked.to,
        duplicateOfId: original.id,
        investmentId: original.investmentId,
        sponsorFundId: original.sponsorFundId,
        sponsorId: original.sponsorId,
        opportunityId: original.opportunityId,
        periodEnd: original.periodEnd,
      });
      if (id === null) return { kind: 'unchanged' };
      return { kind: 'duplicate', id, duplicateOfId: original.id };
    }

    return this.takeIn(stx, item, await this.adapters.documents.read(ref.id), reading);
  }

  /**
   * A document that is new here, as the system actor: its row with what could be read of it, then
   * its type, from the classifier or left for a person. A workbook or a CSV file a person adds has
   * no page to read; what the index finds is always tried as a PDF.
   */
  private async takeIn(
    stx: Tx,
    { row, fromName, candidates: near }: Incoming,
    bytes: Uint8Array,
    reading: Reading,
  ): Promise<IndexOutcome> {
    const { filedAs } = reading;
    const byHand = row.folder === UPLOADS_FOLDER;
    const ending = documentFileEnding(row.fileName);
    let doc: PdfDocument | null = null;
    let refused: string | null = null;
    let pages: string[] = [];
    if (!byHand || ending === 'pdf')
      try {
        doc = await readDocument(bytes, reading.settings);
        pages = doc.pages.map((p) => p.text);
      } catch (error) {
        if (!isPdfError(error)) throw error;
        refused = error.code;
      }
    else if (ending === 'docx' || ending === 'pptx') {
      const words = await firstWordsOf(ending, bytes);
      if (words.length > 0) pages = [words.join('\n')];
    }
    const id = await insertDocument(stx, {
      ...row,
      // A person looks for a file they added by the name they gave it, not by what a program
      // wrote into it.
      title: doc === null || byHand ? stripExtension(row.fileName) : titleOf(doc, row.fileName),
      pageCount: doc?.pageCount ?? null,
      textExcerpt: pages.length === 0 ? null : excerptOf(pages),
    });
    if (id === null) return { kind: 'unchanged' };
    const said = saysType(filedAs) ? [{ reason: 'the person who added it said what it is' }] : [];
    if (refused !== null) {
      const reason = `unreadable (${refused})`;
      this.logger.warn({ document_id: id, code: refused }, 'indexed item is unreadable');
      // Someone who says what it is needs nothing read, so there is nothing to look into.
      if (!saysType(filedAs))
        await stx.insert(schema.dataException).values({
          source: EXCEPTION_SOURCE,
          entity: ENTITY,
          entityId: id,
          ruleId: UNREADABLE_RULE,
          expected: 'a PDF the reader accepts',
          actual: `the reader refused it (${refused})`,
          severity: EXCEPTION_SEVERITY,
          state: 'open',
          candidates: [],
        });
      return this.leaveForReview(stx, id, reason, {
        candidates: [...said, { reason }, ...near],
        reason: 'unreadable',
        code: refused,
      });
    }
    if (saysType(filedAs))
      return this.leaveForReview(stx, id, 'filed by hand', {
        candidates: [...said, ...near],
        reason: 'filed by hand',
      });
    // The kill switch is a graceful degradation (docs/17 section 5): the item queues for a
    // person through the same transition a failed call takes, so nothing stays in Received. So
    // does a file without a page to ask the model about.
    const silent = pages.length === 0;
    const unasked = silent ? 'no page of it can be read' : 'classifier off';
    if (silent || !reading.classifierOn)
      return this.leaveForReview(stx, id, unasked, {
        candidates: silent ? [{ reason: unasked }, ...near] : near,
        reason: unasked,
      });
    return this.classify(
      stx,
      {
        id,
        fileName: row.fileName,
        fromName,
        contentHash: row.contentHash,
        pageCount: pages.length,
        pages,
        ofDeal: (row.opportunityId ?? null) !== null,
      },
      reading,
    );
  }

  /** Leaves a new document for a person, with what is known about it so far (docs/18 section 6). */
  private async leaveForReview(
    stx: Tx,
    id: string,
    reason: string,
    evidence: { candidates: { reason: string }[]; reason: string; code?: string },
  ): Promise<IndexOutcome> {
    const flagged = attempt(machine, machine.initial, 'flagForReview', { ...SYSTEM, record: {} });
    if (!flagged.ok) throw workflowProblem(flagged);
    await stx
      .update(d)
      .set({ reviewStatus: flagged.to, classifierEvidence: { keywords: [], ...evidence } })
      .where(eq(d.id, id));
    return {
      kind: 'indexed',
      id,
      command: 'flagForReview',
      state: flagged.to,
      docType: null,
      reason,
    };
  }

  /**
   * One model call over the redacted pages. The input is the shared frame of @pb/ai (metadata,
   * then the pages as data); the log line carries ids, token counts, latency and redaction counts
   * only. A call that fails is answered with why, in words that name nothing.
   */
  private async ask(
    file: Asked,
    documentId: string | null,
  ): Promise<ClassifierOutput | { failure: string }> {
    const { pages, counts: redactions } = redactPages(file.pages);
    const ref = promptRef('document_classifier');
    try {
      const input = buildInput({
        metadata: {
          file_name: file.fileName,
          content_hash: file.contentHash,
          page_count: file.pageCount,
        },
        pages,
      });
      const res = await this.adapters.ai.complete(
        { promptId: ref.promptId, promptVersion: ref.promptVersion, input },
        classifierOutputSchema,
      );
      this.logger.info(
        {
          prompt_id: ref.promptId,
          prompt_version: ref.promptVersion,
          model_id: res.modelId,
          tokens_in: res.tokensIn,
          tokens_out: res.tokensOut,
          latency_ms: res.latencyMs,
          document_id: documentId,
          redactions,
        },
        'classifier call',
      );
      return res.output;
    } catch (error) {
      this.logger.warn(
        {
          prompt_id: ref.promptId,
          prompt_version: ref.promptVersion,
          document_id: documentId,
          err:
            error instanceof Error ? { name: error.name, message: error.message } : String(error),
        },
        'classifier call failed',
      );
      return {
        failure:
          error instanceof AiError
            ? `classifier input refused (${error.code})`
            : 'classifier call failed',
      };
    }
  }

  /**
   * What the classifier says a document is, then the links and the transition: autoClassify at or
   * above the threshold, flagForReview below it, when the call fails (the row then keeps the links
   * its file name resolved) or when a statement names a position that did not link (the reason is
   * kept in the evidence, never a name).
   */
  private async classify(
    stx: Tx,
    row: Classifiable,
    { directory, threshold, now }: Reading,
  ): Promise<IndexOutcome> {
    const output = await this.ask(row, row.id);
    if ('failure' in output)
      return this.leaveForReview(stx, row.id, output.failure, {
        candidates: [{ reason: output.failure }],
        reason: output.failure,
      });

    const { fromName } = row;
    const position = {
      investmentNumber: output.investmentNumber ?? null,
      companyName: fromName?.companyName ?? null,
    };
    const linked = row.ofDeal
      ? null
      : linkDocument(
          {
            ...position,
            sponsorFundName: output.sponsorFundName ?? fromName?.sponsorFundName ?? null,
          },
          directory,
        );
    const { candidates: near = [], ...links } = linked ?? {};
    const confident = D(output.confidence).gte(threshold);
    // The review rule of a statement (docs/18 section 6): the links stay as the document names
    // them, so the wall of a position it names still holds; only a person classifies it.
    const hold =
      linked !== null && output.docType === EXPECTED_DOC_TYPES.capitalAccountStatement
        ? statementHold(position, directory.investments, directory.guards)
        : null;
    const classified = confident && hold === null;
    const command: DocumentCommand = classified ? 'autoClassify' : 'flagForReview';
    const result = attempt(machine, machine.initial, command, {
      ...SYSTEM,
      record: { confidenceAboveThreshold: confident },
    });
    if (!result.ok) throw workflowProblem(result);
    const candidates = classified
      ? near
      : [
          ...near,
          ...(hold === null ? [] : [{ reason: hold }]),
          { reason: `classifier suggestion: ${output.docType}` },
        ];
    const reason = classified ? null : !confident ? 'confidence below the threshold' : hold;
    const periodEnd = output.periodEnd ?? null;
    await stx
      .update(d)
      .set({
        reviewStatus: result.to,
        docType: classified ? output.docType : null,
        ...links,
        periodEnd,
        classificationConfidence: output.confidence,
        classifierEvidence: {
          keywords: output.evidence,
          candidates,
          ...(hold === null ? {} : { reason: hold }),
        },
        classifiedBy: null,
        classifiedAt: classified ? now : null,
      })
      .where(eq(d.id, row.id));
    if (classified && linked !== null)
      await matchExpectedDocument(stx, {
        id: row.id,
        docType: output.docType,
        periodEnd,
        ...linked,
      });
    return {
      kind: 'indexed',
      id: row.id,
      command,
      state: result.to,
      docType: classified ? output.docType : null,
      reason,
    };
  }

  /**
   * What a file no figure was found in can be kept as, for the person to confirm (decision 0041,
   * D24); null for one the hub does not keep. Nothing is written, and nothing is said that this
   * person may not know: not of a deal or a position behind a wall, nor that a document of one has
   * this content (SEC-5.3).
   */
  async keepAs(
    principal: Principal,
    requestId: string,
    file: UnreadFile,
  ): Promise<BookKeepAs | null> {
    if ((await whyNotKept(file.fileName, file.bytes)) !== null) return null;
    const said = await this.whatItSays(file);
    return this.db.run(principal, requestId, async (tx) => {
      const kept = await originalOf(tx, file.contentHash);
      const firstPage = file.pages.find((page) => page.trim() !== '') ?? '';
      return {
        ...said,
        about: aboutOf({ fileName: file.fileName, firstPage }, await nameable(tx)),
        document: kept === null ? null : { id: kept.id, title: kept.title },
      };
    });
  }

  /** The type and the period the classifier reads in a file, each with a gap where it says nothing. */
  private async whatItSays({ fileName, contentHash, pages }: UnreadFile): Promise<Said> {
    if (!(await this.flags.isEnabled(CLASSIFIER_SWITCH))) return NOTHING_SAID;
    const key = `${contentHash}\n${fileName}`;
    const before = this.said.get(key);
    if (before !== undefined) return before;
    // A file without a page is asked about by its name.
    const asked = { fileName, contentHash, pageCount: pages.length };
    const output = await this.ask({ ...asked, pages: pages.length === 0 ? [''] : pages }, null);
    if ('failure' in output) return NOTHING_SAID;
    const known = output.docType !== OTHER_TYPE;
    const said: Said = {
      docType: known ? output.docType : null,
      sure: known && D(output.confidence).gte(classifierThresholdOf(this.definitions)),
      periodEnd: output.periodEnd ?? null,
    };
    const [oldest] = this.said.keys();
    if (this.said.size >= REMEMBERED && oldest !== undefined) this.said.delete(oldest);
    this.said.set(key, said);
    return said;
  }

  /**
   * A document a person adds (deal team, operations). The same content is the same document, so
   * adding it again answers the one on record. A type or a link that cannot be used is said
   * before the file is kept, and the file is kept before the database is asked to wait for it.
   */
  async add(
    principal: Principal,
    requestId: string,
    body: DocumentAddBody,
  ): Promise<DocumentAddResult> {
    const filedAs = body.filedAs ?? null;
    const file = await receivedFile(body);
    const known = await this.db.run(principal, requestId, async (tx, audit) => {
      if (filedAs !== null) await this.checkLinks(tx, filedAs, UNLINKED, 'filedAs.');
      return this.onRecord(tx, audit, principal, file, filedAs);
    });
    if (known !== null) return known;
    const ref = await this.keep(file);
    const classifierOn = !saysType(filedAs) && (await this.flags.isEnabled(CLASSIFIER_SWITCH));
    return this.db.run(principal, requestId, (tx, audit) =>
      this.fileKept(tx, audit, principal, file, ref, filedAs, classifierOn),
    );
  }

  /** Puts the file in the store under its content, so the same file is there once. */
  async keep(file: ReceivedFile): Promise<DocumentRef> {
    try {
      const ref = await this.adapters.documents.put(
        UPLOADS_FOLDER,
        `${file.contentHash}.${file.ending}`,
        file.bytes,
      );
      return {
        ...ref,
        name: file.name,
        folder: UPLOADS_FOLDER,
        modifiedAt: this.adapters.clock.now(),
      };
    } catch (error) {
      throw storeProblem(error);
    }
  }

  /**
   * The document that has this content already, as far as the one who adds it may be told. The
   * papers of a deal are looked through for the deal they name and for the deal a position came
   * from, and nobody else hears of them. One kept for anything else is the document of this
   * content whoever may open it (decision 0041, D20 and D24).
   */
  private async already(
    tx: Tx,
    contentHash: string,
    filedAs: DocumentFacts | null,
  ): Promise<Original | null> {
    const mine = (within?: SQL): Promise<Original | null> => originalOf(tx, contentHash, within);
    if (filedAs?.opportunityId !== undefined)
      return (await mine(keptFor(filedAs.opportunityId))) ?? (await mine(WAITING));
    let own: Original | null = null;
    if (filedAs?.investmentId !== undefined) {
      const { opportunityId } = await loadDealOf(tx, filedAs.investmentId);
      if (opportunityId !== null) own = await mine(keptFor(opportunityId));
    } else if (filedAs?.sponsorFundId === undefined) own = await mine();
    return own ?? asSystemActor(tx, (stx) => originalOf(stx, contentHash, keptFor(null)));
  }

  /**
   * The document on record with this content, or null. One that still waits for a person takes
   * what this person says it is. One the caller may not open is answered as there and not shown.
   */
  private async onRecord(
    tx: Tx,
    audit: AuditWriter,
    principal: Principal,
    file: ReceivedFile,
    filedAs: DocumentFacts | null,
  ): Promise<DocumentAddResult | null> {
    const original = await this.already(tx, file.contentHash, filedAs);
    if (original === null) return null;
    await audit({
      action: 'document.add',
      entity: ENTITY,
      entityId: original.id,
      details: { fileName: file.name, alreadyHere: true },
    });
    // One that waits takes the deal named for it whether or not its type is said with it.
    const deal = saysType(filedAs) ? null : await this.dealNamed(tx, filedAs);
    if (deal !== null && original.opportunityId === null)
      await this.moveTo(tx, audit, original, deal, { fileName: file.name });
    const document = await loadDetail(tx, original.id);
    return {
      document:
        document !== null && saysType(filedAs) && document.reviewStatus === 'NeedsReview'
          ? await this.classifyByHand(tx, audit, principal, document.id, filedAs)
          : document,
      alreadyHere: true,
    };
  }

  /**
   * Files a kept file as a document, in the caller's transaction. One for a deal is the deal's from
   * its first write. A name that is that of a position they may not open comes first even so: its
   * wall holds, and they are told that the file is kept and no more.
   */
  private async fileKept(
    tx: Tx,
    audit: AuditWriter,
    principal: Principal,
    file: ReceivedFile,
    ref: DocumentRef,
    filedAs: DocumentFacts | null,
    classifierOn: boolean,
  ): Promise<DocumentAddResult> {
    const reading: Reading = {
      directory: await asSystemActor(tx, documentDirectory),
      settings: documentSettingsOf(this.definitions),
      threshold: classifierThresholdOf(this.definitions),
      now: new Date(this.adapters.clock.now()),
      classifierOn,
      filedAs,
    };
    const named = incoming(ref, reading.directory);
    const deal = await this.dealNamed(tx, filedAs);
    const forDeal =
      deal !== null &&
      (named.links.investmentId === null || (await opensPosition(tx, named.links.investmentId)));
    const item = forDeal ? incomingWith(ref, deal) : named;
    const outcome = await asSystemActor(tx, (stx) => this.takeIn(stx, item, file.bytes, reading));
    if (outcome.kind !== 'indexed') {
      // Someone else added the same file between the look and the write: theirs is the document.
      const facts = deal === null || forDeal ? filedAs : null;
      const known = await this.onRecord(tx, audit, principal, file, facts);
      if (known === null) throw conflict();
      return known;
    }
    await audit(newDocumentEvent('document.add', file.name, outcome));
    const added = await loadDetail(tx, outcome.id);
    return {
      document:
        added === null || !saysType(filedAs)
          ? added
          : await this.classifyByHand(tx, audit, principal, added.id, filedAs),
      alreadyHere: false,
    };
  }

  /** The links of a document of the deal somebody names, or null when they name none. */
  private async dealNamed(tx: Tx, facts: DocumentFacts | null): Promise<RecordLinks | null> {
    if (facts?.opportunityId === undefined) return null;
    const o = schema.opportunity;
    const deal = (
      await tx.select({ sponsorId: o.sponsorId }).from(o).where(eq(o.id, facts.opportunityId))
    )[0];
    return deal === undefined
      ? null
      : { ...UNLINKED, opportunityId: facts.opportunityId, sponsorId: deal.sponsorId };
  }

  /**
   * The document that keeps a paper of the book with this content, whoever may read it; null when
   * none does. What a deal keeps is the deal's own: the book is not told of it.
   */
  async holding(tx: Tx, contentHash: string): Promise<string | null> {
    return (await this.paperOf(tx, contentHash))?.id ?? null;
  }

  private paperOf(tx: Tx, contentHash: string): Promise<Original | null> {
    return asSystemActor(tx, (stx) => originalOf(stx, contentHash, keptFor(null)));
  }

  /**
   * Files a paper the book has read as the document it is (decision 0041, D10), in the caller's
   * transaction. Its links are written with its row by the system, so the wall of the position it
   * is about holds whoever added it (SEC-5.3). What it is, is the word of the person who took it
   * in as that: the step is theirs, written by the system because they may stand outside that
   * wall. One that is there already keeps what a person has said of it.
   */
  async filePaper(
    tx: Tx,
    audit: AuditWriter,
    principal: Principal,
    { file, ref, filing, from }: PaperToFile,
  ): Promise<void> {
    const { docType, periodEnd, links } = filing;
    const facts = { docType, ...(periodEnd === null ? {} : { periodEnd }) };
    const classify = (id: string): Promise<unknown> =>
      systemStep(tx, principal, () => this.classifyByHand(tx, audit, principal, id, facts));
    if ((await this.holding(tx, file.contentHash)) === null) {
      const reading: Reading = {
        directory: await asSystemActor(tx, documentDirectory),
        settings: documentSettingsOf(this.definitions),
        threshold: classifierThresholdOf(this.definitions),
        now: new Date(this.adapters.clock.now()),
        classifierOn: false,
        filedAs: facts,
      };
      const added = await asSystemActor(tx, (stx) =>
        this.takeIn(stx, incomingWith(ref, links), file.bytes, reading),
      );
      if (added.kind === 'indexed') {
        await audit(newDocumentEvent('document.add', file.name, added, from));
        await classify(added.id);
        return;
      }
    }
    const original = await this.paperOf(tx, file.contentHash);
    if (original === null) throw conflict();
    await audit({
      action: 'document.add',
      entity: ENTITY,
      entityId: original.id,
      details: { fileName: file.name, alreadyHere: true, ...from },
    });
    await this.completeLinks(tx, audit, original, links, from);
    if (original.reviewStatus === 'NeedsReview') await classify(original.id);
  }

  /**
   * Gives the document that keeps a paper the records it turned out to be about, where nobody has
   * named any: its rows may open the position they are for.
   */
  async linkPaper(
    tx: Tx,
    audit: AuditWriter,
    contentHash: string,
    links: RecordLinks,
    from: Record<string, unknown>,
  ): Promise<void> {
    const original = await this.paperOf(tx, contentHash);
    if (original !== null) await this.completeLinks(tx, audit, original, links, from);
  }

  private async completeLinks(
    tx: Tx,
    audit: AuditWriter,
    original: Original,
    links: RecordLinks,
    from: Record<string, unknown>,
  ): Promise<void> {
    const said = original.investmentId ?? original.sponsorFundId;
    const missing =
      links.investmentId !== null
        ? original.investmentId === null
        : links.sponsorFundId !== null && said === null;
    if (!missing) return;
    const after: RecordLinks = {
      ...UNLINKED,
      investmentId: links.investmentId,
      sponsorFundId: links.sponsorFundId ?? original.sponsorFundId,
      sponsorId: links.sponsorId ?? original.sponsorId,
    };
    await this.moveTo(tx, audit, original, after, from);
  }

  /** Writes what a document and its copies belong to, which nobody had said of it before. */
  private async moveTo(
    tx: Tx,
    audit: AuditWriter,
    original: Original,
    after: RecordLinks,
    from: Record<string, unknown>,
  ): Promise<void> {
    const { id, docType, periodEnd, reviewStatus } = original;
    await asSystemActor(tx, async (stx) => {
      await stx
        .update(d)
        .set(after)
        .where(or(eq(d.id, id), eq(d.duplicateOfId, id)));
      if (reviewStatus === 'Classified')
        await matchExpectedDocument(stx, { id, docType, periodEnd, ...after });
    });
    const homes = (links: RecordLinks): Partial<RecordLinks> => ({
      investmentId: links.investmentId,
      sponsorFundId: links.sponsorFundId,
      opportunityId: links.opportunityId,
    });
    await audit({
      action: 'document.link',
      entity: ENTITY,
      entityId: id,
      details: { before: homes(original), after: homes(after), ...from },
    });
  }

  /** Documents newest first with the hub's filters and the full-text query; what the caller may see. */
  async list(
    principal: Principal,
    requestId: string,
    opts: DocumentListOptions,
  ): Promise<DocumentPage> {
    const conditions: (SQL | undefined)[] = [];
    if (opts.q !== undefined) conditions.push(holdsWords(d.searchText, opts.q));
    if (opts.docType !== undefined) conditions.push(eq(d.docType, opts.docType));
    if (opts.reviewStatus !== undefined) conditions.push(eq(d.reviewStatus, opts.reviewStatus));
    if (opts.sponsorFundId !== undefined) conditions.push(eq(d.sponsorFundId, opts.sponsorFundId));
    if (opts.opportunityId !== undefined) conditions.push(eq(d.opportunityId, opts.opportunityId));
    if (opts.periodEnd !== undefined) conditions.push(eq(d.periodEnd, opts.periodEnd));
    const { investmentId } = opts;
    return this.db.run(principal, requestId, async (tx) => {
      if (investmentId !== undefined) conditions.push(await ofPosition(tx, investmentId));
      return this.page(tx, opts, conditions);
    });
  }

  /** The review queue: documents the classifier was not sure about, newest first. */
  async reviewQueue(
    principal: Principal,
    requestId: string,
    opts: PageOptions,
  ): Promise<DocumentPage> {
    return this.db.run(principal, requestId, (tx) =>
      this.page(tx, opts, [eq(d.reviewStatus, 'NeedsReview')]),
    );
  }

  /** One page on the (indexedAt, id) cursor (common/cursor.ts), with the latest run of each document. */
  private async page(
    tx: Tx,
    opts: PageOptions,
    conditions: (SQL | undefined)[],
  ): Promise<DocumentPage> {
    if (opts.cursor !== undefined) {
      const key = decodeAtIdCursor(opts.cursor, AT_ID_CURSOR);
      const at = sql`${key.at}::timestamptz`;
      conditions.push(
        or(lt(d.indexedAt, at), and(eq(d.indexedAt, at), lt(d.id, sql`${key.id}::uuid`))),
      );
    }
    const rows = await loadDocuments(tx, { where: and(...conditions), limit: opts.limit + 1 });
    const page = rows.slice(0, opts.limit);
    const runs = await latestRunsFor(
      tx,
      page.map((r) => r.id),
    );
    const last = page[page.length - 1];
    return {
      items: page.map((r) => toSummary(r, runs.get(r.id) ?? null)),
      nextCursor:
        rows.length > opts.limit && last !== undefined
          ? encodeCursor([last.exactAt, last.id])
          : null,
    };
  }

  /** The document with its duplicates and latest run; one the caller cannot see is 404. The open is audited. */
  async detail(principal: Principal, requestId: string, id: string): Promise<DocumentDetail> {
    requireUuid(id, NOT_FOUND);
    return this.db.run(principal, requestId, async (tx, audit) => {
      const found = await loadDetail(tx, id);
      if (found === null) throw new ProblemError(404, 'not-found', NOT_FOUND);
      await audit({ action: 'document.read', entity: ENTITY, entityId: id });
      return found;
    });
  }

  /** The text of every page as lines, read from the store on demand; a document the reader refuses is a 422. */
  async pages(principal: Principal, requestId: string, id: string): Promise<DocumentPages> {
    requireUuid(id, NOT_FOUND);
    const settings = documentSettingsOf(this.definitions);
    const row = await this.db.run(principal, requestId, async (tx, audit) => {
      const found = (
        await tx.select({ id: d.id, sourceItemId: d.sourceItemId }).from(d).where(eq(d.id, id))
      )[0];
      if (found === undefined) throw new ProblemError(404, 'not-found', NOT_FOUND);
      await audit({ action: 'document.pages.read', entity: ENTITY, entityId: id });
      return found;
    });
    let doc: PdfDocument;
    try {
      doc = await readStoredDocument(this.adapters.documents, settings, row.sourceItemId);
    } catch (error) {
      throw storedDocumentProblem(error);
    }
    return {
      documentId: id,
      pageCount: doc.pageCount,
      pages: doc.pages.map((p) => ({ number: p.number, lines: p.lines.map((l) => l.text) })),
    };
  }

  /** The document itself, as the store keeps it; one the caller cannot see is 404. The read is audited. */
  async file(principal: Principal, requestId: string, id: string): Promise<KeptFile> {
    requireUuid(id, NOT_FOUND);
    const row = await this.db.run(principal, requestId, async (tx, audit) => {
      const found = (
        await tx
          .select({ fileName: d.fileName, sourceItemId: d.sourceItemId })
          .from(d)
          .where(eq(d.id, id))
      )[0];
      if (found === undefined) throw new ProblemError(404, 'not-found', NOT_FOUND);
      await audit({ action: 'document.file.read', entity: ENTITY, entityId: id });
      return found;
    });
    const ending = documentFileEnding(row.fileName);
    try {
      return {
        fileName: row.fileName,
        mediaType: ending === null ? UNKNOWN_MEDIA_TYPE : DOCUMENT_FILES[ending],
        bytes: await storedBytes(this.adapters.documents, row.sourceItemId),
      };
    } catch (error) {
      throw storedDocumentProblem(error);
    }
  }

  /**
   * classify (deal team, operations): NeedsReview > Classified through the machine with the
   * body's type and links, each checked to exist and to be visible to the caller; a link left out
   * keeps what the classifier found. The row stays locked for the transaction; the expected
   * document is matched and the duplicates take the same links as the system actor; audited
   * with before and after.
   */
  async command(
    principal: Principal,
    requestId: string,
    id: string,
    body: DocumentCommandBody,
  ): Promise<DocumentDetail> {
    requireUuid(id, NOT_FOUND);
    return this.db.run(principal, requestId, (tx, audit) =>
      this.classifyByHand(tx, audit, principal, id, body),
    );
  }

  private async classifyByHand(
    tx: Tx,
    audit: AuditWriter,
    principal: Principal,
    id: string,
    body: SaidType,
  ): Promise<DocumentDetail> {
    const locked = (
      await tx
        .select({
          id: d.id,
          fileName: d.fileName,
          contentHash: d.contentHash,
          reviewStatus: d.reviewStatus,
          docType: d.docType,
          investmentId: d.investmentId,
          sponsorFundId: d.sponsorFundId,
          sponsorId: d.sponsorId,
          opportunityId: d.opportunityId,
          periodEnd: d.periodEnd,
          rowVersion: d.rowVersion,
        })
        .from(d)
        .where(eq(d.id, id))
        .for('update')
    )[0];
    if (locked === undefined) throw new ProblemError(404, 'not-found', NOT_FOUND);
    const from = reviewStatusOf(locked.reviewStatus);
    const links = await this.checkLinks(tx, body, locked);
    const result = attempt(machine, from, 'classify', {
      actorId: principal.userId,
      actorRoles: principal.roles,
      ...(body.reason !== undefined ? { reason: body.reason } : {}),
      record: {},
    });
    if (!result.ok) throw workflowProblem(result);
    if (links.opportunityId !== locked.opportunityId)
      await this.requireFreeHome(tx, locked, links.opportunityId);
    const after = {
      reviewStatus: result.to,
      docType: body.docType,
      ...links,
      periodEnd: body.periodEnd ?? locked.periodEnd,
    };
    const claimed = await tx
      .update(d)
      .set({
        ...after,
        classifiedBy: principal.userId,
        classifiedAt: new Date(this.adapters.clock.now()),
      })
      .where(and(eq(d.id, id), eq(d.rowVersion, locked.rowVersion)))
      .returning();
    if (claimed[0] === undefined) throw conflict();
    await asSystemActor(tx, async (stx) => {
      await stx
        .update(d)
        .set({ ...links, periodEnd: after.periodEnd })
        .where(eq(d.duplicateOfId, id));
      await matchExpectedDocument(stx, { id, ...after });
    });
    await audit({
      action: 'document.classify',
      entity: ENTITY,
      entityId: id,
      ...(body.reason !== undefined ? { reason: body.reason } : {}),
      details: {
        fileName: locked.fileName,
        command: 'classify',
        before: {
          reviewStatus: from,
          docType: locked.docType,
          investmentId: locked.investmentId,
          sponsorFundId: locked.sponsorFundId,
          opportunityId: locked.opportunityId,
          periodEnd: locked.periodEnd,
        },
        after: {
          reviewStatus: after.reviewStatus,
          docType: after.docType,
          investmentId: after.investmentId,
          sponsorFundId: after.sponsorFundId,
          opportunityId: after.opportunityId,
          periodEnd: after.periodEnd,
        },
      },
    });
    const detail = await loadDetail(tx, id);
    if (detail === null) throw new ProblemError(404, 'not-found', NOT_FOUND);
    return detail;
  }

  /** Whether the taxonomy holds this type of document, and still uses it. */
  private async isType(tx: Tx, docType: string): Promise<boolean> {
    const t = schema.taxonomyTerm;
    const term = await tx
      .select({ code: t.code })
      .from(t)
      .where(and(eq(t.code, docType), eq(t.domain, 'doc_type'), eq(t.active, true)));
    return term[0] !== undefined;
  }

  /** The same content is one document of a deal, so one that is there already is not moved to it. */
  private async requireFreeHome(
    tx: Tx,
    moving: { id: string; contentHash: string },
    opportunityId: string | null,
  ): Promise<void> {
    const there = await asSystemActor(tx, (stx) =>
      originalOf(stx, moving.contentHash, and(keptFor(opportunityId), ne(d.id, moving.id))),
    );
    if (there !== null)
      throw new ProblemError(
        409,
        'conflict',
        opportunityId === null
          ? 'This file is kept already as a document of its own.'
          : 'This deal has this file already. Open the deal to find it among its documents.',
      );
  }

  /**
   * The type and the links of a classify command, each checked under the caller's own row-level
   * security: an unknown type, or an investment, a fund or a deal the caller cannot open, is a 400
   * naming the field, so nothing reveals whether a hidden record exists beyond "not one you may
   * name". A document belongs to a deal or to a position or a fund, never to both: naming one takes
   * it out of the other. `within` is where the fields are in the body that was sent.
   */
  private async checkLinks(
    tx: Tx,
    body: DocumentFacts,
    locked: RecordLinks,
    within: '' | 'filedAs.' = '',
  ): Promise<RecordLinks> {
    const errors: { path: string; message: string }[] = [];
    if (body.docType !== undefined && !(await this.isType(tx, body.docType)))
      errors.push({ path: `${within}docType`, message: 'Unknown document type' });
    let { investmentId, sponsorFundId, sponsorId, opportunityId } = locked;
    if (body.opportunityId !== undefined) {
      const deal = await this.dealNamed(tx, body);
      if (body.investmentId !== undefined || body.sponsorFundId !== undefined)
        errors.push({
          path: `${within}opportunityId`,
          message: 'A document belongs to a deal, or to a position or a fund. Name one of them.',
        });
      else if (deal === null)
        errors.push({ path: `${within}opportunityId`, message: 'Unknown deal' });
      else ({ investmentId, sponsorFundId, sponsorId, opportunityId } = deal);
    }
    if (body.investmentId !== undefined) {
      const investment = (
        await tx
          .select({
            id: schema.investment.id,
            sponsorId: schema.investment.sponsorId,
            sponsorFundId: schema.investment.sponsorFundId,
          })
          .from(schema.investment)
          .where(eq(schema.investment.id, body.investmentId))
      )[0];
      if (investment === undefined)
        errors.push({ path: `${within}investmentId`, message: 'Unknown investment' });
      else {
        investmentId = investment.id;
        sponsorId = investment.sponsorId;
        sponsorFundId = investment.sponsorFundId;
        opportunityId = null;
      }
    }
    if (body.sponsorFundId !== undefined) {
      const fund = (
        await tx
          .select({ id: schema.sponsorFund.id, sponsorId: schema.sponsorFund.sponsorId })
          .from(schema.sponsorFund)
          .where(eq(schema.sponsorFund.id, body.sponsorFundId))
      )[0];
      if (fund === undefined)
        errors.push({ path: `${within}sponsorFundId`, message: 'Unknown sponsor fund' });
      else {
        sponsorFundId = fund.id;
        if (body.investmentId === undefined) sponsorId = fund.sponsorId;
        opportunityId = null;
      }
    }
    if (errors.length > 0)
      throw new ProblemError(400, 'validation', 'Invalid classification', errors);
    return { investmentId, sponsorFundId, sponsorId, opportunityId };
  }
}
