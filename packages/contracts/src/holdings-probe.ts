import { z } from 'zod';
import type { CheckOutcome, CheckReason } from './connections.js';

/*
 * What the Team holdings page's own check of its connection can show (decision 0034, Option A,
 * slice A8). The page reads a Dataverse table or one workbook in the reader's own browser, under
 * the reader's own Microsoft sign-in, and nothing of it passes through the API, so its check runs
 * in that browser too and records nothing. What a check found is one of the closed list below: the
 * page shows it as a plain sentence (HOLDINGS_PROBE_WORDS of @pb/validation) with the outcome
 * beside it as a reference for IT, and the runbook IT runs on what a reader reports
 * (ops/runbooks/diagnose_team_holdings) reads the same reference. One list for both (rule 7).
 *
 * The list is finer than the reasons of the registry's own checks (CHECK_REASONS, which a table's
 * constraint mirrors), because the step that fixes each differs: the registry's "refused" is a
 * missing agreement (consent) or missing access (denied) here, and its "unreachable" is a browser
 * that reached the service but was not let read its answer (cors) or a service it could not reach
 * at all (unreachable). Each outcome still maps onto exactly one of the registry's pairs
 * (HOLDINGS_PROBE_RECORDS): what a check of the page will record once the page moves behind the
 * API, and the runbook's own words for it in the registry's terms.
 */

/**
 * Every outcome of the check, in the order a reader meets them: the sign-in's own (nothing is
 * asked of the service), then the service's answer, then what stood between the two.
 */
export const HOLDINGS_PROBE_OUTCOMES = [
  /** The service answered for the reader's own sign-in. */
  'connected',
  /** Nobody is signed in, so nothing was asked. */
  'signed_out',
  /** Microsoft wants the reader at its sign-in page again before it gives a token. */
  'sign_in_again',
  /** The trip to Microsoft's sign-in page came back stopped or refused by the person. */
  'sign_in_cancelled',
  /** The trip came back refused for want of the organization's agreement to the permission. */
  'consent',
  /** The browser was not let collect the sign-in from Microsoft: a CORS failure at its sign-in. */
  'sign_in_cors',
  /** The sign-in did not finish, for a reason the page does not tell apart. */
  'sign_in_failed',
  /** The service refused the reader's token, a renewed one too (401). */
  'sign_in',
  /** The service refused the signed-in reader (403). */
  'denied',
  /** The service found nothing at the configured address (404). */
  'not_found',
  /** The service was reached, but the browser did not let the page read its answer: a CORS failure. */
  'cors',
  /** The service could not be reached from the browser at all. */
  'unreachable',
  /** The service was busy and asked the page to wait (429 or 503). */
  'busy',
  /** The service took longer to answer than the page waits. */
  'timeout',
  /** The service answered in a way the page does not read. */
  'unexpected',
] as const;
export const holdingsProbeOutcome = z.enum(HOLDINGS_PROBE_OUTCOMES);
export type HoldingsProbeOutcome = z.infer<typeof holdingsProbeOutcome>;

/** One of the registry's pairs: what a recorded check (connectionCheck) says of itself. */
export interface HoldingsProbeRecord {
  outcome: CheckOutcome;
  reason: CheckReason;
}

/**
 * Each outcome in the registry's own terms. A check that never reached the service because nobody
 * was there to sign in is skipped as not connected; every other outcome but `connected` failed.
 */
export const HOLDINGS_PROBE_RECORDS = {
  connected: { outcome: 'passed', reason: 'ok' },
  signed_out: { outcome: 'skipped', reason: 'not_connected' },
  sign_in_again: { outcome: 'skipped', reason: 'not_connected' },
  sign_in_cancelled: { outcome: 'failed', reason: 'refused' },
  consent: { outcome: 'failed', reason: 'refused' },
  sign_in_cors: { outcome: 'failed', reason: 'misconfigured' },
  sign_in_failed: { outcome: 'failed', reason: 'error' },
  sign_in: { outcome: 'failed', reason: 'refused' },
  denied: { outcome: 'failed', reason: 'refused' },
  not_found: { outcome: 'failed', reason: 'not_found' },
  cors: { outcome: 'failed', reason: 'unreachable' },
  unreachable: { outcome: 'failed', reason: 'unreachable' },
  busy: { outcome: 'failed', reason: 'error' },
  timeout: { outcome: 'failed', reason: 'timeout' },
  unexpected: { outcome: 'failed', reason: 'error' },
} as const satisfies Record<HoldingsProbeOutcome, HoldingsProbeRecord>;
