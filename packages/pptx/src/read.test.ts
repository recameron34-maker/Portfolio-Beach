import { nodeInflateRaw } from '@pb/xlsx/node';
import { NS_RELATIONSHIPS_DOCUMENT } from '@pb/xlsx/opc';
import { encodeUtf8, writeZip } from '@pb/xlsx/package';
import { describe, expect, it } from 'vitest';
import { DeckError, type DeckErrorCode } from './errors.js';
import { SUMMARY } from './fixtures/summary.js';
import type { DeckInput, ShapeInput } from './input.js';
import { FIRST_SHAPE_ID, NAMESPACES } from './parts.js';
import { READ_LIMITS, readDeckLayout, type DeckLayout, type LayoutShape } from './read.js';
import { writeDeck } from './write.js';

const layoutOf = (bytes: Uint8Array, limits: object = {}) =>
  readDeckLayout(bytes, { inflateRaw: nodeInflateRaw, ...limits });

/** What the reader must give back for a deck this package wrote. */
function expected(input: DeckInput): DeckLayout {
  const rgb = (token: string | undefined): string | null =>
    token === undefined ? null : (input.colors[token] ?? null);
  return {
    size: { ...input.size },
    font: input.font,
    slides: input.slides.map((slide) => ({
      shapes: slide.shapes.map((shape, i): LayoutShape => {
        const paragraphs = (shape.kind === 'textBox' ? shape.paragraphs : []).map((p) => ({
          align: p.align ?? 'left',
          text: p.runs.map((r) => r.text).join(''),
          runs: p.runs.map((r) => ({
            text: r.text,
            size: r.size,
            bold: r.bold ?? false,
            color: rgb(r.color),
          })),
        }));
        return {
          id: FIRST_SHAPE_ID + i,
          name: shape.name,
          kind: shape.kind,
          offset: { ...shape.offset },
          extent: { ...shape.extent },
          fill: shape.kind === 'rectangle' ? rgb(shape.fill) : null,
          anchor: shape.kind === 'textBox' ? (shape.anchor ?? 'top') : null,
          text: paragraphs.map((p) => p.text).join('\n'),
          paragraphs,
        };
      }),
    })),
  };
}

const relationships = (...targets: [id: string, type: string, target: string][]): string =>
  '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
  targets
    .map(
      ([id, type, target]) =>
        `<Relationship Id="${id}" Type="${NS_RELATIONSHIPS_DOCUMENT}/${type}" Target="${target}"/>`,
    )
    .join('') +
  '</Relationships>';
const zip = (parts: Record<string, string>): Uint8Array =>
  writeZip(Object.entries(parts).map(([name, xml]) => ({ name, data: encodeUtf8(xml) })));
const slidePart = (tree: string): string =>
  `<p:sld ${NAMESPACES}><p:cSld><p:spTree>${tree}</p:spTree></p:cSld></p:sld>`;
const identity = (id: string, name: string, tag = 'Sp'): string =>
  `<p:nv${tag}Pr><p:cNvPr id="${id}" name="${name}"/></p:nv${tag}Pr>`;
const frame = (x: string, cx = '30'): string =>
  `<a:xfrm><a:off x="${x}" y="20"/><a:ext cx="${cx}" cy="40"/></a:xfrm>`;

/** A deck another program might have written: one slide holding the shape tree given. */
function foreign(tree: string, more: Record<string, string> = {}): Uint8Array {
  return zip({
    '_rels/.rels': relationships(['rId1', 'officeDocument', '/ppt/presentation.xml']),
    'ppt/presentation.xml': `<p:presentation ${NAMESPACES}><p:sldIdLst><p:sldId id="256" r:id="rId7"/></p:sldIdLst></p:presentation>`,
    'ppt/_rels/presentation.xml.rels': relationships(['rId7', 'slide', 'slides/slide1.xml']),
    'ppt/slides/slide1.xml': slidePart(tree),
    ...more,
  });
}

async function refusal(bytes: Uint8Array, code: DeckErrorCode, limits?: object) {
  const error = await layoutOf(bytes, limits).catch((e: unknown) => e);
  expect(error).toBeInstanceOf(DeckError);
  expect((error as DeckError).code).toBe(code);
  return (error as DeckError).message;
}

