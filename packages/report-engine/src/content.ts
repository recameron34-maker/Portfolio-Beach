import { STALE_FOOTNOTE } from './qa.js';
import type { QaSnapshot } from './qa.js';
import { buildPackageSnapshot, snapshotRequestOf } from './snapshot.js';
import type { SnapshotSource } from './snapshot.js';
import type { ReportTemplateFile } from './template.js';

/*
 * The content of a package (decision 0031, D5 and D7): the snapshot the QA rules read, and with
 * it every word a file prints. Generation writes the client's name, each line's company,
 * vehicle and sponsor; for each note the package cites, the code, the version of the
 * disclosure library in effect at the period end and that version's sentence (Group E); and
 * each approved statistic its files cite (S29). Nothing is read from a live record when a file
 * is made, so the content hash covers every word and figure a client reads, and the template's
 * own labels through the code and version recorded beside them (D6). Pure: the API and the
 * static preview both call it.
 */

/**
 * The version this engine writes: 5, which records the approved statistics the package cites
 * (S29; version 4 is the number of the report overrides, S24). Version 3 has no statistics, and
 * version 2 has the same notes without the version of the library; both are read and rendered
 * as they are. Content stored without a version is version 1, with no names and no notes.
 */
export const CONTENT_VERSION = 5;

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
 * A report the library cannot cite every note of, or the register every statistic of: each
 * sentence names a code or a statistic, and the report is refused, never printed with another
 * sentence or figure in its place (decision 0031, Group E).
 */
export class NoteRefusedError extends Error {
  constructor(public readonly sentences: readonly string[]) {
    super(sentences.join(' '));
    this.name = 'NoteRefusedError';
  }
}

/**
 * The template a package's file is made from. Which files a client's package becomes is config
 * once config/client_reports.json exists (decision 0031, D24); until then it is this one.
 */
export const PACKAGE_FILE_TEMPLATE = 'client_quarterly_workbook';

/**
 * An approved statistic as a content records it (decision 0031, As built: Group E, decision 4):
 * the register's row it cites, by id, with its name, value, unit, as-of date and expiry.
 */
export interface ContentStatistic {
  id: string;
  name: string;
  /** A decimal string, computed by the register's rule when the statistic was proposed. */
  value: string;
  unit: string;
  asOf: string;
  expiresAt: string;
}

/**
 * The approved statistics register as generation reads it: the statistics a package's files
 * cite at its period end (`packageStatisticCiter`), with a sentence for each it cannot cite.
 * The API reads the register from `rpt.approved_statistic`, the static preview from its session.
 */
export type PackageStatisticCiter = (periodEnd: string) => {
  statistics: ContentStatistic[];
  refused: string[];
};

/** What generation reads beside the record. */
export interface ContentSettings {
  /** The disclosure library, cited for this package's use (`packageNoteCiter`). */
  notes: PackageNoteCiter;
  /** config/report_templates.json, linted where it was loaded. */
  templates: ReportTemplateFile;
  /** The approved statistics register, for the statistics this package's files cite. */
  statistics: PackageStatisticCiter;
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
  /** Each note it cites: its code, the library's version cited and that version's sentence. */
  notes: { code: PackageNoteCode; version: number; text: string }[];
  /**
   * The template the package's file is made from, by code and version: a file is rendered with
   * exactly this one, whatever versions the config holds later. Null when none serves the basis.
   */
  template: { code: string; version: number } | null;
  /** Each approved statistic the package's files cite, as the register cited it; none is []. */
  statistics: ContentStatistic[];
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
 * The content of one package: the snapshot of its record, the names of what it shows, the notes
 * it cites, each as the library cites it at the period end, and the statistics its files cite,
 * each as the register cites it then. Throws NoteRefusedError, with a sentence for every code
 * the library cannot cite and every statistic the register cannot, when any cannot.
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
  const statistics = settings.statistics(snapshot.periodEnd);
  refused.push(...statistics.refused);
  if (refused.length > 0) throw new NoteRefusedError(refused);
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
    notes,
    template: templateServing(settings.templates, snapshot.basis),
    statistics: statistics.statistics,
  };
}
