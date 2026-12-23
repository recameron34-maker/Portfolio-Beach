import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { problemDetails, underwritingRead } from '@pb/contracts';
import type {
  BookRecord,
  BookRow,
  UnderwritingCaseVersion,
  UnderwritingCommandBody,
} from '@pb/contracts';
import {
  CONTINUATION,
  CO_INVEST,
  CO_INVEST_TWO,
  FUND_FOUR,
  PROGRAM,
  bookAs,
  changesOf,
  countOf,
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
 * The sponsor's base cases as a file or a form brings them in (decision 0041, D22): the terms on
 * one sheet and the plan by year on another make one Draft, which a second person confirms like
 * every other (docs/18 section 13, SEC-5.6). Nothing here writes over a case that was confirmed.
 */

const CEDAR = 'Trial Cedar Holdings';
const HARBOR = 'Sample Harbor Foods';
const FERN = 'Trial Fern Logistics';
const BIRCH = 'Trial Birch Clinics';
const MADE = '2022-05-14';
const EXIT = '2027-05-31';
const KEPT_WHERE = 'Model held with the deal papers';

let h: Harness;
let ops: BookAs;
/** Someone of the deal team who also loads files, as the owner of the private portal does. */
let team: BookAs;
const TEAM_ID = randomUUID();

beforeAll(async () => {
  h = await startHarness({
    emptyBook: true,
    bookReader: rowsReader,
    extraUsers: () => [
      {
        id: TEAM_ID,
        externalId: 'team.one',
        displayName: 'Test team',
        email: 'team@portfolio-beach.example',
        roles: ['operations' as const, 'deal_team' as const],
        clientIds: [],
      },
    ],
  });
  ops = bookAs(h, 'ops.one');
  team = bookAs(h, 'team.one');
  await takeAndApprove(ops, smallBook);
});
afterAll(async () => {
  await h.close();
});

const caseOf = (values: GivenRow['values'] = {}): GivenRow => ({
  kind: 'base_case',
  sheet: 'Base cases',
  values: {
    company: CEDAR,
    vehicle: CO_INVEST,
    caseDate: MADE,
    plannedExit: EXIT,
    exitMultiple: '11',
    moic: '2.2',
    irr: '0.18',
    note: KEPT_WHERE,
    ...values,
  },
});
const yearOf = (periodEnd: string, values: GivenRow['values'] = {}): GivenRow => ({
  kind: 'base_case_year',
  sheet: 'Base case years',
  values: {
    company: CEDAR,
    vehicle: CO_INVEST,
    caseDate: MADE,
    periodEnd,
    revenueLtm: '150000000.00',
    ebitdaLtm: '30000000.00',
    netDebt: '90000000.00',
    ...values,
  },
});
const wholeCase = [caseOf(), yearOf('2022-12-31'), yearOf('2023-12-31', { netDebt: null })];

const said = (row: BookRow | undefined, severity: string): string[] =>
  (row?.findings ?? []).filter((f) => f.severity === severity).map((f) => f.message);
const fieldsOf = (row: BookRow | undefined): (string | null)[] =>
  (row?.findings ?? []).filter((f) => f.severity === 'error').map((f) => f.field);

const investmentIds = new Map<string, string>();
async function idOf(number: string): Promise<string> {
  const known = investmentIds.get(number);
  if (known !== undefined) return known;
  const [row] = await h.runtime.db.query<{ id: string }>(
    'select id from core.investment where investment_number = $1',
    [number],
  );
  investmentIds.set(number, row?.id ?? '');
  return row?.id ?? '';
}
const casesOf = async (number: string): Promise<UnderwritingCaseVersion[]> =>
  underwritingRead.parse(
    (
      await h
        .http()
        .get(`/api/v1/investments/${await idOf(number)}/underwriting`)
        .set('authorization', h.as('viewer.one'))
        .expect(200)
    ).body,
  ).versions;

const move = async (
  who: string,
  version: UnderwritingCaseVersion | undefined,
  body: UnderwritingCommandBody,
): Promise<void> => {
  await h
    .http()
    .post(`/api/v1/underwriting-cases/${version?.id ?? ''}/commands`)
    .set('authorization', h.as(who))
    .set('idempotency-key', randomUUID())
    .set('if-match', `"${version?.rowVersion ?? 0}"`)
    .send(body)
    .expect(200);
};
const recordsOf = async (kind: 'base_case' | 'base_case_year', who = ops): Promise<BookRecord[]> =>
  (await who.records(kind)).items;

describe('a base case from a file', () => {
  it('is one Draft with its plan by year, and names the row it came from', async () => {
    const staged = await team.take(wholeCase, undefined, 'opening.xlsx');
    expect(problemsOf(staged.rows)).toEqual([]);
    expect(effectsOf(staged.rows)).toEqual(['new', 'new', 'new']);
    expect(staged.rows.map((row) => row.title)).toEqual([
      `${CEDAR} in ${CO_INVEST}, May 14, 2022`,
      `${CEDAR} in ${CO_INVEST}, Dec 31, 2022`,
      `${CEDAR} in ${CO_INVEST}, Dec 31, 2023`,
    ]);
    // What a file only reads is not on record.
    expect(await casesOf('SB-001')).toEqual([]);
    await team.command(staged.id, { command: 'approve' });

    const [version, ...others] = await casesOf('SB-001');
    expect(others).toEqual([]);
    expect(version).toMatchObject({
      version: 1,
      form: 'equity',
      state: 'Draft',
      kind: 'entry',
      caseDate: MADE,
      plannedExitDate: EXIT,
      exitMultiple: '11.000000',
      grossMoic: '2.200000',
      grossIrr: '0.18000000',
      note: KEPT_WHERE,
      revisionReason: null,
      source: { document: null, note: 'opening.xlsx, row 2 of Base cases' },
      enteredBy: { id: TEAM_ID },
      confirmedBy: null,
      points: [
        {
          periodEnd: '2022-12-31',
          revenueLtm: '150000000.00',
          ebitdaLtm: '30000000.00',
          netDebt: '90000000.00',
        },
        {
          periodEnd: '2023-12-31',
          revenueLtm: '150000000.00',
          ebitdaLtm: '30000000.00',
          netDebt: null,
        },
      ],
    });

    const events = await eventsOf(h, version?.id);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      action: 'underwriting_case.create',
      entity: 'mon.underwriting_case',
      actor_id: TEAM_ID,
      details: {
        investmentNumber: 'SB-001',
        fileName: 'opening.xlsx',
        sheet: 'Base cases',
        row: 2,
        terms: { caseDate: MADE, grossMoic: '2.200000' },
        plan: [
          { periodEnd: '2022-12-31', netDebt: '90000000.00' },
          { periodEnd: '2023-12-31', netDebt: null },
        ],
        years: [
          { periodEnd: '2022-12-31', sheet: 'Base case years', row: 2 },
          { periodEnd: '2023-12-31', sheet: 'Base case years', row: 3 },
        ],
      },
    });
  });

  it('is among the records with each of its years, and says where each came from', async () => {
    const [record] = await recordsOf('base_case');
    expect(record).toMatchObject({
      title: `${CEDAR} in ${CO_INVEST}, May 14, 2022`,
      // Nobody confirmed it yet, which whoever reads the list has to know.
      source: 'opening.xlsx, row 2 of Base cases (a draft, not confirmed yet)',
      values: {
        investmentNumber: 'SB-001',
        company: CEDAR,
        vehicle: CO_INVEST,
        caseDate: MADE,
        plannedExit: EXIT,
        exitMultiple: '11',
        moic: '2.2',
        irr: '0.18',
        currency: 'USD',
        note: KEPT_WHERE,
      },
    });
    const years = await recordsOf('base_case_year');
    expect(years.map((r) => [r.values.periodEnd, r.values.netDebt, r.source])).toEqual([
      [
        '2022-12-31',
        '90000000.00',
        'opening.xlsx, row 2 of Base case years (a draft, not confirmed yet)',
      ],
      ['2023-12-31', null, 'opening.xlsx, row 3 of Base case years (a draft, not confirmed yet)'],
    ]);
  });

  it('says the same again without changing anything, as a Draft and once it is confirmed', async () => {
    expect(effectsOf((await team.read(wholeCase)).rows)).toEqual([
      'unchanged',
      'unchanged',
      'unchanged',
    ]);
    const [draft] = await casesOf('SB-001');
    await move('head.one', draft, { command: 'confirm' });
    const again = await team.read(wholeCase);
    expect(problemsOf(again.rows)).toEqual([]);
    expect(effectsOf(again.rows)).toEqual(['unchanged', 'unchanged', 'unchanged']);
  });

  it('asks for the case a year belongs to, and names the one there is', async () => {
    const read = await team.read([
      yearOf('2022-12-31', { company: HARBOR }),
      yearOf('2022-12-31', { caseDate: '2022-05-15' }),
    ]);
    expect(problemsOf(read.rows)).toEqual([
      `Base case years 2: ${HARBOR} in ${CO_INVEST} has no base case yet. Add its row to Base cases, with its date, its exit and its returns.`,
      `Base case years 3: No base case of ${CEDAR} in ${CO_INVEST} is dated May 15, 2022. The one there is has the date May 14, 2022: give that date, or add a row to Base cases.`,
    ]);
    expect(read.rows.map(fieldsOf)).toEqual([['caseDate'], ['caseDate']]);
  });
});

