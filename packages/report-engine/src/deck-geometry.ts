import type { DeckLayout, LayoutShape } from '@pb/pptx';
import { MARK_ROLE, deckColors, fixedShapes, planOf, rowShapes, slideOf } from './deck.js';
import type { Colors, Planned } from './deck.js';
import type { BrandColors, DeckColorRole } from './deck-page.js';
import { templateKey } from './template.js';
import type { ReportTemplate } from './template.js';

/*
 * The geometry of a produced deck (decision 0031, D8): what `readDeckLayout` reads back from
 * the file, without what moves with the data. The slide's size and the font; for each sheet,
 * every shape above its lines with its id, offset, extent and fill; and the shapes of one row
 * with how far apart the rows are and how many a slide holds. It leaves out how many lines a
 * table has and how many slides they take: more lines only add rows, and then slides, that are
 * laid out as the first. A bar's width and a marker's colour are the two things a row may
 * change, and the geometry says so of each.
 */

export interface DeckShapeGeometry {
  /** The shape's id in the file; a row's shapes are numbered on from the last of these. */
  id: number;
  name: string;
  kind: LayoutShape['kind'];
  offset: LayoutShape['offset'];
  extent: LayoutShape['extent'];
  fill: string | null;
  anchor: LayoutShape['anchor'];
}

/** A shape of the first row under a table's header; every later row has it one row lower. */
export type DeckRowShapeGeometry = Omit<DeckShapeGeometry, 'id'> & {
  /** What of the shape moves with the data: a bar's width, up to the one here; a marker's colour, among the marks'. */
  varies: 'width' | 'fill' | null;
};

export interface DeckSlideGeometry {
  name: string;
  fixed: DeckShapeGeometry[];
  rows: { perSlide: number; pitch: number; shapes: DeckRowShapeGeometry[] } | null;
}

export interface DeckGeometry {
  /** The template version the file was made from. */
  template: string;
  size: DeckLayout['size'];
  font: string | null;
  /** One for each sheet of the template, however many slides its lines took. */
  slides: DeckSlideGeometry[];
}

const shapeGeometry = (shape: LayoutShape): DeckShapeGeometry => ({
  id: shape.id,
  name: shape.name,
  kind: shape.kind,
  offset: shape.offset,
  extent: shape.extent,
  fill: shape.fill,
  anchor: shape.anchor,
});

/** A row's shape as planned, with its colour as the file would state it. */
function rowGeometry({ shape, varies }: Planned, colors: Colors): DeckRowShapeGeometry {
  const filled = shape.kind === 'rectangle';
  return {
    name: shape.name,
    kind: shape.kind,
    offset: shape.offset,
    extent: shape.extent,
    fill: filled ? colors[shape.fill as DeckColorRole] : null,
    anchor: filled ? null : (shape.anchor ?? 'top'),
    varies: varies ?? null,
  };
}

/**
 * The geometry of a deck read back with `readDeckLayout`, for the template version it was made
 * from. Throws when the file is not that template's: a slide of another sheet, a slide whose
 * shapes above the lines differ from its sheet's first, or a row's shape off its place.
 */
export function deckGeometry(
  layout: DeckLayout,
  template: ReportTemplate,
  brand: BrandColors,
): DeckGeometry {
  const { slide } = slideOf(template);
  const colors = deckColors(template, brand);
  const marks = Object.values(MARK_ROLE).map((role) => colors[role]);
  let at = 0;
  const slides = template.sheets.map((sheet, index): DeckSlideGeometry => {
    const plan = planOf(template, index, slide);
    const own: DeckLayout['slides'] = [];
    for (;;) {
      const next = layout.slides[at];
      if (next?.shapes[0]?.name.startsWith(`slide.${index + 1}.`) !== true) break;
      own.push(next);
      at += 1;
    }
    const first = own[0];
    if (first === undefined)
      throw new Error(`slide ${at + 1} of the file is not of the sheet ${sheet.name}`);
    const above = fixedShapes(template, plan, []).length;
    const fixed = first.shapes.slice(0, above).map(shapeGeometry);
    const pattern = rowShapes(plan, 1, null).map((planned) => rowGeometry(planned, colors));
    own.forEach((one, page) => {
      const where = `${sheet.name}, slide ${page + 1} of its own`;
      const found = one.shapes.slice(0, above).map(shapeGeometry);
      if (JSON.stringify(found) !== JSON.stringify(fixed))
        throw new Error(`${where}: the shapes above its lines are not those of its first slide`);
      const rest = one.shapes.slice(above);
      const count = pattern.length === 0 ? 0 : rest.length / pattern.length;
      if (
        !Number.isInteger(count) ||
        count > plan.perSlide ||
        (pattern.length === 0 && rest.length > 0)
      )
        throw new Error(`${where}: its lines are not whole rows of its table`);
      rest.forEach((shape, i) => {
        const n = Math.floor(i / pattern.length) + 1;
        const planned = pattern[i % pattern.length];
        if (planned === undefined || !rowShapeFits(shape, planned, n, slide.rowHeight, marks))
          throw new Error(`${where}: a shape of row ${n} is not set as its row`);
      });
    });
    return {
      name: sheet.name,
      fixed,
      rows:
        plan.table === null
          ? null
          : { perSlide: plan.perSlide, pitch: slide.rowHeight, shapes: pattern },
    };
  });
  if (at !== layout.slides.length)
    throw new Error(`slide ${at + 1} of the file is of no sheet of ${templateKey(template)}`);
  return { template: templateKey(template), size: layout.size, font: layout.font, slides };
}

/** Whether a shape read back is its row's planned shape, n rows down, but for what the data moves. */
function rowShapeFits(
  shape: LayoutShape,
  planned: DeckRowShapeGeometry,
  n: number,
  pitch: number,
  marks: readonly string[],
): boolean {
  const { offset, extent } = shape;
  if (offset === null || extent === null || planned.offset === null || planned.extent === null)
    return false;
  const placed =
    shape.name === planned.name.replace('row.1.', `row.${n}.`) &&
    shape.kind === planned.kind &&
    shape.anchor === planned.anchor &&
    offset.x === planned.offset.x &&
    offset.y === planned.offset.y + (n - 1) * pitch &&
    extent.height === planned.extent.height;
  const sized =
    planned.varies === 'width'
      ? extent.width <= planned.extent.width
      : extent.width === planned.extent.width;
  const filled =
    planned.varies === 'fill'
      ? shape.fill !== null && marks.includes(shape.fill)
      : shape.fill === planned.fill;
  return placed && sized && filled;
}
