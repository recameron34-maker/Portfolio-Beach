/**
 * Writes a Word document (decision 0031, D22): paragraphs from the closed list of styles, runs
 * that may be bold, one kind of table on a fixed grid of column widths with each cell's text set
 * left or right, a paragraph that starts a new page, and one page size with its margins. Every
 * measure is a whole number of twentieths of a point, the unit the file stores. The package holds
 * the six parts Word needs to open it as a current document (content types, root relationships,
 * the main part, its relationships, the styles, and the setting that keeps Word out of
 * compatibility mode) and nothing else: no document properties, so no timestamp, no author and no
 * application name; no revision ids; no font table and no embedded font. Not written: images,
 * headers and footers, a style outside the closed list. Output is deterministic: the same input
 * gives the same bytes. A refusal names the block (and the cell) and never repeats its text.
 */
import { XML_DECLARATION, isXmlChar } from '@pb/xlsx/opc';
import { encodeUtf8, escapeText, writeZip, type ZipWriteEntry } from '@pb/xlsx/package';
import { DocumentError, type DocumentPosition } from './errors.js';
import {
  CELL_STYLE_ID,
  NS_WORD,
  PARAGRAPH_STYLES,
  isParagraphStyle,
  styleIdOf,
  stylesXml,
  type ParagraphStyleName,
} from './styles.js';

export interface RunInput {
  /** One line of text: no tab, no line break. A new line is a new paragraph. */
  text: string;
  bold?: boolean;
}

export interface ParagraphInput {
  kind: 'paragraph';
  style: ParagraphStyleName;
  /** In order; none gives an empty paragraph. */
  runs: readonly RunInput[];
  /** The paragraph starts a new page. */
  breakBefore?: boolean;
}

export type CellAlignment = 'left' | 'right';

export interface CellInput {
  /** One line of text; empty for an empty cell. */
  text: string;
  /** Left when absent. */
  align?: CellAlignment;
  bold?: boolean;
}

export interface TableInput {
  kind: 'table';
  /** The grid: the width of each column, in twentieths of a point. Together no wider than the text. */
  columnWidths: readonly number[];
  /** How many rows at the top repeat on each page the table runs onto; none when 0 or absent. */
  headerRows?: number;
  /** Every row holds one cell per column of the grid. */
  rows: readonly (readonly CellInput[])[];
}

export type BlockInput = ParagraphInput | TableInput;

export interface PageInput {
  /** In twentieths of a point: 12240 by 15840 is US Letter, 11906 by 16838 is A4. */
  width: number;
  height: number;
  margins: { top: number; right: number; bottom: number; left: number };
}

export interface DocumentInput {
  page: PageInput;
  /** The font the document names; none is embedded. */
  font: string;
  blocks: readonly BlockInput[];
}

/** Word's limits: a page side from 0.1 to 22 inches, 63 columns in a table, 31 characters in a font name. */
export const MIN_PAGE_SIDE = 144;
export const MAX_PAGE_SIDE = 31_680;
export const MAX_TABLE_COLUMNS = 63;
export const MAX_FONT_NAME_LENGTH = 31;
/** Where a header and a footer would sit, in from the page's edge; the schema asks for both. */
const HEADER_DISTANCE = 720;

const NS_RELATIONSHIPS_DOCUMENT =
  'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const NS_PACKAGE_RELATIONSHIPS = 'http://schemas.openxmlformats.org/package/2006/relationships';
const NS_CONTENT_TYPES = 'http://schemas.openxmlformats.org/package/2006/content-types';
const CONTENT_TYPE_PREFIX = 'application/vnd.openxmlformats-officedocument.wordprocessingml';
/** The rule of the table: a single thin line above, below and between rows. */
const RULE = 'w:val="single" w:sz="4" w:space="0" w:color="auto"';
const TABLE_BORDERS = `<w:tblBorders><w:top ${RULE}/><w:bottom ${RULE}/><w:insideH ${RULE}/></w:tblBorders>`;
const CELL_MARGINS =
  '<w:tblCellMar><w:top w:w="40" w:type="dxa"/><w:left w:w="100" w:type="dxa"/>' +
  '<w:bottom w:w="40" w:type="dxa"/><w:right w:w="100" w:type="dxa"/></w:tblCellMar>';

