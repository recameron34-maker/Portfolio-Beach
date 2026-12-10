/**
 * Writes one slide (decision 0031, D22): text boxes and rectangles at the offset and extent
 * given, in English Metric Units. A text box holds paragraphs of runs, each run a size from the
 * closed list, bold or not, in a colour or black; it wraps at its width inside fixed insets and
 * never sizes itself to its text. A rectangle holds a solid fill, no outline and no text. A
 * colour is a token of the deck's list. A shape's id is its place on its slide, from 2 (1 is the
 * slide itself), so a template that keeps its order keeps its ids; its name is the caller's and
 * is used once on a slide. A refusal names the slide and the shape and never repeats their text.
 */
import { XML_DECLARATION, isRecord, isWhole, oneLineProblem } from '@pb/xlsx/opc';
import { escapeAttribute, escapeText } from '@pb/xlsx/package';
import { DeckError, type DeckPosition } from './errors.js';
import type { Extent } from './input.js';
import { FIRST_SHAPE_ID, NAMESPACES, SHAPE_TREE_HEAD } from './parts.js';
import { TEXT_SIZES, isTextSize, textSizeOf } from './sizes.js';

/** The space a text box keeps around its text, written into every box so no program's default decides it. */
export const TEXT_INSET: Readonly<{ x: number; y: number }> = Object.freeze({
  x: 91_440,
  y: 45_720,
});

const ALIGNMENTS = new Map([
  ['left', 'l'],
  ['center', 'ctr'],
  ['right', 'r'],
]);
const ANCHORS = new Map([
  ['top', 't'],
  ['middle', 'ctr'],
  ['bottom', 'b'],
]);

/** What a slide is checked against and written with: the slide's size, the deck's font and colours. */
export interface SlideContext extends Extent {
  font: string;
  /** Token to `RRGGBB`, as checked. */
  colors: ReadonlyMap<string, string>;
}

interface Drawing extends SlideContext {
  /** The font, named for every script a run may hold. */
  fontXml: string;
}

export function refuse(message: string, at?: DeckPosition): never {
  throw new DeckError(message, 'invalid_input', at ? { at } : undefined);
}

export const shown = (value: unknown): string =>
  typeof value === 'string' ? `"${value.slice(0, 40)}"` : 'given';

/** One of a closed list of words, as the file spells it; the first of the list when absent. */
function choice(
  value: unknown,
  list: ReadonlyMap<string, string>,
  what: string,
  at: DeckPosition,
): string {
  const [first] = list.values();
  if (value === undefined) return first ?? '';
  const spelled = typeof value === 'string' ? list.get(value) : undefined;
  const names = [...list.keys()];
  return (
    spelled ?? refuse(`${what} other than ${names.slice(0, -1).join(', ')} or ${names.at(-1)}`, at)
  );
}

function colorXml(
  token: unknown,
  what: string,
  role: string,
  deck: Drawing,
  at: DeckPosition,
): string {
  const rgb = typeof token === 'string' ? deck.colors.get(token) : undefined;
  if (rgb === undefined) {
    const list = [...deck.colors.keys()].join(', ');
    refuse(
      `${what} has the ${role} ${shown(token)}, which is not one of the deck's colours (${list})`,
      at,
    );
  }
  return `<a:solidFill><a:srgbClr val="${rgb}"/></a:solidFill>`;
}

function runXml(run: unknown, what: string, deck: Drawing, at: DeckPosition): string {
  if (!isRecord(run)) return refuse(`${what} is not a run of text`, at);
  const { text, size, bold, color } = run;
  const problem = text === '' ? 'is empty' : oneLineProblem(text);
  if (problem !== null) refuse(`${what} ${problem}`, at);
  if (!isTextSize(size)) {
    refuse(`${what} has the size ${shown(size)}, which is not one of ${TEXT_SIZES.join(', ')}`, at);
  }
  if (bold !== undefined && typeof bold !== 'boolean') {
    refuse(`${what} has a bold that is neither true nor false`, at);
  }
  const fill = color === undefined ? '' : colorXml(color, what, 'colour', deck, at);
  return (
    `<a:r><a:rPr sz="${textSizeOf(size)}"${bold === true ? ' b="1"' : ''}>${fill}${deck.fontXml}</a:rPr>` +
    `<a:t>${escapeText(text as string)}</a:t></a:r>`
  );
}

function paragraphXml(paragraph: unknown, what: string, deck: Drawing, at: DeckPosition): string {
  if (!isRecord(paragraph) || !Array.isArray(paragraph.runs)) {
    return refuse(`${what} has no list of runs`, at);
  }
  const align = choice(paragraph.align, ALIGNMENTS, `${what} has an alignment`, at);
  const lower = `${what.charAt(0).toLowerCase()}${what.slice(1)}`;
  const runs = (paragraph.runs as unknown[]).map((run, i) =>
    runXml(run, `Run ${i + 1} of ${lower}`, deck, at),
  );
  return `<a:p><a:pPr algn="${align}"/>${runs.join('')}</a:p>`;
}

