import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import type { AdapterSet, Principal } from '@pb/adapters';
import { EVERYTHING, LISTS, REASON_NEEDED, mayCall } from '@pb/contracts';
import type {
  Everything,
  ExportRecord,
  ListDefinition,
  ListName,
  everythingCommand,
  exportCommand,
} from '@pb/contracts';
import type { z } from 'zod';
import type { Tx } from '@pb/db';
import { BOOK_KIND_ORDER } from '@pb/validation';
import { isNamed, isOnRecord } from '../audit/records.js';
import { loadLists, readsKind } from '../book/record.js';
import { countRecords } from '../book/records.js';
import { bookSettingsOf } from '../book/settings.js';
import type { BookDefinitions } from '../book/settings.js';
import { configInteger, configString } from '../common/definitions.js';
import { ProblemError } from '../common/problem.js';
import { ADAPTERS, DEFINITIONS, LOGGER } from '../common/tokens.js';
import type { Logger } from '../common/logging.js';
import { walledNameIn } from '../common/walled-names.js';
import { DbService } from '../db/db.service.js';
import type { AuditWriter } from '../db/db.service.js';
import { loadCommitments } from '../portfolio/commitments.js';
import { loadInvestmentsWithMetrics } from '../portfolio/loaders.js';
import { inBookCurrency } from '../portfolio/money.js';
import type { CurrencyDefinitions } from '../portfolio/money.js';
import { EVERYTHING_VERSION, RECORDS_ROUTE, SHEETS, loadTerms } from './everything.js';
import type { Read } from './everything.js';

type ExportInput = z.output<typeof exportCommand>;
/** A file, and what its event keeps beside the list, the filters and the number of rows. */
export interface FileTaken extends Omit<ExportInput, 'list'> {
  list: ListName | typeof EVERYTHING.list;
  also?: Readonly<Record<string, unknown>>;
}

const AT_FORMAT = 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"';

/**
 * The filters as the trail keeps them: an id or a code as it is, and of words that were typed only
 * that there were some, since they may name a company or a client (docs/17).
 */
