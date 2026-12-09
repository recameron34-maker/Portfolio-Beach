import { STYLE_NAMES, TEXT_STYLES, sheetNameProblem } from '@pb/xlsx';
import type { StyleName } from '@pb/xlsx';
import { PACKAGE_NOTE_CODES, STALE_NOTE } from './content.js';
import type { PackageNoteCode } from './content.js';

/*
 * A report template (decision 0031, D6): typed data of config/report_templates.json, bound to a
 * package's content through a closed list of tokens. Text in a template is a short label only;
 * every sentence a file prints is a note of the content, named here by its code. The lint below
 * is what makes that true of a file on disk: it runs in a test over the shipped file and
 * wherever the file is loaded, and a file with a problem is not used.
 */

export interface TemplateColumn {
  label: string;
  token: string;
  style: string;
}

export type TemplateBlock =
  /** The template's own title. */
  | { kind: 'title' }
  /** A label and, beside it, what its token gives. */
  | { kind: 'field'; label: string; token: string }
  /** The sentence of a note the content cites. */
  | { kind: 'note'; code: string }
  /** A header row and one row for each line of the content its tokens are about. */
  | { kind: 'table'; freezeHeader?: boolean | undefined; columns: readonly TemplateColumn[] }
  /** An empty row. */
  | { kind: 'gap' };

export interface TemplateSheet {
  name: string;
  /** Widths from the first column on, in whole characters. */
  columnWidths: readonly number[];
  blocks: readonly TemplateBlock[];
}

export interface ReportTemplate {
  code: string;
  version: number;
  format: 'xlsx';
  title: string;
  bases: readonly ('gross' | 'net')[];
  sheets: readonly TemplateSheet[];
}

/** config/report_templates.json, as its contract (reportTemplates of @pb/contracts) reads it. */
export interface ReportTemplateFile {
  labelMaxLength: number;
  templates: readonly ReportTemplate[];
}

/** How a template version is named in a message and on record. */
export function templateKey(template: Pick<ReportTemplate, 'code' | 'version'>): string {
  return `${template.code}.v${template.version}`;
}

/** What a token gives: words, dollars, a rate between 0 and 1, or a count. */
export type TokenKind = 'text' | 'money' | 'rate' | 'integer';
/** What a token is about: the package as a whole, or one row of one of its three lists. */
export type TokenRows = 'package' | 'lines' | 'clientLines' | 'footnotes';

interface TokenSpec {
  rows: TokenRows;
  kind: TokenKind;
}

/** A token's spec with its rows and kind kept as they are written, so the binder is checked against them. */
function of<R extends TokenRows>(rows: R): { rows: R; kind: 'text' };
function of<R extends TokenRows, K extends TokenKind>(rows: R, kind: K): { rows: R; kind: K };
function of(rows: TokenRows, kind: TokenKind = 'text'): TokenSpec {
  return { rows, kind };
}

/**
 * The closed list of tokens, drawn from the content of a package and the lock of its file. None
 * reaches the change log, a finding, an override reason, a tie-out explanation or a person:
 * what is not here cannot be printed (decision 0031, D9).
 */
export const TEMPLATE_TOKENS = {
  'client.name': of('package'),
  /** The quarter of the period end, in words. */
  'period.quarter': of('package'),
  'period.end': of('package'),
  'period.asOf': of('package'),
  'package.basis': of('package'),
  'package.status': of('package'),
  'package.version': of('package', 'integer'),
  /** How many positions the package has. */
  'package.positions': of('package', 'integer'),
  'lock.contentHash': of('package'),
  'lock.approvedOn': of('package'),
  'line.ref': of('lines'),
  'line.company': of('lines'),
  'line.vehicle': of('lines'),
  'line.sponsor': of('lines'),
  'line.beginNav': of('lines', 'money'),
  'line.contributions': of('lines', 'money'),
  'line.distributions': of('lines', 'money'),
  'line.gainLoss': of('lines', 'money'),
  'line.endNav': of('lines', 'money'),
  /** The date of the mark the end NAV stands on. */
  'line.markDate': of('lines'),
  /** The marks of the line's notes, as the notes table numbers them. */
  'line.noteMarks': of('lines'),
  'clientLine.ref': of('clientLines'),
  'clientLine.company': of('clientLines'),
  /** The client's share of the vehicle, as stored: a rate between 0 and 1. */
  'clientLine.ownership': of('clientLines', 'rate'),
  'clientLine.nav': of('clientLines', 'money'),
  'footnote.mark': of('footnotes'),
  'footnote.ref': of('footnotes'),
  'footnote.company': of('footnotes'),
  /** The note's sentence, with the date of the line's mark where the sentence takes it. */
  'footnote.sentence': of('footnotes'),
} as const satisfies Record<string, TokenSpec>;
export type TemplateToken = keyof typeof TEMPLATE_TOKENS;
/** The tokens about one kind of row: the package as a whole, or a row of one of its lists. */
export type TokensOf<R extends TokenRows> = {
  [K in TemplateToken]: (typeof TEMPLATE_TOKENS)[K]['rows'] extends R ? K : never;
}[TemplateToken];

export function isTemplateToken(value: string): value is TemplateToken {
  return Object.hasOwn(TEMPLATE_TOKENS, value);
}

/** The closed list of styles: the workbook writer's own (decision 0031, D4). */
export const TEMPLATE_STYLES: readonly StyleName[] = STYLE_NAMES;

/** The style a figure of each kind is written in; words take any of the text styles. */
export const NUMBER_STYLE = { money: 'money', rate: 'percent', integer: 'integer' } as const;

