import type { BookFinding, BookSheet, BookSheetChoice } from '@pb/contracts';
import { recognizeByFigure } from './by-figure.js';
import type { Turned } from './by-figure.js';
import { together, writingOf } from './columns.js';
import { EITHER_INVESTMENT } from './headings.js';
import { nameByContents } from './identity.js';
import { BOOK_KIND_SPECS, bookField } from './kinds.js';
import { FileNames } from './names.js';
import { columnOf, hiddenIn, readTable } from './read-table.js';
import type { BookFileReading, BookGrid, BookReadInput, BookReadRow } from './reading.js';
import { noRecordsReason, recognize } from './recognize.js';
import type { Recognition, SheetContext } from './recognize.js';
import { say } from './say.js';
import { factsAround, titlesOf } from './sheet-facts.js';
import { tableUnder, tablesOf } from './table.js';
import type { GridTable } from './table.js';
import { recognizeByParty, recognizeWide } from './wide.js';
import type { FileContext } from './table-facts.js';
import { isGap } from './values.js';

/*
 * A file to rows of the kinds (decision 0041, D7). Every sheet is looked at first, so that what
 * one of them lists helps to read another: the vehicles by name, how the file writes its dates.
 * Every sheet ends up on the list, read or left out with the reason.
 */

/** One table of the file, or a sheet without one. */
interface Draft {
  name: string;
  grid: BookGrid;
  table: GridTable | null;
  /** How many rows of the sheet are its own title, for a table further down. */
  titleRows: number;
  choice: BookSheetChoice | undefined;
  /** What the table is, or the one put together from it when there is one. */
  recognition: Recognition | null;
  /** The table that is read in its place, when the sheet has a row for each figure. */
  turned: Turned | null;
}

/** Rows with something in them, from a row on. */
function filledRows({ rows }: BookGrid, from = 0, to = rows.length): number {
  let count = 0;
  for (let row = from; row < to; row += 1)
    if (rows[row]?.some(({ kind }) => kind !== 'empty') === true) count += 1;
  return count;
}

/** A sheet whose headings no kind knows still has a first row of words over rows of like width. */
function likeATable(grid: BookGrid): GridTable | null {
  const width = (row: number): number =>
    (grid.rows[row] ?? []).filter(({ kind }) => kind !== 'empty').length;
  for (let row = 0; row < grid.rows.length - 1; row += 1) {
    const words = (grid.rows[row] ?? []).filter(({ kind }) => kind === 'text').length;
    if (words >= 2 && words === width(row) && width(row + 1) >= 2)
      return tableUnder(grid, row, 0, grid.rows.length);
  }
  return null;
}

/** The tables of a sheet, with the row of the headings where the person said it is. */
function draftsOf(grid: BookGrid, choices: ReadonlyMap<string, BookSheetChoice>): Draft[] {
  const found = tablesOf(grid);
  const guess = found.length > 0 ? null : likeATable(grid);
  const tables = guess === null ? found : [guess];
  const titleRows = tables[0]?.headerTop ?? 0;
  if (tables.length === 0) {
    const choice = choices.get(grid.name);
    const row = choice?.headerRow;
    const table =
      row === undefined || row > grid.rows.length
        ? null
        : tableUnder(grid, row - 1, 0, grid.rows.length);
    return [
      { name: grid.name, grid, table, titleRows: 0, choice, recognition: null, turned: null },
    ];
  }
  return tables.map((own, i) => {
    const choice = choices.get(own.name);
    const row = choice?.headerRow;
    const moved = row !== undefined && row !== own.header + 1 && row <= grid.rows.length;
    const table = moved
      ? {
          ...tableUnder(
            grid,
            row - 1,
            Math.min(own.top, row - 1),
            row < own.end ? own.end : grid.rows.length,
          ),
          name: own.name,
        }
      : own;
    return {
      name: own.name,
      grid,
      table,
      titleRows: i === 0 ? 0 : titleRows,
      choice,
      recognition: null,
      turned: null,
    };
  });
}

/* ---- What a sheet is ---- */

/** Says what a sheet holds, by the shapes a team keeps its figures in: the plain one last. */
function recognizeDraft(draft: Draft, context: SheetContext, names: FileNames): void {
  const { table } = draft;
  if (table === null) return;
  const byFigure = recognizeByFigure(table, context, names);
  draft.turned = byFigure?.turned ?? null;
  draft.recognition =
    byFigure?.recognition ?? recognizeWide(table, context) ?? recognize(table, context);
}

/** The table a sheet is read from. */
const tableOf = ({ table, turned }: Draft): GridTable | null => turned?.table ?? table;

/* ---- What one sheet tells another ---- */

/** Names the records of a file from the columns that give them for certain. */
function namesOf(drafts: readonly Draft[]): FileNames {
  const names = new FileNames();
  for (const draft of drafts) {
    const { recognition } = draft;
    const table = tableOf(draft);
    const kind = recognition?.use === true ? recognition.kind : null;
    if (table === null || recognition === null || kind === null) continue;
    for (const { field, strength, column, either } of recognition.columns) {
      const party = field === null ? undefined : bookField(kind, field)?.party;
      if (party === undefined || (strength !== 'strong' && strength !== 'given')) continue;
      if (either === true || EITHER_INVESTMENT.has(column.heading.key)) continue;
      for (let row = table.header + 1; row < table.end; row += 1) {
        const cell = table.grid.rows[row]?.[column.index];
        if (cell?.kind === 'text' && !isGap(cell.text)) names.add(party, cell.text);
      }
    }
  }
  return names;
}

