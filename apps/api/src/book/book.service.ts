import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { and, desc, eq, sql } from 'drizzle-orm';
import type { AdapterSet, Principal } from '@pb/adapters';
import { canonicalJson } from '@pb/contracts';
import type {
  BookCommandBody,
  BookEntryBody,
  BookFile,
  BookFinding,
  BookKind,
  BookReading,
  BookRecordList,
  BookSheet,
  BookUploadBody,
  BookValues,
  IntakeFile,
  StagingState,
} from '@pb/contracts';
import { schema } from '@pb/db';
import type { Tx } from '@pb/db';
import { emptyCounts, fileStatusOf } from '@pb/validation';
import type { BookLists } from '@pb/validation';
import { attempt, stagingMachine } from '@pb/workflows';
import { ProblemError, workflowProblem } from '../common/problem.js';
import { systemStep } from '../common/system-step.js';
import { ADAPTERS, BOOK_READER, DEFINITIONS } from '../common/tokens.js';
import { requireUuid } from '../common/validate.js';
import { DbService } from '../db/db.service.js';
import type { AuditWriter } from '../db/db.service.js';
import {
  NOT_FOUND,
  contentHashOf,
  countsByFile,
  importLabel,
  receiveFile,
  writeStaged,
} from '../intake/stage.js';
import { SuggestionDerivationService } from '../suggestions/derivation.service.js';
import { ComparedAgain, approveRows, choicesOf, inputOf, stillSpeaks } from './approve.js';
import { compareRows } from './compare.js';
import type { Planned } from './finish.js';
import type { PlannedRow } from './model.js';
import type { RowInput } from './plan.js';
import { BookFileRefusal, fileProblem } from './reader.js';
import type { BookFileReader } from './reader.js';
import { loadLists, readsAll, whatReaderSees } from './record.js';
import type { ReaderSees } from './record.js';
import { loadRecordOf, loadRecords } from './records.js';
import type { RecordPage } from './records.js';
import { bookSettingsOf } from './settings.js';
import type { BookSettings } from './settings.js';
import {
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
import { updateEach } from './work.js';
import { checkValues, missingFrom } from './values.js';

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
}

/** A compared row as the staging counts it. */
interface Prepared {
  status: StagingState;
  row: PlannedRow;
}

/** Commands and forms of the book run one at a time, so each is compared with what the one before it wrote. */
const BOOK_LOCK = 'pb.book';

@Injectable()
export class BookService {
  constructor(
    private readonly db: DbService,
    @Inject(ADAPTERS) private readonly adapters: AdapterSet,
    @Inject(DEFINITIONS) private readonly definitions: { book?: unknown },
    @Inject(BOOK_READER) private readonly reader: BookFileReader,
    private readonly suggestions: SuggestionDerivationService,
  ) {}

  /** The largest file one request may carry, as the body's schema takes it. */
  maxFileBase64Chars(): number {
    return this.settings().maxBase64Chars;
  }

  private settings(): BookSettings {
    return bookSettingsOf(this.definitions);
  }

  /** What every comparison is made with, beside the rows. */
  private against(sees: ReaderSees): { sees: ReaderSees; currency: string; today: string } {
    return { sees, currency: this.settings().currency, today: this.adapters.clock.today() };
  }

  private known(principal: Principal, requestId: string): Promise<Known> {
    return this.db.run(principal, requestId, async (tx) => ({
      sees: await whatReaderSees(tx),
      lists: await loadLists(tx),
    }));
  }

