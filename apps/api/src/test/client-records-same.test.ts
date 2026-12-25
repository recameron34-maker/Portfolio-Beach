import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { BookKind, BookValues } from '@pb/contracts';
import {
  bookAs,
  changesOf,
  effectsOf,
  problemsOf,
  rowsReader,
  smallBook,
  takeAndApprove,
} from './book-kit.js';
import type { BookAs, GivenRow } from './book-kit.js';
import { startHarness } from './harness.js';
import type { Harness } from './harness.js';

/*
 * When two rows are one record of a client and when they are two (decision 0041 D40): in one file,
 * in the same file loaded again, and in a file that says it anew.
 */

let h: Harness;
let ops: BookAs;
beforeAll(async () => {
  h = await startHarness({ emptyBook: true, bookReader: rowsReader });
  ops = bookAs(h, 'ops.one');
  await takeAndApprove(ops, smallBook);
});
afterAll(async () => {
  await h.close();
});

const [FIRST, SECOND] = ['Sample Beach Co-Invest I', 'Sample Beach Co-Invest II'];
const OPEN = 'client_request_status.open';
const ANSWERED = 'client_request_status.answered';

/** The rows of one client, each named by its kind and what it says. */
type Row = readonly [kind: BookKind, values: BookValues];
const rowsFor = (client: string, rows: readonly Row[]): GivenRow[] =>
  rows.map(([kind, values]) => ({ kind, values: { client, ...values } }));

/** What is on record of a kind for a client, by the fields asked for. */
const held = async (kind: BookKind, client: string, ...fields: string[]): Promise<string[]> =>
  (await ops.records(kind, '?limit=200')).items
    .filter(({ values }) => values.client === client)
    .map(({ values }) => fields.map((field) => values[field] ?? '-').join(' | '))
    .sort();

const load = async (client: string, rows: readonly Row[]) =>
  takeAndApprove(ops, rowsFor(client, rows));
/** What a file with these rows would do, without adding it. */
const read = async (client: string, rows: readonly Row[]) => ops.take(rowsFor(client, rows));

describe('two rows of a file about one record, of which only the second is approved', () => {
  it.each<{ what: string; client: string; rows: readonly Row[]; fields: string[]; is: string }>([
    {
      what: 'a request that was answered since',
      client: 'Alder Trust (Sample)',
      rows: [
        ['client_request', { askedOn: '2025-03-03', subject: 'Fee schedule', status: OPEN }],
        [
          'client_request',
          {
            askedOn: '2025-03-03',
            subject: 'Fee schedule',
            status: ANSWERED,
            answeredOn: '2025-03-10',
          },
        ],
      ],
      fields: ['status', 'answeredOn'],
      is: `${ANSWERED} | 2025-03-10`,
    },
    {
      what: 'a person whose name is written otherwise',
      client: 'Birch Trust (Sample)',
      rows: [
        ['client_person', { fullName: 'Dana Example', email: 'dana@birch.example' }],
        [
          'client_person',
          { fullName: 'DANA EXAMPLE', email: 'dana@birch.example', title: 'Partner' },
        ],
      ],
      fields: ['fullName', 'title'],
      is: 'DANA EXAMPLE | Partner',
    },
    {
      what: 'a person with another number',
      client: 'Cherry Trust (Sample)',
      rows: [
        ['client_person', { fullName: 'Kim Example', phone: '+1 312 555 0101' }],
        ['client_person', { fullName: 'Kim Example', phone: '+1 312 555 0102' }],
      ],
      fields: ['fullName', 'phone'],
      is: 'Kim Example | +1 312 555 0102',
    },
    {
      what: 'the client itself',
      client: 'Dogwood Trust (Sample)',
      rows: [
        ['client', { status: 'client_status.prospect' }],
        ['client', { status: 'client_status.client', city: 'Chicago' }],
      ],
      fields: ['status', 'city'],
      is: 'client_status.client | Chicago',
    },
  ])('adds what the second says: $what', async ({ client, rows, fields, is }) => {
    const [kind = 'client'] = rows[0] ?? [];
    const its: readonly Row[] = kind === 'client' ? [] : [['client', {}]];
    const staged = await read(client, [...its, ...rows]);
    const chosen = [...staged.rows.slice(0, its.length), ...staged.rows.slice(-1)];
    const answer = await ops.post(`files/${staged.id}/commands`, {
      command: 'approve',
      rowIds: chosen.map(({ id }) => id),
    });
    expect([answer.status, (answer.body as { detail?: string }).detail]).toEqual([200, undefined]);
    expect(await held(kind, client, ...fields)).toEqual([is]);
  });
});

