import type { HoldingsCheck } from './rules.js';

/*
 * What a read of a holdings source comes to (decision 0034, Option A, slice A3): the rows with
 * what the rules found, or a refusal. A refusal is one of a closed list, each with one plain
 * sentence a page shows as it is. No sentence repeats anything the source or the configuration
 * holds (an address, an id, a name, a figure) or anything the service said in its own words, so a
 * refusal can be shown, and counted, without carrying any of it.
 *
 * A read is whole or it is refused: a part of the rows is never shown, because a part ties to
 * nothing and a reader could take it for the whole (CLAUDE.md rule 10).
 */

/** Every reason a read is refused, with the sentence a reader is shown. */
export const HOLDINGS_REFUSAL_WORDS = {
  bad_date: 'That is not a calendar date. Nothing was read.',
  sign_in:
    'Microsoft did not accept your sign-in. Sign in again, then read again. Nothing was read.',
  denied:
    'Microsoft says you may not read this source. Nothing was read. If you should be able to, ask whoever looks after the source.',
  not_found: 'The source was not found where this page is set up to look. Nothing was read.',
  busy: 'The service is busy and asked this page to wait. Nothing was read. Try again in a few minutes.',
  timeout: 'The service took too long to answer. Nothing was read.',
  unreachable: 'The service could not be reached. Nothing was read.',
  redirected:
    'The service pointed this page to another address, and this page follows none. Nothing was read.',
  unexpected: 'The service gave an answer this page does not read. Nothing was read.',
  unreadable: 'The answer was not in the form this page reads. Nothing was read.',
  too_large: 'The source is larger than this page reads. Nothing was read.',
  over_ceiling:
    'The table holds more rows for this date than this page reads at once. Nothing is shown, because part of a list ties to nothing.',
  changed_columns:
    'The columns of the table are not the columns this page is set up to read: one was removed, renamed or changed. Nothing was read.',
  wrong_address:
    'The service pointed to an address this page is not set up to read from. Nothing was read.',
  no_download: 'The service gave no address to fetch the workbook from. Nothing was read.',
  not_a_workbook: 'The file could not be read as a workbook. Nothing was read.',
  sheets_changed:
    'The sheets of the workbook are not the sheets of its template: one was added, removed, renamed or moved. Nothing was read.',
  header_changed:
    'The header row of the workbook is not the header row of its template: a column was added, removed, renamed or moved. Nothing was read.',
  no_template: 'No template is written for this workbook yet, so no row is read.',
  cannot_check:
    'This browser cannot work out the signature of the workbook here, so the workbook cannot be checked against its template. Nothing was read.',
  stopped: 'The read was stopped. Nothing was read.',
} as const;
export type HoldingsRefusalReason = keyof typeof HOLDINGS_REFUSAL_WORDS;

export interface HoldingsRefusal {
  reason: HoldingsRefusalReason;
  /** The sentence a reader is shown: HOLDINGS_REFUSAL_WORDS of the reason. */
  sentence: string;
}

export function holdingsRefusal(reason: HoldingsRefusalReason): HoldingsRefusal {
  return { reason, sentence: HOLDINGS_REFUSAL_WORDS[reason] };
}

/**
 * What the source said of itself, for the reader to see what was read. It is shown in the
 * reader's own browser beside the rows and, like them, is never saved, sent or logged.
 */
export type HoldingsSourceFacts =
  | {
      connection: 'team_workbooks';
      /** The file's name and when it was last changed, as the share drive gives them; null when it gives none. */
      name: string | null;
      modifiedAt: string | null;
      /** The bytes read. */
      bytes: number;
    }
  | {
      connection: 'team_tables';
      /** The pages the table's answer came in. */
      pages: number;
    };

export interface HoldingsRead {
  /** The date the reader picked. */
  asOf: string;
  /** When the read finished, by the clock the caller hands in (an ISO 8601 instant). */
  readAt: string;
  source: HoldingsSourceFacts;
  /** Every row with what the rules found, the totals and the tie-out (rules.ts). */
  check: HoldingsCheck;
}

export type HoldingsReadOutcome =
  { ok: true; read: HoldingsRead } | { ok: false; refusal: HoldingsRefusal };

export function holdingsRefused(reason: HoldingsRefusalReason): HoldingsReadOutcome {
  return { ok: false, refusal: holdingsRefusal(reason) };
}
