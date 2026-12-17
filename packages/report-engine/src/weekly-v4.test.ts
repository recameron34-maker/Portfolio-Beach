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
import {
  issueLockOf,
  issueTimeWords,
  weeklyFileRenderer,
  weeklyTemplatesOf,
} from './weekly-file.js';
import type { IssueLock, WeeklyFileContent } from './weekly-file.js';

/*
 * Version 4 of the files of a weekly issue (decision 0031, D8 and "Amended: D29", the version):
 * version 3 of each, with the issue time where version 3 prints the version. The version is the
 * order of an issue among the issues of its date, counted over every one of them, read or not,
 * so a reader who reads some of them could tell from a gap that another exists (SEC-5.3). An
 * issue is named to its readers by its as-of date and the time it was issued: a file of
 * version 4 prints that time, is named by it, and is the same whatever version the row keeps.
 * An issue kept with version 1, 2 or 3 makes its bytes and its name again from the version it
 * kept. The snapshots named v4 are this version's.
 */

const config = (name: string): unknown =>
  JSON.parse(readFileSync(new URL(`../../../config/${name}`, import.meta.url), 'utf8'));
const snapshot = (code: string, name: string): string =>
  readFileSync(new URL(`./__snapshots__/${code}.v4.${name}`, import.meta.url), 'utf8');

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

/** The field version 4 prints in place of the version, and the one it replaces. */
const VERSION_FIELD = { kind: 'field', label: 'Version', token: 'issue.version' } as const;
const TIME_FIELD = { kind: 'field', label: 'Issue time', token: 'issue.issuedAt' } as const;
/** The lock of an issue made now, as an answer gives it: no version and no count on record. */
const LOCK: IssueLock = { ...FIXED_ISSUE_LOCK, version: null, positionsOnRecord: null };
const CHANGED_LOCK: IssueLock = { ...CHANGED_ISSUE_LOCK, version: null, positionsOnRecord: null };
/** The issue times of the two locks, as a file of version 4 prints them. */
const TIME = 'Jul 11, 2025 14:05:09 UTC';
const CHANGED_TIME = 'Oct 10, 2025 08:31:42 UTC';

function file(
  code: string,
  content: WeeklyFileContent = FIXED_ISSUE_V2,
  lock: IssueLock = LOCK,
  version = 4,
): RenderedFile {
  const result = render(content, shipped(code, version), lock);
  if ('refused' in result) throw new Error(`refused: ${result.refused}`);
  return result;
}
const gridOf = async (bytes: Uint8Array) => (await readWorkbook(bytes, read)).sheets;
const workbookGeometryOf = async (bytes: Uint8Array) =>
  workbookGeometry(await readLayout(bytes, read), shipped(WORKBOOK, 4));
const pdfGeometryOf = async (bytes: Uint8Array) =>
  pdfGeometry(await readBack(bytes), shipped(PDF, 4));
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

