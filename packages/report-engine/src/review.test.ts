import { readFileSync } from 'node:fs';
import { describe, expect, expectTypeOf, it } from 'vitest';
import { dateWords } from '@pb/calc';
import { readDocumentLayout } from '@pb/docx';
import { readDeckLayout } from '@pb/pptx';
import { readLayout, readWorkbook } from '@pb/xlsx';
import { nodeInflateRaw } from '@pb/xlsx/node';
import { readZipDirectory, readZipEntry } from '@pb/xlsx/package';
import type { FileLock, KeptLock, ReviewLock } from './bind.js';
import { deckGeometry } from './deck-geometry.js';
import { parseBrandColors } from './deck-page.js';
import { documentGeometry } from './document.js';
import {
  CHANGED_CONTENT,
  CHANGED_LOCK,
  CITED_CONTENT,
  FIXED_CONTENT,
  FIXED_LOCK,
} from './fixtures/package-content.js';
import { workbookGeometry } from './geometry.js';
import {
  fileRefusalOf,
  overrideMarksOf,
  packageFilesRenderer,
  parseFileMaxBytes,
  plannedPackageFiles,
  reviewLockOf,
} from './render.js';
import type { PackageFile, StoredContent } from './render.js';
import type { ReportTemplate, ReportTemplateFile } from './template.js';
import { REVIEW_COPY_WORDS } from './words.js';

/*
 * The review copy (decision 0031, D19; docs/18 section 18): before a package is approved, the
 * file it will have is rendered on request from its stored content by the renderer that makes
 * the kept file, with the review lock in place of the approval's. In the fixed place where a
 * kept file carries the content hash it says "Review copy, not approved", it carries no hash and
 * no approval date, and its name says review. Everything else is the kept file's: the same
 * geometry, and the same words and figures in every other cell, for each format a package keeps.
 */

const config = (name: string): unknown =>
  JSON.parse(readFileSync(new URL(`../../../config/${name}`, import.meta.url), 'utf8'));
const TEMPLATES = config('report_templates.json') as ReportTemplateFile;
const BRAND_FILE = config('brand.json') as { missingValue: string; colors: unknown };
const MISSING = BRAND_FILE.missingValue;
const BRAND = parseBrandColors(BRAND_FILE.colors);
const render = packageFilesRenderer({
  maxBytes: parseFileMaxBytes(
    (config('definitions.json') as { reporting: { fileMaxBytes?: unknown } }).reporting
      .fileMaxBytes,
  ),
  missing: MISSING,
  brand: BRAND,
});
const read = { inflateRaw: nodeInflateRaw };
const templateOf = (code: string): ReportTemplate => {
  const template = TEMPLATES.templates.find((t) => t.code === code && t.version === 1);
  if (template === undefined) throw new Error(`no ${code} version 1`);
  return template;
};
const WORKBOOK = templateOf('client_quarterly_workbook');
const DOCUMENT = templateOf('vehicle_quarterly_document');
const DECK = templateOf('client_summary_deck');

function files(content: StoredContent, lock: FileLock): PackageFile[] {
  const result = render(content, TEMPLATES, lock);
  if ('refused' in result) throw new Error(`refused: ${result.refused}`);
  return result;
}

/** The kept files and the review copies of one content, side by side in the order they are made. */
function pairs(content: StoredContent, lock: KeptLock): [PackageFile, PackageFile][] {
  const kept = files(content, lock);
  const review = files(content, reviewLockOf(lock.version));
  expect(review.map((f) => [f.code, f.vehicleRef])).toEqual(
    kept.map((f) => [f.code, f.vehicleRef]),
  );
  return kept.map((file, i) => [file, review[i]!]);
}

/** One place of a file and what it says: the label beside it, where it is a field's value. */
interface Said {
  place: string;
  label: string | null;
  text: string;
}

