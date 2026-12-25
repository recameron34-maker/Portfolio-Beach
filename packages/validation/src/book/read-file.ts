import type { BookFinding, BookKind, BookSheet, BookSheetChoice } from '@pb/contracts';
import { accountsOfClients } from './accounts-of-clients.js';
import { ofOneClient } from './client-of-sheet.js';
import { CLIENT_PARTS, partsOfClients } from './client-parts.js';
import { isOverSeveral } from './clients-across.js';
import { namesAcross } from './across.js';
import { apartByFigure } from './another-figure.js';
import { AT_THE_BANK } from './bank-lines.js';
import { casePage, pageOfBaseCase } from './base-cases.js';
import { recognizeByClosing } from './by-closing.js';
import { recognizeByFigure } from './by-figure.js';
import { recognizeByGroup, recognizeByParty, withDifferences } from './by-group.js';
import type { ReadByFigure, Turned } from './by-figure.js';
import { companiesAndFunds } from './companies-and-funds.js';
import type { PartOfList } from './companies-and-funds.js';
import { openCorner } from './corner-word.js';
import { cellsUnder, isMoney, together, writingOf } from './columns.js';
import { isNumber, isOurs } from './contents.js';
import { saidOver, withOtherCurrencies } from './currency-elsewhere.js';
import { dayOver, withOtherDays } from './day-elsewhere.js';
import { withCutLists } from './cut-list.js';
import { Details, OF_THE_FIGURES, WITHOUT_FIGURES, withoutFigures } from './details.js';
import type { Opened } from './details.js';
import { ofEachVehicle } from './each-vehicle.js';
import { entryByHeadings, entryKindOf, entrySheetsOf } from './entry-workbook.js';
import type { EntrySheet } from './entry-workbook.js';
import { factsPage, labelsAmong, recognizePage, unknownPage } from './facts-page.js';
import type { FactsPage } from './facts-page.js';
import { knownHeading, readHeading } from './headings.js';
import { nameByContents, nameByLists, namesOf } from './identity.js';
import { learnIds, linkIds } from './ids.js';
import { BOOK_KIND_SPECS, bookField } from './kinds.js';
import { knownByLittle } from './known-by-little.js';
import { besideTable, choicesFor, labelsBeside, nameOnSheet, ofThisHalf } from './labels-beside.js';
import type { SheetPart } from './labels-beside.js';
import { withLegend } from './legend.js';
import { OF_NO_NAMES, ofNoNames } from './list-of-nobody.js';
import { FileNames } from './names.js';
import { WITH_WHOM_CODE, namesPayees, onlyOthers } from './payees.js';
import { readOnItsSide, withWholeSides } from './on-its-side.js';
import { OTHER_LIST, isHeadOfList, otherList } from './other-lists.js';
import { asList, canBeAddedUp, hasRows, isPivot } from './pivot.js';
import { withoutOthers } from './people-of-others.js';
import { besideVehicles } from './plan-by-year.js';
import { isOfPlans } from './plan-words.js';
import { plannedSheet, withPlanned } from './planned.js';
import { BOOK_ANSWERS } from './questions.js';
import { askOfNames, recognizeAcross } from './read-across.js';
import { askOfGroups, recognizeGroups } from './across-groups.js';
import { columnOf, readTable, tableNotes } from './read-table.js';
import type { BookFileReading, BookGrid, BookReadInput, BookReadRow } from './reading.js';
import { recognizeTable } from './recognize-table.js';
import { isCheck, noRecordsReason, recognize } from './recognize.js';
import type { Recognition, SheetContext } from './recognize.js';
import { withValuesSaid } from './new-value.js';
import { withoutRepeats } from './paid-twice.js';
import { REASONS, rowText } from './rows.js';
import { counted, say } from './say.js';
import { keptKind, withSecondKinds } from './second-kind.js';
import { onTheirNames } from './second-line.js';
import { IDENTITY } from './sections.js';
import { factsAround, measuresAround, titlesOf } from './sheet-facts.js';
import { namedElsewhere } from './names-around.js';
import { ofWorkbook } from './of-workbook.js';
import { isOfSomebody, oneAmount } from './one-amount.js';
import { onlyRates } from './only-rates.js';
import { OF_OUR_OWN, ownTotals } from './own-totals.js';
import { controlFindings, isTemplate, settled, templateKind, templateReason } from './template.js';
import { tablesOn } from './sides.js';
import { sourcesAndUses } from './sources-and-uses.js';
import { ALL_AHEAD, RUNS_AHEAD } from './still-to-come.js';
import { plainTable, tableUnder, titlesOver } from './table.js';
import type { GridTable } from './table.js';
import { withSignsBeside } from './signs-beside.js';
import { withHalves, withWholeNames } from './whole-names.js';
import { whichAcross } from './which-across.js';
import { notRead } from './wide.js';
import type { FileContext } from './table-facts.js';
import { Unlisted } from './unlisted.js';
import { withValuesOfToday } from './value-of-today.js';
import { WorkbookFacts } from './workbook-facts.js';
import { withYearAbove } from './year-above.js';
import { joinYears, withYearColumn } from './year-beside.js';
import { byItsYear } from './year-ends.js';
import type { YearBeside } from './year-beside.js';
import { NO_YEARS, upToOf, withYears } from './years.js';
import type { YearsTaken } from './years.js';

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
  /** The years of days in its headings that name none, once they are looked for. */
  years?: YearsTaken;
  /** A column of years that was put together with the quarters beside it. */
  beside?: YearBeside;
  /** What it is for certain, as a sheet of the portal's own workbook. */
  entry?: EntrySheet;
  /** That some of its figures can be planned, which nothing on it tells. */
  among?: BookFinding;
  /** The page of labels it is, or that stands over its tables. */
  page?: FactsPage;
  /** What such a page is as a table with a row for each figure, or null when it is none. */
  found?: GridTable | null;
  /** Such a page over a table: shown only when it holds a record of its own. */
  isOver?: true;
  /** Its table has such a page over it, whose figures are taken. */
  isUnderRecord?: true;
  /** Such a page beside a table, or that table: each has an entry of its own whatever it holds. */
  isBeside?: true;
  /** It is the companies or the funds of a list that holds both. */
  part?: PartOfList;
  /** What it is without the columns a person chose, where those alone would make it another kind. */
  asFound?: BookKind;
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

/** A sheet with a row for each thing known of some investments has their names for its headings. */
function onItsSide(grid: BookGrid): GridTable | null {
  const [first] = namesAcross(grid, { top: 0, end: grid.rows.length });
  return first === undefined ? null : plainTable(grid, first.row);
}

