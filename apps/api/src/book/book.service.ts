import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { and, desc, eq, or, sql } from 'drizzle-orm';
import type { AdapterSet, DocumentRef, Principal } from '@pb/adapters';
import { base64Chars, canonicalJson, documentFileEnding, mayRecordKind } from '@pb/contracts';
import type {
  BookCommandBody,
  BookEntryBody,
  BookFile,
  BookFinding,
  BookKind,
  BookReading,
  BookRecordCounts,
  BookRecordList,
  BookSheet,
  BookTotalsBody,
  BookUploadBody,
  DiligenceTemplates,
  IntakeFile,
  StagingState,
} from '@pb/contracts';
import { schema } from '@pb/db';
import type { Tx } from '@pb/db';
import { BOOK_KIND_SPECS } from '@pb/validation';
import type { BookLists } from '@pb/validation';
import { attempt, stagingMachine } from '@pb/workflows';
import { updateEach } from '../common/batch.js';
import { ProblemError } from '../common/problem.js';
import { systemStep } from '../common/system-step.js';
import { ADAPTERS, BOOK_READER, DEFINITIONS, DILIGENCE_TEMPLATES } from '../common/tokens.js';
import { requireUuid } from '../common/validate.js';
import { DbService } from '../db/db.service.js';
import type { AuditWriter } from '../db/db.service.js';
import { DocumentsService } from '../documents/documents.service.js';
import { markReplaced } from '../documents/say-of-papers.js';
import type { PaperFiling } from '../documents/documents.service.js';
import { looksLikePdf } from '../documents/receive.js';
import type { ReceivedFile } from '../documents/receive.js';
import { documentSettingsOf } from '../documents/settings.js';
import {
  IN_THE_WAY,
  NOT_FOUND,
  contentHashOf,
  importLabel,
  receiveFile,
  writeStaged,
} from '../intake/stage.js';
import { standsNowFor } from '../join/closed.js';
import { inBookCurrency } from '../portfolio/money.js';
import type { BookCurrency } from '../portfolio/money.js';
import { SuggestionDerivationService } from '../suggestions/derivation.service.js';
import { clearTheWay, takeTheirPlace } from '../take-back/set-aside.js';
import { ComparedAgain, approveRows, choicesOf, inputOf, stillSpeaks } from './approve.js';
import { WAITING, refreshStatus, rejectRows, rowsFor } from './commands.js';
import { compareRows } from './compare.js';
import type { Against } from './compare.js';
import type { Planned } from './finish.js';
import { askFirst, requireAsShown, rowOfForm, toCorrect } from './form.js';
import { keepWithFile } from './keep.js';
import { lockBook } from './lock.js';
import type { PlannedRow } from './model.js';
import { withCurrenciesTaken } from './currency-words.js';
import { withVehiclesFound } from './own-rows.js';
import { filingOf, filingOnRecord, notKept, withKnownNames } from './paper.js';
import type { RowInput } from './plan.js';
import { BookFileRefusal, NOT_READ, fileProblem } from './reader.js';
import type { BookFileReader } from './reader.js';
import { loadLists, readsKind, readsRow, whatReaderSees } from './record.js';
import type { ReaderSees } from './record.js';
import { countRecords, loadRecordOf, loadRecords } from './records.js';
import type { RecordPage } from './records.js';
import { bookSettingsOf } from './settings.js';
import type { BookDefinitions, BookSettings } from './settings.js';
import {
  asStaged,
  cellsIn,
  countEffects,
  formName,
  intakeFindingsOf,
  loadBookFile,
  loadEveryRow,
  readingToKeep,
  rowsNotShown,
  stagedRows,
  statusOf,
} from './staged.js';
import type { LoadedBookFile, StagedBookRow } from './staged.js';
import { keepFigures, movesFigures, standingsOn } from './standing.js';
import { giveTotals, holdTotals, requireNumbers } from './totals.js';
import type { HeldTotals } from './totals.js';
import type { Approval } from './work.js';
import { checkValues, legible, missingFrom } from './values.js';

