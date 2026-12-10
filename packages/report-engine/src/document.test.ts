import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, expectTypeOf, it } from 'vitest';
import { D, Decimal } from '@pb/calc';
import { readDocumentLayout } from '@pb/docx';
import type { DocumentLayout, LayoutTable } from '@pb/docx';
import { nodeInflateRaw } from '@pb/xlsx/node';
import { readZipDirectory, readZipEntry } from '@pb/xlsx/package';
import type { FileLock } from './bind.js';
import { parseBrandColors } from './deck-page.js';
import { DOCX_MEDIA_TYPE, documentGeometry } from './document.js';
import {
  CHANGED_CONTENT,
  CHANGED_LOCK,
  CITED_CONTENT,
  FIXED_CONTENT,
  FIXED_LOCK,
} from './fixtures/package-content.js';
import {
  FileNotWritableError,
  packageFileRenderer,
  packageFilesRenderer,
  parseFileMaxBytes,
} from './render.js';
import type { PackageFile, PackageFilesRenderer, StoredContent } from './render.js';
import type { ReportTemplateFile } from './template.js';
import { contentVehicles, vehicleContent } from './vehicles.js';

/*
 * The document of each vehicle of a package and its locks (decision 0031, D8, D9 and D22;
 * docs/11 F6). The fixtures are the workbook's: two vehicles of two lines each, with fictional
 * names. The snapshots beside this file are version 1 of vehicle_quarterly_document for the
 * first vehicle, and a change to any of them is a change a client would see.
 */

const config = (name: string): unknown =>
  JSON.parse(readFileSync(new URL(`../../../config/${name}`, import.meta.url), 'utf8'));
const snapshot = (name: string): string =>
  readFileSync(
    new URL(`./__snapshots__/vehicle_quarterly_document.v1.${name}`, import.meta.url),
    'utf8',
  );

const SHIPPED = config('report_templates.json') as ReportTemplateFile;
/** The shipped templates without the summary deck, whose own tests hold it (deck.test.ts). */
const TEMPLATES: ReportTemplateFile = {
  ...SHIPPED,
  templates: SHIPPED.templates.filter((t) => t.code !== 'client_summary_deck'),
};
const CODE = 'vehicle_quarterly_document';
const V1 = TEMPLATES.templates.find((t) => t.code === CODE && t.version === 1)!;
const MISSING = (config('brand.json') as { missingValue: string }).missingValue;
const MAX_BYTES = parseFileMaxBytes(
  (config('definitions.json') as { reporting: { fileMaxBytes?: unknown } }).reporting.fileMaxBytes,
);
const BRAND = parseBrandColors((config('brand.json') as { colors: unknown }).colors);
const SETTINGS = { maxBytes: MAX_BYTES, missing: MISSING, brand: BRAND };
const render = packageFilesRenderer(SETTINGS);

const sha256 = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');
const read = { inflateRaw: nodeInflateRaw };

function files(content: StoredContent = FIXED_CONTENT, lock: FileLock = FIXED_LOCK): PackageFile[] {
  const result = render(content, TEMPLATES, lock);
  if ('refused' in result) throw new Error(`refused: ${result.refused}`);
  return result;
}
const documents = (content?: StoredContent, lock?: FileLock): PackageFile[] =>
  files(content, lock).filter((f) => f.code === CODE);
const first = (content?: StoredContent, lock?: FileLock): PackageFile =>
  documents(content, lock)[0]!;
const layoutOf = (bytes: Uint8Array): Promise<DocumentLayout> => readDocumentLayout(bytes, read);
const geometryOf = async (bytes: Uint8Array) => documentGeometry(await layoutOf(bytes), V1);
/** What a document says, block by block: a paragraph's text, or a table's rows of cell text. */
const gridOf = async (bytes: Uint8Array): Promise<(string | string[][])[]> =>
  (await layoutOf(bytes)).blocks.map((block) =>
    block.kind === 'paragraph' ? block.text : block.rows.map((row) => row.map((c) => c.text)),
  );
