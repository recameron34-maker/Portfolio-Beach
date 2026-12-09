import { childElements, firstChild, textOf } from '@pb/xlsx/opc';
import { parseXml, type XmlElement } from '@pb/xlsx/package';
import { describe, expect, it } from 'vitest';
import { DeckError } from './errors.js';
import { SUMMARY } from './fixtures/summary.js';
import { TEXT_INSET, slideXml, type SlideContext } from './shapes.js';

const CONTEXT: SlideContext = {
  ...SUMMARY.size,
  font: SUMMARY.font,
  colors: new Map(Object.entries(SUMMARY.colors)),
};
const [FIRST, SECOND] = SUMMARY.slides;

const path = (root: XmlElement, ...steps: string[]): XmlElement | null =>
  steps.reduce<XmlElement | null>((at, step) => at && firstChild(at, step), root);

/** The shapes of one slide, as its part holds them. */
function shapesOf(slide: unknown, context: SlideContext = CONTEXT): XmlElement[] {
  const xml = slideXml(slide, 0, context);
  const root = parseXml(xml, { maxDepth: 32, maxNodes: 100_000, part: 'slide' });
  return childElements(path(root, 'cSld', 'spTree')!, 'sp');
}

/** The refusal of a slide of these shapes, as the second slide of a deck. */
function refusal(...shapes: unknown[]): DeckError {
  try {
    slideXml({ shapes }, 1, CONTEXT);
  } catch (error) {
    expect(error).toBeInstanceOf(DeckError);
    expect((error as DeckError).code).toBe('invalid_input');
    return error as DeckError;
  }
  throw new Error('expected a DeckError');
}

const FRAME = { name: 'a', offset: { x: 0, y: 0 }, extent: { width: 914_400, height: 914_400 } };
const box = (more: object = {}): unknown => ({
  kind: 'textBox',
  ...FRAME,
  paragraphs: [{ runs: [{ text: 'a', size: 'body' }] }],
  ...more,
});
const rectangle = (more: object = {}): unknown => ({
  kind: 'rectangle',
  ...FRAME,
  fill: 'bar',
  ...more,
});
const withRun = (run: unknown): unknown => box({ paragraphs: [{ runs: [run] }] });

