import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { D, Decimal } from '@pb/calc';
import { readDeckLayout } from '@pb/pptx';
import type { DeckLayout, LayoutShape, LayoutSlide } from '@pb/pptx';
import { nodeInflateRaw } from '@pb/xlsx/node';
import { readZipDirectory, readZipEntry } from '@pb/xlsx/package';
import type { FileLock } from './bind.js';
import { buildPackageContent } from './content.js';
import type { ClientReportSpecs, PackageNoteCiter } from './content.js';
import { DECK_CUT_MARK, PPTX_MEDIA_TYPE, parseBrandColors } from './deck-page.js';
import {
  CHANGED_CONTENT,
  CHANGED_LOCK,
  CITED_CONTENT,
  FIXED_CONTENT,
  FIXED_LOCK,
  REALIZED_CHANGED,
  REALIZED_CONTENT,
} from './fixtures/package-content.js';
import {
  FileNotWritableError,
  overrideMarksOf,
  packageFilesFor,
  packageFilesRenderer,
  parseFileMaxBytes,
} from './render.js';
import type { PackageFile, StoredContent } from './render.js';
import type { PositionSource, SnapshotSource } from './snapshot.js';
import { packageStatisticCiter } from './statistics.js';
import type { ReportTemplateFile } from './template.js';
import type { Realization } from './words.js';

/*
 * The summary deck of a package and its locks (decision 0031, D8, D9 and D22; docs/11 F6 and
 * F7). The fixtures are the workbook's, with fictional names. The snapshots beside this file
 * are versions 1 and 2 of client_summary_deck (version 2 adds a realization box to each row of
 * the position status, S24), and a change to any of them is a change a client would see.
 */

const config = (name: string): unknown =>
  JSON.parse(readFileSync(new URL(`../../../config/${name}`, import.meta.url), 'utf8'));
const snapshot = (name: string): string =>
  readFileSync(new URL(`./__snapshots__/client_summary_deck.v1.${name}`, import.meta.url), 'utf8');

const TEMPLATES = config('report_templates.json') as ReportTemplateFile;
const CODE = 'client_summary_deck';
const V1 = TEMPLATES.templates.find((t) => t.code === CODE && t.version === 1)!;
const BRAND_FILE = config('brand.json') as { missingValue: string; colors: unknown };
const MISSING = BRAND_FILE.missingValue;
const BRAND = parseBrandColors(BRAND_FILE.colors);
const MAX_BYTES = parseFileMaxBytes(
  (config('definitions.json') as { reporting: { fileMaxBytes?: unknown } }).reporting.fileMaxBytes,
);
const SETTINGS = { maxBytes: MAX_BYTES, missing: MISSING, brand: BRAND };
const render = packageFilesRenderer(SETTINGS);
/** The templates without the document, so a refusal is the deck's own. */
const DECK_ONLY: ReportTemplateFile = {
  ...TEMPLATES,
  templates: TEMPLATES.templates.filter((t) => t.code !== 'vehicle_quarterly_document'),
};

const sha256 = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');
const read = { inflateRaw: nodeInflateRaw };

function files(content: StoredContent = FIXED_CONTENT, lock: FileLock = FIXED_LOCK): PackageFile[] {
  const result = render(content, TEMPLATES, lock);
  if ('refused' in result) throw new Error(`refused: ${result.refused}`);
  return result;
}
const deck = (content?: StoredContent, lock?: FileLock): PackageFile =>
  files(content, lock).find((f) => f.code === CODE)!;
const layoutOf = (bytes: Uint8Array): Promise<DeckLayout> => readDeckLayout(bytes, read);
const laidOut = (content?: StoredContent, lock?: FileLock): Promise<DeckLayout> =>
  layoutOf(deck(content, lock).bytes);
/** What a deck says, slide by slide: the text of each box, and the colour and width of each rectangle. */
const gridOf = async (bytes: Uint8Array) =>
  (await layoutOf(bytes)).slides.map((slide) =>
    slide.shapes.map((s) =>
      s.kind === 'textBox'
        ? { name: s.name, text: s.text }
        : { name: s.name, fill: s.fill, width: s.extent?.width ?? null },
    ),
  );
const named = (slide: LayoutSlide | undefined, name: string): LayoutShape => {
  const shape = slide?.shapes.find((s) => s.name === name);
  if (shape === undefined) throw new Error(`no shape ${name}`);
  return shape;
};
/** A figure as a slide prints it: to the cent, with separators. */
const cents = (figure: string): string =>
  D(figure)
    .toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
    .toFixed(2)
    .replace(/\B(?=(\d{3})+(?!\d))/g, ',');
