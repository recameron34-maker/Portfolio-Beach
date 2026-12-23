import { addDays, addMonths, daysBetween } from '@pb/calc';
import type { CalendarEntry, Person, ScheduleEntryKind } from '@pb/contracts';
import {
  SCHEDULE_NOTE_MAX,
  SCHEDULE_PLACE_MAX,
  SCHEDULE_ROWS_MAX,
  SCHEDULE_TITLE_MAX,
} from '@pb/contracts';
import { csvGrids, csvLines, dateParts, foldAccents } from '@pb/validation';
import type { DateParts } from '@pb/validation';
import { formatDate, joinList } from '../../lib/format.js';
import { bodyOf, draftFaults, MONTHS_ASKED, newDraft } from './entry.js';
import type { EntryDraft } from './entry.js';

/*
 * Rows pasted from a sheet, as the schedule reads them (decision 0041 D50): a team that keeps its
 * days in Excel brings them over in one go. Nothing is guessed. What cannot be read is said beside
 * its row, and a person sees how every row was read before any of them is added. Pure.
 */

type Column =
  | 'firstDay'
  | 'lastDay'
  | 'startsAt'
  | 'endsAt'
  | 'whom'
  | 'title'
  | 'kind'
  | 'place'
  | 'note'
  | 'reason';

/** What people write over each column, in small letters and without marks. */
const HEADINGS: Readonly<Record<Column, readonly string[]>> = {
  firstDay: ['first day', 'from', 'start', 'starts', 'start date', 'begins', 'date', 'day', 'when'],
  lastDay: ['last day', 'to', 'until', 'end', 'ends', 'end date', 'through'],
  startsAt: ['starts at', 'start time', 'time', 'at'],
  endsAt: ['ends at', 'end time'],
  whom: [
    'who',
    'for whom',
    'whom',
    'name',
    'names',
    'person',
    'people',
    'team member',
    'employee',
    'attendees',
    'participants',
  ],
  title: ['what', 'title', 'event', 'meeting', 'activity', 'subject', 'description', 'item'],
  kind: ['kind', 'type', 'category'],
  place: ['place', 'location', 'where', 'city'],
  note: ['note', 'notes', 'comment', 'comments'],
  // Of a list of days off: it says that somebody is away, and why stays in the sheet.
  reason: ['reason', 'reason for absence', 'reason for leave'],
};
/** The lines in which the headings are looked for: a sheet can have its title above them. */
const LINES_ABOVE = 10;