/** The tables of a sheet: by their headings, else by its lines when each has one amount. */
function tablesOrGuess(
  grid: BookGrid,
  kind: BookKind | undefined,
  fileName: string,
): readonly GridTable[] {
  const found = onTheirNames(withWholeSides(tablesOn(grid))).flatMap(apartByFigure);
  const isSure = found.length > 0 && found.every(({ isLonely }) => isLonely !== true);
  if (isSure) return found;
  const own = oneAmount(grid);
  if (own !== null) return kind !== undefined || isOfSomebody(own, fileName) ? [own] : [];
  const guess = found.length > 0 ? null : (likeATable(grid) ?? onItsSide(grid));
  return guess === null ? found : [guess];
}

/** The parts of a sheet: a page of labels, the tables under it, or its tables alone. */
function draftsOf(
  grid: BookGrid,
  choices: ReadonlyMap<string, BookSheetChoice>,
  fileName: string,
): Draft[] {
  const choice = choices.get(grid.name);
  const tables = tablesOrGuess(grid, choice?.kind, fileName);
  // A sheet that says itself that it holds no records is no page of one, until a person says so.
  const isAsked = choice?.kind !== undefined || noRecordsReason(grid.name) === null;
  const page = isAsked && choice?.headerRow === undefined ? factsPage(grid) : null;
  if (page === null) return ofTables(grid, tables, choices);
  const { end, header } = page.table;
  const [own, ...others] = tables;
  const isOfPage = own !== undefined && own.header < end;
  const under = (isOfPage ? others : tables).filter((table) => table.header >= end);
  const blank = { grid, titleRows: 0, recognition: null, turned: null, page };
  const [first, ...rest] = under;
  if (first === undefined)
    return [
      { ...blank, name: grid.name, table: tables.length === 1 ? (own ?? null) : null, choice },
    ];
  // What was taken for the first table is the page, so the one under it has the sheet's name.
  const isFirst = isOfPage && first.grid === grid;
  const below = isFirst ? [{ ...first, name: grid.name, top: 0 }, ...rest] : under;
  const name = `${grid.name}, rows ${header + 1} to ${end}`;
  const named = { ...page, table: { ...page.table, name }, row: { ...page.row, name } };
  return [
    { ...blank, page: named, name, table: null, choice: choices.get(name), isOver: true },
    ...ofTables(grid, below, choices),
  ];
}

/** The parts of a sheet, each half by itself where a page of labels stands beside a table. */
function partsOf(
  grid: BookGrid,
  choices: ReadonlyMap<string, BookSheetChoice>,
  fileName: string,
): { grid: BookGrid; drafts: Draft[] }[] {
  const parts = labelsBeside(grid) ?? [];
  if (parts.length === 0) return [{ grid, drafts: draftsOf(grid, choices, fileName) }];
  return parts.map((part) => ({
    grid: part.grid,
    drafts: draftsOfPart(grid, part, choices, fileName).map((draft) => ofPart(draft, part)),
  }));
}

function draftsOfPart(
  sheet: BookGrid,
  part: SheetPart,
  choices: ReadonlyMap<string, BookSheetChoice>,
  fileName: string,
): Draft[] {
  const { grid, from, labels } = part;
  if (from !== undefined)
    return ofTables(
      sheet,
      tablesOn(sheet).filter(({ top }) => top >= from),
      choices,
    );
  const own = choicesFor(part, choices);
  const page = labels === 'few' ? factsPage(grid, 1) : null;
  if (page === null) return draftsOf(grid, own, fileName);
  const choice = own.get(grid.name);
  const none = { table: null, titleRows: 0, recognition: null, turned: null };
  return [{ ...none, name: grid.name, grid, choice, page }];
}

/** A draft of one part of a sheet, by its name on the sheet and with what the other part says of it. */
function ofPart(draft: Draft, part: SheetPart): Draft {
  const { page } = draft;
  const name = part.from === undefined ? nameOnSheet(part, draft.name) : draft.name;
  const named = (table: GridTable): GridTable => ({ ...table, name });
  const table = draft.table === null ? null : named(draft.table);
  return {
    ...draft,
    name,
    table:
      table === null || part.said.length === 0
        ? table
        : { ...table, titles: [...titlesOver(table), ...part.said] },
    ...(page === undefined
      ? {}
      : { page: { ...page, table: named(page.table), row: named(page.row) } }),
    // A page over the table of its half is no half, and neither is what stands under both.
    ...(part.from !== undefined || (part.labels === undefined && page !== undefined)
      ? {}
      : { isBeside: true }),
  };
}

/** The tables of a sheet, with the row of the headings where the person said it is. */
function ofTables(
  grid: BookGrid,
  tables: readonly GridTable[],
  choices: ReadonlyMap<string, BookSheetChoice>,
): Draft[] {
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
  return tables.map((own) => {
    const choice = choices.get(own.name);
    const row = choice?.headerRow;
    const moved = row !== undefined && row !== own.header + 1 && row <= grid.rows.length;
    // One of two tables side by side has its own part of the sheet, and a first table there.
    const first = tables.find((table) => table.grid === own.grid) ?? own;
    const table = moved
      ? {
          ...tableUnder(
            own.grid,
            row - 1,
            Math.min(own.top, row - 1),
            row < own.end ? own.end : grid.rows.length,
          ),
          name: own.name,
        }
      : own;
    return {
      name: own.name,
      grid: own.grid,
      table,
      titleRows: own.titleRows ?? (first === own ? 0 : first.headerTop),
      choice,
      recognition: null,
      turned: null,
    };
  });
}

/** The runs of words in a name, the longest first: "Entry workbook-Cash flows (1)" has "Cash flows". */
function namesWithin(name: string): string[] {
  const words = name.split(/[^\p{L}\p{Nd}]+/u).filter((word) => word !== '');
  return [3, 2, 1].flatMap((length) =>
    words.flatMap((_, at) =>
      at + length <= words.length ? [words.slice(at, at + length).join(' ')] : [],
    ),
  );
}

/** Whether a file is the entry workbook: by the sheets that explain it, or by three of its own. */
const isWorkbook = (entries: ReadonlyMap<BookGrid, EntrySheet>): boolean =>
  entries.size >= 3 || [...entries.values()].some(({ header }) => header === null);

/**
 * The sheets of the entry workbook. One named for more than its sheet ("Entry workbook - Cash
 * flows (1).csv", "7. Holdings") is still that sheet by its headings, and one with nearly all of
 * a sheet's headings is that sheet whatever it is called, unless the file has the sheet itself.
 */