/** Every cell of a workbook, by its sheet, row and column. */
async function workbookSays(bytes: Uint8Array): Promise<Said[]> {
  const { sheets } = await readWorkbook(bytes, read);
  return sheets.flatMap((sheet) =>
    sheet.rows.flatMap((row, r) =>
      row.map((text, c) => ({
        place: `${sheet.name}!${String(r)}:${String(c)}`,
        label: c === 1 ? (row[0] ?? null) : null,
        text,
      })),
    ),
  );
}

/** Every paragraph and every table cell of a document, by its block, row and column. */
async function documentSays(bytes: Uint8Array): Promise<Said[]> {
  const { blocks } = await readDocumentLayout(bytes, read);
  return blocks.flatMap((block, b): Said[] =>
    block.kind === 'paragraph'
      ? [{ place: `block ${String(b)}`, label: null, text: block.text }]
      : block.rows.flatMap((row, r) =>
          row.map((cell, c) => ({
            place: `block ${String(b)} ${String(r)}:${String(c)}`,
            label: c === 1 ? (row[0]?.text ?? null) : null,
            text: cell.text,
          })),
        ),
  );
}

/** Every shape of a deck, by its slide and its name; a field's value beside its label's box. */
async function deckSays(bytes: Uint8Array): Promise<Said[]> {
  const { slides } = await readDeckLayout(bytes, read);
  return slides.flatMap((slide, s) =>
    slide.shapes.map((shape) => {
      const label = /^field\.\d+\.value$/.test(shape.name)
        ? slide.shapes.find((other) => other.name === shape.name.replace(/value$/, 'label'))
        : undefined;
      return {
        place: `slide ${String(s + 1)} ${shape.name}`,
        label: label?.text ?? null,
        text: shape.text,
      };
    }),
  );
}

/** Where a review copy says something else than the kept file: the label of each such place, and both texts. */
function differences(kept: Said[], review: Said[]) {
  // The same places on both sides: nothing is added, moved or left out.
  expect(review.map((s) => s.place)).toEqual(kept.map((s) => s.place));
  return kept.flatMap((said, i) =>
    said.text === review[i]?.text
      ? []
      : [{ label: said.label, kept: said.text, review: review[i]?.text }],
  );
}

/** The two lock cells of a kept file and of its review copy: the content hash and the approval date. */
const lockCells = (lock: KeptLock) => [
  { label: 'Content hash (SHA-256)', kept: lock.contentHash, review: REVIEW_COPY_WORDS },
  { label: 'Approved on', kept: dateWords(lock.approvedOn), review: MISSING },
];

/** Every part of a file as text, by its name in the zip. */
async function parts(bytes: Uint8Array): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  for (const [name, entry] of readZipDirectory(bytes)) {
    const part = await readZipEntry(bytes, entry, nodeInflateRaw, bytes.length * 64);
    out.set(name, new TextDecoder().decode(part));
  }
  return out;
}

const CASES: [StoredContent, KeptLock][] = [
  [FIXED_CONTENT, FIXED_LOCK],
  [CHANGED_CONTENT, CHANGED_LOCK],
];

