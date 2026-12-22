import { Inject, Injectable } from '@nestjs/common';
import { and, asc, eq, lt, or, sql } from 'drizzle-orm';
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
import { matchExpectedDocument } from './expected.service.js';
import { documentDirectory, linkDocument } from './link.js';
import type { DocumentDirectory, DocumentLinks, RecordLinks } from './link.js';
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
import { receivedFile } from './receive.js';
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
 * same way, except that a person who says what it is settles it: the model is then not asked.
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

/** The document the classifier is asked about. */
interface Classifiable {
  id: string;
  fileName: string;
  fromName: DocumentFileName | null;
  contentHash: string;
  pageCount: number;
}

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

const UNLINKED: RecordLinks = { investmentId: null, sponsorFundId: null, sponsorId: null };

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
  /** What the file name alone names. */
  named: DocumentLinks;
}

/** An item with the links its file name resolves. */
function incoming(ref: DocumentRef, directory: DocumentDirectory): Incoming {
  const fromName = parseDocumentFileName(ref.name);
  return incomingWith(ref, linksFromName(fromName, directory), fromName);
}

/**
 * The links are written with the row on every path, so the wall of the position named holds
 * whether or not a model ever reads the document (SEC-5.3).
 */
function incomingWith(
  ref: DocumentRef,
  named: DocumentLinks,
  fromName: DocumentFileName | null = null,
): Incoming {
  return {
    fromName,
    named,
    row: {
      sourceSystem: SOURCE_SYSTEM,
      sourceItemId: ref.id,
      fileName: ref.name,
      folder: ref.folder,
      contentHash: ref.contentHash,
      sizeBytes: ref.sizeBytes,
      receivedAt: new Date(ref.modifiedAt),
      investmentId: named.investmentId,
      sponsorFundId: named.sponsorFundId,
      sponsorId: named.sponsorId,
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
  | 'periodEnd'
>;

/** The document on record with this content: the earliest that is not itself a copy. */
async function originalOf(stx: Tx, contentHash: string): Promise<Original | null> {
  const rows = await stx
    .select({
      id: d.id,
      title: d.title,
      pageCount: d.pageCount,
      docType: d.docType,
      reviewStatus: d.reviewStatus,
      investmentId: d.investmentId,
      sponsorFundId: d.sponsorFundId,
      sponsorId: d.sponsorId,
      periodEnd: d.periodEnd,
    })
    .from(d)
    .where(eq(d.contentHash, contentHash))
    .orderBy(
      asc(sql`case when ${d.reviewStatus} = 'Duplicate' then 1 else 0 end`),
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
 * the fund, whose statements and notices are the fund's and name no position (decision 0023).
 */
const ofPosition = (investmentId: string): SQL | undefined =>
  or(
    eq(d.investmentId, investmentId),
    sql`${d.investmentId} is null and ${d.sponsorFundId} in (
      select k.sponsor_fund_id from core.commitment k where k.position_id = ${investmentId}::uuid)`,
  );

@Injectable()
export class DocumentsService {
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
      // wall on the original is the wall on the copy from the start; the classify command keeps
      // them aligned afterwards.
      const id = await insertDocument(stx, {
        ...item.row,
        title: original.title,
        pageCount: original.pageCount,
        reviewStatus: marked.to,
        duplicateOfId: original.id,
        investmentId: original.investmentId,
        sponsorFundId: original.sponsorFundId,
        sponsorId: original.sponsorId,
        periodEnd: original.periodEnd,
      });
      if (id === null) return { kind: 'unchanged' };
      return { kind: 'duplicate', id, duplicateOfId: original.id };
    }

    return this.takeIn(stx, item, await this.adapters.documents.read(ref.id), reading);
  }

  /**
   * A document that is new here, as the system actor: its row with what could be read of it, then
   * its type, from the classifier or left for a person. Of the files a person adds only a PDF is
   * read; what the index finds is always tried.
   */
  private async takeIn(
    stx: Tx,
    { row, fromName, named }: Incoming,
    bytes: Uint8Array,
    reading: Reading,
  ): Promise<IndexOutcome> {
    const { filedAs } = reading;
    const byHand = row.folder === UPLOADS_FOLDER;
    let doc: PdfDocument | null = null;
    let refused: string | null = null;
    if (!byHand || documentFileEnding(row.fileName) === 'pdf')
      try {
        doc = await readDocument(bytes, reading.settings);
      } catch (error) {
        if (!isPdfError(error)) throw error;
        refused = error.code;
      }
    const pageTexts = doc?.pages.map((p) => p.text) ?? [];
    const id = await insertDocument(stx, {
      ...row,
      // A person looks for a file they added by the name they gave it, not by what a program
      // wrote into it.
      title: doc === null || byHand ? stripExtension(row.fileName) : titleOf(doc, row.fileName),
      pageCount: doc?.pageCount ?? null,
      textExcerpt: doc === null ? null : excerptOf(pageTexts),
    });
    if (id === null) return { kind: 'unchanged' };
    const said = filedAs === null ? [] : [{ reason: 'the person who added it said what it is' }];
    if (refused !== null) {
      const reason = `unreadable (${refused})`;
      this.logger.warn({ document_id: id, code: refused }, 'indexed item is unreadable');
      // Someone who says what it is needs nothing read, so there is nothing to look into.
      if (filedAs === null)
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
        candidates: [...said, { reason }, ...named.candidates],
        reason: 'unreadable',
        code: refused,
      });
    }
    if (filedAs !== null)
      return this.leaveForReview(stx, id, 'filed by hand', {
        candidates: [...said, ...named.candidates],
        reason: 'filed by hand',
      });
    // The kill switch is a graceful degradation (docs/17 section 5): the item queues for a
    // person through the same transition a failed call takes, so nothing stays in Received. So
    // does a file that is no PDF: there is no page to ask the model about.
    const unasked = doc === null ? 'only a PDF is read' : 'classifier off';
    if (doc === null || !reading.classifierOn)
      return this.leaveForReview(stx, id, unasked, {
        candidates: doc === null ? [{ reason: unasked }, ...named.candidates] : named.candidates,
        reason: unasked,
      });
    return this.classify(
      stx,
      {
        id,
        fileName: row.fileName,
        fromName,
        contentHash: row.contentHash,
        pageCount: doc.pageCount,
      },
      pageTexts,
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
   * One model call over the redacted pages, then the links and the transition: autoClassify at
   * or above the threshold, flagForReview below it, when the call fails (the row then keeps
   * the links its file name resolved) or when a statement names a position that did not link
   * (the reason is kept in the evidence, never a name). The input is the shared frame of @pb/ai
   * (metadata, then the pages as data); the log line carries ids, token counts, latency and
   * redaction counts only.
   */
  private async classify(
    stx: Tx,
    row: Classifiable,
    pageTexts: readonly string[],
    { directory, threshold, now }: Reading,
  ): Promise<IndexOutcome> {
    const { pages, counts: redactions } = redactPages(pageTexts);
    const ref = promptRef('document_classifier');
    let output: ClassifierOutput | null = null;
    let failure = 'classifier call failed';
    try {
      const input = buildInput({
        metadata: {
          file_name: row.fileName,
          content_hash: row.contentHash,
          page_count: row.pageCount,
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
          document_id: row.id,
          redactions,
        },
        'classifier call',
      );
      output = res.output;
    } catch (error) {
      if (error instanceof AiError) failure = `classifier input refused (${error.code})`;
      this.logger.warn(
        {
          prompt_id: ref.promptId,
          prompt_version: ref.promptVersion,
          document_id: row.id,
          err:
            error instanceof Error ? { name: error.name, message: error.message } : String(error),
        },
        'classifier call failed',
      );
    }
    if (output === null)
      return this.leaveForReview(stx, row.id, failure, {
        candidates: [{ reason: failure }],
        reason: failure,
      });

    const { fromName } = row;
    const links = linkDocument(
      {
        investmentNumber: output.investmentNumber ?? null,
        companyName: fromName?.companyName ?? null,
        sponsorFundName: output.sponsorFundName ?? fromName?.sponsorFundName ?? null,
      },
      directory,
    );
    const confident = D(output.confidence).gte(threshold);
    // The review rule of a statement (docs/18 section 6): the links stay as the document names
    // them, so the wall of a position it names still holds; only a person classifies it.
    const hold =
      output.docType === EXPECTED_DOC_TYPES.capitalAccountStatement
        ? statementHold(
            {
              investmentNumber: output.investmentNumber ?? null,
              companyName: fromName?.companyName ?? null,
            },
            directory.investments,
            directory.guards,
          )
        : null;
    const classified = confident && hold === null;
    const command: DocumentCommand = classified ? 'autoClassify' : 'flagForReview';
    const result = attempt(machine, machine.initial, command, {
      ...SYSTEM,
      record: { confidenceAboveThreshold: confident },
    });
    if (!result.ok) throw workflowProblem(result);
    const candidates = classified
      ? links.candidates
      : [
          ...links.candidates,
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
        investmentId: links.investmentId,
        sponsorFundId: links.sponsorFundId,
        sponsorId: links.sponsorId,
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
    if (classified)
      await matchExpectedDocument(stx, {
        id: row.id,
        docType: output.docType,
        periodEnd,
        investmentId: links.investmentId,
        sponsorFundId: links.sponsorFundId,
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
    const file = receivedFile(body);
    const known = await this.db.run(principal, requestId, async (tx, audit) => {
      if (filedAs !== null) await this.checkLinks(tx, filedAs, UNLINKED, 'filedAs.');
      return this.onRecord(tx, audit, principal, file, filedAs);
    });
    if (known !== null) return known;
    const ref = await this.keep(file);
    const classifierOn = filedAs === null && (await this.flags.isEnabled(CLASSIFIER_SWITCH));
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
   * The document on record with this content, or null. One that still waits for a person takes
   * what this person says it is. One the caller may not open is answered as there and not shown.
   */
  private async onRecord(
    tx: Tx,
    audit: (entry: AuditEntry) => Promise<void>,
    principal: Principal,
    file: ReceivedFile,
    filedAs: DocumentFacts | null,
  ): Promise<DocumentAddResult | null> {
    const original = await asSystemActor(tx, (stx) => originalOf(stx, file.contentHash));
    if (original === null) return null;
    await audit({
      action: 'document.add',
      entity: ENTITY,
      entityId: original.id,
      details: { fileName: file.name, alreadyHere: true },
    });
    const document = await loadDetail(tx, original.id);
    return {
      document:
        document !== null && filedAs !== null && document.reviewStatus === 'NeedsReview'
          ? await this.classifyByHand(tx, audit, principal, document.id, filedAs)
          : document,
      alreadyHere: true,
    };
  }

  /** Files a kept file as a document, in the caller's transaction. */
  async fileKept(
    tx: Tx,
    audit: (entry: AuditEntry) => Promise<void>,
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
    const outcome = await asSystemActor(tx, (stx) =>
      this.takeIn(stx, incoming(ref, reading.directory), file.bytes, reading),
    );
    if (outcome.kind !== 'indexed') {
      // Someone else added the same file between the look and the write: theirs is the document.
      const known = await this.onRecord(tx, audit, principal, file, filedAs);
      if (known === null) throw conflict();
      return known;
    }
    await audit(newDocumentEvent('document.add', file.name, outcome));
    const added = await loadDetail(tx, outcome.id);
    return {
      document:
        added === null || filedAs === null
          ? added
          : await this.classifyByHand(tx, audit, principal, added.id, filedAs),
      alreadyHere: false,
    };
  }

  /** The document that keeps a file with this content, whoever may read it; null when none does. */
  async holding(tx: Tx, contentHash: string): Promise<string | null> {
    return (await asSystemActor(tx, (stx) => originalOf(stx, contentHash)))?.id ?? null;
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
        this.takeIn(stx, incomingWith(ref, { ...links, candidates: [] }), file.bytes, reading),
      );
      if (added.kind === 'indexed') {
        await audit(newDocumentEvent('document.add', file.name, added, from));
        await classify(added.id);
        return;
      }
    }
    const original = await asSystemActor(tx, (stx) => originalOf(stx, file.contentHash));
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
    const original = await asSystemActor(tx, (stx) => originalOf(stx, contentHash));
    if (original !== null) await this.completeLinks(tx, audit, original, links, from);
  }

  private async completeLinks(
    tx: Tx,
    audit: AuditWriter,
    original: Original,
    links: RecordLinks,
    from: Record<string, unknown>,
  ): Promise<void> {
    const { id, docType, periodEnd, reviewStatus } = original;
    const said = original.investmentId ?? original.sponsorFundId;
    const missing =
      links.investmentId !== null
        ? original.investmentId === null
        : links.sponsorFundId !== null && said === null;
    if (!missing) return;
    const after: RecordLinks = {
      investmentId: links.investmentId,
      sponsorFundId: links.sponsorFundId ?? original.sponsorFundId,
      sponsorId: links.sponsorId ?? original.sponsorId,
    };
    await asSystemActor(tx, async (stx) => {
      await stx
        .update(d)
        .set(after)
        .where(or(eq(d.id, id), eq(d.duplicateOfId, id)));
      if (reviewStatus === 'Classified')
        await matchExpectedDocument(stx, { id, docType, periodEnd, ...after });
    });
    const { investmentId, sponsorFundId } = original;
    await audit({
      action: 'document.link',
      entity: ENTITY,
      entityId: id,
      details: {
        before: { investmentId, sponsorFundId },
        after: { investmentId: after.investmentId, sponsorFundId: after.sponsorFundId },
        ...from,
      },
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
    if (opts.investmentId !== undefined) conditions.push(ofPosition(opts.investmentId));
    if (opts.sponsorFundId !== undefined) conditions.push(eq(d.sponsorFundId, opts.sponsorFundId));
    if (opts.periodEnd !== undefined) conditions.push(eq(d.periodEnd, opts.periodEnd));
    return this.db.run(principal, requestId, (tx) => this.page(tx, opts, conditions));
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
    audit: (entry: AuditEntry) => Promise<void>,
    principal: Principal,
    id: string,
    body: DocumentFacts,
  ): Promise<DocumentDetail> {
    const locked = (
      await tx
        .select({
          id: d.id,
          fileName: d.fileName,
          reviewStatus: d.reviewStatus,
          docType: d.docType,
          investmentId: d.investmentId,
          sponsorFundId: d.sponsorFundId,
          sponsorId: d.sponsorId,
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
    const after = {
      reviewStatus: result.to,
      docType: body.docType,
      investmentId: links.investmentId,
      sponsorFundId: links.sponsorFundId,
      sponsorId: links.sponsorId,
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
        .set({
          investmentId: after.investmentId,
          sponsorFundId: after.sponsorFundId,
          sponsorId: after.sponsorId,
          periodEnd: after.periodEnd,
        })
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
          periodEnd: locked.periodEnd,
        },
        after: {
          reviewStatus: after.reviewStatus,
          docType: after.docType,
          investmentId: after.investmentId,
          sponsorFundId: after.sponsorFundId,
          periodEnd: after.periodEnd,
        },
      },
    });
    const detail = await loadDetail(tx, id);
    if (detail === null) throw new ProblemError(404, 'not-found', NOT_FOUND);
    return detail;
  }

  /**
   * The type and the links of a classify command, each checked under the caller's own row-level
   * security: an unknown type, or an investment or fund the caller cannot open, is a 400 naming
   * the field, so nothing reveals whether a hidden record exists beyond "not one you may name".
   * `within` is where the fields are in the body that was sent.
   */
  private async checkLinks(
    tx: Tx,
    body: DocumentFacts,
    locked: RecordLinks,
    within: '' | 'filedAs.' = '',
  ): Promise<RecordLinks> {
    const errors: { path: string; message: string }[] = [];
    const term = (
      await tx
        .select({ code: schema.taxonomyTerm.code })
        .from(schema.taxonomyTerm)
        .where(
          and(
            eq(schema.taxonomyTerm.code, body.docType),
            eq(schema.taxonomyTerm.domain, 'doc_type'),
            eq(schema.taxonomyTerm.active, true),
          ),
        )
    )[0];
    if (term === undefined)
      errors.push({ path: `${within}docType`, message: 'Unknown document type' });
    let investmentId = locked.investmentId;
    let sponsorFundId = locked.sponsorFundId;
    let sponsorId = locked.sponsorId;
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
      }
    }
    if (errors.length > 0)
      throw new ProblemError(400, 'validation', 'Invalid classification', errors);
    return { investmentId, sponsorFundId, sponsorId };
  }
}
