/**
 * Reads the layout of a deck back from its bytes (decision 0031, D8 and D22): the slide size, the
 * font the theme names, and the slides in the order the presentation lists them, each shape with
 * its id, its name, its offset and extent and its text. It reads what the file holds: a measure
 * is the whole number of English Metric Units the file stores, a size outside the closed list is
 * no size, a fill that is not a stated colour is no fill, and a shape that states no frame (a
 * placeholder, which takes its own from the layout) has none. A shape that is neither a text box
 * nor a rectangle is `other`, with its id and frame. What it would misread (a group of shapes,
 * whose offsets are the group's own; a choice of alternative content) it refuses.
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
import { DeckError } from './errors.js';
import type { Extent, Offset, ParagraphAlignment, TextAnchor } from './input.js';
import { textSizeNamed, type TextSizeName } from './sizes.js';

export interface LayoutRun {
  /** The run's text; a line break inside a paragraph is a run of `\n`. */
  text: string;
  /** The size of the closed list the run has, or null when it is none of them. */
  size: TextSizeName | null;
  bold: boolean;
  /** The colour the run states, as `RRGGBB`, or null when it states none. */
  color: string | null;
}

export interface LayoutParagraph {
  /** `other` is justified or distributed, which the writer never writes. */
  align: ParagraphAlignment | 'other';
  /** The runs' text joined. */
  text: string;
  runs: LayoutRun[];
}

export interface LayoutShape {
  /** The shape's id in the file, unique on its slide. */
  id: number;
  name: string;
  kind: 'textBox' | 'rectangle' | 'other';
  /** Null when the shape states none. */
  offset: Offset | null;
  extent: Extent | null;
  /** The colour of a solid fill, as `RRGGBB`, or null when the shape states none. */
  fill: string | null;
  /** Where the text sits in the shape's height; null when the shape holds no text body. */
  anchor: TextAnchor | 'other' | null;
  /** The paragraphs' text, one per line. */
  text: string;
  paragraphs: LayoutParagraph[];
}

export interface LayoutSlide {
  /** In drawing order. */
  shapes: LayoutShape[];
}

export interface DeckLayout {
  /** The one size of every slide, or null when the file states none. */
  size: Extent | null;
  /** The font the theme names for body text, or null when the deck has no theme. */
  font: string | null;
  /** In the order the presentation lists them. */
  slides: LayoutSlide[];
}

export type ReadDeckLimits = PartLimits;

/** The defaults; a caller passes its own from configuration (rule 9). */
export const READ_LIMITS: Readonly<ReadDeckLimits> = Object.freeze({
  maxDepth: 64,
  maxNodes: 1_000_000,
  maxPartBytes: 16 * 1024 * 1024,
  maxTotalPartBytes: 64 * 1024 * 1024,
});

export interface ReadDeckOptions extends Partial<ReadDeckLimits> {
  /** The inflater for deflated entries: `nodeInflateRaw` from `@pb/xlsx/node`, or a DecompressionStream wrapper in a browser. */
  inflateRaw: InflateRaw;
}

const DEFAULT_PRESENTATION_PATH = 'ppt/presentation.xml';
/** What a shape tree holds that has an id and a frame of its own. */
const SHAPES = new Set(['sp', 'pic', 'cxnSp', 'graphicFrame']);
/** What holds shapes of its own, which reading past would lose or misplace. */
const CONTAINERS = new Set(['grpSp', 'AlternateContent']);
const ALIGNMENTS = new Map<string, ParagraphAlignment>([
  ['l', 'left'],
  ['ctr', 'center'],
  ['r', 'right'],
]);
const ANCHORS = new Map<string, TextAnchor>([
  ['t', 'top'],
  ['ctr', 'middle'],
  ['b', 'bottom'],
]);

const step = (from: XmlElement | null | undefined, ...names: string[]): XmlElement | null =>
  names.reduce<XmlElement | null>((at, name) => at && firstChild(at, name), from ?? null);

const stated = (element: XmlElement | null, name: string): string | undefined =>
  element ? attribute(element, name) : undefined;

const on = (value: string | undefined): boolean => value === '1' || value === 'true';

