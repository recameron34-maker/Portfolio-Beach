import { nodeInflateRaw } from '@pb/xlsx/node';
import { encodeUtf8, writeZip } from '@pb/xlsx/package';
import { describe, expect, it } from 'vitest';
import { DocumentError, type DocumentErrorCode } from './errors.js';
import { QUARTERLY } from './fixtures/quarterly.js';
import { READ_LIMITS, readDocumentLayout, type DocumentLayout, type LayoutBlock } from './read.js';
import { NS_WORD } from './styles.js';
import { writeDocument, type DocumentInput } from './write.js';

const layoutOf = (bytes: Uint8Array, limits: object = {}) =>
  readDocumentLayout(bytes, { inflateRaw: nodeInflateRaw, ...limits });

/** What the reader must give back for a document this package wrote. */
function expected(input: DocumentInput): DocumentLayout {
  return {
    page: structuredClone(input.page),
    font: input.font,
    blocks: input.blocks.map((block): LayoutBlock => {
      if (block.kind === 'paragraph') {
        return {
          kind: 'paragraph',
          style: block.style,
          breakBefore: block.breakBefore ?? false,
          text: block.runs.map((r) => r.text).join(''),
          runs: block.runs.map((r) => ({ text: r.text, bold: r.bold ?? false })),
        };
      }
      return {
        kind: 'table',
        columnWidths: [...block.columnWidths],
        headerRows: block.headerRows ?? 0,
        rows: block.rows.map((row) =>
          row.map((cell, c) => ({
            text: cell.text,
            align: cell.align ?? 'left',
            bold: (cell.bold ?? false) && cell.text !== '',
            width: block.columnWidths[c] ?? null,
          })),
        ),
      };
    }),
  };
}

const RELS =
  '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
  '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="/word/document.xml"/>' +
  '</Relationships>';

/** A document another program might have written: the body given, and the styles part if any. */
function foreign(body: string, styles?: string, more: Record<string, string> = {}): Uint8Array {
  const parts: Record<string, string> = {
    '_rels/.rels': RELS,
    'word/document.xml': `<w:document xmlns:w="${NS_WORD}"><w:body>${body}</w:body></w:document>`,
    ...(styles === undefined
      ? {}
      : { 'word/styles.xml': `<w:styles xmlns:w="${NS_WORD}">${styles}</w:styles>` }),
    ...more,
  };
  return writeZip(Object.entries(parts).map(([name, xml]) => ({ name, data: encodeUtf8(xml) })));
}

async function refusal(bytes: Uint8Array, code: DocumentErrorCode, limits?: object) {
  const error = await layoutOf(bytes, limits).catch((e: unknown) => e);
  expect(error).toBeInstanceOf(DocumentError);
  expect((error as DocumentError).code).toBe(code);
  return (error as DocumentError).message;
}

describe('readDocumentLayout: a document this package wrote (decision 0031, D8 and D22)', () => {
  it('returns the page size, the font, the block order, each table grid and the text of each block', async () => {
    const layout = await layoutOf(writeDocument(QUARTERLY));
    expect(layout).toEqual(expected(QUARTERLY));
    expect(layout.page).toEqual({
      width: 12240,
      height: 15840,
      margins: { top: 1440, right: 1080, bottom: 1440, left: 1080 },
    });
    expect(layout.blocks.map((b) => b.kind)).toEqual([
      'paragraph',
      'paragraph',
      'paragraph',
      'table',
      'paragraph',
      'paragraph',
      'paragraph',
    ]);
    const table = layout.blocks[3];
    expect(table?.kind === 'table' && table.columnWidths).toEqual([2400, 4680, 3000]);
    expect(table?.kind === 'table' && table.rows[1]?.map((c) => c.text)).toEqual([
      'INV-0001',
      'Marrowstone & Sons <Holdings>',
      '12,345,678.90',
    ]);
    const notes = layout.blocks[5];
    expect(notes?.kind === 'paragraph' && notes.text).toBe(
      ' "Gross" figures; see ]]> the basis note ',
    );
  });

  it('reads back a landscape page, a document with no blocks and text outside the basic plane', async () => {
    const input: DocumentInput = {
      page: { width: 16838, height: 11906, margins: { top: 720, right: 0, bottom: 0, left: 720 } },
      font: 'Aptos & "Co"',
      blocks: [],
    };
    expect(await layoutOf(writeDocument(input))).toEqual(expected(input));
    const text: DocumentInput = {
      ...input,
      blocks: [{ kind: 'paragraph', style: 'note', runs: [{ text: 'emoji 😀 and 日本語' }] }],
    };
    expect(await layoutOf(writeDocument(text))).toEqual(expected(text));
  });
});