describe('readDeckLayout: a deck this package wrote (decision 0031, D8 and D22)', () => {
  it('returns the slide size, the font, and each shape with its id, offset, extent and text', async () => {
    const layout = await layoutOf(writeDeck(SUMMARY));
    expect(layout).toEqual(expected(SUMMARY));
    expect(layout.size).toEqual({ width: 12_192_000, height: 6_858_000 });
    expect(layout.font).toBe('Calibri');
    expect(
      layout.slides[0]?.shapes.map((s) => [s.id, s.name, s.offset?.x, s.extent?.width, s.text]),
    ).toEqual([
      [2, 'band', 0, 12_192_000, ''],
      [3, 'title', 457_200, 8_229_600, 'Brightkelp Example Trust'],
      [4, 'period', 8_686_800, 3_048_000, 'Quarter: Q3 2026'],
      [5, 'bar.1.frame', 457_200, 6_858_000, ''],
      [6, 'bar.1', 457_200, 4_114_800, ''],
      [7, 'bar.2', 457_200, 0, ''],
      [8, 'figure', 7_772_400, 3_962_400, '12,345,678.90\n\nEnd NAV, dollars'],
    ]);
    expect(layout.slides[1]?.shapes.map((s) => s.text)).toEqual([
      'Marrowstone & Sons <Holdings>',
      ' "Gross" figures; see ]]> the basis note ',
    ]);
  });

  it('shows a bar that grew as the same shape with another extent, and nothing else moved', async () => {
    const [first, second] = SUMMARY.slides;
    const grow = (shape: ShapeInput) =>
      shape.name === 'bar.1' ? { ...shape, extent: { ...shape.extent, width: 6_000_000 } } : shape;
    const grown: DeckInput = { ...SUMMARY, slides: [{ shapes: first!.shapes.map(grow) }, second!] };
    const before = (await layoutOf(writeDeck(SUMMARY))).slides[0]!.shapes;
    const after = (await layoutOf(writeDeck(grown))).slides[0]!.shapes;
    const bar = before.findIndex((shape) => shape.name === 'bar.1');
    expect(after[bar]).toEqual({ ...before[bar], extent: { width: 6_000_000, height: 342_900 } });
    expect(after.filter((_, i) => i !== bar)).toEqual(before.filter((_, i) => i !== bar));
  });
});

