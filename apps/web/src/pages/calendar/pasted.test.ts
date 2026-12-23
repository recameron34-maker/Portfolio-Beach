import { describe, expect, it } from 'vitest';
import type { Person } from '@pb/contracts';
import { calendarEntry } from './fixtures.js';
import { isRight, monthsPasted, notYetThere, readPasted } from './pasted.js';

const person = (nth: number, name: string): Person => ({
  id: `0197a000-0000-7000-8000-00000000000${String(nth)}`,
  name,
});
const [AVERY, BLAKE, BLAKE_TOO, RENEE] = [
  person(1, 'Avery Example'),
  person(2, 'Blake Okafor'),
  person(3, 'Blake Sample'),
  person(4, 'Ren\u00e9e Trial'),
] as const;
const AT = { team: [AVERY, BLAKE, BLAKE_TOO, RENEE], today: '2025-12-10' };

const read = (...lines: string[]) => readPasted(lines.join('\r\n'), AT);
/** One row under these headings. */
const rowOf = (headings: string, row: string) => {
  const [first] = read(headings, row).rows;
  if (first === undefined) throw new Error('no row was read');
  return first;
};
const draftOf = (headings: string, row: string) => rowOf(headings, row).draft;
const wrongOf = (headings: string, row: string) => rowOf(headings, row).wrong;

describe('rows pasted from a sheet', () => {
  it('are read by their headings, in any order, under a title and with an empty line between', () => {
    const { says, rows, unread } = read(
      'Schedule of the team\t\t\t\t\t',
      'Who\tWhat\tStart date\tEnd date\tLocation\tRegion',
      'Avery Example\tSite visit at the plant\t1/12/2026\t1/14/2026\tLisbon\tNorth',
      '\t\t\t\t\t',
      'everyone\tWeekly call\t1/13/2026\t\tRoom 2\t',
    );
    expect(says).toBeNull();
    expect(unread).toEqual(['Region']);
    expect(rows.map(({ row, wrong }) => [row, wrong])).toEqual([
      [3, []],
      [5, []],
    ]);
    expect(rows[0]?.draft).toEqual({
      kind: 'travel',
      title: 'Site visit at the plant',
      firstDay: '2026-01-12',
      lastDay: '2026-01-14',
      startsAt: '',
      endsAt: '',
      place: 'Lisbon',
      note: '',
      whom: [AVERY.id],
      repeats: 'never',
      repeatsUntil: '',
    });
    expect(rows[1]?.draft).toMatchObject({
      kind: 'meeting',
      firstDay: '2026-01-13',
      lastDay: '2026-01-13',
      whom: 'team',
    });
  });

  it('keep a cell with commas or lines of its own whole, and can come with commas between them', () => {
    expect(
      draftOf('From\tWho\tWhat', '1/12/2026\tAvery, Ren\u00e9e\t"Call\nwith ""the bank"""'),
    ).toMatchObject({ title: 'Call with "the bank"', whom: [AVERY.id, RENEE.id] });
    expect(draftOf('From,Who,What', '2026-01-12,"Okafor, Blake",Call')).toMatchObject({
      firstDay: '2026-01-12',
      whom: [BLAKE.id],
    });
  });

  it('are read by the words teams write over their columns', () => {
    const meeting = read(
      'Date\tTime\tMeeting\tParticipants\tLocation',
      '1/14/2026\t9:00 AM - 10:00 AM\tPipeline review call\tAvery; Ren\u00e9e Trial\tRoom 4',
    );
    expect(meeting.unread).toEqual([]);
    expect(meeting.rows.map(({ wrong }) => wrong)).toEqual([[]]);
    expect(meeting.rows[0]?.draft).toMatchObject({
      kind: 'meeting',
      title: 'Pipeline review call',
      startsAt: '09:00',
      endsAt: '10:00',
      whom: [AVERY.id, RENEE.id],
    });
    // Of a list of days off the reason says only that somebody is away: it is not taken over.
    const off = read(
      'Employee\tFrom\tTo\tReason',
      'Avery\t12/28/2025\t1/3/2026\tVacation',
      'Ren\u00e9e Trial\t1/5/2026\t\t',
    );
    expect(off.unread).toEqual([]);
    expect(off.rows.map(({ wrong }) => wrong)).toEqual([[], []]);
    expect(off.rows.map(({ draft }) => draft.kind)).toEqual(['away', 'away']);
    expect(off.rows[0]?.draft).toMatchObject({
      kind: 'away',
      title: '',
      note: '',
      firstDay: '2025-12-28',
      lastDay: '2026-01-03',
      whom: [AVERY.id],
    });
  });

  it('are said to be nothing in a sentence that tells what to do', () => {
    expect(read('').says).toBeNull();
    expect(read('Avery\tCall', 'Blake\tLunch').says).toMatch(/^No column of days was found\. Its/);
    expect(read('From\tWhat').says).toBe('There is no row under the headings.');
    const many = Array.from({ length: 201 }, (_, at) => `1/12/2026\tCall ${String(at)}`);
    expect(read('From\tWhat', ...many).says).toBe('These are 201 rows. Paste at most 200 at once.');
  });
});

