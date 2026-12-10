/*
 * The content of a weekly issue (decision 0031 D29, docs/18 section 23). The weekly report is
 * each reader's own page: it shows the positions that reader reads. An issue freezes it as its
 * issuer read it, and lists every position the report names under `lines`, so the wall that
 * reads the lines of a package (pb.content_lines_visible) decides who reads an issue too.
 * Nothing is worked out again here: the report is assembled once, for the page and the issue.
 * Pure: the API and the static preview both call it.
 */

/** The version this engine writes. */
export const WEEKLY_CONTENT_VERSION = 1;

/** A position a weekly report names. */
export interface WeeklyPosition {
  /** The position's number. */
  ref: string;
  companyName: string;
  vehicleName: string;
  /**
   * Held on the as-of date: one of the positions the figures stand on. False for a position a
   * capital notice names and the as-of date does not hold.
   */
  held: boolean;
}

/** What an issue reads of a weekly report: its dates, its positions and every row that names one. */
export interface WeeklyReportSource {
  asOf: string;
  periodEnd: string;
  positions: readonly WeeklyPosition[];
  movers: readonly { investmentNumber: string }[];
  staleValuations: readonly { investmentNumber: string }[];
  /**
   * A notice names a position, or is read through a commitment (a fund commitment, or a
   * client's separate account) whose fund it then names.
   */
  capitalActivity: readonly {
    investmentNumber: string | null;
    commitmentId: string | null;
    sponsorFundName: string | null;
  }[];
}

/**
 * The notes an issue cites, in the order its content lists them. Their sentences are the
 * disclosure library's, each under a code of its own (WEEKLY_NOTE_LIBRARY_CODES of notes.ts).
 */
export const WEEKLY_NOTE_CODES = ['classification'] as const;
export type WeeklyNoteCode = (typeof WEEKLY_NOTE_CODES)[number];
/** One sentence per code, as the library cites it on the as-of date. */
export type WeeklyNotes = Readonly<Record<WeeklyNoteCode, string>>;

const NOTES_KEY = 'reporting.weeklyNotes';

/**
 * `reporting.weeklyNotes` as an issue reads it: a sentence for every code and for no other, with
 * no placeholder in it. A key that starts with an underscore is the file's own comment. Throws
 * naming the key, and no default stands in for it (rule 9).
 */
export function parseWeeklyNotes(value: unknown): WeeklyNotes {
  if (typeof value !== 'object' || value === null || Array.isArray(value))
    throw new Error(`config/definitions.json: ${NOTES_KEY} is missing or not a block`);
  const block = value as Record<string, unknown>;
  const known: readonly string[] = WEEKLY_NOTE_CODES;
  for (const key of Object.keys(block))
    if (!key.startsWith('_') && !known.includes(key))
      throw new Error(`config/definitions.json: ${NOTES_KEY}.${key} is not a note code`);
  const sentence = (code: WeeklyNoteCode): string => {
    const text = block[code];
    if (typeof text !== 'string' || text.trim() === '')
      throw new Error(`config/definitions.json: ${NOTES_KEY}.${code} is missing or empty`);
    if (/[{}]/.test(text))
      throw new Error(
        `config/definitions.json: ${NOTES_KEY}.${code} holds a placeholder it is not filled with`,
      );
    return text;
  };
  return { classification: sentence('classification') };
}

/** The words an issue's files print where a figure is not one to show. */
export interface WeeklyWords {
  /** What stands for a pooled IRR that is not meaningful, as the page shows it (docs/06). */
  irrNotMeaningful: string;
}

/**
 * `irr.displayShortPeriodAs` of config/definitions.json as an issue reads it: the one word the
 * page, the report's own footnote and the files say. Throws naming the key (rule 9).
 */
export function parseWeeklyWords(irrNotMeaningful: unknown): WeeklyWords {
  if (typeof irrNotMeaningful !== 'string' || irrNotMeaningful.trim() === '')
    throw new Error('config/definitions.json: irr.displayShortPeriodAs is missing or empty');
  return { irrNotMeaningful };
}

