import {
  EVIDENCE_COLUMNS,
  LISTS,
  auditAskedFor,
  auditEvidence,
  evidenceLines,
  listFilters,
} from '@pb/contracts';
import type { ListAddress } from '@pb/contracts';
import { post } from '../../app/mutations.js';
import { plural } from '../../lib/format.js';
import { filterWords } from '../../lib/table-file.js';
import type { FilterNames } from '../../lib/table-file.js';
import { handOver } from '../../lib/take-away.js';
import { whatWasDone } from './audit-words.js';

/*
 * The audit trail as evidence (SEC-11.1; decision 0041, D31): a row for each fact an event keeps,
 * every cell as the trail has it, behind a sheet that says the hash of the rows and how anybody
 * works it out again. The words of the pages stand after the cells the hash is of.
 */

const WORDS = 'What was done';
const COLUMNS = [...EVIDENCE_COLUMNS, WORDS].map((heading) => [heading, 'text'] as const);
const LAST = String.fromCharCode('A'.charCodeAt(0) + EVIDENCE_COLUMNS.length - 1);
const { title } = LISTS.audit;

const RECIPE = `Take columns A to ${LAST} of the sheet "${title}", every row under the headings, from the top. Put a tab between the cells of a row and a line feed after each row, all of it as UTF-8 text. The SHA-256 of that text is the one above. The audit trail keeps it with this download, so the file can be held against the trail.`;
const UNNAMED =
  'One that the person who made this file may not open, or that is gone. What was done to it is here all the same, and a reason that was given for it is left out.';
const FUND_SIZES = 'In the currency of the fund, which can be another than the one above.';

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
  const lines = events.flatMap((event) =>
    evidenceLines(event).map((cells) =>
      [...cells, whatWasDone(event.action, event.entity)].map((value) => ({
        kind: 'text' as const,
        value,
      })),
    ),
  );
  return handOver(
    {
      title,
      what: `The audit trail as the person who made the file may read it: ${plural(events.length, 'event')}, newest first, with a row for each fact an event keeps.`,
      narrowed: narrowed(address, names),
      rows: lines.length,
      reason,
      more: [
        ['SHA-256 of the rows', sha256],
        ['To check it', RECIPE],
        ['A record without a name', UNNAMED],
        ['The sizes of a fund', FUND_SIZES],
      ],
      made,
    },
    { columns: COLUMNS, lines },
    address.record === undefined ? undefined : names.record?.(address.record),
  );
}