describe('slideXml: a slide (decision 0031, D22)', () => {
  it('writes a text box and a rectangle at the offset and extent given, in the standard units', () => {
    const [band, title] = shapesOf(FIRST);
    // English Metric Units: 914400 to the inch, 12700 to the point.
    expect(path(band!, 'spPr', 'xfrm', 'off')?.attributes).toEqual({ x: '0', y: '0' });
    expect(path(band!, 'spPr', 'xfrm', 'ext')?.attributes).toEqual({
      cx: '12192000',
      cy: '1143000',
    });
    expect(path(title!, 'spPr', 'xfrm', 'off')?.attributes).toEqual({ x: '457200', y: '228600' });
    expect(path(title!, 'spPr', 'xfrm', 'ext')?.attributes).toEqual({
      cx: '8229600',
      cy: '685800',
    });
    const zero = shapesOf(FIRST)[5]!;
    expect(path(zero, 'spPr', 'xfrm', 'ext')?.attributes).toEqual({ cx: '0', cy: '342900' });
  });

  it('gives each shape the id of its place on its slide, from 2, and the name given', () => {
    const identity = (shapes: XmlElement[]) =>
      shapes.map((sp) => {
        const { id, name } = path(sp, 'nvSpPr', 'cNvPr')?.attributes ?? {};
        return `${id} ${name}`;
      });
    expect(identity(shapesOf(FIRST))).toEqual([
      '2 band',
      '3 title',
      '4 period',
      '5 bar.1.frame',
      '6 bar.1',
      '7 bar.2',
      '8 figure',
    ]);
    expect(identity(shapesOf(SECOND))).toEqual(['2 heading', '3 note']);
    const named = shapesOf({ shapes: [rectangle({ name: 'a "b" & <c>' })] });
    expect(path(named[0]!, 'nvSpPr', 'cNvPr')?.attributes.name).toBe('a "b" & <c>');
  });

  it('writes a rectangle as a filled shape with no outline and no text', () => {
    const band = shapesOf(FIRST)[0]!;
    expect(childElements(band, 'txBody')).toEqual([]);
    expect(path(band, 'nvSpPr', 'cNvSpPr')?.attributes).toEqual({});
    const properties = firstChild(band, 'spPr')!;
    expect(properties.children.map((c) => (c as XmlElement).name)).toEqual([
      'a:xfrm',
      'a:prstGeom',
      'a:solidFill',
      'a:ln',
    ]);
    expect(firstChild(properties, 'prstGeom')?.attributes.prst).toBe('rect');
    expect(path(properties, 'solidFill', 'srgbClr')?.attributes.val).toBe('0B3954');
    expect(path(properties, 'ln', 'noFill')).not.toBeNull();
  });

  it('writes a text box that wraps, never sizes itself to its text, and sits where its anchor says', () => {
    const shapes = shapesOf(FIRST);
    const body = (index: number) => path(shapes[index]!, 'txBody', 'bodyPr')!;
    expect(path(shapes[1]!, 'nvSpPr', 'cNvSpPr')?.attributes).toEqual({ txBox: '1' });
    expect(path(shapes[1]!, 'spPr', 'noFill')).not.toBeNull();
    expect(body(1).attributes).toEqual({
      wrap: 'square',
      lIns: String(TEXT_INSET.x),
      tIns: String(TEXT_INSET.y),
      rIns: String(TEXT_INSET.x),
      bIns: String(TEXT_INSET.y),
      anchor: 'ctr',
    });
    expect(body(1).children.map((c) => (c as XmlElement).name)).toEqual(['a:noAutofit']);
    expect([body(2).attributes.anchor, body(6).attributes.anchor]).toEqual(['t', 'b']);
    expect([TEXT_INSET.x, TEXT_INSET.y]).toEqual([91_440, 45_720]);
  });

  it('writes each paragraph with its alignment and each run with its size, weight, colour and the font', () => {
    const shapes = shapesOf(FIRST);
    const paragraphs = (index: number) => childElements(firstChild(shapes[index]!, 'txBody')!, 'p');
    const run = (r: XmlElement) => {
      const properties = firstChild(r, 'rPr')!;
      return [
        textOf(firstChild(r, 't')!),
        properties.attributes,
        path(properties, 'solidFill', 'srgbClr')?.attributes.val ?? null,
        ['latin', 'ea', 'cs'].map((slot) => firstChild(properties, slot)?.attributes.typeface),
      ];
    };
    const fonts = ['Calibri', 'Calibri', 'Calibri'];
    expect(paragraphs(2).map((p) => firstChild(p, 'pPr')?.attributes)).toEqual([{ algn: 'r' }]);
    expect(childElements(paragraphs(2)[0]!, 'r').map(run)).toEqual([
      ['Quarter: ', { sz: '1200', b: '1' }, 'FFFFFF', fonts],
      ['Q3 2026', { sz: '1200' }, 'FFFFFF', fonts],
    ]);
    expect(paragraphs(6).map((p) => firstChild(p, 'pPr')?.attributes.algn)).toEqual([
      'ctr',
      'l',
      'ctr',
    ]);
    expect(paragraphs(6).map((p) => childElements(p, 'r').length)).toEqual([1, 0, 1]);
    expect(run(childElements(paragraphs(6)[2]!, 'r')[0]!)).toEqual([
      'End NAV, dollars',
      { sz: '1000' },
      null,
      fonts,
    ]);
  });

  it('escapes what XML would misread and keeps the spaces at the ends of a run', () => {
    const [heading, note] = shapesOf(SECOND);
    const text = (sp: XmlElement) => textOf(path(sp, 'txBody', 'p', 'r', 't')!);
    expect(text(heading!)).toBe('Marrowstone & Sons <Holdings>');
    expect(text(note!)).toBe(' "Gross" figures; see ]]> the basis note ');
    const odd = shapesOf(SECOND, { ...CONTEXT, font: 'Brine & "Salt" Sans' });
    expect(path(odd[0]!, 'txBody', 'p', 'r', 'rPr', 'latin')?.attributes.typeface).toBe(
      'Brine & "Salt" Sans',
    );
  });
});