/** What an issue reads beside the report. */
export interface WeeklyContentSettings {
  notes: WeeklyNotes;
  words: WeeklyWords;
}

export interface WeeklyIssueContent<R extends WeeklyReportSource = WeeklyReportSource> {
  contentVersion: typeof WEEKLY_CONTENT_VERSION;
  /** Every position the report names, by number. */
  lines: WeeklyPosition[];
  /**
   * Every commitment a notice of the report is read through, or names the fund of, by id. A
   * client's separate account follows its client, so whoever reads the issue reads every one
   * of them (SEC-5.2, SEC-5.4): a commitment adds no line, and the lines alone would not say.
   */
  commitments: string[];
  /**
   * The sentence of each note the issue's files print, as the disclosure library cited it on the
   * as-of date, under the issue's own code; the library's code and version are not kept here
   * (decision 0031, As built: Group E). The content hash covers every word a file prints (D5, D15).
   */
  notes: { code: WeeklyNoteCode; text: string }[];
  /**
   * The words the files print in place of a figure, as config worded them on the day of the
   * issue, so a file says what the page and the report's own footnote say, under the hash.
   */
  words: WeeklyWords;
  /** The report as its issuer read it; its positions are the lines. */
  report: Omit<R, 'positions'>;
}

/**
 * The commitments the notices of a report show something of: a notice that names no position
 * is read through its commitment, and one that names a fund shows what a commitment holds.
 */
function commitmentsNamed(notices: WeeklyReportSource['capitalActivity']): string[] {
  const named = new Set<string>();
  for (const notice of notices) {
    if (notice.investmentNumber !== null && notice.sponsorFundName === null) continue;
    if (notice.commitmentId === null)
      throw new Error(
        'the weekly report holds a notice that is read through a commitment it does not name',
      );
    named.add(notice.commitmentId);
  }
  return [...named].sort();
}

/**
 * The content of an issue of one report. Throws when the report names a position it does not
 * list, or lists one twice: an issue whose lines missed a position would be read past its wall.
 * The same holds for a commitment a notice is read through: it is listed, or the issue is not made.
 */
export function buildWeeklyIssueContent<R extends WeeklyReportSource>(
  report: R,
  settings: WeeklyContentSettings,
): WeeklyIssueContent<R> {
  const { positions, ...rest } = report;
  const listed = new Set<string>();
  for (const p of positions) {
    if (listed.has(p.ref)) throw new Error(`the weekly report lists ${p.ref} twice`);
    listed.add(p.ref);
  }
  const named = [...report.movers, ...report.staleValuations, ...report.capitalActivity];
  for (const { investmentNumber } of named)
    if (investmentNumber !== null && !listed.has(investmentNumber))
      throw new Error(
        `the weekly report names ${investmentNumber} and does not list it among its positions`,
      );
  return {
    contentVersion: WEEKLY_CONTENT_VERSION,
    lines: [...positions].sort((a, b) => (a.ref < b.ref ? -1 : a.ref > b.ref ? 1 : 0)),
    commitments: commitmentsNamed(report.capitalActivity),
    notes: WEEKLY_NOTE_CODES.map((code) => ({ code, text: settings.notes[code] })),
    words: { irrNotMeaningful: settings.words.irrNotMeaningful },
    report: rest,
  };
}

/** The report an issue was made from, read back from its content. */
export function weeklyReportOf<R extends WeeklyReportSource>(content: WeeklyIssueContent<R>): R {
  // The content is the report with its positions moved under `lines`: putting them back is R.
  return { ...content.report, positions: content.lines } as unknown as R;
}

/** How many positions an issue holds: its lines held on the as-of date. */
export function positionsHeld(content: { lines: readonly { held: boolean }[] }): number {
  return content.lines.filter((line) => line.held).length;
}
