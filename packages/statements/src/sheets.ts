import type { BookFinding, BookKind, BookSheet, BookSheetChoice } from '@pb/contracts';
import { Unlisted, bookField, ownSheetsOf, readBookFile, sheetNotes } from '@pb/validation';
import type { BookFileReading, BookGrid, BookReadInput, BookReadRow } from '@pb/validation';
import { parseCellReference } from '@pb/xlsx';
import { AS_BOOK, openAs, readEach } from './book.js';
import type { BookPaperInput, SheetInput } from './book.js';
import type { PaperKind } from './figures.js';
import { kindInName, repeatsOf, titlesOf } from './kind.js';
import type { Title } from './kind.js';
import { paperOfGrid } from './paper.js';
import type { Paper } from './paper.js';
import { NOT_STATED } from './reading.js';
import type { PaperReading } from './reading.js';

/*
 * A workbook with sheets laid out as papers (decision 0041, D41). A statement or a notice in a
 * workbook is a page of labels with a figure beside or under each, as its PDF is, and is read by
 * the same labels. A sheet is read so when it says what it is and the labels know its main
 * figures. A list, with a row for each record, stays with the reader of tables, also where it
 * stands under a paper on the same sheet, and so does a page that reader gets more from. No answer
 * about a figure moves a sheet from one to the other: only what a person says the sheet is does,
 * and the row of its headings.
 */

export type BookSheetsInput = BookReadInput & Pick<BookPaperInput, 'whose' | 'remembered'>;

export function readBookSheets(input: BookSheetsInput): BookFileReading {
  const own = ownSheetsOf(input.grids, input.fileName);
  const filled = input.grids.filter(({ rows }) => rows.some((row) => row.some(isFilled)));
  const tabs = filled.flatMap((grid) =>
    own.has(grid) ? [] : (papersOn(grid, input, filled.length === 1) ?? []),
  );
  if (tabs.length === 0) return readBookFile(input);
  const papers = readPages(
    tabs.flatMap(({ pages }) => pages),
    input,
  );
  return joined(input.grids, readLists(tabs, input), papers);
}

/** What the reader of tables reads: the other sheets, and the lists under a paper. */
function readLists(tabs: readonly Tab[], input: BookSheetsInput): BookFileReading {
  const tabOf = new Map(tabs.map((tab) => [tab.sheet, tab]));
  const grids = input.grids.filter((grid) => tabOf.get(grid)?.below !== null);
  if (grids.length === 0) return { sheets: [], rows: [], findings: [] };
  // What a fund lists under our account with it is what the fund holds, and not what we do.
  const told = new Set(input.choices?.sheets?.map(({ sheet }) => sheet));
  const ofFund = tabs.flatMap(({ held }) => held.filter((name) => !told.has(name)));
  const sheets = [
    ...(input.choices?.sheets ?? []),
    ...ofFund.map((sheet) => ({ sheet, use: true, kind: 'fund_holding' as const })),
  ];
  const read = readBookFile({
    ...{ ...input, grids },
    ...(ofFund.length === 0 ? {} : { choices: { ...input.choices, sheets } }),
  });
  const isBelow = (name: string): boolean =>
    tabs.every(({ sheet, below }) => {
      const start = below === null ? null : startOf(name, sheet.name);
      return below === null || start === null || start >= below;
    });
  return {
    ...read,
    sheets: read.sheets.filter(({ name }) => isBelow(name)),
    rows: read.rows.filter(({ sheet }) => isBelow(sheet)),
  };
}

/** The row a part of a sheet starts on by its name ("Q2, from row 18"), zero-based; null for another sheet. */
function startOf(name: string, tab: string): number | null {
  if (name === tab) return 0;
  if (!name.startsWith(`${tab}, `)) return null;
  const [, row] = /^, (?:from row|rows) (\d+)/.exec(name.slice(tab.length)) ?? [];
  return row === undefined ? 0 : Number(row) - 1;
}
const isFilled = ({ kind }: BookGrid['rows'][number][number]): boolean => kind !== 'empty';
const choiceOf = ({ choices }: BookSheetsInput, name: string): BookSheetChoice | undefined =>
  choices?.sheets?.find(({ sheet }) => sheet === name);