describe('what tells two records of a client apart', () => {
  it('is the vehicle they are about', async () => {
    const client = 'Elm Trust (Sample)';
    const rows = [FIRST, SECOND].flatMap((about): Row[] => [
      ['client_request', { askedOn: '2025-03-03', subject: 'Tax documents', about, status: OPEN }],
      ['client_date', { subject: 'Annual meeting', date: '2025-05-20', about }],
      [
        'client_meeting',
        {
          date: '2025-03-04',
          contactKind: 'client_contact_kind.call',
          subject: 'Quarterly update',
          about,
        },
      ],
    ]);
    await load(client, [['client', {}], ...rows]);
    for (const kind of ['client_request', 'client_date', 'client_meeting'] as const)
      expect(await held(kind, client, 'about'), kind).toEqual([FIRST, SECOND]);
    expect(effectsOf((await read(client, rows)).rows)).toEqual(rows.map(() => 'unchanged'));
  });

  it('is a figure to its last decimal', async () => {
    const client = 'Fir Trust (Sample)';
    const topic = 'client_term_topic.fees';
    await load(client, [
      ['client', {}],
      ['client_term', { topic, subject: 'A management fee of 1.5%' }],
      ['client_term', { topic, subject: 'A management fee of 15%' }],
      ['client_term', { topic, subject: 'A break from $1,000,000 on' }],
    ]);
    const again = await read(client, [
      ['client_term', { topic, subject: 'a management fee of 1.5 %' }],
      ['client_term', { topic, subject: 'A break from $1000000 on.' }],
    ]);
    expect(await held('client_term', client, 'subject')).toHaveLength(3);
    expect(again.rows.map(({ effect }) => effect)).not.toContain('new');
  });

  describe('of a report they get', () => {
    const report = (goesTo: string, form: string, daysAfter = '45'): Row => [
      'client_report',
      {
        reportKind: 'client_report_kind.quarterly_report',
        howOften: 'client_how_often.quarterly',
        form: `client_report_form.${form}`,
        goesTo,
        daysAfter,
      },
    ];
    const client = 'Hazel Trust (Sample)';
    const all = [
      report('Kim Example', 'pdf'),
      report('Alex Trial at Example Advisers', 'pdf'),
      report('Kim Example', 'excel'),
    ];
    const onRecord = () => held('client_report', client, 'goesTo', 'form', 'daysAfter');
    const three = [
      'Alex Trial at Example Advisers | client_report_form.pdf | 45',
      'Kim Example | client_report_form.excel | 45',
      'Kim Example | client_report_form.pdf | 45',
    ];

    it('is who gets it, and in a file also the form', async () => {
      await load(client, [['client', {}], ...all]);
      expect(await onRecord()).toEqual(three);
    });

    it('is the same when the file comes again, or a part of it', async () => {
      expect(effectsOf((await read(client, all)).rows)).toEqual(all.map(() => 'unchanged'));
      expect(effectsOf((await read(client, all.slice(1).reverse())).rows)).toEqual([
        'unchanged',
        'unchanged',
      ]);
    });

    it('is not one more person who gets it, or another form for the same one', async () => {
      const [first, second] = all;
      const anew = await read(client, [
        report('Kim Example; Pat Sample', 'word'),
        ...[first, second].flatMap((row) => (row === undefined ? [] : [row])),
      ]);
      expect(effectsOf(anew.rows)).toEqual(['changed', 'unchanged', 'unchanged']);
      expect(changesOf(anew.rows[0])).toEqual([
        'Form: client_report_form.excel to client_report_form.word',
        'Goes to: Kim Example to Kim Example; Pat Sample',
      ]);
    });

    it('never lets one replace that of another person', async () => {
      await load(client, [report('Robin Sample', 'pdf', '30')]);
      expect(await onRecord()).toEqual(
        [...three, 'Robin Sample | client_report_form.pdf | 30'].sort(),
      );
    });
  });

  it('is the time of the year of a yearly date, which moves on by itself', async () => {
    const client = 'Ivy Trust (Sample)';
    const committee = (date: string, repeats = 'yearly'): Row => [
      'client_date',
      { subject: 'Their committee meets', date, repeats: `client_date_repeats.${repeats}` },
    ];
    const dates = () => held('client_date', client, 'date');
    await load(client, [['client', {}], committee('2024-03-10'), committee('2024-09-09')]);
    expect(await dates()).toEqual(['2024-03-10', '2024-09-09']);
    await load(client, [committee('2025-09-08'), committee('2025-03-17')]);
    expect(await dates()).toEqual(['2025-03-17', '2025-09-08']);
    // One that comes once is another date in another year.
    await load(client, [
      ['client_date', { subject: 'Annual meeting', date: '2024-05-20' }],
      ['client_date', { subject: 'Annual meeting', date: '2025-05-19' }],
    ]);
    expect(await dates()).toEqual(['2024-05-20', '2025-03-17', '2025-05-19', '2025-09-08']);
  });
});

