import { STALE_FOOTNOTE } from './qa.js';
import type { LineRealization, QaLine, QaSnapshot } from './qa.js';
import { buildPackageSnapshot, snapshotRequestOf } from './snapshot.js';
import type { SnapshotSource } from './snapshot.js';
import { isRealization } from './words.js';

/*
 * The content of a package (decision 0031, D5 and D7): the snapshot the QA rules read, and with
 * it every word a file prints. Generation writes the client's name, each line's company,
 * vehicle and sponsor and, for each note the package cites, the code, the version of the
 * disclosure library in effect at the period end and that version's sentence (Group E), and
 * each line's realization (S24), and the files the package becomes by its client's spec (S25);
 * nothing is read from a live record when a file is made, so the content hash covers every word
 * and figure a client reads, and the templates' own labels through the codes and versions
 * recorded beside them (D6). Pure: the API and the static preview both call it.
 */

/**
 * The version this engine writes: 4, whose lines carry their realization, the outlook on record
 * or the override in force at generation (decision 0031, D23), and which records the files the
 * package becomes (S25 decision 7). Version 3 has the same notes, each with the version of the
 * library it was cited at, and no realization and no files; version 2 the same notes without
 * that version. Both are read and rendered as they are, each becoming the files it became
 * before (S25 decision 6); content stored without a version is version 1, with no names and no
 * notes.
 */
export const CONTENT_VERSION = 4;

/**
 * The notes a package may cite, in the order a content lists them: codes of the disclosure
 * library (`rpt.disclosure`), whose versions hold their sentences.
 */
export const PACKAGE_NOTE_CODES = [
  'classification',
  'basis_gross',
  'stale_valuation',
  'entered_in_period',
  'no_mark',
] as const;
export type PackageNoteCode = (typeof PACKAGE_NOTE_CODES)[number];

/**
 * Where the stale footnote's sentence takes the date of the mark its line is carried at. The
 * content keeps the placeholder; a page or a file fills it for each line it shows.
 */
export const MARK_DATE_PLACEHOLDER = '{markDate}';

/** The code of the footnote the snapshot writes is the code of its note. */
export const STALE_NOTE: PackageNoteCode = STALE_FOOTNOTE;

/** A note as the library cites it for a report on a day, or the sentence saying why it cannot. */
export type NoteCitation = { code: string; version: number; text: string } | { refused: string };

/**
 * The disclosure library as generation reads it: the citation of a code on a day, the period
 * end of the package. The API reads it from `rpt.disclosure`, the static preview from its session.
 */
export type PackageNoteCiter = (code: PackageNoteCode, day: string) => NoteCitation;

/**
 * A report the library cannot cite every note of: each sentence names a code, and the report is
 * refused, never printed with another sentence in its place (decision 0031, Group E).
 */
export class NoteRefusedError extends Error {
  constructor(public readonly sentences: readonly string[]) {
    super(sentences.join(' '));
    this.name = 'NoteRefusedError';
  }
}

/** A file a package's content records at generation: a template's code and the version that serves it. */
export interface ContentFile {
  code: string;
  version: number;
}

/** The codes of the templates a package of each basis becomes, in the order its files are made. */
export type ClientReportFiles = Readonly<Record<'gross' | 'net', readonly string[]>>;

/**
 * config/client_reports.json as `readClientReports` of @pb/contracts gives it, read against the
 * templates where it was loaded (decision 0031 D24): what a client the file does not name
 * becomes, and what each client it names becomes, by its name as the record holds it.
 */
export interface ClientReportSpecs {
  default: ClientReportFiles;
  clients: Readonly<Record<string, ClientReportFiles>>;
}

/**
 * An override in force on a package at generation (decision 0031, D23): its element,
 * `realization:<position number>`, and its value. Generation reads nothing else of it: never its
 * reason, its person or its time, so no file can print them.
 */
export interface LiveOverride {
  elementId: string;
  value: string;
}

/** The kind of element whose override a line's realization takes. */
const REALIZATION_KIND = 'realization';

/** What generation reads beside the record. */
export interface ContentSettings {
  /** The disclosure library, cited for this package's use (`packageNoteCiter`). */
  notes: PackageNoteCiter;
  /** The files the package becomes by its client's spec (`packageFilesFor`); none for a net one. */
  files: readonly ContentFile[];
  /** The overrides in force on the package, read under the preparer's rights; none when absent. */
  overrides?: readonly LiveOverride[] | undefined;
}

