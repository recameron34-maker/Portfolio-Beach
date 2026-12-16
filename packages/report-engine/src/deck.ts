import { D, Decimal } from '@pb/calc';
import { TEXT_INSET } from '@pb/pptx';
import type { DeckInput, ShapeInput, TextSizeName } from '@pb/pptx';
import type { StyledCell, StyledWorkbookInput } from '@pb/xlsx';
import {
  DECK_BOX_INSET,
  DECK_BOX_TOKEN,
  DECK_CHARACTER,
  DECK_COLOR_ROLES,
  DECK_CUT_MARK,
  DECK_MARKER,
  DECK_OPENING_ROWS,
  boxCharacters,
  deckRows,
} from './deck-page.js';
import type { BrandColors, DeckColorRole, DeckSlide } from './deck-page.js';
import { alignOf, textOf } from './document.js';
import { slideRowOf, templateKey } from './template.js';
import type { ReportTemplate, TemplateColumn, TemplateSheet } from './template.js';
import type { MarkState } from './words.js';

/*
 * The deck binder (decision 0031, D8 and D22, "As built: S23"): the typed cells a template
 * makes of its content, the same cells a workbook is written from, set as text boxes and
 * rectangles on the grid of a slide. A sheet of the template is a slide under its name (a
 * sheet that opens with the title has that instead); a field is a label beside what its token
 * gives; a note is a line across the slide; a table is a band with its headers and a row of
 * boxes for each line, and the lines a slide cannot hold go on to a further slide that is laid
 * out as the first. A table may draw a bar beside each row: a frame that never changes and,
 * in it, a bar as long as the row's share of the largest figure. The mark status of a line is
 * a small square of the state's colour before the state's word, always in the same place. The
 * realization of a line is its words in a box that never moves (S24): an override changes the
 * words and nothing's place.
 *
 * No font is embedded and no box sizes itself to its text, so nothing is measured. The one
 * rule of what fits is a count of characters (`boxCharacters`): words longer than their box
 * are cut to one character fewer and end with a mark; a figure is never cut, and one longer
 * than its box refuses the file. Nothing here reads a clock: the same cells give the same deck.
 */

/** Where a shape of a bound deck comes from: its slide's sheet and the cells it was bound from. */
export interface DeckPlace {
  section: string;
  /** The row of the sheet's cells, from 0. */
  row: number;
  /** The column of the sheet's cells, from 0. */
  column: number;
  /** The row under the table's header, from 1; 0 for a shape of no line. */
  under: number;
}

/** A figure is wider than its box: the place of the cell, and never the figure. */
export class DeckFitError extends Error {
  constructor(public readonly place: DeckPlace) {
    super(`a figure of the sheet ${place.section} is wider than its box`);
    this.name = 'DeckFitError';
  }
}

export type Colors = Readonly<Record<DeckColorRole, string>>;

export interface Planned {
  shape: ShapeInput;
  place: DeckPlace;
  /** What of the shape moves with the data: a bar's width, a marker's colour. */
  varies?: 'width' | 'fill';
}

interface SheetPlan {
  sheet: TemplateSheet;
  index: number;
  slide: DeckSlide;
  /** The table's place among the blocks, which is the row of its header in the cells. */
  table: {
    block: number;
    columns: readonly TemplateColumn[];
    bar: { label: string; token: string } | undefined;
  } | null;
  /** The lines one slide holds under the header. */
  perSlide: number;
}

/** The token whose column carries a status marker before its word. */
const MARK_TOKEN = 'line.markStatus';
export const MARK_ROLE: Readonly<Record<MarkState, DeckColorRole>> = {
  current: 'markCurrent',
  carried: 'markCarried',
  none: 'markNone',
};

const DECIMAL = /^-?\d+(?:\.\d+)?$/;

/** The slide and the font of a deck's template. The lint refuses a deck without them. */
export function slideOf(template: ReportTemplate): { slide: DeckSlide; font: string } {
  if (template.slide === undefined || template.font === undefined)
    throw new Error(`${templateKey(template)} names no slide or no font`);
  return { slide: template.slide, font: template.font };
}