describe('slideXml: what it refuses', () => {
  it('refuses a slide that is not a list of shapes', () => {
    for (const slide of ['one', null, { shapes: 'none' }]) {
      expect(() => slideXml(slide, 4, CONTEXT)).toThrow(/^Slide 5 has no list of shapes$/);
    }
  });

  it('refuses a shape that is neither kind, has no name of its own, or does not lie on the slide', () => {
    expect(refusal('text').at).toEqual({ slide: 1, shape: 0 });
    expect(refusal(rectangle(), { kind: 'picture' }).at).toEqual({
      slide: 1,
      shape: 1,
    });
    expect(refusal(rectangle({ name: '' })).message).toMatch(/needs a name/);
    expect(refusal(rectangle({ name: 'a\nb' })).message).toMatch(/name that holds a tab/);
    const twice = refusal(rectangle(), box({ name: 'b' }), rectangle());
    expect(twice.message).toBe(
      'Shape 3 of slide 2 has the name of shape 1; a name is used once on a slide',
    );
    expect(twice.at).toEqual({ slide: 1, shape: 2 });
    const frame = (more: object) => refusal(rectangle(more)).message;
    expect(frame({ offset: { x: 1.5, y: 0 } })).toMatch(/offset.*whole number/);
    expect(frame({ offset: { x: -1, y: 0 } })).toMatch(/offset/);
    expect(frame({ offset: null })).toMatch(/offset/);
    expect(frame({ extent: { width: 914_400 } })).toMatch(/extent/);
    expect(frame({ extent: { width: -5, height: 5 } })).toMatch(/extent/);
    expect(frame({ offset: { x: 11_277_601, y: 0 } })).toMatch(
      /ends 12192001 across, past the slide's 12192000/,
    );
    expect(frame({ offset: { x: 0, y: 5_943_601 } })).toMatch(
      /ends 6858001 down, past the slide's 6858000/,
    );
  });

  it('refuses a fill, a text colour, a size, an alignment or an anchor outside its closed list', () => {
    const fill = refusal(rectangle({ fill: 'gold' }));
    expect(fill.message).toBe(
      'Shape 1 of slide 2 has the fill "gold", which is not one of the deck\'s colours (ink, band, bar, frame, paper)',
    );
    expect(refusal(rectangle({ fill: undefined })).message).toMatch(/the fill given/);
    expect(refusal(rectangle({ fill: 'constructor' })).message).toMatch(/"constructor"/);
    expect(refusal(withRun({ text: 'a', size: 'body', color: 'gold' })).message).toMatch(
      /Run 1 of paragraph 1 of shape 1 of slide 2 has the colour "gold"/,
    );
    expect(refusal(withRun({ text: 'a', size: 'huge' })).message).toMatch(
      /which is not one of title, heading, figure, body, small/,
    );
    expect(refusal(withRun({ text: 'a' })).message).toMatch(/the size given/);
    expect(refusal(withRun({ text: 'a', size: 'body', bold: 1 })).message).toMatch(/bold/);
    expect(refusal(withRun('a')).message).toMatch(/is not a run of text/);
    const paragraphs = (value: unknown) => refusal(box({ paragraphs: value })).message;
    expect(paragraphs([])).toMatch(/at least one paragraph/);
    expect(paragraphs('text')).toMatch(/at least one paragraph/);
    expect(paragraphs(['text'])).toMatch(/Paragraph 1 of shape 1 of slide 2 has no list of runs/);
    expect(paragraphs([{ runs: [], align: 'justify' }])).toMatch(/left, center or right/);
    expect(refusal(box({ anchor: 'center' })).message).toMatch(/top, middle or bottom/);
  });

  it('refuses text a run cannot carry, without repeating the text', () => {
    const secret = 'Confidential figure 42';
    for (const bad of [
      `${secret}\ttab`,
      `${secret}\nline`,
      `${secret}\u0000`,
      `${secret}\ud800`,
      '',
      42,
    ]) {
      const error = refusal(
        rectangle(),
        box({ name: 'b', paragraphs: [{ runs: [{ text: bad, size: 'body' }] }] }),
      );
      expect(error.at).toEqual({ slide: 1, shape: 1 });
      expect(error.message).not.toContain(secret);
    }
    expect(refusal(withRun({ text: '', size: 'body' })).message).toMatch(/is empty/);
  });
});
