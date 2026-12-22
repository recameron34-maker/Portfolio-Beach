import { WorkbookError } from '@pb/xlsx';
import { nodeInflateRaw } from '@pb/xlsx/node';
import { readZipDirectory } from '@pb/xlsx/package';
import type { XmlElement } from '@pb/xlsx/package';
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
} from '@pb/xlsx/opc';

/*
 * A file of Word, PowerPoint or Excel by what it holds and not by its name (SEC-10.3): each is a
 * zip whose own table of contents names the type of every part in it. The type of the main part is
 * what the file is, and a part of a macro is a macro whatever the file is called. Nothing in it is
 * ever run. The words of the first page or slide are read for the classifier and the search, as
 * the first page of a PDF is; a file that is read this way is kept as it came.
 */

export type OfficeKind = 'docx' | 'pptx' | 'xlsx';

/** What the parser of one file may use: far above any memo, far below what would slow a page. */
const LIMITS = {
  maxDepth: 128,
  maxNodes: 1_000_000,
  maxPartBytes: 16 * 1024 * 1024,
  maxTotalPartBytes: 32 * 1024 * 1024,
} as const;

const CONTENT_TYPES = '[Content_Types].xml';
const ROOT_RELATIONSHIPS = '_rels/.rels';
const OFFICE = 'application/vnd.openxmlformats-officedocument.';
/** The type of the main part of each file this app keeps. */
const MAIN: Readonly<Record<string, OfficeKind>> = {
  [`${OFFICE}wordprocessingml.document.main+xml`]: 'docx',
  [`${OFFICE}presentationml.presentation.main+xml`]: 'pptx',
  [`${OFFICE}spreadsheetml.sheet.main+xml`]: 'xlsx',
};
/** A workbook saved as binary is of a type that says macros may be in it, and most have none. */
const BINARY_SHEET = 'sheet.binary.macroenabled';

/** Whether a part holds a macro, or is a file of its own that may. */
const isMacro = (name: string, type: string): boolean =>
  name.endsWith('vbaproject.bin') ||
  type.includes('vbaproject') ||
  type.includes('macrosheet') ||
  (type.includes('macroenabled') && !type.includes(BINARY_SHEET));

/** What a zip is as a file of Office; `kind` is null for any other zip. */
export interface OfficeFile {
  kind: OfficeKind | null;
  macros: boolean;
}

