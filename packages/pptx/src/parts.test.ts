import { attribute, childElements, firstChild, NS_RELATIONSHIPS_DOCUMENT } from '@pb/xlsx/opc';
import { parseXml, type XmlElement } from '@pb/xlsx/package';
import { describe, expect, it } from 'vitest';
import {
  FIRST_SHAPE_ID,
  LAYOUT_ID,
  MASTER_ID,
  NAMESPACES,
  NS_DRAWING,
  NS_PRESENTATION,
  PRESENTATION_PROPERTIES_XML,
  SHAPE_TREE_HEAD,
  SLIDE_LAYOUT_XML,
  SLIDE_MASTER_XML,
  themeXml,
} from './parts.js';
import { TEXT_SIZES, isTextSize, textSizeNamed, textSizeOf } from './sizes.js';

const parse = (xml: string): XmlElement =>
  parseXml(xml, { maxDepth: 16, maxNodes: 10_000, part: 'part' });
const names = (element: XmlElement | null | undefined): string[] =>
  (element?.children ?? []).map((c) => (c as XmlElement).name);
const path = (root: XmlElement, ...steps: string[]): XmlElement | null =>
  steps.reduce<XmlElement | null>((at, step) => at && firstChild(at, step), root);

describe('the closed list of text sizes (decision 0031, D22)', () => {
  it('is five sizes, each a different whole number of hundredths of a point the standard allows', () => {
    expect(TEXT_SIZES).toEqual(['title', 'heading', 'figure', 'body', 'small']);
    expect(TEXT_SIZES.map(textSizeOf)).toEqual([2800, 1800, 2400, 1200, 1000]);
    for (const name of TEXT_SIZES) {
      expect(textSizeNamed(textSizeOf(name))).toBe(name);
      expect(textSizeOf(name)).toBeGreaterThanOrEqual(100);
      expect(textSizeOf(name)).toBeLessThanOrEqual(400_000);
    }
    expect(textSizeNamed(1300)).toBeNull();
    expect([isTextSize('body'), isTextSize('huge'), isTextSize(1200)]).toEqual([
      true,
      false,
      false,
    ]);
  });
});

describe('the parts every deck holds unchanged (decision 0031, D22)', () => {
  it('declares the three namespaces and starts a shape tree with the group that is the slide, id 1', () => {
    expect(NAMESPACES).toBe(
      `xmlns:a="${NS_DRAWING}" xmlns:r="${NS_RELATIONSHIPS_DOCUMENT}" xmlns:p="${NS_PRESENTATION}"`,
    );
    const tree = parse(`<p:spTree ${NAMESPACES}>${SHAPE_TREE_HEAD}</p:spTree>`);
    expect(names(tree)).toEqual(['p:nvGrpSpPr', 'p:grpSpPr']);
    expect(path(tree, 'nvGrpSpPr', 'cNvPr')?.attributes).toEqual({ id: '1', name: '' });
    expect(FIRST_SHAPE_ID).toBe(2);
  });

  it('writes a theme that names the font once for headings and once for body, and embeds none', () => {
    const theme = parse(themeXml('Brine & "Salt" Sans'));
    expect(theme.name).toBe('a:theme');
    expect(theme.attributes.name).toBe('Plain');
    const elements = firstChild(theme, 'themeElements');
    expect(names(elements)).toEqual(['a:clrScheme', 'a:fontScheme', 'a:fmtScheme']);
    for (const which of ['majorFont', 'minorFont']) {
      const font = path(theme, 'themeElements', 'fontScheme', which);
      expect(names(font)).toEqual(['a:latin', 'a:ea', 'a:cs']);
      expect(font && attribute(firstChild(font, 'latin')!, 'typeface')).toBe('Brine & "Salt" Sans');
    }
    expect(themeXml('Calibri')).not.toMatch(/embed|panose|Office/i);
  });

  it('gives the theme the twelve colour slots the standard asks for, in black, white and grey only', () => {
    const scheme = path(parse(themeXml('Calibri')), 'themeElements', 'clrScheme');
    expect(names(scheme)).toEqual(
      'dk1 lt1 dk2 lt2 accent1 accent2 accent3 accent4 accent5 accent6 hlink folHlink'
        .split(' ')
        .map((slot) => `a:${slot}`),
    );
    const values = (scheme?.children ?? []).map((slot) =>
      attribute(firstChild(slot as XmlElement, 'srgbClr')!, 'val'),
    );
    expect(new Set(values)).toEqual(new Set(['000000', 'FFFFFF', '808080']));
    expect(values.slice(0, 2)).toEqual(['000000', 'FFFFFF']);
  });

  it('gives the format scheme three of each style, the fewest the schema accepts', () => {
    const format = path(parse(themeXml('Calibri')), 'themeElements', 'fmtScheme');
    expect(names(format)).toEqual([
      'a:fillStyleLst',
      'a:lnStyleLst',
      'a:effectStyleLst',
      'a:bgFillStyleLst',
    ]);
    for (const list of format?.children ?? [])
      expect((list as XmlElement).children).toHaveLength(3);
  });

  it('writes one master on a white ground with the colour map, and one blank layout under it', () => {
    const master = parse(SLIDE_MASTER_XML);
    expect(names(master)).toEqual(['p:cSld', 'p:clrMap', 'p:sldLayoutIdLst', 'p:txStyles']);
    expect(names(firstChild(master, 'cSld'))).toEqual(['p:bg', 'p:spTree']);
    expect(path(master, 'cSld', 'bg', 'bgPr', 'solidFill', 'schemeClr')?.attributes.val).toBe(
      'bg1',
    );
    expect(firstChild(master, 'clrMap')?.attributes).toMatchObject({ bg1: 'lt1', tx1: 'dk1' });
    expect(Object.keys(firstChild(master, 'clrMap')?.attributes ?? {})).toHaveLength(12);
    const layouts = childElements(firstChild(master, 'sldLayoutIdLst')!, 'sldLayoutId');
    expect(layouts.map((l) => l.attributes)).toEqual([{ id: String(LAYOUT_ID), 'r:id': 'rId1' }]);
    // Master and layout ids share one range, from 2147483648, and no two may be the same.
    expect([MASTER_ID, LAYOUT_ID]).toEqual([2_147_483_648, 2_147_483_649]);

    const layout = parse(SLIDE_LAYOUT_XML);
    expect(layout.attributes.type).toBe('blank');
    expect(names(layout)).toEqual(['p:cSld', 'p:clrMapOvr']);
    expect(names(path(layout, 'cSld', 'spTree'))).toEqual(['p:nvGrpSpPr', 'p:grpSpPr']);
    expect(names(firstChild(layout, 'clrMapOvr'))).toEqual(['a:masterClrMapping']);
  });

  it('writes a presentation properties part that states nothing', () => {
    const properties = parse(PRESENTATION_PROPERTIES_XML);
    expect(properties.name).toBe('p:presentationPr');
    expect(properties.children).toEqual([]);
  });
});