/*
 * The book: the one way the team's own records are put in (decision 0041, D6). A file is read,
 * every row is checked, linked to what is on record and compared with it, staged, approved by a
 * person and written; a form is a file of one row that goes the same way in one step. Reading
 * writes nothing. What a person may not see (SEC-5.3) is found by the comparison, so it is never
 * opened twice, and is never named to them: such a row is counted and left to someone who may.
 */

interface Known {
  sees: ReaderSees;
  lists: BookLists;
}

interface ReadFile {
  rows: RowInput[];
  sheets: BookSheet[];
  findings: BookFinding[];
  /** The words of a paper, page by page. */
  pages: readonly string[];
}

/** A compared row as the staging counts it. */
interface Prepared {
  status: StagingState;
  row: PlannedRow;
}

@Injectable()
export class BookService {
  constructor(
    private readonly db: DbService,
    @Inject(ADAPTERS) private readonly adapters: AdapterSet,
    @Inject(DEFINITIONS) private readonly definitions: BookDefinitions,
    @Inject(BOOK_READER) private readonly reader: BookFileReader,
    @Inject(DILIGENCE_TEMPLATES) private readonly templates: DiligenceTemplates,
    private readonly suggestions: SuggestionDerivationService,
    private readonly documents: DocumentsService,
  ) {}

  /** The largest file one request may carry, as the body's schema takes it: that of a document. */
  maxFileBase64Chars(): number {
    return base64Chars(documentSettingsOf(this.definitions).maxFileBytes);
  }

  private settings(): BookSettings {
    return bookSettingsOf(this.definitions);
  }

  /** The book's currency, in which its totals beside a load are. */
  private currency(): BookCurrency {
    return inBookCurrency(this.definitions);
  }

  /** What every comparison is made with, beside the rows. */
  private against(sees: ReaderSees): Against {
    // Only what rows are compared with: the settings hold what a file may be and who answers a notice too.
    const { maxRows: _maxRows, settlement: _settlement, ...against } = this.settings();
    const { clock } = this.adapters;
    return { sees, ...against, today: clock.today(), zone: clock.zone };
  }

  private known(principal: Principal, requestId: string): Promise<Known> {
    return this.db.run(principal, requestId, async (tx) => ({
      sees: await whatReaderSees(tx, principal.roles),
      lists: await loadLists(tx),
    }));
  }

  /** The file as rows, each value checked again. A file that cannot be read is refused in a sentence. */
  private async readFile(body: BookUploadBody, bytes: Uint8Array, known: Known): Promise<ReadFile> {
    const { currency, maxRows } = this.settings();
    const { maxPdfBytes, maxPages } = documentSettingsOf(this.definitions);
    try {
      const reading = await this.reader.read({
        fileName: body.fileName,
        bytes,
        choices: body.choices,
        lists: known.lists,
        bookCurrency: currency,
        today: this.adapters.clock.today(),
        limits: { maxRows, maxPdfBytes, maxPages },
      });
      const rows = reading.rows.map((row, i): RowInput => {
        const checked = checkValues(row.kind, row.values, known.lists, row.cells);
        const said = [...row.findings, ...checked.findings];
        return {
          no: i + 1,
          sheet: row.sheet,
          row: row.row,
          kind: row.kind,
          values: checked.values,
          cells: row.cells,
          words: row.words,
          unsaid: row.unsaid,
          findings: [...said, ...missingFrom(row.kind, checked.values, said)],
        };
      });
      const findings = [...reading.findings];
      if (rows.length === 0 && !findings.some((f) => f.severity === 'error'))
        findings.push(NO_ROWS);
      return {
        ...legible({ rows, sheets: reading.sheets, findings }),
        pages: reading.pages ?? [],
      };
    } catch (error) {
      if (error instanceof BookFileRefusal) throw fileProblem(error);
      throw error;
    }
  }

