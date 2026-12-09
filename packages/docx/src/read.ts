/**
 * Reads the layout of a document back from its bytes (decision 0031, D8 and D22): the page size
 * and margins, the font the document names, and the blocks in order, each paragraph with its
 * style, its runs and their text, each table with its grid and the text, alignment and width of
 * every cell. It reads what the file holds: a style outside the closed list is no style, and a
 * measure is the whole number of twentieths of a point the file stores. What it would misread
 * (a content control, a table inside a cell, a second section) it refuses.
 */
import { WorkbookError } from '@pb/xlsx';
import {
  attribute,
  childElements,
  firstChild,
  isElement,
  localName,
  partReader,
  readRelationships,
  relationshipsPathOf,
  resolvePartPath,
  textOf,
  type PartLimits,
} from '@pb/xlsx/opc';
import type { InflateRaw, XmlElement } from '@pb/xlsx/package';
import { DocumentError } from './errors.js';
import { styleOfId, type ParagraphStyleName } from './styles.js';

export interface LayoutRun {
  /** The run's text; a tab is `\t` and a break is `\n`. */
  text: string;
  bold: boolean;
}

export interface LayoutParagraph {
  kind: 'paragraph';
  /** The style of the closed list the paragraph has, or null when it is none of them. */
  style: ParagraphStyleName | null;
  /** The paragraph starts a new page. */
  breakBefore: boolean;
  /** The runs' text joined. */
  text: string;
  runs: LayoutRun[];
}

export interface LayoutCell {
  /** The text of the cell's paragraphs, one per line. */
  text: string;
  /** How the first paragraph is set; `other` is centred or justified, which the writer never writes. */
  align: 'left' | 'right' | 'other';
  /** Every run of the cell is bold, and it has one. */
  bold: boolean;
  /** The width the cell states, in twentieths of a point, or null when it states none. */
  width: number | null;
}

export interface LayoutTable {
  kind: 'table';
  /** The grid, in twentieths of a point; null for a column the grid gives no width. */
  columnWidths: (number | null)[];
  /** How many rows, from the top, repeat on each page. */
  headerRows: number;
  rows: LayoutCell[][];
}

export type LayoutBlock = LayoutParagraph | LayoutTable;

export interface LayoutPage {
  width: number;
  height: number;
  margins: { top: number; right: number; bottom: number; left: number };
}

export interface DocumentLayout {
  /** The page of the document's one section, or null when the file states no size. */
  page: LayoutPage | null;
  /** The font the document defaults name, or null when they name none. */
  font: string | null;
  /** In document order. */
  blocks: LayoutBlock[];
}

export type ReadDocumentLimits = PartLimits;

/** The defaults; a caller passes its own from configuration (rule 9). */
export const READ_LIMITS: Readonly<ReadDocumentLimits> = Object.freeze({
  maxDepth: 64,
  maxNodes: 1_000_000,
  maxPartBytes: 16 * 1024 * 1024,
  maxTotalPartBytes: 64 * 1024 * 1024,
});

export interface ReadDocumentOptions extends Partial<ReadDocumentLimits> {
  /** The inflater for deflated entries: `nodeInflateRaw` from `@pb/xlsx/node`, or a DecompressionStream wrapper in a browser. */
  inflateRaw: InflateRaw;
}

const DEFAULT_DOCUMENT_PATH = 'word/document.xml';
/** Body content that holds blocks of its own, which reading past would lose. */
const CONTAINERS = new Set(['sdt', 'customXml', 'altChunk']);

/** A switch (`b`, `pageBreakBefore`, `tblHeader`) is on when it is there and does not say otherwise. */
function switchedOn(parent: XmlElement | null, name: string): boolean {
  const element = parent && firstChild(parent, name);
  if (!element) return false;
  const value = attribute(element, 'val');
  return value !== '0' && value !== 'false' && value !== 'off';
}

/** A whole number of twentieths of a point an attribute holds; a measure with a unit is refused, never converted. */
function measureOf(element: XmlElement, name: string): number {
  const raw = attribute(element, name);
  if (raw === undefined) {
    throw new DocumentError(`${element.name} holds no ${name}`, 'malformed');
  }
  if (!/^-?[0-9]{1,6}$/.test(raw)) {
    throw new DocumentError(
      `${element.name} holds ${name}="${raw.slice(0, 40)}" where a whole number of twentieths of a point is expected`,
      'malformed',
    );
  }
  return Number.parseInt(raw, 10);
}

