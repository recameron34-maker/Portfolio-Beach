import { useState } from 'react';
import { keepPreviousData, useInfiniteQuery } from '@tanstack/react-query';
import { auditQuery } from '../../app/queries.js';
import { plural } from '../../lib/format.js';

/** The events of the whole book, or of one record, and whether what was only opened is among them. */
export function useAuditTrail(entityId?: string, enabled = true) {
  const [opened, setOpened] = useState(false);
  const trail = useInfiniteQuery({
    ...auditQuery({ entityId, show: opened ? undefined : 'changes' }),
    enabled,
    placeholderData: keepPreviousData,
  });
  return { trail, items: trail.data?.pages.flatMap((page) => page.items), opened, setOpened };
}
export type Trail = ReturnType<typeof useAuditTrail>;

/** "12 events", or how many are on the page while older ones are not. */
export function eventCount({ items, trail }: Trail): string | undefined {
  if (items === undefined) return undefined;
  return trail.hasNextPage
    ? `latest ${plural(items.length, 'event')}; older events exist`
    : plural(items.length, 'event');
}