describe('version 4 of the files of a weekly issue', () => {
  it('is version 3 of each file with the issue time where version 3 prints the version, passes the lint, and is what an issue keeps', () => {
    for (const code of [WORKBOOK, PDF]) {
      const before = shipped(code, 3);
      const printsVersion = (block: ReportTemplate['sheets'][number]['blocks'][number]): boolean =>
        block.kind === 'field' && block.token === VERSION_FIELD.token;
      expect(before.sheets.flatMap((s) => s.blocks).filter(printsVersion), code).toEqual([
        VERSION_FIELD,
      ]);
      expect(shipped(code, 4), code).toEqual({
        ...before,
        version: 4,
        sheets: before.sheets.map((s) => ({
          ...s,
          blocks: s.blocks.map((b) => (printsVersion(b) ? TIME_FIELD : b)),
        })),
      });
    }
    expect(lintTemplates(TEMPLATES)).toEqual([]);
    const latest = weeklyTemplatesOf(TEMPLATES);
    expect(latest.map((t) => [t.code, t.version, t.format])).toEqual([
      ['weekly_pdf', 4, 'pdf'],
      ['weekly_workbook', 4, 'xlsx'],
    ]);
    // What an issue keeps prints neither number: not the version, not the count on record.
    for (const template of latest) {
      const printed = template.sheets
        .flatMap((s) => s.blocks)
        .flatMap((b) => (b.kind === 'field' ? [b.token] : []));
      expect(
        printed.filter((token) => token === 'issue.version' || token === 'issue.positionsOnRecord'),
        template.code,
      ).toEqual([]);
    }
  });

  it('a file of version 4 is the same bytes under the same name whatever version or count the lock holds', () => {
    for (const code of [WORKBOOK, PDF]) {
      const made = file(code);
      for (const lock of [
        { ...LOCK, version: 7 },
        { ...LOCK, version: 1, positionsOnRecord: 4 },
        FIXED_ISSUE_LOCK,
      ]) {
        const again = file(code, FIXED_ISSUE_V2, lock);
        expect([again.fileName, sha256(again.bytes)], code).toEqual([
          made.fileName,
          sha256(made.bytes),
        ]);
      }
    }
  });

  it('versions 1 to 3, which print the version, refuse a lock that holds none: their files are made again from the row', () => {
    const noVersion: IssueLock = { ...FIXED_ISSUE_LOCK, version: null };
    for (const code of [WORKBOOK, PDF]) {
      expect(() => render(FIXED_ISSUE, shipped(code, 1), noVersion), code).toThrow(
        'the lock holds no version of the issue',
      );
      for (const version of [2, 3])
        expect(() => render(FIXED_ISSUE_V2, shipped(code, version), noVersion), code).toThrow(
          'the lock holds no version of the issue',
        );
      // Given the row's version, each is made under the name it was kept under.
      expect(file(code, FIXED_ISSUE_V2, { ...noVersion, version: 2 }, 3).fileName).toBe(
        `weekly-report-2025-07-11-v2.${code === PDF ? 'pdf' : 'xlsx'}`,
      );
    }
  });

  it('names the file by the as-of date and the issue time, in UTC to the second', () => {
    expect(file(WORKBOOK).fileName).toBe(
      'weekly-report-2025-07-11-issued-20250711-140509-utc.xlsx',
    );
    expect(file(PDF).fileName).toBe('weekly-report-2025-07-11-issued-20250711-140509-utc.pdf');
    expect(file(PDF, CHANGED_ISSUE_V2, CHANGED_LOCK).fileName).toBe(
      'weekly-report-2025-10-10-issued-20251010-083142-utc.pdf',
    );
    // The same instant written with an offset, or with its milliseconds, names the same file
    // and prints the same words.
    for (const issuedAt of ['2025-07-11T16:05:09.000+02:00', '2025-07-11T14:05:09.987Z']) {
      const lock = issueLockOf({ contentHash: LOCK.contentHash, issuedAt });
      for (const code of [WORKBOOK, PDF])
        expect(sha256(file(code, FIXED_ISSUE_V2, lock).bytes), issuedAt).toBe(
          sha256(file(code).bytes),
        );
      expect(file(WORKBOOK, FIXED_ISSUE_V2, lock).fileName).toBe(file(WORKBOOK).fileName);
    }
  });

  it("every name keeps to the rule the database holds a kept file's name to (migration 0028)", () => {
    const sql = readFileSync(
      new URL('../../db/migrations/0028_report_file.sql', import.meta.url),
      'utf8',
    );
    const rule = /file_name ~ '([^']+)'/.exec(sql)?.[1];
    if (rule === undefined) throw new Error('migration 0028 holds the rule of a kept file name');
    const names = [WORKBOOK, PDF].flatMap((code) => [
      file(code).fileName,
      file(code, CHANGED_ISSUE_V2, CHANGED_LOCK).fileName,
      file(code, FIXED_ISSUE_V2, { ...LOCK, version: 2 }, 3).fileName,
    ]);
    for (const name of names) expect(name).toMatch(new RegExp(rule));
  });

  it('the issue time reads as the issue page shows it: the day, then the time to the second in UTC', () => {
    expect(issueTimeWords(LOCK)).toBe(TIME);
    expect(issueTimeWords(CHANGED_LOCK)).toBe(CHANGED_TIME);
    expect(
      issueTimeWords(
        issueLockOf({ contentHash: LOCK.contentHash, issuedAt: '2026-01-05T00:00:00Z' }),
      ),
    ).toBe('Jan 5, 2026 00:00:00 UTC');
    // A lock written by hand must hold the instant as issueLockOf writes it.
    expect(() => issueTimeWords({ ...LOCK, issuedAt: '2025-07-11' })).toThrow(
      'the issue time of a lock is an instant in UTC',
    );
  });
});

