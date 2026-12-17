import type { TokenKind } from './template.js';

/*
 * The second closed list of tokens (decision 0031, D6 and D29): what a template of a weekly
 * issue may print, drawn from the issue's content and the lock of its file. None reaches the
 * person the live page was prepared for, an id or a row version: what is not here cannot be
 * printed.
 */

/** What a token is about: the issue as a whole, or one row of one of its lists. */
export type WeeklyRows =
  | 'issue'
  | 'totals'
  | 'vehicles'
  | 'movers'
  | 'stale'
  | 'notices'
  | 'positions'
  | 'commentary'
  | 'reportNotes'
  | 'stages'
  | 'deals'
  | 'moves'
  | 'schedule';

interface WeeklyTokenSpec {
  rows: WeeklyRows;
  kind: TokenKind;
}

function of<R extends WeeklyRows>(rows: R): { rows: R; kind: 'text' };
function of<R extends WeeklyRows, K extends TokenKind>(rows: R, kind: K): { rows: R; kind: K };
function of(rows: WeeklyRows, kind: TokenKind = 'text'): WeeklyTokenSpec {
  return { rows, kind };
}

export const WEEKLY_TOKENS = {
  'issue.asOf': of('issue'),
  'issue.periodEnd': of('issue'),
  /**
   * The order of the issue among the issues of its date, counted over every one of them, read or
   * not: printed by versions 1 to 3 alone, the versions the files of an issue kept before an issue
   * was named by its issue time were made from (decision 0031, "Amended: D29", the version).
   * Version 4 prints the issue time in its place.
   */
  'issue.version': of('issue', 'integer'),
  /** The lines of the content held on the as-of date. */
  'issue.positionsHeld': of('issue', 'integer'),
  /**
   * The positions held on the as-of date on record, read or not by the issuer: printed by
   * versions 1 and 2 alone, from the count an issue kept before the amendment of D29 (decision
   * 0031). Version 3 prints no count of the book (SEC-5.3).
   */
  'issue.positionsOnRecord': of('issue', 'integer'),
  'issue.contentHash': of('issue'),
  'issue.issuedOn': of('issue'),
  /** The time the issue was made, to the second, in UTC: what names an issue to its readers. */
  'issue.issuedAt': of('issue'),
  'issue.calcVersion': of('issue'),
  /** The days, ending on the as-of date, whose closes and passes the pipeline section lists. */
  'pipeline.activityDays': of('issue', 'integer'),
  // The pooled figures are the one row of a table, never fields: a figure may be missing, and
  // a fixed cell whose style moved with the data would break the layout lock (D8).
  'summary.activeInvestments': of('totals', 'integer'),
  'summary.invested': of('totals', 'money'),
  'summary.distributions': of('totals', 'money'),
  'summary.nav': of('totals', 'money'),
  'summary.dpi': of('totals', 'multiple'),
  'summary.rvpi': of('totals', 'multiple'),
  'summary.tvpi': of('totals', 'multiple'),
  'summary.grossMoic': of('totals', 'multiple'),
  /** The pooled gross IRR as a rate; the content's word for it where it is flagged as not meaningful. */
  'summary.grossIrr': of('totals', 'rate'),
  'vehicle.name': of('vehicles'),
  'vehicle.positions': of('vehicles', 'integer'),
  'vehicle.invested': of('vehicles', 'money'),
  'vehicle.distributions': of('vehicles', 'money'),
  'vehicle.nav': of('vehicles', 'money'),
  'vehicle.grossMoic': of('vehicles', 'multiple'),
  'mover.ref': of('movers'),
  'mover.company': of('movers'),
  /** The quarter end of the mark the move is measured at. */
  'mover.periodEnd': of('movers'),
  'mover.priorFairValue': of('movers', 'money'),
  'mover.fairValue': of('movers', 'money'),
  /** The move against the prior mark, as stored: a rate. */
  'mover.change': of('movers', 'rate'),
  'stale.ref': of('stale'),
  'stale.company': of('stale'),
  'stale.lockedPeriodEnd': of('stale'),
  'stale.footnote': of('stale'),
  'notice.type': of('notices'),
  'notice.state': of('notices'),
  'notice.vehicle': of('notices'),
  'notice.ref': of('notices'),
  'notice.company': of('notices'),
  /** The sponsor's fund, on a notice of a fund commitment. */
  'notice.fund': of('notices'),
  'notice.issueDate': of('notices'),
  'notice.dueDate': of('notices'),
  /** Unsigned, in the notice's own currency; the type says the direction. */
  'notice.amount': of('notices', 'money'),
  'notice.currency': of('notices'),
  'notice.settled': of('notices', 'money'),
  'position.ref': of('positions'),
  'position.company': of('positions'),
  'position.vehicle': of('positions'),
  'position.held': of('positions'),
  'commentary.paragraph': of('commentary'),
  'reportNote.sentence': of('reportNotes'),
  // The pipeline section (decision 0031, As built: S38): a row for each live stage and each
  // currency of its recorded targets, two currencies never added; a stage's counts stand on its
  // first row alone, so a column of them adds up to the deals.
  'stage.name': of('stages'),
  'stage.deals': of('stages', 'integer'),
  /** The stage's deals with no target recorded. */
  'stage.unrecorded': of('stages', 'integer'),
  'stage.currency': of('stages'),
  /** The recorded targets of a stage's deals in one currency; the placeholder where none is. */
  'stage.total': of('stages', 'money'),
  'deal.name': of('deals'),
  'deal.company': of('deals'),
  'deal.sponsor': of('deals'),
  'deal.type': of('deals'),
  'deal.stage': of('deals'),
  /** The target commitment, in the deal's own currency. */
  'deal.target': of('deals', 'money'),
  'deal.currency': of('deals'),
  'deal.daysInStage': of('deals', 'integer'),
  /** The guide for the deal's stage in days, as the report read it. */
  'deal.agingDays': of('deals', 'integer'),
  /** Whether the deal had been in its stage longer than the guide, in words. */
  'deal.aging': of('deals'),
  'move.deal': of('moves'),
  'move.company': of('moves'),
  'move.sponsor': of('moves'),
  /** The stage the deal moved from; nothing for a deal recorded straight in the stage it settled in. */
  'move.from': of('moves'),
  'move.to': of('moves'),
  'move.date': of('moves'),
  /** A pass's reason, the placeholder where the record no longer holds it; nothing for a close. */
  'move.passReason': of('moves'),
  // The schedule of investments: a row for each position held, under its vehicle.
  'schedule.vehicle': of('schedule'),
  'schedule.ref': of('schedule'),
  'schedule.company': of('schedule'),
  'schedule.invested': of('schedule', 'money'),
  'schedule.distributions': of('schedule', 'money'),
  'schedule.nav': of('schedule', 'money'),
  'schedule.grossMoic': of('schedule', 'multiple'),
  /** The position's gross IRR as a rate; the content's word for it where it is flagged as not meaningful. */
  'schedule.grossIrr': of('schedule', 'rate'),
} as const satisfies Record<string, WeeklyTokenSpec>;
export type WeeklyToken = keyof typeof WEEKLY_TOKENS;
/** The tokens about one kind of row: the issue as a whole, or a row of one of its lists. */
export type WeeklyTokensOf<R extends WeeklyRows> = {
  [K in WeeklyToken]: (typeof WEEKLY_TOKENS)[K]['rows'] extends R ? K : never;
}[WeeklyToken];

export function isWeeklyToken(value: string): value is WeeklyToken {
  return Object.hasOwn(WEEKLY_TOKENS, value);
}