/* ---- Which sheets are papers ---- */

/** A sheet that is read as a paper, or one of the papers on it. */
interface Page {
  /** What its reading goes by. */
  name: string;
  sheet: BookGrid;
  /** Its own rows, zero-based, and the sheet with nothing on the others. */
  from: number;
  to: number;
  grid: BookGrid;
  paper: Paper;
  /** What its tab says it is, where it has no title of its own. */
  told: PaperKind | null;
}

/** A sheet with more lines than this is a list, whatever its title says. */
const MOST_LINES = 400;
/** One that does not say what it is may have so many, for its figures to be asked. */
const MOST_UNTITLED = 150;
/** What a sheet can say it is. */
const BY_TITLE: ReadonlySet<BookKind> = new Set(['statement', 'notice']);
/** What a sheet is a paper of only at a person's word: on its own it is a table. */
const BY_WORD: ReadonlySet<BookKind> = new Set(['quarter', 'fund_holding']);

/** A sheet with the papers it is, one below the other. */
interface Tab {
  sheet: BookGrid;
  pages: Page[];
  /** The row a list under them starts on, zero-based. */
  below: number | null;
  /** The lists under them that say what is held. */
  held: string[];
}

/** The papers a sheet is, or null for a sheet that is none. */
function papersOn(sheet: BookGrid, input: BookSheetsInput, isOnly: boolean): Tab | null {
  const { headerRow, kind: said } = choiceOf(input, sheet.name) ?? {};
  if (headerRow !== undefined) return null;
  if (said !== undefined && !BY_TITLE.has(said) && !BY_WORD.has(said)) return null;
  const paper = paperOfGrid(sheet);
  if (paper.lines.length === 0 || paper.lines.length > MOST_LINES) return null;
  const title = titlesOf(paper).find(({ kind }) => kind !== 'report') ?? null;
  const told = title === null ? toldBy([sheet.name, ...(isOnly ? [input.fileName] : [])]) : null;
  if (said === undefined && title === null && told === null && paper.lines.length > MOST_UNTITLED)
    return null;
  const from: Known = { said, isTold: title !== null || told !== null };
  const whole: Page = {
    ...{ name: sheet.name, sheet, told, paper, grid: sheet },
    ...{ from: 0, to: sheet.rows.length - 1 },
  };
  const parts = title === null ? [] : partsOf(whole, title);
  // A title that is printed again over one account alone is a heading in it.
  const known = parts.filter((page) => knownOf(readAs(page, input, said)) !== 'nothing');
  const pages = known.length > 1 ? parts : [whole];
  if (pages.every((page) => isPage(page, input, from)))
    return { sheet, pages, below: null, held: [] };
  return pages.length > 1 ? null : aboveList(whole, input, from);
}

/** A paper with a list under it that gives it no figure: the payments of its period, what the fund holds. */
function aboveList(whole: Page, input: BookSheetsInput, from: Known): Tab | null {
  const all = readAs(whole, input, from.said);
  if (knownOf(all) !== 'all') return null;
  const { sheet } = whole;
  const lists = asTable(whole, input, from.said).sheets.flatMap(({ name, kind, use, rowCount }) => {
    const start = use && rowCount > 0 ? startOf(name, sheet.name) : null;
    return start === null || start === 0 ? [] : [{ name, kind, start }];
  });
  for (const { start } of lists.toSorted((a, b) => a.start - b.start)) {
    const page = rowsOf(whole, 0, start - 1, sheet.name);
    if (!saysTheSame(readAs(page, input, from.said), all) || !isPage(page, input, from)) continue;
    const held = lists.filter((one) => one.start >= start && one.kind === 'holding');
    return { sheet, pages: [page], below: start, held: held.map(({ name }) => name) };
  }
  return null;
}

/** Whether a part of a paper gives every figure and name of the whole. */
function saysTheSame(part: PaperReading | null, whole: PaperReading | null): boolean {
  if (whole === null || part?.kind !== whole.kind) return false;
  if (part.fund.value !== whole.fund.value || part.investor.value !== whole.investor.value)
    return false;
  return Object.entries(whole.figures).every(
    ([key, { value }]) => value === null || part.figures[key]?.value === value,
  );
}