describe('a base case that is confirmed', () => {
  const better = [
    caseOf({ note: 'The sponsor corrected 2023' }),
    yearOf('2023-12-31', { ebitdaLtm: '33000000.00', netDebt: null }),
  ];

  it('is not written over: a figure that differs asks why, and makes a correction', async () => {
    const bare = await team.read([caseOf({ note: null }), better[1]!]);
    expect(effectsOf(bare.rows)).toEqual(['unchanged', 'problem']);
    expect(problemsOf(bare.rows)).toEqual([
      'Base case years 2: This changes the confirmed base case of May 14, 2022. Say why in the note of its row on Base cases: a second person confirms the correction.',
    ]);
    // The note it has already says where the case is kept, not why it changes.
    const same = await team.read([caseOf(), better[1]!]);
    expect(effectsOf(same.rows)).toEqual(['unchanged', 'problem']);

    const staged = await team.take(better);
    expect(problemsOf(staged.rows)).toEqual([]);
    expect(changesOf(staged.rows[1])).toEqual([
      'EBITDA, last twelve months: 30000000.00 to 33000000.00',
    ]);
    expect(said(staged.rows[1], 'note')).toEqual([
      'This corrects the confirmed base case of May 14, 2022. That one stays in force until a second person confirms the correction.',
    ]);
    await team.command(staged.id, { command: 'approve' });
    const versions = await casesOf('SB-001');
    expect(versions.map((v) => [v.version, v.state, v.kind])).toEqual([
      [1, 'Confirmed', 'entry'],
      [2, 'Draft', 'correction'],
    ]);
    expect(versions[1]).toMatchObject({
      caseDate: MADE,
      grossMoic: '2.200000',
      note: 'The sponsor corrected 2023',
      revisionReason: 'The sponsor corrected 2023',
      source: { note: 'holdings.xlsx, row 2 of Base cases' },
      points: [
        { periodEnd: '2022-12-31', ebitdaLtm: '30000000.00', netDebt: '90000000.00' },
        { periodEnd: '2023-12-31', ebitdaLtm: '33000000.00', netDebt: null },
      ],
    });
    expect(versions[0]?.points[1]).toMatchObject({ ebitdaLtm: '30000000.00' });
  });

  it('takes the next file as an edit of the Draft that waits, and leaves the other years alone', async () => {
    const before = await h.runtime.db.query<{ id: string; date: string }>(
      `select p.id, p.period_end::text as date from mon.underwriting_case_point p
         join mon.underwriting_case c on c.id = p.case_id where c.version = 2 order by 2`,
    );
    const staged = await team.take([
      ...better,
      yearOf('2024-12-31', { ebitdaLtm: '36000000.00', netDebt: '70000000.00' }),
    ]);
    expect(effectsOf(staged.rows)).toEqual(['unchanged', 'unchanged', 'new']);
    await team.command(staged.id, { command: 'approve' });
    const [, draft, ...rest] = await casesOf('SB-001');
    expect(rest).toEqual([]);
    expect(draft).toMatchObject({
      version: 2,
      state: 'Draft',
      revisionReason: 'The sponsor corrected 2023',
    });
    expect(draft?.points.map((p) => p.periodEnd)).toEqual([
      '2022-12-31',
      '2023-12-31',
      '2024-12-31',
    ]);
    const after = await h.runtime.db.query<{ id: string }>(
      `select p.id from mon.underwriting_case_point p
         join mon.underwriting_case c on c.id = p.case_id where c.version = 2 order by p.period_end`,
    );
    expect(after.slice(0, 2).map((p) => p.id)).toEqual(before.map((p) => p.id));
    expect((await eventsOf(h, draft?.id)).map((e) => e.action)).toEqual([
      'underwriting_case.create',
      'underwriting_case.edit',
    ]);
  });

  it('waits for the Draft of another date, and takes a later one as a new underwriting', async () => {
    const later = {
      caseDate: '2024-06-30',
      plannedExit: '2029-06-30',
      note: 'The refinancing changed the plan',
    };
    const waits = await team.read([caseOf(later)]);
    expect(problemsOf(waits.rows)).toEqual([
      `Base cases 2: A draft base case dated May 14, 2022 waits for ${CEDAR} in ${CO_INVEST}, and one waits at a time. Confirm or withdraw it under Monitoring, or change its date in its own form, then add this one.`,
    ]);
    const [, draft] = await casesOf('SB-001');
    await move('head.one', draft, { command: 'confirm' });
    expect((await casesOf('SB-001')).map((v) => v.state)).toEqual(['Superseded', 'Confirmed']);

    const early = await team.read([caseOf({ ...later, caseDate: '2021-01-31' })]);
    expect(problemsOf(early.rows)).toEqual([
      `Base cases 2: The confirmed base case of ${CEDAR} in ${CO_INVEST} is dated May 14, 2022. A new one has that date, which corrects it, or a later one.`,
    ]);
    const silent = await team.read([caseOf({ ...later, note: null })]);
    expect(problemsOf(silent.rows)).toEqual([
      'Base cases 2: The investment has a base case already. Say in the note why it is made again.',
    ]);
    expect(fieldsOf(silent.rows[0])).toEqual(['note']);

    await takeAndApprove(team, [
      caseOf(later),
      yearOf('2028-12-31', { caseDate: later.caseDate, netDebt: '20000000.00' }),
    ]);
    const versions = await casesOf('SB-001');
    expect(versions[2]).toMatchObject({
      version: 3,
      state: 'Draft',
      kind: 'reunderwrite',
      caseDate: later.caseDate,
      revisionReason: later.note,
      points: [{ periodEnd: '2028-12-31' }],
    });
    await move('team.one', versions[2], { command: 'withdraw', reason: 'Made for this test' });
    expect(await countOf(h, 'mon.underwriting_case')).toBe(3);
  });
});

