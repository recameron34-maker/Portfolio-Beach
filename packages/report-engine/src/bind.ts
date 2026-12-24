import { dateWords, quarterWords } from '@pb/calc';
import { STATISTIC_NAMES } from '@pb/contracts';
import type { StyledCell, StyledSheetInput, StyledWorkbookInput, TextStyleName } from '@pb/xlsx';
import { MARK_DATE_PLACEHOLDER, STALE_NOTE } from './content.js';
import type { ContentStatistic, PackageContent } from './content.js';
import { hasEndNav } from './exchange.js';
import type { QaLine, QaSnapshot } from './qa.js';
import { NUMBER_STYLE, TEMPLATE_TOKENS, isTemplateToken } from './template.js';
import type {
  ReportTemplate,
  StatisticToken,
  TemplateBlock,
  TemplateColumn,
  TokenKind,
  TokenRows,
  TokensOf,
} from './template.js';
import { soleVehicle } from './vehicles.js';
import {
  BASIS_WORDS,
  LABEL_WORDS,
  MARK_WORDS,
  REALIZATION_WORDS,
  REVIEW_COPY_WORDS,
} from './words.js';
import type { MarkState } from './words.js';

/*
 * The binder (decision 0031, D6 and D16): a template and the content of a package become the
 * typed cells of a workbook. Every token resolves to a value of the content or of the lock; a
 * figure is the content's decimal string, written as it is stored; a figure or a date the
 * content does not hold is the missing placeholder as text, never zero and never an empty
 * cell; a date is words. Nothing here reads a live record, a clock or anything but its inputs.
 */

/**
 * What ties a kept file to the approval it was made at: the package's version, the hash of the
 * approved content and the day of the approval where the portal is, as an ISO date (fileLockOf).
 */
export interface KeptLock {
  version: number;
  contentHash: string;
  approvedOn: string;
}

/**
 * The lock of a review copy (decision 0031, D19): the package's version and nothing of an
 * approval, for there is none. Where a kept file carries the content hash a review copy says
 * `REVIEW_COPY_WORDS`, and where it carries the approval date the missing placeholder (rule 10).
 */
export interface ReviewLock {
  version: number;
  review: true;
}

/** The lock a file is made with: a kept file's approval, or a review copy's want of one. */
export type FileLock = KeptLock | ReviewLock;

/** The words a file takes from config: the missing-value placeholder (`missingValue` of config/brand.json). */
export interface FileWords {
  missing: string;
}

/**
 * Content a file can be made from: the snapshot with the names and the notes of version 2 or
 * later, each line's realization from version 4, and from version 5 the approved statistics the
 * package cites.
 */
export interface FileContent extends QaSnapshot {
  names: PackageContent['names'];
  notes: readonly { code: string; text: string }[];
  statistics?: readonly ContentStatistic[] | undefined;
}

/** A note about one line, as the notes table prints it. */
export interface FileNote {
  /** Its number in the notes table, from 1. */
  mark: string;
  ref: string;
  code: string;
  /** The note's sentence, with the date of the line's mark where the sentence takes it. */
  sentence: string;
}

/** The code of the note that says what currency a position is kept in: the content's own words, and none of the library's. */
const EXCHANGE_NOTE = 'exchange';

/**
 * The notes of a file, line by line in the content's order: for each line its footnotes as the
 * content lists them, then that it was entered in the quarter, then that it has no end NAV, the
 * last two only where the content cites the note, and at last the currency the position is kept in
 * with the rates its line was put into the package's at. Numbered from 1 in that order, so the
 * marks rise down the positions table.
 */
export function fileNotes(content: FileContent, missing: string): FileNote[] {
  const sentenceOf = (code: string): string | undefined =>
    content.notes.find((n) => n.code === code)?.text;
  const out: FileNote[] = [];
  const add = (line: QaLine, code: string, sentence: string): void => {
    const dated = line.endNavMarkDate === null ? missing : dateWords(line.endNavMarkDate);
    out.push({
      mark: String(out.length + 1),
      ref: line.ref,
      code,
      sentence: sentence.replaceAll(MARK_DATE_PLACEHOLDER, dated),
    });
  };
  for (const line of content.lines) {
    for (const footnote of content.footnotes)
      if (footnote.ref === line.ref) add(line, footnote.code, sentenceOf(footnote.code) ?? missing);
    const entered = line.enteredInPeriod ? sentenceOf('entered_in_period') : undefined;
    if (entered !== undefined) add(line, 'entered_in_period', entered);
    const unmarked = hasEndNav(line) ? undefined : sentenceOf('no_mark');
    if (unmarked !== undefined) add(line, 'no_mark', unmarked);
    if (line.exchange !== undefined) add(line, EXCHANGE_NOTE, line.exchange.note);
  }
  return out;
}

/** What a token gives: text or a decimal string, or null when the content does not hold it. */
export type Value = string | null;

interface Bound {
  content: FileContent;
  lock: FileLock;
  notes: readonly FileNote[];
}

const dateOf = (iso: string | null): Value => (iso === null ? null : dateWords(iso));

