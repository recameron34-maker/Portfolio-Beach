/**
 * `readPdf`: opens the file (see `xref.ts`), reads the document information dictionary, walks the
 * page tree (ISO 32000-1 section 7.7.3) with its inherited attributes (Resources, MediaBox,
 * CropBox, Rotate), interprets every page's content streams (see `content.ts`) and groups the runs into
 * lines (see `layout.ts`). Positions are page coordinates with the media box's lower-left corner
 * at (0, 0) and y up, before any /Rotate is applied; the rotation is reported on the page. A page
 * most of whose text runs up, down or upside down (a wide page printed on a tall sheet) is given
 * turned upright, as it is read, whatever its /Rotate says. Text outside the crop box is left out:
 * a page that was cut down keeps what was cut off, and nobody who looks at it sees that.
 */
import { textString } from './bytes.js';
import {
  apply,
  interpretContent,
  multiply,
  translation,
  turnedBack,
  type OperatorBudget,
  type TextRun,
} from './content.js';
import { PdfError } from './errors.js';
import type { Inflate } from './filters.js';
import type { LoadedFont } from './fonts.js';
import { buildLines, isRecognized, lettersOf, type TextLine } from './layout.js';
import { READ_LIMITS, resolveLimits, type ReadLimits } from './limits.js';
import {
  isArray,
  isDict,
  isName,
  isNumber,
  isStream,
  isString,
  type PdfDict,
  type PdfObject,
} from './objects.js';
import { PdfFile } from './xref.js';

export type { TextRun as PdfRun } from './content.js';
export type { TextLine as PdfLine } from './layout.js';
export { READ_LIMITS, type ReadLimits };

export interface PdfInfo {
  title?: string;
  author?: string;
  subject?: string;
  keywords?: string;
  creator?: string;
  producer?: string;
  /** The date text as stored (`D:20260101120000Z`), never parsed. */
  creationDate?: string;
  modDate?: string;
}

export interface PdfPage {
  /** 1-based. */
  number: number;
  /** The media box size in points, before rotation; its sides change places on a page given turned. */
  width: number;
  height: number;
  /**
   * How far a viewer turns the page as it is given here, clockwise: its /Rotate, normalized to 0,
   * 90, 180 or 270, less the turn that set its text upright.
   */
  rotate: number;
  /** Every string a viewer shows, in drawing order, positioned in page units (y up). */
  runs: TextRun[];
  /** Runs grouped by baseline, top to bottom, each left to right. */
  lines: TextLine[];
  /** Present when the page is a picture and its text what a machine recognized in it: a digit may be wrong. */
  recognized?: true;
  /** The lines joined by newlines. */
  text: string;
}

export interface PdfDocument {
  /** From the header, raised by the catalog's /Version when that is later. */
  version: string;
  pageCount: number;
  info: PdfInfo;
  pages: PdfPage[];
  /** True when the cross-reference data was damaged and the file was indexed by a linear scan. */
  reconstructed: boolean;
}

export interface ReadPdfOptions {
  /** The inflater for FlateDecode streams: `nodeInflate` from `@pb/pdf/node`, or a DecompressionStream wrapper in a browser. */
  inflate: Inflate;
  limits?: Partial<ReadLimits>;
}

const LETTER_WIDTH = 612;
const LETTER_HEIGHT = 792;

/** Left, bottom, right and top. */
type Box = [number, number, number, number];

interface Inherited {
  resources: PdfDict | null;
  mediaBox: Box | null;
  cropBox: Box | null;
  rotate: number | null;
}

interface PageSource {
  dict: PdfDict;
  inherited: Inherited;
}

async function readInfo(file: PdfFile): Promise<PdfInfo> {
  const dict = await file.resolve(file.trailer.map.get('Info') ?? null);
  const info: PdfInfo = {};
  if (!isDict(dict)) return info;
  const text = async (key: string): Promise<string | undefined> => {
    const value = await file.get(dict, key);
    return isString(value) ? textString(value.bytes, `The document ${key}`) : undefined;
  };
  const keys: [keyof PdfInfo, string][] = [
    ['title', 'Title'],
    ['author', 'Author'],
    ['subject', 'Subject'],
    ['keywords', 'Keywords'],
    ['creator', 'Creator'],
    ['producer', 'Producer'],
    ['creationDate', 'CreationDate'],
    ['modDate', 'ModDate'],
  ];
  for (const [field, key] of keys) {
    const value = await text(key);
    if (value !== undefined) info[field] = value;
  }
  return info;
}