/** The colour of each use, from the brand colours the template names. */
export function deckColors(template: ReportTemplate, brand: BrandColors): Colors {
  const named = template.colors ?? {};
  const colour = (role: DeckColorRole): string => {
    const key = Object.hasOwn(named, role) ? named[role] : undefined;
    const found = key !== undefined && Object.hasOwn(brand, key) ? brand[key] : undefined;
    if (found === undefined)
      throw new Error(`${templateKey(template)} names no brand colour for ${role}`);
    return found;
  };
  return Object.fromEntries(DECK_COLOR_ROLES.map((role) => [role, colour(role)])) as Colors;
}

export function planOf(template: ReportTemplate, index: number, slide: DeckSlide): SheetPlan {
  const sheet = template.sheets[index];
  if (sheet === undefined) throw new Error(`${templateKey(template)} has no such sheet`);
  const block = sheet.blocks.findIndex((b) => b.kind === 'table');
  const found = sheet.blocks[block];
  const table = found?.kind === 'table' ? { block, columns: found.columns, bar: found.bar } : null;
  const perSlide = table === null ? 0 : deckRows(slide) - slideRowOf(sheet, block) - 1;
  return { sheet, index, slide, table, perSlide };
}

/** The left edge and the width of a column of a slide's grid. */
function columnOf(plan: SheetPlan, column: number): { x: number; width: number } {
  const widths = plan.sheet.columnWidths;
  const before = widths.slice(0, column).reduce((sum, width) => sum + width, 0);
  return {
    x: plan.slide.margins.left + before * DECK_CHARACTER,
    width: (widths[column] ?? 0) * DECK_CHARACTER,
  };
}
const rowY = (plan: SheetPlan, row: number): number =>
  plan.slide.margins.top + row * plan.slide.rowHeight;
const between = (slide: DeckSlide): number =>
  slide.width - slide.margins.left - slide.margins.right;

interface TextStyle {
  size: TextSizeName;
  color: DeckColorRole;
  bold?: boolean;
  align?: 'left' | 'right';
}

/** A box of one line set in the middle of its height; no words is a paragraph of no run. */
function textBox(
  name: string,
  frame: { x: number; y: number; width: number; height: number },
  text: string,
  { size, color, bold, align }: TextStyle,
): ShapeInput {
  const run = { text, size, color, ...(bold === true ? { bold } : {}) };
  return {
    kind: 'textBox',
    name,
    offset: { x: frame.x, y: frame.y },
    extent: { width: frame.width, height: frame.height },
    anchor: 'middle',
    paragraphs: [{ runs: text === '' ? [] : [run], ...(align === 'right' ? { align } : {}) }],
  };
}

/**
 * What a cell says in a box: its words or its figure when they fit the box's characters; words
 * that do not are cut to one character fewer and marked; a figure that does not refuses the file.
 */
function fitted(
  cell: StyledCell | undefined,
  width: number,
  size: TextSizeName,
  place: DeckPlace,
): string {
  const text = textOf(cell);
  const room = boxCharacters(width, size);
  const letters = Array.from(text);
  if (letters.length <= room) return text;
  if (cell?.t === 'number') throw new DeckFitError(place);
  return `${letters.slice(0, Math.max(0, room - 1)).join('')}${DECK_CUT_MARK}`;
}

