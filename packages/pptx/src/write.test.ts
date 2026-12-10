import { createHash } from 'node:crypto';
import { nodeInflateRaw } from '@pb/xlsx/node';
import { childElements, firstChild } from '@pb/xlsx/opc';
import { parseXml, readZipDirectory, readZipEntry, type XmlElement } from '@pb/xlsx/package';
import { describe, expect, it } from 'vitest';
import { DeckError } from './errors.js';
import { SUMMARY } from './fixtures/summary.js';
import type { DeckInput } from './input.js';
import { slideXml } from './shapes.js';
import { MAX_SLIDE_SIDE, MIN_SLIDE_SIDE, writeDeck } from './write.js';

const decoder = new TextDecoder();

async function partText(bytes: Uint8Array, name: string): Promise<string> {
  const entry = readZipDirectory(bytes).get(name);
  if (!entry) throw new Error(`no part ${name}`);
  return decoder.decode(await readZipEntry(bytes, entry, nodeInflateRaw, 1 << 24));
}

async function part(bytes: Uint8Array, name: string): Promise<XmlElement> {
  return parseXml(await partText(bytes, name), { maxDepth: 32, maxNodes: 100_000, part: name });
}

const path = (root: XmlElement, ...steps: string[]): XmlElement | null =>
  steps.reduce<XmlElement | null>((at, step) => at && firstChild(at, step), root);

function refusal(input: unknown): DeckError {
  try {
    writeDeck(input as DeckInput);
  } catch (error) {
    expect(error).toBeInstanceOf(DeckError);
    expect((error as DeckError).code).toBe('invalid_input');
    return error as DeckError;
  }
  throw new Error('expected a DeckError');
}

describe('writeDeck: the package (decision 0031, D22)', () => {
  it('gives the same bytes for the same input, and those bytes are held', () => {
    const first = writeDeck(SUMMARY);
    const second = writeDeck(structuredClone(SUMMARY));
    expect(Buffer.from(first).equals(Buffer.from(second))).toBe(true);
    expect(createHash('sha256').update(first).digest('hex')).toBe(
      '11050dc13ce82cf7b5a6b0cc8c7280533da5d12bf316d9cae644480fb58a5861',
    );
  });

  it('holds the parts a deck needs, each named by its content type and reached by a relationship', async () => {
    const bytes = writeDeck(SUMMARY);
    expect([...readZipDirectory(bytes).keys()]).toEqual([
      '[Content_Types].xml',
      '_rels/.rels',
      'ppt/presentation.xml',
      'ppt/_rels/presentation.xml.rels',
      'ppt/presProps.xml',
      'ppt/theme/theme1.xml',
      'ppt/slideMasters/slideMaster1.xml',
      'ppt/slideMasters/_rels/slideMaster1.xml.rels',
      'ppt/slideLayouts/slideLayout1.xml',
      'ppt/slideLayouts/_rels/slideLayout1.xml.rels',
      'ppt/slides/slide1.xml',
      'ppt/slides/_rels/slide1.xml.rels',
      'ppt/slides/slide2.xml',
      'ppt/slides/_rels/slide2.xml.rels',
    ]);
    const types = await part(bytes, '[Content_Types].xml');
    expect(
      childElements(types, 'Override').map((o) => [
        o.attributes.PartName,
        o.attributes.ContentType?.replace('application/vnd.openxmlformats-officedocument.', ''),
      ]),
    ).toEqual([
      ['/ppt/presentation.xml', 'presentationml.presentation.main+xml'],
      ['/ppt/presProps.xml', 'presentationml.presProps+xml'],
      ['/ppt/theme/theme1.xml', 'theme+xml'],
      ['/ppt/slideMasters/slideMaster1.xml', 'presentationml.slideMaster+xml'],
      ['/ppt/slideLayouts/slideLayout1.xml', 'presentationml.slideLayout+xml'],
      ['/ppt/slides/slide1.xml', 'presentationml.slide+xml'],
      ['/ppt/slides/slide2.xml', 'presentationml.slide+xml'],
    ]);
    const relationships = async (name: string) =>
      childElements(await part(bytes, name), 'Relationship').map((r) => [
        r.attributes.Id,
        r.attributes.Type?.split('/').pop(),
        r.attributes.Target,
      ]);
    expect(await relationships('_rels/.rels')).toEqual([
      ['rId1', 'officeDocument', 'ppt/presentation.xml'],
    ]);
    expect(await relationships('ppt/_rels/presentation.xml.rels')).toEqual([
      ['rId1', 'slideMaster', 'slideMasters/slideMaster1.xml'],
      ['rId2', 'presProps', 'presProps.xml'],
      ['rId3', 'theme', 'theme/theme1.xml'],
      ['rId4', 'slide', 'slides/slide1.xml'],
      ['rId5', 'slide', 'slides/slide2.xml'],
    ]);
    expect(await relationships('ppt/slideMasters/_rels/slideMaster1.xml.rels')).toEqual([
      ['rId1', 'slideLayout', '../slideLayouts/slideLayout1.xml'],
      ['rId2', 'theme', '../theme/theme1.xml'],
    ]);
    expect(await relationships('ppt/slideLayouts/_rels/slideLayout1.xml.rels')).toEqual([
      ['rId1', 'slideMaster', '../slideMasters/slideMaster1.xml'],
    ]);
    for (const slide of [1, 2]) {
      expect(await relationships(`ppt/slides/_rels/slide${slide}.xml.rels`)).toEqual([
        ['rId1', 'slideLayout', '../slideLayouts/slideLayout1.xml'],
      ]);
    }
    expect((await part(bytes, 'ppt/theme/theme1.xml')).name).toBe('a:theme');
  });

  it('holds no timestamp, no application name, no author and no notes', async () => {
    const bytes = writeDeck(SUMMARY);
    const names = [...readZipDirectory(bytes).keys()];
    expect(
      names.filter((n) => /docProps|core|app\.xml|notes|comment|media|chart/i.test(n)),
    ).toEqual([]);
    for (const name of names) {
      const text = await partText(bytes, name);
      expect(text, name).not.toMatch(/<Application>|AppVersion|dcterms|lastModifiedBy|creator/);
      expect(text, name).not.toMatch(/\d{4}-\d{2}-\d{2}T|PowerPoint|Microsoft|creationId/);
    }
    // The local header of the first entry: time 00:00:00, date 1980-01-01 (decision 0011).
    expect([...bytes.slice(10, 14)]).toEqual([0x00, 0x00, 0x21, 0x00]);
  });
});

