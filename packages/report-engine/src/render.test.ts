import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, expectTypeOf, it } from 'vitest';
import { CALC_VERSION } from '@pb/calc';
import { readLayout, readWorkbook } from '@pb/xlsx';
import { nodeInflateRaw } from '@pb/xlsx/node';
import { readZipDirectory, readZipEntry } from '@pb/xlsx/package';
import type { FileLock, KeptLock } from './bind.js';
import type { ClientReportSpecs } from './content.js';
import { parseBrandColors } from './deck-page.js';
import {
  CHANGED_CONTENT,
  CHANGED_LOCK,
  CITED_CONTENT,
  FIXED_CONTENT,
  FIXED_LOCK,
  REALIZED_CONTENT,
} from './fixtures/package-content.js';
import { workbookGeometry } from './geometry.js';
import {
  XLSX_MEDIA_TYPE,
  fileLockOf,
  fileRefusalOf,
  overrideMarksOf,
  packageFileRenderer,
  packageFilesAhead,
  packageFilesFor,
  packageFilesRenderer,
  parseFileMaxBytes,
  plannedPackageFiles,
  qaOverridesOf,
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
    expect(refusal({ ...FIXED_CONTENT, contentVersion: 7 })).toBe('content_before_files');
  });

  it('a content of version 6 is the same files as version 5: no file prints the calculation version (S15)', () => {
    const all = packageFilesRenderer({ maxBytes: MAX_BYTES, missing: MISSING, brand: BRAND });
    const six = { ...CITED_CONTENT, contentVersion: 6 as const, calcVersion: CALC_VERSION };
    const bytesOf = (made: ReturnType<typeof all>): string[] =>
      'refused' in made ? [made.refused] : made.map((f) => sha256(f.bytes));
    expect(bytesOf(all(six, TEMPLATES, FIXED_LOCK))).toEqual(
      bytesOf(all(CITED_CONTENT, TEMPLATES, FIXED_LOCK)),
    );
  });

  it('a content of version 5 is the same workbook and deck as version 4, and each vehicle has the document that cites the statistic', () => {
    const all = packageFilesRenderer({ maxBytes: MAX_BYTES, missing: MISSING, brand: BRAND });
    const files = all(CITED_CONTENT, TEMPLATES, FIXED_LOCK);
    if ('refused' in files) throw new Error(`refused: ${files.refused}`);
    const fixed = all(FIXED_CONTENT, TEMPLATES, FIXED_LOCK);
    if ('refused' in fixed) throw new Error(`refused: ${fixed.refused}`);
    const realized = all(REALIZED_CONTENT, TEMPLATES, FIXED_LOCK);
    if ('refused' in realized) throw new Error(`refused: ${realized.refused}`);
    expect(files.map((f) => [f.code, f.templateVersion, f.vehicleRef])).toEqual([
      ['client_quarterly_workbook', 1, null],
      ['vehicle_quarterly_document', 2, '1'],
      ['vehicle_quarterly_document', 2, '2'],
      ['client_summary_deck', 2, null],
    ]);
    // The workbook and the deck print no statistic: the same bytes as the content of version 4,
    // and the workbook, which prints no realization either, the same as version 3's.
    const byCode = (list: PackageFile[], code: string) =>
      list.filter((f) => f.code === code).map((f) => sha256(f.bytes));
    for (const code of ['client_quarterly_workbook', 'client_summary_deck'])
      expect(byCode(files, code)).toEqual(byCode(realized, code));
    expect(byCode(files, 'client_quarterly_workbook')).toEqual(
      byCode(fixed, 'client_quarterly_workbook'),
    );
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

describe('content stored before version 4 (decision 0031, S24 decision 6)', () => {
  /** A content of version 3 as version 2 stored it: no note names the version of its library. */
  const versionTwo = (content: StoredContent): StoredContent => ({
    ...content,
    contentVersion: 2,
    notes: (content.notes ?? []).map(({ code, text }) => ({ code, text })),
  });
  const renderAll = packageFilesRenderer({ maxBytes: MAX_BYTES, missing: MISSING, brand: BRAND });
  const made = (content: StoredContent, lock: FileLock) => {
    const files = renderAll(content, TEMPLATES, lock);
    if ('refused' in files) throw new Error(`refused: ${files.refused}`);
    return files.map((f) => [f.code, f.templateVersion, f.vehicleRef, f.fileName, sha256(f.bytes)]);
  };
  /** Each file these contents became before version 4: its template and version, its vehicle, its name and its hash. */
  const BEFORE = {
    fixed: [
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
    ],
    review: [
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
    ],
    changed: [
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
    ],
  };

  it('a content of version 2 or 3 still becomes exactly the files and bytes it became before', () => {
    // The templates hold a later deck, which prints what only a content of version 4 holds.
    const decks = TEMPLATES.templates.filter((t) => t.code === 'client_summary_deck');
    expect(decks.map((t) => t.version)).toEqual([1, 2]);
    for (const content of [FIXED_CONTENT, versionTwo(FIXED_CONTENT)]) {
      expect(made(content, FIXED_LOCK)).toEqual(BEFORE.fixed);
      expect(made(content, reviewLockOf(3))).toEqual(BEFORE.review);
      // Nothing of an older content may be overridden: no file it becomes marks an element.
      expect(overrideMarksOf(content, TEMPLATES)).toEqual({});
    }
    for (const content of [CHANGED_CONTENT, versionTwo(CHANGED_CONTENT)])
      expect(made(content, CHANGED_LOCK)).toEqual(BEFORE.changed);
  });
});

describe("the files a client's package becomes (decision 0031 D24, S25 decisions 6 and 7)", () => {
  const SPEC = config('client_reports.json') as ClientReportSpecs;
  const GAMMA = 'Client Gamma Insurance';
  const ALPHA = 'Client Alpha Pension';
  const WORKBOOK = { code: 'client_quarterly_workbook', version: 1 };
  const DOCUMENT = { code: 'vehicle_quarterly_document', version: 2 };
  const DECK = { code: 'client_summary_deck', version: 2 };
  const renderAll = packageFilesRenderer({ maxBytes: MAX_BYTES, missing: MISSING, brand: BRAND });
  /** Each file an approval makes of a content: its template, version and vehicle, and its hash. */
  const made = (content: StoredContent, templates: ReportTemplateFile = TEMPLATES) => {
    const files = renderAll(content, templates, FIXED_LOCK);
    if ('refused' in files) throw new Error(`refused: ${files.refused}`);
    return files.map((f) => [f.code, f.templateVersion, f.vehicleRef, sha256(f.bytes)]);
  };
  /** The fixture of version 5 as generation records it for a client's gross package. */
  const generated = (client: string, templates: ReportTemplateFile = TEMPLATES): StoredContent => {
    const files = packageFilesFor(SPEC, templates, client, 'gross');
    return { ...CITED_CONTENT, files, template: files[0] ?? null };
  };

  it("a client's package becomes the files its spec lists for its basis", () => {
    // One seeded client lists the workbook and the deck; a client the spec does not name takes
    // the default.
    expect(packageFilesFor(SPEC, TEMPLATES, GAMMA, 'gross')).toEqual([WORKBOOK, DECK]);
    expect(packageFilesFor(SPEC, TEMPLATES, ALPHA, 'gross')).toEqual([WORKBOOK, DOCUMENT, DECK]);
    const every = made(generated(ALPHA));
    expect(every.map(([code, version, vehicle]) => [code, version, vehicle])).toEqual([
      [WORKBOOK.code, 1, null],
      [DOCUMENT.code, 2, '1'],
      [DOCUMENT.code, 2, '2'],
      [DECK.code, 2, null],
    ]);
    // The smaller set is the same files, byte for byte, and only those.
    expect(made(generated(GAMMA))).toEqual(every.filter(([code]) => code !== DOCUMENT.code));
    // Before approval the package lists exactly those, and the deck still offers its overrides.
    const planned = plannedPackageFiles(generated(GAMMA), TEMPLATES, reviewLockOf(3));
    expect('refused' in planned ? planned : planned.map((f) => f.code)).toEqual([
      WORKBOOK.code,
      DECK.code,
    ]);
    expect(overrideMarksOf(generated(GAMMA), TEMPLATES)).toEqual({
      realization: ['none', 'partial', 'full'],
    });
  });

  it('a net basis still gets no file', () => {
    for (const client of [GAMMA, ALPHA])
      expect(packageFilesFor(SPEC, TEMPLATES, client, 'net')).toEqual([]);
    expect(packageFilesFor(SPEC, TEMPLATES, ALPHA, null)).toEqual([]);
    const net: StoredContent = { ...REALIZED_CONTENT, basis: 'net', files: [], template: null };
    expect(fileRefusalOf(net, TEMPLATES)).toBe('net_basis');
    expect(renderAll(net, TEMPLATES, FIXED_LOCK)).toEqual({ refused: 'net_basis' });
    expect(plannedPackageFiles(net, TEMPLATES, reviewLockOf(1))).toEqual({ refused: 'net_basis' });
    expect(overrideMarksOf(net, TEMPLATES)).toEqual({});
    // A gross package whose spec lists no file has none either: no template is on record for it.
    const none: StoredContent = { ...REALIZED_CONTENT, files: [], template: null };
    expect(fileRefusalOf(none, TEMPLATES)).toBe('template_missing');
  });

  it('a template version added after generation does not change the files of a generated package', () => {
    const content = generated(GAMMA);
    const deck = TEMPLATES.templates.find((t) => t.code === DECK.code && t.version === 2);
    if (deck === undefined) throw new Error('the shipped templates hold version 2 of the deck');
    const later: ReportTemplateFile = {
      ...TEMPLATES,
      templates: [...TEMPLATES.templates, { ...deck, version: 3 }],
    };
    // A generation from here on records the new version...
    expect(packageFilesFor(SPEC, later, GAMMA, 'gross')).toEqual([
      WORKBOOK,
      { ...DECK, version: 3 },
    ]);
    // ...and the package generated before it still becomes what it recorded, byte for byte.
    expect(made(content, later)).toEqual(made(content));
    // A version it recorded that has left the file is missing: no other version stands in.
    const without = { ...TEMPLATES, templates: TEMPLATES.templates.filter((t) => t !== deck) };
    expect(fileRefusalOf(content, without)).toBe('template_missing');
  });

  it('names before the approval the files a content becomes, as its review copies list them less their names, and none for a content that can have none (S25 decision 8)', () => {
    expect(packageFilesAhead(generated(GAMMA), TEMPLATES)).toEqual([
      {
        code: WORKBOOK.code,
        templateVersion: 1,
        format: 'xlsx',
        title: 'Quarterly report',
        vehicleRef: null,
      },
      {
        code: DECK.code,
        templateVersion: 2,
        format: 'pptx',
        title: 'Quarterly summary',
        vehicleRef: null,
      },
    ]);
    const planned = plannedPackageFiles(generated(ALPHA), TEMPLATES, reviewLockOf(3));
    if ('refused' in planned) throw new Error(`refused: ${planned.refused}`);
    expect(packageFilesAhead(generated(ALPHA), TEMPLATES)).toEqual(
      planned.map(({ fileName: _name, mediaType: _type, ...file }) => file),
    );
    expect(planned.map((f) => f.vehicleRef)).toEqual([null, null, '1', '2']);
    const net: StoredContent = { ...REALIZED_CONTENT, basis: 'net', files: [], template: null };
    expect(packageFilesAhead(net, TEMPLATES)).toEqual([]);
    const none: StoredContent = { ...REALIZED_CONTENT, files: [], template: null };
    expect(packageFilesAhead(none, TEMPLATES)).toEqual([]);
  });

  it('a code no version of which serves the basis is refused by name, never left out', () => {
    const spec: ClientReportSpecs = {
      default: { gross: [DECK.code], net: [DECK.code] },
      clients: {},
    };
    expect(() => packageFilesFor(spec, TEMPLATES, GAMMA, 'net')).toThrow(
      'no version of "client_summary_deck" serves a net package',
    );
  });
});

describe('qaOverridesOf, what QA-OVR-01 reads of a generation (S24, decision 2)', () => {
  it("takes the marks of the new content's files and names a position the generation dropped by the company the content before it gave", () => {
    const live = [{ elementId: 'realization:INV-0101', value: 'full' }];
    const { 'INV-0101': dropped, ...kept } = REALIZED_CONTENT.names.lines;
    const after: StoredContent = {
      ...REALIZED_CONTENT,
      lines: REALIZED_CONTENT.lines.slice(1),
      names: { ...REALIZED_CONTENT.names, lines: kept },
    };
    const read = qaOverridesOf(live, after, TEMPLATES, REALIZED_CONTENT);
    expect(read.live).toEqual(live);
    expect(read.marks).toEqual({ realization: ['none', 'partial', 'full'] });
    expect(read.companies['INV-0101']).toBe(dropped?.company);
    expect(read.companies['INV-0104']).toBe('Pinecrest Diagnostics');
    // Before the first generation there is no content before it: the new one names its own.
    expect(qaOverridesOf(live, after, TEMPLATES, null).companies).not.toHaveProperty('INV-0101');
    // Content of version 3 takes deck v1, which marks nothing.
    expect(qaOverridesOf(live, FIXED_CONTENT, TEMPLATES, null).marks).toEqual({});
  });
});