function entriesOf(
  grids: readonly BookGrid[],
  fileName: string,
): ReadonlyMap<BookGrid, EntrySheet> {
  const exact = entrySheetsOf(grids);
  const entries = new Map(exact);
  const only = grids.length === 1;
  const taken = new Set([...exact.values()].map(({ name }) => name));
  for (const grid of grids) {
    if (entries.has(grid)) continue;
    // The one sheet of a file is often "Sheet1", and the file has the name.
    const names = [grid.name, ...(only ? [fileName.replace(/\.[a-z]{2,5}$/i, '')] : [])];
    const byName = names
      .flatMap(namesWithin)
      .flatMap((name) => [...entrySheetsOf([{ ...grid, name }]).values()]);
    const told = entryByHeadings(grid);
    const byHeadings = told !== null && isOverSeveral(grid, told) ? null : told;
    const entry = [...byName, ...(byHeadings === null ? [] : [byHeadings])].find(
      ({ name }) => !taken.has(name),
    );
    if (entry === undefined) continue;
    entries.set(grid, entry);
    taken.add(entry.name);
  }
  // A team's own file can have one or two sheets that are called and headed like ours by chance.
  return only || isWorkbook(entries) ? entries : exact;
}

/** A sheet of the portal's own workbook, unless a person says it is something else. */
function entryDraft(
  grid: BookGrid,
  entry: EntrySheet | undefined,
  choice: BookSheetChoice | undefined,
): Draft[] | null {
  if (entry === undefined) return null;
  const { header, kind } = entry;
  const isMoved = choice?.headerRow !== undefined && choice.headerRow - 1 !== header;
  if (isMoved || (choice?.kind !== undefined && choice.kind !== kind)) return null;
  const table = entry.header === null ? null : plainTable(grid, entry.header);
  return [
    { name: grid.name, grid, table, titleRows: 0, choice, recognition: null, turned: null, entry },
  ];
}

/** A draft with every day in its headings and its cells in a year, as far as the sheet and the file name one. */
function datedDraft(draft: Draft, fileName: string): Draft {
  const { choice, titleRows } = draft;
  if (draft.table === null) return draft;
  const joined = joinYears(draft.table, choice);
  const { table, beside } = joined ?? { table: draft.table };
  const { table: dated, ...years } = withYears(table, () =>
    upToOf(table, factsAround(table, 'holding', fileName, titleRows), choice),
  );
  return { ...draft, table: dated, years, ...(beside === undefined ? {} : { beside }) };
}

/* ---- What a sheet is ---- */

/** Why rows of figures are not read, where the same is so of a page of them. */
const REFUSED = new Set([
  'planned',
  'single_quarters',
  'flows_by_period',
  'plan_by_year',
  'ratios_by_date',
]);
/** What a sheet is known for by all of it, whatever the names on its rows add up to. */
const KNOWN_AS_IT_IS = new Set([
  'on_its_side',
  'by_party',
  ALL_AHEAD,
  RUNS_AHEAD,
  AT_THE_BANK,
  CLIENT_PARTS,
  OF_NO_NAMES,
  OF_OUR_OWN,
  OTHER_LIST,
]);

/** What to ask of a sheet of which only a person can tell whose names stand over its figures. */
function openNames(
  { kind, use, columns, finding }: Recognition,
  table: GridTable,
  context: SheetContext,
  names: FileNames,
): Recognition | null {
  if (finding?.code === 'added_up') return openCorner(table, context, names);
  // Where some amount of each row is read, what is said of the others is enough.
  const isAmount = (field: string | null): boolean => {
    const one = kind === null ? undefined : bookField(kind, field ?? '');
    return one !== undefined && isMoney(one);
  };
  const isRead = use && columns.some(({ field }) => isAmount(field));
  return (isRead ? null : askOfNames(table, context, names)) ?? askOfGroups(table, context, names);
}

/**
 * How many labels are read with a row for each figure, the figures and the facts over them, and
 * whether the sheet says there whose they are.
 */
function readInRows(
  { recognition: { kind, columns }, turned }: ReadByFigure,
  table: GridTable,
  fileName: string,
): { labels: number; isNamed: boolean } {
  if (kind === null || turned === null) return { labels: 0, isNamed: false };
  const { labelled, names } = turned.facts(factsAround(table, kind, fileName));
  const over = [...labelled.keys()].filter((key) => bookField(kind, key) !== undefined);
  const isName = (field: string | null): boolean => IDENTITY[kind].includes(field ?? '');
  const isNamed =
    names.some(({ value }) => !isOurs(value)) ||
    over.some(isName) ||
    columns.some(
      ({ field, column }) => isName(field) && [...cellsUnder(turned.table, column)].length > 0,
    );
  return {
    labels: labelsAmong(kind, [...columns.flatMap(({ field }) => field ?? []), ...over]),
    isNamed,
  };
}

/**
 * Says what a page of labels holds. A page of figures is an account as well, with a row for each
 * of them, and is read the way that reads the most of it. It is never a list of names.
 */
function recognizeOnPage(
  draft: Draft,
  context: SheetContext,
  names: FileNames,
  tables: readonly Draft[],
): void {
  const { page } = draft;
  if (page === undefined) return;
  if (draft.found === undefined) draft.found = draft.table;
  const { found } = draft;
  const isOver = draft.isOver === true;
  const isNamed = !isOver || areItsAccounts(tables);
  const own =
    casePage(page, context, names, { isOver, isNamed }) ??
    recognizePage(page, context, names, { isOver, isNamed });
  const byFigure =
    found === null || own?.isSettled === true ? null : recognizeByFigure(found, context, names);
  if (own === null && byFigure === null && found === null && !isOver && draft.isBeside !== true) {
    // One amount on each row and nobody they are of, which is said of the sheet as it is.
    delete draft.page;
    return;
  }
  // As much in rows as on the page goes to the rows, unless they do not say whose figures they are.
  const isMore = ({ labels, isNamed }: { labels: number; isNamed: boolean }): boolean =>
    own === null || labels > own.labels || (labels === own.labels && isNamed);
  const isByFigure =
    byFigure !== null &&
    found !== null &&
    (byFigure.turned === null
      ? REFUSED.has(byFigure.recognition.finding?.code ?? '')
      : page.isTimed || isMore(readInRows(byFigure, found, context.fileName)));
  const best = isByFigure ? byFigure : own;
  draft.table = isByFigure ? found : page.table;
  draft.turned = best?.turned ?? null;
  draft.recognition = best?.recognition ?? {
    ...notRead(page.table, null, draft.isBeside === true ? besideTable(page) : unknownPage()),
    confidence: 'unsure',
  };
}

/** Whether a sheet is read, or left out, as a page of labels. */
const isPage = ({ page, table }: Draft): boolean => page?.table === table && page !== undefined;

/**
 * The parts of a sheet without a page over its tables that is no record of its own: what it says
 * is said of the rows under it. The figures of one that is a record are its own.
 */
function withoutTitles(drafts: Draft[], contextOf: (draft: Draft) => SheetContext): Draft[] {
  const [over, ...tables] = drafts;
  if (over?.isOver !== true) return drafts;
  const { recognition, turned, choice } = over;
  const isRecord = recognition?.use === true && recognition.kind !== null && turned !== null;
  const isTheirs = tables.some((table) => table.recognition?.kind === recognition?.kind);
  const isOfList =
    over.table !== null &&
    tables.every((table) => table.recognition?.finding?.code === OTHER_LIST) &&
    isHeadOfList(over.table, contextOf(over));
  if (choice === undefined && (!isRecord || isTheirs || isOfList)) return tables;
  for (const table of tables) table.isUnderRecord = true;
  return drafts;
}