  /**
   * Reads a file with what the person said about it. Nothing is written. One without a row is a
   * paper all the same, and comes back with what it can be kept as (D24). So does a paper that has
   * nothing to add, which is kept with no figures.
   */
  async reading(
    principal: Principal,
    requestId: string,
    body: BookUploadBody,
  ): Promise<BookReading> {
    const known = await this.known(principal, requestId);
    const bytes = Buffer.from(body.contentBase64, 'base64');
    const read = await this.readFile(body, bytes, known);
    const contentHash = contentHashOf(bytes);
    const { fileName } = body;
    const { answer, filing } = await this.db.run(principal, requestId, async (tx) => {
      const { sees } = known;
      const planned = await compareRows(tx, {
        rows: read.rows,
        names: body.choices?.names ?? [],
        sheets: body.choices?.sheets ?? [],
        ...this.against(sees),
      });
      const shown = inFileOrder(planned.rows).filter((row) => readsRow(row, sees));
      const cellsOf = cellsIn(read.sheets);
      const answer: BookReading = {
        fileName,
        contentHash,
        fileId: await takenInBefore(tx, contentHash),
        sheets: withQuestions(
          withVehiclesFound(withCurrenciesTaken(withKnownNames(read.sheets, shown), shown), shown),
          planned.asks,
        ),
        rows: shown.map((row) => ({
          id: null,
          sheet: row.sheet,
          row: row.row,
          kind: row.kind,
          title: row.title,
          values: row.values,
          ...cellsOf(row),
          links: row.links,
          effect: row.effect,
          changes: row.changes,
          findings: row.findings,
          status: 'new' as const,
        })),
        counts: countEffects(shown.map((row) => row.effect)),
        opens: planned.opens,
        findings: [
          ...read.findings,
          ...planned.findings,
          ...rowsNotShown(planned.rows.length - shown.length),
        ],
      };
      const isPaper = read.pages.length > 0;
      return { answer, filing: isPaper ? filingOnRecord(planned.rows, planned.behindWalls) : null };
    });
    if (read.rows.length > 0 && filing === null) return answer;
    const file = { fileName, bytes, contentHash, pages: read.pages };
    const keepAs = await this.documents.keepAs(principal, requestId, file, filing);
    return keepAs === null ? answer : { ...answer, keepAs };
  }

