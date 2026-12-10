import { STALE_FOOTNOTE } from './qa.js';
import type { QaSnapshot } from './qa.js';
import { buildPackageSnapshot, snapshotRequestOf } from './snapshot.js';
import type { SnapshotSource } from './snapshot.js';
import type { ReportTemplateFile } from './template.js';

/*
 * The content of a package (decision 0031, D5 and D7): the snapshot the QA rules read, and with
 * it every word a file prints. Generation writes the client's name, each line's company,
 * vehicle and sponsor and the sentence of each note the package cites, as they read on that day;
 * nothing is read from a live record when a file is made, so the content hash covers every
 * word and figure a client reads, and the template's own labels through the code and version
 * recorded beside them (D6). Pure: the API and the static preview both call it.
 */

/** The version this engine writes. Content stored without one is version 1: it has no names and no notes. */
export const CONTENT_VERSION = 2;

/**
 * The notes a package may cite, in the order a content lists them. Until the disclosure library
 * exists their sentences live in `reporting.packageNotes` of config/definitions.json.
 */
export const PACKAGE_NOTE_CODES = [
  'classification',
  'basis_gross',
  'stale_valuation',
  'entered_in_period',
  'no_mark',
] as const;
export type PackageNoteCode = (typeof PACKAGE_NOTE_CODES)[number];

/** One sentence per code, as config words it. */
export type PackageNotes = Readonly<Record<PackageNoteCode, string>>;

/**
 * Where the stale footnote's sentence takes the date of the mark its line is carried at. The
 * content keeps the placeholder; a page or a file fills it for each line it shows.
 */
export const MARK_DATE_PLACEHOLDER = '{markDate}';

const NOTES_KEY = 'reporting.packageNotes';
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

/**
 * `reporting.packageNotes` as generation reads it: a sentence for every code and for no other.
 * The stale footnote's sentence holds the mark date placeholder once, and no sentence holds any
 * other placeholder. A key that starts with an underscore is the file's own comment. Throws
 * naming the key, and no default stands in for it (rule 9).
 */
export function parsePackageNotes(value: unknown): PackageNotes {
  if (typeof value !== 'object' || value === null || Array.isArray(value))
    throw new Error(`config/definitions.json: ${NOTES_KEY} is missing or not a block`);
  const block = value as Record<string, unknown>;
  const known: readonly string[] = PACKAGE_NOTE_CODES;
  for (const key of Object.keys(block))
    if (!key.startsWith('_') && !known.includes(key))
      throw new Error(`config/definitions.json: ${NOTES_KEY}.${key} is not a note code`);
  const sentence = (code: PackageNoteCode): string => {
    const text = block[code];
    const bad = (why: string): Error =>
      new Error(`config/definitions.json: ${NOTES_KEY}.${code} ${why}`);
    if (typeof text !== 'string' || text.trim() === '') throw bad('is missing or empty');
    const rest = code === STALE_NOTE ? text.replace(MARK_DATE_PLACEHOLDER, '') : text;
    if (code === STALE_NOTE && rest === text) throw bad(`needs ${MARK_DATE_PLACEHOLDER}`);
    if (/[{}]/.test(rest)) throw bad('holds a placeholder it is not filled with');
    return text;
  };
  return {
    classification: sentence('classification'),
    basis_gross: sentence('basis_gross'),
    stale_valuation: sentence('stale_valuation'),
    entered_in_period: sentence('entered_in_period'),
    no_mark: sentence('no_mark'),
  };
}

/**
 * The template a package's file is made from. Which files a client's package becomes is config
 * once config/client_reports.json exists (decision 0031, D24); until then it is this one.
 */
export const PACKAGE_FILE_TEMPLATE = 'client_quarterly_workbook';

/** What generation reads beside the record. */
export interface ContentSettings {
  notes: PackageNotes;
  /** config/report_templates.json, linted where it was loaded. */
  templates: ReportTemplateFile;
}

/**
 * The template a package is generated with: the highest version of the package's template that
 * serves its basis, or none when no version does (every template serves gross only, so a net
 * package has none and gets no file: decision 0031, D12).
 */
export function templateServing(
  file: ReportTemplateFile,
  basis: 'gross' | 'net' | null,
): { code: string; version: number } | null {
  const versions = file.templates
    .filter((t) => t.code === PACKAGE_FILE_TEMPLATE && basis !== null && t.bases.includes(basis))
    .map((t) => t.version);
  return versions.length === 0
    ? null
    : { code: PACKAGE_FILE_TEMPLATE, version: Math.max(...versions) };
}

export interface PackageContent extends QaSnapshot {
  contentVersion: typeof CONTENT_VERSION;
  names: {
    client: string;
    /** By position number: one entry for every line, and for nothing else. */
    lines: Record<string, { company: string; vehicle: string; sponsor: string }>;
  };
  notes: { code: PackageNoteCode; text: string }[];
  /**
   * The template the package's file is made from, by code and version: a file is rendered with
   * exactly this one, whatever versions the config holds later. Null when none serves the basis.
   */
  template: { code: string; version: number } | null;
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

/** The content of one package: the snapshot of its record, the names of what it shows and the notes it cites. */
export function buildPackageContent(
  source: SnapshotSource,
  settings: ContentSettings,
): PackageContent {
  const snapshot = buildPackageSnapshot(snapshotRequestOf(source));
  const position = new Map(source.positions.map((p) => [p.ref, p]));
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
    contentVersion: CONTENT_VERSION,
    names: { client: source.clientName, lines },
    notes: PACKAGE_NOTE_CODES.filter((code) => CITED[code](snapshot)).map((code) => ({
      code,
      text: settings.notes[code],
    })),
    template: templateServing(settings.templates, snapshot.basis),
  };
}