describe('what a base case from a file has to be', () => {
  const harbor = { company: HARBOR };

  it('takes one new case of an investment at a time, the earliest first', async () => {
    const read = await team.read([
      caseOf({ ...harbor, caseDate: '2024-03-31', plannedExit: '2029-03-31' }),
      caseOf(harbor),
      yearOf('2023-12-31', harbor),
      yearOf('2025-12-31', { ...harbor, caseDate: '2024-03-31' }),
    ]);
    expect(effectsOf(read.rows)).toEqual(['problem', 'new', 'new', 'problem']);
    expect(problemsOf(read.rows)).toEqual([
      `Base cases 2: Row 3 gives an earlier base case of ${HARBOR} in ${CO_INVEST}, and one waits at a time. Take that one in and have it confirmed, then add this file again.`,
      `Base case years 3: Row 2 of Base cases opens the base case of ${HARBOR} in ${CO_INVEST} dated Mar 31, 2024, and has a problem. Settle that one first.`,
    ]);
  });

  it('says on its own row and field what the rules of a case do not take', async () => {
    const read = await team.read([
      caseOf({ ...harbor, plannedExit: '2021-05-31' }),
      caseOf({ company: BIRCH, vehicle: CONTINUATION, irr: '18' }),
      yearOf('2027-12-31', { company: BIRCH, vehicle: CONTINUATION }),
      yearOf('2026-12-31', {
        company: BIRCH,
        vehicle: CONTINUATION,
        revenueLtm: '150000.00',
        ebitdaLtm: '30000.00',
      }),
      yearOf('2025-12-31', { company: BIRCH, vehicle: CONTINUATION }),
    ]);
    expect(problemsOf(read.rows)).toEqual([
      'Base cases 2: The planned exit, May 31, 2021, is not after the case date, May 14, 2022. Correct one of the two dates.',
      'Base case years 2: Dec 31, 2027 is after the planned exit, May 31, 2027. Correct one of the two dates.',
      expect.stringContaining('Base case years 3: Revenue is in US dollars, between'),
    ]);
    expect(read.rows.map(fieldsOf)).toEqual([
      ['plannedExit'],
      [],
      ['periodEnd'],
      ['revenueLtm'],
      [],
    ]);
    expect(said(read.rows[1], 'warning')).toEqual([
      'The gross IRR reads as 1800.0% a year. If 18% is meant, correct the figure.',
    ]);
  });

  it('asks about a planned return a hundred times too small, as 0.18 is in a column of 17 and 20', async () => {
    const read = await team.read([
      caseOf({ irr: '0.0018', note: 'The model was run again' }),
      caseOf({ company: BIRCH, vehicle: CONTINUATION, moic: '1.1', irr: '0.02' }),
    ]);
    expect(problemsOf(read.rows)).toEqual([]);
    expect(read.rows.map((row) => said(row, 'warning'))).toEqual([
      ['The gross IRR reads as 0.18% a year. If 18% is meant, correct the figure.'],
      [],
    ]);
  });

  it('asks about a return that its multiple cannot give by the exit', async () => {
    const read = await team.read([
      // 2.2 times in five years is 16.9% a year at the least, and here it is 1.8%.
      caseOf({ irr: '0.018', note: 'The model was run again' }),
      // The multiple of the exit and the one of our money, the wrong way round.
      caseOf({ company: BIRCH, vehicle: CONTINUATION, exitMultiple: '2.2', moic: '11' }),
      // An exit a year early: 2.2 times in four years is 21.5%.
      caseOf({ company: HARBOR, plannedExit: '2026-05-31' }),
      // Money that comes back before the exit makes more a year of the same multiple.
      caseOf({ company: FERN, irr: '0.24' }),
    ]);
    expect(problemsOf(read.rows)).toEqual([]);
    const check = 'Check the multiple, the return and the dates.';
    expect(read.rows.map((row) => said(row, 'warning'))).toEqual([
      [
        `A gross multiple of 2.2x by May 31, 2027 is 16.9% a year or more, and this gives 1.8%. ${check}`,
      ],
      [
        `A gross multiple of 11x by May 31, 2027 is 60.8% a year or more, and this gives 18.0%. ${check}`,
      ],
      [
        `A gross multiple of 2.2x by May 31, 2026 is 21.5% a year or more, and this gives 18.0%. ${check}`,
      ],
      [],
    ]);

    // Looked at again in 2024, of money that is in since 2022: 2.2 times is 17.1% a year from then on.
    const again = await team.read([
      caseOf({ caseDate: '2024-01-31', irr: '0.16', note: 'Looked at again' }),
    ]);
    expect(problemsOf(again.rows)).toEqual([]);
    expect(said(again.rows[0], 'warning')).toEqual([]);
  });

  it('says of a fund and of a loan that this is not their record', async () => {
    const read = await team.read([
      caseOf({ company: FUND_FOUR, vehicle: PROGRAM }),
      {
        kind: 'holding',
        values: {
          company: 'Example Loan Borrower',
          vehicle: CO_INVEST,
          sponsor: 'Placeholder Capital',
          dealType: 'deal_type.private_credit',
          entryDate: '2023-01-31',
          asOf: '2025-03-31',
          cost: '6000000.00',
        },
      },
      caseOf({ company: 'Example Loan Borrower' }),
    ]);
    expect(problemsOf(read.rows)).toEqual([
      `Base cases 2: ${FUND_FOUR} for ${PROGRAM} is a commitment to a fund. A base case is of one company: leave this row out.`,
      `Base cases 3: Example Loan Borrower in ${CO_INVEST} is a loan. The base case of a loan has a yield, which this sheet does not ask for: record it on the investment’s page, under Performance.`,
    ]);
  });

  it('asks which of two investments a company is meant, and counts a row given twice once', async () => {
    const read = await team.read([
      caseOf({ company: FERN, vehicle: null }),
      caseOf({ company: FERN, vehicle: CO_INVEST_TWO }),
      caseOf({ company: FERN, vehicle: CO_INVEST_TWO }),
      caseOf({ company: FERN, vehicle: CO_INVEST_TWO, moic: '3' }),
    ]);
    expect(effectsOf(read.rows)).toEqual(['problem', 'new', 'new', 'problem']);
    expect(said(read.rows[2], 'note')).toEqual([
      'Row 3 is about the same base case: the two are kept as one.',
    ]);
    expect(problemsOf([read.rows[3]!])).toEqual([
      `Base cases 5: Row 3 gives another gross multiple for the base case of ${FERN} in ${CO_INVEST_TWO} dated May 14, 2022. Correct one of the two.`,
    ]);
  });

  it('comes with the investment it belongs to, in one file', async () => {
    const NEW = 'Trial Willow Works';
    const at = { company: NEW, caseDate: '2024-02-28', plannedExit: '2029-02-28' };
    await takeAndApprove(team, [
      caseOf(at),
      yearOf('2024-12-31', { company: NEW, caseDate: at.caseDate }),
      {
        kind: 'holding',
        sheet: 'Holdings',
        values: {
          investmentNumber: 'SB-010',
          company: NEW,
          vehicle: CO_INVEST,
          sponsor: 'Placeholder Capital',
          entryDate: '2024-03-15',
          asOf: '2025-03-31',
          cost: '8000000.00',
        },
      },
    ]);
    expect(await casesOf('SB-010')).toMatchObject([
      { state: 'Draft', caseDate: '2024-02-28', points: [{ periodEnd: '2024-12-31' }] },
    ]);
  });
});

