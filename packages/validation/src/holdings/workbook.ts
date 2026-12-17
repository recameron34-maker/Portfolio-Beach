import type { OpsDropTemplate } from '@pb/contracts';
import { holdingsCellText } from './cells.js';
import type { HoldingsCellKind } from './cells.js';
import { holdingsColumns } from './config.js';
import type { HoldingsLayout, TeamHoldingsWorkbookSource } from './config.js';
import { ExactJsonError, ExactNumber, parseExactJson } from './json.js';
import type { HoldingsLimits } from './limits.js';
import type { HoldingsRefusalReason } from './read.js';
import { readHoldingsSheet } from './rows.js';
import type { HoldingsSheetRead } from './rows.js';

/*
 * The workbook reader's pure half (decision 0034, Option A, slice A3x): the one address the page
 * asks Microsoft Graph for the workbook at, what it takes from Graph's answer, the check that the
 * workbook's download address is on the one host the configuration names, and how the cells of a
 * workbook that matched its template become the rows the rules read. The fetching is in
 * apps/web; nothing here reads a file or contacts anything.
 *
 * Microsoft's pages (read 2026-12-16, listed in the decision record): a page in a browser asks
 * for the item with `@microsoft.graph.downloadUrl` selected and fetches that address, because
 * `/content` answers with a redirect a browser's preflight does not allow; the address is
 * pre-authenticated, short-lived and fetched with no Authorization header.
 */

/** Microsoft Graph of the public cloud. Another cloud's address is a reviewed change of this file. */
export const GRAPH_ORIGIN = 'https://graph.microsoft.com';

/** The property Graph carries the download address in. */
const DOWNLOAD_ADDRESS = '@microsoft.graph.downloadUrl';

/** The most bytes Graph's answer about one item may be: a handful of properties and one address. */
export const WORKBOOK_ITEM_MAX_BYTES = 65_536;

/** The longest download address taken. */
const ADDRESS_MAX = 8192;

/**
 * The address the page asks Graph for the workbook at: the one item of the one drive, by their
 * ids, with only what the read uses selected. The ids are held to an alphabet that needs no
 * escaping (config.ts), so the address carries them as they are written and nothing else.
 */
export function workbookItemAddress(
  source: Pick<TeamHoldingsWorkbookSource, 'driveId' | 'itemId'>,
): string {
  const drive = encodeURIComponent(source.driveId);
  const item = encodeURIComponent(source.itemId);
  return `${GRAPH_ORIGIN}/v1.0/drives/${drive}/items/${item}?$select=id,name,size,lastModifiedDateTime,${DOWNLOAD_ADDRESS}`;
}

/**
 * Whether a download address is an https address on exactly the host given, with no sign-in part
 * and no port: the text up to the first slash is the scheme and that host and nothing else. An
 * address with a space, a control character or a character outside ASCII is refused, so what was
 * checked is what a browser fetches.
 */
export function isAddressOnHost(address: string, host: string): boolean {
  if (address.length > ADDRESS_MAX || !/^[\x21-\x7e]+$/.test(address) || address.includes('\\'))
    return false;
  const prefix = `https://${host}/`;
  return address.slice(0, prefix.length).toLowerCase() === prefix;
}

/** What the read takes from Graph's answer about the workbook. */
export interface WorkbookItem {
  /** Where the bytes are fetched from: an https address on the host the configuration names. */
  downloadAddress: string;
  /** The file's size as Graph says it, or null when it says none: the bytes are counted as they arrive either way. */
  bytes: number | null;
  /** The file's name and when it was last changed, as Graph gives them, for the reader to see what was read. */
  name: string | null;
  modifiedAt: string | null;
}

export type WorkbookItemRead =
  { ok: true; item: WorkbookItem } | { ok: false; reason: HoldingsRefusalReason };

const INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,7})?Z$/;
const NAME_MAX = 400;

/**
 * Reads Graph's answer about the workbook. It refuses an answer that is not a JSON object
 * ("unreadable"), one with no download address, as a folder has none ("no_download"), an address
 * on any host but the configured one ("wrong_address") and a file Graph says is larger than the
 * read takes ("too_large"), before a byte of the file is asked for.
 */
