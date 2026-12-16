import { describe, expect, it } from 'vitest';
import { NoteRefusedError, PACKAGE_NOTE_CODES } from './content.js';
import {
  WEEKLY_NOTE_LIBRARY_CODES,
  confirmPackageNotes,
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

/** The files a package of FILE becomes by its client's spec: the workbook, the letter and the deck. */
const FILES = [
  { code: 'client_quarterly_workbook', version: 1 },
  { code: 'client_quarterly_letter', version: 1 },
  { code: 'client_quarterly_deck', version: 2 },
];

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
    expect(packageNoteUse(FILE, 'gross', { files: FILES })).toEqual({
      report: 'package',
      basis: 'gross',
      formats: ['xlsx', 'docx', 'pptx'],
    });
    // A client whose spec lists fewer files cites for their formats alone (S25 decision 7).
    const fewer = { files: [FILES[0]!, FILES[2]!] };
    expect(packageNoteUse(FILE, 'gross', fewer).formats).toEqual(['xlsx', 'pptx']);
    // A content stored before version 4 records no files: those it becomes, as before (S25
    // decision 6).
    const before = { contentVersion: 3, template: FILES[0]! };
    expect(packageNoteUse(FILE, 'gross', before).formats).toEqual(['xlsx', 'docx', 'pptx']);
  });

  it('has no format when no template serves the basis, as a net package has no file', () => {
    expect(packageNoteUse(FILE, 'net', { files: [] })).toEqual({
      report: 'package',
      basis: 'net',
      formats: [],
    });
    expect(packageNoteUse(FILE, null, { files: [] })).toEqual({
      report: 'package',
      basis: null,
      formats: [],
    });
  });

  it('asks the library for each code on the day given, for that use', () => {
    const { cite, asked } = recording();
    const citer = packageNoteCiter(cite, FILE, 'gross', FILES);
    expect(citer('basis_gross', '2025-06-30')).toEqual({
      code: 'basis_gross',
      version: 4,
      text: 'The sentence of basis_gross.',
    });
    expect(asked).toEqual([
      {
        code: 'basis_gross',
        day: '2025-06-30',
        use: packageNoteUse(FILE, 'gross', { files: FILES }),
      },
    ]);
  });
});

describe("a package's notes judged again at its approval", () => {
  /** A library in which each code is at the version given, worded "<code> v<n>.". */
  const libraryAt =
    (versions: Record<string, number>): LibraryCiter =>
    (code) => {
      const version = versions[code];
      return version === undefined
        ? { refused: `No Approved version of ${code} is in effect.` }
        : { code, version, text: `${code} v${version}.` };
    };
  const content = (notes: { code: string; version?: number; text: string }[]) => ({
    periodEnd: '2025-06-30',
    notes,
    files: FILES,
  });
  const refusalOf = (judge: () => void): readonly string[] => {
    try {
      judge();
    } catch (error) {
      if (error instanceof NoteRefusedError) return error.sentences;
      throw error;
    }
    return [];
  };

  it('passes each note still the version in effect at the period end, asked for the package use', () => {
    const { cite, asked } = recording();
    const cited = content([{ code: 'classification', version: 4, text: 'x' }]);
    expect(refusalOf(() => confirmPackageNotes(cited, cite, FILE, 'gross'))).toEqual([]);
    // Content of version 1 cites no note, and nothing more is asked.
    expect(
      refusalOf(() => confirmPackageNotes({ periodEnd: '2025-06-30' }, cite, FILE, 'gross')),
    ).toEqual([]);
    expect(asked).toEqual([
      {
        code: 'classification',
        day: '2025-06-30',
        use: packageNoteUse(FILE, 'gross', { files: FILES }),
      },
    ]);
    // A content of version 4 is judged for the files it recorded at generation, and no others.
    const { cite: again, asked: askedAgain } = recording();
    const fewer = { ...cited, files: [FILES[0]!] };
    expect(refusalOf(() => confirmPackageNotes(fewer, again, FILE, 'gross'))).toEqual([]);
    expect(askedAgain.map((a) => a.use.formats)).toEqual([['xlsx']]);
  });

  it('refuses by name a note whose version is no longer the one in effect, and one the library cannot cite', () => {
    const cited = content([
      { code: 'classification', version: 1, text: 'classification v1.' },
      { code: 'basis_gross', version: 1, text: 'basis_gross v1.' },
      { code: 'no_mark', version: 1, text: 'no_mark v1.' },
    ]);
    const library = libraryAt({ classification: 1, basis_gross: 2 });
    expect(refusalOf(() => confirmPackageNotes(cited, library, FILE, 'gross'))).toEqual([
      'The package cites version 1 of basis_gross, and version 2 is the one in effect on Jun 30, 2025. Send the package back and generate it again to cite it.',
      'No Approved version of no_mark is in effect.',
    ]);
  });

  it('judges a note of content version 2, which names no version, by its words', () => {
    const library = libraryAt({ classification: 2 });
    const same = content([{ code: 'classification', text: 'classification v2.' }]);
    expect(refusalOf(() => confirmPackageNotes(same, library, FILE, 'gross'))).toEqual([]);
    const other = content([{ code: 'classification', text: 'classification v1.' }]);
    expect(refusalOf(() => confirmPackageNotes(other, library, FILE, 'gross'))).toEqual([
      'The package cites wording of classification that is not version 2, the one in effect on Jun 30, 2025. Send the package back and generate it again to cite it.',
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
