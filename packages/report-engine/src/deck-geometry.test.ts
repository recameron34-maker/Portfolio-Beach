import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { D, Decimal } from '@pb/calc';
import { readDeckLayout } from '@pb/pptx';
import type { DeckLayout, LayoutShape, LayoutSlide } from '@pb/pptx';
import { nodeInflateRaw } from '@pb/xlsx/node';
import { deckGeometry } from './deck-geometry.js';
import { parseBrandColors } from './deck-page.js';
import {
  CHANGED_CONTENT,
  CHANGED_LOCK,
  FIXED_CONTENT,
  FIXED_LOCK,
  REALIZED_CHANGED,
  REALIZED_CONTENT,
} from './fixtures/package-content.js';
import type { LineRealization } from './qa.js';
import { packageFilesRenderer, parseFileMaxBytes } from './render.js';
import type { StoredContent } from './render.js';
import type { ReportTemplateFile } from './template.js';

/*
 * The geometry of the summary deck and its lock (decision 0031, D8; docs/04 M14: "regenerating
 * a package with unchanged data produces identical shape geometry"). The snapshots beside this
 * file are versions 1 and 2 of client_summary_deck: where every shape of every slide is.
 */

const config = (name: string): unknown =>
  JSON.parse(readFileSync(new URL(`../../../config/${name}`, import.meta.url), 'utf8'));
const TEMPLATES = config('report_templates.json') as ReportTemplateFile;
const CODE = 'client_summary_deck';
const V1 = TEMPLATES.templates.find((t) => t.code === CODE && t.version === 1)!;
const BRAND_FILE = config('brand.json') as { missingValue: string; colors: unknown };
const BRAND = parseBrandColors(BRAND_FILE.colors);
const render = packageFilesRenderer({
  maxBytes: parseFileMaxBytes(
    (config('definitions.json') as { reporting: { fileMaxBytes?: unknown } }).reporting
      .fileMaxBytes,
  ),
  missing: BRAND_FILE.missingValue,
  brand: BRAND,
});
const LOCKED = JSON.parse(
  readFileSync(
    new URL('./__snapshots__/client_summary_deck.v1.geometry.json', import.meta.url),
    'utf8',
  ),
) as unknown;

async function laidOut(
  content: StoredContent = FIXED_CONTENT,
  lock = FIXED_LOCK,
): Promise<DeckLayout> {
  const files = render(content, TEMPLATES, lock);
  const deck = 'refused' in files ? undefined : files.find((f) => f.code === CODE);
  if (deck === undefined) throw new Error('no deck');
  return readDeckLayout(deck.bytes, { inflateRaw: nodeInflateRaw });
}
const geometryOf = async (content?: StoredContent, lock = FIXED_LOCK) =>
  deckGeometry(await laidOut(content, lock), V1, BRAND);
const frame = ({ offset, extent }: LayoutShape) => ({ offset, extent });
/** A content of many lines: the fixed one's first line, again and again under other numbers. */
function manyLines(count: number): StoredContent {
  const refs = Array.from({ length: count }, (_, i) => `INV-${String(200 + i)}0`.slice(0, 8));
  return {
    ...FIXED_CONTENT,
    lines: refs.map((ref) => ({ ...FIXED_CONTENT.lines[0]!, ref })),
    footnotes: [],
    clientLines: [],
    movers: [],
    names: {
      ...FIXED_CONTENT.names,
      lines: Object.fromEntries(refs.map((ref) => [ref, FIXED_CONTENT.names.lines['INV-0101']!])),
    },
  };
}

const BARS = 1;
const STATUS = 2;
const named = (slide: LayoutSlide | undefined, name: string): LayoutShape => {
  const shape = slide?.shapes.find((s) => s.name === name);
  if (shape === undefined) throw new Error(`no shape ${name}`);
  return shape;
};