/** The table under a section's heading. */
function tableUnder(layout: DocumentLayout, heading: string): LayoutTable {
  const at = layout.blocks.findIndex((b) => b.kind === 'paragraph' && b.text === heading);
  const table = layout.blocks[at + 1];
  if (at < 0 || table?.kind !== 'table') throw new Error(`no table under ${heading}`);
  return table;
}
/** Every part of the file as text, by its name in the zip. */
async function parts(bytes: Uint8Array): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  for (const [name, entry] of readZipDirectory(bytes)) {
    const part = await readZipEntry(bytes, entry, nodeInflateRaw, MAX_BYTES);
    out.set(name, new TextDecoder().decode(part));
  }
  return out;
}
const refsIn = (text: string): string[] => [...new Set(text.match(/INV-\d{4}/g) ?? [])].sort();

describe('the files of a package', () => {
  it('are its workbook, then one document per vehicle of its content', () => {
    expect(files().map(({ bytes: _bytes, mediaType: _type, ...rest }) => rest)).toEqual([
      {
        code: 'client_quarterly_workbook',
        templateVersion: 1,
        format: 'xlsx',
        vehicleRef: null,
        fileName: '2025-q2-gross-v1.xlsx',
      },
      {
        code: CODE,
        templateVersion: 1,
        format: 'docx',
        vehicleRef: '1',
        fileName: '2025-q2-gross-v1-vehicle-1.docx',
      },
      {
        code: CODE,
        templateVersion: 1,
        format: 'docx',
        vehicleRef: '2',
        fileName: '2025-q2-gross-v1-vehicle-2.docx',
      },
    ]);
    expect(documents().map((f) => f.mediaType)).toEqual([DOCX_MEDIA_TYPE, DOCX_MEDIA_TYPE]);
  });

  it('the workbook is the one the single renderer makes, byte for byte', () => {
    const single = packageFileRenderer(SETTINGS)(FIXED_CONTENT, TEMPLATES, FIXED_LOCK);
    expect('refused' in single ? null : sha256(single.bytes)).toBe(sha256(files()[0]!.bytes));
  });

  it('the same content gives the same bytes twice, and the hash on record', () => {
    const again = files(structuredClone(FIXED_CONTENT), { ...FIXED_LOCK });
    expect(again.map((f) => sha256(f.bytes))).toEqual(files().map((f) => sha256(f.bytes)));
    expect(sha256(first().bytes)).toBe(snapshot('sha256').trim());
  });

  it('one file per vehicle of the package, each holding only that vehicle lines', async () => {
    const vehicles = contentVehicles(FIXED_CONTENT);
    const made = documents();
    expect(made.map((f) => f.vehicleRef)).toEqual(vehicles.map((v) => v.ref));
    for (const [index, file] of made.entries()) {
      const own = vehicleContent(FIXED_CONTENT, vehicles[index]!.name);
      const others = FIXED_CONTENT.lines.filter((l) => !own.lines.includes(l));
      expect(others.length).toBeGreaterThan(0);
      for (const [name, text] of await parts(file.bytes)) {
        if (name !== 'word/document.xml') expect(refsIn(text), name).toEqual([]);
        else expect(refsIn(text)).toEqual(own.lines.map((l) => l.ref).sort());
        for (const line of others) {
          const named = FIXED_CONTENT.names.lines[line.ref]!;
          expect(text.includes(named.company), `${named.company} in ${name}`).toBe(false);
          expect(text.includes(named.vehicle), `${named.vehicle} in ${name}`).toBe(false);
        }
      }
      const grid = await gridOf(file.bytes);
      expect(JSON.stringify(grid)).toContain(vehicles[index]!.name);
      // The count on the summary is the vehicle's, not the package's.
      expect((grid[1] as string[][]).find((row) => row[0] === 'Positions')).toEqual([
        'Positions',
        String(own.lines.length),
      ]);
    }
  });

  it('geometry snapshot: the layout read back equals the snapshot of version 1', async () => {
    expect(await geometryOf(first().bytes)).toEqual(JSON.parse(snapshot('geometry.json')));
  });

  it('layout lock: changed figures, an added line and a removed line give the same geometry', async () => {
    const locked = JSON.parse(snapshot('geometry.json')) as unknown;
    const changed = documents(CHANGED_CONTENT, CHANGED_LOCK);
    expect(sha256(changed[0]!.bytes)).not.toBe(sha256(first().bytes));
    // Every vehicle's document has the one geometry, whatever its lines are and however many.
    for (const file of [...documents(), ...changed])
      expect(await geometryOf(file.bytes), file.fileName).toEqual(locked);
    const one = vehicleContent(FIXED_CONTENT, 'Harbor Co-Invest Fund I');
    const bare = { ...one, lines: one.lines.slice(0, 1), footnotes: [], clientLines: [] };
    expect(await geometryOf(first(bare).bytes)).toEqual(locked);
  });

  it('token-fill snapshot: the blocks read back equal the snapshot', async () => {
    expect(await gridOf(first().bytes)).toEqual(JSON.parse(snapshot('grid.json')));
  });

  it('every figure read back from a document is the content figure, to the cent, never a float', async () => {
    for (const content of [FIXED_CONTENT, CHANGED_CONTENT]) {
      const vehicles = contentVehicles(content);
      for (const [index, file] of documents(content).entries()) {
        const own = vehicleContent(content, vehicles[index]!.name);
        const layout = await layoutOf(file.bytes);
        const rows = tableUnder(layout, 'Positions').rows.slice(1);
        expect(rows.map((row) => row[0]?.text)).toEqual(own.lines.map((l) => l.ref));
        own.lines.forEach((line, r) => {
          const figures = [
            line.beginNav,
            line.contributions,
            line.distributions,
            line.gainLoss,
            line.endNav,
          ];
          figures.forEach((figure, c) => {
            const cell = rows[r]![3 + c]!;
            expect(cell.align, `${line.ref} column ${4 + c}`).toBe('right');
            if (figure === null) return expect(cell.text).toBe(MISSING);
            expect(cell.text).toMatch(/^-?\d{1,3}(,\d{3})*\.\d{2}$/);
            const printed = D(cell.text.replaceAll(',', ''));
            expect(printed.equals(D(figure).toDecimalPlaces(2, Decimal.ROUND_HALF_UP))).toBe(true);
          });
        });
        const shares = tableUnder(layout, 'Client share').rows.slice(1);
        expect(shares.map((row) => [row[0]?.text, row[2]?.text, row[3]?.text])).toEqual(
          own.clientLines.map((c) => [
            c.ref,
            `${D(c.ownershipPct).times(100).toFixed(2)}%`,
            D(c.nav)
              .toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
              .toFixed(2)
              .replace(/\B(?=(\d{3})+(?!\d))/g, ','),
          ]),
        );
      }
    }
  });

  it('no part of a document holds what the content carries and no template prints', async () => {
    const MARKERS = { commentaryKey: 'MARKER-COMMENTARY-KEY-7Q', tieOut: 'MARKER-TIE-OUT-7Q' };
    // Both markers sit inside the content, so the binder could reach them; the change log, an
    // override reason and a person are outside it, and the renderer is never handed them.
    const content = {
      ...FIXED_CONTENT,
      commentary: [{ ref: 'INV-0101', moversKey: MARKERS.commentaryKey }],
      priorRelease: {
        endNav: { 'INV-0101': '12450950.25' },
        explanations: { 'INV-0102': MARKERS.tieOut },
      },
    };
    for (const file of documents(content)) {
      const whole = new TextDecoder('latin1').decode(file.bytes);
      const read_ = await parts(file.bytes);
      expect(read_.size).toBeGreaterThan(4);
      for (const marker of Object.values(MARKERS)) {
        expect(whole.includes(marker), marker).toBe(false);
        for (const [name, text] of read_)
          expect(text.includes(marker), `${marker} in ${name}`).toBe(false);
      }
      // The search finds what is there: the client's name is in the summary.
      expect([...read_.values()].some((t) => t.includes(FIXED_CONTENT.names.client))).toBe(true);
    }
  });

  it('a name the writer cannot keep refuses every file, naming the place and the position, never the text', () => {
    const named = (company: string): StoredContent => ({
      ...FIXED_CONTENT,
      names: {
        ...FIXED_CONTENT.names,
        lines: {
          ...FIXED_CONTENT.names.lines,
          'INV-0103': { ...FIXED_CONTENT.names.lines['INV-0103']!, company },
        },
      },
    });
    for (const company of ['Saltmarsh\tLogistics', 'Saltmarsh\nLogistics']) {
      let thrown: unknown;
      try {
        render(named(company), TEMPLATES, FIXED_LOCK);
      } catch (error) {
        thrown = error;
      }
      expect(thrown).toBeInstanceOf(FileNotWritableError);
      const message = (thrown as Error).message;
      expect(message).toBe(
        'The document cannot be made: the row of INV-0103 in the section Positions (row 1 of its table, column 2) holds text a document cannot keep as it is stored.',
      );
      expect(message).not.toContain('Saltmarsh');
    }
    // A client name is on the summary, in a row about no position.
    const client = { ...FIXED_CONTENT, names: { ...FIXED_CONTENT.names, client: 'Harbor\tLight' } };
    expect(() => render(client, TEMPLATES, FIXED_LOCK)).toThrow(
      'The document cannot be made: row 2, column 2 of the section Summary holds text a document cannot keep as it is stored.',
    );
  });

  it('a figure is never broken across lines: one wider than its column refuses every file, naming the place', async () => {
    const lined = (ref: string, line: Partial<StoredContent['lines'][number]>): StoredContent => ({
      ...FIXED_CONTENT,
      lines: FIXED_CONTENT.lines.map((l) => (l.ref === ref ? { ...l, ...line } : l)),
    });
    // A money column of 12 characters holds 62 points between its cell margins: at 9 points in
    // Arial's metrics a ten-digit figure takes 70.1 and a negative nine-digit one 65.6.
    const cases = [
      ['INV-0102', { beginNav: '1234567890.25' }, 'row 2 of its table, column 4'],
      ['INV-0103', { gainLoss: '-123456789.00' }, 'row 1 of its table, column 7'],
    ] as const;
    for (const [ref, line, where] of cases) {
      let thrown: unknown;
      try {
        render(lined(ref, line), TEMPLATES, FIXED_LOCK);
      } catch (error) {
        thrown = error;
      }
      expect(thrown).toBeInstanceOf(FileNotWritableError);
      expect((thrown as Error).message).toBe(
        `The document cannot be made: the row of ${ref} in the section Positions (${where}) holds a figure wider than its column.`,
      );
      expect((thrown as Error).message).not.toMatch(/1234|123,456/);
    }
    // The widest that fits, 60.5 points, is made and read back whole, on one line of its cell.
    const widest = lined('INV-0101', { beginNav: '-99999999.99' });
    const positions = tableUnder(await layoutOf(first(widest).bytes), 'Positions');
    expect(positions.rows[1]?.[3]?.text).toBe('-99,999,999.99');
  });

  it('a file over the size limit refuses them all, and a content with no file has no document', () => {
    const sizes = files().map((f) => f.bytes.length);
    const small = packageFilesRenderer({ ...SETTINGS, maxBytes: Math.max(...sizes) - 1 });
    expect(small(FIXED_CONTENT, TEMPLATES, FIXED_LOCK)).toEqual({ refused: 'too_large' });
    expect(
      render({ ...FIXED_CONTENT, basis: 'net', template: null }, TEMPLATES, FIXED_LOCK),
    ).toEqual({ refused: 'net_basis' });
    // No line names a vehicle: the workbook alone.
    const empty = { ...FIXED_CONTENT, lines: [], footnotes: [], clientLines: [], movers: [] };
    expect(files(empty).map((f) => f.code)).toEqual(['client_quarterly_workbook']);
    // Without a document template in the file, a package is its workbook, as before.
    const workbookOnly = { ...TEMPLATES, templates: TEMPLATES.templates.filter((t) => t !== V1) };
    const result = render(FIXED_CONTENT, workbookOnly, FIXED_LOCK);
    expect('refused' in result ? null : result.map((f) => f.code)).toEqual([
      'client_quarterly_workbook',
    ]);
  });

  it('a later version of the document stands beside the first, and the highest serving the basis is made', () => {
    const v2 = { ...V1, version: 2, title: 'Quarterly review' };
    const net = { ...V1, version: 3, bases: ['net' as const] };
    const result = render(
      FIXED_CONTENT,
      { ...TEMPLATES, templates: [...TEMPLATES.templates, v2, net] },
      FIXED_LOCK,
    );
    expect('refused' in result ? null : result.map((f) => [f.code, f.templateVersion])).toEqual([
      ['client_quarterly_workbook', 1],
      [CODE, 2],
      [CODE, 2],
    ]);
  });

  it('render takes the content, the templates and the lock, and nothing else', () => {
    expectTypeOf<Parameters<PackageFilesRenderer>>().toEqualTypeOf<
      [content: StoredContent, templates: ReportTemplateFile, lock: FileLock]
    >();
    expect(render).toHaveLength(3);
  });
});