describe('the people of a client', () => {
  it('are two with one address, and the second is added without it', async () => {
    const client = 'Juniper Trust (Sample)';
    const people: Row[] = [
      ['client_person', { fullName: 'Kim Example', email: 'office@juniper.example' }],
      [
        'client_person',
        { fullName: 'Alex Trial', email: 'office@juniper.example', title: 'Analyst' },
      ],
    ];
    const { rows } = await read(client, [['client', {}], ...people]);
    await load(client, [['client', {}], ...people]);
    const both = ['Alex Trial | -', 'Kim Example | office@juniper.example'];
    expect(await held('client_person', client, 'fullName', 'email')).toEqual(both);
    expect(rows[2]?.findings).toEqual([
      expect.objectContaining({
        code: 'shared_address',
        severity: 'warning',
        field: 'email',
        message:
          'The address office@juniper.example is that of Kim Example, so Alex Trial is kept without one. If the two are one person, leave this row out and change the name in their form.',
      }),
    ]);
    for (const again of [people, people.slice(1)])
      expect(effectsOf((await read(client, again)).rows)).toEqual(again.map(() => 'unchanged'));
  });

  it.each([
    ['Kim R. Example', 'Laurel Trust (Sample)'],
    ['Example, Kim', 'Magnolia Pension (Sample)'],
    ['K. Example', 'Nutmeg Endowment (Sample)'],
    ['Dr. Kim Example', 'Olive Foundation (Sample)'],
    ['Kimberly Example', 'Poplar Insurance (Sample)'],
  ])('are one with one address, however the name is written: %s', async (fullName, client) => {
    const email = 'kim@one.example';
    await load(client, [
      ['client', {}],
      ['client_person', { fullName: 'Kim Example', email }],
    ]);
    await load(client, [['client_person', { fullName, email, title: 'Partner' }]]);
    expect(await held('client_person', client, 'email', 'title')).toEqual([`${email} | Partner`]);
  });

  it('are asked about where a name alone is that of two', async () => {
    const client = 'Maple Trust (Sample)';
    await load(client, [
      ['client', {}],
      ['client_person', { fullName: 'Kim Example', email: 'kim@maple.example' }],
      ['client_person', { fullName: 'Kim Example', email: 'kim@advisers.example' }],
    ]);
    const staged = await read(client, [
      ['client_person', { fullName: 'Kim Example', phone: '+1 312 555 0133' }],
    ]);
    expect(problemsOf(staged.rows)).toEqual([
      expect.stringContaining(
        'Two people of this client are called Kim Example. Give the email address of the one this is about.',
      ),
    ]);
  });
});
