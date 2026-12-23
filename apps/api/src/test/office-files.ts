import { contentTypesXml, relationshipsXml } from '@pb/xlsx/opc';
import { encodeUtf8, escapeText, writeZip } from '@pb/xlsx/package';

/*
 * Files of Word, PowerPoint and Excel as small as each may be: what a person drops on the page in
 * a test. The parts are written with the zip and XML layer the readers use, so what a test adds is
 * a file of its kind and not a zip with a name.
 */

const OFFICE = 'application/vnd.openxmlformats-officedocument.';
export const WORD_MAIN = `${OFFICE}wordprocessingml.document.main+xml`;
export const DECK_MAIN = `${OFFICE}presentationml.presentation.main+xml`;
export const WORKBOOK_MAIN = `${OFFICE}spreadsheetml.sheet.main+xml`;
export const MACRO_WORD_MAIN = 'application/vnd.ms-word.document.macroEnabled.main+xml';

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
const P =
  'xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const S = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"';

/** A part of a file: its path, its text and, unless its ending says it, its type. */
export type Part = readonly [path: string, content: string, type?: string];

export function officeFile(main: string, mainType: string, parts: readonly Part[]): Uint8Array {
  const typed = parts.flatMap(([path, , type]) =>
    type === undefined ? [] : [[`/${path}`, type] as const],
  );
  const own = parts.some(([path]) => path === main) ? ([[`/${main}`, mainType]] as const) : [];
  return writeZip(
    [
      ['[Content_Types].xml', contentTypesXml([...own, ...typed])] as const,
      ['_rels/.rels', relationshipsXml([['officeDocument', main]])] as const,
      ...parts,
    ].map(([name, content]) => ({ name, data: encodeUtf8(content) })),
  );
}

export const paragraph = (text: string): string =>
  `<w:p><w:r><w:t>${escapeText(text)}</w:t></w:r></w:p>`;

/** A Word file with one paragraph for each line; `body` puts anything else in its place. */
export const wordFile = (
  lines: readonly string[],
  { type = WORD_MAIN, body = lines.map(paragraph).join(''), more = [] as readonly Part[] } = {},
): Uint8Array =>
  officeFile('word/document.xml', type, [
    ['word/document.xml', `<w:document ${W}><w:body>${body}</w:body></w:document>`],
    ...more,
  ]);

const shape = (text: string, title: boolean): string =>
  `<p:sp><p:nvSpPr><p:cNvPr id="1" name="x"/><p:cNvSpPr/><p:nvPr>${title ? '<p:ph type="ctrTitle"/>' : ''}</p:nvPr></p:nvSpPr><p:txBody><a:p><a:r><a:t>${escapeText(text)}</a:t></a:r></a:p></p:txBody></p:sp>`;

export interface Slide {
  title?: string;
  lines?: readonly string[];
}

/** A deck with a slide for each of these. The title of a slide stands last in its file. */
export const deckFile = (slides: readonly Slide[], more: readonly Part[] = []): Uint8Array =>
  officeFile('ppt/presentation.xml', DECK_MAIN, [
    [
      'ppt/presentation.xml',
      `<p:presentation ${P}><p:sldIdLst>${slides.map((_, i) => `<p:sldId id="${256 + i}" r:id="rId${i + 1}"/>`).join('')}</p:sldIdLst></p:presentation>`,
    ],
    [
      'ppt/_rels/presentation.xml.rels',
      relationshipsXml(slides.map((_, i) => ['slide', `slides/slide${i + 1}.xml`] as const)),
    ],
    ...slides.map(({ title, lines = [] }, i): Part => [
      `ppt/slides/slide${i + 1}.xml`,
      `<p:sld ${P}><p:cSld><p:spTree>${lines.map((line) => shape(line, false)).join('')}${title === undefined ? '' : shape(title, true)}</p:spTree></p:cSld></p:sld>`,
    ]),
    ...more,
  ]);

/** A workbook with one empty sheet: a file of its kind in which nothing is found. */
export const workbookFile = (label = 'Notes', more: readonly Part[] = []): Uint8Array =>
  officeFile('xl/workbook.xml', WORKBOOK_MAIN, [
    [
      'xl/workbook.xml',
      `<workbook ${S} xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="${escapeText(label)}" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    ],
    ['xl/_rels/workbook.xml.rels', relationshipsXml([['worksheet', 'worksheets/sheet1.xml']])],
    ['xl/worksheets/sheet1.xml', `<worksheet ${S}><sheetData/></worksheet>`],
    ...more,
  ]);