function nameOf(bound: Bound, ref: string, part: 'company' | 'vehicle' | 'sponsor'): Value {
  const lines = bound.content.names.lines;
  return Object.hasOwn(lines, ref) ? (lines[ref]?.[part] ?? null) : null;
}

/**
 * An approved statistic as a file prints it (decision 0031, As built: Group E, decision 2): its
 * value with its as-of date in words, "14 as of Mar 31, 2025". A statistic the content does not
 * record is the missing placeholder, never a figure made up (rule 10).
 */
function statisticWords(content: FileContent, name: string): Value {
  const cited = content.statistics?.find((s) => s.name === name);
  return cited === undefined ? null : `${cited.value} as of ${dateWords(cited.asOf)}`;
}

const STATISTIC_FIELDS = Object.fromEntries(
  STATISTIC_NAMES.map((name) => [`stat.${name}`, (b: Bound) => statisticWords(b.content, name)]),
) as Record<StatisticToken, (bound: Bound) => Value>;

const PACKAGE: Readonly<Record<TokensOf<'package'>, (bound: Bound) => Value>> = {
  'client.name': (b) => b.content.names.client,
  'file.vehicle': (b) => soleVehicle(b.content),
  'period.quarter': (b) => quarterWords(b.content.periodEnd),
  'period.end': (b) => dateWords(b.content.periodEnd),
  'period.asOf': (b) => dateWords(b.content.asOf),
  'package.basis': (b) => (b.content.basis === null ? null : BASIS_WORDS[b.content.basis]),
  'package.status': (b) => (b.content.status === null ? null : LABEL_WORDS[b.content.status]),
  'package.version': (b) => String(b.lock.version),
  'package.positions': (b) => String(b.content.lines.length),
  'lock.contentHash': (b) => ('review' in b.lock ? REVIEW_COPY_WORDS : b.lock.contentHash),
  'lock.approvedOn': (b) => ('review' in b.lock ? null : dateWords(b.lock.approvedOn)),
  ...STATISTIC_FIELDS,
};

/**
 * How a line's end NAV stands, as the content tells it: no end NAV is no mark; a line the
 * content footnotes as carried at an earlier mark is carried forward; any other is current, one
 * whose end NAV waits for an exchange rate too.
 */
export function markStateOf(content: Pick<QaSnapshot, 'footnotes'>, line: QaLine): MarkState {
  if (!hasEndNav(line)) return 'none';
  const carried = content.footnotes.some((f) => f.ref === line.ref && f.code === STALE_NOTE);
  return carried ? 'carried' : 'current';
}

const LINE: Readonly<Record<TokensOf<'lines'>, (line: QaLine, bound: Bound) => Value>> = {
  'line.ref': (line) => line.ref,
  'line.company': (line, b) => nameOf(b, line.ref, 'company'),
  'line.vehicle': (line, b) => nameOf(b, line.ref, 'vehicle'),
  'line.sponsor': (line, b) => nameOf(b, line.ref, 'sponsor'),
  'line.beginNav': (line) => line.beginNav,
  'line.contributions': (line) => line.contributions,
  'line.distributions': (line) => line.distributions,
  'line.gainLoss': (line) => line.gainLoss,
  'line.endNav': (line) => line.endNav,
  'line.markDate': (line) => dateOf(line.endNavMarkDate),
  'line.markStatus': (line, b) => MARK_WORDS[markStateOf(b.content, line)],
  // No note about a line is nothing to print, which is not a missing figure: the cell stays empty.
  'line.noteMarks': (line, b) =>
    b.notes
      .filter((n) => n.ref === line.ref)
      .map((n) => n.mark)
      .join(', '),
  // No outlook on record and no override is the missing placeholder, never a guess (rule 10).
  'line.realization': (line) =>
    line.realization ? REALIZATION_WORDS[line.realization.value] : null,
};

type ClientLine = FileContent['clientLines'][number];
const CLIENT_LINE: Readonly<
  Record<TokensOf<'clientLines'>, (line: ClientLine, bound: Bound) => Value>
> = {
  'clientLine.ref': (line) => line.ref,
  'clientLine.company': (line, b) => nameOf(b, line.ref, 'company'),
  'clientLine.ownership': (line) => line.ownershipPct,
  'clientLine.nav': (line) => line.nav,
};

const FOOTNOTE: Readonly<Record<TokensOf<'footnotes'>, (note: FileNote, bound: Bound) => Value>> = {
  'footnote.mark': (note) => note.mark,
  'footnote.ref': (note) => note.ref,
  'footnote.company': (note, b) => nameOf(b, note.ref, 'company'),
  'footnote.sentence': (note) => note.sentence,
};

/**
 * A token as one of the tokens about a kind of row. The lint refuses a template with any other
 * token before it is used; a template that was never linted is refused here, by the token.
 */
function tokenOf<R extends TokenRows>(token: string, rows: R): TokensOf<R> {
  if (!isTemplateToken(token) || TEMPLATE_TOKENS[token].rows !== rows)
    throw new Error(
      `"${token}" is not a token of ${rows === 'package' ? 'a field' : `a table over ${rows}`}`,
    );
  return token as TokensOf<R>;
}

