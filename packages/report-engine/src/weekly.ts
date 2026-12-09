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
  capitalActivity: readonly { investmentNumber: string | null }[];
}

export interface WeeklyIssueContent<R extends WeeklyReportSource = WeeklyReportSource> {
  contentVersion: typeof WEEKLY_CONTENT_VERSION;
  /** Every position the report names, by number. */
  lines: WeeklyPosition[];
  /** The report as its issuer read it; its positions are the lines. */
  report: Omit<R, 'positions'>;
}

/**
 * The content of an issue of one report. Throws when the report names a position it does not
 * list, or lists one twice: an issue whose lines missed a position would be read past its wall.
 */
export function buildWeeklyIssueContent<R extends WeeklyReportSource>(
  report: R,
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
