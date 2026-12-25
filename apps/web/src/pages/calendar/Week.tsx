import { useState } from 'react';
import type { ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import type { CalendarEntry } from '@pb/contracts';
import { Card } from '../../components/ui.js';
import { useNarrowScreen } from '../../lib/media.js';
import { formatDate, lowerFirst } from '../../lib/format.js';
import type { Readers } from './DayList.js';
import { hoursWords } from './entry.js';
import { forWords, lateWords } from './shown.js';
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
  whom,
  bar,
  readers: { today, onOpen },
}: {
  entry: CalendarEntry;
  /** Said where the row does not say it: in the days of a phone. */
  whom?: string | null;
  bar?: Pick<Bar, 'before' | 'after'>;
  readers: Readers;
}): ReactNode {
  const hours = hoursWords(entry);
  const late = lateWords(entry, today);
  const small = [
    whom,
    entry.place,
    entry.about?.name,
    noteOf(entry),
    bar?.before === true ? `since ${shortDay(entry.on)}` : null,
    bar?.after === true && entry.until !== null ? `until ${shortDay(entry.until)}` : null,
    late === null ? null : lowerFirst(late),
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
    late === null ? '' : 'is-late',
    bar?.before === true ? 'is-before' : '',
    bar?.after === true ? 'is-after' : '',
  ]
    .filter(Boolean)
    .join(' ');
  if (entry.kind === 'team' && entry.id !== null) {
    const { id, on } = entry;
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
  readers,
}: {
  entries: readonly CalendarEntry[];
  day: string;
  readers: Readers;
}): ReactNode {
  return (
    <td className={day === readers.today ? 'is-today' : undefined}>
      {entries.length === 0 ? null : (
        <ul>
          {entries.map((entry) => (
            <li key={entry.key}>
              <Entry entry={entry} readers={readers} />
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
  readers,
}: {
  bars: readonly Bar[];
  days: readonly string[];
  readers: Readers;
}): ReactNode {
  const cells: ReactNode[] = [];
  const empty = (from: number, to: number): void => {
    for (let at = from; at < to; at += 1)
      cells.push(<td key={at} className={days[at] === readers.today ? 'is-today' : undefined} />);
  };
  let at = 0;
  for (const bar of bars) {
    empty(at, bar.from);
    cells.push(
      <td key={bar.entry.key} colSpan={bar.span} className="pb-week-bar">
        <Entry entry={bar.entry} bar={bar} readers={readers} />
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
  isAll,
  readers,
}: {
  row: WeekRow;
  days: readonly string[];
  /** Everybody's days are shown, and with them what is due with nobody named. */
  isAll: boolean;
  readers: Readers;
}): ReactNode {
  // The row of the days stands under the bars, unless there is nothing for it to say.
  const inDays = entries.some((of) => of.length > 0) || lanes.length === 0;
  const count = lanes.length + (inDays ? 1 : 0);
  const name = (
    <th scope="row" rowSpan={count}>
      {person === null ? (
        <>
          {TEAM}
          {isAll ? <span className="pb-week-small"> and what is due</span> : null}
        </>
      ) : person.id === readers.me ? (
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
          <Lane bars={bars} days={days} readers={readers} />
        </tr>
      ))}
      {inDays ? (
        <tr>
          {lanes.length === 0 ? name : null}
          {days.map((day, at) => (
            <DayCell key={day} entries={entries[at] ?? []} day={day} readers={readers} />
          ))}
        </tr>
      ) : null}
    </tbody>
  );
}

/**
 * The days one after another, each with everything on it and for whom that is. Those before today
 * are folded away: who opens the page on a Thursday asks what is on today.
 */
function Days({
  entries,
  days,
  readers,
}: {
  entries: readonly CalendarEntry[];
  days: readonly string[];
  readers: Readers;
}): ReactNode {
  const { me, team, today } = readers;
  const [open, setOpen] = useState(false);
  const earlier = days.includes(today) ? days.filter((day) => day < today) : [];
  return (
    <div className="pb-week-days">
      {earlier.length === 0 ? null : (
        <button
          type="button"
          className="pb-btn-quiet pb-schedule-earlier"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          {open ? 'Hide the days before today' : 'Show the days before today'}
        </button>
      )}
      {(open ? days : days.filter((day) => !earlier.includes(day))).map((day) => {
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
                      whom={forWords(entry, team, me)}
                      bar={{ before: entry.on < day, after: (entry.until ?? entry.on) > day }}
                      readers={readers}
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
  person,
  readers,
}: {
  /** What the reader chose to see of the week. */
  entries: readonly CalendarEntry[];
  monday: string;
  /** Whose days they are; null for everybody's, each with a row. */
  person: string | null;
  readers: Readers;
}): ReactNode {
  const days = daysFrom(monday);
  const { me, team, today } = readers;
  if (useNarrowScreen()) return <Days entries={entries} days={days} readers={readers} />;
  return (
    <Card>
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
          {weekRows(entries, monday, team, me, person).map((row) => (
            <PersonRows
              key={row.person?.id ?? TEAM}
              row={row}
              days={days}
              isAll={person === null}
              readers={readers}
            />
          ))}
        </table>
      </div>
    </Card>
  );
}