/** A whole number of English Metric Units an attribute holds; a measure with a unit is refused, never converted. */
function measureOf(element: XmlElement, name: string): number {
  const raw = attribute(element, name);
  if (raw === undefined) throw new DeckError(`${element.name} holds no ${name}`, 'malformed');
  if (!/^-?[0-9]{1,15}$/.test(raw)) {
    throw new DeckError(
      `${element.name} holds ${name}="${raw.slice(0, 40)}" where a whole number of English Metric Units is expected`,
      'malformed',
    );
  }
  return Number.parseInt(raw, 10);
}

/** The colour of the solid fill an element holds, when it states one as red, green and blue. */
function rgbOf(parent: XmlElement | null): string | null {
  const value = stated(step(parent, 'solidFill', 'srgbClr'), 'val');
  return value !== undefined && /^[0-9A-Fa-f]{6}$/.test(value) ? value.toUpperCase() : null;
}

/** A run or a field: both hold properties and text. */
function readRun(run: XmlElement): LayoutRun {
  const properties = firstChild(run, 'rPr');
  const size = stated(properties, 'sz');
  const text = firstChild(run, 't');
  return {
    text: text ? textOf(text) : '',
    size:
      size !== undefined && /^[0-9]{1,6}$/.test(size)
        ? textSizeNamed(Number.parseInt(size, 10))
        : null,
    bold: on(stated(properties, 'b')),
    color: rgbOf(properties),
  };
}

function readParagraph(p: XmlElement): LayoutParagraph {
  const runs: LayoutRun[] = [];
  for (const child of p.children) {
    if (!isElement(child)) continue;
    const name = localName(child.name);
    if (name === 'r' || name === 'fld') runs.push(readRun(child));
    else if (name === 'br') runs.push({ text: '\n', size: null, bold: false, color: null });
  }
  const align = stated(firstChild(p, 'pPr'), 'algn');
  return {
    align: align === undefined ? 'left' : (ALIGNMENTS.get(align) ?? 'other'),
    text: runs.map((run) => run.text).join(''),
    runs,
  };
}

function readShape(shape: XmlElement, slide: number): LayoutShape {
  const tag = localName(shape.name);
  const nonVisual = shape.children.find(
    (child): child is XmlElement => isElement(child) && /^nv\w+Pr$/.test(localName(child.name)),
  );
  const identity = step(nonVisual, 'cNvPr');
  const id = stated(identity, 'id');
  if (id === undefined || !/^[0-9]{1,10}$/.test(id)) {
    throw new DeckError(`A ${shape.name} of slide ${slide} has no whole id`, 'malformed');
  }
  const properties = firstChild(shape, 'spPr');
  // A graphic frame (a table, a chart) states its frame beside its properties, not inside them.
  const frame = tag === 'graphicFrame' ? firstChild(shape, 'xfrm') : step(properties, 'xfrm');
  const offset = step(frame, 'off');
  const extent = step(frame, 'ext');
  const body = firstChild(shape, 'txBody');
  const paragraphs = body ? childElements(body, 'p').map(readParagraph) : [];
  const anchor = stated(step(body, 'bodyPr'), 'anchor');
  const textBox = tag === 'sp' && on(stated(step(nonVisual, 'cNvSpPr'), 'txBox'));
  const rectangle = tag === 'sp' && stated(step(properties, 'prstGeom'), 'prst') === 'rect';
  return {
    id: Number.parseInt(id, 10),
    name: stated(identity, 'name') ?? '',
    kind: textBox ? 'textBox' : rectangle ? 'rectangle' : 'other',
    offset: offset ? { x: measureOf(offset, 'x'), y: measureOf(offset, 'y') } : null,
    extent: extent ? { width: measureOf(extent, 'cx'), height: measureOf(extent, 'cy') } : null,
    fill: rgbOf(properties),
    anchor: !body ? null : anchor === undefined ? 'top' : (ANCHORS.get(anchor) ?? 'other'),
    text: paragraphs.map((paragraph) => paragraph.text).join('\n'),
    paragraphs,
  };
}

function readSlide(root: XmlElement, path: string, slide: number): LayoutSlide {
  if (localName(root.name) !== 'sld')
    throw new DeckError(`${path} is not a slide part`, 'malformed');
  const tree = step(root, 'cSld', 'spTree');
  if (!tree) throw new DeckError(`${path} has no shape tree`, 'malformed');
  const shapes: LayoutShape[] = [];
  for (const child of tree.children) {
    if (!isElement(child)) continue;
    const name = localName(child.name);
    if (SHAPES.has(name)) shapes.push(readShape(child, slide));
    else if (CONTAINERS.has(name)) {
      throw new DeckError(
        `Slide ${slide} holds a ${child.name}, whose shapes the reader would misplace`,
        'unsupported',
      );
    }
  }
  return { shapes };
}

