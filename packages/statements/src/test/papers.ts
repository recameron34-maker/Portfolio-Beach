import { DEFAULT_PAGE_WIDTH, measureText, readPdf, writePdf } from '@pb/pdf';
import type { PageItem, PdfDocument, StandardFont } from '@pb/pdf';
import { nodeInflate } from '@pb/pdf/node';
import type { BookCell, BookGrid } from '@pb/validation';
import { cellReference } from '@pb/xlsx';

/*
 * Made-up papers for the tests, laid out with the PDF writer: text at a place, rows of cells at
 * tab stops. Every name and figure in them is invented.
 */

export interface Stop {
  x: number;
  align: 'left' | 'right' | 'center';
}
export const left = (x: number): Stop => ({ x, align: 'left' });
export const right = (x: number): Stop => ({ x, align: 'right' });
export const center = (x: number): Stop => ({ x, align: 'center' });

export interface Style {
  size?: number;
  font?: StandardFont;
  /** How far down the next line starts, in points. */
  leading?: number;
  /** How far every letter is set from the one before it, in points, as headings are for looks. */
  apart?: number;
}

export interface Page {
  /** One line of text from the left margin, or from `x`. */
  text(text: string, over?: Style & { x?: number }): void;
  /** One line centered on the page. */
  middle(text: string, over?: Style): void;
  /** A row of cells at the page's tab stops; an empty cell is left out. */
  row(...cells: (string | null)[]): void;
  /** A row at stops of its own. */
  rowAt(stops: readonly Stop[], cells: readonly (string | null)[], over?: Style): void;
  /** Text at an exact place, without moving down. */
  put(x: number, up: number, text: string, over?: Style): void;
  /** Leaves space, in points. */
  skip(points: number): void;
  stops(stops: readonly Stop[]): void;
}

export interface PageOptions extends Style {
  stops?: readonly Stop[];
  width?: number;
  height?: number;
  margin?: number;
}

const STOPS: readonly Stop[] = [left(72), right(540)];

export interface PaperPage {
  width: number;
  height: number;
  items: PageItem[];
}

/** One page, drawn from the top down. */
export function page(draw: (page: Page) => void, options: PageOptions = {}): PaperPage {
  const width = options.width ?? DEFAULT_PAGE_WIDTH;
  const height = options.height ?? 792;
  const base: Required<Omit<Style, 'apart'>> = {
    size: options.size ?? 10,
    font: options.font ?? 'Helvetica',
    leading: options.leading ?? 15,
  };
  const margin = options.margin ?? 72;
  const items: PageItem[] = [];
  let stops = options.stops ?? STOPS;
  let y = height - 60;
  const place = (text: string, stop: Stop, at: number, over: Style = {}): void => {
    const size = over.size ?? base.size;
    const font = over.font ?? base.font;
    const apart = over.apart ?? 0;
    const wide = measureText(text, font, size) + apart * (text.length - 1);
    const x =
      stop.align === 'left' ? stop.x : stop.align === 'right' ? stop.x - wide : stop.x - wide / 2;
    const add = (piece: string, from: number): void => {
      items.push({ kind: 'text', x: from, y: at, size, font, text: piece });
    };
    if (apart === 0) add(text, x);
    else
      [...text].forEach((letter, index) => {
        if (letter !== ' ')
          add(letter, x + measureText(text.slice(0, index), font, size) + apart * index);
      });
  };
  const down = (over: Style = {}): void => {
    y -= over.leading ?? base.leading;
  };
  const rowAt = (at: readonly Stop[], cells: readonly (string | null)[], over?: Style): void => {
    cells.forEach((cell, index) => {
      const stop = at[index];
      if (cell !== null && cell !== '' && stop !== undefined) place(cell, stop, y, over);
    });
    down(over);
  };
  draw({
    text: (text, over = {}) => {
      place(text, left(over.x ?? margin), y, over);
      down(over);
    },
    middle: (text, over) => {
      place(text, center(width / 2), y, over);
      down(over);
    },
    row: (...cells) => rowAt(stops, cells),
    rowAt,
    put: (x, up, text, over) => place(text, left(x), up, over),
    skip: (points) => {
      y -= points;
    },
    stops: (next) => {
      stops = next;
    },
  });
  return { width, height, items };
}

/** A paper of one column: whose and what it is, one line each, then a label and its figure a line. */
export const slipOf = (
  lines: readonly string[],
  rows: readonly (readonly [string, string])[],
): PaperPage =>
  page((p) => {
    p.text('Example Growth Partners III, L.P.');
    for (const line of lines) p.text(line);
    p.skip(8);
    for (const row of rows) p.row(...row);
  });

export async function pdfOf(...pages: PaperPage[]): Promise<PdfDocument> {
  return readPdf(writePdf({ pages }), { inflate: nodeInflate });
}

/**
 * The pages with drawing operators set before what each of them draws: a turn of the whole sheet,
 * a stamp across it. The writer itself draws only text that reads left to right.
 */
export async function pdfAfter(operators: string, ...pages: PaperPage[]): Promise<PdfDocument> {
  const file = Array.from(writePdf({ pages }), (byte) => String.fromCharCode(byte)).join('');
  const drawn = file.replaceAll('>>\nstream\n', `>>\nstream\n${operators}\n`);
  return readPdf(
    Uint8Array.from(drawn, (letter) => letter.charCodeAt(0)),
    { inflate: nodeInflate },
  );
}

/** What a format shows beside or instead of a value: "$", thousands, a month without its day. */
const FORMATS: Readonly<Record<string, BookCell['shown']>> = {
  $: { currency: '$' },
  '€': { currency: '€' },
  '£': { currency: '£' },
  k: { dividedBy: '1000' },
  m: { dividedBy: '1000000' },
  $k: { currency: '$', dividedBy: '1000' },
  month: { monthOnly: true },
};

/**
 * A sheet from plain values: text as typed, a number given as `#1234.5`, a share as `%0.125`, a
 * date as `@2026-06-30`, each with what its format shows behind a bar: `#1234500|$k`. `<` stands
 * for a cell that is merged with the one before it.
 */
export function gridOf(name: string, rows: readonly (readonly string[])[]): BookGrid {
  const cell = (value: string): BookCell => {
    if (value === '' || value === '<') return { text: '', kind: 'empty', percent: false };
    const [text = '', format] = value.slice(1).split('|');
    const shown = format === undefined ? undefined : FORMATS[format];
    const set = (kind: BookCell['kind'], percent = false): BookCell => ({
      ...{ text, kind, percent },
      ...(shown === undefined ? {} : { shown }),
    });
    if (value.startsWith('#')) return set('number');
    if (value.startsWith('%')) return set('number', true);
    if (value.startsWith('@')) return set('date');
    return { text: value, kind: 'text', percent: false };
  };
  const merged = rows.flatMap((cells, row) =>
    cells.flatMap((value, column) => {
      let end = column;
      while (value !== '<' && cells[end + 1] === '<') end += 1;
      const [first, last] = [cellReference({ row, column }), cellReference({ row, column: end })];
      return first === last ? [] : [`${first}:${last}`];
    }),
  );
  const grid: BookGrid = { name, rows: rows.map((row) => row.map(cell)) };
  return merged.length === 0 ? grid : { ...grid, merged };
}

/** A text over lines of at most `wide` letters. */
export function wrapped(text: string, wide: number): string[] {
  const lines = [''];
  for (const word of text.split(' ')) {
    const last = lines.pop() ?? '';
    const longer = last === '' ? word : `${last} ${word}`;
    lines.push(...(last !== '' && longer.length > wide ? [last, word] : [longer]));
  }
  return lines;
}
