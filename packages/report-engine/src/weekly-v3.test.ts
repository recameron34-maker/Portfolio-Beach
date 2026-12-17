import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { readLayout, readWorkbook } from '@pb/xlsx';
import { nodeInflateRaw } from '@pb/xlsx/node';
import { longIssueV2, readBack } from './fixtures/pdf-read.js';
import {
  CHANGED_ISSUE_LOCK,
  CHANGED_ISSUE_V2,
  FIXED_ISSUE,
  FIXED_ISSUE_LOCK,
  FIXED_ISSUE_V2,
  emptyIssueV2,
} from './fixtures/weekly-content.js';
import { workbookGeometry } from './geometry.js';
import { pdfGeometry, pdfSections } from './pdf-geometry.js';
import { parseFileMaxBytes } from './render.js';
import type { RenderedFile } from './render.js';
import { lintTemplates } from './template.js';
import type { ReportTemplate, ReportTemplateFile } from './template.js';
import { weeklyFileRenderer, weeklyTemplatesOf } from './weekly-file.js';
import type { IssueLock, WeeklyFileContent } from './weekly-file.js';

/*
 * Version 3 of the files of a weekly issue (decision 0031, D8 and "Amended: D29"): version 2 of
 * each, less its field "Positions on record". A file is the same for every reader of its issue,
 * and the count on record took in positions a reader may not read (SEC-5.3), so a file of
 * version 3 says how many positions its issue holds and no count of the book. An issue made
 * since the amendment keeps version 3 and no count; one kept with version 1 or 2 makes its
 * bytes again from the count it kept. The snapshots named v3 are this version's.
 */

const config = (name: string): unknown =>
  JSON.parse(readFileSync(new URL(`../../../config/${name}`, import.meta.url), 'utf8'));
const snapshot = (code: string, name: string): string =>
  readFileSync(new URL(`./__snapshots__/${code}.v3.${name}`, import.meta.url), 'utf8');

const TEMPLATES = config('report_templates.json') as ReportTemplateFile;
const shipped = (code: string, version: number): ReportTemplate => {
  const found = TEMPLATES.templates.find((t) => t.code === code && t.version === version);
  if (found === undefined) throw new Error(`the templates file holds no ${code} v${version}`);
  return found;
};
const WORKBOOK = 'weekly_workbook';
const PDF = 'weekly_pdf';
const MISSING = (config('brand.json') as { missingValue: string }).missingValue;
const MAX_BYTES = parseFileMaxBytes(
  (config('definitions.json') as { reporting: { fileMaxBytes?: unknown } }).reporting.fileMaxBytes,
);
const render = weeklyFileRenderer({ maxBytes: MAX_BYTES, missing: MISSING });
const sha256 = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');
const read = { inflateRaw: nodeInflateRaw };

/** The field version 3 leaves out, and the token it printed. */
const COUNT_LABEL = 'Positions on record';
const COUNT_TOKEN = 'issue.positionsOnRecord';
/** The lock of an issue made since the amendment: it keeps no count on record. */
const LOCK: IssueLock = { ...FIXED_ISSUE_LOCK, positionsOnRecord: null };
const CHANGED_LOCK: IssueLock = { ...CHANGED_ISSUE_LOCK, positionsOnRecord: null };

function file(
  code: string,
  content: WeeklyFileContent = FIXED_ISSUE_V2,
  lock: IssueLock = LOCK,
  version = 3,
): RenderedFile {
  const result = render(content, shipped(code, version), lock);
  if ('refused' in result) throw new Error(`refused: ${result.refused}`);
  return result;
}
const gridOf = async (bytes: Uint8Array) => (await readWorkbook(bytes, read)).sheets;
const workbookGeometryOf = async (bytes: Uint8Array) =>
  workbookGeometry(await readLayout(bytes, read), shipped(WORKBOOK, 3));
const pdfGeometryOf = async (bytes: Uint8Array) =>
  pdfGeometry(await readBack(bytes), shipped(PDF, 3));
