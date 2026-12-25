import { STATISTIC_NAMES } from '@pb/contracts';
import type { StatisticName } from '@pb/contracts';
import { STYLE_NAMES, TEXT_STYLES, sheetNameProblem } from '@pb/xlsx';
import type { StyleName } from '@pb/xlsx';
import { PACKAGE_NOTE_CODES, STALE_NOTE } from './content.js';
import {
  BRAND_COLOR_KEYS,
  DECK_BOX_INSET,
  DECK_BOX_TOKEN,
  DECK_CHARACTER,
  DECK_COLOR_ROLES,
  DECK_MIN_ROW,
  DECK_OPENING_ROWS,
  boxCharacters,
  deckCharacters,
  deckRows,
} from './deck-page.js';
import type { DeckSlide } from './deck-page.js';
import { documentCharacters } from './document-page.js';
import type { DocumentPage } from './document-page.js';
import { PDF_FACES, PDF_MAX_CHARACTERS, pdfColumnRoom, pdfWidth } from './pdf-page.js';
import { WEEKLY_NOTE_CODES } from './weekly.js';
import { WEEKLY_TOKENS } from './weekly-tokens.js';
import { REALIZATION_WORDS } from './words.js';

/*
 * A report template (decision 0031, D6): typed data of config/report_templates.json, bound to a
 * package's content, or to a weekly issue's, through the closed list of tokens of that content.
 * A template of a package is a workbook, a Word document or a deck, and may be made once for
 * each vehicle of the content. Text in a template is a short label only;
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
  | {
      kind: 'table';
      freezeHeader?: boolean | undefined;
      columns: readonly TemplateColumn[];
      /**
       * On a slide: a bar beside each row, in a frame of its own, as long as the row's share of
       * the largest figure this token gives. The token is one of the table's money columns.
       */
      bar?: { label: string; token: string } | undefined;
    }
  /** An empty row. */
  | { kind: 'gap' };

export interface TemplateSheet {
  name: string;
  /** Widths from the first column on, in whole characters. */
  columnWidths: readonly number[];
  blocks: readonly TemplateBlock[];
}

/** What a template is bound to: the content of a package, or of a weekly issue (D29). */
export type TemplateContent = 'package' | 'weekly_issue';

export interface ReportTemplate {
  code: string;
  version: number;
  /**
   * A workbook, a PDF (of a weekly issue only: decision 0031, D29), a Word document (of a
   * package only: D22), where a sheet is a section under its name as a heading, or a deck (of
   * a package only), where a sheet is a slide under its name.
   */
  format: 'xlsx' | 'pdf' | 'docx' | 'pptx';
  /** The content the template's tokens and notes are drawn from; a package's when none is named. */
  content?: TemplateContent | undefined;
  /** One file for each vehicle of a package's content, from that vehicle's lines alone. */
  per?: 'vehicle' | undefined;
  /** The page of a document, and the font a document or a deck names and never embeds. */
  page?: DocumentPage | undefined;
  font?: string | undefined;
  /** The slide of a deck, and what it uses each colour for: a key of the brand colours. */
  slide?: DeckSlide | undefined;
  colors?: Readonly<Record<string, string>> | undefined;
  title: string;
  bases: readonly ('gross' | 'net')[];
  sheets: readonly TemplateSheet[];
  /**
   * The elements of a package a person may override in the file, by kind, each with the closed
   * list of values it takes (decision 0031 D23): `overrideMarksOf` reads them.
   */
  overrides?: Readonly<Record<string, readonly string[]>> | undefined;
}

/** config/report_templates.json, as its contract (reportTemplates of @pb/contracts) reads it. */
export interface ReportTemplateFile {
  labelMaxLength: number;
  templates: readonly ReportTemplate[];
}

/** The currency the labels of config/report_templates.json name in brackets: "End NAV (USD)". */
const LABELLED_IN = 'USD';

/**
 * A template with the currency of a package in its labels. The amounts of a package are in one
 * currency (docs/08 rule 19.2) and each label over them names it, so the labels follow it: "End
 * NAV (USD)" is "End NAV (EUR)" in a package in euros. A package that names none is in the
 * labels' own, and its template is as it is.
 */