/** The cell of a value: words in a text style, a figure in its number style, the placeholder for none. */
export function cellOf(value: Value, kind: TokenKind, style: string, words: FileWords): StyledCell {
  if (value === null) return { t: 'text', v: words.missing, style: 'text' };
  if (kind !== 'text') return { t: 'number', v: value, style: NUMBER_STYLE[kind] };
  // The writer refuses a style outside its list, naming the cell.
  return value === '' ? { t: 'empty' } : { t: 'text', v: value, style: style as TextStyleName };
}

function tableRows(
  columns: readonly TemplateColumn[],
  bound: Bound,
  words: FileWords,
): StyledCell[][] {
  const first = columns[0]?.token ?? '';
  const rows = isTemplateToken(first) ? TEMPLATE_TOKENS[first].rows : 'package';
  const cell = (column: TemplateColumn, value: Value): StyledCell =>
    cellOf(value, TEMPLATE_TOKENS[tokenOf(column.token, rows)].kind, column.style, words);
  switch (rows) {
    case 'lines':
      return bound.content.lines.map((line) =>
        columns.map((c) => cell(c, LINE[tokenOf(c.token, rows)](line, bound))),
      );
    case 'clientLines':
      return bound.content.clientLines.map((line) =>
        columns.map((c) => cell(c, CLIENT_LINE[tokenOf(c.token, rows)](line, bound))),
      );
    case 'footnotes':
      return bound.notes.map((note) =>
        columns.map((c) => cell(c, FOOTNOTE[tokenOf(c.token, rows)](note, bound))),
      );
    case 'package':
      throw new Error(`"${first}" is not a token of a table`);
  }
}

/**
 * The position each row under a table's header is about, sheet by sheet (a sheet holds one
 * table at most): what a file that cannot be written names the row by, so the preparer is told
 * which record to correct. Nothing for a sheet with no table.
 */
export function packageRowRefs(
  template: ReportTemplate,
  content: FileContent,
  words: FileWords,
): string[][] {
  return template.sheets.map((sheet) => {
    const block = sheet.blocks.find((b) => b.kind === 'table');
    const first = block?.kind === 'table' ? (block.columns[0]?.token ?? '') : '';
    switch (isTemplateToken(first) ? TEMPLATE_TOKENS[first].rows : 'package') {
      case 'lines':
        return content.lines.map((line) => line.ref);
      case 'clientLines':
        return content.clientLines.map((line) => line.ref);
      case 'footnotes':
        return fileNotes(content, words.missing).map((note) => note.ref);
      case 'package':
        return [];
    }
  });
}

/**
 * What a binder gives the blocks of a template from its content: the cell beside a field's
 * label, the sentence of a note, and the rows under a table's header.
 */
export interface BlockResolver {
  field(token: string): StyledCell;
  /** Empty for a note the content does not cite: its cell is kept, and holds no words. */
  note(code: string): string;
  rows(columns: readonly TemplateColumn[]): StyledCell[][];
}

/** The rows of one block; a table gives its header row first. */
function blockRows(
  block: TemplateBlock,
  template: ReportTemplate,
  resolve: BlockResolver,
): StyledCell[][] {
  switch (block.kind) {
    case 'title':
      return [[{ t: 'text', v: template.title, style: 'title' }]];
    case 'gap':
      return [[]];
    case 'field':
      return [[{ t: 'text', v: block.label, style: 'label' }, resolve.field(block.token)]];
    case 'note':
      return [[{ t: 'text', v: resolve.note(block.code), style: 'note' }]];
    case 'table':
      return [
        block.columns.map((c): StyledCell => ({ t: 'text', v: c.label, style: 'header' })),
        ...resolve.rows(block.columns),
      ];
  }
}

/** The workbook of a template, block by block: the one walk behind every binder. */
export function bindBlocks(template: ReportTemplate, resolve: BlockResolver): StyledWorkbookInput {
  const sheets = template.sheets.map((sheet): StyledSheetInput => {
    const rows: StyledCell[][] = [];
    let frozenRows = 0;
    for (const block of sheet.blocks) {
      // The header of a table is its first row: it and every row above it stay in view.
      if (block.kind === 'table' && block.freezeHeader === true) frozenRows = rows.length + 1;
      rows.push(...blockRows(block, template, resolve));
    }
    return { name: sheet.name, rows, columnWidths: sheet.columnWidths, frozenRows };
  });
  return { sheets };
}

/** The workbook a template makes of a package's content and the lock of its file. */
export function bindTemplate(
  template: ReportTemplate,
  content: FileContent,
  lock: FileLock,
  words: FileWords,
): StyledWorkbookInput {
  const bound: Bound = { content, lock, notes: fileNotes(content, words.missing) };
  return bindBlocks(template, {
    field: (name) => {
      const token = tokenOf(name, 'package');
      return cellOf(PACKAGE[token](bound), TEMPLATE_TOKENS[token].kind, 'text', words);
    },
    note: (code) => bound.content.notes.find((n) => n.code === code)?.text ?? '',
    rows: (columns) => tableRows(columns, bound, words),
  });
}