/** What the name of a tab says it is, or of a file with one sheet. */
function toldBy(names: readonly string[]): PaperKind | null {
  for (const name of names) {
    const kind = kindInName(name.replace(/\.[a-z0-9]{1,5}$/i, ''));
    if (kind !== null && kind !== 'report') return kind;
  }
  return null;
}

/** The parts of a sheet that has its title again further down, each from one title to the next. */
function partsOf(whole: Page, title: Title): Page[] {
  const { sheet, paper, to: last } = whole;
  const starts = [0, ...repeatsOf(paper, title).map((at) => headOf(paper, title, at))];
  return starts.map((from, index): Page => {
    const to = (starts[index + 1] ?? last + 1) - 1;
    return rowsOf(whole, from, to, `${sheet.name}, rows ${from + 1} to ${to + 1}`);
  });
}

/** Some rows of a sheet as a paper of their own, each still the row it is. */
function rowsOf(whole: Page, from: number, to: number, name: string): Page {
  const rows = whole.sheet.rows.map((row, at) => (at < from || at > to ? [] : row));
  const grid = { ...whole.sheet, rows };
  return { ...whole, name, from, to, grid, paper: paperOfGrid(grid) };
}

/**
 * The row a paper further down begins on: the one of its title, or of what stands over it as it
 * stands over the first one, the name of the fund for one.
 */
function headOf({ lines }: Paper, title: Title, at: number): number {
  const standsAlike = (above: number): boolean => {
    const [first, other] = [title.at, at].map((of) => {
      const [line, own] = [lines[of - above], lines[of]];
      return line === undefined || own === undefined
        ? null
        : `${String(own.line - line.line)} ${String(line.cells[0]?.left)}`;
    });
    return first !== null && first === other;
  };
  let above = 0;
  while (above < title.at && standsAlike(above + 1)) above += 1;
  return (lines[at - above]?.line ?? 1) - 1;
}

/** The sheet with nothing said of it but what it is, so that no other answer changes what it is taken for. */
const asSaid = (input: BookSheetsInput, name: string, kind?: BookKind): BookSheetsInput => ({
  ...input,
  choices: kind === undefined ? undefined : { sheets: [{ sheet: name, use: true, kind }] },
});
const readAs = (page: Page, input: BookSheetsInput, said?: BookKind): PaperReading | null =>
  openAs(paperInput(page, asSaid(input, page.name, said)))?.reading ?? null;

/** What the reader of tables makes of a page. */
const asTable = ({ grid }: Page, input: BookSheetsInput, said?: BookKind): BookFileReading =>
  readBookFile({ ...asSaid(input, grid.name, said), grids: [grid] });

/** What a person says a sheet is, and whether its title or its tab says it. */
interface Known {
  said: BookKind | undefined;
  isTold: boolean;
}

/** Whether a sheet is read as a paper: the labels know what it cannot be without, and it is no list. */
function isPage(page: Page, input: BookSheetsInput, { said, isTold }: Known): boolean {
  const reading = readAs(page, input, said);
  const known = knownOf(reading);
  const is = reading?.kind ?? null;
  if (reading === null || is === null || known === 'nothing') return false;
  const table = asTable(page, input, said);
  const records = table.rows.filter((row) => amountsOf(row).length > 0);
  if (said === undefined && !isTold) {
    const isStatement = is === 'capital_account' && reading.fund.value !== null;
    return isStatement && known === 'all' && table.rows.length === 0;
  }
  const paper = readingOf(paperInput(page, asSaid(input, page.name, said)));
  if (said !== undefined && BY_WORD.has(said))
    return records.length === 0 || asksLess(paper, table);
  if (known === 'undated' && records.length > 0) return false;
  // Of a list of accounts only our own are read, which the labels part from the others.
  const { accounts } = reading;
  const kind = AS_BOOK[is];
  const isOfOthers = accounts.some(({ name }) => (input.whose?.(name) ?? null) === null);
  if (isList(records, kind) && !(isOfOthers && isOneForEach(records, kind))) return false;
  // The reader of tables takes a sheet as one, and no part of it.
  const isPart = page.grid !== page.sheet;
  return accounts.length > 0 || isPart || !saysMore(table, paper);
}