export function labelledIn(template: ReportTemplate, currency: string | undefined): ReportTemplate {
  if (currency === undefined || currency === LABELLED_IN) return template;
  const named = <T extends { label: string }>(part: T): T => ({
    ...part,
    label: part.label.replace(`(${LABELLED_IN})`, `(${currency})`),
  });
  const blockIn = (block: TemplateBlock): TemplateBlock => {
    if (block.kind === 'field') return named(block);
    if (block.kind !== 'table') return block;
    return {
      ...block,
      columns: block.columns.map(named),
      ...(block.bar === undefined ? {} : { bar: named(block.bar) }),
    };
  };
  return {
    ...template,
    sheets: template.sheets.map((sheet) => ({ ...sheet, blocks: sheet.blocks.map(blockIn) })),
  };
}

/** How a template version is named in a message and on record. */
export function templateKey(template: Pick<ReportTemplate, 'code' | 'version'>): string {
  return `${template.code}.v${template.version}`;
}

/** What a token gives: words, dollars, a rate between 0 and 1, a count, or a multiple in turns. */
export type TokenKind = 'text' | 'money' | 'rate' | 'integer' | 'multiple';
/** What a token is about: the package as a whole, or one row of one of its three lists. */
export type TokenRows = 'package' | 'lines' | 'clientLines' | 'footnotes';

interface TokenSpec {
  rows: TokenRows;
  kind: TokenKind;
  /** The first version of a package's content that holds what the token gives; 1 when absent. */
  since?: number;
}

/** A token's spec with its rows and kind kept as they are written, so the binder is checked against them. */
function of<R extends TokenRows>(rows: R): { rows: R; kind: 'text' };
function of<R extends TokenRows, K extends TokenKind>(rows: R, kind: K): { rows: R; kind: K };
function of(rows: TokenRows, kind: TokenKind = 'text'): TokenSpec {
  return { rows, kind };
}

/** The token of an approved statistic of the register: `stat.` and its name. */
export type StatisticToken = `stat.${StatisticName}`;
const STATISTIC_PREFIX = 'stat.';

/** The first version of a package's content that records the statistics it cites (S29). */
const STATISTICS_SINCE = 5;

/**
 * A token for each statistic of the register (decision 0031, As built: Group E, decision 1),
 * about the package as a whole: the Approved statistic the content cites, its value with its
 * as-of date in words. A statistic outside the register has no token, so the lint refuses it.
 */
const STATISTIC_TOKENS = Object.fromEntries(
  STATISTIC_NAMES.map((name) => [
    `${STATISTIC_PREFIX}${name}`,
    { ...of('package'), since: STATISTICS_SINCE },
  ]),
) as Record<StatisticToken, { rows: 'package'; kind: 'text'; since: number }>;

/**
 * The closed list of tokens, drawn from the content of a package and the lock of its file. None
 * reaches the change log, a finding, an override reason, a tie-out explanation or a person:
 * what is not here cannot be printed (decision 0031, D9).
 */
export const TEMPLATE_TOKENS = {
  'client.name': of('package'),
  /** The vehicle a file is for: the one every line of its content is in. */
  'file.vehicle': of('package'),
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
  /** How the line's end NAV stands: on a mark of the quarter, on one carried forward, or on none. */
  'line.markStatus': of('lines'),
  /** The marks of the line's notes, as the notes table numbers them. */
  'line.noteMarks': of('lines'),
  /**
   * The line's realization in words: the override in force at generation, else the outlook on
   * record then. Content from version 4 holds it (decision 0031, D23).
   */
  'line.realization': { ...of('lines'), since: 4 },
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
  ...STATISTIC_TOKENS,
} as const satisfies Record<string, TokenSpec>;
export type TemplateToken = keyof typeof TEMPLATE_TOKENS;
/** The tokens about one kind of row: the package as a whole, or a row of one of its lists. */
export type TokensOf<R extends TokenRows> = {
  [K in TemplateToken]: (typeof TEMPLATE_TOKENS)[K]['rows'] extends R ? K : never;
}[TemplateToken];

export function isTemplateToken(value: string): value is TemplateToken {
  return Object.hasOwn(TEMPLATE_TOKENS, value);
}