function readRun(run: XmlElement): LayoutRun {
  let text = '';
  for (const child of run.children) {
    if (!isElement(child)) continue;
    const name = localName(child.name);
    if (name === 't') text += textOf(child);
    else if (name === 'tab') text += '\t';
    else if (name === 'br' || name === 'cr') text += '\n';
  }
  return { text, bold: switchedOn(firstChild(run, 'rPr'), 'b') };
}

/** The runs of a paragraph, in order, wherever it holds them (a link, a tracked insertion). */
function collectRuns(element: XmlElement, into: LayoutRun[]): void {
  for (const child of element.children) {
    if (!isElement(child)) continue;
    const name = localName(child.name);
    if (name === 'r') into.push(readRun(child));
    else if (name !== 'pPr') collectRuns(child, into);
  }
}

function readParagraph(p: XmlElement, defaultStyleId: string | null): LayoutParagraph {
  const properties = firstChild(p, 'pPr');
  if (properties && firstChild(properties, 'sectPr')) {
    throw new DocumentError(
      'The document has more than one section, so more than one page size; the reader reads one',
      'unsupported',
    );
  }
  const named = properties && firstChild(properties, 'pStyle');
  const styleId = (named && attribute(named, 'val')) ?? defaultStyleId;
  const runs: LayoutRun[] = [];
  collectRuns(p, runs);
  return {
    kind: 'paragraph',
    style: styleId === null ? null : styleOfId(styleId),
    breakBefore: switchedOn(properties, 'pageBreakBefore'),
    text: runs.map((run) => run.text).join(''),
    runs,
  };
}

function alignmentOf(p: XmlElement | undefined): LayoutCell['align'] {
  const properties = p && firstChild(p, 'pPr');
  const jc = properties && firstChild(properties, 'jc');
  const value = jc ? attribute(jc, 'val') : undefined;
  if (value === undefined || value === 'left' || value === 'start') return 'left';
  return value === 'right' || value === 'end' ? 'right' : 'other';
}

function readCell(tc: XmlElement): LayoutCell {
  if (firstChild(tc, 'tbl')) {
    throw new DocumentError(
      'The document holds a table inside a cell, which the reader does not understand',
      'unsupported',
    );
  }
  const paragraphs = childElements(tc, 'p');
  const runs: LayoutRun[] = [];
  const lines = paragraphs.map((p) => {
    const own: LayoutRun[] = [];
    collectRuns(p, own);
    runs.push(...own);
    return own.map((run) => run.text).join('');
  });
  const properties = firstChild(tc, 'tcPr');
  const width = properties && firstChild(properties, 'tcW');
  const stated = width !== null && (attribute(width, 'type') ?? 'dxa') === 'dxa';
  return {
    text: lines.join('\n'),
    align: alignmentOf(paragraphs[0]),
    bold: runs.length > 0 && runs.every((run) => run.bold),
    width: stated ? measureOf(width, 'w') : null,
  };
}

function readTable(tbl: XmlElement): LayoutTable {
  const grid = firstChild(tbl, 'tblGrid');
  const rows = childElements(tbl, 'tr');
  let headerRows = 0;
  while (
    headerRows < rows.length &&
    switchedOn(firstChild(rows[headerRows]!, 'trPr'), 'tblHeader')
  ) {
    headerRows += 1;
  }
  return {
    kind: 'table',
    columnWidths: (grid ? childElements(grid, 'gridCol') : []).map((column) =>
      attribute(column, 'w') === undefined ? null : measureOf(column, 'w'),
    ),
    headerRows,
    rows: rows.map((row) => childElements(row, 'tc').map(readCell)),
  };
}

function readPage(section: XmlElement): LayoutPage | null {
  const size = firstChild(section, 'pgSz');
  if (!size) return null;
  const margins = firstChild(section, 'pgMar');
  const margin = (side: string): number => (margins ? measureOf(margins, side) : 0);
  return {
    width: measureOf(size, 'w'),
    height: measureOf(size, 'h'),
    margins: {
      top: margin('top'),
      right: margin('right'),
      bottom: margin('bottom'),
      left: margin('left'),
    },
  };
}

