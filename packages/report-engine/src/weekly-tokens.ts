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
  | 'reportNotes';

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
  'issue.version': of('issue', 'integer'),
  /** The lines of the content held on the as-of date. */
  'issue.positionsHeld': of('issue', 'integer'),
  /** The positions held on the as-of date on record, read or not by the issuer. */
  'issue.positionsOnRecord': of('issue', 'integer'),
  'issue.contentHash': of('issue'),
  'issue.issuedOn': of('issue'),
  'issue.calcVersion': of('issue'),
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
} as const satisfies Record<string, WeeklyTokenSpec>;
export type WeeklyToken = keyof typeof WEEKLY_TOKENS;
/** The tokens about one kind of row: the issue as a whole, or a row of one of its lists. */
export type WeeklyTokensOf<R extends WeeklyRows> = {
  [K in WeeklyToken]: (typeof WEEKLY_TOKENS)[K]['rows'] extends R ? K : never;
}[WeeklyToken];

export function isWeeklyToken(value: string): value is WeeklyToken {
  return Object.hasOwn(WEEKLY_TOKENS, value);
}