/** The fixed content with one line changed, and its names. */
function withLine(
  ref: string,
  line: Partial<StoredContent['lines'][number]>,
  name: Partial<{ company: string; vehicle: string; sponsor: string }> = {},
): StoredContent {
  return {
    ...FIXED_CONTENT,
    lines: FIXED_CONTENT.lines.map((l) => (l.ref === ref ? { ...l, ...line } : l)),
    names: {
      ...FIXED_CONTENT.names,
      lines: {
        ...FIXED_CONTENT.names.lines,
        [ref]: { ...FIXED_CONTENT.names.lines[ref]!, ...name },
      },
    },
  };
}
const BARS = 1;
const STATUS = 2;

describe('the summary deck of a package', () => {
  it('is one file of the whole package, after its workbook and its documents', () => {
    expect(files().map((f) => f.code)).toEqual([
      'client_quarterly_workbook',
      'vehicle_quarterly_document',
      'vehicle_quarterly_document',
      CODE,
    ]);
    const { bytes: _bytes, ...rest } = deck();
    expect(rest).toEqual({
      code: CODE,
      templateVersion: 1,
      format: 'pptx',
      vehicleRef: null,
      fileName: '2025-q2-gross-v1.pptx',
      mediaType: PPTX_MEDIA_TYPE,
    });
  });

  it('the same content gives the same bytes twice, and the hash on record', () => {
    const again = deck(structuredClone(FIXED_CONTENT), { ...FIXED_LOCK });
    expect(sha256(again.bytes)).toBe(sha256(deck().bytes));
    expect(sha256(deck().bytes)).toBe(snapshot('sha256').trim());
  });

  it('token-fill snapshot: the boxes and the bars read back equal the snapshot', async () => {
    expect(await gridOf(deck().bytes)).toEqual(JSON.parse(snapshot('grid.json')));
  });

  it('every figure read back from the deck is the content figure, to the cent, never a float', async () => {
    for (const [content, lock] of [
      [FIXED_CONTENT, FIXED_LOCK],
      [CHANGED_CONTENT, CHANGED_LOCK],
    ] as const) {
      const layout = await laidOut(content, lock);
      content.lines.forEach((line, index) => {
        const n = index + 1;
        expect(named(layout.slides[BARS], `row.${n}.1`).text).toBe(line.ref);
        const endNav = named(layout.slides[BARS], `row.${n}.4`);
        expect(endNav.paragraphs[0]?.align).toBe('right');
        expect(endNav.text).toBe(line.endNav === null ? MISSING : cents(line.endNav));
        expect(named(layout.slides[STATUS], `row.${n}.1`).text).toBe(line.ref);
        const gainLoss = named(layout.slides[STATUS], `row.${n}.4`);
        expect(gainLoss.text).toBe(line.gainLoss === null ? MISSING : cents(line.gainLoss));
      });
      const summary = layout.slides[0]!.shapes.map((s) => s.text);
      expect(summary).toContain(content.names.client);
      expect(summary).toContain(String(content.lines.length));
      expect(summary).toContain(lock.contentHash);
    }
  });

  it('every colour in the deck is a brand colour its template names, and none is written in code', async () => {
    const allowed = new Set(Object.values(V1.colors!).map((key) => BRAND[key]));
    const seen = new Set<string | null>();
    for (const slide of (await laidOut()).slides)
      for (const shape of slide.shapes) {
        if (shape.kind === 'rectangle') seen.add(shape.fill);
        for (const paragraph of shape.paragraphs)
          for (const run of paragraph.runs) seen.add(run.color);
      }
    expect([...seen].filter((colour) => !allowed.has(colour ?? ''))).toEqual([]);
    expect(seen.size).toBeGreaterThan(4);
    // The bar takes whatever the brand says its colour is.
    const other = packageFilesRenderer({
      ...SETTINGS,
      brand: { ...BRAND, 'chartSeries.1': '123ABC' },
    });
    const made = other(FIXED_CONTENT, TEMPLATES, FIXED_LOCK);
    const recoloured = 'refused' in made ? null : made.find((f) => f.code === CODE);
    const slide = (await layoutOf(recoloured!.bytes)).slides[BARS];
    expect(named(slide, 'row.1.bar').fill).toBe('123ABC');
  });

  it('words longer than their box are cut by rule and marked; a figure is never cut, it refuses the file', async () => {
    const long = 'Cobalt Reef Holdings International Partners Group';
    const slide = (await laidOut(withLine('INV-0101', {}, { company: long }))).slides[BARS];
    // A column of 30 characters holds 33 of a row's small text between its insets.
    const cut = named(slide, 'row.1.2').text;
    expect(cut).toBe(`${long.slice(0, 32)}${DECK_CUT_MARK}`);
    expect(cut).toHaveLength(33);
    expect(named(slide, 'row.2.2').text).toBe('Juniper Vale Group');

    let thrown: unknown;
    try {
      render(withLine('INV-0102', { endNav: '9999999999999.99' }), DECK_ONLY, FIXED_LOCK);
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(FileNotWritableError);
    expect((thrown as Error).message).toBe(
      'The deck cannot be made: the row of INV-0102 on the slide End NAV by position (row 2 of its table, column 4) holds a figure wider than its column.',
    );
    expect((thrown as Error).message).not.toContain('9999');
  });

  it('a line with no End NAV draws neither bar nor frame, so a missing figure never reads as zero', async () => {
    // INV-0104 has no End NAV; INV-0102 is given one of zero.
    const slide = (await laidOut(withLine('INV-0102', { endNav: '0' }))).slides[BARS];
    const widths = (n: number) =>
      ['track', 'bar'].map((part) => named(slide, `row.${n}.${part}`).extent?.width);
    expect(widths(4)).toEqual([0, 0]);
    expect(widths(2)[0]).toBeGreaterThan(0);
    expect(widths(2)[1]).toBe(0);
  });

  it('a name the writer cannot keep refuses the file, naming the place and the position, never the text', () => {
    expect(() =>
      render(withLine('INV-0103', {}, { company: 'Saltmarsh\tLogistics' }), DECK_ONLY, FIXED_LOCK),
    ).toThrow(
      'The deck cannot be made: the row of INV-0103 on the slide End NAV by position (row 3 of its table, column 2) holds text a deck cannot keep as it is stored.',
    );
    const client = { ...FIXED_CONTENT, names: { ...FIXED_CONTENT.names, client: 'Harbor\tLight' } };
    expect(() => render(client, DECK_ONLY, FIXED_LOCK)).toThrow(
      'The deck cannot be made: row 2, column 2 of the slide Summary holds text a deck cannot keep as it is stored.',
    );
  });

  it('no part of the deck holds what the content carries and no template prints', async () => {
    const MARKERS = { commentaryKey: 'MARKER-COMMENTARY-KEY-7Q', tieOut: 'MARKER-TIE-OUT-7Q' };
    const content = {
      ...FIXED_CONTENT,
      commentary: [{ ref: 'INV-0101', moversKey: MARKERS.commentaryKey }],
      priorRelease: {
        endNav: { 'INV-0101': '12450950.25' },
        explanations: { 'INV-0102': MARKERS.tieOut },
      },
    };
    const { bytes } = deck(content);
    const whole = new TextDecoder('latin1').decode(bytes);
    const parts = new Map<string, string>();
    for (const [name, entry] of readZipDirectory(bytes))
      parts.set(
        name,
        new TextDecoder().decode(await readZipEntry(bytes, entry, nodeInflateRaw, MAX_BYTES)),
      );
    expect(parts.size).toBeGreaterThan(6);
    for (const marker of Object.values(MARKERS)) {
      expect(whole.includes(marker), marker).toBe(false);
      for (const [name, text] of parts)
        expect(text.includes(marker), `${marker} in ${name}`).toBe(false);
    }
    // The search finds what is there: the client's name is on the first slide.
    expect([...parts.values()].some((t) => t.includes(FIXED_CONTENT.names.client))).toBe(true);
  });

  it('a content with no file has no deck, and a deck over the size limit refuses every file', () => {
    expect(
      render({ ...FIXED_CONTENT, basis: 'net', template: null }, TEMPLATES, FIXED_LOCK),
    ).toEqual({ refused: 'net_basis' });
    const sizes = files().map((f) => f.bytes.length);
    const small = packageFilesRenderer({ ...SETTINGS, maxBytes: Math.max(...sizes) - 1 });
    expect(small(FIXED_CONTENT, TEMPLATES, FIXED_LOCK)).toEqual({ refused: 'too_large' });
  });
});

describe('version 2 of the summary deck: a realization box on each row of the position status (S24)', () => {
  const snapshotV2 = (name: string): string =>
    readFileSync(
      new URL(`./__snapshots__/client_summary_deck.v2.${name}`, import.meta.url),
      'utf8',
    );
  /** The realization's column of the position status. */
  const BOX = 7;
  const hashes = (list: readonly PackageFile[]) =>
    list
      .filter((f) => f.code !== CODE)
      .map((f) => [f.code, f.templateVersion, f.vehicleRef, sha256(f.bytes)]);

  it('is the deck of a content of version 4, which takes the realization override; the other files stay those of version 3, byte for byte', () => {
    const made = files(REALIZED_CONTENT);
    const { bytes: _bytes, ...rest } = made.find((f) => f.code === CODE)!;
    expect(rest).toEqual({
      code: CODE,
      templateVersion: 2,
      format: 'pptx',
      vehicleRef: null,
      fileName: '2025-q2-gross-v1.pptx',
      mediaType: PPTX_MEDIA_TYPE,
    });
    expect(hashes(made)).toEqual(hashes(files()));
    expect(overrideMarksOf(REALIZED_CONTENT, TEMPLATES)).toEqual({
      realization: ['none', 'partial', 'full'],
    });
  });

  it('the same content gives the same bytes twice, and the hash on record', () => {
    const again = deck(structuredClone(REALIZED_CONTENT), { ...FIXED_LOCK });
    expect(sha256(again.bytes)).toBe(sha256(deck(REALIZED_CONTENT).bytes));
    expect(sha256(deck(REALIZED_CONTENT).bytes)).toBe(snapshotV2('sha256').trim());
  });

  it('token-fill snapshot: the boxes and the bars read back equal the snapshot', async () => {
    expect(await gridOf(deck(REALIZED_CONTENT).bytes)).toEqual(JSON.parse(snapshotV2('grid.json')));
    const slide = (await laidOut(REALIZED_CHANGED, CHANGED_LOCK)).slides[STATUS];
    expect([1, 2, 3, 4].map((n) => named(slide, `row.${n}.${BOX}`).text)).toEqual([
      MISSING,
      MISSING,
      MISSING,
      'Partial',
    ]);
  });

  it('a realization box shows the outlook on record, or the override, and the file never shows the reason', async () => {
    const REASON = 'MARKER-OVERRIDE-REASON-9K';
    const position = (ref: string, company: string, outlook: Realization | null) =>
      ({
        ref,
        vehicleRef: 'VEH-1',
        companyName: company,
        vehicleName: 'Harbor Co-Invest Fund I',
        sponsorName: 'Tidewater Capital',
        entryDate: '2022-01-15',
        entryDateKnown: true,
        exitDate: null,
        valuations: [
          { periodEnd: '2025-03-31', state: 'Locked', fairValue: '100' },
          { periodEnd: '2025-06-30', state: 'Locked', fairValue: '120' },
        ],
        flows: [{ date: '2022-01-15', flowType: 'flow_type.contribution', amount: '-60' }],
        statements: [],
        outlook,
      }) satisfies PositionSource;
    const source: SnapshotSource = {
      clientRef: 'CLIENT-HL',
      clientName: 'Harbor Light Pension Plan',
      periodEnd: '2025-06-30',
      asOf: '2025-08-09',
      label: 'final',
      basis: 'gross',
      commitments: [{ vehicleRef: 'VEH-1', ownershipPct: '0.25' }],
      positions: [
        position('INV-0101', 'Cobalt Reef Holdings', 'partial'),
        position('INV-0102', 'Juniper Vale Group', 'none'),
        position('INV-0103', 'Saltmarsh Logistics', null),
      ],
      released: [],
      explanations: {},
      moversCount: 3,
      toleranceDays: 7,
    };
    const cite: PackageNoteCiter = (code) => ({ code, version: 1, text: 'A sentence on record.' });
    // An override as its record holds it, reason and all: generation reads its element and value.
    const overrides = [{ elementId: 'realization:INV-0102', value: 'full', reason: REASON }];
    // The files a client the spec does not name becomes: the workbook, the documents and the deck.
    const spec = config('client_reports.json') as ClientReportSpecs;
    const listed = packageFilesFor(spec, TEMPLATES, source.clientName, source.basis);
    // The statistic the documents among them cite, as the register cites it at the period end.
    const [cited] = CITED_CONTENT.statistics;
    if (cited === undefined) throw new Error('the fixture cites a statistic');
    const statistics = packageStatisticCiter(
      (name) => ({ ...cited, name }),
      TEMPLATES,
      source.basis,
      listed,
    );
    const content = buildPackageContent(source, {
      notes: cite,
      files: listed,
      overrides,
      statistics,
    });
    const made = files(content);
    const slide = (await layoutOf(made.find((f) => f.code === CODE)!.bytes)).slides[STATUS];
    // On record, overridden, and none on record: the missing placeholder, never a guess.
    expect([1, 2, 3].map((n) => named(slide, `row.${n}.${BOX}`).text)).toEqual([
      'Partial',
      'Full',
      MISSING,
    ]);
    expect(made.length).toBeGreaterThan(1);
    for (const file of made) {
      const whole = new TextDecoder('latin1').decode(file.bytes);
      expect(whole.includes(REASON), file.fileName).toBe(false);
      for (const [name, entry] of readZipDirectory(file.bytes)) {
        const part = await readZipEntry(file.bytes, entry, nodeInflateRaw, MAX_BYTES);
        const text = new TextDecoder().decode(part);
        expect(text.includes(REASON), `${file.fileName}: ${name}`).toBe(false);
      }
    }
    // The search finds what is there: the override's value is on the slide.
    expect(slide!.shapes.some((s) => s.text === 'Full')).toBe(true);
  });
});