  /**
   * Takes a file in: read as above and staged for approval, once for the same content, the same
   * choices and the same reading (stage.ts). The same file with other choices is another taking in,
   * because its rows read otherwise, and so is one that a later version reads better. Added again as
   * it was, its rows with a problem are compared again: what they lacked may be on record by now. A paper that gave rows is kept as the document it is, from the
   * day it is taken in: whoever approves its figures can open it (paper.ts). What its totals should
   * be is kept beside it, also when the file is there already (totals.ts). Of readings of one file
   * the newest waits, and the earlier ones are set aside (take-back/set-aside.ts).
   */
  async take(principal: Principal, requestId: string, body: BookUploadBody): Promise<BookFile> {
    const { expected = [] } = body;
    requireNumbers(expected, 'expected');
    const known = await this.known(principal, requestId);
    const bytes = Buffer.from(body.contentBase64, 'base64');
    const fileHash = contentHashOf(bytes);
    const names = body.choices?.names ?? [];
    const isPaper = looksLikePdf(bytes);
    const read = await this.readFile(body, bytes, known);
    let planned: Planned = NOTHING_PLANNED;
    let filing: PaperFiling | null = null;
    let kept: { file: ReceivedFile; ref: DocumentRef; filing: PaperFiling } | null = null;
    let staged: StagedBookRow[] = [];
    const contentHash = takingOf(fileHash, body.choices, read.rows);
    await this.db.run(principal, requestId, (tx, audit) =>
      clearTheWay(tx, audit, principal, contentHash, new Date(this.adapters.clock.now())),
    );
    const received = await receiveFile<Prepared, IntakeFile & { book: BookFile }>(
      this.db,
      principal,
      requestId,
      {
        source: 'book',
        fileName: body.fileName,
        contentHash,
        action: 'intake.import',
        read: () => {
          // A Word file, or a PDF that was not read, has nothing to take in: it is kept instead.
          const unread = read.findings.find((finding) => finding.code === NOT_READ);
          if (unread !== undefined) throw fileProblem(new BookFileRefusal(unread.message));
          return {
            fileFindings: intakeFindingsOf(read.findings),
            templateSignature: null,
            prepare: async (tx) => {
              planned = await compareRows(tx, {
                rows: read.rows,
                names,
                sheets: body.choices?.sheets ?? [],
                ...this.against(known.sees),
              });
              if (isPaper) filing = filingOf(planned.rows, planned.behindWalls, isThere);
              return planned.rows.map((row) => ({ status: statusOf(row), row }));
            },
            reading: () =>
              readingToKeep(
                fileHash,
                // Everyone who opens the file reads this: a row behind a wall settles nothing in it.
                planned.behindWalls.size > 0
                  ? read.sheets
                  : withKnownNames(read.sheets, planned.rows),
                [
                  ...read.findings,
                  ...planned.findings,
                  ...(isPaper && filing === null ? notKept(planned.rows, planned.behindWalls) : []),
                ],
                planned.behindWalls.size > 0,
              ),
            keep: async () => {
              if (filing === null) return;
              const file = paperFile(body.fileName, bytes, fileHash);
              kept = { file, ref: await this.documents.keep(file), filing };
            },
          };
        },
        insertRows: async (tx, fileId, prepared, audit) => {
          const rows = stagedRows(
            fileId,
            prepared.map((p) => p.row),
            names,
          );
          await writeStaged(tx, schema.intakeRow, rows, []);
          staged = rows.map(asStaged);
          if (kept !== null)
            await this.documents.filePaper(tx, audit, principal, {
              ...kept,
              from: { intakeFileId: fileId },
            });
          const at = new Date(this.adapters.clock.now());
          await takeTheirPlace(tx, audit, principal, { fileId, fileHash, at });
          return {};
        },
        load: async (tx, fileId) => {
          const loaded = await loadBookFile(tx, fileId, staged);
          return loaded === null ? null : { ...loaded.header.file, book: loaded.book };
        },
      },
    );
    const { duplicate, counts } = received;
    let { book } = received;
    // Given by whoever sees every row, or not at all: the page offers it to nobody else.
    if (expected.length > 0 && book.rows.length === received.rowCount)
      book = await this.totals(principal, requestId, book.id, { totals: expected });
    if (duplicate && counts.flagged > 0)
      book = await this.compareAgain(principal, requestId, book.id, read.rows);
    return { ...book, duplicate };
  }

  /** Keeps what totals of a file should be, for everyone who opens it. */
  async totals(
    principal: Principal,
    requestId: string,
    fileId: string,
    { totals }: BookTotalsBody,
  ): Promise<BookFile> {
    requireUuid(fileId, NOT_FOUND);
    return this.db.run(principal, requestId, async (tx, audit) => {
      await lockBook(tx);
      const loaded = await mustLoad(tx, fileId);
      const at = new Date(this.adapters.clock.now());
      await giveTotals(tx, audit, principal, loaded, totals, at);
      return (await mustLoad(tx, fileId, loaded.rows)).book;
    });
  }

  /** A file taken in, with every row the caller may read. */
  async file(principal: Principal, requestId: string, fileId: string): Promise<BookFile> {
    requireUuid(fileId, NOT_FOUND);
    return this.db.run(principal, requestId, async (tx, audit) => {
      const { book } = await mustLoad(tx, fileId);
      await audit({ action: 'intake_file.read', entity: 'stg.intake_file', entityId: fileId });
      return book;
    });
  }

