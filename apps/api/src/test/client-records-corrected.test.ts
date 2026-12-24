import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { BookKind, BookRecord, BookValues } from '@pb/contracts';
import { bookAs, eventsOf, rowsReader, smallBook, takeAndApprove } from './book-kit.js';
import type { BookAs, GivenRow } from './book-kit.js';
import { doublesAs, idOf, settle } from './doubles-kit.js';
import { startHarness } from './harness.js';
import type { Harness } from './harness.js';
import { takeBackAs, takeItBack } from './take-back-kit.js';

/*
 * What investor relations keeps of its clients (decision 0041 D40) when two clients are one, when a
 * file or a form is taken back, and on the audit trail.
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

const rowsFor = (
  client: string,
  rows: readonly (readonly [kind: BookKind, values: BookValues])[],
): GivenRow[] => rows.map(([kind, values]) => ({ kind, values: { client, ...values } }));
const of = async (kind: BookKind, client: string): Promise<BookRecord[]> =>
  (await ops.records(kind, '?limit=200')).items.filter(({ values }) => values.client === client);
const only = async (kind: BookKind, client: string): Promise<BookRecord> => {
  const [one, ...more] = await of(kind, client);
  if (one === undefined || more.length > 0) throw new Error(`${kind} of ${client}: not one record`);
  return one;
};
const pairOf = async (stays: string, leaves: string) =>
  ['client', await idOf(h, 'client', stays), await idOf(h, 'client', leaves)] as const;

describe('two clients that are one', () => {
  it('keep what only the one that closes says of itself, and get it back when they part', async () => {
    const [stays, leaves] = ['Alder Trust (Sample)', 'Birch Endowment (Sample)'];
    const said = {
      status: 'client_status.prospect',
      investorType: 'investor_type.endowment',
      city: 'Chicago',
      country: 'US',
      lookedAfterBy: 'Robin Sample',
      standIn: 'Alex Trial',
      consultant: 'Example Advisers',
      fiscalYearEnd: 'June 30',
      reportingCurrency: 'EUR',
      smallestCommitment: '5000000.00',
      largestCommitment: '20000000.00',
      investsIn: 'Co-investments',
      howTheyDecide: 'The board meets in March.',
      noMarketing: 'true',
      note: 'Wants no calls on Fridays.',
      source: 'Client list.xlsx, row 4',
    };
    await takeAndApprove(ops, [
      ...rowsFor(stays, [['client', {}]]),
      ...rowsFor(leaves, [['client', said]]),
    ]);
    const pair = await pairOf(stays, leaves);
    await settle(h, pair);
    expect((await only('client', stays)).values).toMatchObject(said);
    const events = await eventsOf(h, pair[1]);
    expect(events.map(({ action }) => action)).toContain('record.join');
    expect(JSON.stringify(events)).not.toMatch(/Robin|Alex|Advisers|March|Fridays|row 4/);
  });

  it('are asked which counts where both say something else', async () => {
    const [stays, leaves] = ['Cedar Pension (Sample)', 'Dogwood Insurance (Sample)'];
    await takeAndApprove(ops, [
      ...rowsFor(stays, [
        ['client', { status: 'client_status.prospect', noMarketing: 'false', city: 'Boston' }],
      ]),
      ...rowsFor(leaves, [
        ['client', { status: 'client_status.client', noMarketing: 'true', note: 'No marketing.' }],
      ]),
    ]);
    const pair = await pairOf(stays, leaves);
    const { fields } = await doublesAs(h, 'ops.one').show(pair);
    expect(fields.map(({ field, takes, choice }) => [field, takes, choice])).toEqual([
      ['status', false, 'status'],
      ['noMarketing', false, 'noMarketing'],
      ['note', true, null],
      ['city', false, null],
    ]);
    await settle(h, pair, { takes: ['noMarketing'] });
    expect((await only('client', stays)).values).toMatchObject({
      status: 'client_status.prospect',
      noMarketing: 'true',
      note: 'No marketing.',
      city: 'Boston',
    });
  });

  it('are told which person of both has to be settled first', async () => {
    const [stays, leaves] = ['Elm Foundation (Sample)', 'Fir University (Sample)'];
    const kim = { fullName: 'Kim Example', email: 'kim@elm.example' };
    await takeAndApprove(ops, [
      ...rowsFor(stays, [
        ['client', {}],
        ['client_person', { ...kim, title: 'Partner' }],
      ]),
      ...rowsFor(leaves, [
        ['client', {}],
        ['client_person', { ...kim, title: 'Head of private equity' }],
      ]),
    ]);
    const { stops } = await doublesAs(h, 'ops.one').show(await pairOf(stays, leaves));
    expect(stops).toEqual([
      'They say two different things of one person (Kim Example). Correct the one that is wrong, then join them.',
    ]);
  });
});

describe('taking back', () => {
  const client = 'Ginkgo Plan (Sample)';

  it('names what leaves, each by its own name', async () => {
    const file = await takeAndApprove(ops, [
      ...rowsFor(client, [
        ['client', { lookedAfterBy: 'Robin Sample' }],
        ['client_person', { fullName: 'Kim Example', email: 'kim@ginkgo.example' }],
        [
          'client_request',
          {
            askedOn: '2025-03-03',
            subject: 'Fee schedule',
            status: 'client_request_status.open',
          },
        ],
        [
          'client_meeting',
          {
            date: '2025-03-04',
            contactKind: 'client_contact_kind.call',
            subject: 'Quarterly update',
            nextStepBy: 'Robin Sample',
          },
        ],
      ]),
      { kind: 'client_answer', values: { question: 'Who decides?', answer: 'The committee.' } },
    ]);
    const { leaves } = await takeBackAs(h, 'ops.one').show(file.id);
    expect(leaves.flatMap(({ titles }) => titles).sort()).toEqual(
      ['Fee schedule', client, 'Kim Example', 'Quarterly update', 'Who decides?'].sort(),
    );
  });

  it.each<[BookKind, BookValues, string]>([
    ['client', { lookedAfterBy: 'Alex Trial' }, 'Looked after by'],
    ['client_meeting', { nextStepBy: 'Alex Trial' }, 'Next step by'],
  ])('names what goes back to what it was: %s', async (kind, values, label) => {
    const { id } = await only(kind, client);
    const form = await ops.enter({ kind, recordId: id, values });
    const { goesBack } = await takeBackAs(h, 'ops.one').show(form.id);
    expect(goesBack.flatMap(({ changes }) => changes)).toEqual([
      { label, now: 'Alex Trial', before: 'Robin Sample' },
    ]);
  });
});

describe('taking back a form whose address somebody else has by now', () => {
  it('is refused with the reason before anybody approves it', async () => {
    const client = 'Juniper Trust (Sample)';
    const office = 'office@juniper.example';
    await takeAndApprove(
      ops,
      rowsFor(client, [
        ['client', {}],
        ['client_person', { fullName: 'Kim Example', email: office }],
      ]),
    );
    const { id } = await only('client_person', client);
    const form = await ops.enter({
      kind: 'client_person',
      recordId: id,
      values: { email: 'kim@juniper.example' },
    });
    await ops.enter({
      kind: 'client_person',
      values: { client, fullName: 'Alex Trial', email: office },
    });
    const { digest } = await takeBackAs(h, 'ops.one').show(form.id);
    const answer = await takeBackAs(h, 'ops.one').send(form.id, {
      command: 'ask',
      digest,
      reason: 'The new address was wrong.',
    });
    expect([answer.status, (answer.body as { detail?: string }).detail]).toEqual([
      422,
      `Kim Example cannot go back to the email ${office}: Alex Trial has it by now. Correct that first, then take this file back.`,
    ]);
  });
});

describe('the audit trail', () => {
  it('names what changed of a client and its people, and never the words', async () => {
    const client = 'Hazel Trust (Sample)';
    await takeAndApprove(ops, [
      ...rowsFor(client, [
        [
          'client',
          { city: 'Chicago', note: 'Is on leave until May.', lookedAfterBy: 'Robin Sample' },
        ],
        [
          'client_person',
          { fullName: 'Kim Example', email: 'kim@hazel.example', phone: '+1 312 555 0101' },
        ],
        [
          'client_request',
          {
            askedOn: '2025-03-03',
            subject: 'Fee schedule',
            status: 'client_request_status.open',
            note: 'Sounded cross.',
          },
        ],
      ]),
      {
        kind: 'client_answer',
        values: { question: 'Who sets a price?', answer: 'The committee.' },
      },
    ]);
    const answer = (await ops.records('client_answer', '?limit=200')).items.find(
      ({ values }) => values.question === 'Who sets a price?',
    );
    const changed: [BookKind, string, BookValues][] = [
      [
        'client',
        (await only('client', client)).id,
        { city: 'Boston', note: 'Is back from leave.' },
      ],
      ['client_person', (await only('client_person', client)).id, { phone: '+1 312 555 0102' }],
      ['client_request', (await only('client_request', client)).id, { note: 'Was calm again.' }],
      ['client_answer', answer?.id ?? '', { answer: 'The board.' }],
    ];
    for (const [kind, recordId, values] of changed) {
      const form = await ops.enter({ kind, recordId, values });
      await takeItBack(h, form.id);
    }
    const events = (await Promise.all(changed.map(([, id]) => eventsOf(h, id)))).flat();
    expect(JSON.stringify(events)).not.toMatch(
      /312 555|Kim|Robin|hazel\.example|leave|cross|calm|committee|board/,
    );
    const ofClient = events.filter(({ entity }) => entity === 'core.client');
    expect(ofClient.map(({ action, details }) => [action, details])).toEqual([
      [
        'client.create',
        expect.objectContaining({
          city: { before: null, after: 'Chicago' },
          fields: ['lookedAfterBy', 'note'],
        }),
      ],
      [
        'client.update',
        expect.objectContaining({ city: { before: 'Chicago', after: 'Boston' }, fields: ['note'] }),
      ],
      [
        'record.put_back',
        expect.objectContaining({ city: { before: 'Boston', after: 'Chicago' } }),
      ],
    ]);
  });
});