describe('the review copy of a file', () => {
  it('a review copy and the kept file of the same content have the same geometry and differ only in the lock cells: the workbook', async () => {
    for (const [content, lock] of CASES) {
      const [[kept, review]] = pairs(content, lock).filter(([f]) => f.code === WORKBOOK.code) as [
        [PackageFile, PackageFile],
      ];
      expect(workbookGeometry(await readLayout(review.bytes, read), WORKBOOK)).toEqual(
        workbookGeometry(await readLayout(kept.bytes, read), WORKBOOK),
      );
      expect(differences(await workbookSays(kept.bytes), await workbookSays(review.bytes))).toEqual(
        lockCells(lock),
      );
    }
  });

  it('a review copy and the kept file of the same content have the same geometry and differ only in the lock cells: the document of each vehicle', async () => {
    for (const [content, lock] of CASES) {
      const documents = pairs(content, lock).filter(([f]) => f.code === DOCUMENT.code);
      expect(documents.length).toBeGreaterThan(1);
      for (const [kept, review] of documents) {
        expect(
          documentGeometry(await readDocumentLayout(review.bytes, read), DOCUMENT),
          review.fileName,
        ).toEqual(documentGeometry(await readDocumentLayout(kept.bytes, read), DOCUMENT));
        expect(
          differences(await documentSays(kept.bytes), await documentSays(review.bytes)),
          review.fileName,
        ).toEqual(lockCells(lock));
      }
    }
  });

  it('a review copy and the kept file of the same content have the same geometry and differ only in the lock cells: the summary deck', async () => {
    for (const [content, lock] of CASES) {
      const [[kept, review]] = pairs(content, lock).filter(([f]) => f.code === DECK.code) as [
        [PackageFile, PackageFile],
      ];
      expect(deckGeometry(await readDeckLayout(review.bytes, read), DECK, BRAND)).toEqual(
        deckGeometry(await readDeckLayout(kept.bytes, read), DECK, BRAND),
      );
      expect(differences(await deckSays(kept.bytes), await deckSays(review.bytes))).toEqual(
        lockCells(lock),
      );
    }
  });

  it('carries no hash anywhere in its parts, and the same review lock gives the same bytes twice', async () => {
    for (const [content, lock] of CASES) {
      for (const [kept, review] of pairs(content, lock)) {
        const keptParts = [...(await parts(kept.bytes)).values()].join('\n');
        expect(keptParts.includes(lock.contentHash), kept.fileName).toBe(true);
        for (const [name, text] of await parts(review.bytes))
          expect(/[0-9a-f]{64}/.test(text), `${review.fileName} ${name}`).toBe(false);
      }
      const again = files(structuredClone(content), reviewLockOf(lock.version));
      expect(again).toEqual(files(content, reviewLockOf(lock.version)));
    }
  });

  it('every package template version in config makes a review copy whose bytes differ from the kept file (issue 67 review)', () => {
    const versions = TEMPLATES.templates.filter((t) => !t.code.startsWith('weekly_'));
    expect(versions.length).toBeGreaterThan(3);
    for (const template of versions) {
      const content = {
        ...CITED_CONTENT,
        files: [{ code: template.code, version: template.version }],
      };
      const kept = files(content, FIXED_LOCK);
      const review = files(content, reviewLockOf(FIXED_LOCK.version));
      expect(kept.length, `${template.code} v${String(template.version)}`).toBeGreaterThan(0);
      expect(review.length).toBe(kept.length);
      kept.forEach((file, i) =>
        expect(
          Buffer.from(file.bytes).equals(Buffer.from(review[i]!.bytes)),
          `${template.code} v${String(template.version)} ${file.fileName}`,
        ).toBe(false),
      );
    }
  });

  it('its file name says review, and the name of a kept file never does', () => {
    expect(files(FIXED_CONTENT, reviewLockOf(1)).map((f) => f.fileName)).toEqual([
      '2025-q2-gross-v1-review.xlsx',
      '2025-q2-gross-v1-vehicle-1-review.docx',
      '2025-q2-gross-v1-vehicle-2-review.docx',
      '2025-q2-gross-v1-review.pptx',
    ]);
    for (const [content, lock] of CASES)
      for (const [kept, review] of pairs(content, lock)) {
        expect(kept.fileName).not.toMatch(/review/);
        expect(review.fileName).toBe(kept.fileName.replace(/\.(xlsx|docx|pptx)$/, '-review.$1'));
        expect(review.mediaType).toBe(kept.mediaType);
      }
  });

  it('the lock of a file is a kept lock or a review lock, and nothing else', () => {
    expectTypeOf<keyof KeptLock>().toEqualTypeOf<'version' | 'contentHash' | 'approvedOn'>();
    expectTypeOf<keyof ReviewLock>().toEqualTypeOf<'version' | 'review'>();
    expectTypeOf<FileLock>().toEqualTypeOf<KeptLock | ReviewLock>();
    expect(reviewLockOf(3)).toEqual({ version: 3, review: true });
  });
});

