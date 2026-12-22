import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import type { Principal } from '@pb/adapters';
import { LISTS, REASON_NEEDED, filtersOf, mayCall } from '@pb/contracts';
import type { ExportRecord, ListDefinition, ListName, exportCommand } from '@pb/contracts';
import type { z } from 'zod';
import { recordsOf } from '../audit/records.js';
import { bookSettingsOf } from '../book/settings.js';
import type { BookDefinitions } from '../book/settings.js';
import { configInteger, configString } from '../common/definitions.js';
import { ProblemError } from '../common/problem.js';
import { DEFINITIONS, LOGGER } from '../common/tokens.js';
import type { Logger } from '../common/logging.js';
import { DbService } from '../db/db.service.js';

type ExportInput = z.output<typeof exportCommand>;

const AT_FORMAT = 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"';

/**
 * The filters as the trail keeps them: an id or a code as it is, and of words that were typed only
 * that there were some, since they may name a company or a client (docs/17).
 */
function filtersKept(list: ListName, filters: ExportInput['filters']): Record<string, string> {
  const known = filtersOf(list);
  return Object.fromEntries(
    Object.entries(filters).map(([key, value]) => [
      key,
      known[key]?.kind === 'words' ? 'words typed' : value,
    ]),
  );
}

@Injectable()
export class ExportsService {
  constructor(
    private readonly db: DbService,
    @Inject(DEFINITIONS) private readonly definitions: BookDefinitions & { exports?: unknown },
    @Inject(LOGGER) private readonly logger: Logger,
  ) {}

  /**
   * One event for a list that is taken away (SEC-5.5, SEC-11.1): the list, the filters and the
   * number of rows. The rows are the page's own, given to this person under their own access; here
   * it is settled that they may read that list and that record, and that a large file has a reason.
   */
  async record(principal: Principal, requestId: string, input: ExportInput): Promise<ExportRecord> {
    const { list, record, rows, reason } = input;
    const { title, route, of = 'list' }: ListDefinition = LISTS[list];
    if (!mayCall(principal.roles, 'GET', route))
      throw new ProblemError(403, 'forbidden', `${title}: your role does not read this list.`);
    const settings = (this.definitions.exports ?? {}) as Record<string, unknown>;
    const above = configInteger(settings.reasonAboveRows, 'exports.reasonAboveRows');
    const bulk = rows > above;
    if (bulk && reason === undefined)
      throw new ProblemError(
        422,
        REASON_NEEDED,
        `This file has ${rows.toLocaleString('en-US')} rows. Above ${above.toLocaleString('en-US')}, say what it is for: the audit trail keeps the reason.`,
      );
    const at = await this.db.run(principal, requestId, async (tx, audit) => {
      if (record !== undefined && !(await recordsOf(tx, [record])).has(record))
        throw new ProblemError(404, 'not-found', 'There is no such record.');
      await audit({
        action: 'list.export',
        entity: of,
        ...(record === undefined ? {} : { entityId: record }),
        ...(reason === undefined ? {} : { reason }),
        details: { list, filters: filtersKept(list, input.filters), rows, bulk },
      });
      // One transaction has one time, so this is the time the event has.
      const now = await tx.execute<{ at: string }>(
        sql`select to_char(now() at time zone 'UTC', ${AT_FORMAT}) as at`,
      );
      return now.rows[0]?.at ?? '';
    });
    // What an alert rule for bulk exports listens for (SEC-11.3); never what the rows say (SEC-11.4).
    if (bulk) this.logger.warn({ list, rows, request_id: requestId }, 'bulk export');
    return {
      at,
      by: principal.displayName,
      currency: bookSettingsOf(this.definitions).currency,
      classification: configString(settings.classification, 'exports.classification'),
    };
  }
}