describe('a day of a pasted row', () => {
  const days = (...cells: string[]) => {
    const { rows, monthFirst } = read('From\tWhat', ...cells.map((cell) => `${cell}\tCall`));
    return { on: rows.map(({ draft }) => draft.firstDay), monthFirst };
  };

  it('is read as people write it', () => {
    expect(
      days('2026-01-05', 'Jan 5, 2026', '5-Jan-26', 'Mon 1/5/2026', 'January 5th 2026', '20260105')
        .on,
    ).toEqual(Array.from({ length: 6 }, () => '2026-01-05'));
  });

  it('is the nearest one of its name when it gives no year', () => {
    expect(days('Jan 5', '5-Jan', '1/5', 'Monday, January 5', '11/28', 'Dec 10').on).toEqual([
      '2026-01-05',
      '2026-01-05',
      '2026-01-05',
      '2026-01-05',
      '2025-11-28',
      '2025-12-10',
    ]);
  });

  it('has its month first, which is said, unless another row shows that the day is', () => {
    expect(days('1/5/2026', '2/6/2026')).toEqual({
      on: ['2026-01-05', '2026-02-06'],
      monthFirst: true,
    });
    expect(days('1/5/2026', '13/5/2026')).toEqual({
      on: ['2026-05-01', '2026-05-13'],
      monthFirst: false,
    });
    expect(days('1/5/2026', '1/13/2026')).toEqual({
      on: ['2026-01-05', '2026-01-13'],
      monthFirst: false,
    });
    const { rows } = read('From\tWhat', '1/5/2026\tCall', '13/5/2026\tCall', '1/13/2026\tCall');
    expect(rows.map(({ wrong }) => wrong)).toEqual([
      ['"1/5/2026" can be Jan 5, 2026 or May 1, 2026: write its month as a word.'],
      [],
      [],
    ]);
  });

  it.each(['Jan 2026', 'Jan-26', 'Q1 2026', 'Jan 5-9, 2026', 'soon', '2/30/2026'])(
    'is not made of %s',
    (cell) => {
      expect(wrongOf('From\tWhat', `${cell}\tCall`)).toEqual([
        `"${cell}" is no day: write it as Jan 5, 2026, and a last day in a column of its own.`,
      ]);
    },
  );

  it('is asked for, and a last day has to come after the first', () => {
    expect(wrongOf('From\tWhat', '\tCall')).toEqual(['Give the first day.', 'Give the last day.']);
    expect(wrongOf('From\tTo\tWhat', '1/14/2026\t1/12/2026\tCall')).toEqual([
      'The last day is before the first.',
    ]);
  });
});

