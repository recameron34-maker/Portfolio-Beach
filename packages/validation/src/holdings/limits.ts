import { z } from 'zod';

/*
 * The limits of the Team holdings read (decision 0034, Option A, slice A3), from
 * config/definitions.json (CLAUDE.md rule 9): how many rows a read takes, how large one answer
 * and one workbook may be, how long a request may run and how often a busy service is asked
 * again. The workbook parser's own limits are the ones the operations workbook intake reads
 * (`intake.workbookMax...`), so a workbook is read to one set of limits wherever it is read. A
 * missing or malformed key is a HoldingsLimitsError naming the key, never a default in code.
 */

const count = (max: number) => z.number().int().min(1).max(max);

/** Only the keys the read works to; the rest of the file is ignored here. */
export const holdingsLimitDefinitions = z.object({
  teamHoldings: z.object({
    maxRows: count(1_000_000),
    /** The rows asked for per page: Dataverse gives 5,000 at most. */
    pageSize: count(5000),
    maxPageBytes: count(1_000_000_000),
    maxWorkbookBytes: count(1_000_000_000),
    requestTimeoutSeconds: count(600),
    maxRetries: z.number().int().min(0).max(10),
    maxRetryAfterSeconds: count(600),
  }),
  intake: z.object({
    workbookMaxCells: count(Number.MAX_SAFE_INTEGER),
    workbookMaxSheets: count(Number.MAX_SAFE_INTEGER),
    workbookMaxPartBytes: count(Number.MAX_SAFE_INTEGER),
  }),
});

export interface HoldingsLimits {
  /** The most rows one read of a table takes. A table that holds more for the date is refused whole, never cut short. */
  maxRows: number;
  /** The rows one page of a table's answer is asked to hold. */
  pageSize: number;
  /** The most bytes one page of a table's answer may be. */
  maxPageBytes: number;
  /** The most bytes one workbook may be. */
  maxWorkbookBytes: number;
  /** How long one request may run, its answer's body included, in milliseconds. */
  requestTimeoutMs: number;
  /** How many times a request the service was too busy for is sent again. */
  maxRetries: number;
  /** The longest wait a busy service may ask for before the read gives up, in milliseconds. */
  maxRetryAfterMs: number;
  /** The read limits the workbook parser works to. */
  workbook: { maxCells: number; maxSheets: number; maxPartBytes: number };
}

/** A definitions key the read needs is missing or unusable; `key` names it, dotted. */
export class HoldingsLimitsError extends Error {
  constructor(public readonly key: string) {
    super(`config/definitions.json is missing a usable ${key}`);
    this.name = 'HoldingsLimitsError';
  }
}

/** The limits of the read from the parsed definitions file, or a HoldingsLimitsError naming the first bad key. */
export function holdingsLimitsFrom(definitions: unknown): HoldingsLimits {
  const parsed = holdingsLimitDefinitions.safeParse(definitions);
  if (!parsed.success) {
    const path = parsed.error.issues[0]?.path.map(String) ?? [];
    throw new HoldingsLimitsError(path.length === 0 ? 'teamHoldings' : path.join('.'));
  }
  const { teamHoldings, intake } = parsed.data;
  return {
    maxRows: teamHoldings.maxRows,
    pageSize: teamHoldings.pageSize,
    maxPageBytes: teamHoldings.maxPageBytes,
    maxWorkbookBytes: teamHoldings.maxWorkbookBytes,
    requestTimeoutMs: teamHoldings.requestTimeoutSeconds * 1000,
    maxRetries: teamHoldings.maxRetries,
    maxRetryAfterMs: teamHoldings.maxRetryAfterSeconds * 1000,
    workbook: {
      maxCells: intake.workbookMaxCells,
      maxSheets: intake.workbookMaxSheets,
      maxPartBytes: intake.workbookMaxPartBytes,
    },
  };
}