/** What each section of a PDF shows, as text: above its table, its header and under it. */
async function pdfTextOf(bytes: Uint8Array, version: number): Promise<Map<string, string[][]>> {
  const sections = pdfSections(await readBack(bytes), shipped(PDF, version));
  return new Map(
    sections.map((s) => [
      s.name,
      [s.fixed, s.header, s.body].map((runs) => runs.map((r) => r.text)),
    ]),
  );
}

describe('version 3 of the files of a weekly issue', () => {
  it('is version 2 of each file less its count on record and passes the lint; an issue made now keeps version 4', () => {
    for (const code of [WORKBOOK, PDF]) {
      const before = shipped(code, 2);
      const printsCount = (block: ReportTemplate['sheets'][number]['blocks'][number]): boolean =>
        block.kind === 'field' && block.token === COUNT_TOKEN;
      expect(before.sheets.flatMap((s) => s.blocks).filter(printsCount), code).toHaveLength(1);
      expect(shipped(code, 3), code).toEqual({
        ...before,
        version: 3,
        sheets: before.sheets.map((s) => ({
          ...s,
          blocks: s.blocks.filter((b) => !printsCount(b)),
        })),
      });
    }
    expect(lintTemplates(TEMPLATES)).toEqual([]);
    // An issue kept version 3 until an issue was named by its issue time (weekly-v4.test.ts).
    expect(weeklyTemplatesOf(TEMPLATES).map((t) => [t.code, t.version, t.format])).toEqual([
      ['weekly_pdf', 4, 'pdf'],
      ['weekly_workbook', 4, 'xlsx'],
    ]);
  });

  it('a lock with no count on record makes both files of version 3; versions 1 and 2, which print the count, refuse it', () => {
    for (const code of [WORKBOOK, PDF]) {
      expect(file(code).bytes.length, code).toBeGreaterThan(0);
      expect(() => render(FIXED_ISSUE_V2, shipped(code, 2), LOCK), code).toThrow(
        'the issue keeps no count of the positions on record',
      );
      expect(() => render(FIXED_ISSUE, shipped(code, 1), LOCK), code).toThrow(
        'the issue keeps no count of the positions on record',
      );
    }
  });

  it('a count kept with an issue changes no byte of version 3: no file of it prints the count', () => {
    for (const code of [WORKBOOK, PDF])
      expect(sha256(file(code, FIXED_ISSUE_V2, FIXED_ISSUE_LOCK).bytes), code).toBe(
        sha256(file(code).bytes),
      );
  });
});

describe('version 3 of the workbook of a weekly issue', () => {
  it('the same content gives the same bytes twice, and the hash on record', () => {
    const once = file(WORKBOOK);
    const again = render(structuredClone(FIXED_ISSUE_V2), structuredClone(shipped(WORKBOOK, 3)), {
      ...LOCK,
    });
    expect('refused' in again ? null : sha256(again.bytes)).toBe(sha256(once.bytes));
    expect(sha256(once.bytes)).toBe(snapshot(WORKBOOK, 'sha256').trim());
    expect(once.fileName).toBe('weekly-report-2025-07-11-v1.xlsx');
  });

  it('geometry snapshot: the layout read back equals the snapshot of version 3', async () => {
    expect(await workbookGeometryOf(file(WORKBOOK).bytes)).toEqual(
      JSON.parse(snapshot(WORKBOOK, 'geometry.json')),
    );
  });

  it('layout lock: changed figures, added lines and removed lines give the same geometry', async () => {
    const changed = file(WORKBOOK, CHANGED_ISSUE_V2, CHANGED_LOCK);
    expect(sha256(changed.bytes)).not.toBe(sha256(file(WORKBOOK).bytes));
    expect(await workbookGeometryOf(changed.bytes)).toEqual(
      JSON.parse(snapshot(WORKBOOK, 'geometry.json')),
    );
    expect(await workbookGeometryOf(file(WORKBOOK, emptyIssueV2()).bytes)).toEqual(
      JSON.parse(snapshot(WORKBOOK, 'geometry.json')),
    );
  });

  it('token-fill snapshot: the grid read back equals the snapshot', async () => {
    expect(await gridOf(file(WORKBOOK).bytes)).toEqual(JSON.parse(snapshot(WORKBOOK, 'grid.json')));
  });

  it('the Summary says how many positions the issue holds and no count on record; every other sheet is version 2, cell for cell', async () => {
    for (const [content, lock] of [
      [FIXED_ISSUE_V2, LOCK],
      [CHANGED_ISSUE_V2, CHANGED_LOCK],
    ] as const) {
      const after = await gridOf(file(WORKBOOK, content, lock).bytes);
      const fields = new Map(after[0]?.rows.map((row) => [row[0], row[1]]));
      expect(fields.get('Positions held')).toBe(
        String(content.lines.filter((line) => line.held).length),
      );
      expect(fields.has(COUNT_LABEL)).toBe(false);
      const before = await gridOf(
        file(WORKBOOK, content, { ...lock, positionsOnRecord: 99 }, 2).bytes,
      );
      expect(after[0]?.rows).toEqual(before[0]?.rows.filter((row) => row[0] !== COUNT_LABEL));
      expect(after.slice(1)).toEqual(before.slice(1));
    }
  });
});

