import { describe, expect, it } from 'vitest';
import { NoteRefusedError, PACKAGE_NOTE_CODES } from './content.js';
import {
  WEEKLY_NOTE_LIBRARY_CODES,
  packageNoteCiter,
  packageNoteUse,
  weeklyNoteUse,
  weeklyNotesOf,
} from './notes.js';
import type { LibraryCiter, NoteUse } from './notes.js';
import type { ReportTemplate, ReportTemplateFile } from './template.js';
import { WEEKLY_NOTE_CODES } from './weekly.js';

/*
 * What a report asks of the disclosure library (decision 0031, Group E): every sentence it
 * prints by code, the version in effect on its day, cited for the report, the basis and the
 * formats of the files it is made into. The library itself (which version is in effect, and
 * whether its scope covers the use) is @pb/workflows' citeDisclosure; here it is a fake.
 */

const template = (
  code: string,
  version: number,
  format: ReportTemplate['format'],
  over: Partial<ReportTemplate> = {},
): ReportTemplate => ({
  code,
  version,
  format,
  title: code,
  bases: ['gross'],
  sheets: [],
  ...over,
});
const FILE: ReportTemplateFile = {
  labelMaxLength: 40,
  templates: [
    template('client_quarterly_workbook', 1, 'xlsx'),
    template('client_quarterly_letter', 1, 'docx'),
    template('client_quarterly_deck', 2, 'pptx', { per: 'vehicle' }),
    template('client_quarterly_deck', 1, 'pptx'),
    template('weekly_report', 1, 'xlsx', { content: 'weekly_issue' }),
    template('weekly_report_pdf', 1, 'pdf', { content: 'weekly_issue' }),
  ],
};

/** A library that records what it is asked and cites version 4 of every code. */
function recording(): { cite: LibraryCiter; asked: { code: string; day: string; use: NoteUse }[] } {
  const asked: { code: string; day: string; use: NoteUse }[] = [];
  const cite: LibraryCiter = (code, day, use) => {
    asked.push({ code, day, use });
    return { code, version: 4, text: `The sentence of ${code}.` };
  };
  return { cite, asked };
}

describe('the use a package cites a note for', () => {
  it('is a client package of its basis, in the formats of every file it becomes', () => {
    expect(packageNoteUse(FILE, 'gross')).toEqual({
      report: 'package',
      basis: 'gross',
      formats: ['xlsx', 'docx', 'pptx'],
    });
  });

  it('has no format when no template serves the basis, as a net package has no file', () => {
    expect(packageNoteUse(FILE, 'net')).toEqual({ report: 'package', basis: 'net', formats: [] });
    expect(packageNoteUse(FILE, null)).toEqual({ report: 'package', basis: null, formats: [] });
  });

  it('asks the library for each code on the day given, for that use', () => {
    const { cite, asked } = recording();
    const citer = packageNoteCiter(cite, FILE, 'gross');
    expect(citer('basis_gross', '2025-06-30')).toEqual({
      code: 'basis_gross',
      version: 4,
      text: 'The sentence of basis_gross.',
    });
    expect(asked).toEqual([
      { code: 'basis_gross', day: '2025-06-30', use: packageNoteUse(FILE, 'gross') },
    ]);
  });
});

describe('the sentences a weekly issue reads from the library', () => {
  it('maps each weekly note to its own code in the library, never a code of a package note', () => {
    expect(Object.keys(WEEKLY_NOTE_LIBRARY_CODES)).toEqual([...WEEKLY_NOTE_CODES]);
    expect(WEEKLY_NOTE_LIBRARY_CODES.classification).toBe('weekly_classification');
    const packageCodes: readonly string[] = PACKAGE_NOTE_CODES;
    for (const code of Object.values(WEEKLY_NOTE_LIBRARY_CODES))
      expect(packageCodes).not.toContain(code);
  });

  it('reads each on the as-of date, for the weekly report, gross, in the formats of its files', () => {
    expect(weeklyNoteUse(FILE)).toEqual({
      report: 'weekly',
      basis: 'gross',
      formats: ['xlsx', 'pdf'],
    });
    const { cite, asked } = recording();
    expect(weeklyNotesOf(cite, '2025-08-08', FILE)).toEqual({
      classification: 'The sentence of weekly_classification.',
    });
    expect(asked).toEqual([
      { code: 'weekly_classification', day: '2025-08-08', use: weeklyNoteUse(FILE) },
    ]);
  });

  it('refuses the issue with the sentence the library gives, and no sentence stands in for it', () => {
    const sentence = 'No Approved version of weekly_classification is in effect on August 8, 2025.';
    let thrown: unknown = null;
    try {
      weeklyNotesOf(() => ({ refused: sentence }), '2025-08-08', FILE);
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(NoteRefusedError);
    expect((thrown as NoteRefusedError).sentences).toEqual([sentence]);
    expect((thrown as NoteRefusedError).message).toBe(sentence);
  });
});