describe('the geometry of the summary deck', () => {
  it('geometry snapshot: every shape read back is where the snapshot of version 1 says', async () => {
    expect(await geometryOf()).toEqual(LOCKED);
  });

  it('layout lock: changed figures, an added line and a removed line give the same geometry', async () => {
    expect(await geometryOf(CHANGED_CONTENT, CHANGED_LOCK)).toEqual(LOCKED);
    const bare = { ...FIXED_CONTENT, lines: FIXED_CONTENT.lines.slice(0, 1), footnotes: [] };
    expect(await geometryOf(bare)).toEqual(LOCKED);
    const none = { ...FIXED_CONTENT, lines: [], footnotes: [], clientLines: [], movers: [] };
    expect(await geometryOf(none)).toEqual(LOCKED);
    // More lines than a slide holds go on to a further slide of the same geometry.
    const many = manyLines(20);
    expect((await laidOut(many)).slides).toHaveLength(5);
    expect(await geometryOf(many)).toEqual(LOCKED);
  });

  it('says of a row what the data may move: a bar and its frame their width, a marker its colour, and nothing else', async () => {
    const { slides } = await geometryOf();
    expect(slides.map((s) => [s.name, s.fixed.length, s.rows?.perSlide ?? null])).toEqual([
      ['Summary', 23, null],
      ['End NAV by position', 7, 15],
      ['Position status', 8, 15],
    ]);
    const varying = slides.flatMap((s) => (s.rows?.shapes ?? []).filter((r) => r.varies !== null));
    expect(varying.map((r) => [r.name, r.varies])).toEqual([
      ['row.1.track', 'width'],
      ['row.1.bar', 'width'],
      ['row.1.marker', 'fill'],
    ]);
    // Shape ids are the writer's, in drawing order from its first.
    expect(slides[0]!.fixed.map((s) => s.id)).toEqual(slides[0]!.fixed.map((_, i) => i + 2));
  });

  it('a bar frame keeps its offset and extent when the figures change; only the bar own extent changes', async () => {
    const fixed = (await laidOut()).slides[BARS];
    const changed = (await laidOut(CHANGED_CONTENT, CHANGED_LOCK)).slides[BARS];
    const widths = (slide: LayoutSlide | undefined): number[] =>
      [1, 2, 3, 4].map((n) => named(slide, `row.${n}.bar`).extent!.width);
    const full = named(fixed, 'row.1.track').extent!.width;
    for (const n of [1, 2, 3, 4]) {
      const track = named(fixed, `row.${n}.track`);
      // Every changed line has an end NAV; the fixed fourth has none, and so no frame.
      const { offset, extent } = frame(named(changed, `row.${n}.track`));
      expect(offset, `frame ${n}`).toEqual(track.offset);
      expect(extent).toEqual({ width: full, height: track.extent!.height });
      expect(track.extent!.width).toBe(n === 4 ? 0 : full);
      const [was, is] = [named(fixed, `row.${n}.bar`), named(changed, `row.${n}.bar`)];
      expect(is.offset).toEqual(was.offset);
      expect(is.offset).toEqual(track.offset);
      expect(is.extent!.height).toBe(was.extent!.height);
      expect(is.extent!.height).toBe(track.extent!.height);
      expect(is.extent!.width).toBeLessThanOrEqual(full);
    }
    expect(widths(changed)).not.toEqual(widths(fixed));
    // A bar is its figure's share of the largest end NAV, to the unit a deck stores; a line
    // with no end NAV has a bar of nothing.
    const share = (figure: string, largest: string): number =>
      D(figure).times(full).dividedBy(largest).toDecimalPlaces(0, Decimal.ROUND_HALF_UP).toNumber();
    expect(widths(fixed)).toEqual([
      full,
      share('8174999.50', '14011450.00'),
      share('5150000.00', '14011450.00'),
      0,
    ]);
    expect(widths(changed)[0]).toBe(full);
    expect(widths(changed)[3]).toBe(share('3300000.00', '12409334.60'));
  });

  it('status markers do not move: a marker changes its colour and its word, never its place', async () => {
    const fixed = (await laidOut()).slides[STATUS];
    const changed = (await laidOut(CHANGED_CONTENT, CHANGED_LOCK)).slides[STATUS];
    const marks = (slide: LayoutSlide | undefined) =>
      [1, 2, 3, 4].map((n) => named(slide, `row.${n}.marker`));
    expect(marks(changed).map(frame)).toEqual(marks(fixed).map(frame));
    const [first, second] = marks(fixed);
    expect(second!.offset!.x).toBe(first!.offset!.x);
    expect(second!.extent).toEqual(first!.extent);
    const colour = (role: string): string => BRAND[V1.colors![role]!]!;
    // A current mark, one carried forward (the stale footnote) and a line with no end NAV.
    expect(marks(fixed).map((m) => m.fill)).toEqual(
      ['markCurrent', 'markCarried', 'markCurrent', 'markNone'].map(colour),
    );
    expect(marks(changed).map((m) => m.fill)).toEqual(Array(4).fill(colour('markCurrent')));
    const words = fixed!.shapes.filter((s) => /^row\.\d\.5$/.test(s.name)).map((s) => s.text);
    expect(words).toEqual(['Current mark', 'Carried forward', 'Current mark', 'No mark']);
  });

  it('more lines than a slide holds continue on a further slide, each row where the first slide has it', async () => {
    const layout = await laidOut(manyLines(20));
    const openings = layout.slides.map((slide) => slide.shapes[0]?.name);
    expect(openings).toEqual([
      'slide.1.title',
      'slide.2.heading',
      'slide.2.heading',
      'slide.3.heading',
      'slide.3.heading',
    ]);
    const [first, second] = [layout.slides[1], layout.slides[2]];
    expect(first!.shapes.filter((s) => /^row\.\d+\.1$/.test(s.name))).toHaveLength(15);
    expect(second!.shapes.filter((s) => /^row\.\d+\.1$/.test(s.name))).toHaveLength(5);
    expect(named(second, 'row.1.1').text).toBe(manyLines(20).lines[15]!.ref);
    expect(frame(named(second, 'row.5.track'))).toEqual(frame(named(first, 'row.5.track')));
    expect(second!.shapes[0]?.text).toBe(first!.shapes[0]?.text);
  });

  it('refuses a file that is not the template: a slide of another sheet, or a row shape off its place', async () => {
    const layout = await laidOut();
    const shorter = { ...V1, sheets: V1.sheets.slice(0, 2) };
    expect(() => deckGeometry(layout, shorter, BRAND)).toThrow(/slide 3/);
    const moved = structuredClone(layout);
    named(moved.slides[BARS], 'row.2.track').offset!.x += 1;
    expect(() => deckGeometry(moved, V1, BRAND)).toThrow(/End NAV by position.*row 2/);
    const longer = structuredClone(layout);
    named(longer.slides[BARS], 'row.3.bar').extent!.width =
      named(longer.slides[BARS], 'row.3.track').extent!.width + 1;
    expect(() => deckGeometry(longer, V1, BRAND)).toThrow(/End NAV by position.*row 3/);
    const recoloured = structuredClone(layout);
    named(recoloured.slides[STATUS], 'row.1.marker').fill = '000000';
    expect(() => deckGeometry(recoloured, V1, BRAND)).toThrow(/Position status.*row 1/);
    const heading = structuredClone(layout);
    named(heading.slides[BARS], 'table.band').extent!.height += 1;
    expect(deckGeometry(heading, V1, BRAND)).not.toEqual(LOCKED);
  });
});