/** The token only a template made for each vehicle may hold. */
const VEHICLE_TOKEN: TemplateToken = 'file.vehicle';

/** Every token a template prints: its fields' and its tables' columns' and bars'. */
function tokensOf(template: Pick<ReportTemplate, 'sheets'>): string[] {
  return template.sheets.flatMap((sheet) =>
    sheet.blocks.flatMap((block) => {
      if (block.kind === 'field') return [block.token];
      if (block.kind !== 'table') return [];
      return [...block.columns.map((c) => c.token), ...(block.bar ? [block.bar.token] : [])];
    }),
  );
}

/**
 * The first version of a package's content a template can be made of: the latest a token it
 * prints was first held in (S24, decision 6). A file of a content stored before that version
 * is made with an earlier version of the template, so it is exactly the file it was before.
 */
export function templateContentVersion(
  template: Pick<ReportTemplate, 'content' | 'sheets'>,
): number {
  if (templateContentOf(template) !== 'package') return 1;
  return tokensOf(template).reduce((latest, token) => {
    const spec: TokenSpec | undefined = isTemplateToken(token) ? TEMPLATE_TOKENS[token] : undefined;
    return Math.max(latest, spec?.since ?? 1);
  }, 1);
}

/** The statistic of a token, or null for a token that is not a statistic's. */
export function statisticOfToken(token: string): StatisticName | null {
  if (!token.startsWith(STATISTIC_PREFIX) || !isTemplateToken(token)) return null;
  return token.slice(STATISTIC_PREFIX.length) as StatisticName;
}

/** The statistics of the register a template of a package cites, by name, each once. */
export function statisticsOf(
  template: Pick<ReportTemplate, 'content' | 'sheets'>,
): StatisticName[] {
  if (templateContentOf(template) !== 'package') return [];
  const names = tokensOf(template).flatMap((token) => statisticOfToken(token) ?? []);
  return [...new Set(names)];
}

/**
 * The token each kind of element a template may mark is printed by (decision 0031, D23): a
 * template marks only what one of its tables prints, so an override always changes its file.
 */
const MARKED_TOKENS: Readonly<Record<string, TemplateToken>> = {
  realization: 'line.realization',
};

/** The closed list of styles: the workbook writer's own (decision 0031, D4). */
export const TEMPLATE_STYLES: readonly StyleName[] = STYLE_NAMES;

/**
 * The style a figure of each kind is written in; words take any of the text styles. A multiple
 * shows to two places, which is the format of the money style: the writer has no other
 * two-place format, and a style added to its list would change the bytes of every kept file.
 */
export const NUMBER_STYLE = {
  money: 'money',
  rate: 'percent',
  integer: 'integer',
  multiple: 'money',
} as const;

function styleFits(style: StyleName, kind: TokenKind): boolean {
  return kind === 'text'
    ? (TEXT_STYLES as readonly string[]).includes(style)
    : NUMBER_STYLE[kind] === style;
}

/** What a template of one kind of content may name: its tokens and its notes. */
interface Vocabulary {
  tokens: Readonly<Record<string, { rows: string; kind: TokenKind }>>;
  /** The rows a field's token is about: the content as a whole. */
  whole: string;
  /** The codes a note block may name. */
  notes: readonly string[];
}

const VOCABULARIES: Readonly<Record<TemplateContent, Vocabulary>> = {
  package: { tokens: TEMPLATE_TOKENS, whole: 'package', notes: PACKAGE_NOTE_CODES },
  weekly_issue: { tokens: WEEKLY_TOKENS, whole: 'issue', notes: WEEKLY_NOTE_CODES },
};

/** The content a template is bound to. */
export function templateContentOf(template: Pick<ReportTemplate, 'content'>): TemplateContent {
  return template.content ?? 'package';
}

const specOf = (vocabulary: Vocabulary, token: string) =>
  Object.hasOwn(vocabulary.tokens, token) ? vocabulary.tokens[token] : undefined;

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
 * The lock a kept file prints and its review copy does not: the only cells where the two differ,
 * so every file of a package prints each once (review finding 9; decision 0031 D14, D19).
 */