async function boxOf(file: PdfFile, object: PdfObject): Promise<Box | null> {
  if (!isArray(object) || object.items.length !== 4) return null;
  const values: number[] = [];
  for (const item of object.items) {
    const value = await file.resolve(item);
    if (!isNumber(value) || !Number.isFinite(value)) return null;
    values.push(value);
  }
  const [x1, y1, x2, y2] = values as Box;
  if (x1 === x2 || y1 === y2) return null;
  return [Math.min(x1, x2), Math.min(y1, y2), Math.max(x1, x2), Math.max(y1, y2)];
}

async function inheritedOf(file: PdfFile, dict: PdfDict, parent: Inherited): Promise<Inherited> {
  const resources = await file.get(dict, 'Resources');
  const mediaBox = await boxOf(file, await file.get(dict, 'MediaBox'));
  const cropBox = await boxOf(file, await file.get(dict, 'CropBox'));
  const rotateObject = await file.get(dict, 'Rotate');
  const rotate = isNumber(rotateObject) ? rotateObject : null;
  return {
    resources: isDict(resources) ? resources : parent.resources,
    mediaBox: mediaBox ?? parent.mediaBox,
    cropBox: cropBox ?? parent.cropBox,
    rotate: rotate ?? parent.rotate,
  };
}

/** Walks the page tree depth first, collecting the leaves in order, within the page and depth limits. */
async function collectPages(file: PdfFile, limits: ReadLimits): Promise<PageSource[]> {
  const catalog = await file.resolve(file.trailer.map.get('Root') ?? null);
  if (!isDict(catalog)) throw new PdfError('The document catalog is not a dictionary', 'corrupt');
  const rootObject = catalog.map.get('Pages') ?? null;
  const root = await file.resolve(rootObject);
  if (!isDict(root)) throw new PdfError('The document has no page tree', 'corrupt');
  const pages: PageSource[] = [];
  const visited = new Set<PdfDict>();
  const visit = async (dict: PdfDict, parent: Inherited, depth: number): Promise<void> => {
    if (depth > limits.maxDepth) {
      throw new PdfError(
        `The page tree is deeper than the ${limits.maxDepth} levels the reader accepts`,
        'too_large',
      );
    }
    if (visited.has(dict)) return;
    visited.add(dict);
    const inherited = await inheritedOf(file, dict, parent);
    const type = await file.get(dict, 'Type');
    const kids = await file.get(dict, 'Kids');
    const isPages = isName(type, 'Pages') || (isArray(kids) && !isName(type, 'Page'));
    if (isPages) {
      if (!isArray(kids)) return;
      for (const kid of kids.items) {
        const child = await file.resolve(kid);
        if (isDict(child)) await visit(child, inherited, depth + 1);
      }
      return;
    }
    pages.push({ dict, inherited });
    if (pages.length > limits.maxPages) {
      throw new PdfError(
        `The document has more than the ${limits.maxPages} pages the reader accepts`,
        'too_large',
      );
    }
  };
  await visit(root, { resources: null, mediaBox: null, cropBox: null, rotate: null }, 1);
  return pages;
}

async function contentOf(file: PdfFile, dict: PdfDict): Promise<Uint8Array> {
  const contents = await file.get(dict, 'Contents');
  const streams: Uint8Array[] = [];
  if (isStream(contents)) streams.push(await file.streamData(contents));
  else if (isArray(contents)) {
    for (const item of contents.items) {
      const stream = await file.resolve(item);
      if (isStream(stream)) streams.push(await file.streamData(stream));
    }
  }
  // Streams of one page are joined with a newline: a token may not straddle two of them.
  let length = 0;
  for (const stream of streams) length += stream.length + 1;
  const out = new Uint8Array(length);
  let offset = 0;
  for (const stream of streams) {
    out.set(stream, offset);
    offset += stream.length;
    out[offset] = 0x0a;
    offset += 1;
  }
  return out;
}

function normalizeRotate(rotate: number | null): number {
  if (rotate === null || !Number.isFinite(rotate)) return 0;
  const quarter = Math.round(rotate / 90) * 90;
  return ((quarter % 360) + 360) % 360;
}

async function versionOf(file: PdfFile): Promise<string> {
  const catalog = await file.resolve(file.trailer.map.get('Root') ?? null);
  const version = isDict(catalog) ? await file.get(catalog, 'Version') : null;
  if (
    isName(version) &&
    /^\d+\.\d+$/.test(version.name) &&
    Number(version.name) > Number(file.headerVersion)
  ) {
    return version.name;
  }
  return file.headerVersion;
}