function filtersKept(
  { filters: known = {} }: Pick<ListDefinition, 'filters'>,
  filters: ExportInput['filters'],
): Record<string, string> {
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
    @Inject(DEFINITIONS)
    private readonly definitions: BookDefinitions & CurrencyDefinitions & { exports?: unknown },
    @Inject(LOGGER) private readonly logger: Logger,
    @Inject(ADAPTERS) private readonly adapters: AdapterSet,
  ) {}

  /**
   * One event for a list that is taken away (SEC-5.5, SEC-11.1): the list, the filters and the
   * number of rows. The rows are the page's own, given to this person under their own access; here
   * it is settled that they may read that list and that record, which is of the kind the list
   * belongs to, and that a large file has a reason.
   */
  async record(principal: Principal, requestId: string, input: ExportInput): Promise<ExportRecord> {
    const { title, route, of }: ListDefinition = LISTS[input.list];
    const kind = BOOK_KIND_ORDER.find((known) => known === input.filters.kind);
    if (
      !mayCall(principal.roles, 'GET', route) ||
      (route === RECORDS_ROUTE && kind !== undefined && !readsKind(kind, principal.roles))
    )
      throw new ProblemError(403, 'forbidden', `${title}: your role does not read this list.`);
    return this.db.run(principal, requestId, async (tx, audit) => {
      const { record } = input;
      if (record !== undefined && of !== undefined)
        if (!isNamed(of) || !(await isOnRecord(tx, of, record)))
          throw new ProblemError(404, 'not-found', 'There is no such record.');
      return this.keep(tx, audit, principal, requestId, input);
    });
  }

  /**
   * "Everything, for your own models" (everything.ts): every sheet as the person who asks may read
   * it, out of one snapshot, so that no two sheets tell of two states of the book. The trail keeps
   * how many rows of each were taken, and never what they say.
   */
  async everything(
    principal: Principal,
    requestId: string,
    { asOf: asked, format, reason }: z.output<typeof everythingCommand>,
  ): Promise<Everything> {
    const today = this.adapters.clock.today();
    const asOf = asked ?? today;
    const inBook = inBookCurrency(this.definitions);
    const reads = (route: string): boolean => mayCall(principal.roles, 'GET', route);
    return this.db.run(
      principal,
      requestId,
      async (tx, audit) => {
        // What is on record alone may be large: then the reason is asked for before the work.
        const { kinds } = reads(RECORDS_ROUTE) ? await countRecords(tx) : { kinds: [] };
        const onRecord = kinds.reduce((sum, { count }) => sum + count, 0);
        this.isBulk(onRecord, reason, 'at least ');
        const read: Read = {
          tx,
          asOf,
          today,
          zone: this.adapters.clock.zone,
          toleranceDays: bookSettingsOf(this.definitions).quarterTolerance,
          lists: await loadLists(tx),
          terms: await loadTerms(tx),
          inBook,
          positions: await loadInvestmentsWithMetrics(tx, asOf, inBook),
          commitments: await loadCommitments(tx, asOf, inBook),
        };
        const sheets: Everything['sheets'] = [];
        for (const { route, kind, lines, ...sheet } of SHEETS) {
          const isRead = reads(route) && (kind === undefined || readsKind(kind, principal.roles));
          sheets.push({ ...sheet, isRead, lines: isRead ? await lines(read) : [] });
        }
        const made = await this.keep(tx, audit, principal, requestId, {
          list: EVERYTHING.list,
          filters: {},
          rows: sheets.reduce((sum, { lines }) => sum + lines.length, 0),
          reason,
          also: {
            asOf,
            format,
            sheets: Object.fromEntries(sheets.map(({ name, lines }) => [name, lines.length])),
          },
        });
        return { made, asOf, version: EVERYTHING_VERSION, sheets };
      },
      { isolationLevel: 'repeatable read' },
    );
  }

  /** Whether a file is a large one, by the size in config; one without a reason is refused. */
  private isBulk(rows: number, reason: string | undefined, atLeast = ''): boolean {
    const settings = (this.definitions.exports ?? {}) as Record<string, unknown>;
    const above = configInteger(settings.reasonAboveRows, 'exports.reasonAboveRows');
    if (rows > above && reason === undefined)
      throw new ProblemError(
        422,
        REASON_NEEDED,
        `This file has ${atLeast}${rows.toLocaleString('en-US')} rows. Above ${above.toLocaleString('en-US')}, say what it is for: the audit trail keeps the reason.`,
      );
    return rows > above;
  }

  /**
   * Keeps the one event of a file in the transaction that settled what is in it, and says what the
   * first sheet must. A large file without a reason is refused, and nothing is kept of it.
   */
  async keep(
    tx: Tx,
    audit: AuditWriter,
    principal: Principal,
    requestId: string,
    file: FileTaken,
  ): Promise<ExportRecord> {
    const { list, record, rows, reason, also } = file;
    const known: Partial<ListDefinition> = list === EVERYTHING.list ? {} : LISTS[list];
    const { of = 'list' } = known;
    const bulk = this.isBulk(rows, reason);
    const about =
      record !== undefined && isNamed(of) ? { entity: of, entityId: record } : undefined;
    // Of a file about one record the trail tells the reason only with the record's name; of any
    // other it is told as it was typed, to everyone who reads the trail (SEC-5.3).
    const named =
      reason === undefined || about !== undefined ? undefined : await walledNameIn(tx, [reason]);
    if (named !== undefined)
      throw new ProblemError(
        422,
        REASON_NEEDED,
        `This reason names ${named}, which is behind a wall, and everyone who reads the audit trail would read it. Say what the file is for in other words.`,
      );
    await audit({
      action: 'list.export',
      ...(about ?? { entity: 'list' }),
      ...(reason === undefined ? {} : { reason }),
      details: { list, filters: filtersKept(known, file.filters), rows, bulk, ...also },
    });
    // One transaction has one time, so this is the time the event has.
    const now = await tx.execute<{ at: string }>(
      sql`select to_char(now() at time zone 'UTC', ${AT_FORMAT}) as at`,
    );
    // What an alert rule for bulk exports listens for (SEC-11.3); never what the rows say (SEC-11.4).
    if (bulk) this.logger.warn({ list, rows, request_id: requestId }, 'bulk export');
    const settings = (this.definitions.exports ?? {}) as Record<string, unknown>;
    return {
      at: now.rows[0]?.at ?? '',
      by: principal.displayName,
      currency: bookSettingsOf(this.definitions).currency,
      classification: configString(settings.classification, 'exports.classification'),
    };
  }
}
