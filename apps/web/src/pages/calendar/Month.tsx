import { useState } from 'react';
import type { ReactNode } from 'react';
import { addDays } from '@pb/calc';
import type { CalendarEntry } from '@pb/contracts';
import { formatDate, formatMonthYear } from '../../lib/format.js';
import { Card } from '../../components/ui.js';
import { useNarrowScreen } from '../../lib/media.js';
import { entriesWords, monthsFrom, weeksOf } from './calendar.js';
import { DaySection, EntryTitle } from './DayList.js';
import type { Readers } from './DayList.js';
import { firstOf, forWords, lateWords, onEachDay, smallOf } from './shown.js';
import { weekdayName } from './week.js';

/*
 * The team schedule as a month (decision 0041 D32): a table of its weeks, Monday to Sunday, with
 * what is on each day in the day. On a phone the days say how much is on them, and the one that is
 * chosen stands under the table in full.
 */

/** What a full day shows before it says how many more there are. */
const FEW = 3;

/** The number of a day; whoever cannot see the table hears the day. */
function DayNumber({ day, isToday }: { day: string; isToday: boolean }): ReactNode {
  return (
    <>
      <span aria-hidden="true">{Number(day.slice(8))}</span>
      <span className="pb-visually-hidden">
        {formatDate(day)}
        {isToday ? ', today' : ''}
      </span>
    </>
  );
}

function DayCell({
  day,
  entries,
  readers: { me, team, today, onOpen },
}: {
  day: string;
  entries: readonly CalendarEntry[];
  readers: Readers;
}): ReactNode {
  const [open, setOpen] = useState(false);
  // One more line takes the room of the words that say there is one.
  const folds = entries.length > FEW + 1;
  const shown = folds && !open ? firstOf(entries, FEW) : entries;
  return (
    <>
      <p className="pb-month-number">
        <DayNumber day={day} isToday={day === today} />
      </p>
      {entries.length === 0 ? null : (
        <ul>
          {shown.map((entry) => {
            const small = [smallOf(entry, day), forWords(entry, team, me)]
              .filter((part) => part !== null && part !== '')
              .join('. ');
            const late = lateWords(entry, today);
            return (
              <li
                key={entry.key}
                className={entry.done ? 'is-done' : late === null ? undefined : 'is-late'}
              >
                <EntryTitle entry={entry} onOpen={onOpen} />
                {small === '' ? null : <span className="pb-schedule-small">{small}</span>}
                {late === null ? null : <span className="pb-visually-hidden">{late}</span>}
              </li>
            );
          })}
        </ul>
      )}
      {folds ? (
        <button
          type="button"
          className="pb-btn-quiet"
          aria-expanded={open}
          aria-label={`${open ? 'Show fewer' : `Show ${String(entries.length - FEW)} more`} on ${formatDate(day)}`}
          onClick={() => setOpen(!open)}
        >
          {open ? 'Show fewer' : `${String(entries.length - FEW)} more`}
        </button>
      ) : null}
    </>
  );
}

/** The table of a month; what stands in a day is the caller's. */
function Weeks({
  month,
  today,
  short,
  children,
}: {
  /** `YYYY-MM`. */
  month: string;
  today: string;
  /** The first letter of each weekday, where there is no room for more. */
  short: boolean;
  children: (day: string) => ReactNode;
}): ReactNode {
  const weeks = weeksOf(month);
  return (
    <table className={short ? 'pb-month is-short' : 'pb-month'}>
      <caption className="pb-visually-hidden">{formatMonthYear(`${month}-01`)}</caption>
      <thead>
        <tr>
          {(weeks[0] ?? []).map(weekdayName).map((name) => (
            <th key={name} scope="col">
              {short ? (
                <>
                  <span aria-hidden="true">{name.charAt(0)}</span>
                  <span className="pb-visually-hidden">{name}</span>
                </>
              ) : (
                name
              )}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {weeks.map((week) => (
          <tr key={week[0]}>
            {week.map((day) =>
              // A day of another month says nothing: what is on it was not asked for.
              day.startsWith(month) ? (
                <td
                  key={day}
                  className={day === today ? 'is-today' : undefined}
                  {...(day === today ? { 'aria-current': 'date' as const } : {})}
                >
                  {children(day)}
                </td>
              ) : (
                <td key={day} className="is-outside" />
              ),
            )}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function PhoneMonth({
  month,
  days,
  readers,
}: {
  month: string;
  days: ReadonlyMap<string, CalendarEntry[]>;
  readers: Readers;
}): ReactNode {
  const { today } = readers;
  const [picked, setPicked] = useState<string | null>(null);
  const first = [...days.keys()].sort()[0] ?? `${month}-01`;
  const on = picked ?? (today.startsWith(month) ? today : first);
  const entries = days.get(on) ?? [];
  return (
    <>
      <Card>
        <Weeks month={month} today={today} short>
          {(day) => {
            const count = days.get(day)?.length ?? 0;
            return (
              <button
                type="button"
                aria-pressed={day === on}
                aria-label={`${formatDate(day)}${day === today ? ', today' : ''}: ${count === 0 ? 'nothing' : entriesWords(count)}`}
                onClick={() => setPicked(day)}
              >
                <span>{Number(day.slice(8))}</span>
                {/* Drawn by the stylesheet: the name says how many, and holds what is written here. */}
                <span className="pb-month-count" data-count={count === 0 ? undefined : count} />
              </button>
            );
          }}
        </Weeks>
      </Card>
      <DaySection day={{ on, entries }} readers={readers} />
      {entries.length === 0 ? <p className="pb-meta">Nothing on this day.</p> : null}
    </>
  );
}

export function Month({
  month,
  entries,
  readers,
}: {
  /** `YYYY-MM`. */
  month: string;
  entries: readonly CalendarEntry[];
  readers: Readers;
}): ReactNode {
  const narrow = useNarrowScreen();
  const days = onEachDay(entries, {
    from: `${month}-01`,
    to: addDays(`${monthsFrom(month, 1)}-01`, -1),
  });
  if (narrow) return <PhoneMonth key={month} month={month} days={days} readers={readers} />;
  return (
    <Card>
      <Weeks month={month} today={readers.today} short={false}>
        {(day) => <DayCell day={day} entries={days.get(day) ?? []} readers={readers} />}
      </Weeks>
    </Card>
  );
}