describe('many base cases of one file', () => {
  const NAMES = Array.from({ length: 30 }, (_, i) => `Trial Reef Company ${i + 1}`);
  const file = NAMES.flatMap((company, i): GivenRow[] => [
    {
      kind: 'holding',
      sheet: 'Holdings',
      values: {
        investmentNumber: `SB-1${String(i).padStart(2, '0')}`,
        company,
        vehicle: CO_INVEST_TWO,
        sponsor: 'Placeholder Capital',
        entryDate: '2022-06-30',
        asOf: '2025-03-31',
        cost: '8000000.00',
      },
    },
    caseOf({ company, vehicle: CO_INVEST_TWO }),
    yearOf('2023-12-31', { company, vehicle: CO_INVEST_TWO }),
    yearOf('2024-12-31', { company, vehicle: CO_INVEST_TWO }),
  ]);

  it('takes a case in before its years, which then change the Draft that waits', async () => {
    const staged = await team.take(file);
    expect(problemsOf(staged.rows)).toEqual([]);
    const idsOf = (kind: string): string[] =>
      staged.rows.filter((row) => row.kind === kind).map((row) => row.id ?? '');
    await team.command(staged.id, {
      command: 'approve',
      rowIds: [...idsOf('holding'), ...idsOf('base_case')],
    });
    expect(await casesOf('SB-100')).toMatchObject([{ version: 1, state: 'Draft', points: [] }]);
    await team.command(staged.id, { command: 'approve' });
    for (const number of ['SB-100', 'SB-129'])
      expect(await casesOf(number)).toMatchObject([
        {
          version: 1,
          state: 'Draft',
          points: [{ periodEnd: '2023-12-31' }, { periodEnd: '2024-12-31' }],
        },
      ]);
  });
});