/** A line of a package's content of version 4: the snapshot's line and the realization it shows. */
export interface PackageLine extends QaLine {
  /** The override in force, else the outlook on record; null when neither is (a file prints the missing placeholder). */
  realization: LineRealization | null;
}

export interface PackageContent extends QaSnapshot {
  contentVersion: typeof CONTENT_VERSION;
  lines: readonly PackageLine[];
  names: {
    client: string;
    /** By position number: one entry for every line, and for nothing else. */
    lines: Record<string, { company: string; vehicle: string; sponsor: string }>;
  };
  /** Each note it cites: its code, the library's version cited and that version's sentence. */
  notes: { code: PackageNoteCode; version: number; text: string }[];
  /**
   * The files the package becomes, each a template by code and version, in the order they are
   * made (S25 decision 7): the approval makes exactly these, whatever versions the config holds
   * later. None when its client's spec lists none for its basis, as for every net package.
   */
  files: ContentFile[];
  /** The first of `files`, as a content of version 2 or 3 names its one template; null when none. */
  template: ContentFile | null;
}

/**
 * Whether a package cites a note. The classification line is on every package; the basis
 * sentence on a gross one; the others where a line has what the note is about: a footnote for a
 * mark rolled forward, a position entered in the quarter, a line with no end NAV.
 */
const CITED: Readonly<Record<PackageNoteCode, (snapshot: QaSnapshot) => boolean>> = {
  classification: () => true,
  basis_gross: (s) => s.basis === 'gross',
  stale_valuation: (s) => s.footnotes.some((f) => f.code === STALE_NOTE),
  entered_in_period: (s) => s.lines.some((l) => l.enteredInPeriod),
  no_mark: (s) => s.lines.some((l) => l.endNav === null),
};

/**
 * The content of one package: the snapshot of its record, the names of what it shows, the
 * notes it cites, each as the library cites it at the period end, and the realization of each
 * line: the override in force on its element, else the outlook on record, else none. An
 * override of a position the snapshot does not hold, or of a value outside the list, changes
 * no line, and QA-OVR-01 fails it. The files given are recorded as they are. Throws
 * NoteRefusedError, with a sentence for every code the library cannot cite, when any cannot.
 */
export function buildPackageContent(
  source: SnapshotSource,
  settings: ContentSettings,
): PackageContent {
  const snapshot = buildPackageSnapshot(snapshotRequestOf(source));
  const notes: PackageContent['notes'] = [];
  const refused: string[] = [];
  for (const code of PACKAGE_NOTE_CODES.filter((c) => CITED[c](snapshot))) {
    const cited = settings.notes(code, snapshot.periodEnd);
    if ('refused' in cited) refused.push(cited.refused);
    else notes.push({ code, version: cited.version, text: cited.text });
  }
  if (refused.length > 0) throw new NoteRefusedError(refused);
  // Each by its code and version alone: nothing else of what the caller holds is recorded.
  const files = settings.files.map(({ code, version }) => ({ code, version }));
  const position = new Map(source.positions.map((p) => [p.ref, p]));
  const realizationOf = (ref: string): LineRealization | null => {
    const element = `${REALIZATION_KIND}:${ref}`;
    const override = (settings.overrides ?? []).find((o) => o.elementId === element);
    if (override !== undefined && isRealization(override.value))
      return { value: override.value, source: 'override' };
    const outlook = position.get(ref)?.outlook ?? null;
    return outlook === null ? null : { value: outlook, source: 'record' };
  };
  const lines = Object.fromEntries(
    snapshot.lines.map((line) => {
      const p = position.get(line.ref);
      // Every line is built from a position of the source, so this never happens.
      if (p === undefined) throw new Error(`the line ${line.ref} has no position to name it`);
      return [line.ref, { company: p.companyName, vehicle: p.vehicleName, sponsor: p.sponsorName }];
    }),
  );
  return {
    ...snapshot,
    lines: snapshot.lines.map((line) => ({ ...line, realization: realizationOf(line.ref) })),
    contentVersion: CONTENT_VERSION,
    names: { client: source.clientName, lines },
    notes,
    files,
    template: files[0] === undefined ? null : { ...files[0] },
  };
}