export function readWorkbookItem(
  text: string,
  source: Pick<TeamHoldingsWorkbookSource, 'fileHost'>,
  limits: Pick<HoldingsLimits, 'maxWorkbookBytes'>,
): WorkbookItemRead {
  let answer;
  try {
    answer = parseExactJson(text);
  } catch (error) {
    if (error instanceof ExactJsonError) return { ok: false, reason: 'unreadable' };
    throw error;
  }
  if (!(answer instanceof Map)) return { ok: false, reason: 'unreadable' };
  const address = answer.get(DOWNLOAD_ADDRESS);
  if (typeof address !== 'string' || address === '') return { ok: false, reason: 'no_download' };
  if (!isAddressOnHost(address, source.fileHost)) return { ok: false, reason: 'wrong_address' };

  const size = answer.get('size');
  let bytes: number | null = null;
  if (size instanceof ExactNumber) {
    // A size is a whole number of bytes. One of more than fifteen digits is past any cap here.
    if (!/^\d+$/.test(size.text)) return { ok: false, reason: 'unreadable' };
    if (size.text.length > 15 || Number(size.text) > limits.maxWorkbookBytes)
      return { ok: false, reason: 'too_large' };
    bytes = Number(size.text);
  } else if (size !== undefined && size !== null) return { ok: false, reason: 'unreadable' };

  const name = answer.get('name');
  const modified = answer.get('lastModifiedDateTime');
  return {
    ok: true,
    item: {
      downloadAddress: address,
      bytes,
      name: typeof name === 'string' && name !== '' && name.length <= NAME_MAX ? name : null,
      modifiedAt: typeof modified === 'string' && INSTANT.test(modified) ? modified : null,
    },
  };
}

/** One sheet of a workbook as text: its rows from row 1, each from column A (`readWorkbook` of `@pb/xlsx`). */
export interface HoldingsSheetText {
  name: string;
  rows: readonly (readonly string[])[];
}

/** What a workbook says of the cells of one sheet (`readLayout` of `@pb/xlsx`). */
export interface HoldingsSheetCells {
  name: string;
  cells: readonly (HoldingsCellKind & { reference: string })[];
}

/** A workbook as the two readers of `@pb/xlsx` give it: its text, and what it says of each cell. */
export interface HoldingsWorkbook {
  sheets: readonly HoldingsSheetText[];
  cells: readonly HoldingsSheetCells[];
  /** Whether the workbook counts its day numbers from 1904. */
  date1904: boolean;
}

/** The letters of a column, from 0: A, B, ..., Z, AA. */
function columnLetters(column: number): string {
  let letters = '';
  for (let n = column + 1; n > 0; n = Math.floor((n - 1) / 26))
    letters = String.fromCharCode(65 + ((n - 1) % 26)) + letters;
  return letters;
}

/** The row and column an address such as F42 names, both from 0, or null for text that is no address. */
function positionOf(address: string): { row: number; column: number } | null {
  const match = /^([A-Z]{1,3})([1-9][0-9]{0,6})$/.exec(address);
  if (match === null) return null;
  let column = 0;
  for (const letter of match[1] ?? '') column = column * 26 + (letter.charCodeAt(0) - 64);
  return { row: Number(match[2]) - 1, column: column - 1 };
}

/**
 * The holdings and the totals of a workbook whose signature matched its template (the caller
 * checks the signature first: a matching signature is what makes column i the template's header
 * cell i). Every cell reaches the rules as cells.ts reads it: text as written, a number to the
 * fifteen digits a workbook keeps, and a date cell of the as-of column as its calendar day.
 */
export function holdingsOfWorkbook(
  workbook: HoldingsWorkbook,
  template: OpsDropTemplate,
  layout: HoldingsLayout,
): HoldingsSheetRead {
  const kindsOf = new Map<string, Map<string, HoldingsCellKind>>();
  const kinds = (sheet: string): Map<string, HoldingsCellKind> => {
    let known = kindsOf.get(sheet);
    if (known === undefined) {
      known = new Map();
      for (const cell of workbook.cells.find((entry) => entry.name === sheet)?.cells ?? [])
        known.set(cell.reference, { kind: cell.kind, numberFormat: cell.numberFormat });
      kindsOf.set(sheet, known);
    }
    return known;
  };
  const textAt = (sheet: string, row: number, column: number, as: 'date' | 'other'): string => {
    const text = workbook.sheets.find((entry) => entry.name === sheet)?.rows[row]?.[column] ?? '';
    const kind = kinds(sheet).get(`${columnLetters(column)}${row + 1}`);
    return holdingsCellText(text, kind, as, workbook.date1904);
  };

  const header = workbook.sheets.find((entry) => entry.name === template.headerSheet);
  if (header === undefined) throw new Error('The workbook has no sheet of the template');
  const dateColumn = holdingsColumns(layout).periodEnd;
  const dateIndex = template.header.findIndex(
    (cell) => Object.hasOwn(template.columns, cell) && template.columns[cell] === dateColumn,
  );
  const rows = header.rows
    .slice(1)
    .map((cells, i) =>
      cells.map((_, column) =>
        textAt(header.name, i + 1, column, column === dateIndex ? 'date' : 'other'),
      ),
    );
  return readHoldingsSheet(rows, template, layout, (sheet, address) => {
    const at = positionOf(address);
    const held = workbook.sheets.find((entry) => entry.name === sheet)?.rows[at?.row ?? -1];
    if (at === null || held === undefined || at.column >= held.length) return null;
    return textAt(sheet, at.row, at.column, 'other');
  });
}
