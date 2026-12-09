import { describe, expect, it } from 'vitest';
import { WorkbookError } from './errors.js';
import { nodeInflateRaw } from './node.js';
import * as opc from './opc.js';
import { encodeUtf8, writeZip } from './package.js';

const LIMITS = { maxDepth: 8, maxNodes: 100, maxPartBytes: 1024, maxTotalPartBytes: 60 };
const archive = writeZip([
  { name: 'a.xml', data: encodeUtf8('<a><b r:id="rId1" id="x">text</b></a>') },
  { name: 'b.xml', data: encodeUtf8('<b>second part, past the budget</b>') },
]);

describe('@pb/xlsx/opc (decision 0031, D22)', () => {
  it('exposes what a second Office package shares, and nothing else', () => {
    expect(Object.keys(opc).sort()).toEqual([
      'XML_DECLARATION',
      'attribute',
      'childElements',
      'decodeUtf8',
      'firstChild',
      'isElement',
      'isXmlChar',
      'localName',
      'partReader',
      'readRelationships',
      'relationshipsPathOf',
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
});