describe('the files a package will have, before any bytes', () => {
  it('lists each file the render makes, as the kept files are listed: by code, then by the vehicle, the whole package first', () => {
    for (const [content, lock] of CASES)
      for (const with_ of [lock, reviewLockOf(lock.version)]) {
        const planned = plannedPackageFiles(content, TEMPLATES, with_);
        if ('refused' in planned) throw new Error(`refused: ${planned.refused}`);
        const made = files(content, with_)
          .map(({ bytes: _bytes, ...file }) => ({
            ...file,
            title: TEMPLATES.templates.find(
              (t) => t.code === file.code && t.version === file.templateVersion,
            )?.title,
          }))
          .sort((a, b) =>
            a.code === b.code
              ? Number(a.vehicleRef ?? 0) - Number(b.vehicleRef ?? 0)
              : a.code < b.code
                ? -1
                : 1,
          );
        expect(planned).toEqual(made);
      }
    const review = plannedPackageFiles(FIXED_CONTENT, TEMPLATES, reviewLockOf(1));
    expect('refused' in review ? [] : review.map((f) => [f.code, f.vehicleRef])).toEqual([
      ['client_quarterly_workbook', null],
      ['client_summary_deck', null],
      ['vehicle_quarterly_document', '1'],
      ['vehicle_quarterly_document', '2'],
    ]);
  });

  it('refuses a content that can have no file for the reason the renderer gives', () => {
    const { contentVersion: _version, names: _names, notes: _notes, ...versionOne } = FIXED_CONTENT;
    for (const content of [
      { ...FIXED_CONTENT, basis: 'net' as const, template: null },
      versionOne,
      { ...FIXED_CONTENT, template: null },
    ]) {
      const refusal = fileRefusalOf(content, TEMPLATES);
      expect(refusal).not.toBeNull();
      expect(plannedPackageFiles(content, TEMPLATES, reviewLockOf(1))).toEqual({
        refused: refusal,
      });
      expect(render(content, TEMPLATES, reviewLockOf(1))).toEqual({ refused: refusal });
    }
  });
});

describe('the elements a person may override in a package (decision 0031 D23)', () => {
  const marking = (lists: Readonly<Record<string, string[]>>): ReportTemplateFile => ({
    ...TEMPLATES,
    templates: TEMPLATES.templates.map((t) => {
      const realization = lists[t.code];
      return realization === undefined ? t : { ...t, overrides: { realization } };
    }),
  });

  it('are the kinds the templates of its files mark, with the values each of them takes; none for a content with no file', () => {
    expect(overrideMarksOf(FIXED_CONTENT, TEMPLATES)).toEqual({});
    const deck = marking({ client_summary_deck: ['none', 'partial', 'full'] });
    expect(overrideMarksOf(FIXED_CONTENT, deck)).toEqual({
      realization: ['none', 'partial', 'full'],
    });
    // The deck and every document show the element, so a value one of them cannot show is not
    // offered (in the order of the first file to mark it), and lists that share none mark nothing.
    const both = { client_summary_deck: ['none', 'partial', 'full'] };
    expect(
      overrideMarksOf(
        FIXED_CONTENT,
        marking({ ...both, vehicle_quarterly_document: ['full', 'none'] }),
      ),
    ).toEqual({ realization: ['full', 'none'] });
    expect(
      overrideMarksOf(FIXED_CONTENT, marking({ ...both, vehicle_quarterly_document: [] })),
    ).toEqual({});
    expect(overrideMarksOf({ ...FIXED_CONTENT, basis: 'net', template: null }, deck)).toEqual({});
  });
});