describe('version 2 of the document: the approved statistic it cites (decision 0031 S29)', () => {
  const V2 = TEMPLATES.templates.find((t) => t.code === CODE && t.version === 2)!;
  const recorded = (name: string): string =>
    readFileSync(
      new URL(`./__snapshots__/vehicle_quarterly_document.v2.${name}`, import.meta.url),
      'utf8',
    );
  const LABEL = 'Firm co-investments completed';
  /** The fixture of version 5 without the deck among its files, whose own tests hold it (deck.test.ts). */
  const CITED: StoredContent = {
    ...CITED_CONTENT,
    files: CITED_CONTENT.files.filter((f) => f.code !== 'client_summary_deck'),
  };
  /** The value beside a label in a document's run of fields. */
  async function fieldOf(bytes: Uint8Array, label: string): Promise<string | undefined> {
    for (const block of await gridOf(bytes))
      if (typeof block !== 'string') for (const row of block) if (row[0] === label) return row[1];
    return undefined;
  }

  it('is made of a content of version 5, one per vehicle, and the first has the hash on record', () => {
    const made = documents(CITED);
    expect(made.map((f) => [f.templateVersion, f.fileName])).toEqual([
      [2, '2025-q2-gross-v1-vehicle-1.docx'],
      [2, '2025-q2-gross-v1-vehicle-2.docx'],
    ]);
    expect(sha256(made[0]!.bytes)).toBe(recorded('sha256').trim());
    const again = documents(structuredClone(CITED));
    expect(again.map((f) => sha256(f.bytes))).toEqual(made.map((f) => sha256(f.bytes)));
  });

  it('geometry and token-fill snapshots: the layout and the blocks read back equal those of version 2', async () => {
    const bytes = documents(CITED)[0]!.bytes;
    expect(documentGeometry(await layoutOf(bytes), V2)).toEqual(
      JSON.parse(recorded('geometry.json')),
    );
    expect(await gridOf(bytes)).toEqual(JSON.parse(recorded('grid.json')));
  });

  it('prints the value with its as-of date in words in every vehicle, and the placeholder when the content records none', async () => {
    for (const file of documents(CITED))
      expect(await fieldOf(file.bytes, LABEL), file.fileName).toBe('14 as of Mar 31, 2025');
    // Never a number made up, never another statistic: the missing-value placeholder.
    const none = { ...CITED, statistics: [] };
    expect(await fieldOf(documents(none)[0]!.bytes, LABEL)).toBe(MISSING);
    const other = {
      ...CITED,
      statistics: [{ ...CITED_CONTENT.statistics[0]!, name: 'deals_closed' }],
    };
    expect(await fieldOf(documents(other)[0]!.bytes, LABEL)).toBe(MISSING);
    // Version 1, made of a content of version 3, prints no statistic.
    expect(await fieldOf(first().bytes, LABEL)).toBeUndefined();
  });
});

describe('documentGeometry', () => {
  it('refuses a file that is not the template: another run of blocks, or a cell set off its column', async () => {
    const layout = await layoutOf(first().bytes);
    const shorter = { ...V1, sheets: V1.sheets.slice(0, 2) };
    expect(() => documentGeometry(layout, shorter)).toThrow(/blocks/);
    const positions = layout.blocks.findIndex(
      (b) => b.kind === 'paragraph' && b.text === 'Positions',
    );
    const moved = structuredClone(layout);
    (moved.blocks[positions + 1] as LayoutTable).rows[1]![4]!.align = 'left';
    expect(() => documentGeometry(moved, V1)).toThrow(/Positions.*row 2, column 5/);
  });
});