/** Whether the rows under a page are the accounts of a company they do not name: its title does, for both. */
const areItsAccounts = (tables: readonly Draft[]): boolean =>
  tables.some(
    ({ recognition, isOver }) =>
      isOver !== true &&
      recognition?.use === true &&
      recognition.kind === 'quarter' &&
      !recognition.columns.some(({ field }) => field === 'company'),
  );

/** Says what a sheet holds, by the shapes a team keeps its figures in: the plain one last. */
function recognizeDraft(
  draft: Draft,
  context: SheetContext,
  names: FileNames,
  tables: readonly Draft[] = [],
): void {
  if (draft.page !== undefined) {
    recognizeOnPage(draft, context, names, tables);
    const bought =
      draft.table === null ? null : sourcesAndUses(draft.table, draft.recognition, context, true);
    if (bought !== null) [draft.turned, draft.recognition] = [null, bought];
    return;
  }
  if (draft.table === null) return;
  const { entry, choice } = draft;
  if (entry !== undefined) {
    if (entry.kind === null) return;
    const own = { ...context, kind: entry.kind, entry: entry.columns };
    draft.recognition = { ...recognize(draft.table, own), plain: true };
    return;
  }
  const list = asList(draft.table, context) ?? draft.table;
  const spelled = withLegend(list);
  const under = withYearAbove(spelled.table);
  const { table: dated, findings: ofYear } = byItsYear(under.table, context.fileName);
  const findings = [...spelled.findings, ...under.findings, ...ofYear];
  const table = withValuesSaid(dated, context.fileName);
  draft.table = table;
  // The base case among others is a page of its own, and is read as one from here on.
  const ofCase = pageOfBaseCase(table);
  if (ofCase !== null && casePage(ofCase, context, names, { isOver: false, isNamed: true })) {
    Object.assign(draft, { page: ofCase, found: table });
    recognizeOnPage(draft, context, names, tables);
    return;
  }
  const byFigure =
    recognizeByClosing(table, context, names) ??
    recognizeByFigure(table, context, names) ??
    recognizeAcross(table, context, names) ??
    recognizeGroups(table, context, names);
  const onSide = byFigure === null ? readOnItsSide(table, context) : null;
  const isTurned = onSide !== null && onSide.turned !== null;
  draft.turned = (byFigure ?? onSide)?.turned ?? null;
  draft.recognition =
    (byFigure ?? (isTurned ? onSide : null))?.recognition ??
    // What the words over the figures are says more than that they are no names.
    (isCheck(table, context) ? null : whichAcross(table)) ??
    onSide?.recognition ??
    recognizeTable(table, context);
  const { notes = [] } = draft.recognition;
  if (findings.length > 0)
    draft.recognition = { ...draft.recognition, notes: [...findings, ...notes] };
  const read = tableOf(draft) ?? table;
  // A person who says what the rows are, or whose they are, is not told that they are nobody's.
  const isSaid = context.kind !== undefined || PARTIES.some((key) => choice?.fixed?.[key]);
  const own = isSaid
    ? null
    : (ownTotals({ table, read }, draft.recognition, context.fileName, names) ??
      ofEachVehicle(read, draft.recognition, context, names));
  // What a list is in truth says more than whose figures it adds up.
  const other =
    sourcesAndUses(table, draft.recognition, context) ??
    otherList(read, draft.recognition, context) ??
    (own === null ? null : notRead(table, draft.recognition.kind, own)) ??
    onlyRates(read, draft.recognition, context) ??
    knownByLittle(read, draft.recognition, context) ??
    ofNoNames(read, draft.recognition, context) ??
    onlyOthers(read, draft.recognition, isSaid);
  if (other === null) return;
  draft.turned = null;
  draft.recognition = other;
}

/**
 * Leaves out what is of others: people who are at no sponsor, and the accounts of our clients.
 * The portal's own workbook asks for neither.
 */
function leaveOthers(draft: Draft, context: SheetContext, names: FileNames): void {
  const { table, recognition, titleRows } = draft;
  const read = tableOf(draft);
  if (table === null || read === null || recognition === null) return;
  const ofClients =
    partsOfClients(table, recognition, context, names) ??
    ofOneClient({ table, read, titleRows }, recognition, context, names) ??
    accountsOfClients({ table, read, titleRows }, recognition, context, names);
  if (ofClients !== null) draft.turned = null;
  draft.recognition = ofClients ?? withoutOthers(table, recognition, context, names);
}

/** A list with companies and funds of sponsors as the two it is, or as the one it was. */
function inKinds(
  draft: Draft,
  context: SheetContext,
  choices: ReadonlyMap<string, BookSheetChoice>,
  isTaken: (name: string) => boolean,
): Draft[] {
  const { table, page, entry } = draft;
  if (table === null || page !== undefined || entry !== undefined) return [draft];
  const parts = companiesAndFunds(table, context, isTaken);
  return parts === null
    ? [draft]
    : parts.map((part) => {
        const { name } = part.table;
        return { ...draft, ...part, name, choice: choices.get(name), part };
      });
}

/** The fields that say which investment some figures are of. */
const PARTIES = ['fund', 'company', 'investmentNumber'] as const;
/** What can be settled by the names on the other sheets: whose fund it is, whose total it is. */
const AGAIN: ReadonlySet<string> = new Set(['which_kind', OF_OUR_OWN, WITH_WHOM_CODE]);

/**
 * A sheet someone added to the entry workbook: what was summed up, left out or not sure. It is
 * read only once a person says what it is, because the workbook's own sheets have its records.
 */
function keepApart(draft: Draft): void {
  const { recognition, table, entry, choice, name } = draft;
  if (recognition === null || table === null || entry !== undefined) return;
  const { kind, use, finding } = recognition;
  const isSettled = kind === null ? finding?.severity === 'note' : !use;
  if (isSettled || choice?.kind !== undefined) return;
  // Its name and its rows say the same: it is the workbook's own sheet, with other columns.
  if (kind !== null && entryKindOf(name) === kind) return;
  draft.turned = null;
  const rows = counted(filledRows(table.grid, table.header + 1, table.end), 'row');
  const looks = kind === null ? '' : BOOK_KIND_SPECS[kind].plural.toLowerCase();
  draft.recognition =
    kind === null
      ? {
          ...recognition,
          confidence: 'sure',
          finding: say(
            'not_of_workbook',
            'note',
            `It is no sheet of the entry workbook and its headings are none this portal knows, so nothing on it is read. It holds ${rows}.`,
          ),
        }
      : {
          ...recognition,
          use: false,
          confidence: 'unsure',
          finding: say(
            'not_of_workbook',
            'warning',
            `It is no sheet of the entry workbook, and its rows look like ${looks}. Nothing on it is read until you say what they are.`,
          ),
        };
}