/* ---- Sheets that are not read ---- */

/** The entry of a sheet or a table that is left out, with everything it shows. */
function leftOut(
  { name, grid, table, recognition }: Draft,
  finding: BookFinding,
  confidence: BookSheet['confidence'] = 'sure',
): BookSheet {
  return {
    name,
    use: false,
    kind: recognition?.kind ?? null,
    confidence,
    headerRow: table === null ? null : table.header + 1,
    scale: '1',
    columns: table === null ? [] : table.columns.map((column) => columnOf(table, column)),
    fixed: [],
    needs: [],
    skipped: [],
    totals: [],
    findings: [finding, ...(table === null ? [] : hiddenIn(table))],
    rowCount: table === null ? filledRows(grid) : filledRows(grid, table.header + 1, table.end),
  };
}

/** Why a sheet without a table of records is left out. */
function withoutTable(draft: Draft): BookSheet {
  const { grid, name } = draft;
  if (filledRows(grid) === 0) return leftOut(draft, say('empty_sheet', 'note', 'It is empty.'));
  const reason = noRecordsReason(name);
  if (reason !== null) return leftOut(draft, say('no_records', 'note', reason));
  return leftOut(
    draft,
    say(
      'no_headings',
      'note',
      'It has no row of headings over rows of values, so there is nothing to record from it. If it does, say which row the headings are on.',
    ),
  );
}

/** A sheet read, or its entry when it is left out. */
function readDraft(draft: Draft, file: FileContext): { sheet: BookSheet; rows: BookReadRow[] } {
  const { table, turned, recognition, choice, titleRows } = draft;
  const only = (sheet: BookSheet): { sheet: BookSheet; rows: BookReadRow[] } => ({
    sheet,
    rows: [],
  });
  if (choice?.use === false)
    return only(leftOut(draft, say('left_out', 'note', 'You left it out.')));
  if (table === null || recognition === null) return only(withoutTable(draft));
  const { kind, use, finding, confidence } = recognition;
  if (kind === null || !use)
    return only(leftOut(draft, finding ?? say('not_recognized', 'warning', ''), confidence));
  if (filledRows(table.grid, table.header + 1, table.end) === 0) {
    const none = `It has headings for ${BOOK_KIND_SPECS[kind].plural.toLowerCase()} and no rows under them.`;
    return only(leftOut(draft, say('no_rows', 'note', none)));
  }
  const facts = factsAround(table, kind, file.fileName, titleRows);
  if (turned === null) return readTable({ table, kind, recognition, facts, choice, file });
  // Its rows are not the sheet's, so the rows a person left out are already out of it.
  const { leaveOut: _leaveOut, ...said } = choice ?? { sheet: draft.name, use: true };
  const { sheet, rows } = readTable({
    table: turned.table,
    kind,
    recognition,
    facts: turned.facts(facts),
    choice: said,
    file,
  });
  return { sheet: turned.entry(sheet), rows };
}

/** Reads every sheet of a file. Pure: what a file says depends on nothing but the file, the lists and the answers. */
export function readBookFile(input: BookReadInput): BookFileReading {
  const { fileName, grids, lists, bookCurrency, limits } = input;
  const choices = new Map((input.choices?.sheets ?? []).map((choice) => [choice.sheet, choice]));
  const context = { lists, bookCurrency, terms: new Map() };
  const drafts = grids.flatMap((grid) => draftsOf(grid, choices));
  const contextOf = ({ table, choice }: Draft): SheetContext => ({
    ...context,
    titles: table === null ? [] : titlesOf(table),
    fileName,
    only: grids.length === 1,
    kind: choice?.kind,
    given: choice?.columns,
    choice,
  });
  for (const draft of drafts) recognizeDraft(draft, contextOf(draft), new FileNames());
  const names = namesOf(drafts);
  for (const draft of drafts) {
    // A name alone over some figures is whose they are once another sheet lists it.
    if (draft.turned !== null) recognizeDraft(draft, contextOf(draft), names);
    const table = tableOf(draft);
    if (table === null || draft.recognition === null) continue;
    const byParty = draft.choice?.kind === undefined ? recognizeByParty(table, names) : null;
    draft.recognition = byParty ?? nameByContents(table, draft.recognition, names);
  }
  const file: FileContext = {
    ...context,
    fileName,
    names,
    writing: together(
      drafts.flatMap((draft) => {
        const { recognition } = draft;
        const table = tableOf(draft);
        const kind = recognition?.kind ?? null;
        return table === null || recognition === null || kind === null
          ? []
          : [writingOf(table, kind, recognition.columns)];
      }),
    ),
  };
  const read = drafts.map((draft) => readDraft(draft, file));
  const rows = read.flatMap((one) => one.rows);
  const sheets = read.map(({ sheet }) => sheet);
  if (rows.length > limits.maxRows) {
    const message = `The file has ${rows.length} rows to take in, and one file can have ${limits.maxRows}. Leave some sheets out, or split the file and add its parts one by one.`;
    return { sheets, rows: [], findings: [say('too_many_rows', 'error', message)] };
  }
  return { sheets, rows, findings: [] };
}