describe('readDeckLayout: a deck another program wrote', () => {
  it('reads the slides in the order the presentation lists them, wherever the parts are kept', async () => {
    const bytes = zip({
      '_rels/.rels': relationships(['rId1', 'officeDocument', 'deck/main.xml']),
      'deck/main.xml': `<p:presentation ${NAMESPACES}><p:sldIdLst><p:sldId id="300" r:id="rId2"/><p:sldId id="256" r:id="rId9"/></p:sldIdLst><p:sldSz cx="9144000" cy="6858000" type="screen4x3"/></p:presentation>`,
      'deck/_rels/main.xml.rels': relationships(
        ['rId9', 'slide', 'pages/a.xml'],
        ['rId2', 'slide', '/elsewhere/b.xml'],
        ['rId5', 'theme', 'look/t.xml'],
      ),
      'deck/pages/a.xml': slidePart(`<p:sp>${identity('2', 'first')}</p:sp>`),
      'elsewhere/b.xml': slidePart(`<p:sp>${identity('2', 'second')}</p:sp>`),
      'deck/look/t.xml':
        '<a:theme xmlns:a="x"><a:themeElements><a:fontScheme><a:majorFont><a:latin typeface="Gill"/></a:majorFont>' +
        '<a:minorFont><a:latin typeface="Brine Sans"/></a:minorFont></a:fontScheme></a:themeElements></a:theme>',
    });
    const layout = await layoutOf(bytes);
    expect(layout.size).toEqual({ width: 9_144_000, height: 6_858_000 });
    expect(layout.font).toBe('Brine Sans');
    expect(layout.slides.map((slide) => slide.shapes.map((s) => s.name))).toEqual([
      ['second'],
      ['first'],
    ]);
    expect(await layoutOf(foreign(''))).toEqual({
      size: null,
      font: null,
      slides: [{ shapes: [] }],
    });
  });

  it('reads what a shape states and no more: a kind, a frame, a fill and text outside the closed lists', async () => {
    const run = (properties: string, text: string) => `<a:r>${properties}<a:t>${text}</a:t></a:r>`;
    const tree =
      '<p:nvGrpSpPr><p:cNvPr id="1" name=""/></p:nvGrpSpPr><p:grpSpPr/>' +
      // A placeholder takes its frame from the layout: the slide states none.
      `<p:sp>${identity('2', 'Title 1')}<p:spPr/><p:txBody><a:bodyPr anchor="ctr"/>` +
      `<a:p><a:pPr algn="just"/>${run('<a:rPr sz="1300" b="true"><a:solidFill><a:schemeClr val="tx1"/></a:solidFill></a:rPr>', 'one')}<a:br/>` +
      `<a:fld type="slidenum"><a:t>7</a:t></a:fld></a:p>` +
      `<a:p>${run('<a:rPr sz="1200" b="0"><a:solidFill><a:srgbClr val="1f2a37"/></a:solidFill></a:rPr>', 'two')}${run('', ' three')}</a:p></p:txBody></p:sp>` +
      `<p:sp>${identity('3', 'round')}<p:spPr>${frame('-10')}<a:prstGeom prst="roundRect"/><a:gradFill/></p:spPr></p:sp>` +
      `<p:pic>${identity('4', 'logo', 'Pic')}<p:spPr>${frame('11')}</p:spPr></p:pic>` +
      `<p:graphicFrame>${identity('5', 'table', 'GraphicFrame')}<p:xfrm><a:off x="12" y="20"/><a:ext cx="30" cy="40"/></p:xfrm></p:graphicFrame>` +
      `<p:cxnSp>${identity('6', 'line', 'CxnSp')}<p:spPr>${frame('13', '0')}</p:spPr></p:cxnSp>` +
      `<p:sp><p:nvSpPr><p:cNvPr id="7"/><p:cNvSpPr txBox="true"/></p:nvSpPr><p:spPr>${frame('14')}<a:prstGeom prst="rect"/></p:spPr><p:txBody><a:bodyPr anchor="dist"/></p:txBody></p:sp>` +
      '<p:extLst/>';
    const shapes = (await layoutOf(foreign(tree))).slides[0]!.shapes;
    expect(shapes.map((s) => [s.id, s.name, s.kind, s.offset, s.extent, s.fill, s.anchor])).toEqual(
      [
        [2, 'Title 1', 'other', null, null, null, 'middle'],
        [3, 'round', 'other', { x: -10, y: 20 }, { width: 30, height: 40 }, null, null],
        [4, 'logo', 'other', { x: 11, y: 20 }, { width: 30, height: 40 }, null, null],
        [5, 'table', 'other', { x: 12, y: 20 }, { width: 30, height: 40 }, null, null],
        [6, 'line', 'other', { x: 13, y: 20 }, { width: 0, height: 40 }, null, null],
        [7, '', 'textBox', { x: 14, y: 20 }, { width: 30, height: 40 }, null, 'other'],
      ],
    );
    expect(shapes[0]?.text).toBe('one\n7\ntwo three');
    expect(shapes[0]?.paragraphs).toEqual([
      {
        align: 'other',
        text: 'one\n7',
        runs: [
          { text: 'one', size: null, bold: true, color: null },
          { text: '\n', size: null, bold: false, color: null },
          { text: '7', size: null, bold: false, color: null },
        ],
      },
      {
        align: 'left',
        text: 'two three',
        runs: [
          { text: 'two', size: 'body', bold: false, color: '1F2A37' },
          { text: ' three', size: null, bold: false, color: null },
        ],
      },
    ]);
    expect(shapes.slice(1).map((s) => s.paragraphs)).toEqual([[], [], [], [], []]);
  });
});

