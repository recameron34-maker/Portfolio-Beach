import { isCalendarDate } from '@pb/calc';
import {
  checkHoldings,
  holdingsKeyFields,
  holdingsOfWorkbook,
  holdingsRefused,
  readWorkbookItem,
  workbookItemAddress,
  WORKBOOK_ITEM_MAX_BYTES,
} from '@pb/validation';
import type {
  HoldingsLimits,
  HoldingsReadOutcome,
  TeamHoldingsWorkbookSource,
} from '@pb/validation';
import { TEMPLATE_HEADER_SEPARATOR } from '@pb/contracts';
import { WorkbookError, readLayout, readWorkbook, templateKey } from '@pb/xlsx';
import type { InflateRaw } from '@pb/xlsx';
import { holdingsRequest } from './request.js';
import type { HoldingsRequestDeps } from './request.js';

/*
 * The workbook reader of the Team holdings read (decision 0034, Option A, slice A3x), in the
 * reader's browser: ask Graph for the one item with its download address, refuse an address on
 * any host but the configured one, fetch the bytes from it with no Authorization header, read
 * them with @pb/xlsx to the read limits, check the sheets and the header hash against the
 * template, and only then read a row. Nothing here saves, sends or logs a cell.
 */

export interface WorkbookReadDeps extends HoldingsRequestDeps {
  /** A Graph access token for the signed-in reader (slice A4 supplies it). */
  graphToken: () => Promise<string | null>;
  inflateRaw: InflateRaw;
  /** SHA-256 as lowercase hex, of the platform (SubtleCrypto in a browser), or null where there is none. */
  sha256Hex: ((text: string) => Promise<string>) | null;
  /** The clock, as an ISO 8601 instant. */
  now: () => string;
}

export async function readTeamWorkbook(
  source: TeamHoldingsWorkbookSource,
  asOf: string,
  limits: HoldingsLimits,
  deps: WorkbookReadDeps,
): Promise<HoldingsReadOutcome> {
  // A calendar date, checked before any request (2025-02-30 is none).
  if (!isCalendarDate(asOf)) return holdingsRefused('bad_date');
  const template = source.template;
  if (template === null) return holdingsRefused('no_template');
  if (deps.sha256Hex === null) return holdingsRefused('cannot_check');
  const bearer = await deps.graphToken();
  if (bearer === null) return holdingsRefused('sign_in');

  const itemAnswer = await holdingsRequest(
    workbookItemAddress(source),
    { Authorization: `Bearer ${bearer}`, Accept: 'application/json' },
    WORKBOOK_ITEM_MAX_BYTES,
    limits,
    deps,
  );
  if (!itemAnswer.ok) return holdingsRefused(itemAnswer.reason);
  let itemText: string;
  try {
    itemText = new TextDecoder('utf-8', { fatal: true }).decode(itemAnswer.bytes);
  } catch {
    return holdingsRefused('unreadable');
  }
  const item = readWorkbookItem(itemText, source, limits);
  if (!item.ok) return holdingsRefused(item.reason);

  // The download address is pre-authenticated: it carries no Authorization header.
  const file = await holdingsRequest(
    item.item.downloadAddress,
    {},
    limits.maxWorkbookBytes,
    limits,
    deps,
  );
  if (!file.ok) return holdingsRefused(file.reason);

  const options = {
    inflateRaw: deps.inflateRaw,
    maxCells: limits.workbook.maxCells,
    maxTotalCells: limits.workbook.maxCells,
    maxSheets: limits.workbook.maxSheets,
    maxPartBytes: limits.workbook.maxPartBytes,
  };
  let workbook, layout;
  try {
    workbook = await readWorkbook(file.bytes, options);
    layout = await readLayout(file.bytes, options);
  } catch (error) {
    if (error instanceof WorkbookError) return holdingsRefused('not_a_workbook');
    throw error;
  }
  const sheets = workbook.sheets.map((sheet) => sheet.name);
  if (sheets.length !== template.sheets.length || sheets.some((s, i) => s !== template.sheets[i]))
    return holdingsRefused('sheets_changed');
  const header = templateKey(workbook, template.headerSheet).header;
  if ((await deps.sha256Hex(header.join(TEMPLATE_HEADER_SEPARATOR))) !== template.headerHash)
    return holdingsRefused('header_changed');

  const read = holdingsOfWorkbook(
    {
      sheets: workbook.sheets,
      cells: layout.sheets.map((sheet) => ({ name: sheet.name, cells: sheet.cells })),
      date1904: layout.date1904,
    },
    template,
    source.layout,
  );
  return {
    ok: true,
    read: {
      asOf,
      readAt: deps.now(),
      source: {
        connection: 'team_workbooks',
        name: item.item.name,
        modifiedAt: item.item.modifiedAt,
        bytes: file.bytes.length,
      },
      check: checkHoldings({
        rows: read.rows,
        controlTotals: read.controlTotals,
        asOf,
        keyFields: holdingsKeyFields(source.layout),
      }),
    },
  };
}
