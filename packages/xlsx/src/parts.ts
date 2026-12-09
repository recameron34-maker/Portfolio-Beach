/**
 * The two parts every Office file holds beside its own (the content types and a relationships
 * part) and the checks a writer makes of an input found rather than typed, for the workbook
 * writer and the writers of the other Office files (decision 0031, D22). One home, so the
 * document and deck packages copy none of it.
 */
import { XML_DECLARATION } from './styles.js';
import { isXmlChar } from './xml.js';

export const NS_RELATIONSHIPS_DOCUMENT =
  'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const NS_PACKAGE_RELATIONSHIPS = 'http://schemas.openxmlformats.org/package/2006/relationships';
const NS_CONTENT_TYPES = 'http://schemas.openxmlformats.org/package/2006/content-types';
const CONTENT_TYPE_RELATIONSHIPS = 'application/vnd.openxmlformats-package.relationships+xml';

/** The content types part: the two defaults, then one override per part, in the order given. */
export function contentTypesXml(
  overrides: readonly (readonly [partName: string, contentType: string])[],
): string {
  const list = overrides.map(
    ([partName, contentType]) => `<Override PartName="${partName}" ContentType="${contentType}"/>`,
  );
  return (
    `${XML_DECLARATION}<Types xmlns="${NS_CONTENT_TYPES}">` +
    `<Default Extension="rels" ContentType="${CONTENT_TYPE_RELATIONSHIPS}"/>` +
    '<Default Extension="xml" ContentType="application/xml"/>' +
    `${list.join('')}</Types>`
  );
}

/**
 * A relationships part, its ids rId1, rId2 and on in the order given. An id is unique within its
 * part, which is all the standard asks. `type` is the last segment of the relationship type.
 */
export function relationshipsXml(
  targets: readonly (readonly [type: string, target: string])[],
): string {
  const list = targets.map(
    ([type, target], i) =>
      `<Relationship Id="rId${i + 1}" Type="${NS_RELATIONSHIPS_DOCUMENT}/${type}" Target="${target}"/>`,
  );
  return `${XML_DECLARATION}<Relationships xmlns="${NS_PACKAGE_RELATIONSHIPS}">${list.join('')}</Relationships>`;
}

export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

export const isWhole = (value: unknown, min: number, max: number): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max;

/** Why a value cannot be one line of text in a file, as a plain clause, or null when it can. */
export function oneLineProblem(text: unknown): string | null {
  if (typeof text !== 'string') return 'is not text';
  for (let i = 0; i < text.length; i += 1) {
    const code = text.codePointAt(i) ?? 0;
    if (code >= 0xd800 && code <= 0xdfff) return 'holds a lone surrogate, which is not text';
    if (code === 0x09 || code === 0x0a || code === 0x0d) {
      return 'holds a tab or a line break; a new line is a new paragraph';
    }
    if (code < 0x20 || code === 0x7f) return 'holds a control character';
    if (!isXmlChar(code)) return 'holds a character XML does not allow';
    if (code > 0xffff) i += 1;
  }
  return null;
}