/** What one paper says of every account on it: its fund and its days. */
const OF_THE_PAPER = ['fund', 'asOf', 'date', 'issueDate', 'dueDate'];
/** Whether the records are one statement or notice for each of several accounts. */
const isOneForEach = (records: readonly BookReadRow[], kind: BookKind): boolean =>
  records.every((row) => row.kind === kind || (kind === 'notice' && row.kind === 'cash_flow')) &&
  OF_THE_PAPER.every((key) => new Set(records.map(({ values }) => values[key] ?? null)).size < 2);

/** How much of what a paper of its kind cannot be without the labels know. */
function knownOf(reading: PaperReading | null): 'nothing' | 'undated' | 'all' {
  const kind = reading?.kind ?? null;
  if (reading === null || kind === null) return 'nothing';
  const { figures, accounts, holdings } = reading;
  // A figure that is seen, and not taken for a reason, is known all the same.
  const isSeen = (key: string): boolean => {
    const { value = null, why = NOT_STATED } = figures[key] ?? {};
    return value !== null || why !== NOT_STATED;
  };
  if (kind === 'company_report' || kind === 'fund_report')
    return holdings.length > 0 || Object.keys(figures).some(isSeen) ? 'all' : 'nothing';
  if (accounts.length > 0) return 'all';
  if (kind !== 'capital_account') return isSeen('amount') ? 'all' : 'nothing';
  if (!isSeen('ending_capital_balance')) return 'nothing';
  return (figures.period_end?.value ?? null) === null ? 'undated' : 'all';
}

const MONEY = new Set<string | undefined>(['amount', 'signed']);
/** The rows of the sheet that the amounts of a record stand on. */
const amountsOf = ({ kind, values, cells }: BookReadRow): number[] =>
  Object.entries(cells).flatMap(([key, cell]) => {
    const isAmount = MONEY.has(bookField(kind, key)?.type) && (values[key] ?? null) !== null;
    return isAmount ? (parseCellReference(cell)?.row ?? []) : [];
  });

/**
 * Whether the records a sheet gives as a table are a list: two of them stand on rows of their own,
 * an account is given for one day after another, or its one record is a row under headings.
 */
function isList(records: readonly BookReadRow[], kind: BookKind): boolean {
  const rows = records.map((record) => new Set(amountsOf(record)));
  const isApart = (one: Set<number>, other: Set<number>): boolean =>
    ![...one].some((row) => other.has(row));
  if (rows.some((one, at) => rows.slice(at + 1).some((other) => isApart(one, other)))) return true;
  const closings = records.filter(({ values }) => (values.value ?? null) !== null);
  const days = new Set(closings.flatMap(({ values }) => values.asOf ?? []));
  if (days.size > 1 && days.size === closings.length) return true;
  const [only, ...others] = records;
  if (only === undefined || others.length > 0 || only.kind !== kind) return false;
  return rows[0]?.size === 1 && amountsOf(only).length > 1;
}

const asks = ({ sheets }: BookFileReading): number => sheets.flatMap(({ needs }) => needs).length;
const asksLess = (one: BookFileReading, other: BookFileReading): boolean => asks(one) < asks(other);

const givenOn = ({ values }: BookReadRow): number =>
  Object.values(values).filter((value) => value !== null).length;

/**
 * Whether the reader of tables gives the one record of a paper with all the labels give for it, and
 * more, or asks less. Where both say the same the page is a paper, so that it is checked as one.
 */
function saysMore(table: BookFileReading, paper: BookFileReading): boolean {
  const [one, ...others] = table.rows;
  const [own] = paper.rows;
  if (one === undefined || own === undefined || others.length > 0) return false;
  if (one.kind !== own.kind || asksLess(paper, table)) return false;
  const isAll = Object.entries(own.values).every(
    ([key, value]) => value === null || one.values[key] === value,
  );
  return isAll && (asksLess(table, paper) || givenOn(one) > givenOn(own));
}