/** What the styles part says for the whole document: the font, and the style a paragraph has when it names none. */
function readDefaults(
  styles: XmlElement | null,
  part: string,
): { font: string | null; styleId: string | null } {
  if (!styles) return { font: null, styleId: null };
  if (localName(styles.name) !== 'styles') {
    throw new DocumentError(`${part} is not a styles part`, 'malformed');
  }
  let element: XmlElement | null = styles;
  for (const name of ['docDefaults', 'rPrDefault', 'rPr', 'rFonts']) {
    element = element && firstChild(element, name);
  }
  const standard = childElements(styles, 'style').find(
    (style) => attribute(style, 'type') === 'paragraph' && switchedOnAttribute(style, 'default'),
  );
  return {
    font: (element && attribute(element, 'ascii')) ?? null,
    styleId: (standard && attribute(standard, 'styleId')) ?? null,
  };
}

function switchedOnAttribute(element: XmlElement, name: string): boolean {
  const value = attribute(element, name);
  return value === '1' || value === 'true' || value === 'on';
}

async function read(bytes: Uint8Array, options: ReadDocumentOptions): Promise<DocumentLayout> {
  const readPart = partReader(
    bytes,
    options.inflateRaw,
    {
      maxDepth: options.maxDepth ?? READ_LIMITS.maxDepth,
      maxNodes: options.maxNodes ?? READ_LIMITS.maxNodes,
      maxPartBytes: options.maxPartBytes ?? READ_LIMITS.maxPartBytes,
      maxTotalPartBytes: options.maxTotalPartBytes ?? READ_LIMITS.maxTotalPartBytes,
    },
    'document',
  );
  const relationshipsOf = async (path: string) => {
    const root = await readPart(path);
    return root ? readRelationships(root, path) : [];
  };
  const office = (await relationshipsOf('_rels/.rels')).find((r) =>
    r.type.endsWith('/officeDocument'),
  );
  const path = office ? resolvePartPath('', office.target) : DEFAULT_DOCUMENT_PATH;
  const main = await readPart(path);
  if (!main) {
    throw new DocumentError(
      `The file has no main document part (${path}), so it is not a Word document`,
      'missing_part',
    );
  }
  if (localName(main.name) !== 'document') {
    throw new DocumentError(`${path} is not a main document part`, 'malformed');
  }
  const body = firstChild(main, 'body');
  if (!body) throw new DocumentError(`${path} has no body`, 'malformed');

  const baseDir = path.slice(0, path.lastIndexOf('/') + 1);
  const styled = (await relationshipsOf(relationshipsPathOf(path))).find((r) =>
    r.type.endsWith('/styles'),
  );
  const stylesPath = styled ? resolvePartPath(baseDir, styled.target) : `${baseDir}styles.xml`;
  const defaults = readDefaults(await readPart(stylesPath), stylesPath);

  const blocks: LayoutBlock[] = [];
  let page: LayoutPage | null = null;
  for (const child of body.children) {
    if (!isElement(child)) continue;
    const name = localName(child.name);
    if (name === 'p') blocks.push(readParagraph(child, defaults.styleId));
    else if (name === 'tbl') blocks.push(readTable(child));
    else if (name === 'sectPr') page = readPage(child);
    else if (CONTAINERS.has(name)) {
      throw new DocumentError(
        `The document holds a ${child.name} block, which the reader does not understand`,
        'unsupported',
      );
    }
  }
  return { page, font: defaults.font, blocks };
}

/**
 * Reads the layout of a .docx. Refuses, with a `DocumentError`, anything that is not a zip, is
 * encrypted, lacks a main document part, passes a read limit, or holds what the reader would
 * misread.
 */
export async function readDocumentLayout(
  bytes: Uint8Array,
  options: ReadDocumentOptions,
): Promise<DocumentLayout> {
  try {
    return await read(bytes, options);
  } catch (error) {
    // The zip and XML layer speaks of a workbook where the file is not one at all; say document.
    if (!(error instanceof WorkbookError)) throw error;
    let message = error.message;
    if (error.code === 'not_zip')
      message = 'The file is not a zip archive, so not a .docx document';
    if (error.code === 'encrypted') {
      message = 'The file is encrypted or an old binary Word file; save it as an unencrypted .docx';
    }
    throw new DocumentError(message, error.code, { cause: error });
  }
}