describe('version 3 of the PDF of a weekly issue', () => {
  it('the same content gives the same bytes twice, and the hash on record', () => {
    const once = file(PDF);
    const again = render(structuredClone(FIXED_ISSUE_V2), structuredClone(shipped(PDF, 3)), {
      ...LOCK,
    });
    expect('refused' in again ? null : sha256(again.bytes)).toBe(sha256(once.bytes));
    expect(sha256(once.bytes)).toBe(snapshot(PDF, 'sha256').trim());
    expect(once.fileName).toBe('weekly-report-2025-07-11-v1.pdf');
  });

  it('geometry snapshot: the layout read back equals the snapshot of version 3', async () => {
    expect(await pdfGeometryOf(file(PDF).bytes)).toEqual(
      JSON.parse(snapshot(PDF, 'geometry.json')),
    );
  });

  it('layout lock: changed figures, added lines, removed lines and more pages give the same geometry', async () => {
    const changed = file(PDF, CHANGED_ISSUE_V2, CHANGED_LOCK);
    expect(sha256(changed.bytes)).not.toBe(sha256(file(PDF).bytes));
    const geometry = JSON.parse(snapshot(PDF, 'geometry.json')) as unknown;
    expect(await pdfGeometryOf(changed.bytes)).toEqual(geometry);
    expect(await pdfGeometryOf(file(PDF, emptyIssueV2()).bytes)).toEqual(geometry);
    const long = file(PDF, longIssueV2(120));
    expect((await readBack(long.bytes)).pageCount).toBeGreaterThan(6);
    expect(await pdfGeometryOf(long.bytes)).toEqual(geometry);
  });

  it('token-fill snapshot: the lines read back, page by page, equal the snapshot', async () => {
    const pages = (await readBack(file(PDF).bytes)).pages.map((p) => p.lines.map((l) => l.text));
    expect(pages).toEqual(JSON.parse(snapshot(PDF, 'text.json')));
  });

  it('the first section says how many positions the issue holds and no count on record; every other section is version 2, run for run', async () => {
    for (const [content, lock] of [
      [FIXED_ISSUE_V2, LOCK],
      [CHANGED_ISSUE_V2, CHANGED_LOCK],
    ] as const) {
      const bytes = file(PDF, content, lock).bytes;
      const lines = (await readBack(bytes)).pages.flatMap((p) => p.lines.map((l) => l.text));
      expect(lines).toContain(
        `Positions held ${String(content.lines.filter((l) => l.held).length)}`,
      );
      expect(lines.some((line) => line.includes(COUNT_LABEL))).toBe(false);
      const after = await pdfTextOf(bytes, 3);
      const before = await pdfTextOf(
        file(PDF, content, { ...lock, positionsOnRecord: 99 }, 2).bytes,
        2,
      );
      const [name] = after.keys();
      const [fixed, ...rest] = before.get(name ?? '') ?? [];
      expect(after.get(name ?? '')).toEqual([
        (fixed ?? []).filter((text) => text !== COUNT_LABEL && text !== '99'),
        ...rest,
      ]);
      for (const [section, text] of [...after].slice(1))
        expect(text, section).toEqual(before.get(section));
    }
  });
});
