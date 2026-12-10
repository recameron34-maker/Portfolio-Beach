import { NoteRefusedError } from './content.js';
import type { NoteCitation, PackageNoteCiter } from './content.js';
import { packageFileFormats } from './render.js';
import type { ReportTemplateFile } from './template.js';
import type { WeeklyNoteCode, WeeklyNotes } from './weekly.js';
import { weeklyTemplatesOf } from './weekly-file.js';

/*
 * What a report asks of the disclosure library (decision 0031, Group E): every sentence it
 * prints, by code, as the version in effect on its day cites it for its use. Which version is in
 * effect and whether its scope covers the use is the library's own rule (citeDisclosure of
 * @pb/workflows), handed in as a function, so the API and the static preview cite alike. Pure.
 */

/** What a report cites a note for: the report, its basis and the formats of its files. */
export interface NoteUse {
  report: 'package' | 'weekly';
  basis: 'gross' | 'net' | null;
  formats: readonly string[];
}

/** The library: the citation of a code on a day for a use, or the sentence saying why it cannot. */
export type LibraryCiter = (code: string, day: string, use: NoteUse) => NoteCitation;

/**
 * A package's use: a client package of its basis, in the formats of every file it becomes. A
 * package's content cites a note once for all its files (decision 0031, Group E, decision 2).
 */
export function packageNoteUse(
  templates: ReportTemplateFile,
  basis: 'gross' | 'net' | null,
): NoteUse {
  return { report: 'package', basis, formats: packageFileFormats(templates, basis) };
}

/** The library as a package's generation reads it (ContentSettings.notes). */
export function packageNoteCiter(
  cite: LibraryCiter,
  templates: ReportTemplateFile,
  basis: 'gross' | 'net' | null,
): PackageNoteCiter {
  const use = packageNoteUse(templates, basis);
  return (code, day) => cite(code, day, use);
}

/**
 * The library's code of each sentence a weekly issue prints. Codes are unique across the
 * product, so the issue's own codes, which its content keeps, map to codes of their own.
 */
export const WEEKLY_NOTE_LIBRARY_CODES: Readonly<Record<WeeklyNoteCode, string>> = {
  classification: 'weekly_classification',
};

/** A weekly issue's use: the weekly report, whose figures are gross, in the formats of its files. */
export function weeklyNoteUse(templates: ReportTemplateFile): NoteUse {
  const formats = weeklyTemplatesOf(templates).map((t) => t.format);
  return { report: 'weekly', basis: 'gross', formats: [...new Set(formats)] };
}

/**
 * The sentences of a weekly issue, as the library cites them on its as-of date. Throws
 * NoteRefusedError, with the library's sentence for every code it cannot cite, when any cannot.
 */
export function weeklyNotesOf(
  cite: LibraryCiter,
  asOf: string,
  templates: ReportTemplateFile,
): WeeklyNotes {
  const use = weeklyNoteUse(templates);
  const refused: string[] = [];
  const sentence = (code: WeeklyNoteCode): string => {
    const cited = cite(WEEKLY_NOTE_LIBRARY_CODES[code], asOf, use);
    if (!('refused' in cited)) return cited.text;
    refused.push(cited.refused);
    return '';
  };
  const notes: WeeklyNotes = { classification: sentence('classification') };
  if (refused.length > 0) throw new NoteRefusedError(refused);
  return notes;
}