describe('the hours of a pasted row', () => {
  const hours = (cell: string) => {
    const { draft, wrong } = rowOf('Date\tTime\tWhat', `1/12/2026\t${cell}\tCall`);
    return wrong.length > 0 ? wrong : [draft.startsAt, draft.endsAt];
  };

  it.each([
    ['9:30', ['09:30', '']],
    ['9:30 AM', ['09:30', '']],
    ['2pm', ['14:00', '']],
    ['12 p.m.', ['12:00', '']],
    ['12:15 AM', ['00:15', '']],
    ['14:00:00', ['14:00', '']],
    ['9:30 - 10:15 AM', ['09:30', '10:15']],
    ['11 to 1pm', ['11:00', '13:00']],
    ['2-3 pm', ['14:00', '15:00']],
    ['11:30 AM to noon', ['11:30', '12:00']],
    ['all day', ['', '']],
    ['9', ['"9" is no time: write it as 9:30 AM, or leave it out.']],
    ['25:00', ['"25:00" is no time: write it as 9:30 AM, or leave it out.']],
    ['after lunch', ['"after lunch" is no time: write it as 9:30 AM, or leave it out.']],
  ])('are %s as %j', (cell, says) => {
    expect(hours(cell)).toEqual(says);
  });

  it('can stand in two columns, and belong to one day', () => {
    expect(
      draftOf('Date\tStart time\tEnd time\tWhat', '1/12/2026\t9:00 AM\t10:30 AM\tCall'),
    ).toMatchObject({ startsAt: '09:00', endsAt: '10:30' });
    expect(wrongOf('From\tTo\tTime\tWhat', '1/12/2026\t1/13/2026\t9:00 AM\tCall')).toEqual([
      'A time is for something on one day. Leave it out, or give one day only.',
    ]);
  });
});

describe('a column called Start or End', () => {
  const HEADINGS = 'Date\tStart\tEnd\tEvent\tAttendees';

  it('is of hours where hours stand in it, beside the column with the day', () => {
    const { rows, unread } = read(
      HEADINGS,
      '1/14/2026\t9:00 AM\t10:30 AM\tPipeline call\tAvery',
      '1/15/2026\t14:00\t\tCall with a lender\teveryone',
    );
    expect(unread).toEqual([]);
    expect(rows.map(({ wrong }) => wrong)).toEqual([[], []]);
    expect(
      rows.map(({ draft }) => [draft.firstDay, draft.lastDay, draft.startsAt, draft.endsAt]),
    ).toEqual([
      ['2026-01-14', '2026-01-14', '09:00', '10:30'],
      ['2026-01-15', '2026-01-15', '14:00', ''],
    ]);
  });

  it('is of days where a day stands in it, and says what is no day', () => {
    const { rows } = read(
      'Start\tEnd\tWhat',
      '1/14/2026\t1/16/2026\tSite visit',
      '1/20/2026\t5 PM\tSite visit',
    );
    expect(rows[0]?.draft).toMatchObject({ firstDay: '2026-01-14', lastDay: '2026-01-16' });
    expect(rows[1]?.wrong).toEqual([
      '"5 PM" is no day: write it as Jan 5, 2026, and a last day in a column of its own.',
    ]);
    // Hours alone are no day to put anything on.
    expect(read('Start\tEnd\tWhat', '9:00 AM\t10:00 AM\tCall').says).toMatch(
      /^No column of days was found\./,
    );
  });

  it('is of whole days from midnight to midnight, as a calendar program writes them', () => {
    const { rows } = read(
      'Subject\tStart Date\tStart Time\tEnd Date\tEnd Time\tLocation',
      'Offsite\t1/18/2026\t12:00:00 AM\t1/20/2026\t12:00:00 AM\tLisbon',
      'Office closed\t1/19/2026\t12:00:00 AM\t1/20/2026\t12:00:00 AM\t',
      'Quarterly call\t1/14/2026\t9:00:00 AM\t1/14/2026\t10:00:00 AM\tRoom 4',
    );
    expect(rows.map(({ wrong }) => wrong)).toEqual([[], [], []]);
    expect(
      rows.map(({ draft }) => [draft.firstDay, draft.lastDay, draft.startsAt, draft.endsAt]),
    ).toEqual([
      ['2026-01-18', '2026-01-19', '', ''],
      ['2026-01-19', '2026-01-19', '', ''],
      ['2026-01-14', '2026-01-14', '09:00', '10:00'],
    ]);
  });
});