const LOCK_TOKENS = ['lock.contentHash', 'lock.approvedOn'] as const;

/**
 * The fonts a document may name: those the figure measure (`docxFigureFits`, Helvetica with
 * Arial's metrics) is known to cover, a figure being as wide in each as in Arial or narrower.
 * Widen the list only with a measure for the new font (review finding 22; decision 0031).
 */
const MEASURED_FONTS: readonly string[] = ['Calibri', 'Arial', 'Helvetica'];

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
    const content = templateContentOf(template);
    if (!Object.hasOwn(VOCABULARIES, content)) {
      problems.push(`${where}: "${content}" is not a kind of content`);
      continue;
    }
    const vocabulary = VOCABULARIES[content];
    if (content === 'package' && template.format === 'pdf')
      problems.push(`${where}: a template of a package is a workbook or a document`);
    if (content === 'weekly_issue' && (template.format === 'docx' || template.format === 'pptx'))
      problems.push(`${where}: a template of a weekly issue is a workbook or a PDF`);
    if (content !== 'package' && template.per !== undefined)
      problems.push(`${where}: only a template of a package is made for each vehicle`);
    const paged = template.page !== undefined && template.font !== undefined;
    if (template.format === 'docx' && !paged)
      problems.push(`${where}: a document names its page and its font`);
    const fontless = template.format !== 'docx' && template.format !== 'pptx';
    if (
      (template.format !== 'docx' && template.page !== undefined) ||
      (fontless && template.font !== undefined)
    )
      problems.push(`${where}: only a document names a page or a font`);
    problems.push(...deckProblems(template).map((p) => `${where}: ${p}`));
    if (
      template.format === 'docx' &&
      template.font !== undefined &&
      !MEASURED_FONTS.includes(template.font)
    )
      problems.push(
        `${where}: a document's font is one the figure measure covers (${MEASURED_FONTS.join(', ')})`,
      );
    const tokens = tokensOf(template);
    if (content === 'package')
      for (const lock of LOCK_TOKENS) {
        const times = tokens.filter((token) => token === lock).length;
        if (times !== 1)
          problems.push(`${where}: a file of a package prints ${lock} once, not ${times} times`);
      }
    const printed = new Set(tokens);
    for (const kind of Object.keys(template.overrides ?? {})) {
      const shownBy = Object.hasOwn(MARKED_TOKENS, kind) ? MARKED_TOKENS[kind] : undefined;
      if (shownBy === undefined)
        problems.push(`${where}: "${kind}" is not an element a template marks`);
      else if (!printed.has(shownBy))
        problems.push(`${where}: it marks the ${kind}, which none of its tables prints`);
    }
    const slide = template.format === 'pptx' ? template.slide : undefined;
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
      if (template.format === 'pdf') {
        // A section of a PDF is as wide as its page at most: nothing is set past the margin.
        const characters = sheet.columnWidths.reduce((sum, width) => sum + width, 0);
        if (characters > PDF_MAX_CHARACTERS)
          problems.push(
            `${onSheet}: the widths add up to ${characters} characters and a PDF page holds ${PDF_MAX_CHARACTERS}`,
          );
      }
      if (template.format === 'docx' && template.page !== undefined) {
        // A section of a document is as wide as the text of its page at most.
        const characters = sheet.columnWidths.reduce((sum, width) => sum + width, 0);
        const room = documentCharacters(template.page);
        if (characters > room)
          problems.push(
            `${onSheet}: the widths add up to ${characters} characters and the page holds ${room}`,
          );
      }
      if (slide !== undefined)
        problems.push(...slideProblems(sheet, slide).map((p) => `${onSheet}: ${p}`));
      let tableSeen = false;
      sheet.blocks.forEach((block, index) => {
        const at = `${onSheet}, block ${index + 1}`;
        if (tableSeen) {
          problems.push(`${at}: a sheet holds one table, as its last block`);
          return;
        }
        tableSeen = block.kind === 'table';
        problems.push(...blockProblems(block, max, sheet, vocabulary).map((p) => `${at}${p}`));
        if (block.kind === 'field' && block.token === VEHICLE_TOKEN && template.per !== 'vehicle')
          problems.push(`${at}: "${block.token}" is a token of a template made for each vehicle`);
        // A run of fields is one table of a document, and its writer keeps two tables apart.
        if (
          template.format === 'docx' &&
          block.kind === 'table' &&
          sheet.blocks[index - 1]?.kind === 'field'
        )
          problems.push(`${at}: a table follows a field with no gap between`);
        if (template.format === 'pdf')
          problems.push(...pdfLabelProblems(block, sheet).map((p) => `${at}${p}`));
        if (block.kind === 'table' && block.bar !== undefined && template.format !== 'pptx')
          problems.push(`${at}: only a deck draws a bar`);
        if (slide !== undefined) {
          if (block.kind === 'title' && index > 0)
            problems.push(`${at}: the title of a slide is its first block`);
          problems.push(...deckLabelProblems(block, sheet, max).map((p) => `${at}${p}`));
        }
      });
    }
  }
  return problems;
}