function styleFits(style: StyleName, kind: TokenKind): boolean {
  return kind === 'text'
    ? (TEXT_STYLES as readonly string[]).includes(style)
    : NUMBER_STYLE[kind] === style;
}

/**
 * The notes a block may print: every code but the one whose sentence is filled with a date
 * line by line, which only a table of footnotes can print.
 */
function isBlockNote(code: string): code is PackageNoteCode {
  return (PACKAGE_NOTE_CODES as readonly string[]).includes(code);
}

/**
 * The longest a label may ever be, whatever limit the file states: the file under the lint
 * cannot raise its own limit past this. A tighter `labelMaxLength` in the file stands.
 */
export const LABEL_LENGTH_CEILING = 40;
/** A label names a thing in a few words; a clause of more is a sentence without its point. */
export const LABEL_MAX_WORDS = 5;

const ENDS_A_SENTENCE = /[.?!]$/;
/** A point, question mark or exclamation mark before a space, a closing bracket or a closing quote. */
const HOLDS_A_SENTENCE_END = /[.?!][\s)\]}"'\u201d\u2019]/;

function labelProblem(label: string, max: number, what = 'label'): string | null {
  const text = label.trim();
  if (label.length > max) return `the ${what} is longer than ${max} characters`;
  if (ENDS_A_SENTENCE.test(text)) return `the ${what} ends a sentence`;
  if (HOLDS_A_SENTENCE_END.test(text)) return `the ${what} holds the end of a sentence`;
  if (text.split(/\s+/).length > LABEL_MAX_WORDS)
    return `the ${what} holds more than ${LABEL_MAX_WORDS} words`;
  return null;
}

/**
 * The problems of a templates file, each naming where it is (template, sheet, block, column) and
 * never printing a label or a note, which may be the free text it refuses. Empty when the file
 * may be used.
 */
export function lintTemplates(file: ReportTemplateFile): string[] {
  const problems: string[] = [];
  if (file.labelMaxLength > LABEL_LENGTH_CEILING)
    problems.push(
      `labelMaxLength is ${file.labelMaxLength}, above the ${LABEL_LENGTH_CEILING} characters a label may hold`,
    );
  const max = Math.min(file.labelMaxLength, LABEL_LENGTH_CEILING);
  const seen = new Set<string>();
  for (const template of file.templates) {
    const where = `${template.code} v${template.version}`;
    const key = templateKey(template);
    if (seen.has(key)) problems.push(`${where} is listed twice`);
    seen.add(key);
    const title = labelProblem(template.title, max, 'title');
    if (title !== null) problems.push(`${where}: ${title}`);
    template.bases.forEach((basis, i) => {
      if (template.bases.indexOf(basis) !== i)
        problems.push(`${where}: the basis ${basis} is listed twice`);
    });
    const names = new Set<string>();
    for (const sheet of template.sheets) {
      const onSheet = `${where}, sheet ${sheet.name}`;
      const name = sheetNameProblem(sheet.name);
      if (name !== null) problems.push(`${onSheet}: ${name}`);
      // Excel ignores case in a sheet's name.
      if (names.has(sheet.name.toLowerCase()))
        problems.push(`${onSheet}: two sheets share the name`);
      names.add(sheet.name.toLowerCase());
      let tableSeen = false;
      sheet.blocks.forEach((block, index) => {
        const at = `${onSheet}, block ${index + 1}`;
        if (tableSeen) {
          problems.push(`${at}: a sheet holds one table, as its last block`);
          return;
        }
        tableSeen = block.kind === 'table';
        problems.push(...blockProblems(block, max, sheet).map((p) => `${at}${p}`));
      });
    }
  }
  return problems;
}

/** The problems of one block, each starting with what joins it to the block's place. */
function blockProblems(block: TemplateBlock, max: number, sheet: TemplateSheet): string[] {
  if (block.kind === 'field') {
    const out: string[] = [];
    const label = labelProblem(block.label, max);
    if (label !== null) out.push(`: ${label}`);
    if (!isTemplateToken(block.token)) out.push(`: "${block.token}" is not a token`);
    else if (TEMPLATE_TOKENS[block.token].rows !== 'package')
      out.push(`: "${block.token}" is a token of a table`);
    return out;
  }
  if (block.kind === 'note') {
    if (!isBlockNote(block.code)) return [': the note is not a note code'];
    if (block.code === STALE_NOTE) return [`: the note ${block.code} is filled line by line`];
    return [];
  }
  if (block.kind !== 'table') return [];
  const out: string[] = [];
  if (block.columns.length > sheet.columnWidths.length)
    out.push(
      `: ${block.columns.length} columns over ${sheet.columnWidths.length} ${sheet.columnWidths.length === 1 ? 'width' : 'widths'}`,
    );
  let rows: TokenRows | null = null;
  block.columns.forEach((column, index) => {
    const at = `, column ${index + 1}`;
    const label = labelProblem(column.label, max);
    if (label !== null) out.push(`${at}: ${label}`);
    const style = (TEMPLATE_STYLES as readonly string[]).includes(column.style)
      ? (column.style as StyleName)
      : null;
    if (style === null) out.push(`${at}: "${column.style}" is not a style`);
    if (!isTemplateToken(column.token)) {
      out.push(`${at}: "${column.token}" is not a token`);
      return;
    }
    const spec = TEMPLATE_TOKENS[column.token];
    if (spec.rows === 'package') out.push(`${at}: "${column.token}" is not a token of a table`);
    else if (rows === null) rows = spec.rows;
    else if (spec.rows !== rows)
      out.push(`${at}: "${column.token}" is not a token of the rows of column 1`);
    if (style !== null && !styleFits(style, spec.kind))
      out.push(`${at}: the style ${style} does not fit the token ${column.token}`);
  });
  return out;
}
