import { CALC_VERSION } from '@pb/calc';
import { STALE_FOOTNOTE } from './qa.js';
import type { LineRealization, QaLine, QaSnapshot } from './qa.js';
import { buildPackageSnapshot, snapshotRequestOf } from './snapshot.js';
import type { SnapshotSource } from './snapshot.js';
import { packageFigures } from './totals.js';
import type { ContentSinceInception, ContentTotals } from './totals.js';
import { isRealization } from './words.js';

/*
 * The content of a package (decision 0031, D5 and D7): the snapshot the QA rules read, and with
 * it every word a file prints. Generation writes the client's name, each line's company,
 * vehicle and sponsor; for each note the package cites, the code, the version of the
 * disclosure library in effect at the period end and that version's sentence (Group E); each
 * line's realization (S24); the files the package becomes by its client's spec (S25); and each
 * approved statistic its files cite (S29). Nothing is read from a live record when a file is
 * made, so the content hash covers every word and figure a client reads, and the templates' own
 * labels through the codes and versions recorded beside them (D6). Pure: the API and the static
 * preview both call it.
 */

/**
 * The version this engine writes: 6, which records the version of the calculations that made its
 * figures (`calcVersion`, SEC-9.6, decision 0031 S15), the totals of its columns and each line's
 * since-inception figures with their total (docs/08 section 17, S17) beside everything version 5
 * records.
 * Version 5 records the approved statistics the package's files cite (S29) beside everything
 * version 4 records: each line's realization, the outlook on record
 * or the override in force at generation (decision 0031, D23), and the files the package becomes
 * (S25 decision 7). Version 4 has no statistics; version 3 has the same notes, each with the
 * version of the library it was cited at, and no realization and no files; version 2 the same
 * notes without that version. Each is read and rendered as it is, becoming the files it became
 * before (S25 decision 6, S29); content stored without a version is version 1, with no names
 * and no notes.
 */
export const CONTENT_VERSION = 6;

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
  /** The files the package becomes by its client's spec (`packageFilesFor`); none for a net one. */
  files: readonly ContentFile[];
  /** The overrides in force on the package, read under the preparer's rights; none when absent. */
  overrides?: readonly LiveOverride[] | undefined;
  /** The approved statistics register, for the statistics the package's files cite. */
  statistics: PackageStatisticCiter;
}

/** A line of a package's content from version 4: the snapshot's line and the realization it shows. */
export interface PackageLine extends QaLine {
  /** The override in force, else the outlook on record; null when neither is (a file prints the missing placeholder). */
  realization: LineRealization | null;
}

export interface PackageContent extends QaSnapshot {
  contentVersion: typeof CONTENT_VERSION;
  /** The `CALC_VERSION` of `@pb/calc` that made the figures (SEC-9.6); from version 6. */
  calcVersion: string;
  /** The column totals, overall and per vehicle, and the client's share (docs/08 17.1, 17.3); from version 6. */
  totals: ContentTotals;
  /** Each line's since-inception figures and their total (docs/08 17.4, 17.5); from version 6. */
  sinceInception: ContentSinceInception;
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
 * The content of one package: the snapshot of its record, the names of what it shows, the
 * notes it cites, each as the library cites it at the period end, the realization of each line
 * (the override in force on its element, else the outlook on record, else none), and the
 * statistics its files cite, each as the register cites it then. An override of a position the
 * snapshot does not hold, or of a value outside the list, changes no line, and QA-OVR-01 fails
 * it. The files given are recorded as they are. Throws NoteRefusedError, with a sentence for
 * every code the library cannot cite and every statistic the register cannot, when any cannot.
 */
export function buildPackageContent(
  source: SnapshotSource,
  settings: ContentSettings,
): PackageContent {
  const request = snapshotRequestOf(source);
  const snapshot = buildPackageSnapshot(request);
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
  // An explanation is kept only for a position the package holds: one for a position that has
  // left the quarter would keep its number, and the wall on it, on a package that no longer
  // holds it (migration 0045).
  const held = new Set(snapshot.lines.map((line) => line.ref));
  const priorRelease =
    snapshot.priorRelease === null
      ? null
      : {
          ...snapshot.priorRelease,
          explanations: Object.fromEntries(
            Object.entries(snapshot.priorRelease.explanations).filter(([ref]) => held.has(ref)),
          ),
        };
  // The totals and since-inception figures, by docs/08 section 17: each line's vehicle and every
  // approved flow the preparer reads of its position, as the snapshot was built from them.
  const figures = packageFigures(snapshot.lines, snapshot.clientLines, {
    clientRef: source.clientRef,
    periodEnd: snapshot.periodEnd,
    positions: new Map(
      request.positions.map((p) => [p.ref, { vehicleRef: p.vehicleRef, flows: p.flows }]),
    ),
  });
  return {
    ...snapshot,
    priorRelease,
    lines: snapshot.lines.map((line) => ({ ...line, realization: realizationOf(line.ref) })),
    contentVersion: CONTENT_VERSION,
    calcVersion: CALC_VERSION,
    totals: figures.totals,
    sinceInception: figures.sinceInception,
    names: { client: source.clientName, lines },
    notes,
    files,
    template: files[0] === undefined ? null : { ...files[0] },
    statistics: statistics.statistics,
  };
}