/** What a deck states of itself: its slide, its font and a brand colour for each use, and nothing else states them. */
function deckProblems(template: ReportTemplate): string[] {
  const { slide, colors } = template;
  if (template.format !== 'pptx')
    return slide !== undefined || colors !== undefined
      ? ['only a deck names a slide or colours']
      : [];
  if (slide === undefined || colors === undefined || template.font === undefined)
    return ['a deck names its slide, its font and its colours'];
  const out: string[] = [];
  const roles: readonly string[] = DECK_COLOR_ROLES;
  for (const role of Object.keys(colors))
    if (!roles.includes(role)) out.push(`"${role}" is not a colour a deck uses`);
  for (const role of roles) {
    const key = Object.hasOwn(colors, role) ? colors[role] : undefined;
    if (key === undefined) out.push(`the colour of ${role} is not named`);
    else if (!BRAND_COLOR_KEYS.includes(key))
      out.push(`the colour of ${role} is not a key of the brand colours`);
  }
  if (slide.rowHeight < DECK_MIN_ROW)
    out.push('a row of the slide is lower than a line of body text');
  return out;
}

/** The row of a slide's grid a block is on: under the title or the heading, one row a block. */
export function slideRowOf(sheet: TemplateSheet, block: number): number {
  return sheet.blocks[0]?.kind === 'title' ? block + 1 : block + DECK_OPENING_ROWS;
}

/** What a slide asks of a sheet: widths within its margins, and its blocks within its rows. */
function slideProblems(sheet: TemplateSheet, slide: DeckSlide): string[] {
  const out: string[] = [];
  const characters = sheet.columnWidths.reduce((sum, width) => sum + width, 0);
  const room = deckCharacters(slide);
  if (characters > room)
    out.push(`the widths add up to ${characters} characters and the slide holds ${room}`);
  const rows = deckRows(slide);
  const taken = slideRowOf(sheet, sheet.blocks.length);
  const table = sheet.blocks.findIndex((block) => block.kind === 'table');
  if (taken > rows) out.push(`the blocks take ${taken} rows and the slide holds ${rows}`);
  else if (table >= 0 && slideRowOf(sheet, table) + 1 >= rows)
    out.push('the slide leaves no row under the header of its table');
  return out;
}

/**
 * What a deck asks of a block's labels beyond a workbook: a label is one line in its box, and
 * is never cut. A bar is drawn from a money column of its table, in a width after the columns.
 */
