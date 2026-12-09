/**
 * Writes a PowerPoint deck (decision 0031, D22): slides of one size, each written by
 * `slideXml`, in a package that holds the parts PowerPoint needs (the presentation with its
 * properties, a theme, one master, one blank layout, the slides) and no document properties, so
 * no timestamp, author or application name. The colours a shape or a run may name are the
 * caller's list: the package holds none of its own. No native chart, image, notes page or
 * animation is written. Output is deterministic: the same input gives the same bytes.
 */
import {
  XML_DECLARATION,
  contentTypesXml,
  isRecord,
  isWhole,
  oneLineProblem,
  relationshipsXml,
} from '@pb/xlsx/opc';
import { encodeUtf8, writeZip, type ZipWriteEntry } from '@pb/xlsx/package';
import type { DeckInput, Extent } from './input.js';
import {
  MASTER_ID,
  NAMESPACES,
  PRESENTATION_PROPERTIES_XML,
  SLIDE_LAYOUT_XML,
  SLIDE_MASTER_XML,
  themeXml,
} from './parts.js';
import { refuse, shown, slideXml } from './shapes.js';

export const EMU_PER_INCH = 914_400;
export const EMU_PER_POINT = 12_700;
/** The standard's limits on a slide's side: 1 to 56 inches. */
export const MIN_SLIDE_SIDE = 914_400;
export const MAX_SLIDE_SIDE = 51_206_400;
export const MAX_FONT_NAME_LENGTH = 31;

/** The schema asks every deck for a notes size; this is the upright page a deck is given by default. */
const NOTES_SIZE = '<p:notesSz cx="6858000" cy="9144000"/>';
/** Slide ids run from 256 and are unique in the deck. */
const FIRST_SLIDE_ID = 256;
/** In the presentation's relationships the master, the properties and the theme come first. */
const FIRST_SLIDE_RELATIONSHIP = 4;
const CONTENT_TYPE_PREFIX = 'application/vnd.openxmlformats-officedocument';
const RGB = /^[0-9A-F]{6}$/;

function checkedSize(size: unknown): Extent {
  if (!isRecord(size)) return refuse('A deck needs a slide size: a width and a height');
  const { width, height } = size;
  for (const [name, side] of [
    ['width', width],
    ['height', height],
  ] as const) {
    if (!isWhole(side, MIN_SLIDE_SIDE, MAX_SLIDE_SIDE)) {
      refuse(
        `The slide ${name} must be a whole number of English Metric Units from ${MIN_SLIDE_SIDE} to ${MAX_SLIDE_SIDE}`,
      );
    }
  }
  return { width: width as number, height: height as number };
}

function checkedFont(font: unknown): string {
  if (typeof font !== 'string' || font.length < 1 || font.length > MAX_FONT_NAME_LENGTH) {
    return refuse(`The font must be a name of 1 to ${MAX_FONT_NAME_LENGTH} characters`);
  }
  const problem = oneLineProblem(font);
  if (problem !== null) refuse(`The font name ${problem}`);
  return font;
}

function checkedColors(colors: unknown): Map<string, string> {
  if (!isRecord(colors)) {
    return refuse('A deck needs its colours: a token for each, and its six hexadecimal digits');
  }
  const checked = new Map<string, string>();
  for (const [name, rgb] of Object.entries(colors)) {
    if (name.length === 0) refuse('A colour of the deck has no token to be named by');
    if (typeof rgb !== 'string' || !RGB.test(rgb)) {
      refuse(
        `The colour ${shown(name)} must be six hexadecimal digits in capitals, as the file stores a colour (1F2A37)`,
      );
    }
    checked.set(name, rgb);
  }
  return checked;
}