describe('version 4 of the workbook of a weekly issue', () => {
  it('the same content gives the same bytes twice, and the hash on record', () => {
    const once = file(WORKBOOK);
    const again = render(structuredClone(FIXED_ISSUE_V2), structuredClone(shipped(WORKBOOK, 4)), {
      ...LOCK,
    });
    expect('refused' in again ? null : sha256(again.bytes)).toBe(sha256(once.bytes));
    expect(sha256(once.bytes)).toBe(snapshot(WORKBOOK, 'sha256').trim());
  });

  it('geometry snapshot: the layout read back equals the snapshot of version 4', async () => {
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

  it('the Summary prints the issue time where version 3 prints the version; every other cell is version 3', async () => {
    for (const [content, lock, time] of [
      [FIXED_ISSUE_V2, LOCK, TIME],
      [CHANGED_ISSUE_V2, CHANGED_LOCK, CHANGED_TIME],
    ] as const) {
      const after = await gridOf(file(WORKBOOK, content, lock).bytes);
      const fields = new Map(after[0]?.rows.map((row) => [row[0], row[1]]));
      expect(fields.get(TIME_FIELD.label)).toBe(time);
      expect(fields.has(VERSION_FIELD.label)).toBe(false);
      const before = await gridOf(file(WORKBOOK, content, { ...lock, version: 2 }, 3).bytes);
      expect(before[0]?.rows).toContainEqual([VERSION_FIELD.label, '2']);
      expect(after[0]?.rows).toEqual(
        before[0]?.rows.map((row) =>
          row[0] === VERSION_FIELD.label ? [TIME_FIELD.label, time] : row,
        ),
      );
      expect(after.slice(1)).toEqual(before.slice(1));
    }
  });
});

describe('version 4 of the PDF of a weekly issue', () => {
  it('the same content gives the same bytes twice, and the hash on record', () => {
    const once = file(PDF);
    const again = render(structuredClone(FIXED_ISSUE_V2), structuredClone(shipped(PDF, 4)), {
      ...LOCK,
    });
    expect('refused' in again ? null : sha256(again.bytes)).toBe(sha256(once.bytes));
    expect(sha256(once.bytes)).toBe(snapshot(PDF, 'sha256').trim());
  });

  it('geometry snapshot: the layout read back equals the snapshot of version 4', async () => {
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

  it('the first section prints the issue time where version 3 prints the version; every other section is version 3, run for run', async () => {
    for (const [content, lock, time] of [
      [FIXED_ISSUE_V2, LOCK, TIME],
      [CHANGED_ISSUE_V2, CHANGED_LOCK, CHANGED_TIME],
    ] as const) {
      const bytes = file(PDF, content, lock).bytes;
      const lines = (await readBack(bytes)).pages.flatMap((p) => p.lines.map((l) => l.text));
      expect(lines).toContain(`${TIME_FIELD.label} ${time}`);
      expect(lines.some((line) => /\bVersion\b/.test(line))).toBe(false);
      const after = await pdfTextOf(bytes, 4);
      const before = await pdfTextOf(file(PDF, content, { ...lock, version: 2 }, 3).bytes, 3);
      const [name] = after.keys();
      const [fixed = [], ...rest] = before.get(name ?? '') ?? [];
      const at = fixed.indexOf(VERSION_FIELD.label);
      expect(fixed[at + 1]).toBe('2');
      expect(after.get(name ?? '')).toEqual([
        fixed.map((text, i) => (i === at ? TIME_FIELD.label : i === at + 1 ? time : text)),
        ...rest,
      ]);
      for (const [section, text] of [...after].slice(1))
        expect(text, section).toEqual(before.get(section));
    }
  });

  it('the document carries the day of the issue alone, as every version did', async () => {
    expect((await readBack(file(PDF).bytes)).info).toEqual({
      title: 'Weekly report',
      creationDate: 'D:20250711000000Z',
    });
  });
});