function deckLabelProblems(block: TemplateBlock, sheet: TemplateSheet, max: number): string[] {
  const fits = (label: string, column: number, size: 'body' | 'small'): boolean =>
    label.length <= boxCharacters((sheet.columnWidths[column] ?? 0) * DECK_CHARACTER, size);
  const wide = 'the label is wider than its column';
  if (block.kind === 'field') return fits(block.label, 0, 'body') ? [] : [`: ${wide}`];
  if (block.kind !== 'table') return [];
  const out = block.columns.flatMap((column, index) =>
    fits(column.label, index, 'small') ? [] : [`, column ${index + 1}: ${wide}`],
  );
  // A box holds every word its token gives, between its own insets: a realization is never cut.
  const longest = Math.max(...Object.values(REALIZATION_WORDS).map((word) => word.length));
  block.columns.forEach((column, index) => {
    if (column.token !== DECK_BOX_TOKEN) return;
    const width = (sheet.columnWidths[index] ?? 0) * DECK_CHARACTER - 2 * DECK_BOX_INSET;
    if (boxCharacters(width, 'small') < longest)
      out.push(`, column ${index + 1}: the box is narrower than the longest of its words`);
  });
  if (block.bar === undefined) return out;
  const { bar } = block;
  const drawn = block.columns.find((column) => column.token === bar.token);
  if (drawn?.style !== 'money') out.push(': the bar is not drawn from a money column of its table');
  const label = labelProblem(bar.label, max);
  if (label !== null) out.push(`, bar: ${label}`);
  if (sheet.columnWidths.length <= block.columns.length)
    out.push(': the bar has no width of its own after the columns');
  else if (!fits(bar.label, block.columns.length, 'small')) out.push(`, bar: ${wide}`);
  return out;
}

/**
 * What a PDF asks of a block's labels beyond a workbook: a label is one line in its column, in
 * characters its writer can write. A label is never wrapped and never cut.
 */
function pdfLabelProblems(block: TemplateBlock, sheet: TemplateSheet): string[] {
  const problem = (label: string, face: keyof typeof PDF_FACES, column: number): string | null => {
    const width = pdfWidth(label, PDF_FACES[face]);
    if (typeof width !== 'number') return 'the label holds a character a PDF cannot write';
    return width > pdfColumnRoom(sheet.columnWidths[column] ?? 0)
      ? 'the label is wider than its column'
      : null;
  };
  if (block.kind === 'field') {
    const found = problem(block.label, 'label', 0);
    return found === null ? [] : [`: ${found}`];
  }
  if (block.kind !== 'table') return [];
  return block.columns.flatMap((column, index) => {
    const found = problem(column.label, 'header', index);
    return found === null ? [] : [`, column ${index + 1}: ${found}`];
  });
}

/** The problems of one block, each starting with what joins it to the block's place. */
function blockProblems(
  block: TemplateBlock,
  max: number,
  sheet: TemplateSheet,
  vocabulary: Vocabulary,
): string[] {
  if (block.kind === 'field') {
    const out: string[] = [];
    const label = labelProblem(block.label, max);
    if (label !== null) out.push(`: ${label}`);
    const spec = specOf(vocabulary, block.token);
    if (spec === undefined) out.push(`: "${block.token}" is not a token`);
    else if (spec.rows !== vocabulary.whole) out.push(`: "${block.token}" is a token of a table`);
    return out;
  }
  if (block.kind === 'note') {
    if (!vocabulary.notes.includes(block.code)) return [': the note is not a note code'];
    // The one note whose sentence is filled with a date line by line: only a table prints it.
    if (block.code === STALE_NOTE) return [`: the note ${block.code} is filled line by line`];
    return [];
  }
  if (block.kind !== 'table') return [];
  const out: string[] = [];
  if (block.columns.length > sheet.columnWidths.length)
    out.push(
      `: ${block.columns.length} columns over ${sheet.columnWidths.length} ${sheet.columnWidths.length === 1 ? 'width' : 'widths'}`,
    );
  let rows: string | null = null;
  block.columns.forEach((column, index) => {
    const at = `, column ${index + 1}`;
    const label = labelProblem(column.label, max);
    if (label !== null) out.push(`${at}: ${label}`);
    const style = (TEMPLATE_STYLES as readonly string[]).includes(column.style)
      ? (column.style as StyleName)
      : null;
    if (style === null) out.push(`${at}: "${column.style}" is not a style`);
    const spec = specOf(vocabulary, column.token);
    if (spec === undefined) {
      out.push(`${at}: "${column.token}" is not a token`);
      return;
    }
    if (spec.rows === vocabulary.whole)
      out.push(`${at}: "${column.token}" is not a token of a table`);
    else if (rows === null) rows = spec.rows;
    else if (spec.rows !== rows)
      out.push(`${at}: "${column.token}" is not a token of the rows of column 1`);
    if (style !== null && !styleFits(style, spec.kind))
      out.push(`${at}: the style ${style} does not fit the token ${column.token}`);
  });
  return out;
}
