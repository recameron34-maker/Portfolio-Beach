import { randomUUID } from 'node:crypto';
import { and, asc, eq, inArray, ne, sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import {
  bookChange,
  bookEffect,
  bookFinding,
  bookKind,
  bookLink,
  bookNameChoice,
  bookSheet,
  bookTotalKept,
  bookValues,
} from '@pb/contracts';
import type {
  BookChange,
  BookCounts,
  BookFile,
  BookFinding,
  BookKind,
  BookNameChoice,
  BookRow,
  BookSheet,
  BookTotalKept,
  IntakeFinding,
  StagingState,
} from '@pb/contracts';
import { asSystemActor, schema } from '@pb/db';
import type { Tx } from '@pb/db';
import { BOOK_KIND_SPECS, normalizeName, pageOfPlace } from '@pb/validation';
import { z } from 'zod';
import type { NamedKind } from '../audit/records.js';
import { inChunks } from '../common/batch.js';
import { plural } from '../common/format.js';
import { otherPapersOf } from '../documents/other-papers.js';
import { loadHeader } from '../intake/stage.js';
import type { FileHeader } from '../intake/stage.js';
import { TABLE_OF_RELATION } from './client-columns.js';
import { withCurrenciesTaken } from './currency-words.js';
import { FIGURE_KINDS } from './model.js';
import type { PlannedRow, Text, Walled } from './model.js';
import { outcomeOf } from './outcome.js';
import type { Outcome } from './outcome.js';
import { pageOf } from './paper.js';
import { figuresShown, keptFigures } from './standing.js';
import type { KeptFigures } from './standing.js';
import { withNames } from './totals.js';

/*
 * A row of the book in the staging tables: what it says, what it is linked to and what it would
 * change, as the person was shown it, and back again. The records behind walls a row is about are
 * on it (payload.about), and the row's own policy keeps it from whoever may not read one of them
 * (migration 0055).
 */

/** The two sources of the book in stg.intake_file. */
export const BOOK_SOURCES = ['book', 'entry'] as const;
export type BookSource = (typeof BOOK_SOURCES)[number];

/** The table a row of each kind writes first (stg.intake_row.target_entity). */
export const TARGET_ENTITY: Readonly<Record<BookKind, NamedKind>> = {
  vehicle: 'core.vehicle',
  client: 'core.client',
  sponsor: 'core.sponsor',
  fund: 'core.sponsor_fund',
  company: 'core.portfolio_company',
  client_commitment: 'core.lp_commitment',
  commitment: 'core.commitment',
  holding: 'core.investment',
  fund_holding: 'core.fund_holding',
  security: 'mon.security_class_version',
  security_right: 'mon.security_right',
  cash_flow: 'mon.cash_flow',
  mark: 'mon.valuation',
  statement: 'mon.position_statement',
  quarter: 'mon.quarterly_performance',
  notice: 'mon.capital_notice',
  contact: 'rel.contact',
  deal: 'deal.opportunity',
  base_case: 'mon.underwriting_case',
  base_case_year: 'mon.underwriting_case_point',
  commitment_plan: 'mon.pacing_plan',
  restricted_name: 'core.restricted_name',
  exchange_rate: 'core.exchange_rate',
  ...TABLE_OF_RELATION,
};

const payloadShape = z.object({
  kind: bookKind,
  sheet: z.string(),
  row: z.number().int(),
  recordId: z.uuid().nullable(),
  given: z.array(z.string()),
  title: z.string(),
  values: bookValues,
  cells: z.record(z.string(), z.string()),
  /** The words of a paper its values were read from (D24). A row staged before has none. */
  words: z.record(z.string(), z.string()).optional(),
  links: z.array(bookLink),
  effect: bookEffect,
  needsApprover: z.boolean(),
  /** Where nothing in the file says what its amounts are in, what is done then. A row staged before migration 0101 has none. */
  unsaid: z
    .object({
      by: z.enum(['book', 'blank', 'asked', 'total']),
      named: z.string().optional(),
      total: z.string().optional(),
    })
    .optional(),
  /** What the person said about the names this row uses. */
  names: z.array(bookNameChoice),
  /** What was said of the row before it was linked; the rest is worked out again at approval. */
  read: z.array(bookFinding),
  about: z.array(
    z.object({ entity: z.enum(['investment', 'sponsor', 'opportunity']), id: z.uuid() }),
  ),
});
type StagedPayload = z.infer<typeof payloadShape>;

const diffShape = z.object({ changes: z.array(bookChange) });

export interface StagedBookRow {
  id: string;
  no: number;
  status: StagingState;
  payload: StagedPayload;
  /** The record it is about; for one it opens, once it is approved. */
  targetId: string | null;
  changes: BookChange[];
  findings: BookFinding[];
  /** What it wrote was taken back since (decision 0041 D39). */
  isOut?: boolean;
}

/** The place in its file a row was read from. */
export interface FilePlace {
  /** A text file has no sheets. */
  sheet: string | null;
  row: string | number;
  /** The page of a paper: what a person looks for there, not a row. */
  page: number | null;
}

export const placeOf = ({
  kind,
  sheet,
  row,
  cells,
}: Pick<PlannedRow, 'kind' | 'sheet' | 'row' | 'cells'>): FilePlace => ({
  sheet,
  row,
  page: pageOf(kind, cells),
});

/** Where a record or a figure came from, in the words its page shows. */
export function cameFrom(
  file: { source: string; fileName: string },
  { sheet, row, page }: FilePlace,
): string {
  if (file.source === 'entry') return `Entered in the ${file.fileName}`;
  if (page !== null) return `${file.fileName}, page ${page}`;
  return `${file.fileName}, row ${row}${sheet === null ? '' : ` of ${sheet}`}`;
}

/**
 * Whether a column holds what stands in a cell: "F" holds F12. A label on a page of labels, whose
 * place is its own cell, says what stands beside it.
 */
const isOver = (letter: string, cell: string): boolean =>
  /\d$/.test(letter) || (cell.startsWith(letter) && /^\d+$/.test(cell.slice(letter.length)));

/**
 * Where the values of a row stand in its file, each by its field (decision 0041, D24): the page of
 * a paper with the words on it, or a cell. A value under its column in the row's own line is left
 * out: the columns of the sheet say where it is, and a book has thousands of rows. The words are
 * the row's own, so whoever may read the row may read them, whatever the rest of the file holds.
 */
export function cellsIn(
  sheets: readonly BookSheet[],
): (row: Pick<StagedPayload, 'sheet' | 'row' | 'cells' | 'words'>) => Pick<BookRow, 'cells'> {
  const columns = new Map(
    sheets.map((sheet) => {
      const byField = new Map<string, BookSheet['columns']>();
      for (const column of sheet.columns)
        if (column.field !== null)
          byField.set(column.field, [...(byField.get(column.field) ?? []), column]);
      return [sheet.name, byField];
    }),
  );
  return ({ sheet, row, cells, words = {} }) => {
    const own: NonNullable<BookRow['cells']> = {};
    for (const [field, place] of Object.entries(cells)) {
      const over = columns.get(sheet)?.get(field) ?? [];
      if (place === `${over[0]?.letter ?? ''}${row}`) continue;
      const page = pageOfPlace(place);
      // Two figures of a paper can be added up to one value; a cell stands under one heading.
      const from = page === null ? over.filter(({ letter }) => isOver(letter, place)) : over;
      const quoted = page === null ? [] : over.flatMap(({ samples }) => samples.slice(0, 1));
      own[field] = {
        column: from.length === 0 ? null : from.map(({ heading }) => heading).join(' and '),
        page,
        cell: page === null ? place : null,
        words: words[field] ?? (quoted.length === 0 ? null : quoted.join('; ')),
      };
    }
    return Object.keys(own).length === 0 ? {} : { cells: own };
  };
}

/**
 * The row of a file a figure came from, as the lineage column of its table keeps it
 * (source_locator): one row of a ledger may hold several flows.
 */
export const locatorOf = (fileId: string, rowNo: number): string =>
  `intake_file:${fileId}/row:${rowNo}`;
/** The same of a row of stg.intake_row, by its name in a statement. */
export const locatorIn = (row: string): SQL =>
  sql.raw(`'intake_file:' || ${row}.intake_file_id || '/row:' || ${row}.row_no`);
export const LOCATOR = /^intake_file:([0-9a-f-]{36})\/row:(\d+)$/;

/** A row that reads well waits for approval; one with a problem waits for whoever settles it. */
export const statusOf = (row: Pick<PlannedRow, 'effect'>): 'validated' | 'flagged' =>
  row.effect === 'problem' ? 'flagged' : 'validated';

/** What the person said about names, by the name, to put beside the rows that use it. */
function choicesByName(names: readonly BookNameChoice[]): Map<string, BookNameChoice[]> {
  const out = new Map<string, BookNameChoice[]>();
  for (const choice of names) {
    const key = normalizeName(choice.name);
    out.set(key, [...(out.get(key) ?? []), choice]);
  }
  return out;
}

/** A fund listed among the holdings is written as the commitment it is. */
const targetOf = ({ kind, subject }: PlannedRow): string =>
  TARGET_ENTITY[kind === 'holding' && subject?.kind === 'commitment' ? 'commitment' : kind];

/** The record on file a row is about, while it waits: for a figure that is the figure, never its investment. */
const recordAbout = ({ kind, figure, subject }: PlannedRow): Text =>
  FIGURE_KINDS.has(kind) ? figure : subject?.onRecord === true ? subject.id : null;

/** The records whose walls are a row's, as its policy reads them (migrations 0055 and 0068). */
export const aboutOf = (records: Iterable<readonly [string, Walled]>): StagedPayload['about'] =>
  [...records].map(([id, entity]) => ({ entity, id }));

/** A row as stg.intake_row keeps it, with the id it is given before it is written. */
type RowToStage = typeof schema.intakeRow.$inferInsert & {
  id: string;
  targetId: Text;
  payload: StagedPayload;
  diff: { changes: BookChange[] };
  validation: BookFinding[];
  status: StagingState;
};

export function stagedRows(
  fileId: string,
  rows: readonly PlannedRow[],
  names: readonly BookNameChoice[],
): RowToStage[] {
  const said = choicesByName(names);
  return rows.map((row) => {
    const payload: StagedPayload = {
      kind: row.kind,
      sheet: row.sheet,
      row: row.row,
      recordId: row.recordId,
      given: [...row.given],
      ...(row.unsaid === null ? {} : { unsaid: row.unsaid }),
      title: row.title,
      values: row.values,
      cells: { ...row.cells },
      ...(Object.keys(row.words).length === 0 ? {} : { words: { ...row.words } }),
      links: row.links,
      effect: row.effect,
      needsApprover: row.needsApprover,
      names:
        said.size === 0
          ? []
          : [
              ...new Set(
                Object.values(row.values).flatMap((v) =>
                  v === null ? [] : (said.get(normalizeName(v)) ?? []),
                ),
              ),
            ],
      read: [...row.read],
      about: aboutOf(row.about),
    };
    return {
      id: randomUUID(),
      intakeFileId: fileId,
      rowNo: row.no,
      naturalKey: `${row.kind}: ${row.title}`,
      targetEntity: targetOf(row),
      targetId: recordAbout(row),
      payload,
      diff: { changes: row.changes },
      validation: row.findings,
      status: statusOf(row),
    };
  });
}

/** The words a row in another currency was kept with while the book held one currency alone. */
const HELD_ONE = [
  '. The book holds ',
  ' only for now, so the row cannot be taken in yet.',
] as const;

/**
 * A finding as it stands now. The book has held amounts in any currency since migration 0101; a
 * file added before then keeps its rows and what was said of them, and that is no longer true.
 */
function asItStands(finding: BookFinding): BookFinding {
  const { code, message } = finding;
  const [from, to] = HELD_ONE;
  const at = message.lastIndexOf(from);
  if (code !== 'currency' || at < 0 || !message.endsWith(to)) return finding;
  const currency = message.slice(at + from.length, -to.length);
  return {
    ...finding,
    message: `${message.slice(0, at)}. When this file was added, the book could hold ${currency} alone. Add the file again to take the row in.`,
  };
}

const parseRow = (row: {
  id: string;
  no: number;
  status: StagingState;
  targetId: string | null;
  isOut: boolean;
  payload: unknown;
  diff: unknown;
  validation: unknown;
}): StagedBookRow => ({
  id: row.id,
  no: row.no,
  status: row.status,
  targetId: row.targetId,
  isOut: row.isOut,
  payload: payloadShape.parse(row.payload),
  changes: diffShape.parse(row.diff).changes,
  findings: z.array(bookFinding).parse(row.validation).map(asItStands),
});

/** A row as it reads once it is staged. */
export const asStaged = (row: RowToStage): StagedBookRow => ({
  id: row.id,
  no: row.rowNo,
  status: row.status,
  targetId: row.targetId,
  payload: row.payload,
  changes: row.diff.changes,
  findings: row.validation,
});

const r = schema.intakeRow;
/** What a decision changes of a staged row, beside what only its policy reads. */
const DECIDED = {
  id: r.id,
  no: r.rowNo,
  status: r.status,
  targetId: r.targetId,
  isOut: sql<boolean>`${r.takenOutBy} is not null`,
};

const inFull = async (tx: Tx, which: SQL): Promise<StagedBookRow[]> =>
  (
    await tx
      .select({ ...DECIDED, payload: r.payload, diff: r.diff, validation: r.validation })
      .from(r)
      .where(which)
      .orderBy(asc(r.rowNo))
  ).map(parseRow);

/**
 * The rows of a file under whichever identity is in force: its policy leaves out what may not be
 * read. What a row says is long, and a command that has read or written it already says so
 * (`known`): of such a row only what a decision changes is read again.
 */
export async function loadStagedRows(
  tx: Tx,
  fileId: string,
  known: readonly StagedBookRow[] = [],
): Promise<StagedBookRow[]> {
  const ofFile = eq(r.intakeFileId, fileId);
  if (known.length === 0) return inFull(tx, ofFile);
  const said = new Map(known.map((row) => [row.id, row]));
  const now = await tx.select(DECIDED).from(r).where(ofFile).orderBy(asc(r.rowNo));
  for (const ids of inChunks(now.flatMap(({ id }) => (said.has(id) ? [] : [id]))))
    for (const row of await inFull(tx, inArray(r.id, ids))) said.set(row.id, row);
  return now.flatMap((row) => {
    const full = said.get(row.id);
    return full === undefined ? [] : [{ ...full, ...row }];
  });
}

/**
 * Every row of the file, the ones the caller may not read included: for the plan alone, never
 * answered. Where the caller reads as many as there are, theirs are all of them.
 */
export async function loadEveryRow(
  tx: Tx,
  { header, rows }: Pick<LoadedBookFile, 'header' | 'rows'>,
): Promise<readonly StagedBookRow[]> {
  if (rows.length === header.total) return rows;
  return asSystemActor(tx, (stx) => loadStagedRows(stx, header.file.id));
}

/* ---- The file as it is answered ---- */

const readingShape = z.object({
  fileHash: z.string().optional(),
  sheets: z.array(bookSheet),
  findings: z.array(bookFinding),
  /** What its totals should be; the people by their ids. */
  expected: z.array(bookTotalKept).optional(),
  /** What the book said before its rows were added, and after. */
  figures: keptFigures.optional(),
});
export type StoredReading = z.infer<typeof readingShape>;

export interface LoadedBookFile {
  header: FileHeader;
  source: BookSource;
  /** SHA-256 of the file as it was sent; null for a form. */
  fileHash: Text;
  /** The rows the caller may read, and how many of the file they may not. */
  rows: StagedBookRow[];
  hidden: number;
  /** What its totals should be, as stored; answered to a reader of every row alone. */
  totals: BookTotalKept[];
  /** What the book said before its rows were added and after, position by position; null until any is. */
  figures: KeptFigures | null;
  book: BookFile;
}

export const countEffects = (effects: readonly BookRow['effect'][]): BookCounts => {
  const counts: BookCounts = { new: 0, changed: 0, unchanged: 0, problem: 0 };
  for (const effect of effects) counts[effect] += 1;
  return counts;
};

/** Said when rows are left out of an answer. It names nothing and is the same for every reason. */
export const rowsNotShown = (hidden: number): BookFinding[] =>
  hidden === 0
    ? []
    : [
        {
          code: 'rows_not_shown',
          severity: 'note',
          message: `${plural(hidden, 'row')} of this file ${hidden === 1 ? 'is' : 'are'} not shown to you. Someone who may see ${hidden === 1 ? 'it' : 'them'} reviews ${hidden === 1 ? 'it' : 'them'}.`,
          field: null,
          cell: null,
        },
      ];

/** `known`: rows of it that this transaction has read or written in full (loadStagedRows). */
export async function loadBookFile(
  tx: Tx,
  fileId: string,
  known: readonly StagedBookRow[] = [],
): Promise<LoadedBookFile | null> {
  const header = await loadHeader(tx, fileId, BOOK_SOURCES);
  if (header === null) return null;
  const stored = (
    await tx
      .select({ reading: schema.intakeFile.reading })
      .from(schema.intakeFile)
      .where(eq(schema.intakeFile.id, fileId))
  )[0];
  const rows = await loadStagedRows(tx, fileId, known);
  const hidden = header.total - rows.length;
  const kept = readingShape.parse(stored?.reading ?? { sheets: [], findings: [] });
  // A wall may have gone up after the file was read: its cells are then not for this reader, nor is
  // the name of a sheet they may read nothing of, which is often the name of what it is about.
  const seen = new Set(rows.map((row) => row.payload.sheet));
  const reading =
    hidden > 0
      ? withoutCells({ ...kept, sheets: kept.sheets.filter(({ name }) => seen.has(name)) })
      : kept;
  const source: BookSource = header.file.source === 'entry' ? 'entry' : 'book';
  const fileHash = kept.fileHash ?? null;
  const documentId =
    fileHash === null ? undefined : (await documentsKeeping(tx, [fileHash])).get(fileHash);
  const others = documentId === undefined ? [] : await otherPapersOf(tx, documentId);
  const cellsOf = cellsIn(reading.sheets);
  const totals = kept.expected ?? [];
  const expected = hidden > 0 ? [] : await withNames(tx, totals);
  const figures = kept.figures ?? null;
  const became = await outcomeOf(tx, fileId, fileHash, rows);
  return {
    header,
    source,
    fileHash,
    rows,
    hidden,
    totals,
    figures,
    book: {
      id: header.file.id,
      source,
      fileName: header.file.fileName,
      receivedAt: header.file.receivedAt,
      receivedBy: header.file.receivedBy,
      status: header.file.status,
      rows: rows.map(({ id, status, targetId, payload, changes, findings, isOut }) => ({
        id,
        sheet: payload.sheet,
        row: payload.row,
        kind: payload.kind,
        recordId: targetId,
        title: payload.title,
        values: payload.values,
        ...cellsOf(payload),
        links: payload.links,
        effect: payload.effect,
        changes,
        findings,
        status,
        ...decidedOf(became, id),
        ...(isOut === true ? { takenBack: true } : {}),
      })),
      sheets: withCurrenciesTaken(
        reading.sheets,
        rows.map(({ payload, findings }) => ({
          ...payload,
          unsaid: payload.unsaid ?? null,
          findings,
        })),
      ),
      counts: countEffects(rows.map((r) => r.payload.effect)),
      findings: [...reading.findings, ...rowsNotShown(hidden)],
      duplicate: false,
      ...(documentId === undefined ? {} : { documentId }),
      ...(others.length === 0 ? {} : { otherPapers: others }),
      ...(expected.length === 0 ? {} : { expected }),
      // What a file did to the figures is no longer so once it was taken back.
      ...(figures === null || became.file.takenBack !== undefined
        ? {}
        : { figures: await figuresShown(tx, figures) }),
      ...became.file,
    },
  };
}

const decidedOf = ({ decided }: Outcome, rowId: string): Pick<BookRow, 'decided'> => {
  const said = decided.get(rowId);
  return said === undefined ? {} : { decided: said };
};

/**
 * The document that keeps each file, by the hash of its content, for a reader who may open it: the
 * same content is the same document. One a deal keeps for itself comes after the book's own
 * (decision 0041, D24).
 */
export async function documentsKeeping(
  tx: Tx,
  fileHashes: readonly string[],
): Promise<ReadonlyMap<string, string>> {
  if (fileHashes.length === 0) return new Map();
  const d = schema.document;
  const found = await tx
    .selectDistinctOn([d.contentHash], { hash: d.contentHash, id: d.id })
    .from(d)
    .where(and(inArray(d.contentHash, [...fileHashes]), ne(d.reviewStatus, 'Duplicate')))
    .orderBy(
      asc(d.contentHash),
      asc(sql`${d.opportunityId} is not null`),
      asc(d.indexedAt),
      asc(d.id),
    );
  return new Map(found.map(({ hash, id }) => [hash, id]));
}

/** A finding of the book as the list of every intake keeps one: a note has no place there. */
export const intakeFindingsOf = (findings: readonly BookFinding[]): IntakeFinding[] =>
  findings.flatMap((f) =>
    f.severity === 'note'
      ? []
      : [
          {
            ruleId: f.code,
            severity: f.severity,
            message: f.message,
            field: f.field,
            expected: null,
            actual: null,
          },
        ],
  );

/** What a reading says of its sheets without one cell of them: a value that stands for the whole sheet is one too. */
const withoutCells = <T extends StoredReading>(reading: T): T => ({
  ...reading,
  findings: reading.findings.filter((f) => f.cell === null),
  sheets: reading.sheets.map((sheet) => ({
    ...sheet,
    columns: sheet.columns.map((column) => ({ ...column, samples: [] })),
    fixed: [],
    skipped: sheet.skipped.map(({ row, reason, says }) => ({
      row,
      reason,
      text: '',
      // That a record is left out can be counted; what it holds is not kept.
      ...(says === undefined ? {} : { says: says.map(() => ({})) }),
    })),
    totals: [],
    findings: sheet.findings.filter((f) => f.cell === null),
  })),
});

/** What is kept of a reading: once a row is about a record behind a wall, nothing a cell holds. */
export function readingToKeep(
  fileHash: string,
  sheets: readonly BookSheet[],
  findings: readonly BookFinding[],
  walled: boolean,
): StoredReading {
  const reading = { fileHash, sheets: [...sheets], findings: [...findings] };
  return walled ? withoutCells(reading) : reading;
}

/**
 * "Holding form": what a form's file is called. Everyone who keeps the book sees the files, so one
 * for records that only some of them read is not called after those.
 */
export const formName = (kind: BookKind): string =>
  `${BOOK_KIND_SPECS[kind].readBy === undefined ? BOOK_KIND_SPECS[kind].label : 'Record'} form`;