/* ---- Reading them ---- */

const unlistedOf = ({ lists, choices }: BookSheetsInput): Unlisted =>
  new Unlisted({ lists, terms: new Map() }, choices?.sheets ?? []);

/** A page as the reader of papers takes one. */
const paperInput = (
  { name, paper, told }: Page,
  input: BookSheetsInput,
  unlisted = unlistedOf(input),
): SheetInput => ({
  ...input,
  ...{ name, paper, unlisted },
  file: paper,
  choice: choiceOf(input, name),
  ...(told === null ? {} : { told }),
});

/** A page as a file of its own: one sheet, or one for each account it gives. */
function readingOf(input: SheetInput): BookFileReading {
  const { papers, findings } = readEach(input);
  return {
    sheets: papers.map(({ sheet }) => sheet),
    rows: papers.flatMap(({ rows }) => rows),
    findings,
  };
}

function readPages(pages: readonly Page[], input: BookSheetsInput): BookFileReading {
  const unlisted = unlistedOf(input);
  const read = pages.map((page): BookFileReading => {
    const reading = readingOf(paperInput(page, input, unlisted));
    // What the sheet hides, and the formulas it was saved without, are said as they are of a table.
    const notes = sheetNotes(page.grid, page.from, page.to + 1);
    const sheets = reading.sheets.map((sheet) =>
      sheet.use ? { ...sheet, findings: [...notes, ...sheet.findings] } : sheet,
    );
    return { ...reading, sheets };
  });
  return {
    sheets: unlisted.askUnder(read.flatMap(({ sheets }) => sheets)).map(sheetInWords),
    rows: read
      .flatMap(({ rows }) => rows)
      .map((row) => ({ ...row, findings: row.findings.map(saidOfSheet) })),
    findings: read.flatMap(({ findings }) => findings).map(saidOfSheet),
  };
}

/** The two readings as one file, its sheets in the order of its tabs. */
function joined(
  grids: readonly BookGrid[],
  tables: BookFileReading,
  papers: BookFileReading,
): BookFileReading {
  // "Q2, from row 30" and "Q2, rows 1 to 28" are parts of "Q2".
  const tabOf = (name: string): number => {
    const own = grids.flatMap((grid, at) => (name.startsWith(grid.name) ? [{ grid, at }] : []));
    own.sort((a, b) => b.grid.name.length - a.grid.name.length);
    return own[0]?.at ?? grids.length;
  };
  const sheets = [...papers.sheets, ...tables.sheets].toSorted(
    (a, b) => tabOf(a.name) - tabOf(b.name),
  );
  const places = new Map(sheets.map(({ name }, at) => [name, at]));
  const placeOf = ({ sheet }: BookReadRow): number => places.get(sheet) ?? sheets.length;
  const isRead = papers.rows.length > 0;
  return {
    sheets,
    rows: [...papers.rows, ...tables.rows].toSorted((a, b) => placeOf(a) - placeOf(b)),
    findings: [
      ...papers.findings,
      ...tables.findings.filter(({ code }) => !isRead || code !== 'no_rows'),
    ],
  };
}

/* ---- Words ---- */

/** What is said of a paper as it is said of a sheet. What the sheet says itself stays as it is. */
function inWordsOfSheet(text: string): string {
  return text
    .split(/("[^"]*")/)
    .map((part) =>
      part.startsWith('"')
        ? part
        : part
            .replace(/\bPage 1\b/g, 'The sheet')
            .replace(/,? on page 1\b/g, '')
            .replace(/\bpaper\b/g, 'sheet'),
    )
    .join('');
}

const saidOfSheet = (finding: BookFinding): BookFinding => ({
  ...finding,
  message: inWordsOfSheet(finding.message),
});

const sheetInWords = (sheet: BookSheet): BookSheet => ({
  ...sheet,
  fixed: sheet.fixed.map((one) => ({ ...one, from: inWordsOfSheet(one.from) })),
  needs: sheet.needs.map((need) => ({
    ...need,
    label: inWordsOfSheet(need.label),
    reason: inWordsOfSheet(need.reason),
  })),
  findings: sheet.findings.map(saidOfSheet),
});
