/**
 * The closed list of cell styles a styled workbook may use (decision 0031, D4), and the styles
 * part written for them. A style is a font (weight, slant, size), a built-in number format and
 * whether text wraps; nothing else. There is no fill beyond the two a styles part must hold, no
 * border, no colour and no custom number format, so the part is the same for every workbook.
 */
export const TEXT_STYLES = ['text', 'label', 'title', 'header', 'note'] as const;
export const NUMBER_STYLES = ['money', 'percent', 'integer'] as const;
/** In the order of the cell formats in the styles part: a style's place here is its `s` index. */
export const STYLE_NAMES = [...TEXT_STYLES, ...NUMBER_STYLES] as const;

export type TextStyleName = (typeof TEXT_STYLES)[number];
export type NumberStyleName = (typeof NUMBER_STYLES)[number];
export type StyleName = TextStyleName | NumberStyleName;

/** The colours of a heading, each as six hexadecimal digits: what is behind the words, and the words. */
export interface Shade {
  fill: string;
  text: string;
}

/** What a cell format is made of here; the layout reader compares the first five things read back. */
export interface CellFormat {
  numberFormatId: number;
  bold: boolean;
  italic: boolean;
  /** The font size in points, as the part stores it. */
  size: string;
  wrap: boolean;
  shade?: Shade;
}

const PLAIN: CellFormat = {
  numberFormatId: 0,
  bold: false,
  italic: false,
  size: '11',
  wrap: false,
};

export const STYLE_FORMATS: Readonly<Record<StyleName, CellFormat>> = {
  text: PLAIN,
  label: { ...PLAIN, bold: true },
  title: { ...PLAIN, bold: true, size: '14' },
  header: { ...PLAIN, bold: true, wrap: true },
  note: { ...PLAIN, italic: true, size: '9' },
  money: { ...PLAIN, numberFormatId: 4 },
  percent: { ...PLAIN, numberFormatId: 10 },
  integer: { ...PLAIN, numberFormatId: 3 },
};

/**
 * The number formats SpreadsheetML builds in, which a styles part uses by id with no `numFmts`
 * entry (ECMA-376 Part 1, the `numFmt` element; read on 2026-12-09, decision 0031).
 */
export const BUILTIN_NUMBER_FORMATS: Readonly<Record<number, string>> = {
  0: 'General',
  1: '0',
  2: '0.00',
  3: '#,##0',
  4: '#,##0.00',
  9: '0%',
  10: '0.00%',
  11: '0.00E+00',
  12: '# ?/?',
  13: '# ??/??',
  14: 'mm-dd-yy',
  15: 'd-mmm-yy',
  16: 'd-mmm',
  17: 'mmm-yy',
  18: 'h:mm AM/PM',
  19: 'h:mm:ss AM/PM',
  20: 'h:mm',
  21: 'h:mm:ss',
  22: 'm/d/yy h:mm',
  37: '#,##0 ;(#,##0)',
  38: '#,##0 ;[Red](#,##0)',
  39: '#,##0.00;(#,##0.00)',
  40: '#,##0.00;[Red](#,##0.00)',
  45: 'mm:ss',
  46: '[h]:mm:ss',
  47: 'mmss.0',
  48: '##0.0E+0',
  49: '@',
};

export function isStyleName(value: unknown): value is StyleName {
  return typeof value === 'string' && (STYLE_NAMES as readonly string[]).includes(value);
}

export function isTextStyle(name: StyleName): name is TextStyleName {
  return (TEXT_STYLES as readonly string[]).includes(name);
}

/** The place of a style's cell format in the styles part, which a cell names in its `s` attribute. */
export function styleIndex(name: StyleName): number {
  return STYLE_NAMES.indexOf(name);
}

/** A plain number has the format of plain text. */
export function numberFormatOf(name: StyleName | FormNumberStyleName): string {
  const { numberFormatId } = STYLE_FORMATS[name === FORM_NUMBER_STYLE ? 'text' : name];
  return BUILTIN_NUMBER_FORMATS[numberFormatId] ?? 'General';
}

function formatKey(format: CellFormat): string {
  return [format.numberFormatId, format.bold, format.italic, format.size, format.wrap].join('|');
}

/** The style whose format is exactly this one, or null when a file holds a format outside the list. */
export function styleOfFormat(format: CellFormat): StyleName | null {
  const key = formatKey(format);
  return STYLE_NAMES.find((name) => formatKey(STYLE_FORMATS[name]) === key) ?? null;
}

export const XML_DECLARATION = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
export const NS_MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';

function fontKey(format: CellFormat): string {
  return [format.bold, format.italic, format.size, format.shade?.text ?? ''].join('|');
}

