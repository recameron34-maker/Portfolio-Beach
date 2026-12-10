import { createHash } from 'node:crypto';
import { nodeInflateRaw } from '@pb/xlsx/node';
import { attribute, childElements, firstChild, textOf } from '@pb/xlsx/opc';
import { parseXml, readZipDirectory, readZipEntry, type XmlElement } from '@pb/xlsx/package';
import { describe, expect, it } from 'vitest';
import { DocumentError } from './errors.js';
import { QUARTERLY } from './fixtures/quarterly.js';
import { MAX_TABLE_COLUMNS, writeDocument, type DocumentInput } from './write.js';

const decoder = new TextDecoder();

async function partText(bytes: Uint8Array, name: string): Promise<string> {
  const entry = readZipDirectory(bytes).get(name);
  if (!entry) throw new Error(`no part ${name}`);
  return decoder.decode(await readZipEntry(bytes, entry, nodeInflateRaw, 1 << 24));
}

async function part(bytes: Uint8Array, name: string): Promise<XmlElement> {
  return parseXml(await partText(bytes, name), { maxDepth: 32, maxNodes: 100_000, part: name });
}

async function bodyOf(input: DocumentInput): Promise<XmlElement[]> {
  const body = firstChild(await part(writeDocument(input), 'word/document.xml'), 'body');
  return (body?.children ?? []).filter((c): c is XmlElement => typeof c !== 'string');
}

function refusal(input: unknown): DocumentError {
  try {
    writeDocument(input as DocumentInput);
  } catch (error) {
    expect(error).toBeInstanceOf(DocumentError);
    expect((error as DocumentError).code).toBe('invalid_input');
    return error as DocumentError;
  }
  throw new Error('expected a DocumentError');
}

const withBlocks = (blocks: unknown): unknown => ({ ...QUARTERLY, blocks });
const paragraph = (text: unknown, more: object = {}): unknown => ({
  kind: 'paragraph',
  style: 'body',
  runs: [{ text }],
  ...more,
});
const table = (more: object = {}): unknown => ({
  kind: 'table',
  columnWidths: [3000, 3000],
  rows: [[{ text: 'a' }, { text: 'b' }]],
  ...more,
});

describe('writeDocument: the package (decision 0031, D22)', () => {
  it('gives the same bytes for the same input, and those bytes are held', () => {
    const first = writeDocument(QUARTERLY);
    const second = writeDocument(structuredClone(QUARTERLY));
    expect(Buffer.from(first).equals(Buffer.from(second))).toBe(true);
    expect(createHash('sha256').update(first).digest('hex')).toBe(
      '5a70870fa5511becf320ff1d7bf34c3aecf84cb742557aa91750a57eb4805e42',
    );
  });

  it('holds the parts a document needs, each named by its content type and reached by a relationship', async () => {
    const bytes = writeDocument(QUARTERLY);
    expect([...readZipDirectory(bytes).keys()]).toEqual([
      '[Content_Types].xml',
      '_rels/.rels',
      'word/document.xml',
      'word/_rels/document.xml.rels',
      'word/styles.xml',
      'word/settings.xml',
    ]);
    const types = await part(bytes, '[Content_Types].xml');
    expect(childElements(types, 'Default').map((d) => d.attributes.Extension)).toEqual([
      'rels',
      'xml',
    ]);
    expect(
      childElements(types, 'Override').map((o) => [
        o.attributes.PartName,
        o.attributes.ContentType?.replace('application/vnd.openxmlformats-officedocument.', ''),
      ]),
    ).toEqual([
      ['/word/document.xml', 'wordprocessingml.document.main+xml'],
      ['/word/styles.xml', 'wordprocessingml.styles+xml'],
      ['/word/settings.xml', 'wordprocessingml.settings+xml'],
    ]);
    const relationships = async (name: string) =>
      childElements(await part(bytes, name), 'Relationship').map((r) => [
        r.attributes.Id,
        r.attributes.Type?.split('/').pop(),
        r.attributes.Target,
      ]);
    expect(await relationships('_rels/.rels')).toEqual([
      ['rId1', 'officeDocument', 'word/document.xml'],
    ]);
    expect(await relationships('word/_rels/document.xml.rels')).toEqual([
      ['rId1', 'styles', 'styles.xml'],
      ['rId2', 'settings', 'settings.xml'],
    ]);
    expect((await part(bytes, 'word/document.xml')).name).toBe('w:document');
    expect((await part(bytes, 'word/styles.xml')).name).toBe('w:styles');
    const compat = firstChild(await part(bytes, 'word/settings.xml'), 'compat');
    expect(compat && firstChild(compat, 'compatSetting')?.attributes).toEqual({
      'w:name': 'compatibilityMode',
      'w:uri': 'http://schemas.microsoft.com/office/word',
      'w:val': '15',
    });
  });

  it('holds no timestamp, no application name, no author and no revision id', async () => {
    const bytes = writeDocument(QUARTERLY);
    const names = [...readZipDirectory(bytes).keys()];
    expect(names.filter((n) => /docProps|core|app\.xml|fontTable|theme/i.test(n))).toEqual([]);
    for (const name of names) {
      const text = await partText(bytes, name);
      expect(text, name).not.toMatch(
        /<Application>|AppVersion|dcterms|lastModifiedBy|creator|rsid/,
      );
      expect(text, name).not.toMatch(/\d{4}-\d{2}-\d{2}T/);
    }
    // The local header of the first entry: time 00:00:00, date 1980-01-01 (decision 0011).
    expect([...bytes.slice(10, 14)]).toEqual([0x00, 0x00, 0x21, 0x00]);
  });
});

