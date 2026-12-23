import type { ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import type { CalendarEntry, Person } from '@pb/contracts';
import { useNarrowScreen } from '../../lib/media.js';
import { formatDate } from '../../lib/format.js';
import { hoursWords, whomWords } from './entry.js';
import type { OpenedEntry } from './EntryPanel.js';
import { daysFrom, weekdayName, weekRows, weekWords } from './week.js';
import type { Bar, WeekRow } from './week.js';
import { noteOf, placeOf, titleOf } from './words.js';
import './week.css';

/*
 * The week of the team (decision 0041 D50): a table with a row for each person and a column for
 * each day, and on a phone the days one after another. What the team wrote opens its panel; what
 * the record names leads to its page.
 */

const TEAM = 'The whole team';
/** "Mar 9": the year stands above the table. */
const shortDay = (day: string): string => formatDate(day).replace(/, \d{4}$/, '');

/** An entry as one control, or as words where it leads nowhere. */
function Entry({
  entry,
  on,
  whom,
  bar,
  onOpen,
}: {
  entry: CalendarEntry;
  /** The day of it that is opened. */
  on: string;
  /** Said where the row does not say it: in the days of a phone. */
  whom?: string | undefined;
  bar?: Pick<Bar, 'before' | 'after'> | undefined;
  onOpen: (opened: OpenedEntry) => void;
}): ReactNode {
  const hours = hoursWords(entry);
  const small = [
    whom,
    entry.about?.name,
    entry.place,
    noteOf(entry),
    bar?.before === true ? `since ${shortDay(entry.on)}` : null,
    bar?.after === true && entry.until !== null ? `until ${shortDay(entry.until)}` : null,
  ].filter((part) => part !== null && part !== undefined);
  const words = (
    <>
      {hours === null ? null : <span className="pb-week-hours">{hours} </span>}
      <span className="pb-week-what">{titleOf(entry)}</span>
      {small.length === 0 ? null : <span className="pb-week-small"> {small.join(', ')}</span>}
    </>
  );
  const className = [
    'pb-week-entry',
    `is-${entry.kind === 'team' ? entry.what.replace('_', '-') : 'record'}`,
    entry.done ? 'is-done' : '',
    bar?.before === true ? 'is-before' : '',
    bar?.after === true ? 'is-after' : '',
  ]
    .filter(Boolean)
    .join(' ');
  if (entry.kind === 'team' && entry.id !== null) {
    const { id } = entry;
    return (
      <button type="button" className={className} onClick={() => onOpen({ id, on })}>
        {words}
      </button>
    );
  }
  const place = placeOf(entry);
  return place === null ? (
    <span className={className}>{words}</span>
  ) : (
    <Link
      className={className}
      to={place.to}
      search={(place.search ?? {}) as never}
      {...(place.hash === undefined ? {} : { hash: place.hash })}
    >
      {words}
    </Link>
  );
}

/** Everything on one day of a row, in the order of its hours. */
function DayCell({
  entries,
  day,
  isToday,
  onOpen,
}: {
  entries: readonly CalendarEntry[];
  day: string;
  isToday: boolean;
  onOpen: (opened: OpenedEntry) => void;
}): ReactNode {
  return (
    <td className={isToday ? 'is-today' : undefined}>
      {entries.length === 0 ? null : (
        <ul>
          {entries.map((entry) => (
            <li key={entry.key}>
              <Entry entry={entry} on={day} onOpen={onOpen} />
            </li>
          ))}
        </ul>
      )}
    </td>
  );
}

/** One line of bars: a cell for each, as wide as its days, and an empty one for every day between. */
function Lane({
  bars,
  days,
  today,
  onOpen,
}: {
  bars: readonly Bar[];
  days: readonly string[];
  today: string;
  onOpen: (opened: OpenedEntry) => void;
}): ReactNode {
  const cells: ReactNode[] = [];
  const empty = (from: number, to: number): void => {
    for (let at = from; at < to; at += 1)
      cells.push(<td key={at} className={days[at] === today ? 'is-today' : undefined} />);
  };
  let at = 0;
  for (const bar of bars) {
    empty(at, bar.from);
    cells.push(
      <td key={bar.entry.key} colSpan={bar.span} className="pb-week-bar">
        <Entry entry={bar.entry} on={bar.entry.on} bar={bar} onOpen={onOpen} />
      </td>,
    );
    at = bar.from + bar.span;
  }
  empty(at, days.length);
  return cells;
}

function PersonRows({
  row: { person, lanes, days: entries },
  days,
  today,
  me,
  onOpen,
}: {
  row: WeekRow;
  days: readonly string[];
  today: string;
  me: string | null;
  onOpen: (opened: OpenedEntry) => void;
}): ReactNode {
  // The row of the days stands under the bars, unless there is nothing for it to say.
  const inDays = entries.some((of) => of.length > 0) || lanes.length === 0;
  const count = lanes.length + (inDays ? 1 : 0);
  const name = (
    <th scope="row" rowSpan={count}>
      {person === null ? (
        <>
          {TEAM}
          <span className="pb-week-small"> and what is due</span>
        </>
      ) : person.id === me ? (
        <>
          {person.name}
          <span className="pb-week-small"> (you)</span>
        </>
      ) : (
        person.name
      )}
    </th>
  );
  return (
    <tbody className={person === null ? 'is-team' : undefined}>
      {lanes.map((bars, lane) => (
        <tr key={lane}>
          {lane === 0 ? name : null}
          <Lane bars={bars} days={days} today={today} onOpen={onOpen} />
        </tr>
      ))}
      {inDays ? (
        <tr>
          {lanes.length === 0 ? name : null}
          {days.map((day, at) => (
            <DayCell
              key={day}
              entries={entries[at] ?? []}
              day={day}
              isToday={day === today}
              onOpen={onOpen}
            />
          ))}
        </tr>
      ) : null}
    </tbody>
  );
}

/** The days one after another, each with everything on it and for whom that is. */
function Days({
  entries,
  days,
  today,
  people,
  me,
  onOpen,
}: {
  entries: readonly CalendarEntry[];
  days: readonly string[];
  today: string;
  people: readonly Person[];
  me: string | null;
  onOpen: (opened: OpenedEntry) => void;
}): ReactNode {
  const whom = (entry: CalendarEntry): string | undefined => {
    if (entry.wholeTeam) return TEAM;
    const named = people.filter(({ id }) => entry.people.includes(id));
    return named.length === 0 ? undefined : whomWords(named, me);
  };
  return (
    <div className="pb-week-days">
      {days.map((day) => {
        const on = entries.filter((entry) => entry.on <= day && (entry.until ?? entry.on) >= day);
        return (
          <section key={day} className={day === today ? 'is-today' : undefined}>
            <h3 {...(day === today ? { 'aria-current': 'date' as const } : {})}>
              {weekdayName(day)}, {shortDay(day)}
              {day === today ? <span className="pb-week-small"> Today</span> : null}
            </h3>
            {on.length === 0 ? (
              <p className="pb-meta">Nothing</p>
            ) : (
              <ul>
                {on.map((entry) => (
                  <li key={entry.key}>
                    <Entry
                      entry={entry}
                      on={entry.on}
                      whom={whom(entry)}
                      bar={{
                        before: entry.on < day,
                        after: (entry.until ?? entry.on) > day,
                      }}
                      onOpen={onOpen}
                    />
                  </li>
                ))}
              </ul>
            )}
          </section>
        );
      })}
    </div>
  );
}

export function Week({
  entries,
  monday,
  today,
  people,
  me,
  onOpen,
}: {
  /** The entries of the months the week is in, those the reader chose to see. */
  entries: readonly CalendarEntry[];
  monday: string;
  today: string;
  /** Whose rows there are: everybody, or the one that is looked at. */
  people: readonly Person[];
  me: string | null;
  onOpen: (opened: OpenedEntry) => void;
}): ReactNode {
  const days = daysFrom(monday);
  if (useNarrowScreen())
    return (
      <Days entries={entries} days={days} today={today} people={people} me={me} onOpen={onOpen} />
    );
  return (
    <div className="pb-week-frame">
      <table className="pb-week">
        <caption className="pb-visually-hidden">The week of {weekWords(monday)}</caption>
        <thead>
          <tr>
            <th scope="col">
              <span className="pb-visually-hidden">For whom</span>
            </th>
            {days.map((day) => (
              <th
                key={day}
                scope="col"
                className={day === today ? 'is-today' : undefined}
                {...(day === today ? { 'aria-current': 'date' as const } : {})}
              >
                <span className="pb-week-day">{weekdayName(day)}</span> {shortDay(day)}
                {day === today ? <span className="pb-visually-hidden">, today</span> : null}
              </th>
            ))}
          </tr>
        </thead>
        {weekRows(entries, monday, people, me).map((row) => (
          <PersonRows
            key={row.person?.id ?? TEAM}
            row={row}
            days={days}
            today={today}
            me={me}
            onOpen={onOpen}
          />
        ))}
      </table>
    </div>
  );
}
