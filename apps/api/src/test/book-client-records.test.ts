import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { RELATION_KINDS, problemDetails } from '@pb/contracts';
import type { BookEntryBody, BookKind, BookRecord, BookValues } from '@pb/contracts';
import { clientTerms } from '@pb/validation';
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

const SCHOOL = 'Sample School Endowment';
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

/** One row of every sheet, with every column of it filled. */
const WORKBOOK: readonly GivenRow[] = [
  given('client', {
    client: SCHOOL,
    alsoKnownAs: 'SSE; School Endowment',
    status: 'client_status.prospect',
    investorType: 'investor_type.endowment',
    city: 'Chicago',
    country: 'US',
    lookedAfterBy: 'Robin Sample',
    standIn: 'Alex Trial',
    consultant: 'Example Advisers',
    fiscalYearEnd: 'June 30',
    reportingCurrency: 'USD',
    smallestCommitment: '5000000.00',
    largestCommitment: '20000000.00',
    investsIn: 'Co-investments; Funds',
    howTheyDecide: 'The committee meets in March and September.',
    noMarketing: 'false',
    note: 'Knows us from a conference.',
    source: 'Client list.xlsx, row 4',
  }),
  given('client_person', {
    fullName: 'Kim Example',
    client: SCHOOL,
    firm: 'Example Advisers',
    title: 'Partner',
    role: 'client_person_role.consultant',
    email: 'kim@advisers.example',
    phone: '+1 312 555 0100',
    city: 'Chicago',
    advisoryCommittees: 'Sample Beach Co-Invest I',
    prefers: 'client_prefers.email',
    stillThere: 'true',
    leftOn: null,
    note: 'Copies in the office.',
    source: 'Mail of 2024-09-16, second quarter',
  }),
  given('client_meeting', {
    client: SCHOOL,
    date: '2024-09-16',
    contactKind: 'client_contact_kind.call',
    theirPeople: 'Kim Example',
    ourPeople: 'Robin Sample',
    about: 'Sample Beach III',
    subject: 'What the next vehicle will buy',
    nextStep: 'Send the first look',
    nextStepBy: 'Robin Sample',
    nextStepDue: '2024-10-01',
    source: 'Calendar, 2024-09-16',
  }),
  given('client_request', {
    client: SCHOOL,
    askedOn: '2024-09-18',
    subject: 'The fees of the last three years',
    requestKind: 'client_request_kind.figures',
    askedBy: 'Kim Example',
    about: 'Sample Beach Co-Invest I',
    due: '2024-09-30',
    status: 'client_request_status.open',
    answeredOn: null,
    handledBy: 'Robin Sample',
    note: 'Wants it as a table.',
    source: 'Mail of 2024-09-18, fees',
  }),
  given('client_report', {
    client: SCHOOL,
    reportKind: 'client_report_kind.quarterly_report',
    about: 'Sample Beach Co-Invest I',
    howOften: 'client_how_often.quarterly',
    daysAfter: '60',
    form: 'client_report_form.pdf',
    inCurrency: 'EUR',
    feesBasis: 'client_fees_basis.after_fees',
    goesTo: 'Kim Example',
    wishes: 'One page on what changed.',
    source: 'Reporting list.xlsx, row 9',
  }),
  given('client_term', {
    client: SCHOOL,
    about: 'Sample Beach Co-Invest I',
    topic: 'client_term_topic.fees',
    subject: 'A management fee of 0.75%',
    toDo: 'Check it each year',
    due: '2025-01-31',
    agreedOn: '2021-03-31',
    endsOn: '2031-03-31',
    note: 'From the letter of the first closing.',
    source: 'Side letter.pdf, page 2',
  }),
  given('client_interest', {
    client: SCHOOL,
    about: 'Sample Beach III',
    stage: 'client_interest_stage.first_talk',
    likelyAmount: '10000000.00',
    inCurrency: 'USD',
    howSure: 'client_how_sure.our_estimate',
    decisionExpected: '2025-03-15',
    nextStep: 'Send the first look',
    nextStepDue: '2024-10-01',
    whyDeclined: null,
    note: 'Would want a fee break.',
    source: 'Calendar, 2024-09-16',
  }),
  given('client_date', {
    client: SCHOOL,
    subject: 'Meeting of their committee',
    date: '2025-03-10',
    repeats: 'client_date_repeats.yearly',
    about: null,
    note: 'Papers are due two weeks before.',
    source: 'Mail of 2024-09-18, fees',
  }),
  given('client_answer', {
    question: 'How do you value a company?',
    answer: 'Each quarter, from what its owner reports, by our own policy.',
    topic: 'client_answer_topic.performance',
    approvedBy: 'Alex Trial',
    approvedOn: '2024-08-01',
    lookAgainOn: '2025-08-01',
    source: 'Answers.docx, page 3',
  }),
];

describe('a filled workbook of investor relations', () => {
  it('gives each row its record, with everything it says', async () => {
    const staged = await ops.take(WORKBOOK, undefined, 'investors.xlsx');
    expect(problemsOf(staged.rows)).toEqual([]);
    expect(staged.rows.flatMap((row) => row.findings)).toEqual([]);
    expect(effectsOf(staged.rows)).toEqual(WORKBOOK.map(() => 'new'));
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
    for (const { kind, values } of WORKBOOK) {
      const record = kind === 'client_answer' ? await only(kind) : await only(kind, SCHOOL);
      expect(record.values, kind).toEqual(values);
      expect(record.source).toMatch(/^investors\.xlsx, row \d+ of /);
    }
  });

  it('is on record when it comes again, and changes what it says anew', async () => {
    const again = WORKBOOK.map((row) =>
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
      WORKBOOK.map(({ kind }) => (kind === 'client_request' ? 'changed' : 'unchanged')),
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
    expect(JSON.stringify(events)).not.toMatch(/555|Kim|advisers/);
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