describe('whom a pasted row is for', () => {
  const whom = (cell: string) => {
    const { draft, wrong } = rowOf('From\tWho\tWhat', `1/12/2026\t${cell}\tCall`);
    return wrong.length > 0 ? wrong : draft.whom;
  };

  it('is one person or several, by whole names and short ones, or the whole team', () => {
    expect(whom('Avery Example')).toEqual([AVERY.id]);
    expect(whom('renee')).toEqual([RENEE.id]);
    expect(whom('Okafor, Blake')).toEqual([BLAKE.id]);
    expect(whom('Avery & Blake O; RT and Avery')).toEqual([AVERY.id, BLAKE.id, RENEE.id]);
    expect(whom('Everyone')).toBe('team');
    expect(whom('')).toBe('team');
  });

  it('is nobody the portal would have to guess', () => {
    expect(whom('Blake')).toEqual([
      'More than one person is called "Blake": write the whole name.',
    ]);
    expect(whom('Avery, Casey')).toEqual(['Nobody on the team is called "Casey".']);
  });
});

describe('what a pasted row is', () => {
  const kind = (cell: string, title = 'Something') =>
    draftOf('From\tKind\tWhat\tWho', `1/12/2026\t${cell}\t${title}\tAvery`).kind;

  it('is what its column says, or else its own words', () => {
    expect(kind('Annual meeting')).toBe('annual_meeting');
    expect(kind('Trip')).toBe('travel');
    expect(kind('Deadline')).toBe('other');
    expect(kind('', 'AGM of Sample Growth Partners')).toBe('annual_meeting');
    expect(kind('', 'PTO')).toBe('away');
    expect(kind('', 'Kick-off meeting')).toBe('meeting');
    expect(kind('', 'Holiday lunch')).toBe('meeting');
    expect(kind('', 'Papers for the bank')).toBe('other');
  });

  it('takes over of time away only who and when', () => {
    const headings = 'From\tTo\tWho\tKind\tWhat\tPlace\tNote';
    expect(
      rowOf(headings, '1/12/2026\t1/16/2026\tAvery\tVacation\tA family matter\tHome\tCall me'),
    ).toMatchObject({
      draft: { kind: 'away', title: '', place: '', note: '', whom: [AVERY.id] },
      wrong: [],
    });
    expect(wrongOf(headings, '1/12/2026\t\t\tVacation')).toEqual([
      'Say who is away, or write "everyone" for a day off of the whole team.',
    ]);
  });

  it('needs words, and not too many', () => {
    expect(wrongOf('From\tWhat', '1/12/2026\t')).toEqual(['Say what it is.']);
    expect(wrongOf('From\tWhat', `1/12/2026\t${'a'.repeat(201)}`)).toEqual([
      'What has more than 200 letters.',
    ]);
  });
});

describe('a pasted row that is there already', () => {
  it('is not added again, from the rows or from the schedule', () => {
    const { rows } = read(
      'From\tWho\tWhat',
      '1/12/2026\tAvery\tCall',
      '1/12/2026\tAvery Example\tcall',
      '1/13/2026\tAvery\tCall',
      '1/14/2026\tAvery\tPTO',
    );
    const sameAbove = 'It says the same as row 2.';
    expect(rows.map(({ again }) => again)).toEqual([null, sameAbove, null, null]);
    const there = [
      calendarEntry({
        kind: 'team',
        what: 'meeting',
        on: '2026-01-13',
        people: [AVERY.id],
        facts: { text: 'Call' },
      }),
      calendarEntry({
        kind: 'team',
        what: 'away',
        on: '2026-01-14',
        people: [AVERY.id],
        facts: { text: 'Skiing' },
      }),
    ];
    const onSchedule = 'It is on the schedule already.';
    const marked = notYetThere(rows, there);
    expect(marked.map(({ again }) => again)).toEqual([null, sameAbove, onSchedule, onSchedule]);
    expect(marked.filter(isRight).map(({ row }) => row)).toEqual([2]);
    // Somebody else at that hour, or another day of it, is something else.
    const other = there.map((entry) => ({ ...entry, people: [RENEE.id] }));
    expect(notYetThere(rows, other).filter(isRight)).toHaveLength(3);
  });

  it('is looked for in the years the rows fall in, and in no other', () => {
    const { rows } = read(
      'From\tWhat',
      '3/31/2027\tCall',
      '4/1/2026\tCall',
      'soon\tCall',
      '4/2/2027\tCall',
    );
    expect(monthsPasted(rows)).toEqual(['2026-04', '2027-04']);
    expect(monthsPasted([])).toEqual([]);
  });
});