  /**
   * approve writes the rows named, or every row that waits and the caller may approve; reject turns
   * them down for good, with a reason. Rows whose comparison no longer holds are compared again,
   * so the person sees what approving them would do now.
   */
  async command(
    principal: Principal,
    requestId: string,
    fileId: string,
    body: BookCommandBody,
  ): Promise<BookFile> {
    requireUuid(fileId, NOT_FOUND);
    try {
      return await this.db.run(principal, requestId, async (tx, audit) => {
        await lockBook(tx);
        const loaded = await mustLoad(tx, fileId);
        const at = new Date(this.adapters.clock.now());
        const { rows, details = {} } =
          body.command === 'approve'
            ? await this.approve(tx, audit, principal, loaded, body, at)
            : { rows: await rejectRows(tx, principal, loaded.rows, body, at) };
        if (rows > 0) await refreshStatus(tx, principal, fileId);
        await audit({
          action: `intake.${body.command}`,
          entity: 'stg.intake_file',
          entityId: fileId,
          ...(body.reason === undefined ? {} : { reason: body.reason }),
          details: { fileName: loaded.book.fileName, rows, ...details },
        });
        return (await mustLoad(tx, fileId, loaded.rows)).book;
      });
    } catch (error) {
      if (error instanceof ComparedAgain) await this.compareAgain(principal, requestId, fileId);
      throw error;
    }
  }

  private async approve(
    tx: Tx,
    audit: AuditWriter,
    principal: Principal,
    loaded: LoadedBookFile,
    body: BookCommandBody,
    at: Date,
  ): Promise<{ rows: number; details?: HeldTotals['details'] }> {
    const approver = principal.roles.includes('approver');
    const taking = rowsFor(
      loaded.rows,
      body.rowIds,
      (row) =>
        // "All" is every row that waits for this person: a locked value waits for an approver, and
        // a base case for the deal team.
        row.status === 'validated' &&
        (approver || !row.payload.needsApprover) &&
        mayRecordKind(row.payload.kind, principal.roles),
    );
    if (taking.length === 0) return { rows: 0 };
    const held = holdTotals(loaded, body.reason, principal, at);
    const { fileHash } = loaded;
    const documentId = fileHash === null ? null : await this.documents.holding(tx, fileHash);
    const file = { ...loaded.header.file, documentId };
    const against = this.against(await whatReaderSees(tx, principal.roles));
    const { today: asOf } = against;
    // A form shows its one record as it is now; what a file did to the book is kept with the file.
    const before =
      loaded.source === 'book' && movesFigures(taking.map((row) => row.payload.kind))
        ? await standingsOn(tx, asOf, this.currency())
        : null;
    const every = await loadEveryRow(tx, loaded);
    const taken = await approveRows(tx, audit, {
      principal,
      file,
      every,
      taking,
      reason: body.reason ?? importLabel(file),
      given: body.reason ?? null,
      at,
      suggestions: this.suggestions,
      settlement: this.settings().settlement,
      templates: this.templates,
      against,
    });
    // A paper may be for a position its own rows open: it belongs to that one from now on.
    if (fileHash !== null && documentId !== null && taking.length === every.length) {
      const filing = filingOf(taken.rows, taken.behindWalls, () => true);
      if (filing !== null)
        await this.documents.linkPaper(tx, audit, fileHash, filing.links, {
          intakeFileId: file.id,
        });
    }
    // Another paper gave the same figures before: with these in their place it is out of force.
    if (fileHash !== null && documentId !== null)
      await markReplaced(tx, audit, principal, fileHash, { intakeFileId: file.id });
    const keep = (part: 'expected' | 'figures', value: object): Promise<void> =>
      keepWithFile(tx, principal, file.id, part, value);
    if (held.totals !== null) await keep('expected', held.totals);
    if (before !== null) {
      const now = { at: at.toISOString(), asOf };
      const since = await standingsOn(tx, asOf, this.currency());
      await keep('figures', keepFigures(loaded.figures, before, since, now));
    }
    return { rows: taking.length, details: held.details };
  }