describe('readDeckLayout: what it refuses', () => {
  it('refuses a file that is not a deck, in words about a deck', async () => {
    expect(await refusal(encodeUtf8('plain text, not a zip'), 'not_zip')).toMatch(/\.pptx/);
    const ole = new Uint8Array(64);
    ole.set([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
    expect(await refusal(ole, 'encrypted')).toMatch(/PowerPoint/);
    const empty = zip({ 'other.xml': '<a/>' });
    expect(await refusal(empty, 'missing_part')).toMatch(/ppt\/presentation\.xml/);
    const wrongRoot = zip({ 'ppt/presentation.xml': '<workbook/>' });
    expect(await refusal(wrongRoot, 'malformed')).toMatch(/not a presentation part/);
    const lost = zip({
      'ppt/presentation.xml': `<p:presentation ${NAMESPACES}><p:sldIdLst><p:sldId id="256" r:id="rId7"/></p:sldIdLst></p:presentation>`,
      'ppt/_rels/presentation.xml.rels': relationships(['rId7', 'slide', 'slides/gone.xml']),
    });
    expect(await refusal(lost, 'missing_part')).toMatch(/ppt\/slides\/gone\.xml/);
    const unnamed = zip({
      'ppt/presentation.xml': `<p:presentation ${NAMESPACES}><p:sldIdLst><p:sldId id="256" r:id="rId8"/></p:sldIdLst></p:presentation>`,
    });
    expect(await refusal(unnamed, 'malformed')).toMatch(/slide 1 .* no relationship/);
    const notSlide = foreign('', { 'ppt/slides/slide1.xml': '<p:notes/>' });
    expect(await refusal(notSlide, 'malformed')).toMatch(/not a slide part/);
    const noTree = foreign('', { 'ppt/slides/slide1.xml': '<p:sld><p:cSld/></p:sld>' });
    expect(await refusal(noTree, 'malformed')).toMatch(/no shape tree/);
  });

  it('refuses what it would misread: a group, a choice of content, a measure or an id that is not whole', async () => {
    const group = `<p:grpSp><p:sp>${identity('3', 'inside')}</p:sp></p:grpSp>`;
    expect(await refusal(foreign(group), 'unsupported')).toMatch(/Slide 1 holds a p:grpSp/);
    const choice = '<mc:AlternateContent xmlns:mc="x"><mc:Choice/></mc:AlternateContent>';
    expect(await refusal(foreign(choice), 'unsupported')).toMatch(/mc:AlternateContent/);
    const shape = (id: string, x: string) =>
      `<p:sp>${identity(id, 'a')}<p:spPr>${frame(x)}</p:spPr></p:sp>`;
    expect(await refusal(foreign(shape('2', '1in')), 'malformed')).toMatch(
      /whole number of English Metric Units/,
    );
    expect(await refusal(foreign(shape('2', '1.5')), 'malformed')).toMatch(/a:off holds x="1\.5"/);
    expect(await refusal(foreign(shape('two', '1')), 'malformed')).toMatch(/has no whole id/);
    expect(await refusal(foreign('<p:sp><p:spPr/></p:sp>'), 'malformed')).toMatch(/no whole id/);
    const half = `<p:sp>${identity('2', 'a')}<p:spPr><a:xfrm><a:off x="1" y="2"/><a:ext cx="3"/></a:xfrm></p:spPr></p:sp>`;
    expect(await refusal(foreign(half), 'malformed')).toMatch(/a:ext holds no cy/);
    const size = foreign('', {
      'ppt/presentation.xml': `<p:presentation ${NAMESPACES}><p:sldSz cx="10in" cy="5"/></p:presentation>`,
    });
    expect(await refusal(size, 'malformed')).toMatch(/p:sldSz holds cx="10in"/);
    const theme = foreign('', {
      'ppt/_rels/presentation.xml.rels': relationships(['rId1', 'theme', 'theme/theme1.xml']),
      'ppt/theme/theme1.xml': '<a:styles/>',
    });
    expect(await refusal(theme, 'malformed')).toMatch(/not a theme part/);
  });

  it("holds every part to the limits, its own or the caller's", async () => {
    expect(READ_LIMITS).toEqual({
      maxDepth: 64,
      maxNodes: 1_000_000,
      maxPartBytes: 16_777_216,
      maxTotalPartBytes: 67_108_864,
    });
    expect(Object.isFrozen(READ_LIMITS)).toBe(true);
    const bytes = writeDeck(SUMMARY);
    expect(await refusal(bytes, 'too_large', { maxTotalPartBytes: 900 })).toMatch(
      /^The parts of the deck declare/,
    );
    expect(await refusal(bytes, 'too_large', { maxNodes: 20 })).toMatch(/more than 20/);
    expect(await refusal(bytes, 'too_large', { maxDepth: 3 })).toMatch(/deeper than 3/);
    expect(await refusal(bytes, 'too_large', { maxPartBytes: 100 })).toMatch(/more than the 100/);
  });
});