/** A word or a name as it is compared: small letters, no accents, no marks. */
const plain = (text: string): string =>
  foldAccents(text)
    .toLowerCase()
    .replaceAll(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

const columnOf = (heading: string): Column | null => {
  const words = plain(heading);
  return (Object.keys(HEADINGS) as Column[]).find((one) => HEADINGS[one].includes(words)) ?? null;
};
/** "Start" and "End" are of days or of hours: what stands under them says which. */
const OF_HOURS: Partial<Readonly<Record<Column, Column>>> = {
  firstDay: 'startsAt',
  lastDay: 'endsAt',
};

/** One pasted row: what was read of it, and what is wrong with it in sentences. */
export interface PastedRow {
  /** Its place in what was pasted, as a sheet counts: the first is 1, and most often the headings. */
  row: number;
  draft: EntryDraft;
  wrong: string[];
  /** That it is there already, in a sentence; null when it is not. */
  again: string | null;
}

export interface Pasted {
  /** Why nothing could be read, in a sentence; null when there are rows. */
  says: string | null;
  rows: PastedRow[];
  /** Headings of columns that nothing is read of. */
  unread: string[];
  /** Whether 3/4/2026 stands in it with nothing that says which way round it goes. */
  monthFirst: boolean;
}

/* ---- Days ---- */

const MONTH = '[a-z]{3,9}\\.?';
const NTH = '\\d{1,2}(?:st|nd|rd|th)?';
/** A day that gives no year: "1/5", "Jan 5", "5-Jan", "Monday, January 5". "Jan-26" is a month. */
const NO_YEAR = new RegExp(
  `^(?:[a-z]{3,9}\\.?,? )?(?:\\d{1,2}[/.-]\\d{1,2}|${MONTH} ?${NTH}|${NTH}[ -]?(?:of )?${MONTH})$`,
  'i',
);

/** What a cell can be as a day. One without its year is the day of that name nearest to today. */
function daysIn(text: string, today: string): DateParts | null {
  if (!NO_YEAR.test(text)) return dateParts(text);
  const mark = /\d([/.-])\d+$/.exec(text)?.[1] ?? ' ';
  const read = [-1, 0, 1].map((more) =>
    dateParts(`${text}${mark}${String(Number(today.slice(0, 4)) + more)}`),
  );
  const nearest = (order: 'dayFirst' | 'monthFirst'): string | null =>
    read
      .flatMap((parts) => parts?.[order] ?? [])
      .sort((a, b) => Math.abs(daysBetween(today, a)) - Math.abs(daysBetween(today, b)))[0] ?? null;
  const parts = { dayFirst: nearest('dayFirst'), monthFirst: nearest('monthFirst'), period: null };
  return parts.dayFirst === null && parts.monthFirst === null ? null : parts;
}

/** Which way round the days of a table go: its own cells say so where one can be read only one way. */
interface Order {
  dayFirst: boolean;
  monthFirst: boolean;
  /** Some cell can be read both ways. */
  open: boolean;
}

const isOpen = ({ dayFirst, monthFirst }: DateParts): boolean =>
  dayFirst !== null && monthFirst !== null && dayFirst !== monthFirst;

function orderOf(cells: readonly (DateParts | null)[]): Order {
  const days = cells.filter((parts) => parts !== null);
  return {
    dayFirst: days.some(({ dayFirst, monthFirst }) => dayFirst !== null && monthFirst === null),
    monthFirst: days.some(({ dayFirst, monthFirst }) => monthFirst !== null && dayFirst === null),
    open: days.some(isOpen),
  };
}

/** Days further from today than this are most often a year typed wrong. */
const FAR = 5 * 366;

/** The day of a cell, or what is wrong with it in words. */
function dayOf(text: string, order: Order, today: string): { day: string } | { wrong: string } {
  const parts = daysIn(text, today);
  if (parts?.period !== null)
    return {
      wrong: `"${text}" is no day: write it as Jan 5, 2026, and a last day in a column of its own.`,
    };
  if (isOpen(parts) && order.dayFirst && order.monthFirst)
    return {
      wrong: `"${text}" can be ${formatDate(parts.monthFirst)} or ${formatDate(parts.dayFirst)}: write its month as a word.`,
    };
  const [first, second] = order.dayFirst
    ? [parts.dayFirst, parts.monthFirst]
    : [parts.monthFirst, parts.dayFirst];
  const day = first ?? second ?? '';
  return Math.abs(daysBetween(today, day)) > FAR
    ? { wrong: `"${text}" is more than five years from today: look at its year.` }
    : { day };
}

/* ---- Hours ---- */

const MIDNIGHT = '00:00';
const NO_HOUR = new Set(['', 'all day', 'tbd', 'n a']);
const HOUR = /^(\d{1,2})(?:[:.](\d{2}))?(?::\d{2})? ?(?:([ap])\.?m?\.?)?$/i;

/** "9:30", "9:30 AM", "2pm", "noon" and "14:00" as HH:MM. A number alone is no hour, unless `half` says so. */
function hourOf(text: string, half: string | undefined): string | null {
  if (/^(?:noon|midday)$/i.test(text.trim())) return '12:00';
  const [, hours = '', minutes, own] = HOUR.exec(text.trim()) ?? [];
  const at = (own ?? half)?.toLowerCase();
  if (hours === '' || (minutes === undefined && at === undefined)) return null;
  const count = Number(hours);
  if (Number(minutes ?? '0') > 59 || (at === undefined ? count > 23 : count < 1 || count > 12))
    return null;
  const of24 = at === undefined ? count : (count % 12) + (at === 'p' ? 12 : 0);
  return `${String(of24).padStart(2, '0')}:${minutes ?? '00'}`;
}

/** An hour, or two with a line or "to" between them; null for what is neither. */
function hoursOf(text: string): { startsAt: string; endsAt: string } | null {
  if (NO_HOUR.has(plain(text))) return { startsAt: '', endsAt: '' };
  const [from = '', to, more] = text.split(/[-\u2013\u2014]|\bto\b/i);
  if (more !== undefined) return null;
  if (to === undefined) {
    const at = hourOf(from, undefined);
    return at === null ? null : { startsAt: at, endsAt: '' };
  }
  const endsAt = hourOf(to, undefined);
  // "9 to 10:30 AM" begins in the same half of the day, unless it would then end before it begins.
  const half = HOUR.exec(to.trim())?.[3];
  const same = hourOf(from, half);
  const startsAt =
    same !== null && endsAt !== null && same >= endsAt && half?.toLowerCase() === 'p'
      ? hourOf(from, 'a')
      : same;
  return startsAt === null || endsAt === null ? null : { startsAt, endsAt };
}

/** Whether hours stand in a column, and nothing else does. */
const areHours = (cells: readonly string[]): boolean =>
  cells.every((cell) => hoursOf(cell) !== null) &&
  cells.some((cell) => hoursOf(cell)?.startsAt !== '');

/* ---- Who and what ---- */

const EVERYBODY = new Set(
  'all,everybody,everyone,team,the team,whole team,the whole team,entire team,all team,all hands'.split(
    ',',
  ),
);

/** The ways a name of several words is written for short: "Okafor, Blake", "Blake", "Blake O", "BO". */
function shortOf(name: string): ReadonlySet<string> {
  const words = plain(name).split(' ');
  const [first = '', last = ''] = [words[0], words.at(-1)];
  return new Set(
    words.length === 1
      ? []
      : [
          `${last} ${words.slice(0, -1).join(' ')}`,
          first,
          last,
          `${first} ${last.slice(0, 1)}`,
          words.map((word) => word.slice(0, 1)).join(''),
        ],
  );
}

/** Everybody a name can stand for: whoever is called so in full, or else for short. */
function calledSo(text: string, team: readonly Person[]): Person[] {
  const asked = plain(text);
  const inFull = team.filter(({ name }) => plain(name) === asked);
  return inFull.length > 0 ? inFull : team.filter(({ name }) => shortOf(name).has(asked));
}

/** Whom a cell names, and what is wrong with a name nobody or more than one person has. */
function whomOf(
  text: string,
  team: readonly Person[],
): { whom: EntryDraft['whom']; wrong: string[] } {
  if (text === '' || EVERYBODY.has(plain(text))) return { whom: 'team', wrong: [] };
  const whole = calledSo(text, team);
  // "Okafor, Blake" is one person with a comma.
  const names =
    whole.length === 1
      ? [text]
      : text
          .split(/[,;/&+\n]|\band\b/i)
          .map((name) => name.trim())
          .filter((name) => name !== '');
  const whom: string[] = [];
  const wrong: string[] = [];
  for (const name of names) {
    const [one, other] = calledSo(name, team);
    if (one === undefined) wrong.push(`Nobody on the team is called "${name}".`);
    else if (other !== undefined)
      wrong.push(`More than one person is called "${name}": write the whole name.`);
    else if (!whom.includes(one.id)) whom.push(one.id);
  }
  return { whom, wrong };
}

/** All that is said of time away; "Kick-off" and "Holiday lunch" are none. */
const AWAY =
  /^(?:(?:time |days? |half day )?(?:off|away)|(?:[a-z]+ )?leave|(?:public |bank )?(?:holidays?|vacation)|pto|ooo|out of (?:the )?office|absen(?:t|ce)|sick(?: day)?)$/;
/** What the words say of the kind, the first that fits. */
const KINDS: readonly (readonly [RegExp, ScheduleEntryKind])[] = [
  [AWAY, 'away'],
  [/\b(?:agm|annual (?:general |investor |lp )?meeting)\b/, 'annual_meeting'],
  [/\b(?:travel|trip|flight|site visit|roadshow)\b/, 'travel'],
  [/\b(?:meeting|call|committee|lunch|dinner)\b/, 'meeting'],
];
/** By the column that says it, or else by the words of the row; something else where neither does. */
const kindOf = (said: string, title: string): ScheduleEntryKind =>
  KINDS.find(([words]) => words.test(plain(said === '' ? title : said)))?.[1] ?? 'other';

/* ---- A row ---- */

type Cells = (column: Column) => string;

function rowOf(
  cell: Cells,
  row: number,
  order: Order,
  {
    team,
    today,
    areDaysOff,
  }: { team: readonly Person[]; today: string; /** Every row is time away. */ areDaysOff: boolean },
): PastedRow {
  const wrong: string[] = [];
  const day = (column: 'firstDay' | 'lastDay'): string | null => {
    if (cell(column) === '') return '';
    const read = dayOf(cell(column), order, today);
    if ('day' in read) return read.day;
    wrong.push(read.wrong);
    return null;
  };
  const [firstDay, lastDay] = [day('firstDay'), day('lastDay')];
  const kind = areDaysOff ? 'away' : kindOf(cell('kind'), cell('title'));
  const isAway = kind === 'away';
  const { whom, wrong: names } = whomOf(cell('whom'), team);
  wrong.push(...names);
  if (isAway && cell('whom') === '')
    wrong.push('Say who is away, or write "everyone" for a day off of the whole team.');

  const hours = hoursOf(cell('startsAt'));
  const end = hoursOf(cell('endsAt'));
  for (const [text, read] of [
    [cell('startsAt'), hours],
    [cell('endsAt'), end],
  ] as const)
    if (read === null) wrong.push(`"${text}" is no time: write it as 9:30 AM, or leave it out.`);

  for (const [column, called, most] of [
    ['title', 'What', SCHEDULE_TITLE_MAX],
    ['place', 'Place', SCHEDULE_PLACE_MAX],
    ['note', 'Note', SCHEDULE_NOTE_MAX],
  ] as const)
    if (cell(column).length > most) wrong.push(`${called} has more than ${String(most)} letters.`);

  const startsAt = hours?.startsAt ?? '';
  const endsAt = end === null || end.startsAt === '' ? (hours?.endsAt ?? '') : end.startsAt;
  const until = lastDay === '' ? (firstDay ?? '') : (lastDay ?? '');
  // A calendar program writes whole days as from midnight to the midnight after the last of them.
  const isWhole = startsAt === MIDNIGHT && endsAt === MIDNIGHT;
  const draft: EntryDraft = {
    ...newDraft(null, firstDay ?? ''),
    kind,
    // Whoever pastes the rows is not who is away: why they are stays where it was.
    title: isAway ? '' : cell('title').replaceAll(/\s+/g, ' '),
    note: isAway ? '' : cell('note'),
    place: isAway ? '' : cell('place').replaceAll(/\s+/g, ' '),
    lastDay: isWhole && until > (firstDay ?? until) ? addDays(until, -1) : until,
    startsAt: isWhole ? '' : startsAt,
    endsAt: isWhole ? '' : endsAt,
    whom,
  };
  // What a day that could not be read leaves behind is not said a second time.
  const faults = Object.entries(draftFaults(draft, null)).filter(
    ([field]) =>
      !(firstDay === null && ['firstDay', 'lastDay', 'startsAt'].includes(field)) &&
      !(lastDay === null && ['lastDay', 'startsAt'].includes(field)) &&
      !(names.length > 0 && field === 'people'),
  );
  return { row, draft, wrong: [...wrong, ...faults.map(([, says]) => says)], again: null };
}

/* ---- The table ---- */

const HOW =
  'Its first line has to name the columns: First day, Last day, Who, What, Kind and Place, in any order.';

/** Reads what was pasted: a table with its headings, as a sheet puts it on the clipboard. */
export function readPasted(text: string, at: { team: readonly Person[]; today: string }): Pasted {
  const nothing = (says: string | null): Pasted => ({
    says,
    rows: [],
    unread: [],
    monthFirst: false,
  });
  if (text.trim() === '') return nothing(null);
  // A sheet puts tabs between its cells, and then nothing else is one: a cell can hold commas.
  const lines = (
    text.includes('\t')
      ? csvLines(text, '\t')
      : (csvGrids(text, '')[0]?.rows ?? []).map((row) => row.map((cell) => cell.text))
  ).map((row) => row.map((cell) => cell.trim()));
  const top = lines
    .slice(0, LINES_ABOVE)
    .findIndex((row) => row.some((heading) => columnOf(heading) === 'firstDay'));
  const headings = lines[top];
  if (headings === undefined) return nothing(`No column of days was found. ${HOW}`);
  const given = lines
    .map((cells, at) => ({ cells, row: at + 1 }))
    .slice(top + 1)
    .filter(({ cells }) => cells.some((cell) => cell !== ''));
  const columns = new Map<Column, number>();
  const unread: string[] = [];
  for (const [place, heading] of headings.entries()) {
    const named = columnOf(heading);
    const ofHours = named === null ? undefined : OF_HOURS[named];
    const column =
      ofHours !== undefined && areHours(given.map(({ cells }) => cells[place] ?? ''))
        ? ofHours
        : named;
    if (column !== null && !columns.has(column)) columns.set(column, place);
    else if (heading !== '') unread.push(heading);
  }
  if (!columns.has('firstDay')) return nothing(`No column of days was found. ${HOW}`);
  if (given.length === 0) return nothing('There is no row under the headings.');
  if (given.length > SCHEDULE_ROWS_MAX)
    return nothing(
      `These are ${String(given.length)} rows. Paste at most ${String(SCHEDULE_ROWS_MAX)} at once.`,
    );
  const cellsOf =
    (cells: readonly string[]): Cells =>
    (column) =>
      cells[columns.get(column) ?? -1] ?? '';
  const order = orderOf(
    given.flatMap(({ cells }) =>
      (['firstDay', 'lastDay'] as const).map((column) => daysIn(cellsOf(cells)(column), at.today)),
    ),
  );
  // A list with a reason, and with nothing that says what each of its rows is, is one of days off.
  const areDaysOff = columns.has('reason') && !columns.has('title') && !columns.has('kind');
  return {
    says: null,
    rows: twice(
      given.map(({ cells, row }) => rowOf(cellsOf(cells), row, order, { ...at, areDaysOff })),
    ),
    unread,
    monthFirst: order.open && !order.dayFirst && !order.monthFirst,
  };
}

/* ---- What is there already ---- */

type Same = Pick<EntryDraft, 'title' | 'firstDay' | 'lastDay' | 'startsAt'> & {
  isAway: boolean;
  people: readonly string[];
};
/** The same thing on the same days for the same people. Who is away is away, whatever was said of it. */
const sameKey = ({ isAway, title, firstDay, lastDay, startsAt, people }: Same): string =>
  JSON.stringify([isAway || plain(title), firstDay, lastDay, startsAt, [...people].sort()]);
const keyOf = ({ draft }: PastedRow): string =>
  sameKey({ ...draft, isAway: draft.kind === 'away', people: bodyOf(draft).people });

/** Whether a row can be added: nothing is wrong with it, and it is not there already. */
export const isRight = ({ wrong, again }: PastedRow): boolean =>
  wrong.length === 0 && again === null;

/** A row that says what one above it says is not added twice. */
function twice(rows: readonly PastedRow[]): PastedRow[] {
  const before = new Map<string, number>();
  return rows.map((row) => {
    if (!isRight(row)) return row;
    const same = before.get(keyOf(row));
    if (same !== undefined) return { ...row, again: `It says the same as row ${String(same)}.` };
    before.set(keyOf(row), row.row);
    return row;
  });
}

/** The months to look at for what is there already: a year from the first row on, and so on. */
export function monthsPasted(rows: readonly PastedRow[]): string[] {
  const asked: string[] = [];
  const months = rows
    .filter(isRight)
    .map(({ draft }) => draft.firstDay.slice(0, 7))
    .sort();
  for (const month of months) {
    const last = asked.at(-1);
    if (last === undefined || month >= addMonths(`${last}-01`, MONTHS_ASKED).slice(0, 7))
      asked.push(month);
  }
  return asked;
}

/** The rows with what stands on the schedule already marked: pasting twice adds nothing twice. */
export function notYetThere(
  rows: readonly PastedRow[],
  schedule: readonly CalendarEntry[],
): PastedRow[] {
  const there = new Set(
    schedule.map((entry) =>
      sameKey({
        isAway: entry.what === 'away',
        title: entry.facts.text ?? '',
        firstDay: entry.on,
        lastDay: entry.until ?? entry.on,
        startsAt: entry.startsAt ?? '',
        people: entry.people,
      }),
    ),
  );
  return rows.map((row) =>
    isRight(row) && there.has(keyOf(row))
      ? { ...row, again: 'It is on the schedule already.' }
      : row,
  );
}

/* ---- Words ---- */

const rowsWords = (count: number): string => (count === 1 ? '1 row' : `${String(count)} rows`);
export const entriesCount = (count: number): string =>
  count === 1 ? '1 entry' : `${String(count)} entries`;
const wrongIn = (rows: readonly PastedRow[]): number =>
  rows.filter(({ wrong }) => wrong.length > 0).length;
const thereWords = (rows: readonly PastedRow[], is: string, are: string): string[] => {
  const there = rows.filter(({ again }) => again !== null).length;
  return there === 0 ? [] : [`${rowsWords(there)} ${there === 1 ? is : are} there already.`];
};

/** What came of reading it, a sentence for each thing there is to know. */
export function pastedWords({ unread, monthFirst }: Pasted, rows: readonly PastedRow[]): string[] {
  const right = rows.filter(isRight).length;
  const wrong = wrongIn(rows);
  return [
    [
      right === rows.length
        ? `${rowsWords(right)} can be added.`
        : `${right === 0 ? 'None' : String(right)} of ${rowsWords(rows.length)} can be added.`,
      ...thereWords(rows, 'is', 'are'),
      ...(wrong === 0
        ? []
        : [
            `${rowsWords(wrong)} ${wrong === 1 ? 'needs' : 'need'} another look: what it is stands beside ${wrong === 1 ? 'it' : 'them'}.`,
          ]),
    ].join(' '),
    ...(monthFirst ? ['A day such as 3/4/2026 is read with its month first, as Mar 4, 2026.'] : []),
    ...(unread.length === 0
      ? []
      : [
          `Nothing is read of ${unread.length === 1 ? 'the column' : 'the columns'} ${joinList(unread)}.`,
        ]),
  ];
}

/** What the page says once the right ones of the rows are on the schedule. */
export function addedWords(added: number, rows: readonly PastedRow[]): string {
  const wrong = wrongIn(rows);
  return [
    `${entriesCount(added)} ${added === 1 ? 'was' : 'were'} added to the schedule.`,
    ...thereWords(rows, 'was', 'were'),
    ...(wrong === 0
      ? []
      : [
          `${rowsWords(wrong)} ${wrong === 1 ? 'was' : 'were'} left out: put ${wrong === 1 ? 'it' : 'them'} right in the sheet and paste all of it again. What is on the schedule by then is not added twice.`,
        ]),
  ].join(' ');
}
