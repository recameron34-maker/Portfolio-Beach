import { z } from 'zod';
import { checkFilters, exportRecord, filtersTaken, reasonGiven } from './exports.js';
import type { ListAddress } from './lists.js';
import { actorId, auditEventRow } from './schemas.js';
import type { AuditEventRow, AuditFilters } from './schemas.js';

/*
 * The audit trail as evidence (SEC-11.1; decision 0041, D31): what its page asks for, and the file
 * it is taken away in. The API reads the events and works the hash out over the lines below, and
 * keeps it on the trail; the page writes the same lines as they are, so whoever holds the file can
 * work it out again and compare.
 */

/** What the address of the page asks the trail for: it opens on what was changed. */
export const auditAskedFor = ({
  person,
  action,
  record,
  q,
  from,
  to,
  opened,
}: ListAddress<'audit'>): AuditFilters => ({
  ...(person === undefined ? {} : { actorId: person }),
  ...(action === undefined ? {} : { action }),
  ...(record === undefined ? {} : { entityId: record }),
  ...(q === undefined ? {} : { q }),
  ...(from === undefined ? {} : { from }),
  ...(to === undefined ? {} : { to }),
  // An action that was asked for by name is shown, even when it only opened something.
  ...(opened === 'yes' || action !== undefined ? {} : { show: 'changes' as const }),
});

/** Who is on the trail and what was done, for the choices over it. */
export const auditChoices = z.object({
  people: z.array(z.object({ id: actorId, name: z.string() })),
  actions: z.array(z.string()),
});
export type AuditChoices = z.infer<typeof auditChoices>;

/** The most events of one file; the dates are narrowed for more. */
export const MOST_EVENTS = 50_000;

export const auditEvidenceCommand = z
  .strictObject({
    /** The filters of the page, by the names its address has for them. */
    filters: filtersTaken,
    reason: reasonGiven,
  })
  .superRefine(({ filters }, ctx) => {
    checkFilters('audit', filters, ctx);
  });
export type AuditEvidenceCommand = z.input<typeof auditEvidenceCommand>;

export const auditEvidence = z.object({
  made: exportRecord,
  /** Every event under the filters, newest first, as the person who asks may read it. */
  events: z.array(auditEventRow),
  /** Over evidenceText of the lines of every event, in hex. */
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
});
export type AuditEvidence = z.infer<typeof auditEvidence>;

export const EVIDENCE_COLUMNS = [
  'Event',
  'Time (UTC)',
  'Who',
  'Action',
  'Kind of record',
  'Record',
  'Record date',
  'Record id',
  'Fact',
  'Before',
  'After',
  'Reason',
  'Request',
] as const;

/** One line of the file, without the signs that part cells and rows, nor any a workbook cannot hold. */
const line = (...cells: (string | null)[]): string[] =>
  cells.map((cell) => (cell ?? '').replaceAll(/\p{Cc}+/gu, ' '));

/** The lines of an event: one for each fact it keeps, or one when it keeps none. */
export function evidenceLines(event: AuditEventRow): string[][] {
  const { id, at, actorName, actorType, action, entity, record, entityId, reason, requestId } =
    event;
  const facts: (readonly [string, string | null, string | null])[] = [
    ...event.changes.map(
      ({ field, on, before, after }) =>
        [on === undefined ? field : `${field} on ${on}`, before, after] as const,
    ),
    ...(event.taken === null
      ? []
      : [
          ['list', null, event.taken.list] as const,
          ['rows', null, String(event.taken.rows)] as const,
          ...(event.taken.sha256 === null ? [] : [['sha256', null, event.taken.sha256] as const]),
        ]),
  ];
  return (facts.length === 0 ? [['', null, null] as const] : facts).map(([fact, before, after]) =>
    line(
      id,
      at,
      actorName ?? actorType,
      action,
      entity,
      record?.name ?? null,
      record?.date ?? null,
      entityId,
      fact,
      before,
      after,
      reason,
      requestId,
    ),
  );
}

/** What the hash is worked out over: the cells of a line parted by a tab, each line ended by a line feed. */
export const evidenceText = (lines: readonly (readonly string[])[]): string =>
  lines.map((cells) => `${cells.join('\t')}\n`).join('');
