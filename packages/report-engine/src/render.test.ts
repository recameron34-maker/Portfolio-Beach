import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, expectTypeOf, it } from 'vitest';
import { readLayout, readWorkbook } from '@pb/xlsx';
import { nodeInflateRaw } from '@pb/xlsx/node';
import { readZipDirectory, readZipEntry } from '@pb/xlsx/package';
import type { FileLock, KeptLock } from './bind.js';
import { parseBrandColors } from './deck-page.js';
import {
  CHANGED_CONTENT,
  CHANGED_LOCK,
  CITED_CONTENT,
  FIXED_CONTENT,
  FIXED_LOCK,
} from './fixtures/package-content.js';
import { workbookGeometry } from './geometry.js';
import {
  XLSX_MEDIA_TYPE,
  fileLockOf,
  fileRefusalOf,
  packageFileRenderer,
  packageFilesRenderer,
  parseFileMaxBytes,
  renderSettingsOf,
  reviewLockOf,
} from './render.js';
import type { PackageFile, PackageFileRenderer, RenderedFile, StoredContent } from './render.js';
import type { ReportTemplateFile } from './template.js';

/*
 * The file of a package and its locks (decision 0031, D5, D8, D9 and D16; docs/04 M14:
 * "Regenerating a package with unchanged data produces identical shape geometry (snapshot
 * test)"). The fixtures are hand-built contents with fictional names; the snapshots beside this
 * file are version 1 of client_quarterly_workbook, and a change to any of them is a change a
 * client would see.
 */

const config = (name: string): unknown =>
  JSON.parse(readFileSync(new URL(`../../../config/${name}`, import.meta.url), 'utf8'));
const snapshot = (name: string): string =>
  readFileSync(
    new URL(`./__snapshots__/client_quarterly_workbook.v1.${name}`, import.meta.url),
    'utf8',
  );

const TEMPLATES = config('report_templates.json') as ReportTemplateFile;
const V1 = TEMPLATES.templates[0]!;
const MISSING = (config('brand.json') as { missingValue: string }).missingValue;
const BRAND = parseBrandColors((config('brand.json') as { colors: unknown }).colors);
const MAX_BYTES = parseFileMaxBytes(
  (config('definitions.json') as { reporting: { fileMaxBytes?: unknown } }).reporting.fileMaxBytes,
);
const render = packageFileRenderer({ maxBytes: MAX_BYTES, missing: MISSING, brand: BRAND });

const sha256 = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');
const read = { inflateRaw: nodeInflateRaw };

function file(content: StoredContent = FIXED_CONTENT, lock: FileLock = FIXED_LOCK): RenderedFile {
  const result = render(content, TEMPLATES, lock);
  if ('refused' in result) throw new Error(`refused: ${result.refused}`);
  return result;
}
const refusal = (content: StoredContent, with_ = render): unknown => {
  const result = with_(content, TEMPLATES, FIXED_LOCK);
  return 'refused' in result ? result.refused : null;
};
const geometryOf = async (bytes: Uint8Array) => workbookGeometry(await readLayout(bytes, read), V1);
const gridOf = async (bytes: Uint8Array) => (await readWorkbook(bytes, read)).sheets;

/** Every part of the file as text, by its name in the zip. */
async function parts(bytes: Uint8Array): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  for (const [name, entry] of readZipDirectory(bytes)) {
    const part = await readZipEntry(bytes, entry, nodeInflateRaw, MAX_BYTES);
    out.set(name, new TextDecoder().decode(part));
  }
  return out;
}