describe('writeDeck: the presentation part', () => {
  it('states the one slide size, the notes size the schema asks for, and each slide under its own id', async () => {
    const root = await part(writeDeck(SUMMARY), 'ppt/presentation.xml');
    expect(childElements(root, 'sldSz').map((s) => s.attributes)).toEqual([
      { cx: '12192000', cy: '6858000' },
    ]);
    expect(firstChild(root, 'notesSz')?.attributes).toEqual({ cx: '6858000', cy: '9144000' });
    expect(path(root, 'sldMasterIdLst', 'sldMasterId')?.attributes).toEqual({
      id: '2147483648',
      'r:id': 'rId1',
    });
    // A slide id is from 256 and unique in the deck; its relationship names the slide's part.
    expect(
      childElements(firstChild(root, 'sldIdLst')!, 'sldId').map((slide) => slide.attributes),
    ).toEqual([
      { id: '256', 'r:id': 'rId4' },
      { id: '257', 'r:id': 'rId5' },
    ]);
  });

  it('writes each slide as `slideXml` gives it, under the size, font and colours of the deck', async () => {
    const three = { ...SUMMARY, font: 'Brine Sans', slides: [...SUMMARY.slides, { shapes: [] }] };
    const bytes = writeDeck(three);
    const context = {
      ...three.size,
      font: three.font,
      colors: new Map(Object.entries(three.colors)),
    };
    for (const [i, slide] of three.slides.entries()) {
      const text = await partText(bytes, `ppt/slides/slide${i + 1}.xml`);
      expect(text).toBe(slideXml(slide, i, context));
      expect(text.includes('typeface="Brine Sans"')).toBe(i < 2);
    }
    const narrow = { ...SUMMARY, size: { width: 9_144_000, height: 6_858_000 } };
    expect(refusal(narrow).message).toMatch(
      /^Shape 1 of slide 1 needs an extent no larger than the slide/,
    );
  });
});

describe('writeDeck: what it refuses', () => {
  it('refuses a deck without a slide size, a font, colours or a slide', () => {
    expect(refusal(null).message).toMatch(/a slide size, a font, its colours and its slides/);
    const size = (more: object) => refusal({ ...SUMMARY, size: { ...SUMMARY.size, ...more } });
    expect(size({ width: MIN_SLIDE_SIDE - 1 }).message).toMatch(/slide width/);
    expect(size({ height: MAX_SLIDE_SIDE + 1 }).message).toMatch(/slide height/);
    expect(size({ width: 9_144_000.5 }).message).toMatch(/whole number of English Metric Units/);
    expect(refusal({ ...SUMMARY, size: [1, 2] }).message).toMatch(/slide size/);
    expect([MIN_SLIDE_SIDE, MAX_SLIDE_SIDE]).toEqual([914_400, 51_206_400]);
    for (const font of ['', 'x'.repeat(32), 'Bad\u0001Font', 7]) {
      expect(refusal({ ...SUMMARY, font }).message).toMatch(/font/);
    }
    for (const slides of [undefined, 'none', []]) {
      expect(refusal({ ...SUMMARY, slides }).message).toMatch(/at least one slide/);
    }
    expect(refusal({ ...SUMMARY, slides: ['one'] }).at).toEqual({ slide: 0 });
    expect(refusal({ ...SUMMARY, slides: [{ shapes: 'none' }] }).message).toMatch(/list of shapes/);
  });

  it('refuses a colour that is not six hexadecimal digits in capitals, and names its token', () => {
    for (const rgb of ['#1F2A37', '1f2a37', '1F2A3', 'navy', 123456]) {
      expect(refusal({ ...SUMMARY, colors: { ...SUMMARY.colors, odd: rgb } }).message).toMatch(
        /The colour "odd" must be six hexadecimal digits in capitals/,
      );
    }
    expect(refusal({ ...SUMMARY, colors: ['1F2A37'] }).message).toMatch(/colours/);
    expect(refusal({ ...SUMMARY, colors: { '': '1F2A37' } }).message).toMatch(/token/);
  });
});