function refuse(message: string, at?: DocumentPosition): never {
  throw new DocumentError(message, 'invalid_input', at ? { at } : undefined);
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isWhole = (value: unknown, min: number, max: number): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max;

/** Why a run or a cell cannot hold this as its text, as a plain clause, or null when it can. */
function textProblem(text: unknown): string | null {
  if (typeof text !== 'string') return 'is not text';
  for (let i = 0; i < text.length; i += 1) {
    const code = text.codePointAt(i) ?? 0;
    if (code >= 0xd800 && code <= 0xdfff) return 'holds a lone surrogate, which is not text';
    if (code === 0x09 || code === 0x0a || code === 0x0d) {
      return 'holds a tab or a line break; a new line is a new paragraph';
    }
    if (code < 0x20 || code === 0x7f) return 'holds a control character';
    if (!isXmlChar(code)) return 'holds a character XML does not allow';
    if (code > 0xffff) i += 1;
  }
  return null;
}

function optionalSwitch(value: unknown, name: string, what: string, at: DocumentPosition): boolean {
  if (value !== undefined && typeof value !== 'boolean') {
    refuse(`${what} has a ${name} that is neither true nor false`, at);
  }
  return value === true;
}

/** A run of text, or nothing for an empty cell. Only a space at either end needs preserving: no other white space is accepted. */
function runXml(text: string, bold: boolean): string {
  const preserve = text.startsWith(' ') || text.endsWith(' ') ? ' xml:space="preserve"' : '';
  return `<w:r>${bold ? '<w:rPr><w:b/></w:rPr>' : ''}<w:t${preserve}>${escapeText(text)}</w:t></w:r>`;
}

function paragraphXml(block: Record<string, unknown>, index: number): string {
  const at = { block: index };
  const what = `Block ${index + 1}`;
  const { style, runs } = block;
  if (!isParagraphStyle(style)) {
    const shown = typeof style === 'string' ? `"${style.slice(0, 40)}"` : 'given';
    refuse(
      `${what} has the style ${shown}, which is not one of ${PARAGRAPH_STYLES.join(', ')}`,
      at,
    );
  }
  if (!Array.isArray(runs)) refuse(`${what} has no list of runs`, at);
  const breakBefore = optionalSwitch(block.breakBefore, 'breakBefore', what, at);
  const written = (runs as unknown[]).map((run, i) => {
    const name = `Run ${i + 1} of block ${index + 1}`;
    if (!isRecord(run)) return refuse(`${name} is not a run of text`, at);
    const problem = run.text === '' ? 'is empty' : textProblem(run.text);
    if (problem !== null) refuse(`${name} ${problem}`, at);
    return runXml(run.text as string, optionalSwitch(run.bold, 'bold', name, at));
  });
  return (
    `<w:p><w:pPr><w:pStyle w:val="${styleIdOf(style)}"/>${breakBefore ? '<w:pageBreakBefore/>' : ''}</w:pPr>` +
    `${written.join('')}</w:p>`
  );
}

function cellXml(cell: unknown, width: number, at: Required<DocumentPosition>): string {
  const what = `The cell in row ${at.row + 1}, column ${at.column + 1} of block ${at.block + 1}`;
  if (!isRecord(cell)) return refuse(`${what} is not a cell of text`, at);
  const { text, align } = cell;
  const problem = textProblem(text);
  if (problem !== null) refuse(`${what} ${problem}`, at);
  if (align !== undefined && align !== 'left' && align !== 'right') {
    refuse(`${what} has an alignment other than left or right`, at);
  }
  const bold = optionalSwitch(cell.bold, 'bold', what, at);
  return (
    `<w:tc><w:tcPr><w:tcW w:w="${width}" w:type="dxa"/></w:tcPr>` +
    `<w:p><w:pPr><w:pStyle w:val="${CELL_STYLE_ID}"/>${align === 'right' ? '<w:jc w:val="right"/>' : ''}</w:pPr>` +
    `${text === '' ? '' : runXml(text as string, bold)}</w:p></w:tc>`
  );
}

function tableXml(block: Record<string, unknown>, index: number, textWidth: number): string {
  const at = { block: index };
  const what = `The table in block ${index + 1}`;
  const { columnWidths: widths, rows } = block;
  if (!Array.isArray(widths) || widths.length < 1 || widths.length > MAX_TABLE_COLUMNS) {
    refuse(`${what} needs a grid of 1 to ${MAX_TABLE_COLUMNS} columns`, at);
  }
  const grid = widths as unknown[];
  let total = 0;
  grid.forEach((width, i) => {
    if (!isWhole(width, 1, MAX_PAGE_SIDE)) {
      refuse(
        `${what} gives column ${i + 1} a width that is not a whole number of twentieths of a point`,
        at,
      );
    }
    total += width;
  });
  if (total > textWidth) {
    refuse(`${what} is ${total} wide, wider than the ${textWidth} the page leaves for text`, at);
  }
  if (!Array.isArray(rows) || rows.length < 1) refuse(`${what} needs at least one row`, at);
  const list = rows as unknown[];
  const headerRows = block.headerRows ?? 0;
  if (!isWhole(headerRows, 0, list.length)) {
    refuse(`${what} has a count of header rows that is not from 0 to its ${list.length} rows`, at);
  }
  const written = list.map((row, r) => {
    if (!Array.isArray(row) || row.length !== grid.length) {
      const count = Array.isArray(row) ? row.length : 0;
      refuse(
        `Row ${r + 1} of block ${index + 1} has ${count} cells where the grid has ${grid.length}`,
        {
          block: index,
          row: r,
        },
      );
    }
    const cells = (row as unknown[]).map((cell, c) =>
      cellXml(cell, grid[c] as number, { block: index, row: r, column: c }),
    );
    return `<w:tr>${r < headerRows ? '<w:trPr><w:tblHeader/></w:trPr>' : ''}${cells.join('')}</w:tr>`;
  });
  return (
    `<w:tbl><w:tblPr><w:tblW w:w="${total}" w:type="dxa"/>${TABLE_BORDERS}<w:tblLayout w:type="fixed"/>${CELL_MARGINS}</w:tblPr>` +
    `<w:tblGrid>${grid.map((width) => `<w:gridCol w:w="${width as number}"/>`).join('')}</w:tblGrid>` +
    `${written.join('')}</w:tbl>`
  );
}

interface CheckedPage {
  xml: string;
  /** What the margins leave across the page. */
  textWidth: number;
}

function checkedPage(page: unknown): CheckedPage {
  if (!isRecord(page) || !isRecord(page.margins)) {
    return refuse('A document needs a page: a width, a height and four margins');
  }
  const { width, height } = page;
  for (const [name, side] of [
    ['width', width],
    ['height', height],
  ] as const) {
    if (!isWhole(side, MIN_PAGE_SIDE, MAX_PAGE_SIDE)) {
      refuse(
        `The page ${name} must be a whole number of twentieths of a point from ${MIN_PAGE_SIDE} to ${MAX_PAGE_SIDE}`,
      );
    }
  }
  const margins = page.margins;
  const [top, right, bottom, left] = (['top', 'right', 'bottom', 'left'] as const).map((side) => {
    const margin = margins[side];
    if (!isWhole(margin, 0, MAX_PAGE_SIDE)) {
      refuse(`The ${side} margin must be a whole number of twentieths of a point, 0 or more`);
    }
    return margin;
  }) as [number, number, number, number];
  const textWidth = (width as number) - left - right;
  if (textWidth < 1) refuse('The left and right margins leave no width for text');
  if ((height as number) - top - bottom < 1) {
    refuse('The top and bottom margins leave no height for text');
  }
  const orient = (width as number) > (height as number) ? ' w:orient="landscape"' : '';
  return {
    textWidth,
    xml:
      `<w:sectPr><w:pgSz w:w="${width as number}" w:h="${height as number}"${orient}/>` +
      `<w:pgMar w:top="${top}" w:right="${right}" w:bottom="${bottom}" w:left="${left}"` +
      ` w:header="${HEADER_DISTANCE}" w:footer="${HEADER_DISTANCE}" w:gutter="0"/></w:sectPr>`,
  };
}

function checkedFont(font: unknown): string {
  if (typeof font !== 'string' || font.length < 1 || font.length > MAX_FONT_NAME_LENGTH) {
    return refuse(`The font must be a name of 1 to ${MAX_FONT_NAME_LENGTH} characters`);
  }
  const problem = textProblem(font);
  if (problem !== null) refuse(`The font name ${problem}`);
  return font;
}

function documentXml(blocks: unknown, page: CheckedPage): string {
  if (!Array.isArray(blocks)) return refuse('A document needs a list of blocks');
  let afterTable = false;
  const written = (blocks as unknown[]).map((block, index) => {
    const kind = isRecord(block) ? block.kind : undefined;
    if (!isRecord(block) || (kind !== 'paragraph' && kind !== 'table')) {
      return refuse(`Block ${index + 1} is neither a paragraph nor a table`, { block: index });
    }
    if (kind === 'table' && afterTable) {
      refuse(
        `Block ${index + 1} is a table straight after a table; Word joins the two into one, so put a paragraph between them`,
        { block: index },
      );
    }
    afterTable = kind === 'table';
    return kind === 'table' ? tableXml(block, index, page.textWidth) : paragraphXml(block, index);
  });
  return (
    `${XML_DECLARATION}<w:document xmlns:w="${NS_WORD}"><w:body>` +
    `${written.join('')}${page.xml}</w:body></w:document>`
  );
}

const CONTENT_TYPES_XML =
  `${XML_DECLARATION}<Types xmlns="${NS_CONTENT_TYPES}">` +
  '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
  '<Default Extension="xml" ContentType="application/xml"/>' +
  `<Override PartName="/word/document.xml" ContentType="${CONTENT_TYPE_PREFIX}.document.main+xml"/>` +
  `<Override PartName="/word/styles.xml" ContentType="${CONTENT_TYPE_PREFIX}.styles+xml"/>` +
  `<Override PartName="/word/settings.xml" ContentType="${CONTENT_TYPE_PREFIX}.settings+xml"/>` +
  '</Types>';

/** A relationships part; an id is unique within its part, which is all the standard asks. */
function relationshipsXml(targets: readonly (readonly [type: string, target: string])[]): string {
  const list = targets.map(
    ([type, target], i) =>
      `<Relationship Id="rId${i + 1}" Type="${NS_RELATIONSHIPS_DOCUMENT}/${type}" Target="${target}"/>`,
  );
  return `${XML_DECLARATION}<Relationships xmlns="${NS_PACKAGE_RELATIONSHIPS}">${list.join('')}</Relationships>`;
}

/**
 * The settings part holds one setting: Word's own compatibility mode, 15, the value a current
 * Word writes. Without it Word opens the file as a document of its 2007 version and says so in
 * the title bar.
 */
const SETTINGS_XML =
  `${XML_DECLARATION}<w:settings xmlns:w="${NS_WORD}"><w:compat>` +
  '<w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="15"/>' +
  '</w:compat></w:settings>';

/**
 * Writes the document as a .docx. Refuses, with a `DocumentError` of code `invalid_input` that
 * names the block, anything outside what the header of this file lists.
 */
export function writeDocument(input: DocumentInput): Uint8Array {
  // The input is checked as it is found, not as it is typed: a template arrives from configuration.
  const given: unknown = input;
  if (!isRecord(given)) return refuse('A document needs a page, a font and a list of blocks');
  const page = checkedPage(given.page);
  const font = checkedFont(given.font);
  const entry = (name: string, xml: string): ZipWriteEntry => ({ name, data: encodeUtf8(xml) });
  return writeZip([
    entry('[Content_Types].xml', CONTENT_TYPES_XML),
    entry('_rels/.rels', relationshipsXml([['officeDocument', 'word/document.xml']])),
    entry('word/document.xml', documentXml(given.blocks, page)),
    entry(
      'word/_rels/document.xml.rels',
      relationshipsXml([
        ['styles', 'styles.xml'],
        ['settings', 'settings.xml'],
      ]),
    ),
    entry('word/styles.xml', stylesXml(font)),
    entry('word/settings.xml', SETTINGS_XML),
  ]);
}