describe('the geometry of version 2 of the summary deck (S24)', () => {
  const V2 = TEMPLATES.templates.find((t) => t.code === CODE && t.version === 2)!;
  const LOCKED_V2 = JSON.parse(
    readFileSync(
      new URL('./__snapshots__/client_summary_deck.v2.geometry.json', import.meta.url),
      'utf8',
    ),
  ) as unknown;
  const geometryV2 = async (content: StoredContent, lock = FIXED_LOCK) =>
    deckGeometry(await laidOut(content, lock), V2, BRAND);
  /** The fixed content of version 4 with one line's realization given. */
  const realized = (ref: string, realization: LineRealization | null): StoredContent => ({
    ...REALIZED_CONTENT,
    lines: REALIZED_CONTENT.lines.map((l) => (l.ref === ref ? { ...l, realization } : l)),
  });

  it('geometry snapshot: every shape read back is where the snapshot of version 2 says', async () => {
    expect(await geometryV2(REALIZED_CONTENT)).toEqual(LOCKED_V2);
    const { slides } = await geometryV2(REALIZED_CONTENT);
    expect(slides.map((s) => [s.name, s.fixed.length, s.rows?.perSlide ?? null])).toEqual([
      ['Summary', 23, null],
      ['End NAV by position', 7, 15],
      ['Position status', 9, 15],
    ]);
    // The box is drawn where it is planned whatever the line holds: it never moves with the data.
    const row = slides[STATUS]!.rows!.shapes;
    expect(row.filter((r) => r.varies !== null).map((r) => [r.name, r.varies])).toEqual([
      ['row.1.marker', 'fill'],
    ]);
    expect(row.find((r) => r.name === 'row.1.box')).toMatchObject({
      kind: 'rectangle',
      varies: null,
    });
  });

  it('layout lock: changed figures, an added line and a removed line give the same geometry', async () => {
    expect(await geometryV2(REALIZED_CHANGED, CHANGED_LOCK)).toEqual(LOCKED_V2);
    const bare = { ...REALIZED_CONTENT, lines: REALIZED_CONTENT.lines.slice(0, 1), footnotes: [] };
    expect(await geometryV2(bare)).toEqual(LOCKED_V2);
    const none = { ...REALIZED_CONTENT, lines: [], footnotes: [], clientLines: [], movers: [] };
    expect(await geometryV2(none)).toEqual(LOCKED_V2);
  });

  it("changing an override changes the box's text and nothing's place", async () => {
    const before = await laidOut(realized('INV-0102', { value: 'full', source: 'override' }));
    const variants = [
      realized('INV-0102', { value: 'none', source: 'override' }),
      realized('INV-0102', { value: 'partial', source: 'record' }),
      realized('INV-0102', null),
    ];
    const at = (layout: DeckLayout) =>
      layout.slides.map((slide) =>
        slide.shapes.map((s) => ({
          name: s.name,
          offset: s.offset,
          extent: s.extent,
          fill: s.fill,
        })),
      );
    const said = (layout: DeckLayout) =>
      layout.slides.flatMap((slide) => slide.shapes.map((s) => [s.name, s.text]));
    for (const content of variants) {
      const after = await laidOut(content);
      expect(deckGeometry(after, V2, BRAND)).toEqual(deckGeometry(before, V2, BRAND));
      // Every shape is where it was, of the same size and color; only the box's words differ.
      expect(at(after)).toEqual(at(before));
      const changed = said(after).filter(([, text], i) => said(before)[i]?.[1] !== text);
      expect(changed.map(([name]) => name)).toEqual(['row.2.7']);
    }
    expect(named((await laidOut(variants[0])).slides[STATUS], 'row.2.7').text).toBe(
      'None expected',
    );
    const box = named(before.slides[STATUS], 'row.2.box');
    const text = named(before.slides[STATUS], 'row.2.7');
    // The words sit inside the box: it spans the text's width, within the row's height.
    expect(box.offset!.x).toBe(text.offset!.x);
    expect(box.extent!.width).toBe(text.extent!.width);
    expect(box.offset!.y).toBeGreaterThan(text.offset!.y);
    expect(box.extent!.height).toBeLessThan(text.extent!.height);
  });
});