/** Leaves out a sheet whose name or title says that its figures are planned, until a person says what they are. */
function leavePlanned(draft: Draft, { fileName, only, today }: SheetContext): void {
  const { recognition, table, entry, choice, titleRows } = draft;
  if (recognition === null || table === null || entry !== undefined) return;
  if (choice?.kind !== undefined) return;
  // What its name says tells more than that its figures run past today, or that its rows could be two things.
  const { kind, or } = recognition;
  const isOpen = or !== undefined || recognition.finding?.code === RUNS_AHEAD;
  const [found] = [kind, ...(or === undefined ? [] : [or])].flatMap((one) => {
    const of = isOpen ? { ...recognition, kind: one, use: true } : recognition;
    const finding = plannedSheet(table, of, { titleRows, fileName, only, today });
    return finding === null || (isOpen && finding.code !== 'planned') ? [] : [{ of, finding }];
  });
  if (found === undefined) return;
  const { of, finding } = found;
  if (finding.code !== 'planned') {
    draft.among = finding;
    return;
  }
  draft.turned = null;
  draft.recognition = { ...of, use: false, confidence: 'unsure', finding };
}

/** Whether a sheet is left out because its figures are planned. */
const isLeftAsPlanned = ({ recognition }: Draft): boolean =>
  recognition?.finding?.code === 'planned';

/** Whether a sheet that was read before the rest of its file was known can have names across it. */
const mayHoldNames = ({ entry, page, recognition }: Draft): boolean =>
  entry === undefined &&
  page === undefined &&
  !['planned', ALL_AHEAD, RUNS_AHEAD, 'not_of_workbook', AT_THE_BANK, OTHER_LIST].includes(
    recognition?.finding?.code ?? '',
  );

/** The table a sheet is read from. */
const tableOf = ({ table, turned }: Draft): GridTable | null => turned?.table ?? table;

/* ---- Sheets that are not read ---- */

/** The entry of a sheet or a table that is left out, with everything it shows. */
function leftOut(
  { name, grid, table, recognition, page }: Draft,
  finding: BookFinding,
  confidence: BookSheet['confidence'] = 'sure',
): BookSheet {
  const own = page?.table === table ? (page ?? null) : null;
  const from = own === null ? 1 : 0;
  const rows = table === null ? filledRows(grid) : filledRows(grid, table.header + from, table.end);
  const shown = own?.row ?? table;
  return {
    name,
    use: false,
    kind: recognition?.kind ?? null,
    confidence,
    headerRow: table === null || own !== null ? null : table.header + 1,
    scale: '1',
    columns: shown === null ? [] : shown.columns.map((column) => columnOf(shown, column)),
    fixed: [],
    needs: [],
    skipped: [],
    totals: [],
    findings: [finding, ...(table === null ? [] : tableNotes(table))],
    rowCount: finding.code === 'no_rows' ? 0 : rows,
  };
}

/** Whether the last line with something in it is a row of headings: a list nobody has filled in. */
function endsInHeadings({ rows }: BookGrid): boolean {
  const last = rows.findLast((row) => row.some(({ kind }) => kind !== 'empty')) ?? [];
  const words = last.filter(({ kind }) => kind !== 'empty');
  if (words.some(isNumber)) return false;
  const known = words.map(({ text }) => knownHeading(readHeading(text)));
  // One word alone must be a heading for certain: "Client".
  return words.length === 1
    ? known[0] === 'certain'
    : known.filter((word) => word !== null).length * 2 >= words.length;
}

/** Why a sheet without a table of records is left out. */
function withoutTable(draft: Draft, isAlone: boolean): BookSheet {
  const { grid, name } = draft;
  if (filledRows(grid) === 0)
    return leftOut(
      draft,
      say('empty_sheet', 'note', 'Its cells are empty. A chart or a picture is not read.'),
    );
  const reason = noRecordsReason(name, isAlone);
  if (reason !== null) return leftOut(draft, say('no_records', 'note', reason));
  if (filledRows(grid) === 1)
    return leftOut(draft, say('no_rows', 'note', 'It has one row and nothing under it.'));
  if (endsInHeadings(grid))
    return leftOut(draft, say('no_rows', 'note', 'It has headings and no rows under them.'));
  if (oneAmount(grid) !== null)
    return leftOut(
      draft,
      say(
        'of_nobody',
        'note',
        'It has one amount on each row and nothing says whose they are, so nothing on it is read. Put the name of the fund or the company over them to have them read.',
      ),
    );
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
  const { table, beside, grid } = draft;
  const { sheet, rows } = readAsItIs(draft, file);
  const read = { sheet: withHalves(sheet, grid), rows };
  if (table === null || beside === undefined || isPage(draft)) return read;
  const entry = columnOf(table, beside.year);
  return { ...read, sheet: withYearColumn(read.sheet, beside, entry, table.columns) };
}

/** The same, and for the companies or the funds of one list no word about the rows of the others. */
function readPart(draft: Draft, file: FileContext): { sheet: BookSheet; rows: BookReadRow[] } {
  const read = readDraft(draft, file);
  const { part, name } = draft;
  if (part === undefined) return read;
  const { sheet, rows } = read;
  const skipped = sheet.skipped.filter(({ row }) => !part.elsewhere.has(row - 1));
  // What the rows hold besides has an entry of its own, which is none of the two.
  if (name !== part.table.name) return { sheet: { ...sheet, skipped }, rows };
  const text = (row: number): string => rowText(part.whole.rows[row] ?? []);
  const own = part.skipped.map(({ row, reason }) => ({ row: row + 1, reason, text: text(row) }));
  return {
    sheet: {
      ...sheet,
      findings: [part.note, ...sheet.findings],
      skipped: [...skipped, ...own].sort((a, b) => a.row - b.row),
    },
    rows,
  };
}