/** Throws the zip reader's own error for a file that is damaged or locked. */
export async function officeFileOf(bytes: Uint8Array): Promise<OfficeFile> {
  const readPart = partReader(bytes, nodeInflateRaw, LIMITS, 'file');
  const types = await readPart(CONTENT_TYPES);
  if (types === null) return { kind: null, macros: false };
  const byEnding = new Map<string, string>();
  const byName = new Map<string, string>();
  for (const child of types.children) {
    if (!isElement(child)) continue;
    const type = (attribute(child, 'ContentType') ?? '').toLowerCase();
    const ending = attribute(child, 'Extension');
    const name = attribute(child, 'PartName');
    if (ending !== undefined) byEnding.set(ending.toLowerCase(), type);
    if (name !== undefined) byName.set(name.replace(/^\//, '').toLowerCase(), type);
  }
  const typeOf = (name: string): string =>
    byName.get(name) ?? byEnding.get(name.slice(name.lastIndexOf('.') + 1)) ?? '';
  const parts = [...readZipDirectory(bytes).keys()].map((name) => name.toLowerCase());
  const main = await mainPart(readPart);
  return {
    kind: (main === null ? undefined : MAIN[typeOf(main.toLowerCase())]) ?? null,
    macros:
      parts.some((name) => isMacro(name, typeOf(name))) ||
      // The main part of a file that may hold macros says so, even one with none in it.
      (main !== null && typeOf(main.toLowerCase()).includes('macroenabled')),
  };
}

/** What a file is as one of Office by what it holds, or null: another file, or one not to be opened. */
export async function officeByContent(bytes: Uint8Array): Promise<OfficeKind | null> {
  try {
    return (await officeFileOf(bytes)).kind;
  } catch (error) {
    if (error instanceof WorkbookError) return null;
    throw error;
  }
}

type ReadPart = (path: string) => Promise<XmlElement | null>;

/** The part a file opens with, as its relationships name it. */
async function mainPart(readPart: ReadPart): Promise<string | null> {
  const root = await readPart(ROOT_RELATIONSHIPS);
  const office =
    root === null
      ? undefined
      : readRelationships(root, ROOT_RELATIONSHIPS).find((r) => r.type.endsWith('/officeDocument'));
  return office === undefined ? null : resolvePartPath('', office.target);
}

/* ---- The words a file opens with ---- */

/** What the classifier and the search read of it: about the first page. */
const FIRST_WORDS = 4_000;
/** A deck often opens with a picture: the first slide that says something is looked for among these. */
const FIRST_SLIDES = 3;

/** The words of the first page of a Word file, or of the first slide that has any, one line each. */
export async function firstWordsOf(kind: OfficeKind, bytes: Uint8Array): Promise<string[]> {
  if (kind === 'xlsx') return [];
  try {
    const readPart = partReader(bytes, nodeInflateRaw, LIMITS, 'file');
    const main = await mainPart(readPart);
    const root = main === null ? null : await readPart(main);
    if (main === null || root === null) return [];
    if (kind === 'docx') return linesOf(root, true);
    for (const path of (await slidesOf(readPart, main, root)).slice(0, FIRST_SLIDES)) {
      const slide = await readPart(path);
      const lines = slide === null ? [] : linesOfSlide(slide);
      if (lines.length > 0) return lines;
    }
    return [];
  } catch (error) {
    // Its words are a help and no more: a file they cannot be read from is kept all the same.
    if (error instanceof WorkbookError) return [];
    throw error;
  }
}

/** The slides of a deck in the order they are shown. */
async function slidesOf(readPart: ReadPart, main: string, root: XmlElement): Promise<string[]> {
  const path = relationshipsPathOf(main);
  const related = await readPart(path);
  if (related === null) return [];
  const folder = main.slice(0, main.lastIndexOf('/') + 1);
  const targets = new Map(readRelationships(related, path).map((r) => [r.id, r.target]));
  const list = firstChild(root, 'sldIdLst');
  return (list === null ? [] : childElements(list, 'sldId')).flatMap((slide) => {
    // A slide has a number of its own (id) beside the relationship that names its part (r:id).
    const names = Object.entries(slide.attributes);
    const id = names.find(([name]) => name !== 'id' && localName(name) === 'id')?.[1];
    const target = id === undefined ? undefined : targets.get(id);
    return target === undefined ? [] : [resolvePartPath(folder, target)];
  });
}

/** A slide by its lines, its title first wherever it stands in the file. */
function linesOfSlide(slide: XmlElement): string[] {
  const titles: string[] = [];
  const others: string[] = [];
  const walk = (element: XmlElement): void => {
    for (const child of element.children) {
      if (!isElement(child)) continue;
      const name = localName(child.name);
      if (name === 'Fallback') continue;
      if (name === 'sp') (isTitle(child) ? titles : others).push(...linesOf(child, false));
      else if (name === 'graphicFrame') others.push(...linesOf(child, false));
      else walk(child);
    }
  };
  walk(slide);
  return within([...titles, ...others]);
}

function isTitle(shape: XmlElement): boolean {
  let place: XmlElement | null = shape;
  for (const name of ['nvSpPr', 'nvPr', 'ph']) place = place && firstChild(place, name);
  return place !== null && ['title', 'ctrTitle'].includes(attribute(place, 'type') ?? '');
}

/** How a setting of a paragraph says that it does not hold there, though the style has it. */
const OFF: ReadonlySet<string> = new Set(['0', 'false', 'off']);

/** Thrown inside linesOf where the first page ends. */
class PageEnds extends Error {}

/**
 * The text of every paragraph, one line each. With `firstPage` it stops where the page ends: at a
 * break somebody put in, or where Word itself last broke the page. What a tracked change took out
 * is no text of the file, and a picture's second copy for older programs is read once.
 */
function linesOf(root: XmlElement, firstPage: boolean): string[] {
  const lines: string[] = [];
  let line = '';
  let length = 0;
  const end = (): void => {
    const text = line.replace(/\s+/g, ' ').trim();
    line = '';
    if (text === '') return;
    lines.push(text);
    length += text.length;
    if (length > FIRST_WORDS) throw new PageEnds();
  };
  const pageEnds = (): void => {
    if (!firstPage) return;
    end();
    // A break before the first word is a page nobody wrote on.
    if (lines.length > 0) throw new PageEnds();
  };
  const walk = (element: XmlElement): void => {
    for (const child of element.children) {
      if (!isElement(child)) continue;
      const name = localName(child.name);
      switch (name) {
        case 't':
          line += textOf(child);
          break;
        case 'tab':
          line += ' ';
          break;
        case 'noBreakHyphen':
          line += '-';
          break;
        case 'cr':
          end();
          break;
        case 'br':
          if (attribute(child, 'type') === 'page') pageEnds();
          else end();
          break;
        case 'lastRenderedPageBreak':
          pageEnds();
          break;
        case 'pageBreakBefore':
          if (!OFF.has(attribute(child, 'val') ?? '')) pageEnds();
          break;
        case 'Fallback':
        case 'moveFrom':
          break;
        case 'p': {
          end();
          walk(child);
          end();
          // The last paragraph of a section carries the section's own settings.
          const settings = firstChild(child, 'pPr');
          if (settings !== null && firstChild(settings, 'sectPr') !== null) pageEnds();
          break;
        }
        default:
          walk(child);
      }
    }
  };
  try {
    walk(root);
    end();
  } catch (stopped) {
    if (!(stopped instanceof PageEnds)) throw stopped;
  }
  return within(lines);
}

/** The lines that fit in what is read of a file, the last of them cut. */
function within(lines: readonly string[]): string[] {
  const out: string[] = [];
  let left = FIRST_WORDS;
  for (const line of lines) {
    if (left <= 0) break;
    out.push(line.slice(0, left));
    left -= line.length;
  }
  return out;
}
