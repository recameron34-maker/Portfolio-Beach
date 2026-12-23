import type { AuditEventRow, AuditPage } from '@pb/contracts';
import type { AuditPart } from '../../app/queries.js';
import { formatDate, plural } from '../../lib/format.js';

/** What the address of the trail says of the page of it that is open: the event it is before, or after. */
export const TRAIL_PLACE = ['older', 'newer'] as const;

const KEY = /^[\w-]{1,512}$/;
const keyOf = (value: unknown): string | undefined =>
  typeof value === 'string' && KEY.test(value) ? value : undefined;

/** The page of the trail an address opens; one that says nothing it can mean opens on the latest. */
export function placeInTrail({
  older,
  newer,
}: Readonly<Record<string, unknown>>): Pick<AuditPart, 'cursor' | 'newer'> {
  const [before, after] = [keyOf(older), keyOf(newer)];
  return before !== undefined ? { cursor: before } : after !== undefined ? { newer: after } : {};
}

/** What the record is called whose events are asked for: each of them says it, to a reader who may open it. */
export const recordNamed = (page: AuditPage | undefined, id: string): string | undefined =>
  page?.items.find((event) => event.entityId === id)?.record?.name;

const dayOf = ({ at }: AuditEventRow): string => formatDate(at.slice(0, 10));

/** "12 events", or which of them are on the page while there are others. */
export function eventCount({ items, nextCursor, previousCursor }: AuditPage): string {
  const count = plural(items.length, 'event');
  const [latest, oldest] = [items[0], items.at(-1)];
  if (previousCursor !== null && latest !== undefined && oldest !== undefined) {
    const [from, to] = [dayOf(oldest), dayOf(latest)];
    return `${count}, ${from === to ? from : `${from} to ${to}`}`;
  }
  return nextCursor === null ? count : `latest ${count}; older events exist`;
}
