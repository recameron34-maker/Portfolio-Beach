import type { CalendarEntry, CalendarPage } from '@pb/contracts';
import { POSITION, TODAY } from '../work/fixtures.js';

/** A capital call of the made-up position, unless it is told to be something else. */
export function calendarEntry({
  facts,
  ...entry
}: Partial<Omit<CalendarEntry, 'facts'>> & {
  facts?: Partial<CalendarEntry['facts']>;
} = {}): CalendarEntry {
  const what = entry.what ?? 'notice_due';
  const id = entry.id === undefined ? '0197a000-0000-7000-8000-0000000000a1' : entry.id;
  return {
    key: `${what}:${id ?? 'none'}`,
    kind: 'notice',
    what,
    on: '2025-07-05',
    until: null,
    startsAt: null,
    endsAt: null,
    place: null,
    people: [],
    wholeTeam: false,
    id,
    about: POSITION,
    outside: 'Trial Cedar Holdings',
    done: false,
    ...entry,
    facts: {
      text: null,
      code: null,
      periodEnd: null,
      amount: null,
      currency: null,
      open: null,
      all: null,
      ...(facts ??
        (what === 'notice_due'
          ? { code: 'notice_type.capital_call', amount: '2500000.00', currency: 'USD' }
          : {})),
    },
  };
}

/** The answer of the API for July 2025, unless it is told another month. */
export const calendarPage = (
  entries: readonly CalendarEntry[],
  page: Partial<CalendarPage> = {},
): CalendarPage => ({
  asOf: TODAY,
  from: '2025-07-01',
  to: '2025-07-31',
  zone: 'America/Chicago',
  entries: [...entries],
  more: 0,
  hidden: [],
  ...page,
});