describe('who takes a base case in', () => {
  it('leaves it to the deal team, and takes in what else the file holds', async () => {
    const staged = await ops.take([
      caseOf({ company: HARBOR }),
      { kind: 'sponsor', sheet: 'Sponsors', values: { sponsor: 'Example Tide Partners' } },
    ]);
    const after = await ops.command(staged.id, { command: 'approve' });
    expect(after.rows.map((row) => [row.kind, row.status])).toEqual([
      ['base_case', 'validated'],
      ['sponsor', 'promoted'],
    ]);
    const refused = await ops
      .post(`files/${staged.id}/commands`, { command: 'approve', rowIds: [staged.rows[0]?.id] })
      .expect(403);
    expect(problemDetails.parse(refused.body).detail).toBe(
      'Row 2 of Base cases records a base case. The deal team does that.',
    );
    expect(await casesOf('SB-002')).toEqual([]);
    await bookAs(h, 'deal.one').command(staged.id, { command: 'approve' });
    expect(await casesOf('SB-002')).toMatchObject([{ state: 'Draft', version: 1 }]);
  });

  it('shows nothing of a case past the wall of its investment', async () => {
    const investment = await idOf('SB-002');
    const [wall] = await h.runtime.db.query<{ id: string }>(
      "insert into core.wall (name) values ('Project Lamp') returning id",
    );
    await h.runtime.db.query('insert into core.wall_member (wall_id, user_id) values ($1, $2)', [
      wall?.id,
      TEAM_ID,
    ]);
    await h.runtime.db.query(
      `insert into core.walled_record (wall_id, entity, entity_id) values ($1, 'investment', $2)`,
      [wall?.id, investment],
    );
    const rows = [
      caseOf({ company: HARBOR, moic: '2.5' }),
      yearOf('2022-12-31', { company: HARBOR }),
    ];
    const titles = async (who: BookAs): Promise<string[]> =>
      (await recordsOf('base_case', who)).map((r) => r.title);
    expect(await titles(team)).toContain(`${HARBOR} in ${CO_INVEST}, May 14, 2022`);
    expect(await titles(ops)).not.toContain(`${HARBOR} in ${CO_INVEST}, May 14, 2022`);
    const outside = await ops.read(rows);
    expect(outside.rows).toEqual([]);
    expect(outside.findings.map((f) => f.code)).toContain('rows_not_shown');
    expect(effectsOf((await team.read(rows)).rows)).toEqual(['changed', 'new']);
  });
});