/** Where the shape is and how large, as the rectangle every shape of this package is. */
function frameXml(
  shape: Record<string, unknown>,
  what: string,
  deck: Drawing,
  at: DeckPosition,
): string {
  const offset = isRecord(shape.offset) ? shape.offset : {};
  const extent = isRecord(shape.extent) ? shape.extent : {};
  const { x, y } = offset;
  const { width, height } = extent;
  if (!isWhole(x, 0, deck.width) || !isWhole(y, 0, deck.height)) {
    return refuse(
      `${what} needs an offset on the slide: x and y, each a whole number of English Metric Units from 0`,
      at,
    );
  }
  if (!isWhole(width, 0, deck.width) || !isWhole(height, 0, deck.height)) {
    return refuse(
      `${what} needs an extent no larger than the slide: a width and a height, each a whole number of English Metric Units from 0`,
      at,
    );
  }
  if (x + width > deck.width) {
    refuse(`${what} ends ${x + width} across, past the slide's ${deck.width}`, at);
  }
  if (y + height > deck.height) {
    refuse(`${what} ends ${y + height} down, past the slide's ${deck.height}`, at);
  }
  return (
    `<a:xfrm><a:off x="${x}" y="${y}"/><a:ext cx="${width}" cy="${height}"/></a:xfrm>` +
    '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>'
  );
}

function shapeXml(
  shape: unknown,
  at: Required<DeckPosition>,
  names: Map<string, number>,
  deck: Drawing,
): string {
  const where = `shape ${at.shape + 1} of slide ${at.slide + 1}`;
  const what = `S${where.slice(1)}`;
  const kind = isRecord(shape) ? shape.kind : undefined;
  if (!isRecord(shape) || (kind !== 'textBox' && kind !== 'rectangle')) {
    return refuse(`${what} is neither a text box nor a rectangle`, at);
  }
  const { name } = shape;
  if (name === undefined || name === '') refuse(`${what} needs a name`, at);
  const problem = oneLineProblem(name);
  if (problem !== null) refuse(`${what} has a name that ${problem}`, at);
  const earlier = names.get(name as string);
  if (earlier !== undefined) {
    refuse(`${what} has the name of shape ${earlier + 1}; a name is used once on a slide`, at);
  }
  names.set(name as string, at.shape);
  const identity = `<p:cNvPr id="${FIRST_SHAPE_ID + at.shape}" name="${escapeAttribute(name as string)}"/>`;
  const frame = frameXml(shape, what, deck, at);
  if (kind === 'rectangle') {
    const fill = colorXml(shape.fill, what, 'fill', deck, at);
    return (
      `<p:sp><p:nvSpPr>${identity}<p:cNvSpPr/><p:nvPr/></p:nvSpPr>` +
      `<p:spPr>${frame}${fill}<a:ln><a:noFill/></a:ln></p:spPr></p:sp>`
    );
  }
  const { paragraphs } = shape;
  if (!Array.isArray(paragraphs) || paragraphs.length < 1) {
    return refuse(
      `${what} needs at least one paragraph; an empty one is a paragraph of no runs`,
      at,
    );
  }
  const anchor = choice(shape.anchor, ANCHORS, `${what} has an anchor`, at);
  const written = (paragraphs as unknown[]).map((paragraph, i) =>
    paragraphXml(paragraph, `Paragraph ${i + 1} of ${where}`, deck, at),
  );
  return (
    `<p:sp><p:nvSpPr>${identity}<p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr>` +
    `<p:spPr>${frame}<a:noFill/></p:spPr><p:txBody>` +
    `<a:bodyPr wrap="square" lIns="${TEXT_INSET.x}" tIns="${TEXT_INSET.y}" rIns="${TEXT_INSET.x}" bIns="${TEXT_INSET.y}" anchor="${anchor}">` +
    `<a:noAutofit/></a:bodyPr><a:lstStyle/>${written.join('')}</p:txBody></p:sp>`
  );
}

/** One slide part. Refuses, naming the slide and the shape, what the header of this file rules out. */
export function slideXml(slide: unknown, index: number, context: SlideContext): string {
  if (!isRecord(slide) || !Array.isArray(slide.shapes)) {
    return refuse(`Slide ${index + 1} has no list of shapes`, { slide: index });
  }
  const typeface = escapeAttribute(context.font);
  const deck: Drawing = {
    ...context,
    fontXml: `<a:latin typeface="${typeface}"/><a:ea typeface="${typeface}"/><a:cs typeface="${typeface}"/>`,
  };
  const names = new Map<string, number>();
  const shapes = (slide.shapes as unknown[]).map((shape, i) =>
    shapeXml(shape, { slide: index, shape: i }, names, deck),
  );
  return (
    `${XML_DECLARATION}<p:sld ${NAMESPACES}><p:cSld><p:spTree>${SHAPE_TREE_HEAD}${shapes.join('')}</p:spTree></p:cSld>` +
    '<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>'
  );
}