  /**
   * The rows of a file that still wait, compared with the record as it has become. One that had a
   * problem and has none any more waits for approval like the others. A row the person may not read
   * stays as it is: what was asked about it is for whoever reads what it names.
   *
   * `read` are the rows of the same file added again. One kept before migration 0101 does not say
   * that its currency was only taken for it, and they do.
   */
  private async compareAgain(
    principal: Principal,
    requestId: string,
    fileId: string,
    read: readonly RowInput[] = [],
  ): Promise<BookFile> {
    return this.db.run(principal, requestId, async (tx, audit) => {
      await lockBook(tx);
      const loaded = await mustLoad(tx, fileId);
      const theirs = new Set(loaded.rows.map((row) => row.id));
      const every = (await loadEveryRow(tx, loaded)).filter(stillSpeaks);
      const names = choicesOf(every);
      const unsaid = new Map(read.map((row) => [row.no, row.unsaid]));
      const planned = await compareRows(tx, {
        rows: every.map((row) => {
          const input = inputOf(row);
          return { ...input, unsaid: input.unsaid ?? unsaid.get(row.no) };
        }),
        names,
        ...this.against(await whatReaderSees(tx, principal.roles)),
      });
      const now = new Map(stagedRows(fileId, planned.rows, names).map((row) => [row.rowNo, row]));
      const { ok: maySettle } = attempt(stagingMachine, 'flagged', 'revalidate', {
        actorId: principal.userId,
        actorRoles: principal.roles,
        record: { comparedAgain: true },
      });
      const items = every.flatMap((row) => {
        const again = now.get(row.no);
        if (again === undefined || !theirs.has(row.id) || !WAITING.includes(row.status)) return [];
        // A row that no longer reads well keeps what was shown; approving it says what is wrong.
        if (row.status === 'flagged' ? !maySettle : again.status === 'flagged') return [];
        const { status, targetId: target, payload, diff, validation } = again;
        return [{ id: row.id, was: row.status, status, target, payload, diff, validation }];
      });
      await systemStep(tx, principal, () =>
        updateEach(
          tx,
          (list) => sql`
            update stg.intake_row r
               set status = x.status, target_id = x.target, payload = x.payload, diff = x.diff,
                 validation = x.validation
              from jsonb_to_recordset(${list})
                as x(id uuid, was stg.staging_status, status stg.staging_status, target uuid,
                  payload jsonb, diff jsonb, validation jsonb)
             where r.id = x.id and r.status = x.was
            returning r.id`,
          items,
        ),
      );
      const settled = items.filter(({ was, status }) => was !== status).length;
      if (settled > 0) {
        await refreshStatus(tx, principal, fileId);
        await audit({
          action: 'intake.revalidate',
          entity: 'stg.intake_file',
          entityId: fileId,
          details: { fileName: loaded.book.fileName, rows: settled },
        });
      }
      const changed = new Set(items.map(({ id }) => id));
      const asTheyWere = loaded.rows.filter(({ id }) => !changed.has(id));
      return (await mustLoad(tx, fileId, asTheyWere)).book;
    });
  }

