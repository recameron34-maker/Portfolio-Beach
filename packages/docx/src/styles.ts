/**
 * The closed list of paragraph styles a document may use (decision 0031, D22), and the one
 * styles part written for them. A style is a size, a weight or slant, the space around the
 * paragraph and, for a heading, its outline level; the font is named once, in the document
 * defaults, and never embedded. Word knows a heading by its style's name (`heading 1`), which is
 * what puts it in the navigation pane.
 */
import { XML_DECLARATION } from '@pb/xlsx/opc';
import { escapeAttribute } from '@pb/xlsx/package';

export const PARAGRAPH_STYLES = ['title', 'heading1', 'heading2', 'body', 'note'] as const;
export type ParagraphStyleName = (typeof PARAGRAPH_STYLES)[number];

export function isParagraphStyle(value: unknown): value is ParagraphStyleName {
  return typeof value === 'string' && (PARAGRAPH_STYLES as readonly string[]).includes(value);
}

export const NS_WORD = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';

interface StyleDefinition {
  id: string;
  /** The name Word shows; the heading names are the ones Word reserves for its own headings. */
  name: string;
  /** The font size in half-points, as the part stores it. */
  size: number;
  bold: boolean;
  italic: boolean;
  /** Space before and after the paragraph, in twentieths of a point. */
  before: number;
  after: number;
  /** A heading stays on the page of the paragraph after it. */
  keepNext: boolean;
  outlineLevel: number | null;
}

const PLAIN = { bold: false, italic: false, before: 0, keepNext: false, outlineLevel: null };

/** `cell` is the paragraph inside a table cell; a block never names it. */
const DEFINITIONS: Record<ParagraphStyleName | 'cell', StyleDefinition> = {
  body: { ...PLAIN, id: 'Normal', name: 'Normal', size: 20, after: 120 },
  title: { ...PLAIN, id: 'Title', name: 'Title', size: 40, bold: true, after: 240 },
  heading1: {
    id: 'Heading1',
    name: 'heading 1',
    size: 28,
    bold: true,
    italic: false,
    before: 240,
    after: 120,
    keepNext: true,
    outlineLevel: 0,
  },
  heading2: {
    id: 'Heading2',
    name: 'heading 2',
    size: 24,
    bold: true,
    italic: false,
    before: 180,
    after: 80,
    keepNext: true,
    outlineLevel: 1,
  },
  note: { ...PLAIN, id: 'Note', name: 'Note', size: 18, italic: true, after: 80 },
  cell: { ...PLAIN, id: 'TableText', name: 'Table Text', size: 18, after: 0 },
};

/** The order the styles part lists them in: the default first. */
const WRITTEN = ['body', 'title', 'heading1', 'heading2', 'note', 'cell'] as const;

export const CELL_STYLE_ID = DEFINITIONS.cell.id;
/** The size of a table cell's text, in half-points. */
export const CELL_TEXT_SIZE = DEFINITIONS.cell.size;

export function styleIdOf(name: ParagraphStyleName): string {
  return DEFINITIONS[name].id;
}

/** The style of the closed list a style id names, or null when it names none of them. */
export function styleOfId(id: string): ParagraphStyleName | null {
  return PARAGRAPH_STYLES.find((name) => DEFINITIONS[name].id === id) ?? null;
}

function styleXml(key: (typeof WRITTEN)[number]): string {
  const style = DEFINITIONS[key];
  const isDefault = key === 'body';
  return (
    `<w:style w:type="paragraph"${isDefault ? ' w:default="1"' : ''} w:styleId="${style.id}">` +
    `<w:name w:val="${style.name}"/>` +
    (isDefault ? '' : '<w:basedOn w:val="Normal"/>') +
    (style.keepNext ? '<w:next w:val="Normal"/>' : '') +
    '<w:qFormat/><w:pPr>' +
    (style.keepNext ? '<w:keepNext/>' : '') +
    `<w:spacing w:before="${style.before}" w:after="${style.after}"/>` +
    (style.outlineLevel === null ? '' : `<w:outlineLvl w:val="${style.outlineLevel}"/>`) +
    '</w:pPr><w:rPr>' +
    (style.bold ? '<w:b/>' : '') +
    (style.italic ? '<w:i/>' : '') +
    `<w:sz w:val="${style.size}"/><w:szCs w:val="${style.size}"/></w:rPr></w:style>`
  );
}

/**
 * The styles part: the document defaults (the font, for every script a run may hold, and single
 * line spacing) and the closed list. No font table and no embedded font: a program that lacks
 * the font named shows the text in one of its own.
 */
export function stylesXml(font: string): string {
  const name = escapeAttribute(font);
  const size = DEFINITIONS.body.size;
  return (
    `${XML_DECLARATION}<w:styles xmlns:w="${NS_WORD}"><w:docDefaults><w:rPrDefault><w:rPr>` +
    `<w:rFonts w:ascii="${name}" w:hAnsi="${name}" w:eastAsia="${name}" w:cs="${name}"/>` +
    `<w:sz w:val="${size}"/><w:szCs w:val="${size}"/></w:rPr></w:rPrDefault>` +
    '<w:pPrDefault><w:pPr><w:spacing w:before="0" w:after="0" w:line="240" w:lineRule="auto"/></w:pPr></w:pPrDefault>' +
    `</w:docDefaults>${WRITTEN.map(styleXml).join('')}</w:styles>`
  );
}