/** Every shape of a slide above its lines: the title or the heading, the fields, the notes, the table's header. */
export function fixedShapes(
  template: ReportTemplate,
  plan: SheetPlan,
  rows: readonly (readonly StyledCell[])[],
): Planned[] {
  const { sheet, slide } = plan;
  const out: Planned[] = [];
  const place = (row: number, column: number): DeckPlace => ({
    section: sheet.name,
    row,
    column,
    under: 0,
  });
  const add = (shape: ShapeInput, row: number, column: number): void => {
    out.push({ shape, place: place(row, column) });
  };
  const wide = { x: slide.margins.left, width: between(slide) };
  const titled = sheet.blocks[0]?.kind === 'title';
  const opening = { ...wide, y: rowY(plan, 0), height: DECK_OPENING_ROWS * slide.rowHeight };
  add(
    textBox(
      `slide.${plan.index + 1}.${titled ? 'title' : 'heading'}`,
      opening,
      titled ? template.title : sheet.name,
      { size: titled ? 'title' : 'heading', color: 'text', bold: true },
    ),
    0,
    0,
  );
  sheet.blocks.forEach((block, index) => {
    const y = rowY(plan, slideRowOf(sheet, index));
    const height = slide.rowHeight;
    if (block.kind === 'field') {
      const [label, value] = [columnOf(plan, 0), columnOf(plan, 1)];
      const style: TextStyle = { size: 'body', color: 'muted' };
      add(
        textBox(`field.${index + 1}.label`, { ...label, y, height }, block.label, style),
        index,
        0,
      );
      const said = fitted(rows[index]?.[1], value.width, 'body', place(index, 1));
      const box = { ...value, y, height };
      add(
        textBox(`field.${index + 1}.value`, box, said, { size: 'body', color: 'text' }),
        index,
        1,
      );
    } else if (block.kind === 'note') {
      const said = fitted(rows[index]?.[0], wide.width, 'small', place(index, 0));
      const style: TextStyle = { size: 'small', color: 'muted' };
      add(textBox(`note.${index + 1}`, { ...wide, y, height }, said, style), index, 0);
    } else if (block.kind === 'table') {
      const drawn = block.columns.length + (block.bar === undefined ? 0 : 1);
      const end = columnOf(plan, drawn);
      add(
        {
          kind: 'rectangle',
          name: 'table.band',
          offset: { x: wide.x, y },
          extent: { width: end.x - wide.x, height },
          fill: 'panel',
        },
        index,
        0,
      );
      const head: TextStyle = { size: 'small', color: 'text', bold: true };
      block.columns.forEach((column, c) => {
        const style = { ...head, align: alignOf(column) };
        const box = { ...columnOf(plan, c), y, height };
        add(textBox(`table.head.${c + 1}`, box, column.label, style), index, c);
      });
      if (block.bar !== undefined) {
        const box = { ...columnOf(plan, block.columns.length), y, height };
        add(textBox('table.head.bar', box, block.bar.label, head), index, block.columns.length);
      }
    }
  });
  return out;
}

/** What a line gives its row beside its cells: its place among the lines, its mark state, its bar. */
interface RowData {
  cells: readonly StyledCell[];
  /** The line's place under the header, from 1, over every slide. */
  under: number;
  state: MarkState | undefined;
  /** The bar's width, or null for a line with no figure; the frame's own when the row is only planned. */
  bar: number | null | undefined;
}

/** The shapes of the row a slide has at a place under its header, from 1; with no data, the row as planned. */
export function rowShapes(plan: SheetPlan, n: number, data: RowData | null): Planned[] {
  const { table, sheet, slide } = plan;
  if (table === null) return [];
  const y = rowY(plan, slideRowOf(sheet, table.block) + n);
  const height = slide.rowHeight;
  const row = table.block + (data?.under ?? n);
  const out: Planned[] = [];
  const place = (column: number): DeckPlace => ({
    section: sheet.name,
    row,
    column,
    under: data?.under ?? n,
  });
  table.columns.forEach((column, c) => {
    const frame = columnOf(plan, c);
    const marked = column.token === MARK_TOKEN;
    if (marked)
      out.push({
        shape: {
          kind: 'rectangle',
          name: `row.${n}.marker`,
          offset: { x: frame.x + TEXT_INSET.x, y: y + Math.floor((height - DECK_MARKER) / 2) },
          extent: { width: DECK_MARKER, height: DECK_MARKER },
          fill: MARK_ROLE[data?.state ?? 'current'],
        },
        place: place(c),
        varies: 'fill',
      });
    const boxed = column.token === DECK_BOX_TOKEN;
    if (boxed) {
      // The box sits inside its column and an eighth of the row inside its height, on every row.
      const pad = Math.floor(height / 8);
      out.push({
        shape: {
          kind: 'rectangle',
          name: `row.${n}.box`,
          offset: { x: frame.x + DECK_BOX_INSET, y: y + pad },
          extent: { width: frame.width - 2 * DECK_BOX_INSET, height: height - 2 * pad },
          fill: 'panel',
        },
        place: place(c),
      });
    }
    // A marked cell's words follow its marker; a boxed cell's sit within its box.
    const shift = marked ? DECK_MARKER + TEXT_INSET.x / 2 : boxed ? DECK_BOX_INSET : 0;
    const width = frame.width - shift - (boxed ? DECK_BOX_INSET : 0);
    const box = { x: frame.x + shift, y, width, height };
    const said = data === null ? '' : fitted(data.cells[c], box.width, 'small', place(c));
    const style: TextStyle = { size: 'small', color: 'text', align: alignOf(column) };
    out.push({ shape: textBox(`row.${n}.${c + 1}`, box, said, style), place: place(c) });
  });
  if (table.bar !== undefined) {
    const column = table.columns.length;
    const frame = columnOf(plan, column);
    const pad = Math.floor(height / 4);
    const offset = { x: frame.x + TEXT_INSET.x, y: y + pad };
    const full = { width: frame.width - 2 * TEXT_INSET.x, height: height - 2 * pad };
    // A line with no figure has no frame either: a missing figure never reads as zero (docs/06).
    const missing = data !== null && data.bar === null;
    out.push({
      shape: {
        kind: 'rectangle',
        name: `row.${n}.track`,
        offset,
        extent: { width: missing ? 0 : full.width, height: full.height },
        fill: 'track',
      },
      place: place(column),
      varies: 'width',
    });
    out.push({
      shape: {
        kind: 'rectangle',
        name: `row.${n}.bar`,
        offset,
        extent: { width: data === null ? full.width : (data.bar ?? 0), height: full.height },
        fill: 'bar',
      },
      place: place(column),
      varies: 'width',
    });
  }
  return out;
}

