import { isCalendarDate } from '@pb/calc';
import {
  checkHoldings,
  holdingsKeyFields,
  holdingsRefused,
  holdingsRowsOf,
  readTablePage,
  tableHeaders,
  tableQueryAddress,
} from '@pb/validation';
import type {
  HoldingsLimits,
  HoldingsReadOutcome,
  HoldingsRecord,
  TeamHoldingsTableSource,
} from '@pb/validation';
import { holdingsRequest } from './request.js';
import type { HoldingsRequestDeps } from './request.js';

/*
 * The table reader of the Team holdings read (decision 0034, Option A, slice A3), in the
 * reader's browser: one query to the Web API, then every `@odata.nextLink` unchanged with the
 * same page size, until there is none. A read is whole or refused: past the row ceiling it is
 * refused, never cut short. A table holds no total of its own, so the read ties to none.
 * Nothing here saves, sends or logs a cell.
 */

/**
 * A 400 from the Web API is a column the table no longer has, or no longer holds as the query
 * reads it: Microsoft's page on the Web API's client errors gives a 400, "Could not find a
 * property named ...", for a query that names a column the table lacks (read for slice A6), and
 * the query names nothing but the layout's columns and one date.
 */
const TABLE_REFUSALS = { 400: 'changed_columns' } as const;

export interface TableReadDeps extends HoldingsRequestDeps {
  /** A Dataverse access token for the signed-in reader (slice A4 supplies it). */
  dataverseToken: () => Promise<string | null>;
  now: () => string;
}

export async function readTeamTable(
  source: TeamHoldingsTableSource,
  asOf: string,
  limits: HoldingsLimits,
  deps: TableReadDeps,
): Promise<HoldingsReadOutcome> {
  // A calendar date, checked before any request (2025-02-30 is none).
  if (!isCalendarDate(asOf)) return holdingsRefused('bad_date');
  const bearer = await deps.dataverseToken();
  if (bearer === null) return holdingsRefused('sign_in');
  const headers = { ...tableHeaders(limits.pageSize), Authorization: `Bearer ${bearer}` };

  const records: HoldingsRecord[] = [];
  const seen = new Set<string>();
  let address: string | null = tableQueryAddress(source, asOf);
  let pages = 0;
  // A whole read needs no more pages than the ceiling's rows fill, and one more to end on: a
  // service that keeps sending pages past that (empty ones included) is refused, never followed.
  const maxPages = Math.ceil(limits.maxRows / limits.pageSize) + 1;
  while (address !== null) {
    if (pages >= maxPages) return holdingsRefused('over_ceiling');
    // A next page's address seen before would loop for ever.
    if (seen.has(address)) return holdingsRefused('unexpected');
    seen.add(address);
    const answer = await holdingsRequest(
      address,
      headers,
      limits.maxPageBytes,
      limits,
      deps,
      TABLE_REFUSALS,
    );
    if (!answer.ok) return holdingsRefused(answer.reason);
    let text: string;
    try {
      text = new TextDecoder('utf-8', { fatal: true }).decode(answer.bytes);
    } catch {
      return holdingsRefused('unreadable');
    }
    const page = readTablePage(text, source);
    if (!page.ok) return holdingsRefused(page.reason);
    pages += 1;
    if (page.page.count !== null && page.page.count > limits.maxRows)
      return holdingsRefused('over_ceiling');
    records.push(...page.page.records);
    if (records.length > limits.maxRows) return holdingsRefused('over_ceiling');
    address = page.page.next;
  }

  return {
    ok: true,
    read: {
      asOf,
      readAt: deps.now(),
      source: { connection: 'team_tables', pages },
      check: checkHoldings({
        rows: holdingsRowsOf(records, source.layout),
        controlTotals: null,
        asOf,
        keyFields: holdingsKeyFields(source.layout),
      }),
    },
  };
}