/** What a viewer shows of a sheet: its crop box as far as the sheet goes, or all of it. */
function shownOf(sheet: Box, crop: Box | null): Box {
  if (crop === null) return sheet;
  const shown: Box = [
    Math.max(sheet[0], crop[0]),
    Math.max(sheet[1], crop[1]),
    Math.min(sheet[2], crop[2]),
    Math.min(sheet[3], crop[3]),
  ];
  return shown[0] < shown[2] && shown[1] < shown[3] ? shown : sheet;
}

/** How far letters rise over their baseline, in font sizes. */
const RISE = 0.7;

/** Whether any of a run stands in a box. */
function isIn([left, bottom, right, top]: Box, run: TextRun): boolean {
  const matrix = multiply(turnedBack(360 - (run.turn ?? 0)), translation(run.x, run.y));
  const corners = [0, run.width].flatMap((along) =>
    [0, run.size * RISE].map((up) => apply(matrix, along, up)),
  );
  return (
    corners.some(({ x }) => x > left) &&
    corners.some(({ x }) => x < right) &&
    corners.some(({ y }) => y > bottom) &&
    corners.some(({ y }) => y < top)
  );
}

type Sheet = Pick<PdfPage, 'width' | 'height' | 'rotate' | 'runs'>;

/** The page turned so that most of its text reads left to right. */
function upright(sheet: Sheet): Sheet {
  const turn = wayOf(sheet.runs);
  if (turn === 0) return sheet;
  const { width, height } = sheet;
  // Turned about its corner, the page lands beside its place: this moves it back.
  const back = {
    90: translation(0, width),
    180: translation(width, height),
    270: translation(height, 0),
  }[turn];
  const matrix = multiply(turnedBack(turn), back);
  const isSideways = turn !== 180;
  return {
    width: isSideways ? height : width,
    height: isSideways ? width : height,
    rotate: (sheet.rotate - turn + 360) % 360,
    runs: sheet.runs.map(({ turn: own = 0, ...run }) => {
      const left = (own - turn + 360) % 360;
      return { ...run, ...apply(matrix, run.x, run.y), ...(left === 0 ? {} : { turn: left }) };
    }),
  };
}

const WAYS = [0, 90, 180, 270] as const;

/** The quarter that most of a page's letters are turned by. */
function wayOf(runs: readonly TextRun[]): (typeof WAYS)[number] {
  const letters = (way: number): number => lettersOf(runs.filter(({ turn = 0 }) => turn === way));
  return WAYS.reduce((most, way) => (letters(way) > letters(most) ? way : most));
}

/**
 * Reads a PDF into positioned text runs, lines and text per page. Refuses, with a `PdfError`,
 * anything that is not a PDF, needs a password to open, uses a filter or construct the reader does not
 * handle, is damaged beyond the fallback scan, or passes a read limit.
 */
export async function readPdf(bytes: Uint8Array, options: ReadPdfOptions): Promise<PdfDocument> {
  if (!(bytes instanceof Uint8Array)) {
    throw new PdfError('readPdf needs the file as a Uint8Array', 'invalid_input');
  }
  const limits = resolveLimits(options.limits);
  const file = await PdfFile.open(bytes, options.inflate, limits);
  const version = await versionOf(file);
  const info = await readInfo(file);
  const sources = await collectPages(file, limits);
  const budget: OperatorBudget = { used: 0, max: limits.maxOperators };
  const fontCache = new Map<PdfDict, LoadedFont>();
  const pages: PdfPage[] = [];
  for (const [index, source] of sources.entries()) {
    const box: Box = source.inherited.mediaBox ?? [0, 0, LETTER_WIDTH, LETTER_HEIGHT];
    const width = box[2] - box[0];
    const height = box[3] - box[1];
    const data = await contentOf(file, source.dict);
    const drawn = await interpretContent(data, {
      file,
      ctm: translation(-box[0], -box[1]),
      resources: source.inherited.resources,
      budget,
      fontCache,
    });
    const shown = shownOf(box, source.inherited.cropBox);
    const seen: Box = [shown[0] - box[0], shown[1] - box[1], shown[2] - box[0], shown[3] - box[1]];
    const runs = drawn.filter((run) => isIn(seen, run));
    const rotate = normalizeRotate(source.inherited.rotate);
    const sheet = upright({ width, height, rotate, runs });
    const lines = buildLines(sheet.runs);
    pages.push({
      number: index + 1,
      ...sheet,
      lines,
      ...(isRecognized(sheet.runs) ? { recognized: true } : {}),
      text: lines.map((line) => line.text).join('\n'),
    });
  }
  return { version, pageCount: pages.length, info, pages, reconstructed: file.reconstructed };
}