/** A slide in the presentation's list has an id of its own; its relationship id is the one with a prefix. */
function relationshipIdOf(element: XmlElement): string | undefined {
  const found = Object.entries(element.attributes).find(
    ([key]) => key.includes(':') && localName(key) === 'id',
  );
  return found?.[1];
}

async function read(bytes: Uint8Array, options: ReadDeckOptions): Promise<DeckLayout> {
  const readPart = partReader(
    bytes,
    options.inflateRaw,
    {
      maxDepth: options.maxDepth ?? READ_LIMITS.maxDepth,
      maxNodes: options.maxNodes ?? READ_LIMITS.maxNodes,
      maxPartBytes: options.maxPartBytes ?? READ_LIMITS.maxPartBytes,
      maxTotalPartBytes: options.maxTotalPartBytes ?? READ_LIMITS.maxTotalPartBytes,
    },
    'deck',
  );
  const relationshipsOf = async (path: string) => {
    const root = await readPart(path);
    return root ? readRelationships(root, path) : [];
  };
  const office = (await relationshipsOf('_rels/.rels')).find((r) =>
    r.type.endsWith('/officeDocument'),
  );
  const path = office ? resolvePartPath('', office.target) : DEFAULT_PRESENTATION_PATH;
  const main = await readPart(path);
  if (!main) {
    throw new DeckError(
      `The file has no presentation part (${path}), so it is not a PowerPoint deck`,
      'missing_part',
    );
  }
  if (localName(main.name) !== 'presentation') {
    throw new DeckError(`${path} is not a presentation part`, 'malformed');
  }
  const baseDir = path.slice(0, path.lastIndexOf('/') + 1);
  const related = await relationshipsOf(relationshipsPathOf(path));
  const stage = firstChild(main, 'sldSz');
  const size = stage ? { width: measureOf(stage, 'cx'), height: measureOf(stage, 'cy') } : null;

  const themed = related.find((r) => r.type.endsWith('/theme'));
  const themePath = themed ? resolvePartPath(baseDir, themed.target) : null;
  const theme = themePath === null ? null : await readPart(themePath);
  if (theme && localName(theme.name) !== 'theme') {
    throw new DeckError(`${themePath} is not a theme part`, 'malformed');
  }
  const body = step(theme, 'themeElements', 'fontScheme', 'minorFont', 'latin');

  const slides: LayoutSlide[] = [];
  for (const listed of childElements(step(main, 'sldIdLst') ?? main, 'sldId')) {
    const number = slides.length + 1;
    const relationshipId = relationshipIdOf(listed);
    const relationship = related.find((r) => r.id === relationshipId);
    if (!relationship) {
      throw new DeckError(
        `The presentation lists slide ${number} under no relationship it defines`,
        'malformed',
      );
    }
    const slidePath = resolvePartPath(baseDir, relationship.target);
    const root = await readPart(slidePath);
    if (!root) {
      throw new DeckError(
        `The file has no part ${slidePath}, which the presentation lists as slide ${number}`,
        'missing_part',
      );
    }
    slides.push(readSlide(root, slidePath, number));
  }
  return { size, font: stated(body, 'typeface') ?? null, slides };
}

/**
 * Reads the layout of a .pptx. Refuses, with a `DeckError`, anything that is not a zip, is
 * encrypted, lacks a presentation part or a slide it lists, passes a read limit, or holds what
 * the reader would misread.
 */
export async function readDeckLayout(
  bytes: Uint8Array,
  options: ReadDeckOptions,
): Promise<DeckLayout> {
  try {
    return await read(bytes, options);
  } catch (error) {
    // The zip and XML layer speaks of a workbook where the file is not one at all; say deck.
    if (!(error instanceof WorkbookError)) throw error;
    let message = error.message;
    if (error.code === 'not_zip') message = 'The file is not a zip archive, so not a .pptx deck';
    if (error.code === 'encrypted') {
      message =
        'The file is encrypted or an old binary PowerPoint file; save it as an unencrypted .pptx';
    }
    throw new DeckError(message, error.code, { cause: error });
  }
}
