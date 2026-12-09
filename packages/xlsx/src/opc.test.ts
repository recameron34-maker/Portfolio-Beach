import { describe, expect, it } from 'vitest';
import { WorkbookError } from './errors.js';
import { nodeInflateRaw } from './node.js';
import * as opc from './opc.js';
import { encodeUtf8, parseXml, writeZip } from './package.js';

const LIMITS = { maxDepth: 8, maxNodes: 100, maxPartBytes: 1024, maxTotalPartBytes: 60 };
const archive = writeZip([
  { name: 'a.xml', data: encodeUtf8('<a><b r:id="rId1" id="x">text</b></a>') },
  { name: 'b.xml', data: encodeUtf8('<b>second part, past the budget</b>') },
]);

describe('@pb/xlsx/opc (decision 0031, D22)', () => {
  it('exposes what a second Office package shares, and nothing else', () => {
    expect(Object.keys(opc).sort()).toEqual([
      'NS_RELATIONSHIPS_DOCUMENT',
      'XML_DECLARATION',
      'attribute',
      'childElements',
      'contentTypesXml',
      'decodeUtf8',
      'firstChild',
      'isElement',
      'isRecord',
      'isWhole',
      'isXmlChar',
      'localName',
      'oneLineProblem',
      'partReader',
      'readRelationships',
      'relationshipsPathOf',
      'relationshipsXml',
      'resolvePartPath',
      'textOf',
    ]);
    expect(opc.relationshipsPathOf('word/document.xml')).toBe('word/_rels/document.xml.rels');
  });

  it('reads parts under one byte budget and names the kind of file in the refusal', async () => {
    const readPart = opc.partReader(archive, nodeInflateRaw, LIMITS, 'document');
    expect(await readPart('missing.xml')).toBeNull();
    const root = await readPart('a.xml');
    expect(root && opc.textOf(opc.firstChild(root, 'b')!)).toBe('text');
    const refused = await readPart('b.xml').catch((error: unknown) => error);
    expect(refused).toBeInstanceOf(WorkbookError);
    expect((refused as WorkbookError).code).toBe('too_large');
    expect((refused as WorkbookError).message).toMatch(
      /^The parts of the document declare \d+ bytes together, more than the 60 the reader accepts$/,
    );
  });

  it('writes the two parts every Office file holds, and reads its own relationships back', () => {
    const types = opc.contentTypesXml([['/ppt/presentation.xml', 'application/x-example+xml']]);
    expect(types).toBe(
      `${opc.XML_DECLARATION}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
        '<Default Extension="xml" ContentType="application/xml"/>' +
        '<Override PartName="/ppt/presentation.xml" ContentType="application/x-example+xml"/></Types>',
    );
    const xml = opc.relationshipsXml([
      ['slideMaster', 'slideMasters/slideMaster1.xml'],
      ['slide', 'slides/slide1.xml'],
    ]);
    expect(
      opc.readRelationships(parseXml(xml, { maxDepth: 4, maxNodes: 10, part: 'rels' }), 'rels'),
    ).toEqual([
      {
        id: 'rId1',
        type: `${opc.NS_RELATIONSHIPS_DOCUMENT}/slideMaster`,
        target: 'slideMasters/slideMaster1.xml',
      },
      { id: 'rId2', type: `${opc.NS_RELATIONSHIPS_DOCUMENT}/slide`, target: 'slides/slide1.xml' },
    ]);
  });

  it('says why a value is not one line of text, and checks an input found rather than typed', () => {
    expect(opc.oneLineProblem('Tidewater Synthetic Fund II')).toBeNull();
    expect(opc.oneLineProblem('')).toBeNull();
    expect(opc.oneLineProblem(7)).toBe('is not text');
    expect(opc.oneLineProblem('a\tb')).toMatch(/tab or a line break/);
    expect(opc.oneLineProblem('a\nb')).toMatch(/tab or a line break/);
    expect(opc.oneLineProblem('a\u0001b')).toBe('holds a control character');
    expect(opc.oneLineProblem('a\ud800b')).toMatch(/lone surrogate/);
    expect(opc.oneLineProblem('a\ufffeb')).toBe('holds a character XML does not allow');
    expect(opc.oneLineProblem('a\u{1F30A}b')).toBeNull();
    expect([opc.isRecord({}), opc.isRecord([]), opc.isRecord(null)]).toEqual([true, false, false]);
    expect([opc.isWhole(3, 1, 3), opc.isWhole(4, 1, 3), opc.isWhole(1.5, 1, 3)]).toEqual([
      true,
      false,
      false,
    ]);
    expect(opc.isWhole('2', 1, 3)).toBe(false);
  });
});