  /** The file as rows, each value checked again. A file that cannot be read is refused in a sentence. */
  private async readFile(body: BookUploadBody, bytes: Uint8Array, known: Known): Promise<ReadFile> {
    const { currency, maxRows } = this.settings();
    try {
      const grids = await this.reader.grids({ fileName: body.fileName, bytes });
      const reading = this.reader.read({
        fileName: body.fileName,
        grids,
        choices: body.choices,
        lists: known.lists,
        bookCurrency: currency,
        limits: { maxRows },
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
          findings: [...said, ...missingFrom(row.kind, checked.values, said)],
        };
      });
      const findings = [...reading.findings];
      if (rows.length === 0 && !findings.some((f) => f.severity === 'error'))
        findings.push(NO_ROWS);
      return { rows, sheets: reading.sheets, findings };
    } catch (error) {
      if (error instanceof BookFileRefusal) throw fileProblem(error);
      throw error;
    }
  }

  /** Reads a file with what the person said about it. Nothing is written. */
  async reading(
    principal: Principal,
    requestId: string,
    body: BookUploadBody,
  ): Promise<BookReading> {
    const known = await this.known(principal, requestId);
    const bytes = Buffer.from(body.contentBase64, 'base64');
    const read = await this.readFile(body, bytes, known);
    return this.db.run(principal, requestId, async (tx) => {
      const { sees } = known;
      const planned = await compareRows(tx, {
        rows: read.rows,
        names: body.choices?.names ?? [],
        ...this.against(sees),
      });
      const shown = inFileOrder(planned.rows).filter((row) => readsAll(row.about, sees));
      const contentHash = contentHashOf(bytes);
      return {
        fileName: body.fileName,
        contentHash,
        fileId: await takenInBefore(tx, contentHash),
        sheets: read.sheets,
        rows: shown.map((row) => ({
          id: null,
          sheet: row.sheet,
          row: row.row,
          kind: row.kind,
          title: row.title,
          values: row.values,
          links: row.links,
          effect: row.effect,
          changes: row.changes.map(({ derived: _derived, ...change }) => change),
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
    });
  }

  /**
   * Takes a file in: read as above and staged for approval, once for the same content and the same
   * choices (stage.ts). The same file with other choices is another taking in, because its rows
   * read otherwise.
   */
  async take(principal: Principal, requestId: string, body: BookUploadBody): Promise<BookFile> {
    const known = await this.known(principal, requestId);
    const bytes = Buffer.from(body.contentBase64, 'base64');
    const fileHash = contentHashOf(bytes);
    const names = body.choices?.names ?? [];
    const received = await receiveFile<Prepared, IntakeFile & { book: BookFile }>(
      this.db,
      principal,
      requestId,
      {
        source: 'book',
        fileName: body.fileName,
        contentHash: contentHashOf(`${fileHash}\n${canonicalJson(body.choices ?? {})}`),
        action: 'intake.import',
        read: async () => {
          const read = await this.readFile(body, bytes, known);
          let planned: Planned = { rows: [], opens: [], findings: [], walled: false };
          return {
            fileFindings: intakeFindingsOf(read.findings),
            templateSignature: null,
            prepare: async (tx) => {
              planned = await compareRows(tx, {
                rows: read.rows,
                names,
                ...this.against(known.sees),
              });
              return planned.rows.map((row) => ({ status: statusOf(row), row }));
            },
            reading: () =>
              readingToKeep(
                fileHash,
                read.sheets,
                [...read.findings, ...planned.findings],
                planned.walled,
              ),
          };
        },
        insertRows: async (tx, fileId, prepared) => {
          const rows = stagedRows(
            fileId,
            prepared.map((p) => p.row),
            names,
          );
          await writeStaged(tx, schema.intakeRow, rows, []);
          return {};
        },
        load: async (tx, fileId) => {
          const loaded = await loadBookFile(tx, fileId);
          return loaded === null ? null : { ...loaded.header.file, book: loaded.book };
        },
      },
    );
    return { ...received.book, duplicate: received.duplicate };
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
        const rows =
          body.command === 'approve'
            ? await this.approve(tx, audit, principal, loaded, body, at)
            : await reject(tx, principal, loaded, body, at);
        if (rows > 0) await refreshStatus(tx, principal, fileId);
        await audit({
          action: `intake.${body.command}`,
          entity: 'stg.intake_file',
          entityId: fileId,
          ...(body.reason === undefined ? {} : { reason: body.reason }),
          details: { fileName: loaded.book.fileName, rows },
        });
        return (await mustLoad(tx, fileId)).book;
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
  ): Promise<number> {
    const approver = principal.roles.includes('approver');
    const taking = rowsFor(
      loaded.rows,
      body.rowIds,
      ['validated', 'flagged'],
      (row) =>
        // "All" is every row that waits for this person: a locked value waits for an approver.
        row.status === 'validated' && (approver || !row.payload.needsApprover),
    );
    if (taking.length === 0) return 0;
    const { id, fileName } = loaded.book;
    await approveRows(tx, audit, {
      principal,
      file: { id, fileName },
      every: await loadEveryRow(tx, id),
      taking,
      reason: body.reason ?? importLabel(loaded.header.file),
      given: body.reason ?? null,
      at,
      suggestions: this.suggestions,
      ...this.against(await whatReaderSees(tx)),
    });
    return taking.length;
  }

  /** The rows of a file that still wait, compared with the record as it has become. */
  private async compareAgain(
    principal: Principal,
    requestId: string,
    fileId: string,
  ): Promise<void> {
    await this.db.run(principal, requestId, async (tx) => {
      await lockBook(tx);
      const every = (await loadEveryRow(tx, fileId)).filter(stillSpeaks);
      const names = choicesOf(every);
      const planned = await compareRows(tx, {
        rows: every.map(inputOf),
        names,
        ...this.against(await whatReaderSees(tx)),
      });
      const now = new Map(stagedRows(fileId, planned.rows, names).map((row) => [row.rowNo, row]));
      const items = every.flatMap((row) => {
        const again = now.get(row.no);
        // A row that no longer reads well keeps what was shown; approving it says what is wrong.
        return row.status === 'validated' && again?.status === 'validated'
          ? [{ id: row.id, payload: again.payload, diff: again.diff, validation: again.validation }]
          : [];
      });
      await systemStep(tx, principal, () =>
        updateEach(
          tx,
          (list) => sql`
            update stg.intake_row r
               set payload = x.payload, diff = x.diff, validation = x.validation
              from jsonb_to_recordset(${list}) as x(id uuid, payload jsonb, diff jsonb, validation jsonb)
             where r.id = x.id and r.status = 'validated'
            returning r.id`,
          items,
        ),
      );
    });
  }

  /** One record from a form, new or changed: staged and approved in one transaction. */
  async entry(principal: Principal, requestId: string, body: BookEntryBody): Promise<BookFile> {
    const { kind, recordId } = body;
    if (recordId !== undefined) requireUuid(recordId, NO_RECORD);
    return this.db.run(principal, requestId, async (tx, audit) => {
      await lockBook(tx);
      const lists = await loadLists(tx);
      const held = recordId === undefined ? null : await loadRecordOf(tx, kind, recordId, lists);
      if (recordId !== undefined && held === null)
        throw new ProblemError(404, 'not-found', NO_RECORD);
      const given = Object.keys(body.values);
      const checked = checkValues(kind, body.values, lists);
      // What a form leaves out stays as the record has it, so it need not send what does not change.
      const values: BookValues = {
        ...(held === null ? checked.values : held.values),
        ...Object.fromEntries(given.map((key) => [key, checked.values[key] ?? null])),
      };
      const findings = [...checked.findings, ...missingFrom(kind, values, checked.findings)];
      const against = this.against(await whatReaderSees(tx));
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
            given: new Set(given),
            values,
            cells: {},
            findings,
          },
        ],
        names,
        ...against,
      });
      const row = planned.rows[0];
      if (row === undefined) throw new Error('the form was not compared');
      const shown = readsAll(row.about, against.sees);
      // What a person outside a wall cannot settle is not said to them: the form waits for someone who may.
      if (shown && row.effect === 'problem') throw toCorrect(row.findings);
      const staged = await this.stageEntry(tx, principal, row, planned, names, form);
      const { id, fileName } = staged.file;
      if (shown && row.effect !== 'problem') {
        await approveRows(tx, audit, {
          principal,
          file: staged.file,
          every: [staged.row],
          taking: [staged.row],
          reason: body.reason ?? importLabel({ source: 'entry', fileName }),
          given: body.reason ?? null,
          at: new Date(this.adapters.clock.now()),
          suggestions: this.suggestions,
          planned,
          ...against,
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
      return (await mustLoad(tx, id)).book;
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
  ): Promise<{ file: { id: string; fileName: string }; row: StagedBookRow }> {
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
    const every = await loadEveryRow(tx, id);
    const only = every[0];
    if (only === undefined) throw new Error('the form was not staged');
    return { file: { id, fileName }, row: only };
  }

  /** What is on record of a kind, as the forms show it. */
  async records(
    principal: Principal,
    requestId: string,
    kind: BookKind,
    page: RecordPage,
  ): Promise<BookRecordList> {
    return this.db.run(principal, requestId, async (tx) =>
      loadRecords(tx, kind, page, await loadLists(tx)),
    );
  }
}

const NO_RECORD = 'Record not found';

const NO_ROWS: BookFinding = {
  code: 'no_rows',
  severity: 'error',
  message:
    'No row of this file was read as a record. Say what its sheets hold, or add another file.',
  field: null,
  cell: null,
};

const inFileOrder = (rows: readonly PlannedRow[]): PlannedRow[] =>
  [...rows].sort((a, b) => a.no - b.no);

const lockBook = (tx: Tx): Promise<unknown> =>
  tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${BOOK_LOCK}, 0))`);

async function mustLoad(tx: Tx, fileId: string): Promise<LoadedBookFile> {
  const loaded = await loadBookFile(tx, fileId);
  if (loaded === null) throw new ProblemError(404, 'not-found', NOT_FOUND);
  return loaded;
}

/** The newest taking in of the same file, whatever was said about it then. */
async function takenInBefore(tx: Tx, fileHash: string): Promise<string | null> {
  const f = schema.intakeFile;
  const found = await tx
    .select({ id: f.id })
    .from(f)
    .where(and(eq(f.source, 'book'), sql`${f.reading} ->> 'fileHash' = ${fileHash}`))
    .orderBy(desc(f.receivedAt), desc(f.id))
    .limit(1);
  return found[0]?.id ?? null;
}

/**
 * The rows a command is for: the ones named, each a row of this file the person sees that has not
 * been decided on, or every row that waits for them. A row they do not see is refused like one of
 * another file.
 */
function rowsFor(
  rows: readonly StagedBookRow[],
  rowIds: readonly string[] | undefined,
  waiting: readonly StagingState[],
  waitsForThem: (row: StagedBookRow) => boolean,
): StagedBookRow[] {
  if (rowIds === undefined) return rows.filter(waitsForThem);
  const byId = new Map(rows.map((row) => [row.id, row]));
  return [...new Set(rowIds)].map((id) => {
    const row = byId.get(id);
    if (row === undefined || !waiting.includes(row.status))
      throw new ProblemError(400, 'validation', 'Invalid rowIds', [
        {
          path: 'rowIds',
          message: 'Every row must belong to this file and still wait for a decision',
        },
      ]);
    return row;
  });
}

async function reject(
  tx: Tx,
  principal: Principal,
  loaded: LoadedBookFile,
  body: BookCommandBody,
  at: Date,
): Promise<number> {
  const waiting: StagingState[] = ['validated', 'flagged'];
  const decide = (status: StagingState) =>
    attempt(stagingMachine, status, 'reject', {
      actorId: principal.userId,
      actorRoles: principal.roles,
      ...(body.reason === undefined ? {} : { reason: body.reason }),
      record: {},
    });
  const rows = rowsFor(loaded.rows, body.rowIds, waiting, (row) => {
    const decided = waiting.includes(row.status) ? decide(row.status) : null;
    // A row this role does not decide on is left; a reason that is missing is said below.
    return decided !== null && (decided.ok || decided.code === 'precondition');
  });
  for (const status of new Set(rows.map((row) => row.status))) {
    const decided = decide(status);
    if (!decided.ok) throw workflowProblem(decided);
  }
  const { userId } = principal;
  const written = await systemStep(tx, principal, () =>
    updateEach(
      tx,
      (list) => sql`
        update stg.intake_row r
           set status = 'rejected', decision = ${body.reason ?? null}, reviewer_id = ${userId}::uuid,
               decided_at = ${at.toISOString()}::timestamptz
          from jsonb_to_recordset(${list}) as x(id uuid)
         where r.id = x.id and r.status in ('validated', 'flagged')
        returning r.id`,
      rows.map(({ id }) => ({ id })),
    ),
  );
  if (written !== rows.length)
    throw new ProblemError(
      409,
      'conflict',
      'Someone else approved or rejected one of these rows first. Open the file again.',
    );
  return rows.length;
}

/** The status of the file from its rows, as every intake derives it. */
async function refreshStatus(tx: Tx, principal: Principal, fileId: string): Promise<void> {
  const counts = (await countsByFile(tx, [fileId])).get(fileId) ?? emptyCounts();
  await systemStep(tx, principal, async () => {
    await tx
      .update(schema.intakeFile)
      .set({ status: fileStatusOf(counts) })
      .where(eq(schema.intakeFile.id, fileId));
  });
}

/** What a form has to have corrected, each beside its field. Nothing of it was kept. */
function toCorrect(findings: readonly BookFinding[]): ProblemError {
  const errors = findings
    .filter((f) => f.severity === 'error')
    .map((f) => ({ path: f.field === null ? 'values' : `values.${f.field}`, message: f.message }));
  return new ProblemError(
    400,
    'validation',
    errors.length === 1 ? errors[0]?.message : 'Some of what was entered needs another look.',
    errors,
  );
}