describe('readDocumentLayout: a document another program wrote', () => {
  it('gives a paragraph with no style the default style of the styles part, and names the font', async () => {
    const styles =
      '<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Georgia"/></w:rPr></w:rPrDefault></w:docDefaults>' +
      '<w:style w:type="character" w:default="1" w:styleId="Font"/>' +
      '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"/>';
    const body =
      '<w:p><w:r><w:t>plain</w:t></w:r></w:p>' +
      '<w:p><w:pPr><w:pStyle w:val="Quote"/><w:pageBreakBefore w:val="0"/></w:pPr></w:p>';
    const layout = await layoutOf(foreign(body, styles));
    expect(layout.font).toBe('Georgia');
    expect(layout.page).toBeNull();
    expect(layout.blocks).toEqual([
      {
        kind: 'paragraph',
        style: 'body',
        breakBefore: false,
        text: 'plain',
        runs: [{ text: 'plain', bold: false }],
      },
      { kind: 'paragraph', style: null, breakBefore: false, text: '', runs: [] },
    ]);
    const bare = await layoutOf(foreign('<w:p/><w:sectPr/>'));
    expect(bare).toEqual({
      page: null,
      font: null,
      blocks: [{ kind: 'paragraph', style: null, breakBefore: false, text: '', runs: [] }],
    });
  });

  it('reads a run wherever the paragraph holds it, a tab and a break as characters, and bold only when it is on', async () => {
    const body =
      '<w:bookmarkStart w:id="0" w:name="mark"/>' +
      '<w:p><w:pPr><w:pageBreakBefore/></w:pPr>' +
      '<w:r><w:rPr><w:b w:val="0"/></w:rPr><w:t>a</w:t><w:tab/><w:t>b</w:t><w:br/></w:r>' +
      '<w:hyperlink><w:r><w:rPr><w:b w:val="true"/></w:rPr><w:t>link</w:t></w:r></w:hyperlink>' +
      '<w:r><w:rPr><w:i/></w:rPr><w:cr/><w:drawing/></w:r></w:p>';
    expect((await layoutOf(foreign(body))).blocks).toEqual([
      {
        kind: 'paragraph',
        style: null,
        breakBefore: true,
        text: 'a\tb\nlink\n',
        runs: [
          { text: 'a\tb\n', bold: false },
          { text: 'link', bold: true },
          { text: '\n', bold: false },
        ],
      },
    ]);
  });

  it('reads a table as it stands: a grid, header rows from the top, each cell its paragraphs, alignment and width', async () => {
    const cell = (inner: string, properties = '') =>
      `<w:tc><w:tcPr>${properties}</w:tcPr>${inner}</w:tc>`;
    const p = (text: string, jc = '') =>
      `<w:p><w:pPr>${jc && `<w:jc w:val="${jc}"/>`}</w:pPr><w:r><w:rPr><w:b/></w:rPr><w:t>${text}</w:t></w:r></w:p>`;
    const body =
      '<w:tbl><w:tblGrid><w:gridCol w:w="100"/><w:gridCol w:w="200"/><w:gridCol/></w:tblGrid>' +
      `<w:tr><w:trPr><w:tblHeader/></w:trPr>${cell(p('one') + p('two'), '<w:tcW w:w="100" w:type="dxa"/>')}${cell(p('end', 'end'), '<w:tcW w:w="200"/>')}${cell(p('mid', 'center'), '<w:tcW w:w="0" w:type="auto"/>')}</w:tr>` +
      `<w:tr>${cell(p('start', 'start'))}</w:tr>` +
      `<w:tr><w:trPr><w:tblHeader/></w:trPr>${cell('<w:p/>')}</w:tr></w:tbl>`;
    expect((await layoutOf(foreign(body))).blocks).toEqual([
      {
        kind: 'table',
        columnWidths: [100, 200, null],
        headerRows: 1,
        rows: [
          [
            { text: 'one\ntwo', align: 'left', bold: true, width: 100 },
            { text: 'end', align: 'right', bold: true, width: 200 },
            { text: 'mid', align: 'other', bold: true, width: null },
          ],
          [{ text: 'start', align: 'left', bold: true, width: null }],
          [{ text: '', align: 'left', bold: false, width: null }],
        ],
      },
    ]);
  });

  it('finds the main part and the styles by their relationships, wherever they are kept', async () => {
    const rels = RELS.replace('/word/document.xml', 'doc/main.xml');
    const styleRels =
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId9" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="look/s.xml"/></Relationships>';
    const bytes = writeZip(
      Object.entries({
        '_rels/.rels': rels,
        'doc/main.xml': `<w:document xmlns:w="${NS_WORD}"><w:body><w:p><w:pPr><w:pStyle w:val="Title"/></w:pPr></w:p></w:body></w:document>`,
        'doc/_rels/main.xml.rels': styleRels,
        'doc/look/s.xml': `<w:styles xmlns:w="${NS_WORD}"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Gill"/></w:rPr></w:rPrDefault></w:docDefaults></w:styles>`,
      }).map(([name, xml]) => ({ name, data: encodeUtf8(xml) })),
    );
    const layout = await layoutOf(bytes);
    expect(layout.font).toBe('Gill');
    expect(layout.blocks[0]).toMatchObject({ style: 'title' });
  });
});