  /** One record from a form, new or changed: staged and approved in one transaction. */
  async entry(principal: Principal, requestId: string, body: BookEntryBody): Promise<BookFile> {
    const { kind, recordId } = body;
    if (recordId !== undefined) requireUuid(recordId, NO_RECORD);
    return this.db.run(principal, requestId, async (tx, audit) => {
      await lockBook(tx);
      const lists = await loadLists(tx);
      const { zone } = this.adapters.clock;
      const held =
        recordId === undefined ? null : await loadRecordOf(tx, kind, recordId, lists, zone);
      if (recordId !== undefined && held === null)
        throw await notThere(tx, kind, recordId, lists, zone);
      const against = this.against(await whatReaderSees(tx, principal.roles));
      const names = body.names ?? [];
      const form = formName(kind);
      const planned = await compareRows(tx, {
        rows: [
          {
            no: 1,
            sheet: form,
            row: 1,
            kind,
            recordId: recordId ?? null,
            cells: {},
            ...rowOfForm({ kind, sent: body.values, held: held?.values ?? null }, lists),
          },
        ],
        names,
        isForm: true,
        ...against,
      });
      const row = planned.rows[0];
      if (row === undefined) throw new Error('the form was not compared');
      if (held !== null) requireAsShown(body.shown ?? {}, held.values, row.changes);
      const shown = readsRow(row, against.sees);
      // What a person outside a wall cannot settle is not said to them: the form waits for someone who may.
      if (shown && row.effect === 'problem') throw toCorrect(row.findings);
      if (shown && body.confirmed !== true) askFirst(row, body.values);
      const staged = await this.stageEntry(tx, principal, row, planned, names, form);
      const { id, fileName } = staged.file;
      if (shown && row.effect !== 'problem') {
        await approveRows(tx, audit, {
          principal,
          file: staged.file,
          every: [staged.row],
          taking: [staged.row],
          reason: body.reason ?? importLabel(staged.file),
          given: body.reason ?? null,
          at: new Date(this.adapters.clock.now()),
          suggestions: this.suggestions,
          settlement: this.settings().settlement,
          templates: this.templates,
          planned,
          against,
        });
        await refreshStatus(tx, principal, id);
      }
      await audit({
        action: 'intake.enter',
        entity: 'stg.intake_file',
        entityId: id,
        ...(body.reason === undefined ? {} : { reason: body.reason }),
        details: { fileName, kind },
      });
      return (await mustLoad(tx, id, [staged.row])).book;
    });
  }

  /** The form as a file of one row, received from the person. */
  private async stageEntry(
    tx: Tx,
    principal: Principal,
    row: PlannedRow,
    planned: Planned,
    names: BookEntryBody['names'] & object,
    fileName: string,
  ): Promise<{ file: Approval['file']; row: StagedBookRow }> {
    const id = randomUUID();
    const [staged] = stagedRows(id, [row], names);
    if (staged === undefined) throw new Error('the form was not staged');
    await systemStep(tx, principal, async () => {
      await tx.insert(schema.intakeFile).values({
        id,
        source: 'entry',
        fileName,
        // Every form is its own: two people may enter the same thing, and both are kept.
        contentHash: contentHashOf(id),
        receivedBy: principal.userId,
        rowCount: 1,
        status: statusOf(row),
        findings: [],
        reading: { sheets: [], findings: planned.findings },
      });
      await writeStaged(tx, schema.intakeRow, [staged], []);
    });
    return { file: { id, source: 'entry', fileName, documentId: null }, row: asStaged(staged) };
  }

  /** How many records of each kind are on record. A kind the person does not read is left out, never none. */
  async counts(principal: Principal, requestId: string): Promise<BookRecordCounts> {
    const { kinds } = await this.db.run(principal, requestId, countRecords);
    return { kinds: kinds.filter(({ kind }) => readsKind(kind, principal.roles)) };
  }

  /** What is on record of a kind, as the forms show it. */
  async records(
    principal: Principal,
    requestId: string,
    kind: BookKind,
    page: RecordPage,
  ): Promise<BookRecordList> {
    if (!readsKind(kind, principal.roles))
      throw new ProblemError(
        403,
        'forbidden',
        `Only an approver or an auditor reads the ${BOOK_KIND_SPECS[kind].plural.toLowerCase()}`,
      );
    return this.db.run(principal, requestId, async (tx) =>
      loadRecords(tx, kind, page, await loadLists(tx), this.adapters.clock.zone),
    );
  }
}

const NO_RECORD = 'Record not found';

