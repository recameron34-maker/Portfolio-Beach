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

export interface TableReadDeps extends HoldingsRequestDeps {
  /** A Dataverse access token for the signed-in reader (slice A4 supplies it). */
  dataverseToken: () => Promise<string | null>;
  now: () => string;
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;

export async function readTeamTable(
  source: TeamHoldingsTableSource,
  asOf: string,
  limits: HoldingsLimits,
  deps: TableReadDeps,
): Promise<HoldingsReadOutcome> {
  if (!DATE.test(asOf) || Number.isNaN(Date.parse(`${asOf}T00:00:00Z`)))
    return holdingsRefused('bad_date');
  const bearer = await deps.dataverseToken();
  if (bearer === null) return holdingsRefused('sign_in');
  const headers = { ...tableHeaders(limits.pageSize), Authorization: `Bearer ${bearer}` };

  const records: HoldingsRecord[] = [];
  const seen = new Set<string>();
  let address: string | null = tableQueryAddress(source, asOf);
  let pages = 0;
  while (address !== null) {
    // A next page's address seen before would loop for ever.
    if (seen.has(address)) return holdingsRefused('unexpected');
    seen.add(address);
    const answer = await holdingsRequest(address, headers, limits.maxPageBytes, limits, deps);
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
