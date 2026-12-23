import { useState } from 'react';
import type { ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import type { CalendarEntry, Person } from '@pb/contracts';
import { Badge, Card, SectionHeader } from '../../components/ui.js';
import { entriesWords } from './calendar.js';
import type { Day } from './calendar.js';
import type { OpenedEntry } from './EntryPanel.js';
import { forWords, kindWord, lateWords, longDay, smallOf } from './shown.js';
import { placeOf, titleOf } from './words.js';

/*
 * The team schedule as a list (decision 0041 D32): a day with everything on it, then the next day
 * there is something on. The month shows the chosen day of a phone with the same lines.
 */

/** Who reads the schedule, and who is on the team: the names of its lines. */
export interface Readers {
  me: string | null;
  team: readonly Person[];
  /** The day the schedule was read on. */
  today: string;
  /** Opens what the team wrote itself, on the day of it that was chosen. */
  onOpen: (opened: OpenedEntry) => void;
}

/** What something on the schedule is called: what the team wrote opens, a record leads to its page. */
export function EntryTitle({
  entry,
  onOpen,
}: { entry: CalendarEntry } & Pick<Readers, 'onOpen'>): ReactNode {
  const { kind, id, on } = entry;
  const place = placeOf(entry);
  const words = titleOf(entry);
  if (kind === 'team' && id !== null)
    return (
      <button type="button" className="pb-schedule-open" onClick={() => onOpen({ id, on })}>
        {words}
      </button>
    );
  return place === null ? (
    <span>{words}</span>
  ) : (
    <Link
      to={place.to}
      search={(place.search ?? {}) as never}
      {...(place.hash === undefined ? {} : { hash: place.hash })}
    >
      {words}
    </Link>
  );
}

/** Everything on one day, a line each: what it is, for whom, and how it stands. */
export function DayLines({
  day: { on, entries },
  readers: { me, team, today, onOpen },
}: {
  day: Day;
  readers: Readers;
}): ReactNode {
  return (
    <ul className="pb-schedule-lines">
      {entries.map((entry) => {
        const small = smallOf(entry, on);
        const late = lateWords(entry, today);
        const whom = forWords(entry, team, me);
        return (
          <li
            key={entry.key}
            className={entry.done ? 'is-done' : undefined}
            data-testid="schedule-line"
          >
            <span className="pb-schedule-kind">{kindWord(entry.kind)}</span>
            <span className="pb-schedule-what">
              <EntryTitle entry={entry} onOpen={onOpen} />
              {small === '' ? null : <span className="pb-schedule-small">{small}</span>}
            </span>
            <span className="pb-schedule-for">{whom}</span>
            <span className="pb-schedule-state">
              {late === null ? null : <Badge tone="watch">{late}</Badge>}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

/** A day of the list under its name. */
export function DaySection({ day, readers }: { day: Day; readers: Readers }): ReactNode {
  const isToday = day.on === readers.today;
  return (
    <Card testId="schedule-day">
      <SectionHeader {...(isToday ? { aside: 'Today' } : {})}>
        <time dateTime={day.on} {...(isToday ? { 'aria-current': 'date' as const } : {})}>
          {longDay(day.on)}
        </time>
      </SectionHeader>
      <DayLines day={day} readers={readers} />
    </Card>
  );
}

/** "Show the 4 entries before today, 1 still open". */
function earlierWords(days: readonly Day[], today: string): string {
  const entries = days.flatMap((day) => day.entries);
  const late = entries.filter((entry) => lateWords(entry, today) !== null).length;
  return `Show the ${entriesWords(entries.length)} before today${late === 0 ? '' : `, ${String(late)} still open`}`;
}

/**
 * The days one after another. Those before today are folded away while there is something from
 * today on: who opens the page asks what comes next.
 */
export function DayList({ days, readers }: { days: readonly Day[]; readers: Readers }): ReactNode {
  const [open, setOpen] = useState(false);
  const earlier = days.filter(({ on }) => on < readers.today);
  const ahead = days.filter(({ on }) => on >= readers.today);
  const folds = earlier.length > 0 && ahead.length > 0;
  return (
    <>
      {folds ? (
        <button
          type="button"
          className="pb-btn-quiet pb-schedule-earlier"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          {open ? 'Hide the days before today' : earlierWords(earlier, readers.today)}
        </button>
      ) : null}
      {(folds && !open ? ahead : days).map((day) => (
        <DaySection key={day.on} day={day} readers={readers} />
      ))}
    </>
  );
}