/**
 * The width of each line's bar: the line's share of the largest figure above zero, of the
 * frame's width, to the whole unit a deck stores, half up, in decimal arithmetic. A line whose
 * figure is not above zero has a bar of nothing; a line with no figure has null, and no frame.
 */
function barWidths(plan: SheetPlan, lines: readonly (readonly StyledCell[])[]): (number | null)[] {
  const bar = plan.table?.bar;
  if (plan.table === null || bar === undefined) return [];
  const column = plan.table.columns.findIndex((c) => c.token === bar.token);
  const full = columnOf(plan, plan.table.columns.length).width - 2 * TEXT_INSET.x;
  const given = lines.map((cells) => {
    const cell = cells[column];
    return cell?.t === 'number' && DECIMAL.test(cell.v) ? D(cell.v) : null;
  });
  const figures = given.map((figure) => (figure?.greaterThan(0) === true ? figure : null));
  const largest = figures.reduce<Decimal | null>(
    (most, figure) =>
      figure !== null && (most === null || figure.greaterThan(most)) ? figure : most,
    null,
  );
  return figures.map((figure, index) =>
    given[index] === null
      ? null
      : figure === null || largest === null
        ? 0
        : figure
            .times(full)
            .dividedBy(largest)
            .toDecimalPlaces(0, Decimal.ROUND_HALF_UP)
            .toNumber(),
  );
}

/** What a deck is bound with beside its cells: the brand's colours, and the mark state of each line of the content. */
export interface DeckSettings {
  brand: BrandColors;
  states: readonly MarkState[];
}

/** The deck a template makes of its bound cells, and where each shape of each slide comes from. */
export function bindDeck(
  template: ReportTemplate,
  cells: StyledWorkbookInput,
  settings: DeckSettings,
): { deck: DeckInput; places: DeckPlace[][] } {
  const { slide, font } = slideOf(template);
  const slides: ShapeInput[][] = [];
  const places: DeckPlace[][] = [];
  template.sheets.forEach((_, index) => {
    const plan = planOf(template, index, slide);
    const rows = cells.sheets[index]?.rows ?? [];
    const fixed = fixedShapes(template, plan, rows);
    const lines = plan.table === null ? [] : rows.slice(plan.table.block + 1);
    const bars = barWidths(plan, lines);
    // A sheet is one slide at least; the lines one slide cannot hold go on to the next.
    const count = Math.max(1, Math.ceil(lines.length / Math.max(1, plan.perSlide)));
    for (let page = 0; page < count; page += 1) {
      const planned = [...fixed];
      lines.slice(page * plan.perSlide, (page + 1) * plan.perSlide).forEach((line, i) => {
        const at = page * plan.perSlide + i;
        const data = { cells: line, under: at + 1, state: settings.states[at], bar: bars[at] };
        planned.push(...rowShapes(plan, i + 1, data));
      });
      slides.push(planned.map((p) => p.shape));
      places.push(planned.map((p) => p.place));
    }
  });
  return {
    deck: {
      size: { width: slide.width, height: slide.height },
      font,
      colors: deckColors(template, settings.brand),
      slides: slides.map((shapes) => ({ shapes })),
    },
    places,
  };
}