/** The place of a value in a list of different ones, where it is added when it is new. */
function placeIn<T>(list: T[], value: T, keyOf: (value: T) => string): number {
  const at = list.findIndex((one) => keyOf(one) === keyOf(value));
  return at < 0 ? list.push(value) - 1 : at;
}

/** The two fills a styles part must list: none, and the gray125 pattern. */
const REQUIRED_FILLS = 2;

/**
 * A styles part with these cell formats, in order, over the least a part can hold and still open:
 * the fonts and the fills those formats use after the two fills a part must list, one empty border
 * and the Normal cell style.
 */
function stylesXml(cellFormats: readonly CellFormat[]): string {
  const fonts: CellFormat[] = [];
  const fills: string[] = [];
  const formats = cellFormats.map((format) => {
    const fontId = placeIn(fonts, format, fontKey);
    const fillId =
      format.shade === undefined
        ? 0
        : placeIn(fills, format.shade.fill, (fill) => fill) + REQUIRED_FILLS;
    return (
      `<xf numFmtId="${format.numberFormatId}" fontId="${fontId}" fillId="${fillId}" borderId="0" xfId="0"` +
      (format.numberFormatId === 0 ? '' : ' applyNumberFormat="1"') +
      (fontId === 0 ? '' : ' applyFont="1"') +
      (fillId === 0 ? '' : ' applyFill="1"') +
      (format.wrap ? ' applyAlignment="1"><alignment wrapText="1"/></xf>' : '/>')
    );
  });
  const fontXml = fonts.map(
    ({ bold, italic, size, shade }) =>
      `<font>${bold ? '<b/>' : ''}${italic ? '<i/>' : ''}<sz val="${size}"/>` +
      `${shade === undefined ? '' : `<color rgb="FF${shade.text}"/>`}<name val="Calibri"/></font>`,
  );
  const fillXml = fills.map(
    (fill) =>
      `<fill><patternFill patternType="solid"><fgColor rgb="FF${fill}"/><bgColor indexed="64"/></patternFill></fill>`,
  );
  return (
    `${XML_DECLARATION}<styleSheet xmlns="${NS_MAIN}">` +
    `<fonts count="${fontXml.length}">${fontXml.join('')}</fonts>` +
    `<fills count="${REQUIRED_FILLS + fillXml.length}"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>${fillXml.join('')}</fills>` +
    '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
    '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
    `<cellXfs count="${formats.length}">${formats.join('')}</cellXfs>` +
    '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>' +
    '</styleSheet>'
  );
}

const CLOSED_LIST = STYLE_NAMES.map((name) => STYLE_FORMATS[name]);

/** The part `writeWorkbook` has always written: one format, plain text. */
export const TEXT_ONLY_STYLES_XML = stylesXml([PLAIN]);
/** The part `writeStyledWorkbook` writes: the whole closed list, whichever styles a workbook uses. */
export const STYLED_STYLES_XML = stylesXml(CLOSED_LIST);

/* ---- A workbook that is handed out to be filled in (decision 0041, D23) ---- */

/** How much a heading is needed, which its colours show. */
export const HEADING_STYLES = ['needed', 'wanted', 'later'] as const;
/**
 * The text styles such a workbook has beyond the closed list: its headings, and a text that wraps.
 * The colours come with the workbook, so none is written here. A report has none of them, and its
 * workbooks stay as they were, to the byte.
 */
export const FORM_STYLES = [...HEADING_STYLES, 'prose'] as const;
/** A number of such a workbook that shows every digit it has: an exchange rate has four or more. */
export const FORM_NUMBER_STYLE = 'plain';

export type HeadingStyleName = (typeof HEADING_STYLES)[number];
export type FormStyleName = (typeof FORM_STYLES)[number];
export type FormNumberStyleName = typeof FORM_NUMBER_STYLE;
export type HeadingShades = Readonly<Record<HeadingStyleName, Shade>>;

const HEADING_FORMATS: Readonly<Record<HeadingStyleName, CellFormat>> = {
  needed: STYLE_FORMATS.header,
  wanted: STYLE_FORMATS.header,
  later: { ...PLAIN, italic: true, wrap: true },
};

export function isFormStyle(value: unknown): value is FormStyleName {
  return typeof value === 'string' && (FORM_STYLES as readonly string[]).includes(value);
}

/** The place of such a style's cell format: after those of the closed list. */
export function formStyleIndex(name: FormStyleName): number {
  return STYLE_NAMES.length + FORM_STYLES.indexOf(name);
}

/** The styles part of such a workbook: the closed list, then its own four. */
export function formStylesXml(shades: HeadingShades): string {
  return stylesXml([
    ...CLOSED_LIST,
    ...HEADING_STYLES.map((name) => ({ ...HEADING_FORMATS[name], shade: shades[name] })),
    { ...PLAIN, wrap: true },
  ]);
}