describe('writeDocument: the main part', () => {
  it('writes the blocks in order and ends the body with the page size and margins', async () => {
    const blocks = await bodyOf(QUARTERLY);
    expect(blocks.map((b) => b.name)).toEqual([
      'w:p',
      'w:p',
      'w:p',
      'w:tbl',
      'w:p',
      'w:p',
      'w:p',
      'w:sectPr',
    ]);
    const section = blocks.at(-1)!;
    expect(section.children.map((c) => (c as XmlElement).name)).toEqual(['w:pgSz', 'w:pgMar']);
    expect(firstChild(section, 'pgSz')?.attributes).toEqual({ 'w:w': '12240', 'w:h': '15840' });
    expect(firstChild(section, 'pgMar')?.attributes).toEqual({
      'w:top': '1440',
      'w:right': '1080',
      'w:bottom': '1440',
      'w:left': '1080',
      'w:header': '720',
      'w:footer': '720',
      'w:gutter': '0',
    });
  });

  it('marks a page wider than it is tall as landscape', async () => {
    const page = { ...QUARTERLY.page, width: 15840, height: 12240 };
    const section = (await bodyOf({ ...QUARTERLY, page })).at(-1)!;
    expect(firstChild(section, 'pgSz')?.attributes).toEqual({
      'w:w': '15840',
      'w:h': '12240',
      'w:orient': 'landscape',
    });
  });

  it('gives a paragraph its style, a run its bold, and a paragraph that starts a page its mark, in the order the schema sets', async () => {
    const blocks = await bodyOf(QUARTERLY);
    const styleOf = (p: XmlElement | undefined) => {
      const properties = p && firstChild(p, 'pPr');
      return properties ? attribute(firstChild(properties, 'pStyle')!, 'val') : undefined;
    };
    expect([0, 1, 2, 4, 5, 6].map((i) => styleOf(blocks[i]))).toEqual([
      'Title',
      'Normal',
      'Heading1',
      'Heading2',
      'Note',
      'Normal',
    ]);
    const runs = childElements(blocks[1]!, 'r');
    expect(runs.map((r) => textOf(firstChild(r, 't')!))).toEqual([
      'Client: ',
      'Brightkelp Example Trust',
    ]);
    expect(
      runs.map((r) => firstChild(r, 'rPr')?.children.map((c) => (c as XmlElement).name)),
    ).toEqual([['w:b'], undefined]);
    expect(firstChild(blocks[4]!, 'pPr')?.children.map((c) => (c as XmlElement).name)).toEqual([
      'w:pStyle',
      'w:pageBreakBefore',
    ]);
    expect(childElements(blocks[6]!, 'r')).toEqual([]);
  });

  it('writes one kind of table: a fixed layout, the grid of widths given, each cell its width, figures set right, the header row repeated', async () => {
    const tbl = (await bodyOf(QUARTERLY))[3]!;
    expect(tbl.children.slice(0, 2).map((c) => (c as XmlElement).name)).toEqual([
      'w:tblPr',
      'w:tblGrid',
    ]);
    const properties = firstChild(tbl, 'tblPr')!;
    expect(properties.children.map((c) => (c as XmlElement).name)).toEqual([
      'w:tblW',
      'w:tblBorders',
      'w:tblLayout',
      'w:tblCellMar',
    ]);
    expect(firstChild(properties, 'tblW')?.attributes).toEqual({ 'w:w': '10080', 'w:type': 'dxa' });
    expect(firstChild(properties, 'tblLayout')?.attributes).toEqual({ 'w:type': 'fixed' });
    const grid = childElements(firstChild(tbl, 'tblGrid')!, 'gridCol');
    expect(grid.map((g) => g.attributes['w:w'])).toEqual(['2400', '4680', '3000']);
    const rows = childElements(tbl, 'tr');
    expect(rows.map((r) => firstChild(r, 'trPr') !== null)).toEqual([true, false, false]);
    expect(firstChild(firstChild(rows[0]!, 'trPr')!, 'tblHeader')).not.toBeNull();
    const cells = childElements(rows[1]!, 'tc');
    expect(cells.map((c) => firstChild(firstChild(c, 'tcPr')!, 'tcW')?.attributes)).toEqual(
      ['2400', '4680', '3000'].map((w) => ({ 'w:w': w, 'w:type': 'dxa' })),
    );
    const cellParagraph = (c: XmlElement) => childElements(c, 'p')[0]!;
    expect(
      cells.map((c) => firstChild(firstChild(cellParagraph(c), 'pPr')!, 'jc')?.attributes['w:val']),
    ).toEqual([undefined, undefined, 'right']);
    expect(textOf(firstChild(firstChild(cellParagraph(cells[1]!), 'r')!, 't')!)).toBe(
      'Marrowstone & Sons <Holdings>',
    );
    // An empty cell still holds its paragraph: a cell with no block is a corrupt document.
    const empty = childElements(rows[2]!, 'tc')[1]!;
    expect(childElements(empty, 'p')).toHaveLength(1);
    expect(childElements(cellParagraph(empty), 'r')).toEqual([]);
  });

  it('escapes text, and keeps a space at either end of a run', async () => {
    const xml = await partText(writeDocument(QUARTERLY), 'word/document.xml');
    expect(xml).toContain('<w:t>Marrowstone &amp; Sons &lt;Holdings&gt;</w:t>');
    expect(xml).toContain('<w:t xml:space="preserve">Client: </w:t>');
    expect(xml).toContain(
      '<w:t xml:space="preserve"> "Gross" figures; see ]]&gt; the basis note </w:t>',
    );
  });

  it('writes a document with no blocks, which is still a document', async () => {
    expect((await bodyOf({ ...QUARTERLY, blocks: [] })).map((b) => b.name)).toEqual(['w:sectPr']);
  });
});

