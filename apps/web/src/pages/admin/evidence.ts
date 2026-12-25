import {
  CURRENCY_COLUMN,
  EVIDENCE_COLUMNS,
  LISTS,
  auditAskedFor,
  auditEvidence,
  evidenceLines,
  listFilters,
} from '@pb/contracts';
import type { AuditEventRow, ListAddress } from '@pb/contracts';
import { post } from '../../app/mutations.js';
import { BOOK_CURRENCY } from '../../lib/currency-words.js';
import { plural } from '../../lib/format.js';
import { filterWords } from '../../lib/table-file.js';
import type { FilterNames, TableRows } from '../../lib/table-file.js';
import { handOver } from '../../lib/take-away.js';
import { currencyOfFact, whatWasDone } from './audit-words.js';

/*
 * The audit trail as evidence (SEC-11.1; decision 0041, D31): a row for each fact an event keeps,
 * every cell as the trail has it, behind a sheet that says the hash of the rows and how anybody
 * works it out again. The words of the pages stand after the cells the hash is of.
 */

const WORDS = 'What was done';
const LAST = String.fromCharCode('A'.charCodeAt(0) + EVIDENCE_COLUMNS.length - 1);
const { title } = LISTS.audit;

const RECIPE = `Take columns A to ${LAST} of the sheet "${title}", every row under the headings, from the top. Put a tab between the cells of a row and a line feed after each row, all of it as UTF-8 text. The SHA-256 of that text is the one above. The audit trail keeps it with this download, so the file can be held against the trail.`;
const UNNAMED =
  'One that the person who made this file may not open, or that is gone. What was done to it is here all the same, and a reason that was given for it is left out.';

/** What the trail is narrowed by, in words; it opens on what was changed, and says so. */
function narrowed(
  address: ListAddress<'audit'>,
  names: FilterNames<'audit'>,
): (readonly [label: string, words: string])[] {
  const words = filterWords('audit', address, {
    action: whatWasDone,
    opened: () => 'Among them',
    ...names,
  });
  return auditAskedFor(address).show === undefined
    ? words
    : [...words, [LISTS.audit.filters.opened.label, 'Left out'] as const];
}

/** A row for each fact, and once an amount is in another currency than the book's, which one each is in. */
function rowsOf(events: readonly AuditEventRow[]): TableRows {
  const rows = events.flatMap((event) =>
    evidenceLines(event).map((cells, at) => {
      const change = event.changes[at];
      return {
        cells: [...cells, whatWasDone(event.action, event.entity)],
        currency: change === undefined ? null : currencyOfFact(event, change),
      };
    }),
  );
  const isMixed = rows.some(({ currency }) => currency !== null && currency !== BOOK_CURRENCY);
  return {
    columns: [...EVIDENCE_COLUMNS, WORDS, ...(isMixed ? [CURRENCY_COLUMN] : [])].map(
      (heading) => [heading, 'text'] as const,
    ),
    lines: rows.map(({ cells, currency }) =>
      [...cells, ...(isMixed ? [currency] : [])].map((value) => ({ kind: 'text', value })),
    ),
  };
}

/** Takes every event under the filters away, and says so. */
export async function takeEvidence(
  address: ListAddress<'audit'>,
  names: FilterNames<'audit'>,
  reason: string | undefined,
): Promise<string> {
  const { made, events, sha256 } = await post('/api/v1/audit/evidence', auditEvidence, {
    filters: listFilters(LISTS.audit.filters, address),
    ...(reason === undefined ? {} : { reason }),
  });
  const rows = rowsOf(events);
  return handOver(
    {
      title,
      what: `The audit trail as the person who made the file may read it: ${plural(events.length, 'event')}, newest first, with a row for each fact an event keeps.`,
      narrowed: narrowed(address, names),
      rows: rows.lines.length,
      reason,
      more: [
        ['SHA-256 of the rows', sha256],
        ['To check it', RECIPE],
        ['A record without a name', UNNAMED],
      ],
      made,
    },
    rows,
    address.record === undefined ? undefined : names.record?.(address.record),
  );
}
