import { HOLDINGS_PROBE_RECORDS } from '@pb/contracts';
import type { HoldingsProbeOutcome } from '@pb/contracts';
import type { TeamHoldingsSource } from './config.js';
import { DATAVERSE_API } from './table.js';
import { GRAPH_ORIGIN } from './workbook.js';

/*
 * The Team holdings page's own check of its connection (decision 0034, Option A, slice A8), the
 * part that needs no network: where the check asks, with which headers, how it reads the answer,
 * and what the page says of each outcome. The page runs the check in the reader's browser, under
 * the reader's own sign-in, only when the reader asks for it (apps/web, lib/holdings/probe.ts).
 *
 * A table is checked with Dataverse's WhoAmI function, which answers for any signed-in user of
 * the organization: it proves the sign-in, the organization's agreement to the permission, and
 * that this browser can reach the organization and read its answers. It does not prove the
 * reader's security role on the one table, which only a read of the table shows (its refusal
 * "denied"). A workbook is checked with the file's metadata, its id alone, which needs the page's
 * grant on the file and the reader's access to it as a read does, but never fetches its bytes.
 *
 * Nothing of an answer is kept or shown: the check reads only whether the answer is the one the
 * function gives, and the page's words name no id, address or value (the outcome is a word of a
 * closed list, HOLDINGS_PROBE_OUTCOMES of @pb/contracts).
 */

/** The most bytes a check's answer may hold: WhoAmI's answer and an item's id are a few hundred. */
export const PROBE_MAX_BYTES = 16_384;

/** Where the check asks: WhoAmI on the organization for a table, the item's id alone for a workbook. */
export function probeAddress(source: TeamHoldingsSource): string {
  if (source.connection === 'team_tables') return `${source.organization}/${DATAVERSE_API}/WhoAmI`;
  const drive = encodeURIComponent(source.driveId);
  const item = encodeURIComponent(source.itemId);
  return `${GRAPH_ORIGIN}/v1.0/drives/${drive}/items/${item}?$select=id`;
}

/** The headers the check sends beside the bearer token: those a Web API function asks for, or JSON alone. */
export function probeHeaders(source: TeamHoldingsSource): Record<string, string> {
  return source.connection === 'team_tables'
    ? { Accept: 'application/json', 'OData-MaxVersion': '4.0', 'OData-Version': '4.0' }
    : { Accept: 'application/json' };
}

const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Whether an answer is the one the check asked for: an object with WhoAmI's user id, or with the
 * item's id. Nothing else of it is read, and nothing of it is kept or returned.
 */
export function probeAnswered(text: string, source: TeamHoldingsSource): boolean {
  let answer: unknown;
  try {
    answer = JSON.parse(text);
  } catch {
    return false;
  }
  if (typeof answer !== 'object' || answer === null || Array.isArray(answer)) return false;
  const value: unknown = (answer as Record<string, unknown>)[
    source.connection === 'team_tables' ? 'UserId' : 'id'
  ];
  if (typeof value !== 'string') return false;
  return source.connection === 'team_tables' ? GUID.test(value) : value.trim() !== '';
}

/**
 * What the page says of each outcome. Each sentence opens with what the outcome is in the
 * registry's terms (Connected for passed, Not checked for skipped, Not connected for failed), says
 * what was found without a code, an id or an address, and says who can help.
 */
export const HOLDINGS_PROBE_WORDS = {
  connected:
    'Connected: the service answered for your Microsoft sign-in. Reading the rows then shows whether you may read them.',
  signed_out:
    'Not checked: nobody is signed in with Microsoft on this page. Sign in, then check again.',
  sign_in_again:
    'Not checked: Microsoft asks you to sign in again first. Sign in, then check again.',
  sign_in_cancelled:
    'Not connected: the Microsoft sign-in was cancelled or refused. Sign in again; if it is refused again, tell your IT team.',
  consent:
    'Not connected: your organization has not yet agreed that this page may read for you. Your IT team gives that agreement.',
  sign_in_cors:
    'Not connected: your browser was not allowed to finish the Microsoft sign-in for this page. Tell your IT team; signing in again will not help until they fix it.',
  sign_in_failed:
    'Not connected: the Microsoft sign-in did not finish. Sign in again; if this stays, tell your IT team.',
  sign_in:
    'Not connected: the service did not take your Microsoft sign-in, even after a fresh one. Tell your IT team.',
  denied:
    'Not connected: you are signed in, but the service says you may not read here. Your IT team gives that access.',
  not_found:
    "Not connected: the service found nothing where this page is set up to look. Tell the site's administrator.",
  cors: 'Not connected: the service was reached, but your browser did not let this page read its answer. Tell your IT team.',
  unreachable:
    'Not connected: the service could not be reached from this browser. Check your network connection; if this stays, tell your IT team.',
  busy: 'Not connected: the service is busy and asked this page to wait. Check again in a few minutes.',
  timeout:
    'Not connected: the service took too long to answer. Check again; if this stays, tell your IT team.',
  unexpected:
    "Not connected: the service gave an answer this page does not read. Tell the site's administrator.",
} as const satisfies Record<HoldingsProbeOutcome, string>;

/** The word each sentence opens with, by the outcome's record in the registry's terms. */
export const HOLDINGS_PROBE_OPENINGS = {
  passed: 'Connected',
  skipped: 'Not checked',
  failed: 'Not connected',
} as const;

/** What a check found, as the page holds it: the outcome and when, nothing more. */
export interface HoldingsProbe {
  outcome: HoldingsProbeOutcome;
  /** When the check ended, as an ISO 8601 instant from the page's clock. */
  checkedAt: string;
}

/** Whether an outcome passed, in the registry's terms. */
export const holdingsProbePassed = (outcome: HoldingsProbeOutcome): boolean =>
  HOLDINGS_PROBE_RECORDS[outcome].outcome === 'passed';
