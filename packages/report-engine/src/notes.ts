import { dateWords } from '@pb/calc';
import { NoteRefusedError } from './content.js';
import type { ContentFile, NoteCitation, PackageNoteCiter } from './content.js';
import { packageFileFormats } from './render.js';
import type { ContentFiles } from './render.js';
import type { ReportTemplateFile } from './template.js';
import type { WeeklyNoteCode, WeeklyNotes } from './weekly.js';
import { weeklyTemplatesOf } from './weekly-file.js';

/*
 * What a report asks of the disclosure library (decision 0031, Group E): every sentence it
 * prints by code, as the version in effect on its day cites it for its use. Which version is in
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
 * A package's use: a client package of its basis, in the formats of every file it becomes: the
 * files its client's spec gives it, as generation records them (S25 decision 7), or, for a
 * content stored before version 4, those it names. A package's content cites a note once for
 * all its files (decision 0031, Group E, decision 2).
 */
export function packageNoteUse(
  templates: ReportTemplateFile,
  basis: 'gross' | 'net' | null,
  files: ContentFiles,
): NoteUse {
  return { report: 'package', basis, formats: packageFileFormats(templates, files, basis) };
}

/**
 * The notes of a stored content as an approval reads them: on content version 3 and later each
 * with the version of the library it was cited at; on version 2 with its sentence alone; none
 * on version 1. With them, what names the files the content becomes, whose formats the notes
 * were cited for: none for a package with no content.
 */
export interface CitedNotes extends ContentFiles {
  periodEnd: string;
  notes?: readonly { code: string; version?: number | undefined; text: string }[] | undefined;
}

/**
 * The library judged again at a package's approval (decision 0031 D25: by dates and state at
 * generation and again at approval). Each note the content cites must still be the version in
 * effect at its period end for the package's use: the same version on content version 3, the
 * same words on version 2, whose notes name none. Throws NoteRefusedError with a sentence naming
 * every code that is not, or that the library cannot cite at all: the approval is refused, and
 * the package is sent back and generated again to cite the library as it stands.
 */
export function confirmPackageNotes(
  content: CitedNotes,
  cite: LibraryCiter,
  templates: ReportTemplateFile,
  basis: 'gross' | 'net' | null,
): void {
  const use = packageNoteUse(templates, basis, content);
  const day = dateWords(content.periodEnd);
  const again = 'Send the package back and generate it again to cite it.';
  const refused: string[] = [];
  for (const note of content.notes ?? []) {
    const cited = cite(note.code, content.periodEnd, use);
    if ('refused' in cited) refused.push(cited.refused);
    else if (note.version === undefined && cited.text !== note.text)
      refused.push(
        `The package cites wording of ${note.code} that is not version ${cited.version}, the one in effect on ${day}. ${again}`,
      );
    else if (note.version !== undefined && cited.version !== note.version)
      refused.push(
        `The package cites version ${note.version} of ${note.code}, and version ${cited.version} is the one in effect on ${day}. ${again}`,
      );
  }
  if (refused.length > 0) throw new NoteRefusedError(refused);
}

/**
 * The library as a package's generation reads it (ContentSettings.notes): for the use of the
 * files the package becomes (`packageFilesFor`), which the content records beside its notes.
 */
export function packageNoteCiter(
  cite: LibraryCiter,
  templates: ReportTemplateFile,
  basis: 'gross' | 'net' | null,
  files: readonly ContentFile[],
): PackageNoteCiter {
  const use = packageNoteUse(templates, basis, { files });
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