describe('writeDocument: what it refuses', () => {
  it('refuses a page or margins that are not whole twentieths of a point leaving room for text', () => {
    const page = (more: object) => refusal({ ...QUARTERLY, page: { ...QUARTERLY.page, ...more } });
    expect(page({ width: 12240.5 }).message).toMatch(/page width/);
    expect(page({ height: 40_000 }).message).toMatch(/page height/);
    expect(page({ width: '12240' }).message).toMatch(/page width/);
    const margins = (more: object) => page({ margins: { ...QUARTERLY.page.margins, ...more } });
    expect(margins({ left: -1 }).message).toMatch(/left margin/);
    expect(margins({ left: 6120, right: 6120 }).message).toMatch(/no width for text/);
    expect(margins({ top: 8000, bottom: 8000 }).message).toMatch(/no height for text/);
    expect(refusal({ ...QUARTERLY, page: null }).message).toMatch(/page/);
  });

  it('refuses a font name a document cannot carry', () => {
    for (const font of ['', 'x'.repeat(32), 'Bad\u0001Font', 7]) {
      expect(refusal({ ...QUARTERLY, font }).message).toMatch(/font/);
    }
  });

  it('refuses a block, a style or a run outside what it writes, and names the block', () => {
    expect(refusal(withBlocks('none')).message).toMatch(/list of blocks/);
    expect(refusal(null).message).toMatch(/a page, a font and a list of blocks/);
    expect(refusal(withBlocks(['text'])).at).toEqual({ block: 0 });
    expect(refusal(withBlocks([paragraph('a', { style: 5 })])).message).toMatch(/the style given/);
    expect(refusal(withBlocks([paragraph('a', { runs: ['a'] })])).message).toMatch(
      /Run 1 of block 1/,
    );
    expect(refusal(withBlocks([{ kind: 'image' }])).at).toEqual({ block: 0 });
    const style = refusal(withBlocks([paragraph('a'), paragraph('b', { style: 'heading9' })]));
    expect(style.at).toEqual({ block: 1 });
    expect(style.message).toMatch(/title, heading1, heading2, body, note/);
    expect(refusal(withBlocks([paragraph('a', { runs: 'a' })])).message).toMatch(/runs/);
    expect(refusal(withBlocks([paragraph('a', { breakBefore: 'yes' })])).message).toMatch(
      /breakBefore/,
    );
    expect(
      refusal(withBlocks([{ kind: 'paragraph', style: 'body', runs: [{ text: 'a', bold: 1 }] }]))
        .message,
    ).toMatch(/bold/);
  });

  it('refuses text a run cannot carry, without repeating the text', () => {
    const secret = 'Confidential figure 42';
    for (const bad of [
      `${secret}\ttab`,
      `${secret}\nline`,
      `${secret}\u0000`,
      `${secret}\ud800`,
      `${secret}￿`,
      '',
      42,
    ]) {
      const error = refusal(withBlocks([paragraph('fine'), paragraph(bad)]));
      expect(error.at).toEqual({ block: 1 });
      expect(error.message).not.toContain(secret);
    }
    expect(refusal(withBlocks([paragraph('a\ud83d')])).message).toMatch(/lone surrogate/);
    expect(() =>
      writeDocument(withBlocks([paragraph('emoji 😀 and 日本語')]) as DocumentInput),
    ).not.toThrow();
  });

  it('refuses a table that is not a full grid inside the text width, and names the cell', () => {
    expect(refusal(withBlocks([table({ columnWidths: [] })])).message).toMatch(/1 to 63 columns/);
    expect(
      refusal(withBlocks([table({ columnWidths: Array(MAX_TABLE_COLUMNS + 1).fill(10) })])).at,
    ).toEqual({ block: 0 });
    expect(refusal(withBlocks([table({ columnWidths: [3000, 0] })])).message).toMatch(/column 2/);
    expect(refusal(withBlocks([table({ columnWidths: [6000, 4081] })])).message).toMatch(
      /wider than the 10080/,
    );
    expect(refusal(withBlocks([table({ rows: [] })])).message).toMatch(/at least one row/);
    const short = refusal(
      withBlocks([
        paragraph('a'),
        table({ rows: [[{ text: 'a' }, { text: 'b' }], [{ text: 'a' }]] }),
      ]),
    );
    expect(short.at).toEqual({ block: 1, row: 1 });
    expect(short.message).toMatch(/1 cells where the grid has 2/);
    expect(refusal(withBlocks([table({ rows: ['ab'] })])).message).toMatch(/0 cells where/);
    const cell = refusal(withBlocks([table({ rows: [[{ text: 'a' }, { text: 'b\tc' }]] })]));
    expect(cell.at).toEqual({ block: 0, row: 0, column: 1 });
    expect(
      refusal(withBlocks([table({ rows: [[{ text: 'a', align: 'center' }, { text: 'b' }]] })]))
        .message,
    ).toMatch(/left or right/);
    expect(
      refusal(withBlocks([table({ rows: [[{ text: 'a', bold: 'no' }, { text: 'b' }]] })])).message,
    ).toMatch(/bold/);
    expect(refusal(withBlocks([table({ rows: [['a', 'b']] })])).at).toEqual({
      block: 0,
      row: 0,
      column: 0,
    });
    expect(refusal(withBlocks([table({ headerRows: 2 })])).message).toMatch(/header rows/);
    expect(refusal(withBlocks([table({ headerRows: -1 })])).message).toMatch(/header rows/);
  });

  it('refuses two tables with nothing between them, which Word would join into one', () => {
    const error = refusal(withBlocks([table(), table()]));
    expect(error.at).toEqual({ block: 1 });
    expect(error.message).toMatch(/joins/);
    expect(() =>
      writeDocument(withBlocks([table(), paragraph('between'), table()]) as DocumentInput),
    ).not.toThrow();
  });
});
