import { queryOptions } from '@tanstack/react-query';
import { calendarPage } from '@pb/contracts';
import type { CalendarKind } from '@pb/contracts';
import { api } from '../../api/client.js';
import { retryUnlessUnavailable } from '../../lib/unavailable.js';

export interface CalendarAsked {
  /** The first month; the month of today when it is left out. */
  month?: string | undefined;
  months: number;
  /** The reader's own day: near midnight it is not the clock's. */
  on: string;
  /** Only what is of this kind; everything when it is left out. */
  kind?: CalendarKind;
}

/** The days of the months, worked out from the records as they are asked for. */
export function calendarQuery({ month, months, on, kind }: CalendarAsked) {
  const asked = new URLSearchParams({ months: String(months), on });
  if (month !== undefined) asked.set('month', month);
  if (kind !== undefined) asked.set('kind', kind);
  const search = asked.toString();
  return queryOptions({
    queryKey: ['calendar', search],
    queryFn: () => api(`/api/v1/calendar?${search}`, calendarPage),
    retry: retryUnlessUnavailable,
  });
}