function readAsItIs(draft: Draft, file: FileContext): { sheet: BookSheet; rows: BookReadRow[] } {
  const { table, turned, recognition, choice, titleRows } = draft;
  const only = (sheet: BookSheet): { sheet: BookSheet; rows: BookReadRow[] } => ({
    sheet,
    rows: [],
  });
  if (choice?.use === false)
    return only(leftOut(draft, say('left_out', 'note', 'You left it out.')));
  const notTaken = draft.entry?.reason ?? null;
  if (notTaken !== null) return only(leftOut(draft, notTaken));
  const own = file.isTemplate && choice?.kind === undefined;
  const notKept = own ? templateReason(draft.name, filledRows(draft.grid) - 1) : null;
  if (notKept !== null) return only(leftOut({ ...draft, recognition: null }, notKept));
  if (table === null || recognition === null)
    return only(withoutTable(draft, file.isAlone(draft.grid)));
  const { kind, use, finding, confidence } = recognition;
  if (kind === null || !use) {
    const why = draft.isBeside === true && !isPage(draft) ? ofThisHalf(finding, table) : finding;
    return only(leftOut(draft, why ?? say('not_recognized', 'warning', ''), confidence));
  }
  if (!isPage(draft) && filledRows(table.grid, table.header + 1, table.end) === 0) {
    const none = `It has headings for ${BOOK_KIND_SPECS[kind].plural.toLowerCase()} and no rows under them.`;
    return only(leftOut(draft, say('no_rows', 'note', none)));
  }
  const around = draft.entry === undefined ? factsAround : measuresAround;
  const said = around(turned?.around ?? table, kind, file.fileName, titleRows);
  const elsewhere = file.saidOfAll?.of(draft.grid.name, kind);
  const facts = { ...said, elsewhere, ...(draft.isUnderRecord === true ? { figures: [] } : {}) };
  const years = isPage(draft) ? NO_YEARS : (draft.years ?? NO_YEARS);
  if (turned === null) {
    const read = readTable({ table, kind, recognition, facts, years, choice, file });
    return 'leftOut' in read ? only(leftOut(draft, read.leftOut, read.confidence)) : read;
  }
  // Its rows are not the sheet's, so the rows a person left out are already out of it.
  const { leaveOut: _leaveOut, ...answers } = choice ?? { sheet: draft.name, use: true };
  const read = readTable({
    table: turned.table,
    kind,
    recognition,
    facts: { ...turned.facts(facts), elsewhere },
    years,
    choice: answers,
    file,
    sheet: table,
  });
  if ('leftOut' in read) return only(leftOut(draft, read.leftOut, read.confidence));
  return { sheet: turned.entry(read.sheet), rows: read.rows };
}

/** What the figures have of themselves, and no other sheet gives them. */
const isOfFigures = (field: string | null): boolean => field !== null && OF_THE_FIGURES.has(field);

/**
 * What the rows of such a sheet have that could not be read. It is said on the sheet, once and
 * where it stands, because the row of figures it was meant for only shows a gap. What a question
 * already says is left to the question.
 */
function troublesOf(
  name: string,
  { details, unlisted }: FileContext,
  own: readonly Opened[],
): BookFinding[] {
  // A row that is a record says what is wrong with it itself, but not of a figure it does not keep.
  const kept = new Map(own.map(({ from, row }) => [from, new Set(row.findings)]));
  return details.rowsOf(name).flatMap((from) =>
    from.findings.flatMap((finding): BookFinding[] => {
      const { row } = from;
      if (kept.get(from)?.has(finding) === true) return [];
      const { code, field, cell, severity } = finding;
      const domain = field === null ? undefined : bookField('holding', field)?.domain;
      const isAsked =
        code === 'asked' ||
        (code === 'unknown_term' && domain !== undefined && unlisted.asks(domain, name, row));
      if (cell === null || code === 'missing' || isAsked || field === 'asOf') return [];
      return [severity === 'error' ? { ...finding, severity: 'warning' } : finding];
    }),
  );
}

const FOR_FIGURES =
  'It says more about the investments whose figures stand on another sheet. What it says fills the gaps of their rows.';
const FOR_A_LIST =
  'It says more about investments that another sheet of this file lists. What it says fills the gaps of their rows.';

/** What a column gives for investments that are opened without it, since no schedule has them. */
function leftOf({ columns, headerRow }: BookSheet, own: readonly Opened[]): BookFinding[] {
  return columns.flatMap(({ field, letter, heading }) => {
    const rows = own.filter(({ left }) => field !== null && left.includes(field)).length;
    if (rows === 0) return [];
    const paid =
      field === 'distributions' ? ' What was paid out goes in as a payment, with its date.' : '';
    const message = `Column ${letter}, "${heading}", is not taken for ${counted(rows, 'investment')} that no schedule has figures for: a figure needs its day, and the cost or the value beside it.${paid}`;
    return say('figure_alone', 'warning', message, null, `${letter}${headerRow ?? 1}`);
  });
}

/** The entry of a sheet whose facts went to the rows of the investments they are about. */
function asDetails(sheet: BookSheet, file: FileContext, hasFigures: boolean): BookSheet {
  const { name, columns, findings, fixed, needs, skipped, rowCount } = sheet;
  const { details } = file;
  const own = details.own(name);
  const isList = !hasFigures && own.length > 0;
  const unmet = details.unmet(name).map(({ row: { row, values }, reason }) => ({
    row,
    reason,
    text: [values.investmentNumber ?? [], values.company ?? []].flat().join(' | '),
  }));
  const isGiven = details.rowsOf(name).length > own.length + unmet.length;
  if (!isList && !isGiven && !hasFigures)
    return {
      ...sheet,
      use: false,
      confidence: 'sure',
      columns: columns.map((column) => ({ ...column, field: null })),
      fixed: [],
      needs: [],
      skipped: [],
      totals: [],
      findings: [
        say(
          'details_alone',
          'warning',
          'It lists investments and gives no figure, date or number for any of them, so nothing on it is read. Give each its investment date, or put the schedule with the figures in the same file, and the two are read together.',
        ),
      ],
    };
  const day = columns.flatMap(({ field, letter, heading }) =>
    field === 'asOf' && !isList
      ? say(
          'details_day',
          'note',
          `Column ${letter}, "${heading}", is not read: the figures are of the day their own sheet gives.`,
          null,
          `${letter}${sheet.headerRow ?? 1}`,
        )
      : [],
  );
  const isOpen = (field: string): boolean =>
    isList &&
    own.some(
      ({ row, isAlone }) =>
        (row.values[field] ?? null) === null && !(isAlone && isOfFigures(field)),
    );
  const some = own.filter(({ left }) => left.length > 0).length;
  return {
    ...sheet,
    confidence: isList ? sheet.confidence : 'sure',
    columns: isList
      ? columns
      : columns.map((column) => (column.field === 'asOf' ? { ...column, field: null } : column)),
    fixed: isList ? fixed : fixed.filter(({ field }) => !isOfFigures(field)),
    // What it lacks as a schedule is not asked. How its cells are written is, as on any sheet.
    needs: needs.filter(({ field }) => Object.hasOwn(BOOK_ANSWERS, field) || isOpen(field)),
    skipped: [...skipped, ...unmet].sort((a, b) => a.row - b.row),
    findings: [
      ...(isGiven || !isList
        ? [say('details', 'note', hasFigures ? FOR_FIGURES : FOR_A_LIST)]
        : []),
      ...withoutFigures(own.length - some),
      ...withoutFigures(some, 'no cost and no value'),
      ...leftOf(sheet, own),
      // How many of its rows state no figure is said of its own rows alone: it has none for any.
      ...findings.filter(({ code }) => code !== WITHOUT_FIGURES),
      ...day,
      ...troublesOf(name, file, own),
    ],
    rowCount: rowCount - unmet.length,
  };
}

