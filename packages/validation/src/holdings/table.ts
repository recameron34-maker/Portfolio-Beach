import { plainDecimalOf } from './cells.js';
import { holdingsColumns } from './config.js';
import type { TeamHoldingsTableSource } from './config.js';
import { ExactJsonError, ExactNumber, parseExactJson } from './json.js';
import type { HoldingsRefusalReason } from './read.js';
import type { HoldingsRecord } from './rows.js';

/*
 * The table reader's pure half (decision 0034, Option A, slice A3): the one query the page sends
 * to a Dataverse table through the Web API, and how one page of its answer is read. The fetching
 * is in apps/web; nothing here contacts anything.
 *
 * Microsoft's pages (read 2026-12-16, listed in the decision record): the address is
 * [organization]/api/data/v9.2/[entity set]; $select, $filter, $orderby and $count are supported
 * and $skip is not; a page holds 5,000 rows at most, asked for with `Prefer: odata.maxpagesize`;
 * `@odata.nextLink` is followed unchanged, with the same page size, until it is absent; $top is
 * not used while paging; the order must be deterministic, so the key columns order the rows.
 */

/** The Web API version the read addresses. */
export const DATAVERSE_API = 'api/data/v9.2';

/** The headers every request of the table read sends (beside the bearer token). */
export function tableHeaders(pageSize: number): Record<string, string> {
  return {
    Accept: 'application/json',
    'OData-MaxVersion': '4.0',
    'OData-Version': '4.0',
    Prefer: `odata.maxpagesize=${pageSize}`,
  };
}

/** The start every address of the table read has: the organization, the API and the entity set. */
export function tableBase(
  source: Pick<TeamHoldingsTableSource, 'organization' | 'entitySet'>,
): string {
  return `${source.organization}/${DATAVERSE_API}/${source.entitySet}`;
}

/**
 * The first page's address: the layout's columns selected, the rows of the one date filtered,
 * ordered by the key columns so paging is deterministic, and the count asked for. The names are
 * held by the contract to an alphabet that needs no escaping; the date is checked by the caller.
 */
export function tableQueryAddress(
  source: Pick<TeamHoldingsTableSource, 'organization' | 'entitySet' | 'layout'>,
  asOf: string,
): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(asOf)) throw new Error('The date read is not a date');
  const columns = source.layout.export.columns.map((column) => column.name);
  const dateColumn = holdingsColumns(source.layout).periodEnd;
  const order = source.layout.import.keyColumns.map((name) => `${name} asc`).join(',');
  const query = [
    `$select=${columns.join(',')}`,
    `$filter=${encodeURIComponent(`${dateColumn} eq ${asOf}`)}`,
    `$orderby=${encodeURIComponent(order)}`,
    '$count=true',
  ].join('&');
  return `${tableBase(source)}?${query}`;
}

/** One page of a table's answer: its records by column name, the next page's address, and the count. */
export interface TablePage {
  records: HoldingsRecord[];
  /** The next page's address, unchanged, or null on the last page. */
  next: string | null;
  /** `@odata.count` when the answer gives it (the first page): Dataverse counts to 5,000 at most. */
  count: number | null;
}

export type TablePageRead =
  { ok: true; page: TablePage } | { ok: false; reason: HoldingsRefusalReason };

/** A cell of a record as text: a string as it is, a number made plain exactly, null as blank. */
function cellOf(value: unknown): string | null | undefined {
  if (value === null) return null;
  if (typeof value === 'string') return value;
  if (value instanceof ExactNumber) return plainDecimalOf(value.text) ?? undefined;
  return undefined;
}

/**
 * Reads one page. Refuses text that is not an object with a `value` list of objects
 * ("unreadable"), a record without one of the layout's columns ("changed_columns": the table
 * was changed under the page), a cell that is not text, a number or null ("unreadable"), and a
 * next page's address that does not start with this table's own address ("wrong_address").
 * Annotations (keys with an @) and columns the layout does not list are left out.
 */
export function readTablePage(
  text: string,
  source: Pick<TeamHoldingsTableSource, 'organization' | 'entitySet' | 'layout'>,
): TablePageRead {
  let answer;
  try {
    answer = parseExactJson(text);
  } catch (error) {
    if (error instanceof ExactJsonError) return { ok: false, reason: 'unreadable' };
    throw error;
  }
  if (!(answer instanceof Map)) return { ok: false, reason: 'unreadable' };
  const value = answer.get('value');
  if (!Array.isArray(value)) return { ok: false, reason: 'unreadable' };
  const names = source.layout.export.columns.map((column) => column.name);
  const records: HoldingsRecord[] = [];
  for (const entry of value) {
    if (!(entry instanceof Map)) return { ok: false, reason: 'unreadable' };
    const record = new Map<string, string | null>();
    for (const name of names) {
      if (!entry.has(name)) return { ok: false, reason: 'changed_columns' };
      const cell = cellOf(entry.get(name));
      if (cell === undefined) return { ok: false, reason: 'unreadable' };
      record.set(name, cell);
    }
    records.push(record);
  }
  const nextLink = answer.get('@odata.nextLink');
  let next: string | null = null;
  if (nextLink !== undefined && nextLink !== null) {
    if (typeof nextLink !== 'string') return { ok: false, reason: 'unreadable' };
    const base = `${tableBase(source)}?`;
    if (
      nextLink.slice(0, base.length).toLowerCase() !== base.toLowerCase() ||
      nextLink.length > 32_768 ||
      !/^[\x21-\x7e]+$/.test(nextLink)
    )
      return { ok: false, reason: 'wrong_address' };
    next = nextLink;
  }
  const counted = answer.get('@odata.count');
  let count: number | null = null;
  if (counted instanceof ExactNumber && /^\d{1,9}$/.test(counted.text))
    count = Number(counted.text);
  else if (counted !== undefined) return { ok: false, reason: 'unreadable' };
  return { ok: true, page: { records, next, count } };
}

/** How Microsoft's message for a query naming a column the table lacks begins. */
const MISSING_PROPERTY = "Could not find a property named '";

/**
 * The reason a 400 from the Web API refuses the read for (slice A6, narrowed after review).
 * Microsoft's page on the Web API's client errors gives a 400 with the code `0x0` and the message
 * "Could not find a property named '...' on type '...'" for a query that names a column the table
 * lacks: that answer alone is a changed column. Any other 400 (a query or a next page the service
 * does not take, for one) is unexpected, since the page cannot tell what it is. The message only
 * chooses the reason: it is not kept, shown or logged.
 */
export function tableErrorReason(text: string): 'changed_columns' | 'unexpected' {
  let answer;
  try {
    answer = parseExactJson(text);
  } catch (error) {
    if (error instanceof ExactJsonError) return 'unexpected';
    throw error;
  }
  const error = answer instanceof Map ? answer.get('error') : undefined;
  if (!(error instanceof Map)) return 'unexpected';
  const message = error.get('message');
  return error.get('code') === '0x0' &&
    typeof message === 'string' &&
    message.startsWith(MISSING_PROPERTY)
    ? 'changed_columns'
    : 'unexpected';
}