describe('the file of a package', () => {
  it('the same content gives the same bytes twice, and the hash on record', () => {
    const once = file();
    const again = render(structuredClone(FIXED_CONTENT), structuredClone(TEMPLATES), {
      ...FIXED_LOCK,
    });
    expect('refused' in again ? null : sha256(again.bytes)).toBe(sha256(once.bytes));
    expect(sha256(once.bytes)).toBe(snapshot('sha256').trim());
    // The period, the basis and the version, and no client name (decision 0031, D11).
    expect(once.fileName).toBe('2025-q2-gross-v1.xlsx');
    expect(once.mediaType).toBe(XLSX_MEDIA_TYPE);
  });

  it('a content of each earlier version still renders byte for byte: versions 2 and 3, whose files cite no statistic', () => {
    /** A content as version 2 stored it: no note names the version of its library. */
    const versionTwo = (content: StoredContent): StoredContent => ({
      ...content,
      contentVersion: 2,
      notes: (content.notes ?? []).map(({ code, text }) => ({ code, text })),
    });
    expect(FIXED_CONTENT.contentVersion).toBe(3);
    expect(CHANGED_CONTENT.contentVersion).toBe(3);
    // Each file these contents became before version 5: its template and version, its
    // vehicle, its name and its hash, recorded from the engine before the statistic was added.
    const fixed = [
      [
        'client_quarterly_workbook',
        1,
        null,
        '2025-q2-gross-v1.xlsx',
        'd53c92cb8b8e1e9f2ec01b4107340375470db200c5410ba711a976ac0d06e35a',
      ],
      [
        'vehicle_quarterly_document',
        1,
        '1',
        '2025-q2-gross-v1-vehicle-1.docx',
        'f77f79b6dfe95f4f033f60f89adcb10cfa3a75f17e379727f96e8471a6b747d0',
      ],
      [
        'vehicle_quarterly_document',
        1,
        '2',
        '2025-q2-gross-v1-vehicle-2.docx',
        '4c543931d30176cbcd1336bfdcec25ac62d12930d2685fa828282cf77006f979',
      ],
      [
        'client_summary_deck',
        1,
        null,
        '2025-q2-gross-v1.pptx',
        '514827fbff2ea9f3045d68740dae9a0412d0597844ff5205f5df6af8ad9f811a',
      ],
    ];
    const changed = [
      [
        'client_quarterly_workbook',
        1,
        null,
        '2025-q3-gross-v2.xlsx',
        '658396fee57316aaa6351a5977e389d9a3c4a4ba512a880653e7c71e73cdf193',
      ],
      [
        'vehicle_quarterly_document',
        1,
        '1',
        '2025-q3-gross-v2-vehicle-1.docx',
        'b1d67004dc370ca1752fbcfb8bd96ed8ce39ec4f054daf6641a92f6a93d66b17',
      ],
      [
        'vehicle_quarterly_document',
        1,
        '2',
        '2025-q3-gross-v2-vehicle-2.docx',
        'e12d9af905402f819e26bac078f0f83ed8eb0f9c3ed7b0f20983abe89ac56ca8',
      ],
      [
        'client_summary_deck',
        1,
        null,
        '2025-q3-gross-v2.pptx',
        'b0cf4d82500c315bdb77ea31cb14872ae189821e28fb5556746bd3bdd5840db0',
      ],
    ];
    const review = [
      [
        'client_quarterly_workbook',
        1,
        null,
        '2025-q2-gross-v3-review.xlsx',
        '3ac7ca482fdb9f607d1e06f6113e9ae40d91e709ca94e30e885ca2756d518598',
      ],
      [
        'vehicle_quarterly_document',
        1,
        '1',
        '2025-q2-gross-v3-vehicle-1-review.docx',
        '383d69e5248e80a8058298d47e2f59468bcc0c8bb60e9ae4f392d8a1cc1d1d1d',
      ],
      [
        'vehicle_quarterly_document',
        1,
        '2',
        '2025-q2-gross-v3-vehicle-2-review.docx',
        'ac76c9b127c676d56b03fc17327c24b7cfcf8fb4b4939c9c9ba237ff9fc7339a',
      ],
      [
        'client_summary_deck',
        1,
        null,
        '2025-q2-gross-v3-review.pptx',
        'eac5da9601338cc2b65f7a8f52ff5c087af15272995e1fbe74bd5cfe9e3e937a',
      ],
    ];
    const all = packageFilesRenderer({ maxBytes: MAX_BYTES, missing: MISSING, brand: BRAND });
    const made = (content: StoredContent, lock: FileLock): unknown[][] => {
      const files = all(content, TEMPLATES, lock);
      if ('refused' in files) throw new Error(`refused: ${files.refused}`);
      return files.map((f) => [
        f.code,
        f.templateVersion,
        f.vehicleRef,
        f.fileName,
        sha256(f.bytes),
      ]);
    };
    for (const version of [versionTwo, (content: StoredContent) => content]) {
      expect(made(version(FIXED_CONTENT), FIXED_LOCK)).toEqual(fixed);
      expect(made(version(CHANGED_CONTENT), CHANGED_LOCK)).toEqual(changed);
      expect(made(version(FIXED_CONTENT), reviewLockOf(3))).toEqual(review);
    }
    expect(sha256(file(versionTwo(FIXED_CONTENT)).bytes)).toBe(snapshot('sha256').trim());
    // A version this engine never wrote is not read.
    for (const contentVersion of [4, 6])
      expect(refusal({ ...FIXED_CONTENT, contentVersion })).toBe('content_before_files');
  });

  it('a content of version 5 is the same workbook and deck, and each vehicle has the document that cites the statistic', () => {
    const all = packageFilesRenderer({ maxBytes: MAX_BYTES, missing: MISSING, brand: BRAND });
    const files = all(CITED_CONTENT, TEMPLATES, FIXED_LOCK);
    if ('refused' in files) throw new Error(`refused: ${files.refused}`);
    const fixed = all(FIXED_CONTENT, TEMPLATES, FIXED_LOCK);
    if ('refused' in fixed) throw new Error(`refused: ${fixed.refused}`);
    expect(files.map((f) => [f.code, f.templateVersion, f.vehicleRef])).toEqual([
      ['client_quarterly_workbook', 1, null],
      ['vehicle_quarterly_document', 2, '1'],
      ['vehicle_quarterly_document', 2, '2'],
      ['client_summary_deck', 1, null],
    ]);
    // The workbook and the deck print no statistic: the same bytes as the content of version 3.
    const byCode = (list: PackageFile[], code: string) =>
      list.filter((f) => f.code === code).map((f) => sha256(f.bytes));
    for (const code of ['client_quarterly_workbook', 'client_summary_deck'])
      expect(byCode(files, code)).toEqual(byCode(fixed, code));
  });

  it('geometry snapshot: the layout read back equals the snapshot of version 1', async () => {
    expect(await geometryOf(file().bytes)).toEqual(JSON.parse(snapshot('geometry.json')));
  });

  it('layout lock: changed figures, an added line and a removed line give the same geometry', async () => {
    const changed = file(CHANGED_CONTENT, CHANGED_LOCK);
    expect(sha256(changed.bytes)).not.toBe(sha256(file().bytes));
    expect(await geometryOf(changed.bytes)).toEqual(JSON.parse(snapshot('geometry.json')));
    // No line at all leaves every table at its header, and the geometry where it was.
    const empty = { ...FIXED_CONTENT, lines: [], footnotes: [], clientLines: [], movers: [] };
    expect(await geometryOf(file(empty).bytes)).toEqual(JSON.parse(snapshot('geometry.json')));
  });

  it('token-fill snapshot: the grid read back equals the snapshot', async () => {
    expect(await gridOf(file().bytes)).toEqual(JSON.parse(snapshot('grid.json')));
  });

  it("every figure read back from the file equals the content's decimal string", async () => {
    for (const content of [FIXED_CONTENT, CHANGED_CONTENT]) {
      const sheets = await gridOf(file(content).bytes);
      const rows = (name: string): string[][] =>
        sheets.find((s) => s.name === name)?.rows.slice(1) ?? [];
      expect(rows('Positions').map((row) => row.slice(4, 9))).toEqual(
        content.lines.map((l) =>
          [l.beginNav, l.contributions, l.distributions, l.gainLoss, l.endNav].map(
            (figure) => figure ?? MISSING,
          ),
        ),
      );
      expect(rows('Client share').map((row) => row.slice(2, 4))).toEqual(
        content.clientLines.map((c) => [c.ownershipPct, c.nav]),
      );
    }
  });

  it('a missing figure is the missing placeholder as text, never zero and never empty', async () => {
    const bytes = file().bytes;
    const positions = (await readLayout(bytes, read)).sheets[1]!;
    const grid = (await gridOf(bytes))[1]!.rows;
    const kind = (reference: string) => positions.cells.find((c) => c.reference === reference);
    // INV-0103 was entered in the quarter (no begin NAV); INV-0104 has no mark to report.
    for (const reference of ['E4', 'H5', 'I5', 'J5']) {
      expect(kind(reference), reference).toMatchObject({ kind: 'text', style: 'text' });
    }
    expect([grid[3]?.[4], grid[4]?.[7], grid[4]?.[8], grid[4]?.[9]]).toEqual(
      Array.from({ length: 4 }, () => MISSING),
    );
    // A zero on record is a number, and a figure on record is never the placeholder.
    expect(kind('G2')).toMatchObject({ kind: 'number', style: 'money' });
    expect(grid[1]?.[6]).toBe('0');
    expect(MISSING).not.toBe('');
    expect(MISSING).not.toBe('0');
  });

  it('no part of the file holds what the content carries and no template prints: a tie-out explanation, a commentary key', async () => {
    const MARKERS = {
      commentaryKey: 'MARKER-COMMENTARY-KEY-7Q',
      tieOut: 'MARKER-TIE-OUT-7Q',
    };
    // Both markers sit inside the content, so the binder could reach them. What is outside the
    // content (the change log, an override reason, a person) the renderer is never handed: the
    // type test below holds it to three inputs.
    const detail = {
      content: {
        ...FIXED_CONTENT,
        commentary: [{ ref: 'INV-0101', moversKey: MARKERS.commentaryKey }],
        priorRelease: {
          endNav: { 'INV-0101': '12450950.25' },
          explanations: { 'INV-0102': MARKERS.tieOut },
        },
      },
    };
    const bytes = file(detail.content).bytes;
    const whole = new TextDecoder('latin1').decode(bytes);
    const read_ = await parts(bytes);
    expect(read_.size).toBeGreaterThan(4);
    for (const marker of Object.values(MARKERS)) {
      expect(whole.includes(marker), marker).toBe(false);
      for (const [name, text] of read_)
        expect(text.includes(marker), `${marker} in ${name}`).toBe(false);
    }
    // The search finds what is there: the client's name is in the cover.
    expect([...read_.values()].some((text) => text.includes(FIXED_CONTENT.names.client))).toBe(
      true,
    );
  });

  it('the file holds no formula', async () => {
    for (const [name, text] of await parts(file().bytes)) {
      expect(/<f[\s>/]/.test(text), name).toBe(false);
    }
  });

  it('fileLockOf makes the lock of an approval: its day is the UTC date of the approval time', () => {
    const approval = { version: 3, contentHash: FIXED_LOCK.contentHash };
    expect(fileLockOf({ ...approval, approvedAt: '2025-08-14T23:59:59.999Z' })).toEqual({
      ...approval,
      approvedOn: '2025-08-14',
    });
    expect(fileLockOf({ ...approval, approvedAt: '2025-08-14T22:30:00-05:00' }).approvedOn).toBe(
      '2025-08-15',
    );
    expect(() => fileLockOf({ ...approval, approvedAt: 'soon' })).toThrow(RangeError);
  });

  it('fileRefusalOf says before any render why a content can have no file, as the renderer would', () => {
    const { contentVersion: _version, names: _names, notes: _notes, ...versionOne } = FIXED_CONTENT;
    const cases: StoredContent[] = [
      FIXED_CONTENT,
      CHANGED_CONTENT,
      { ...FIXED_CONTENT, basis: 'net', template: null },
      { ...FIXED_CONTENT, basis: 'net' },
      versionOne,
      { ...FIXED_CONTENT, template: null },
      { ...FIXED_CONTENT, template: { code: 'client_quarterly_workbook', version: 7 } },
    ];
    expect(cases.map((content) => fileRefusalOf(content, TEMPLATES))).toEqual([
      null,
      null,
      'net_basis',
      'net_basis',
      'content_before_files',
      'template_missing',
      'template_missing',
    ]);
    for (const content of cases) expect(fileRefusalOf(content, TEMPLATES)).toBe(refusal(content));
  });

  it('a net basis, content of version 1, a missing template or a file over the size limit is refused with its reason code', () => {
    expect(refusal({ ...FIXED_CONTENT, basis: 'net', template: null })).toBe('net_basis');
    // A net content that names the gross template is refused all the same: the template lists gross only.
    expect(refusal({ ...FIXED_CONTENT, basis: 'net' })).toBe('net_basis');

    const {
      contentVersion: _version,
      names: _names,
      notes: _notes,
      template: _template,
      ...versionOne
    } = FIXED_CONTENT;
    expect(refusal(versionOne)).toBe('content_before_files');
    expect(refusal({ ...versionOne, template: FIXED_CONTENT.template })).toBe(
      'content_before_files',
    );

    expect(refusal({ ...FIXED_CONTENT, template: null })).toBe('template_missing');
    const { template: _none, ...unnamed } = FIXED_CONTENT;
    expect(refusal(unnamed)).toBe('template_missing');
    expect(
      refusal({ ...FIXED_CONTENT, template: { code: 'client_quarterly_workbook', version: 7 } }),
    ).toBe('template_missing');

    const small = packageFileRenderer({
      maxBytes: file().bytes.length - 1,
      missing: MISSING,
      brand: BRAND,
    });
    expect(refusal(FIXED_CONTENT, small)).toBe('too_large');
    const exact = packageFileRenderer({
      maxBytes: file().bytes.length,
      missing: MISSING,
      brand: BRAND,
    });
    expect(refusal(FIXED_CONTENT, exact)).toBeNull();
  });

  it('render takes the content, the template and the lock, and nothing else', () => {
    expectTypeOf<Parameters<PackageFileRenderer>>().toEqualTypeOf<
      [content: StoredContent, templates: ReportTemplateFile, lock: FileLock]
    >();
    expectTypeOf<keyof KeptLock>().toEqualTypeOf<'version' | 'contentHash' | 'approvedOn'>();
    expectTypeOf<ReturnType<typeof fileLockOf>>().toEqualTypeOf<KeptLock>();
    expect(render).toHaveLength(3);
  });

  it('reads its size limit from config, and refuses a limit that is not a whole number above zero', () => {
    expect(MAX_BYTES).toBeGreaterThan(file(CHANGED_CONTENT, CHANGED_LOCK).bytes.length);
    for (const bad of [undefined, null, '5000000', 0, -1, 1.5, Number.NaN]) {
      expect(() => parseFileMaxBytes(bad), String(bad)).toThrow(/reporting\.fileMaxBytes/);
    }
  });

  it('renderSettingsOf reads the three settings of a renderer from the two config files, and names a key that is missing', () => {
    const definitions = config('definitions.json');
    const brand = config('brand.json') as Record<string, unknown>;
    expect(renderSettingsOf(definitions, brand)).toEqual({
      maxBytes: MAX_BYTES,
      missing: MISSING,
      brand: BRAND,
    });
    expect(() => renderSettingsOf({}, brand)).toThrow(/reporting\.fileMaxBytes/);
    for (const missingValue of [undefined, '', ' ', 7])
      expect(() => renderSettingsOf(definitions, { ...brand, missingValue })).toThrow(
        'config/brand.json: missingValue is missing or empty',
      );
    expect(() => renderSettingsOf(definitions, { ...brand, colors: undefined })).toThrow(
      'config/brand.json: colors is missing',
    );
    expect(() => renderSettingsOf(definitions, null)).toThrow(/config\/brand\.json/);
  });
});

describe('workbookGeometry', () => {
  it('refuses a file whose cell is not in the style of its column', async () => {
    const offStyle = {
      ...V1,
      sheets: V1.sheets.map((sheet, index) =>
        index !== 2
          ? sheet
          : {
              ...sheet,
              blocks: sheet.blocks.map((b) =>
                b.kind !== 'table'
                  ? b
                  : {
                      ...b,
                      columns: b.columns.map((c, i) => (i === 3 ? { ...c, style: 'percent' } : c)),
                    },
              ),
            },
      ),
    };
    const layout = await readLayout(file().bytes, read);
    expect(() => workbookGeometry(layout, offStyle)).toThrow(/Client share!D2/);
  });
});