describe('readDocumentLayout: what it refuses', () => {
  it('refuses a file that is not a document, in words about a document', async () => {
    expect(await refusal(encodeUtf8('plain text, not a zip'), 'not_zip')).toMatch(/\.docx/);
    const ole = new Uint8Array(64);
    ole.set([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
    expect(await refusal(ole, 'encrypted')).toMatch(/Word/);
    const empty = writeZip([{ name: 'other.xml', data: encodeUtf8('<a/>') }]);
    expect(await refusal(empty, 'missing_part')).toMatch(/word\/document\.xml/);
    expect(await layoutOf(foreign(''))).toEqual({ page: null, font: null, blocks: [] });
    const wrongRoot = writeZip([{ name: 'word/document.xml', data: encodeUtf8('<workbook/>') }]);
    expect(await refusal(wrongRoot, 'malformed')).toMatch(/not a main document part/);
    const noBody = writeZip([{ name: 'word/document.xml', data: encodeUtf8('<w:document/>') }]);
    expect(await refusal(noBody, 'malformed')).toMatch(/no body/);
    const badStyles = foreign('<w:p/>', undefined, { 'word/styles.xml': '<w:fonts/>' });
    expect(await refusal(badStyles, 'malformed')).toMatch(/not a styles part/);
  });

  it('refuses what it would misread: a content control, a table in a cell, a second section, a measure that is not whole', async () => {
    expect(
      await refusal(foreign('<w:sdt><w:sdtContent><w:p/></w:sdtContent></w:sdt>'), 'unsupported'),
    ).toMatch(/w:sdt/);
    const nested = '<w:tbl><w:tr><w:tc><w:tbl/><w:p/></w:tc></w:tr></w:tbl>';
    expect(await refusal(foreign(nested), 'unsupported')).toMatch(/table inside a cell/);
    const sections = '<w:p><w:pPr><w:sectPr/></w:pPr></w:p><w:sectPr/>';
    expect(await refusal(foreign(sections), 'unsupported')).toMatch(/more than one section/);
    const inches = '<w:sectPr><w:pgSz w:w="8.5in" w:h="15840"/></w:sectPr>';
    expect(await refusal(foreign(inches), 'malformed')).toMatch(/whole number of twentieths/);
    const noMargin = '<w:sectPr><w:pgSz w:w="100" w:h="100"/><w:pgMar w:top="1"/></w:sectPr>';
    expect(await refusal(foreign(noMargin), 'malformed')).toMatch(/w:pgMar holds no right/);
    const noHeight = '<w:sectPr><w:pgSz w:w="100"/></w:sectPr>';
    expect(await refusal(foreign(noHeight), 'malformed')).toMatch(/w:pgSz holds no h/);
  });

  it("holds every part to the limits, its own or the caller's", async () => {
    expect(READ_LIMITS).toEqual({
      maxDepth: 64,
      maxNodes: 1_000_000,
      maxPartBytes: 16_777_216,
      maxTotalPartBytes: 67_108_864,
    });
    expect(Object.isFrozen(READ_LIMITS)).toBe(true);
    const bytes = writeDocument(QUARTERLY);
    expect(await refusal(bytes, 'too_large', { maxTotalPartBytes: 900 })).toMatch(
      /^The parts of the document declare/,
    );
    expect(await refusal(bytes, 'too_large', { maxNodes: 20 })).toMatch(/more than 20/);
    expect(await refusal(bytes, 'too_large', { maxDepth: 3 })).toMatch(/deeper than 3/);
    expect(await refusal(bytes, 'too_large', { maxPartBytes: 100 })).toMatch(/more than the 100/);
  });
});