/** A file whose rows all wait to be filled in is no file that could not be read, and says so. */
const stillOpen = (sheets: readonly BookSheet[]): BookFinding[] =>
  sheets.some(({ skipped }) => skipped.some(({ reason }) => reason === REASONS.open))
    ? [
        say(
          'no_rows',
          'error',
          'No row of this file is filled in yet. Give its rows their dates and their figures, and add it again.',
        ),
      ]
    : [];

/** Reads every sheet of a file. Pure: what a file says depends on nothing but the file, the lists and the answers. */
export function readBookFile(input: BookReadInput): BookFileReading {
  const { fileName, grids, lists, bookCurrency, limits } = input;
  const choices = new Map((input.choices?.sheets ?? []).map((choice) => [choice.sheet, choice]));
  const words = { lists, terms: new Map() };
  const unlisted = new Unlisted(words, choices.values());
  const template = isTemplate(grids);
  const entries = entriesOf(grids, fileName);
  const isEntryWorkbook = isWorkbook(entries);
  // The portal's own workbook is read as it was filled in, with a word about a day that is ahead.
  const today = template || isEntryWorkbook ? undefined : input.today;
  const places = !template && !isEntryWorkbook;
  const context = { ...words, bookCurrency, places, answers: unlisted.answers, today };
  const ofGrids = grids.flatMap((grid) => {
    const entry = entryDraft(grid, entries.get(grid), choices.get(grid.name));
    if (entry !== null) return [{ grid, drafts: entry }];
    const parts = partsOf(withWholeNames(withSignsBeside(grid)), choices, fileName);
    return parts.map((part) => ({
      grid: parts.length === 1 ? grid : part.grid,
      drafts: part.drafts.map((draft) => datedDraft(draft, fileName)),
    }));
  });
  let drafts = ofGrids.flatMap((one) => one.drafts);
  const withRows = grids.filter(hasRows).map(({ name }) => name);
  const isAlone = ({ name }: BookGrid): boolean => withRows.every((other) => other === name);
  const isBeside = (pivot: GridTable, { name }: BookGrid): boolean =>
    drafts.some(
      ({ table, grid }) =>
        table !== null && table !== pivot && grid.name === name && canBeAddedUp(table),
    );
  const contextOf = ({ table, choice, grid, asFound }: Draft): SheetContext => ({
    ...context,
    titles: table === null ? [] : titlesOf(table),
    fileName,
    only: grids.length === 1,
    alone: isAlone(grid),
    beside: table !== null && isPivot(table) && isBeside(table, grid),
    kind:
      choice?.kind ??
      asFound ??
      (template && table !== null ? templateKind(table.name) : undefined),
    given: choice?.columns,
    choice,
  });
  if (!template && !isEntryWorkbook) {
    const taken = new Set([...withRows, ...drafts.map(({ name }) => name)]);
    for (const one of ofGrids)
      one.drafts = one.drafts.flatMap((draft) =>
        inKinds(draft, contextOf(draft), choices, (name) => taken.has(name)),
      );
    drafts = ofGrids.flatMap((one) => one.drafts);
  }
  const look = (draft: Draft): void => {
    recognizeDraft(draft, contextOf(draft), new FileNames());
    if (isEntryWorkbook) keepApart(draft);
    else leaveOthers(draft, contextOf(draft), new FileNames());
    if (!template) leavePlanned(draft, contextOf(draft));
  };
  for (const draft of drafts) look(draft);
  for (const draft of template || isEntryWorkbook ? [] : drafts) {
    const kind = keptKind(draft, look);
    if (kind === null) continue;
    draft.asFound = kind;
    look(draft);
  }
  const known = drafts.flatMap((draft) => {
    const { recognition } = draft;
    const table = tableOf(draft);
    return table === null || recognition?.use !== true ? [] : [{ table, recognition }];
  });
  const names = namesOf(known);
  learnIds(names, known);
  const schedule = known.some(
    ({ recognition: { kind, details } }) => kind === 'holding' && details !== true,
  );
  /** With the names of the other sheets, and among the parts of its own. */
  const lookAgain = (draft: Draft, place = draft): void => {
    const { kind = null } = draft.recognition ?? {};
    // A name alone over some figures is whose they are once another sheet lists it.
    const isOpen = draft.turned !== null || draft.recognition?.finding?.code === 'by_party';
    // Whose fund a list is of can be known from another sheet that names it.
    const isAgain =
      AGAIN.has(draft.recognition?.finding?.code ?? '') || namesPayees(draft.recognition);
    const again = isAgain ? { ...contextOf(draft), known: names } : contextOf(draft);
    if (isOpen || (draft.page !== undefined && !isEntryWorkbook)) {
      const own = ofGrids.find((one) => one.drafts.includes(place))?.drafts;
      recognizeDraft(draft, again, names, own);
    } else if (isAgain) recognizeDraft(draft, again, names);
    // Companies with a date they were bought say more about the investments of the schedule.
    else if (schedule && kind === 'company' && !template)
      recognizeDraft(draft, { ...contextOf(draft), schedule }, names);
    // Names across a table can be known from another sheet alone.
    else if (draft.table !== null && mayHoldNames(draft)) {
      const across =
        recognizeAcross(draft.table, contextOf(draft), names) ??
        recognizeGroups(draft.table, contextOf(draft), names);
      if (across !== null) {
        const read = across.turned?.table ?? draft.table;
        const ofNobody = ofNoNames(read, across.recognition, contextOf(draft));
        [draft.turned, draft.recognition] =
          ofNobody === null ? [across.turned, across.recognition] : [null, ofNobody];
      }
    }
    // The sheet that lists the sponsors knows them better than the words in their names.
    if (!isEntryWorkbook) leaveOthers(draft, contextOf(draft), names);
    // One that was looked at again is planned as before.
    if (!template) leavePlanned(draft, contextOf(draft));
    const table = tableOf(draft);
    if (table === null || draft.recognition === null) return;
    if (draft.entry !== undefined) {
      // Read as it was made, but for a column somebody added that says which case each row is.
      if (kind !== null && isOfPlans(kind))
        draft.recognition = withPlanned(table, draft.recognition);
      return;
    }
    if (isLeftAsPlanned(draft)) return;
    // A person who says what the rows are has the first group of several read, and is told of the rest.
    const byGroup =
      draft.choice?.kind === undefined &&
      !KNOWN_AS_IT_IS.has(draft.recognition.finding?.code ?? '') &&
      !isPivot(table) &&
      !isPage(draft)
        ? (recognizeByParty(table, names) ??
          openNames(draft.recognition, table, contextOf(draft), names) ??
          recognizeByGroup(table, draft.recognition))
        : null;
    const named = nameByLists(table, nameByContents(table, draft.recognition, names), names);
    draft.recognition = byGroup ?? withDifferences(table, linkIds(table, named, names));
    if (template && draft.choice?.kind === undefined)
      draft.recognition = settled(draft.recognition);
    else if (draft.turned === null) draft.recognition = withPlanned(table, draft.recognition);
    // The name of a file is explained once one of its sheets is the plan.
    const { among } = draft;
    if (among !== undefined && (among.code !== 'planned_file' || !drafts.some(isLeftAsPlanned)))
      draft.recognition = {
        ...draft.recognition,
        notes: [...(draft.recognition.notes ?? []), among],
      };
  };
  for (const draft of drafts) lookAgain(draft);
  for (const one of ofGrids) one.drafts = withoutTitles(one.drafts, contextOf);
  drafts = ofGrids.flatMap((one) => one.drafts);
  const file: FileContext = {
    ...context,
    fileName,
    names,
    details: new Details(names),
    unlisted,
    isTemplate: template,
    isAlone,
    workbook: template || isEntryWorkbook ? new Map() : ofWorkbook(grids),
    elsewhere: template || isEntryWorkbook ? new Map() : namedElsewhere(grids),
    saidOfAll: template || isEntryWorkbook ? undefined : new WorkbookFacts(grids, input.today),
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
  // What a sheet without figures says of the investments is read first: it fills the others' gaps.
  const saysMore = new Map<Draft, BookSheet>();
  for (const draft of drafts) {
    if (draft.recognition?.details !== true || draft.choice?.use === false) continue;
    const { sheet, rows } = readDraft(draft, file);
    file.details.add(sheet, rows);
    saysMore.set(draft, sheet);
  }
  let read = drafts.map((draft) => (saysMore.has(draft) ? null : readPart(draft, file)));
  const asPlanned = read.flatMap((one) => one?.sheet ?? []);
  for (const [i, draft] of drafts.entries()) {
    const sheet = read[i]?.sheet;
    if (sheet === undefined || draft.table === null || draft.choice?.kind !== undefined) continue;
    const finding = besideVehicles(sheet, asPlanned);
    if (finding === null) continue;
    draft.turned = null;
    draft.recognition = notRead(draft.table, 'commitment_plan', finding);
    read[i] = readPart(draft, file);
  }
  // One table can have our position in a company and the company's own figures.
  if (!template && !isEntryWorkbook)
    ({ drafts, read } = withSecondKinds(drafts, read, {
      fileName,
      names,
      choiceOf: (name) => choices.get(name),
      read: (draft, of, isTrial) => {
        look(draft);
        lookAgain(draft, of);
        const apart = { unlisted: new Unlisted(words, []), details: file.details.apart() };
        return readPart(draft, isTrial ? { ...file, ...apart } : file);
      },
    }));
  // And a list of payments what each investment is worth today.
  if (!template && !isEntryWorkbook)
    ({ drafts, read } = withValuesOfToday(drafts, read, {
      today,
      choiceOf: (name) => choices.get(name),
      draftOf: (from, { name, choice, table }) => {
        const { grid, titleRows } = from;
        const one: Draft = {
          ...{ name, grid, table: from.table, titleRows, choice },
          ...{ recognition: null, turned: null },
        };
        const around = from.table ?? table;
        const asked = { ...contextOf(one), kind: choice.kind, titles: titlesOf(around) };
        one.recognition = recognizeTable(table, { ...asked, given: undefined });
        one.turned = { table, around, facts: (facts) => facts, entry: (sheet) => sheet };
        return one;
      },
      read: (draft, isTrial) => {
        const apart = { unlisted: new Unlisted(words, []), details: file.details.apart() };
        return readPart(draft, isTrial ? { ...file, ...apart } : file);
      },
    }));
  const hasFigures = read.some((one) => one?.rows.some(({ kind }) => kind === 'holding') === true);
  file.details.settle(hasFigures);
  const rows = drafts.flatMap((draft, i) => {
    const more = saysMore.get(draft);
    return more === undefined
      ? (read[i]?.rows ?? [])
      : file.details.own(more.name).map(({ row }) => row);
  });
  const asRead = drafts.flatMap((draft, i) => {
    const more = saysMore.get(draft);
    if (more !== undefined) return asDetails(more, file, hasFigures);
    const sheet = read[i]?.sheet;
    if (sheet === undefined) return [];
    if (!template || sheet.name !== 'Control totals' || sheet.use) return sheet;
    const holdings = rows.filter((row) => row.sheet === 'Holdings');
    const compared = controlFindings(draft.grid, holdings, context);
    return { ...sheet, findings: [...sheet.findings, ...compared] };
  });
  const once =
    template || isEntryWorkbook
      ? { sheets: asRead, rows }
      : withoutRepeats({
          sheets: asRead,
          rows,
          isChosen: (name) => choices.get(name)?.kind !== undefined,
          namesOf: (name) => {
            const draft = drafts.find((one) => one.name === name);
            const table = draft?.table ?? null;
            return [draft?.grid.name ?? name, ...(table === null ? [] : titlesOf(table))];
          },
          lineOf: (name, row) =>
            rowText(drafts.find((draft) => draft.name === name)?.grid.rows[row - 1] ?? []),
          leave: (name, row) => unlisted.leave(name, row),
        });
  // The lines over a sheet that is not read can say the currency and the day as well.
  const overUnread = drafts.flatMap(({ name, table, grid }) => {
    const isRead = once.sheets.some((sheet) => sheet.name === name && sheet.use);
    if (template || isEntryWorkbook || isRead || table === null || grid.hidden?.sheet === true)
      return [];
    return { name, codes: saidOver(table, fileName, bookCurrency), day: dayOver(table, fileName) };
  });
  const codesUnread = new Map(
    overUnread.flatMap(({ name, codes }) => (codes.length === 0 ? [] : [[name, codes] as const])),
  );
  const daysUnread = new Map(
    overUnread.flatMap(({ name, day }) => (day === undefined ? [] : [[name, day] as const])),
  );
  const sheets = withCutLists(
    template || isEntryWorkbook
      ? once.sheets
      : withOtherDays(
          withOtherCurrencies(once.sheets, once.rows, bookCurrency, codesUnread),
          once.rows,
          { unread: daysUnread, today },
        ),
    rows,
    ofGrids.map(({ grid, drafts: own }) => ({ grid, names: own.map(({ name }) => name) })),
  );
  if (once.rows.length > limits.maxRows) {
    const message = `The file has ${once.rows.length} rows to take in, and one file can have ${limits.maxRows}. Leave some sheets out, or split the file and add its parts one by one.`;
    return { sheets, rows: [], findings: [say('too_many_rows', 'error', message)] };
  }
  return {
    sheets: unlisted.askUnder(sheets),
    rows: once.rows,
    findings: once.rows.length > 0 ? [] : stillOpen(sheets),
  };
}
