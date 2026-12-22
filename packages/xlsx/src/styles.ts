/**
 * The closed list of cell styles a styled workbook may use (decision 0031, D4), and the styles
 * part written for them. A style is a font (weight, slant, size), a built-in number format and
 * whether text wraps; nothing else. There is no fill beyond the two a styles part must hold, no
 * border, no colour and no custom number format, so the part is the same for every workbook.
 */
import { escapeAttribute } from './xml.js';

export const TEXT_STYLES = ['text', 'label', 'title', 'header', 'note'] as const;
export const NUMBER_STYLES = ['money', 'percent', 'integer'] as const;
/** In the order of the cell formats in the styles part: a style's place here is its `s` index. */
export const STYLE_NAMES = [...TEXT_STYLES, ...NUMBER_STYLES] as const;

/**
 * What the figures of a table that is taken away need beside them (decision 0041, D31): a year
 * without a comma, a multiple, a day and a moment in UTC. A report's template takes none of these,
 * so they are no part of the closed list and its part of the file stays as it is.
 */
export const TABLE_STYLES = ['year', 'multiple', 'day', 'moment'] as const;

export type TextStyleName = (typeof TEXT_STYLES)[number];
export type NumberStyleName = (typeof NUMBER_STYLES)[number];
export type StyleName = TextStyleName | NumberStyleName;
export type TableStyleName = (typeof TABLE_STYLES)[number];

/** What a cell format is made of here; the layout reader compares the same five things read back. */
export interface CellFormat {
  numberFormatId: number;
  bold: boolean;
  italic: boolean;
  /** The font size in points, as the part stores it. */
  size: string;
  wrap: boolean;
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

/** A format of our own takes a number from 164 on; those below are built in (ECMA-376 Part 1). */
const TABLE_FORMATS: Readonly<Record<TableStyleName, CellFormat>> = {
  year: { ...PLAIN, numberFormatId: 1 },
  multiple: { ...PLAIN, numberFormatId: 164 },
  day: { ...PLAIN, numberFormatId: 165 },
  moment: { ...PLAIN, numberFormatId: 166 },
};
const OWN_NUMBER_FORMATS: readonly [id: number, code: string][] = [
  [164, '0.00"x"'],
  [165, 'mmm d, yyyy'],
  [166, 'mmm d, yyyy hh:mm'],
];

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

const EVERY_STYLE: readonly (StyleName | TableStyleName)[] = [...STYLE_NAMES, ...TABLE_STYLES];

/** The place of a style's cell format in the styles part, which a cell names in its `s` attribute. */
export function styleIndex(name: StyleName | TableStyleName): number {
  return EVERY_STYLE.indexOf(name);
}

export function numberFormatOf(name: StyleName): string {
  return BUILTIN_NUMBER_FORMATS[STYLE_FORMATS[name].numberFormatId] ?? 'General';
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
  return [format.bold, format.italic, format.size].join('|');
}

/**
 * A styles part with the cell formats given, in order, over the least a part can hold and still
 * open: the fonts those formats use, the two fills a part must list (none and the gray125
 * pattern), one empty border and the Normal cell style.
 */
function stylesXml(cellFormats: readonly CellFormat[], numberFormats = ''): string {
  const fonts: CellFormat[] = [];
  const formats = cellFormats.map((format) => {
    let fontId = fonts.findIndex((font) => fontKey(font) === fontKey(format));
    if (fontId < 0) fontId = fonts.push(format) - 1;
    return (
      `<xf numFmtId="${format.numberFormatId}" fontId="${fontId}" fillId="0" borderId="0" xfId="0"` +
      (format.numberFormatId === 0 ? '' : ' applyNumberFormat="1"') +
      (fontId === 0 ? '' : ' applyFont="1"') +
      (format.wrap ? ' applyAlignment="1"><alignment wrapText="1"/></xf>' : '/>')
    );
  });
  const fontXml = fonts.map(
    (font) =>
      `<font>${font.bold ? '<b/>' : ''}${font.italic ? '<i/>' : ''}<sz val="${font.size}"/><name val="Calibri"/></font>`,
  );
  return (
    `${XML_DECLARATION}<styleSheet xmlns="${NS_MAIN}">${numberFormats}` +
    `<fonts count="${fontXml.length}">${fontXml.join('')}</fonts>` +
    '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>' +
    '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
    '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
    `<cellXfs count="${formats.length}">${formats.join('')}</cellXfs>` +
    '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>' +
    '</styleSheet>'
  );
}

/** The part `writeWorkbook` has always written: one format, plain text. */
export const TEXT_ONLY_STYLES_XML = stylesXml([STYLE_FORMATS.text]);
const CLOSED_LIST = STYLE_NAMES.map((name) => STYLE_FORMATS[name]);
/** The part `writeStyledWorkbook` writes: the whole closed list, whichever styles a workbook uses. */
export const STYLED_STYLES_XML = stylesXml(CLOSED_LIST);
/** The part `writeTableWorkbook` writes: the same list, then the styles of a table. */
export const TABLE_STYLES_XML = stylesXml(
  [...CLOSED_LIST, ...TABLE_STYLES.map((name) => TABLE_FORMATS[name])],
  `<numFmts count="${OWN_NUMBER_FORMATS.length}">${OWN_NUMBER_FORMATS.map(
    ([id, code]) => `<numFmt numFmtId="${id}" formatCode="${escapeAttribute(code)}"/>`,
  ).join('')}</numFmts>`,
);