describe('the form of a base case', () => {
  const inOwnForm = async (
    kind: 'base_case' | 'base_case_year',
    where: Record<string, string>,
  ): Promise<BookRecord> => {
    const found = (await recordsOf(kind, team)).find((r) =>
      Object.entries(where).every(([field, value]) => r.values[field] === value),
    );
    if (found === undefined) throw new Error(`no ${kind} is on record there`);
    return found;
  };
  const refusedBy = async (body: object): Promise<{ path: string; message: string }[]> =>
    problemDetails.parse((await team.post('entries', body).expect(400)).body).errors ?? [];

  it('records one, and says it names no source until its note does', async () => {
    const bare = await team.enter({
      kind: 'base_case',
      values: caseOf({ company: BIRCH, vehicle: CONTINUATION, note: null }).values,
    });
    expect(said(bare.rows[0], 'note')).toContain(
      'The note is empty, so the case names no source yet. It is confirmed once its note says where it is kept.',
    );
    expect(await casesOf('SB-005')).toMatchObject([{ state: 'Draft', source: { note: null } }]);
    const record = await inOwnForm('base_case', { investmentNumber: 'SB-005' });
    await team.enter({ kind: 'base_case', recordId: record.id, values: { note: KEPT_WHERE } });
    expect(await casesOf('SB-005')).toMatchObject([
      { version: 1, state: 'Draft', note: KEPT_WHERE, source: { note: KEPT_WHERE } },
    ]);
  });

  it('changes a Draft where it stands, its date with the rest', async () => {
    const record = await inOwnForm('base_case', { investmentNumber: 'SB-005' });
    const changed = await team.enter({
      kind: 'base_case',
      recordId: record.id,
      values: { caseDate: '2022-06-30', moic: '2.4' },
    });
    expect(changesOf(changed.rows[0])).toEqual([
      'Case date: 2022-05-14 to 2022-06-30',
      'Gross multiple: 2.2 to 2.4',
    ]);
    expect(await casesOf('SB-005')).toMatchObject([
      { version: 1, state: 'Draft', caseDate: '2022-06-30', grossMoic: '2.400000' },
    ]);
    // It stays with its investment.
    expect(
      await refusedBy({ kind: 'base_case', recordId: record.id, values: { vehicle: CO_INVEST } }),
    ).toEqual([
      {
        path: 'values.vehicle',
        message:
          'A base case stays with its investment. Add the case of another investment as a new one.',
      },
    ]);
  });

  it('adds a year, changes it and moves it to another date', async () => {
    await team.enter({
      kind: 'base_case_year',
      values: {
        company: BIRCH,
        caseDate: '2022-06-30',
        periodEnd: '2024-12-31',
        ebitdaLtm: '12000000.00',
      },
    });
    const year = await inOwnForm('base_case_year', { investmentNumber: 'SB-005' });
    await team.enter({
      kind: 'base_case_year',
      recordId: year.id,
      values: { periodEnd: '2025-12-31', netDebt: '40000000.00' },
    });
    const [draft] = await casesOf('SB-005');
    expect(draft?.points).toEqual([
      {
        periodEnd: '2025-12-31',
        revenueLtm: null,
        ebitdaLtm: '12000000.00',
        netDebt: '40000000.00',
      },
    ]);
  });

  it('corrects a confirmed case with a note, and keeps its date', async () => {
    const [draft] = await casesOf('SB-005');
    await move('head.one', draft, { command: 'confirm' });
    const record = await inOwnForm('base_case', { investmentNumber: 'SB-005' });
    expect(
      await refusedBy({
        kind: 'base_case',
        recordId: record.id,
        values: { caseDate: '2023-06-30', note: 'Made again' },
      }),
    ).toEqual([
      {
        path: 'values.caseDate',
        message:
          'The base case of Jun 30, 2022 is confirmed and keeps its date. Add a case of another date as a new one.',
      },
    ]);
    expect(
      await refusedBy({ kind: 'base_case', recordId: record.id, values: { moic: '2.6' } }),
    ).toEqual([
      {
        path: 'values.note',
        message:
          'This changes the confirmed base case of Jun 30, 2022. Say why in the note: a second person confirms the correction.',
      },
    ]);
    const year = await inOwnForm('base_case_year', { investmentNumber: 'SB-005' });
    expect(
      await refusedBy({
        kind: 'base_case_year',
        recordId: year.id,
        values: { netDebt: '45000000.00' },
      }),
    ).toEqual([
      {
        path: 'values.caseDate',
        message:
          'The base case of Jun 30, 2022 is confirmed. Revise it on the investment’s page, under Performance, where a correction says why.',
      },
    ]);
    await team.enter({
      kind: 'base_case',
      recordId: record.id,
      values: { moic: '2.6', note: 'The sponsor sent a new model' },
    });
    expect(await casesOf('SB-005')).toMatchObject([
      { version: 1, state: 'Confirmed', grossMoic: '2.400000' },
      {
        version: 2,
        state: 'Draft',
        grossMoic: '2.600000',
        revisionReason: 'The sponsor sent a new model',
        points: [{ periodEnd: '2025-12-31', netDebt: '40000000.00' }],
      },
    ]);
  });
});
