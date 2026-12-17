import { isCalendarDate } from '@pb/calc';
import {
  checkHoldings,
  holdingsKeyFields,
  holdingsRefused,
  holdingsRowsOf,
  readTablePage,
  tableErrorReason,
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
import type { HoldingsRequestDeps, HoldingsStatusReadings } from './request.js';

/*
 * The table reader of the Team holdings read (decision 0034, Option A, slice A3), in the
 * reader's browser: one query to the Web API, then every `@odata.nextLink` unchanged with the
 * same page size, until there is none. A read is whole or refused: past the row ceiling it is
 * refused, never cut short. A table holds no total of its own, so the read ties to none.
 * Nothing here saves, sends or logs a cell.
 */

/**
 * A 400 from the Web API is read from its answer: Microsoft's page on the Web API's client errors
 * gives a 400 with the code 0x0, "Could not find a property named ...", for a query that names a
 * column the table lacks (read for slice A6), and that answer alone is a changed column; any
 * other 400 is unexpected (tableErrorReason, @pb/validation).
 */
const TABLE_READINGS: HoldingsStatusReadings = { 400: tableErrorReason };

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
      TABLE_READINGS,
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