/** Nothing is on record under this id. One that was joined with another since is told where it went. */
async function notThere(
  tx: Tx,
  kind: BookKind,
  recordId: string,
  lists: BookLists,
  zone: string,
): Promise<ProblemError> {
  const now = (await standsNowFor(tx, [recordId])).get(recordId);
  // Read as the person who asks: of one they may not see, nothing is said.
  const stays = now === undefined ? null : await loadRecordOf(tx, kind, now, lists, zone);
  return new ProblemError(
    404,
    'not-found',
    stays === null
      ? NO_RECORD
      : `This one was joined with another record since (${stays.title}), and the two are one now. Open that one and enter it there.`,
  );
}

const NO_ROWS: BookFinding = {
  code: 'no_rows',
  severity: 'error',
  message:
    'No row of this file was read as a record. Say what its sheets hold, or add another file.',
  field: null,
  cell: null,
};

const NOTHING_PLANNED: Planned = {
  rows: [],
  opens: [],
  findings: [],
  asks: [],
  behindWalls: new Map(),
};

/**
 * What the comparison asks about each sheet, after what the reader asks. It is asked while the file
 * is read and not kept with it: left open, it is asked with the next file.
 */
const withQuestions = (sheets: readonly BookSheet[], asks: Planned['asks']): BookSheet[] =>
  sheets.map((sheet) => ({
    ...sheet,
    needs: [
      ...sheet.needs,
      ...asks.flatMap(({ sheet: name, ...need }) => (name === sheet.name ? [need] : [])),
    ],
  }));

const isThere = (record: { onRecord: boolean }): boolean => record.onRecord;

/** A PDF under the name it was added with. One whose name says something else is still a PDF. */
const paperFile = (name: string, bytes: Uint8Array, contentHash: string): ReceivedFile => ({
  name: documentFileEnding(name) === 'pdf' ? name : `${name}.pdf`,
  ending: 'pdf',
  bytes,
  contentHash,
});

const inFileOrder = (rows: readonly PlannedRow[]): PlannedRow[] =>
  [...rows].sort((a, b) => a.no - b.no);

async function mustLoad(
  tx: Tx,
  fileId: string,
  known: readonly StagedBookRow[] = [],
): Promise<LoadedBookFile> {
  const loaded = await loadBookFile(tx, fileId, known);
  if (loaded === null) throw new ProblemError(404, 'not-found', NOT_FOUND);
  return loaded;
}

/**
 * What makes a taking in the same one: the file, what the person said about it, and what was read
 * of it. A version that reads a paper better finds other figures in the same bytes, and those are
 * not in the book: by the file alone it would be answered as taken in before, with the old ones.
 */
const takingOf = (
  fileHash: string,
  choices: BookUploadBody['choices'],
  rows: readonly RowInput[],
): string =>
  contentHashOf(
    canonicalJson([
      fileHash,
      choices ?? {},
      rows.map(({ sheet, row, kind, values, findings = [] }) => [
        sheet,
        row,
        kind,
        Object.fromEntries(Object.entries(values).filter(([, value]) => (value ?? null) !== null)),
        findings.map(({ code, field }) => [code, field]),
      ]),
    ]),
  );

/**
 * The newest taking in of the same file that waits or has rows in the book, whatever was said about
 * it then. One that was taken back in part, or set aside once some of it was added, is in the book
 * with the rest.
 */
async function takenInBefore(tx: Tx, fileHash: string): Promise<string | null> {
  const f = schema.intakeFile;
  const isInTheBook = sql`exists (select 1 from stg.intake_row r
    where r.intake_file_id = stg.intake_file.id and r.status = 'promoted' and r.taken_out_by is null)`;
  const found = await tx
    .select({ id: f.id })
    .from(f)
    .where(
      and(
        eq(f.source, 'book'),
        sql`${f.reading} ->> 'fileHash' = ${fileHash}`,
        or(IN_THE_WAY, isInTheBook),
      ),
    )
    .orderBy(desc(f.receivedAt), desc(f.id))
    .limit(1);
  return found[0]?.id ?? null;
}