function presentationXml(size: Extent, slideCount: number): string {
  const slides = Array.from(
    { length: slideCount },
    (_, i) => `<p:sldId id="${FIRST_SLIDE_ID + i}" r:id="rId${FIRST_SLIDE_RELATIONSHIP + i}"/>`,
  );
  return (
    `${XML_DECLARATION}<p:presentation ${NAMESPACES}>` +
    `<p:sldMasterIdLst><p:sldMasterId id="${MASTER_ID}" r:id="rId1"/></p:sldMasterIdLst>` +
    `<p:sldIdLst>${slides.join('')}</p:sldIdLst>` +
    `<p:sldSz cx="${size.width}" cy="${size.height}"/>${NOTES_SIZE}</p:presentation>`
  );
}

/**
 * Writes the deck as a .pptx. Refuses, with a `DeckError` of code `invalid_input` that names the
 * slide and the shape, anything outside what the header of this file lists.
 */
export function writeDeck(input: DeckInput): Uint8Array {
  // The input is checked as it is found, not as it is typed: a template arrives from configuration.
  const given: unknown = input;
  if (!isRecord(given)) {
    return refuse('A deck needs a slide size, a font, its colours and its slides');
  }
  const size = checkedSize(given.size);
  const font = checkedFont(given.font);
  const colors = checkedColors(given.colors);
  const { slides } = given;
  if (!Array.isArray(slides) || slides.length < 1) refuse('A deck needs at least one slide');
  const context = { ...size, font, colors };
  const written = (slides as unknown[]).map((slide, i) => slideXml(slide, i, context));

  const type = (kind: string): string => `${CONTENT_TYPE_PREFIX}.${kind}+xml`;
  const numbered = written.map((_, i) => `slides/slide${i + 1}.xml`);
  const entry = (name: string, xml: string): ZipWriteEntry => ({ name, data: encodeUtf8(xml) });
  return writeZip([
    entry(
      '[Content_Types].xml',
      contentTypesXml([
        ['/ppt/presentation.xml', type('presentationml.presentation.main')],
        ['/ppt/presProps.xml', type('presentationml.presProps')],
        ['/ppt/theme/theme1.xml', type('theme')],
        ['/ppt/slideMasters/slideMaster1.xml', type('presentationml.slideMaster')],
        ['/ppt/slideLayouts/slideLayout1.xml', type('presentationml.slideLayout')],
        ...numbered.map((path) => [`/ppt/${path}`, type('presentationml.slide')] as const),
      ]),
    ),
    entry('_rels/.rels', relationshipsXml([['officeDocument', 'ppt/presentation.xml']])),
    entry('ppt/presentation.xml', presentationXml(size, written.length)),
    entry(
      'ppt/_rels/presentation.xml.rels',
      relationshipsXml([
        ['slideMaster', 'slideMasters/slideMaster1.xml'],
        ['presProps', 'presProps.xml'],
        ['theme', 'theme/theme1.xml'],
        ...numbered.map((path) => ['slide', path] as const),
      ]),
    ),
    entry('ppt/presProps.xml', PRESENTATION_PROPERTIES_XML),
    entry('ppt/theme/theme1.xml', themeXml(font)),
    entry('ppt/slideMasters/slideMaster1.xml', SLIDE_MASTER_XML),
    entry(
      'ppt/slideMasters/_rels/slideMaster1.xml.rels',
      relationshipsXml([
        ['slideLayout', '../slideLayouts/slideLayout1.xml'],
        ['theme', '../theme/theme1.xml'],
      ]),
    ),
    entry('ppt/slideLayouts/slideLayout1.xml', SLIDE_LAYOUT_XML),
    entry(
      'ppt/slideLayouts/_rels/slideLayout1.xml.rels',
      relationshipsXml([['slideMaster', '../slideMasters/slideMaster1.xml']]),
    ),
    ...written.flatMap((xml, i) => [
      entry(`ppt/slides/slide${i + 1}.xml`, xml),
      entry(
        `ppt/slides/_rels/slide${i + 1}.xml.rels`,
        relationshipsXml([['slideLayout', '../slideLayouts/slideLayout1.xml']]),
      ),
    ]),
  ]);
}
