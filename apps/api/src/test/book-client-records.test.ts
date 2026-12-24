import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { clientList, RELATION_KINDS, problemDetails } from '@pb/contracts';
import type { BookEntryBody, BookKind, BookRecord, BookValues } from '@pb/contracts';
import { bookField, clientTerms } from '@pb/validation';
import {
  CLIENT,
  bookAs,
  changesOf,
  effectsOf,
  eventsOf,
  problemsOf,
  rowsReader,
  smallBook,
  takeAndApprove,
} from './book-kit.js';
import type { BookAs, GivenRow } from './book-kit.js';
import { clientRows, SCHOOL } from './client-rows.js';
import { startHarness } from './harness.js';
import type { Harness } from './harness.js';

/*
 * What investor relations keeps of its clients (decision 0041 D40): people, meetings and calls,
 * requests, reporting needs, special terms, interest, key dates and answered questions, from a
 * file or a form.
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

const given = (kind: BookKind, values: BookValues): GivenRow => ({ kind, values });
const of = async (kind: BookKind, client?: string): Promise<BookRecord[]> =>
  (await ops.records(kind)).items.filter(
    ({ values }) => client === undefined || values.client === client,
  );
const only = async (kind: BookKind, client?: string): Promise<BookRecord> => {
  const [one, ...more] = await of(kind, client);
  if (one === undefined || more.length > 0) throw new Error(`${kind}: not one record`);
  return one;
};

const refusal = async (body: BookEntryBody): Promise<string[]> => {
  const { errors } = problemDetails.parse((await ops.post('entries', body).expect(400)).body);
  return (errors ?? []).map((e) => `${e.path}: ${e.message}`);
};

describe('a filled workbook of investor relations', () => {
  it('gives each row its record, with everything it says', async () => {
    const staged = await ops.take(clientRows, undefined, 'investors.xlsx');
    expect(problemsOf(staged.rows)).toEqual([]);
    expect(staged.rows.flatMap((row) => row.findings)).toEqual([]);
    expect(effectsOf(staged.rows)).toEqual(clientRows.map(() => 'new'));
    expect(staged.rows.map(({ title }) => title)).toEqual([
      SCHOOL,
      `Kim Example, ${SCHOOL}`,
      `What the next vehicle will buy, ${SCHOOL}, Call, Sep 16, 2024`,
      `The fees of the last three years, ${SCHOOL}, Sep 18, 2024`,
      `${SCHOOL}, Quarterly report, Sample Beach Co-Invest I`,
      `A management fee of 0.75%, ${SCHOOL}, Fees`,
      `Sample Beach III, ${SCHOOL}, First talk`,
      `Meeting of their committee, ${SCHOOL}, Mar 10, 2025`,
      'How do you value a company?',
    ]);
    await ops.command(staged.id, { command: 'approve' });
    for (const { kind, values } of clientRows) {
      const record = kind === 'client_answer' ? await only(kind) : await only(kind, SCHOOL);
      expect(record.values, kind).toEqual(values);
      expect(record.source).toMatch(/^investors\.xlsx, row \d+ of /);
    }
  });

  it('is on record when it comes again, and changes what it says anew', async () => {
    const again = clientRows.map((row) =>
      row.kind === 'client_request'
        ? {
            ...row,
            values: {
              ...row.values,
              status: 'client_request_status.answered',
              answeredOn: '2024-09-25',
            },
          }
        : row,
    );
    const staged = await ops.take(again);
    expect(problemsOf(staged.rows)).toEqual([]);
    expect(effectsOf(staged.rows)).toEqual(
      clientRows.map(({ kind }) => (kind === 'client_request' ? 'changed' : 'unchanged')),
    );
    expect(changesOf(staged.rows.find(({ kind }) => kind === 'client_request'))).toEqual([
      'Status: client_request_status.open to client_request_status.answered',
      'Answered on: none to 2024-09-25',
    ]);
    await ops.command(staged.id, { command: 'approve' });
    expect((await only('client_request', SCHOOL)).values).toMatchObject({
      status: 'client_request_status.answered',
      answeredOn: '2024-09-25',
    });
  });

  it('has room for the longest name and the longest text a cell is read as, in every field', async () => {
    const LONGEST: Partial<Record<string, number>> = { name: 300, text: 4000 };
    const client = 'Sample Trust with much to say';
    const rows = clientRows.map(({ kind, values }) =>
      given(
        kind,
        Object.fromEntries(
          Object.entries(values).map(([key, value]) => {
            const long = LONGEST[bookField(kind, key)?.type ?? ''];
            if (key === 'client') return [key, client];
            if (key === 'alsoKnownAs') return [key, null];
            if (long === undefined || value === null) return [key, value];
            return [key, value.padEnd(long, ' and more').slice(0, long - 1) + '.'];
          }),
        ),
      ),
    );
    const staged = await ops.take(rows);
    expect(problemsOf(staged.rows)).toEqual([]);
    await ops.command(staged.id, { command: 'approve' });
    for (const { kind, values } of rows)
      expect(
        (await of(kind, kind === 'client_answer' ? undefined : client)).map((r) => r.values),
        kind,
      ).toContainEqual(values);
  });

  it('reads the names a client goes by, in the sheets after it too', async () => {
    const [school] = await of('client', SCHOOL);
    const staged = await ops.take([
      given('client_date', { client: 'SSE', subject: 'End of their year', date: '2025-06-30' }),
    ]);
    expect(problemsOf(staged.rows)).toEqual([]);
    expect(staged.rows[0]?.links).toMatchObject([
      { party: 'client', name: 'SSE', recordId: school?.id },
    ]);
  });
});

describe('one record of a client', () => {
  it('is listed for its client alone where that is asked', async () => {
    const ask = async (kind: BookKind, client: string): Promise<number> =>
      (await ops.records(kind, `?client=${client}`)).items.length;
    const [school] = await of('client', SCHOOL);
    const [other] = await of('client', CLIENT);
    const [mine, theirs] = [school?.id ?? '', other?.id ?? ''];
    await ops.enter({
      kind: 'client_meeting',
      values: {
        client: CLIENT,
        date: '2024-09-16',
        contactKind: 'client_contact_kind.call',
        subject: 'What the next vehicle will buy',
      },
    });
    expect([await ask('client_meeting', mine), await ask('client_meeting', theirs)]).toEqual([
      1, 1,
    ]);
    expect([await ask('client_person', mine), await ask('client_person', theirs)]).toEqual([1, 0]);
    // Of no client: nothing of it is one client's.
    expect(await ask('client_answer', mine)).toBe(0);
  });

  it('tells the list of clients who is a prospect, and who has no status', async () => {
    const said = async (): Promise<Record<string, string | null>> => {
      const { body } = await h
        .http()
        .get('/api/v1/clients')
        .set('authorization', h.as('operations'))
        .expect(200);
      return Object.fromEntries(
        clientList.parse(body).items.map(({ name, status }) => [name, status]),
      );
    };
    const [other] = await of('client', CLIENT);
    expect(await said()).toMatchObject({ [CLIENT]: null });
    await ops.enter({
      kind: 'client',
      recordId: other?.id ?? '',
      values: { status: 'client_status.prospect' },
    });
    expect(await said()).toMatchObject({ [CLIENT]: 'client_status.prospect' });
  });

  it('has an event that names what was changed, and nothing of what it says', async () => {
    const { id } = await only('client_person', SCHOOL);
    await ops.enter({
      kind: 'client_person',
      recordId: id,
      values: { phone: '+1 312 555 0199' },
    });
    const events = await eventsOf(h, id);
    expect(events.map(({ action, entity }) => `${action} ${entity}`)).toEqual([
      'client_person.create rel.client_person',
      'client_person.update rel.client_person',
    ]);
    expect(events[1]?.details).toMatchObject({ fields: ['phone'] });
    expect(JSON.stringify(events)).not.toMatch(/312 555|Kim|advisers/);
  });

  it('stays with its client, and two people are two addresses', async () => {
    const { id } = await only('client_person', SCHOOL);
    expect(
      await refusal({ kind: 'client_person', recordId: id, values: { client: CLIENT } }),
    ).toEqual([
      "values.client: This is kept of Sample School Endowment. Add another client's as a new one.",
    ]);
    const staged = await ops.take([
      given('client_person', {
        fullName: 'Kim Example',
        client: SCHOOL,
        email: 'kim@school.example',
      }),
      given('client_person', { fullName: 'KIM EXAMPLE', client: SCHOOL, title: 'Head' }),
    ]);
    expect(staged.rows[0]?.effect).toBe('new');
    expect(staged.rows[0]?.findings.map(({ message }) => message)).toEqual([
      'Kim Example is on record with another email address, so this adds a second person. If it is one person, leave this row out and change the address in their form.',
    ]);
  });
});

describe('the words to choose from', () => {
  it('stand in the database as the workbook has them', async () => {
    const domains = [...new Set(clientTerms().map(({ domain }) => domain))];
    const kept = await h.runtime.db.query<{ domain: string; code: string; label: string }>(
      `select domain, code, label from core.taxonomy_term
        where domain = any($1::text[]) order by domain, sort_order`,
      [domains],
    );
    const inOrder = [...clientTerms()].sort((a, b) =>
      a.domain < b.domain ? -1 : a.domain > b.domain ? 1 : 0,
    );
    expect(kept).toEqual(inOrder);
  });

  it('are for kinds the book lists, each with its records', async () => {
    for (const kind of RELATION_KINDS) expect((await of(kind)).length, kind).toBeGreaterThan(0);
  });
});
