import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  commitmentList,
  investmentDetail,
  investmentPage,
  problemDetails,
  valuationPage,
  vehicleDetail,
} from '@pb/contracts';
import type { BookFile, BookRecord, BookRow, BookValues } from '@pb/contracts';
import {
  bookAs,
  changesOf,
  countOf,
  effectsOf,
  eventsOf,
  problemsOf,
  rowsReader,
  takeAndApprove,
} from './book-kit.js';
import type { BookAs, GivenRow } from './book-kit.js';
import { startHarness } from './harness.js';
import type { Harness } from './harness.js';

/*
 * What the team holds and what its vehicles committed to funds, put in from the schedules they
 * keep (decision 0041, D6, D8 and D9): one file opens a whole book, the next quarter's adds to
 * it, and a value that is locked changes only for a reason.
 */

const CO_INVEST = 'Sample Beach Co-Invest I';
const CONTINUATION = 'Sample Harbor CV I';
const PROGRAM = 'Trial Beach Primary Program';

let h: Harness;
let ops: BookAs;
let head: BookAs;
let deal: BookAs;

beforeAll(async () => {
  h = await startHarness({ emptyBook: true, bookReader: rowsReader });
  ops = bookAs(h, 'ops.one');
  head = bookAs(h, 'head.one');
  deal = bookAs(h, 'deal_team');
});
afterAll(async () => {
  await h.close();
});

const holding = (values: BookValues): GivenRow => ({ kind: 'holding', values });
const commitment = (values: BookValues): GivenRow => ({ kind: 'commitment', values });

const cedar: BookValues = {
  investmentNumber: 'SB-001',
  company: 'Trial Cedar Holdings',
  vehicle: CO_INVEST,
  sponsor: 'Example Growth Partners',
  fund: 'Example Growth Partners III',
  dealType: 'deal_type.co_invest_equity',
  entryDate: '2022-05-31',
  sector: 'sector.software',
  geography: 'geography.north_america',
  currency: 'USD',
  asOf: '2025-03-31',
  committed: '12000000.00',
  cost: '10000000.00',
  paidIn: '10000000.00',
  distributions: '1500000.00',
  unfunded: '2000000.00',
  value: '14250000.00',
  ownership: '0.0425',
  statedMultiple: '1.575',
  statedIrr: '0.214',
  note: 'From the schedule',
};
/** As little as a schedule may say: what it is, who holds it, what it cost and is worth. */
const foods: BookValues = {
  company: 'Sample Harbor Foods',
  vehicle: CO_INVEST,
  asOf: '2025-03-31',
  cost: '5000000.00',
  value: '4000000.00',
};
const clinics: BookValues = {
  company: 'Trial Birch Clinics',
  vehicle: CONTINUATION,
  sponsor: 'Placeholder Capital',
  asOf: '2025-03-31',
  paidIn: '30000000.00',
  value: '33000000.00',
};
/** A fund listed among the holdings, as many schedules do. */
const fundFour: BookValues = {
  company: 'Example Growth Partners IV',
  vehicle: PROGRAM,
  sponsor: 'Example Growth Partners',
  dealType: 'deal_type.primary_fund',
  asOf: '2025-03-31',
  committed: '20000000.00',
  paidIn: '8000000.00',
  distributions: '0.00',
  unfunded: '12000000.00',
  value: '8600000.00',
};
const schedule: GivenRow[] = [
  holding(cedar),
  holding(foods),
  holding(clinics),
  { kind: 'vehicle', values: { vehicle: CONTINUATION, vehicleType: 'vehicle_type.cv' } },
  { kind: 'vehicle', values: { vehicle: PROGRAM, vehicleType: 'vehicle_type.primary_program' } },
  holding(fundFour),
];

const investments = async (who = 'ops.one', asOf = '') =>
  investmentPage.parse(
    (
      await h
        .http()
        .get(`/api/v1/investments${asOf === '' ? '' : `?asOf=${asOf}`}`)
        .set('authorization', h.as(who))
        .expect(200)
    ).body,
  ).items;
const commitments = async () =>
  commitmentList.parse(
    (await h.http().get('/api/v1/commitments').set('authorization', h.as('ops.one')).expect(200))
      .body,
  ).items;
const codesOf = (row: BookRow | undefined): string[] => (row?.findings ?? []).map((f) => f.code);
const rowAt = (file: { rows: readonly BookRow[] }, i: number): BookRow => {
  const row = file.rows[i];
  if (row === undefined) throw new Error(`no row ${i}`);
  return row;
};
const heldAs = async (company: string, kind: 'holding' | 'commitment' = 'holding') => {
  const [found] = (await ops.records(kind, `?q=${encodeURIComponent(company)}`)).items;
  if (found === undefined) throw new Error(`no ${kind} of ${company}`);
  return found;
};

describe('a schedule of holdings into an empty book', () => {
  let staged: BookFile;

  it('says what it would open and what nobody stated, before anything is written', async () => {
    const reading = await ops.read(schedule);
    expect(problemsOf(reading.rows)).toEqual([]);
    expect(reading.counts).toEqual({ new: 6, changed: 0, unchanged: 0, problem: 0 });
    expect(new Set(reading.opens.map((o) => `${o.party} ${o.name}`))).toEqual(
      new Set([
        `vehicle ${CO_INVEST}`,
        `vehicle ${CONTINUATION}`,
        `vehicle ${PROGRAM}`,
        'sponsor Example Growth Partners',
        'sponsor Placeholder Capital',
        'sponsor Not stated',
        'fund Example Growth Partners III',
        'fund Example Growth Partners IV',
        'company Trial Cedar Holdings',
        'company Sample Harbor Foods',
        'company Trial Birch Clinics',
        `investment Trial Cedar Holdings in ${CO_INVEST}`,
        `investment Sample Harbor Foods in ${CO_INVEST}`,
        `investment Trial Birch Clinics in ${CONTINUATION}`,
        `commitment Example Growth Partners IV for ${PROGRAM}`,
      ]),
    );
    // Every gap that had to be filled for the record to exist is said on the row it is about.
    expect(codesOf(reading.rows[0])).toEqual(['vehicle_type_assumed']);
    expect(codesOf(reading.rows[1]).sort()).toEqual([
      'date_first_known',
      'deal_type_assumed',
      'sponsor_not_stated',
    ]);
    expect(codesOf(reading.rows[2]).sort()).toEqual(['date_first_known', 'deal_type_assumed']);
    expect(codesOf(reading.rows[5]).sort()).toEqual(['date_first_known', 'read_as_commitment']);
    expect(await countOf(h, 'core.investment')).toBe(0);
  });

  it('is approved in one go, and the portfolio shows what the file says', async () => {
    staged = await takeAndApprove(ops, schedule);
    expect(new Set(staged.rows.map((row) => row.status))).toEqual(new Set(['promoted']));
    const rows = await investments();
    const by = new Map(rows.map((row) => [row.companyName, row]));
    expect([...by.keys()].sort()).toEqual([
      'Example Growth Partners IV',
      'Sample Harbor Foods',
      'Trial Birch Clinics',
      'Trial Cedar Holdings',
    ]);
    expect(by.get('Trial Cedar Holdings')).toMatchObject({
      investmentNumber: 'SB-001',
      sponsorName: 'Example Growth Partners',
      sponsorFundName: 'Example Growth Partners III',
      vehicleName: CO_INVEST,
      dealType: 'deal_type.co_invest_equity',
      sector: 'sector.software',
      entryDate: '2022-05-31',
      exitDate: null,
      isActive: true,
      nav: '14250000',
      navDate: '2025-03-31',
    });
    expect(by.get('Sample Harbor Foods')).toMatchObject({
      sponsorName: 'Not stated',
      sponsorFundName: null,
      dealType: 'deal_type.co_invest_equity',
      entryDate: '2025-03-31',
      nav: '4000000',
    });
    expect(by.get('Trial Birch Clinics')).toMatchObject({
      dealType: 'deal_type.cv_single_asset',
      sponsorName: 'Placeholder Capital',
      nav: '33000000',
    });
    expect(by.get('Example Growth Partners IV')).toMatchObject({
      dealType: 'deal_type.primary_fund',
      sponsorFundName: 'Example Growth Partners IV',
      vehicleName: PROGRAM,
      nav: '8600000',
    });
    // A number is given to what has none, each its own.
    const given = rows.map((row) => row.investmentNumber).filter((n) => n !== 'SB-001');
    expect(new Set(given).size).toBe(3);
    for (const number of given) expect(number).toMatch(/^INV-\d{4}$/);
  });

  it('opens the fund as a commitment, with its position, and shows it on the commitments page', async () => {
    const [row] = await commitments();
    const [staging] = await h.runtime.db.query<{ target_entity: string; target_id: string }>(
      'select target_entity, target_id from stg.intake_row where id = $1',
      [staged.rows.at(-1)?.id],
    );
    expect(staging).toEqual({ target_entity: 'core.commitment', target_id: row?.id });
    expect(row).toMatchObject({
      vehicleName: PROGRAM,
      sponsorFundName: 'Example Growth Partners IV',
      amount: '20000000.00',
      commitmentDate: '2025-03-31',
      clientName: null,
      nav: '8600000',
      navDate: '2025-03-31',
    });
    expect(row?.positionId).not.toBeNull();
    // The vehicle's own page shows both.
    const page = vehicleDetail.parse(
      (
        await h
          .http()
          .get(`/api/v1/vehicles/${row?.vehicleId ?? ''}`)
          .set('authorization', h.as('ops.one'))
          .expect(200)
      ).body,
    );
    expect(page.fundCommitments).toHaveLength(1);
    expect(page.positions.map((p) => p.companyName)).toEqual(['Example Growth Partners IV']);
  });

  it('shows each record in the forms as the file says it', async () => {
    const found = await heldAs('Trial Cedar');
    expect(found.values).toEqual({ ...cedar, exitDate: null });
    expect(found.source).toBe('holdings.xlsx, row 2 of Sheet 1');
    const sparse = await heldAs('Harbor Foods');
    expect(sparse.values).toMatchObject({
      sponsor: null,
      fund: null,
      asOf: '2025-03-31',
      cost: '5000000.00',
      paidIn: null,
      distributions: null,
      value: '4000000.00',
    });
    // The fund is on the list of commitments, where it is changed, and not on this one.
    expect((await ops.records('holding', '?q=partners%20iv')).items).toEqual([]);
    const fund = await heldAs('Partners IV', 'commitment');
    expect(fund.source).toBe('holdings.xlsx, row 7 of Sheet 1');
    expect(fund.values).toMatchObject({
      vehicle: PROGRAM,
      fund: 'Example Growth Partners IV',
      sponsor: 'Example Growth Partners',
      client: null,
      committed: '20000000.00',
      asOf: '2025-03-31',
      paidIn: '8000000.00',
      distributions: '0.00',
      unfunded: '12000000.00',
      value: '8600000.00',
    });
  });

  it('locks the values others state: the source and the approver are on each, and no preparer', async () => {
    const operator = h.dataset.users.find((u) => u.externalId === 'ops.one');
    const found = await heldAs('Trial Cedar');
    const list = valuationPage.parse(
      (
        await h
          .http()
          .get(`/api/v1/valuations?investmentId=${found.id}`)
          .set('authorization', h.as('ops.one'))
          .expect(200)
      ).body,
    );
    expect(list.items).toHaveLength(1);
    expect(list.items[0]).toMatchObject({
      state: 'Locked',
      version: 1,
      periodEnd: '2025-03-31',
      fairValue: '14250000.00',
      method: 'valuation_method.sponsor_mark',
      preparedBy: null,
      approvedBy: operator?.displayName,
    });
    const [kept] = await h.runtime.db.query<{
      inputs: Record<string, unknown>;
      lock_hash: string;
      steps: string;
    }>(
      `select v.inputs, v.lock_hash,
              (select string_agg(a.step || ' ' || a.decision, ', ') from mon.valuation_approval a where a.valuation_id = v.id) as steps
         from mon.valuation v where v.investment_id = $1`,
      [found.id],
    );
    expect(kept?.steps).toBe('final approve');
    expect(kept?.lock_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(kept?.inputs)).toContain('holdings.xlsx');
  });

  it('keeps an audit event for each figure: before, after, file, sheet and row', async () => {
    const found = await heldAs('Trial Cedar');
    const opened = await eventsOf(h, found.id);
    expect(opened.map((e) => e.action)).toEqual(['investment.create']);
    expect(opened[0]?.details).toMatchObject({
      investmentNumber: { before: null, after: 'SB-001' },
      entryDate: { before: null, after: '2022-05-31' },
      fileName: 'holdings.xlsx',
      sheet: 'Sheet 1',
      row: 2,
    });
    const [statement] = await h.runtime.db.query<{ id: string }>(
      'select id from mon.position_statement where investment_id = $1',
      [found.id],
    );
    const [recorded] = await eventsOf(h, statement?.id);
    expect(recorded).toMatchObject({
      action: 'position_statement.create',
      entity: 'mon.position_statement',
      reason: 'taken in from holdings.xlsx',
      details: {
        asOf: '2025-03-31',
        cost: { before: null, after: '10000000.00' },
        paidIn: { before: null, after: '10000000.00' },
        row: 2,
      },
    });
    const [value] = await h.runtime.db.query<{ id: string }>(
      'select id from mon.valuation where investment_id = $1',
      [found.id],
    );
    const locked = await eventsOf(h, value?.id);
    expect(locked.map((e) => e.action)).toEqual(['valuation.lock']);
    expect(locked[0]?.details).toMatchObject({
      fairValue: { before: null, after: '14250000.00' },
      state: { before: 'Stated', after: 'Locked' },
      row: 2,
    });
  });

  it('changes nothing when it comes again in another file', async () => {
    const before = await countOf(h, 'audit.event');
    const reading = await ops.read(schedule.map((row) => ({ ...row, sheet: 'Again' })));
    expect(problemsOf(reading.rows)).toEqual([]);
    expect(new Set(effectsOf(reading.rows))).toEqual(new Set(['unchanged']));
    expect(reading.opens).toEqual([]);
    expect(await countOf(h, 'audit.event')).toBe(before);
  });
});

describe('the next schedule', () => {
  it('adds the new date to what is there and says what each row changes', async () => {
    const staged = await ops.take([
      holding({ ...cedar, asOf: '2025-06-30', distributions: '2500000.00', value: '15000000.00' }),
      // The company again, by its short row: the vehicle holds it once, so it is that one.
      holding({
        company: 'sample harbor foods',
        vehicle: CO_INVEST,
        sponsor: 'Placeholder Capital',
        asOf: '2025-06-30',
        value: '4100000.00',
      }),
    ]);
    expect(problemsOf(staged.rows)).toEqual([]);
    expect(effectsOf(staged.rows)).toEqual(['changed', 'changed']);
    expect(changesOf(staged.rows[0])).toEqual([
      'Commitment at Jun 30, 2025: none to 12000000.00',
      'Cost at Jun 30, 2025: none to 10000000.00',
      'Paid in to date at Jun 30, 2025: none to 10000000.00',
      'Distributions to date at Jun 30, 2025: none to 2500000.00',
      'Unfunded at Jun 30, 2025: none to 2000000.00',
      'Value at Jun 30, 2025: none to 15000000.00',
      'Ownership at Jun 30, 2025: none to 0.0425',
      'Stated multiple at Jun 30, 2025: none to 1.575',
      'Stated IRR at Jun 30, 2025: none to 0.214',
      'Note at Jun 30, 2025: none to From the schedule',
    ]);
    // Someone names the sponsor nobody had: it takes the place of the gap.
    expect(changesOf(staged.rows[1])).toEqual([
      'Sponsor: Not stated to Placeholder Capital',
      'Value at Jun 30, 2025: none to 4100000.00',
    ]);
    await ops.command(staged.id, { command: 'approve' });

    const rows = new Map((await investments()).map((row) => [row.companyName, row]));
    expect(rows.get('Trial Cedar Holdings')).toMatchObject({
      nav: '15000000',
      navDate: '2025-06-30',
    });
    expect(rows.get('Sample Harbor Foods')).toMatchObject({
      sponsorName: 'Placeholder Capital',
      nav: '4100000',
    });
    // The earlier date is still what it was.
    const then = new Map(
      (await investments('ops.one', '2025-03-31')).map((row) => [row.companyName, row]),
    );
    expect(then.get('Trial Cedar Holdings')?.nav).toBe('14250000');
    const found = await heldAs('Trial Cedar');
    expect(found.values).toMatchObject({ asOf: '2025-06-30', distributions: '2500000.00' });
  });

  it('does not let an older schedule change what a later one said, and keeps its own date', async () => {
    const reading = await ops.take([
      holding({
        company: 'Example Growth Partners IV',
        vehicle: PROGRAM,
        dealType: 'deal_type.primary_fund',
        asOf: '2024-12-31',
        committed: '15000000.00',
        paidIn: '6000000.00',
        value: '6200000.00',
      }),
    ]);
    const [row] = reading.rows;
    expect(problemsOf(reading.rows)).toEqual([]);
    expect(codesOf(row)).toContain('later_statement_kept');
    expect(changesOf(row)).toEqual([
      'Paid in to date at Dec 31, 2024: none to 6000000.00',
      'Value at Dec 31, 2024: none to 6200000.00',
      // Nobody gave the date it began, so the earliest one known moves back.
      'Commitment date: 2025-03-31 to 2024-12-31',
    ]);
    await ops.command(reading.id, { command: 'approve' });
    const [fund] = await commitments();
    expect(fund).toMatchObject({
      amount: '20000000.00',
      commitmentDate: '2024-12-31',
      nav: '8600000',
    });
  });

  it('takes a stated date over the first one known, once', async () => {
    const row = holding({ ...foods, asOf: '2025-06-30', value: null, entryDate: '2021-11-15' });
    await takeAndApprove(ops, [row]);
    const [held] = await h.runtime.db.query<{ entry_date: string; entry_date_basis: string }>(
      `select i.entry_date::text, i.entry_date_basis from core.investment i
         join core.portfolio_company c on c.id = i.portfolio_company_id where c.name = $1`,
      ['Sample Harbor Foods'],
    );
    expect(held).toEqual({ entry_date: '2021-11-15', entry_date_basis: 'stated' });
    expect(effectsOf((await ops.read([row])).rows)).toEqual(['unchanged']);
    // From here on nothing that is only known earlier moves it.
    const [earlier] = (
      await ops.read([holding({ ...foods, asOf: '2020-12-31', value: '1000000.00', cost: null })])
    ).rows;
    expect(changesOf(earlier)).toEqual(['Value at Dec 31, 2020: none to 1000000.00']);
  });

  it('asks about an investment date that comes after what is on record of it', async () => {
    const { rows } = await ops.read([
      holding({ ...foods, asOf: '2025-06-30', value: null, entryDate: '2025-05-15' }),
      {
        kind: 'commitment',
        values: {
          vehicle: PROGRAM,
          fund: 'Example Growth Partners IV',
          committed: '20000000.00',
          commitmentDate: '2025-05-15',
        },
      },
    ]);
    expect(changesOf(rows[0])).toEqual(['Investment date: 2021-11-15 to 2025-05-15']);
    const said = rows.map((row) => row.findings.find((f) => f.code === 'before_it_began'));
    expect(said[0]).toMatchObject({ severity: 'warning', field: 'entryDate' });
    expect(said[0]?.message).toBe(
      'The record has figures of Mar 31, 2025, before this investment date. Nothing of them counts until then. Check the date.',
    );
    expect(said[1]?.message).toContain('before this commitment date');
  });

  it('records an exit, and the position is no longer held from that day', async () => {
    await takeAndApprove(ops, [
      holding({
        company: 'Trial Birch Clinics',
        vehicle: CONTINUATION,
        exitDate: '2025-05-30',
        asOf: '2025-06-30',
        distributions: '41000000.00',
        value: '0.00',
      }),
    ]);
    const clinic = (await investments()).find((row) => row.companyName === 'Trial Birch Clinics');
    expect(clinic).toMatchObject({ exitDate: '2025-05-30', isActive: false, nav: '0' });
  });
});

describe('a value that is locked', () => {
  const restated: BookValues = { ...cedar, asOf: '2025-03-31', value: '14000000.00' };
  let staged: BookFile;

  it('shows the change and says who can make it', async () => {
    staged = await ops.take([holding(restated)]);
    expect(problemsOf(staged.rows)).toEqual([]);
    expect(changesOf(staged.rows[0])).toEqual([
      'Value at Mar 31, 2025: 14250000.00 to 14000000.00',
    ]);
    const said = rowAt(staged, 0).findings.find((f) => f.code === 'value_locked');
    expect(said).toMatchObject({ severity: 'warning', field: 'value' });
    expect(said?.message).toContain('approver');
  });

  it('is left alone by "approve all" from operations, and refused when they name it', async () => {
    const after = await ops.command(staged.id, { command: 'approve' });
    expect(after.rows[0]?.status).toBe('validated');
    await ops
      .post(`files/${staged.id}/commands`, {
        command: 'approve',
        rowIds: [rowAt(staged, 0).id],
        reason: 'The manager restated it',
      })
      .expect(403);
  });

  it('asks an approver for a reason, then reopens the version on record and locks the next', async () => {
    const refused = problemDetails.parse(
      (await head.post(`files/${staged.id}/commands`, { command: 'approve' }).expect(422)).body,
    );
    expect(refused.errors?.[0]?.path).toBe('reason');
    const done = await head.command(staged.id, {
      command: 'approve',
      reason: 'The manager restated the quarter',
    });
    expect(done.rows[0]?.status).toBe('promoted');

    const approver = h.dataset.users.find((u) => u.externalId === 'head.one');
    const found = await heldAs('Trial Cedar');
    const versions = await h.runtime.db.query<{
      id: string;
      version: number;
      state: string;
      fair_value: string;
      reopen_reason: string | null;
      approved_by: string;
      prepared_by: string | null;
    }>(
      `select id, version, state, fair_value::text, reopen_reason, approved_by, prepared_by
         from mon.valuation where investment_id = $1 and period_end = '2025-03-31' order by version`,
      [found.id],
    );
    expect(versions).toMatchObject([
      {
        version: 1,
        state: 'Reopened',
        fair_value: '14250000.00',
        reopen_reason: 'The manager restated the quarter',
      },
      {
        version: 2,
        state: 'Locked',
        fair_value: '14000000.00',
        approved_by: approver?.id,
        prepared_by: null,
      },
    ]);
    const reopened = (await eventsOf(h, versions[0]?.id)).at(-1);
    expect(reopened).toMatchObject({
      action: 'valuation.reopen',
      actor_id: approver?.id,
      reason: 'The manager restated the quarter',
      details: {
        state: { before: 'Locked', after: 'Reopened' },
        newVersion: { id: versions[1]?.id, version: 2 },
      },
    });
    const locked = (await eventsOf(h, versions[1]?.id)).at(-1);
    expect(locked).toMatchObject({
      action: 'valuation.lock',
      details: { fairValue: { before: '14250000.00', after: '14000000.00' } },
    });
    // The person who approved the value before is told, as when a valuation is reopened by hand.
    const tasks = await h.runtime.db.query<{ title: string }>(
      `select title from ops.task where regarding_entity = 'mon.valuation'`,
    );
    expect(tasks).toHaveLength(1);
    // The statement is restated too: one approved row for the date, the earlier one kept.
    const statements = await h.runtime.db.query<{ status: string; value: string }>(
      `select status, value::text from mon.position_statement
        where investment_id = $1 and as_of = '2025-03-31' order by created_at, status desc`,
      [found.id],
    );
    expect(statements).toEqual([
      { status: 'record_status.superseded', value: '14250000.00' },
      { status: 'record_status.approved', value: '14000000.00' },
    ]);
  });

  it('is not touched while a valuation for the date is being worked on', async () => {
    const found = await heldAs('Harbor Foods');
    await h.runtime.db.query(
      `insert into mon.valuation (investment_id, period_end, version, method, fair_value, state)
       values ($1, '2024-12-31', 1, 'valuation_method.dcf', 3900000, 'Draft')`,
      [found.id],
    );
    const [row] = (
      await ops.read([holding({ ...foods, asOf: '2024-12-31', cost: null, value: '3800000.00' })])
    ).rows;
    expect(row?.effect).toBe('problem');
    expect(row?.findings.find((f) => f.severity === 'error')?.code).toBe('value_in_progress');
  });

  it('is asked about when another day of the same quarter is locked', async () => {
    const [row] = (
      await ops.read([holding({ ...cedar, asOf: '2025-06-28', value: '15100000.00' })])
    ).rows;
    expect(row?.findings.find((f) => f.severity === 'error')).toMatchObject({
      code: 'value_same_quarter',
      field: 'asOf',
    });
  });
});

describe('rows of one file about the same thing', () => {
  it('add up to one record when they agree, and stop the later one when they do not', async () => {
    const birch: BookValues = {
      company: 'Placeholder Birch Works',
      vehicle: CO_INVEST,
      sponsor: 'Placeholder Capital',
      asOf: '2025-06-30',
    };
    const reading = await ops.read([
      { ...holding({ ...birch, cost: '1000000.00' }), sheet: 'Cost' },
      { ...holding({ ...birch, value: '1200000.00' }), sheet: 'Value' },
      { ...holding({ ...birch, value: '1300000.00' }), sheet: 'Other' },
    ]);
    expect(effectsOf(reading.rows)).toEqual(['new', 'new', 'problem']);
    expect(problemsOf(reading.rows)[0]).toContain('Row 2 of Value gives another value');
    expect(problemsOf(reading.rows)[0]).toContain('investment number');

    await takeAndApprove(ops, [
      { ...holding({ ...birch, cost: '1000000.00' }), sheet: 'Cost' },
      { ...holding({ ...birch, value: '1200000.00' }), sheet: 'Value' },
    ]);
    const found = await heldAs('Birch Works');
    expect(found.values).toMatchObject({ cost: '1000000.00', value: '1200000.00' });
    const [n] = await h.runtime.db.query<{ n: number }>(
      'select count(*)::int as n from mon.position_statement where investment_id = $1',
      [found.id],
    );
    expect(n?.n).toBe(1);
  });

  it('say so when they give a figure twice: two investments of one amount would be kept as one', async () => {
    const twin: BookValues = {
      company: 'Trial Twin Dairies',
      vehicle: CO_INVEST,
      sponsor: 'Placeholder Capital',
      asOf: '2025-06-30',
    };
    const twice = 'counts_once';
    const { rows } = await ops.read([
      holding({ ...twin, cost: '5000000.00' }),
      holding({ ...twin, value: '6000000.00' }),
      holding({ ...twin, cost: '5000000.00' }),
      // Another date of the same investment repeats nothing.
      holding({ ...twin, asOf: '2025-03-31', cost: '5000000.00' }),
    ]);
    expect(rows.map((row) => codesOf(row).filter((code) => code === twice))).toEqual([
      [],
      [],
      [twice],
      [],
    ]);
    expect(rowAt({ rows }, 2).findings.find((f) => f.code === twice)).toMatchObject({
      severity: 'warning',
      message: `Row 2 gives the same cost for Trial Twin Dairies in ${CO_INVEST}: the two are kept as one, and counted once. If they are two investments, give each its own investment number.`,
    });

    const committed = { vehicle: PROGRAM, fund: 'Trial Twin Fund I', committed: '5000000.00' };
    const dated = commitment({ ...committed, commitmentDate: '2024-01-31' });
    const [, again] = (await ops.read([dated, dated])).rows;
    expect(again?.findings.find((f) => f.code === twice)?.message).toBe(
      `Row 2 gives the same commitment for Trial Twin Fund I for ${PROGRAM}: the two are kept as one, and counted once. If they are two commitments, give the total in one row.`,
    );
    const client: GivenRow = {
      kind: 'client_commitment',
      values: {
        client: 'Example Pension Plan',
        vehicle: CO_INVEST,
        committed: '5000000.00',
        commitmentDate: '2024-01-31',
      },
    };
    const [, second] = (await ops.read([client, client])).rows;
    expect(second?.findings.find((f) => f.code === twice)?.message).toBe(
      `Row 2 gives the same commitment for Example Pension Plan in ${CO_INVEST}: the two are kept as one, and counted once. If they are two commitments, give the total in one row.`,
    );
  });

  it('leave the day something began to the later one, and the earlier one shows none', async () => {
    const sponsor = 'Sample Willow Partners';
    const marine: BookValues = { company: 'Trial Willow Marine', vehicle: CO_INVEST, sponsor };
    // An account of one client: its balances are its statements', so it has no position of its own.
    const fund: BookValues = { vehicle: PROGRAM, sponsor };
    await takeAndApprove(ops, [
      holding({ ...marine, asOf: '2024-12-31', value: '100.00' }),
      commitment({
        ...fund,
        fund: 'Sample Willow Fund I',
        client: 'Client Example Pension',
        committed: '300.00',
        commitmentDate: '2023-01-31',
      }),
    ]);
    const listed = { ...fund, company: 'Sample Willow Fund I' };
    const { rows } = await ops.read([
      // The day that was only the first one known, now stated; the next schedule knows better.
      holding({ ...marine, asOf: '2025-03-31', entryDate: '2024-12-31', value: '110.00' }),
      holding({ ...marine, asOf: '2025-06-30', entryDate: '2022-02-28', value: '120.00' }),
      holding({ ...listed, asOf: '2025-03-31', entryDate: '2023-02-28', paidIn: '10.00' }),
      holding({ ...listed, asOf: '2025-06-30', entryDate: '2023-03-31', paidIn: '20.00' }),
    ]);
    expect(problemsOf(rows)).toEqual([]);
    const dates = rows.map((row) =>
      changesOf(row).filter((change) => change.startsWith('Investment date')),
    );
    expect(dates).toEqual([
      [],
      ['Investment date: 2024-12-31 to 2022-02-28'],
      [],
      ['Investment date: 2023-01-31 to 2023-03-31'],
    ]);
  });

  it('are two investments when each has its own number', async () => {
    const tranche = (number: string, value: string): GivenRow =>
      holding({
        investmentNumber: number,
        company: 'Example Tide Logistics',
        vehicle: CO_INVEST,
        sponsor: 'Placeholder Capital',
        asOf: '2025-06-30',
        value,
      });
    await takeAndApprove(ops, [tranche('SB-010', '100.00'), tranche('SB-011', '200.00')]);
    const held = (await investments()).filter((r) => r.companyName === 'Example Tide Logistics');
    expect(held.map((r) => [r.investmentNumber, r.nav])).toEqual([
      ['SB-010', '100'],
      ['SB-011', '200'],
    ]);
    // Without a number nobody can say which of the two a row means.
    const [row] = (
      await ops.read([
        holding({
          company: 'Example Tide Logistics',
          vehicle: CO_INVEST,
          asOf: '2025-06-30',
          value: '1.00',
        }),
      ])
    ).rows;
    expect(row?.findings[0]?.message).toContain('SB-010 and SB-011');
  });
});

describe('an investment that has ended', () => {
  const gull = { company: 'Trial Gull Foods', vehicle: CO_INVEST };
  const after = 'Jun 30, 2025 is after the exit date, Apr 30, 2025';
  const slip = `${after}. Check the two dates.`;
  const owed = `${after}: the value counts as what is still owed for the sale. Check the two dates if the investment was still held.`;
  const said = (row: BookRow | undefined): string | undefined =>
    row?.findings.find((f) => f.code === 'after_it_ended')?.message;

  it('is worth what is still owed after that day, and nothing is paid in: a row that says so is asked about', async () => {
    await takeAndApprove(ops, [
      holding({
        ...gull,
        investmentNumber: 'SB-080',
        sponsor: 'Placeholder Capital',
        entryDate: '2022-01-31',
        exitDate: '2025-04-30',
        asOf: '2025-03-31',
        cost: '100.00',
      }),
    ]);
    const flow = (values: BookValues): GivenRow => ({
      kind: 'cash_flow',
      values: { ...gull, date: '2025-06-30', ...values },
    });
    const { rows } = await ops.read([
      holding({ ...gull, asOf: '2025-06-30', value: '5.00' }),
      { kind: 'mark', values: { investmentNumber: 'SB-080', asOf: '2025-06-30', value: '5.00' } },
      {
        kind: 'statement',
        values: { investmentNumber: 'SB-080', asOf: '2025-06-30', value: '5.00' },
      },
      flow({ contribution: '5.00' }),
      { kind: 'quarter', values: { ...gull, periodEnd: '2025-06-30', revenueLtm: '5.00' } },
    ]);
    expect(rows.map(said)).toEqual([owed, owed, owed, slip, slip]);
    expect(problemsOf(rows)).toEqual([]);
    // Money still comes back after an exit, and a list of what was sold gives it a value of zero.
    const settled = await ops.read([
      flow({ distribution: '5.00' }),
      flow({ fee: '1.00' }),
      holding({ ...gull, asOf: '2025-06-30', distributions: '105.00', value: '0.00' }),
    ]);
    expect(settled.rows.map(said)).toEqual([undefined, undefined, undefined]);
  });

  it('is owed what a later value on record says: an exit before that value is asked about', async () => {
    const farms = { investmentNumber: 'SB-081', company: 'Trial Gull Farms', vehicle: CO_INVEST };
    await takeAndApprove(ops, [
      holding({
        ...farms,
        sponsor: 'Placeholder Capital',
        entryDate: '2022-01-31',
        asOf: '2025-03-31',
        value: '4000000.00',
      }),
    ]);
    const sold = (exitDate: string): GivenRow =>
      holding({ ...farms, asOf: '2025-06-30', exitDate, cost: '3000000.00', value: '0.00' });
    const { rows } = await ops.read([sold('2024-10-31')]);
    expect(changesOf(rows[0])).toContain('Exit date: none to 2024-10-31');
    expect(said(rows[0])).toBe(
      'The record has a value of 4,000,000 at Mar 31, 2025, after this exit date: it counts as what is still owed for the sale. Check the date if the investment was still held then.',
    );
    expect((await ops.read([sold('2025-04-30')])).rows[0]?.findings).toEqual([]);
  });
});

describe('an investment whose figures stand on other rows', () => {
  const heron = { company: 'Trial Heron Works', vehicle: CO_INVEST };
  const sold = {
    ...heron,
    investmentNumber: 'SB-082',
    sponsor: 'Placeholder Capital',
    entryDate: '2018-09-30',
    exitDate: '2024-06-28',
  };
  const beside: GivenRow[] = [
    {
      kind: 'cash_flow',
      values: { investmentNumber: 'SB-082', date: '2018-09-30', contribution: '8000000.00' },
    },
    {
      kind: 'cash_flow',
      values: { ...heron, date: '2024-06-28', distribution: '22000000.00' },
    },
    {
      kind: 'mark',
      values: { investmentNumber: 'SB-082', asOf: '2024-03-31', value: '21000000.00' },
    },
  ];

  it('is opened by a row without a date and a figure, and nothing waits for it', async () => {
    const { rows } = await ops.read([holding({ ...sold, note: 'Tracker, row 9' }), ...beside]);
    expect(problemsOf(rows)).toEqual([]);
    expect(effectsOf(rows)).toEqual(['new', 'new', 'new', 'new']);
    const statements = await countOf(h, 'mon.position_statement');
    await takeAndApprove(ops, [holding({ ...sold, note: 'Tracker, row 9' }), ...beside]);
    // It has no figure at a date, so its note stays on the row, and is shown from there.
    const { items } = await ops.records('holding', '?q=SB-082');
    expect(items.map(({ values }) => values.note)).toEqual(['Tracker, row 9']);
    expect(await countOf(h, 'mon.position_statement')).toBe(statements);
    expect((await investments()).find((one) => one.investmentNumber === 'SB-082')).toMatchObject({
      companyName: 'Trial Heron Works',
      entryDate: '2018-09-30',
      exitDate: '2024-06-28',
      isActive: false,
      payments: 'dated',
      invested: '8000000',
      distributions: '22000000',
      nav: '0',
    });
    // The very same rows again change nothing.
    const again = await ops.read([holding(sold), ...beside]);
    expect(new Set(effectsOf(again.rows))).toEqual(new Set(['unchanged']));
  });

  it('may stand in a list that has its date in every row, while a form asks for the figure of it', async () => {
    const crane = {
      company: 'Trial Crane Works',
      vehicle: CO_INVEST,
      sponsor: 'Placeholder Capital',
      exitDate: '2023-09-29',
    };
    const listed = await ops.read([holding({ ...crane, asOf: '2025-03-31' })]);
    expect([problemsOf(listed.rows), effectsOf(listed.rows)]).toEqual([[], ['new']]);
    const refused = await ops
      .post('entries', { kind: 'holding', values: { ...crane, asOf: '2025-03-31' } })
      .expect(400);
    expect(problemDetails.parse(refused.body).errors).toEqual([
      {
        path: 'values',
        message: 'Give at least one of: cost, paid in to date, value or commitment.',
      },
    ]);
    const opened = await ops.enter({ kind: 'holding', values: crane });
    expect(effectsOf(opened.rows)).toEqual(['new']);
  });

  it('still needs the date once a figure is given, and one of the figures it is held by', async () => {
    const said = async (values: BookValues): Promise<string[]> =>
      ((await ops.read([holding(values)])).rows[0]?.findings ?? [])
        .filter(({ severity }) => severity === 'error')
        .map(({ message }) => message);
    const both = [
      'As of is missing.',
      'Give at least one of: cost, paid in to date, value or commitment.',
    ];
    expect(await said({ ...sold, distributions: '22000000.00' })).toEqual(both);
    expect(await said(heron)).toEqual(both);
    expect(await said({ ...sold, value: '0.00' })).toEqual(both.slice(0, 1));
  });
});

describe('what stops a holding', () => {
  const problem = async (values: BookValues): Promise<string[]> =>
    problemsOf((await ops.read([holding(values)])).rows);
  const base: BookValues = {
    company: 'Trial Quarry Tools',
    vehicle: CO_INVEST,
    sponsor: 'Placeholder Capital',
    asOf: '2025-06-30',
    cost: '1.00',
  };

  it('is another currency than the investment is kept in, and no currency of a new one', async () => {
    expect(await problem({ ...base, currency: 'EUR' })).toEqual([]);
    const onRecord = { company: 'Trial Cedar Holdings', vehicle: CO_INVEST, asOf: '2025-06-30' };
    expect(await problem({ ...onRecord, cost: '10000000.00', currency: 'EUR' })).toEqual([
      'Sheet 1 2: This is in EUR, and Trial Cedar Holdings in Sample Beach Co-Invest I is kept in USD. Nothing is converted on the way in: give it in USD, or leave this row out. The currency of an investment is changed in its own form, while it has no amounts.',
    ]);
  });

  it('is an exit before the investment', async () => {
    const [said] = await problem({ ...base, entryDate: '2024-01-31', exitDate: '2023-01-31' });
    expect(said).toContain('before the investment date');
    const [onRecord] = await problem({
      company: 'Trial Cedar Holdings',
      vehicle: CO_INVEST,
      asOf: '2025-06-30',
      exitDate: '2020-01-31',
      cost: '10000000.00',
    });
    expect(onRecord).toContain('before the investment date');
  });

  it('is a share that is more than all of it, or less than none', async () => {
    const said = 'Sheet 1 2: The ownership must be between 0 and 1, where 1 is all of it.';
    expect(await problem({ ...base, ownership: '12.5' })).toEqual([said]);
    expect(await problem({ ...base, ownership: '-0.1' })).toEqual([said]);
    expect(await problem({ ...base, ownership: '1' })).toEqual([]);
  });

  it('is a fund of another sponsor', async () => {
    const [said] = await problem({ ...base, fund: 'Example Growth Partners III' });
    expect(said).toContain('is on record as a fund of Example Growth Partners');
  });

  it('is a number that belongs to another investment', async () => {
    const [said] = await problem({ ...base, investmentNumber: 'sb-001' });
    expect(said).toContain('Trial Cedar Holdings');
  });

  it('is a fund with nothing committed to it', async () => {
    const [said] = await problem({ ...base, vehicle: PROGRAM });
    expect(said).toContain('amount committed');
  });
});

describe('what vehicles committed to funds', () => {
  const pension = 'Sample Pension Plan';
  const file: GivenRow[] = [
    commitment({
      vehicle: PROGRAM,
      fund: 'Placeholder Capital II',
      sponsor: 'Placeholder Capital',
      committed: '15000000.00',
      commitmentDate: '2023-02-28',
      vintage: '2023',
      strategy: 'strategy.buyout',
      asOf: '2025-06-30',
      paidIn: '9000000.00',
      distributions: '500000.00',
      recallable: '100000.00',
      unfunded: '6100000.00',
      value: '10200000.00',
      statedMultiple: '1.19',
    }),
    commitment({
      vehicle: PROGRAM,
      fund: 'Placeholder Capital II',
      client: pension,
      committed: '5000000.00',
      commitmentDate: '2023-02-28',
      asOf: '2025-06-30',
      paidIn: '3000000.00',
      value: '3400000.00',
    }),
    commitment({
      vehicle: PROGRAM,
      fund: 'Placeholder Capital III',
      sponsor: 'Placeholder Capital',
      committed: '7000000.00',
      commitmentDate: '2025-05-15',
    }),
  ];

  it('are opened with their funds, positions, statements and values', async () => {
    const done = await takeAndApprove(ops, file);
    // A client's own account keeps no mark: its value is the one the statement gives (docs/08
    // section 18), it is counted in no figure of the vehicle, and that is said.
    expect(codesOf(rowAt(done, 1))).toContain('value_in_statement_only');
    const rows = (await commitments()).filter((r) => r.sponsorName === 'Placeholder Capital');
    expect(rows.map((r) => [r.sponsorFundName, r.clientName, r.amount, r.nav])).toEqual([
      ['Placeholder Capital II', null, '15000000.00', '10200000'],
      ['Placeholder Capital II', pension, '5000000.00', '3400000'],
      ['Placeholder Capital III', null, '7000000.00', null],
    ]);
    expect(rows[0]).toMatchObject({ vintage: 2023, strategy: 'strategy.buyout' });
    expect(rows[1]?.positionId).toBeNull();
    expect(rows[2]?.positionId).not.toBeNull();
    const all = (await ops.records('commitment', '?q=capital')).items;
    expect(all.map((r) => [r.values.fund, r.values.client, r.values.value])).toEqual([
      ['Placeholder Capital II', null, '10200000.00'],
      ['Placeholder Capital II', pension, '3400000.00'],
      ['Placeholder Capital III', null, null],
    ]);
    expect(all[0]?.values).toEqual({
      ...Object.fromEntries(Object.keys(all[0]?.values ?? {}).map((key) => [key, null])),
      ...file[0]?.values,
      currency: 'USD',
    });
    const opened = await eventsOf(h, rows[0]?.id);
    expect(opened.map((e) => e.action)).toEqual(['commitment.create', 'commitment.link_position']);
    expect(opened[0]?.details).toMatchObject({
      committed: { before: null, after: '15000000.00' },
      row: 2,
    });
  });

  it('changes nothing the second time', async () => {
    const again = await ops.read(file);
    expect(problemsOf(again.rows)).toEqual([]);
    expect(effectsOf(again.rows)).toEqual(['unchanged', 'unchanged', 'unchanged']);
  });

  it('are changed by what a later file says', async () => {
    const [first] = file;
    const staged = await ops.take([
      commitment({ ...first?.values, committed: '16000000.00', vintage: '2022' }),
    ]);
    expect(changesOf(staged.rows[0])).toEqual([
      'Commitment: 15000000.00 to 16000000.00',
      'Vintage: 2023 to 2022',
    ]);
    await deal.command(staged.id, { command: 'approve', reason: 'Upsized at the second close' });
    const row = (await commitments()).find((r) => r.sponsorFundName === 'Placeholder Capital II');
    expect(row).toMatchObject({ amount: '16000000.00', vintage: 2022 });
    const event = (await eventsOf(h, row?.id)).at(-1);
    expect(event).toMatchObject({
      action: 'commitment.update',
      reason: 'Upsized at the second close',
      details: { committed: { before: '15000000.00', after: '16000000.00' } },
    });
  });

  it('are asked about when only the client tells one from another: both count', async () => {
    const to = (values: BookValues): GivenRow =>
      commitment({ vehicle: PROGRAM, commitmentDate: '2023-02-28', ...values });
    const pooled = to({ fund: 'Placeholder Capital II', committed: '5000000.00' });
    const own = to({ fund: 'Placeholder Capital III', client: pension, committed: '7000000.00' });
    const lone = 'Sample Willow Fund I';
    const without = to({ fund: lone, committed: '300.00' });
    const { rows } = await ops.read([pooled, own, without]);
    expect(rows.map((row) => row.effect)).toEqual(['changed', 'new', 'new']);
    const said = (row: BookRow | undefined): string | undefined =>
      row?.findings.find((f) => f.code === 'other_account')?.message;
    expect(rows.map(said)).toEqual([
      undefined,
      `Placeholder Capital III for ${PROGRAM} is on record too: the vehicle itself, 7,000,000. Both are counted. If this row is about the same money, leave the client out.`,
      `${lone} for ${PROGRAM} is on record too: Client Example Pension, 300. Both are counted. If this row is about the same money, name the client.`,
    ]);
    // A list that gives both means both.
    const both = await ops.read([
      own,
      commitment({
        vehicle: PROGRAM,
        fund: 'Placeholder Capital III',
        committed: '7000000.00',
        commitmentDate: '2025-05-15',
      }),
    ]);
    expect(both.rows.map(said)).toEqual([undefined, undefined]);
  });

  it('need a date for their balances', async () => {
    const [said] = problemsOf(
      (
        await ops.read([
          commitment({
            vehicle: PROGRAM,
            fund: 'Placeholder Capital III',
            committed: '7000000.00',
            paidIn: '1000000.00',
          }),
        ])
      ).rows,
    );
    expect(said).toContain('As of');
  });
});

describe('a vehicle nobody gives a type for', () => {
  const says = (row: BookRow | undefined): string | undefined =>
    row?.findings.find((f) => f.code === 'vehicle_type_assumed')?.message;
  const typeOf = async (vehicle: string) =>
    (await ops.records('vehicle', `?q=${encodeURIComponent(vehicle)}`)).items[0]?.values
      .vehicleType;
  const committed = (vehicle: string, fund: string): GivenRow => ({
    kind: 'commitment',
    values: {
      vehicle,
      fund,
      sponsor: 'Example Growth Partners',
      committed: '5000000.00',
      commitmentDate: '2024-05-31',
    },
  });

  it('is a primary program when a commitment to a fund is what names it first', async () => {
    const vehicle = 'Sample Dune Program';
    const rows = [
      committed(vehicle, 'Example Dune Partners I'),
      committed(vehicle, 'Example Dune Partners II'),
    ];
    const reading = await ops.read(rows);
    expect(reading.rows.map(says)).toEqual([
      `No type is given for the vehicle ${vehicle}: it is opened as a primary program, because what it holds is a commitment to a fund. Change it in the vehicle's form if it is another.`,
      undefined,
    ]);
    await takeAndApprove(ops, rows);
    expect(await typeOf(vehicle)).toBe('vehicle_type.primary_program');
    // From then on a schedule that lists funds as its holdings is read as what it is.
    const [listed] = (
      await ops.read([
        {
          kind: 'holding',
          values: {
            company: 'Example Dune Partners III',
            vehicle,
            asOf: '2025-03-31',
            cost: '1.00',
          },
        },
      ])
    ).rows;
    expect(codesOf(listed)).toContain('read_as_commitment');
  });

  it('goes by the number the team gives it, and so does its value', async () => {
    const listed = (over: BookValues): GivenRow =>
      holding({
        company: 'Example Dune Partners IV',
        vehicle: 'Sample Dune Program',
        sponsor: 'Example Growth Partners',
        dealType: 'deal_type.primary_fund',
        asOf: '2024-12-31',
        committed: '9000000.00',
        ...over,
      });
    const five = { company: 'Example Dune Partners V' };
    /** Each fund with its number, its value and the number its last value was locked under. */
    const seen = async (): Promise<string[]> => {
      const locked = await h.runtime.db.query<{ id: string; number: string }>(
        `select v.investment_id as id, a.details ->> 'investmentNumber' as number
           from mon.valuation v join audit.event a on a.entity_id = v.id
          where a.action = 'valuation.lock' order by v.period_end`,
        [],
      );
      const under = new Map(locked.map(({ id, number }) => [id, number]));
      return (await investments())
        .filter(({ companyName }) => /^Example Dune Partners I?V$/.test(companyName))
        .map((i) => `${i.companyName}: ${i.investmentNumber}, ${i.nav}, ${under.get(i.id)}`)
        .sort();
    };
    await takeAndApprove(ops, [
      listed({ investmentNumber: 'SB-060', value: '4100000.00' }),
      listed({ ...five, value: '4200000.00' }),
    ]);
    expect(await seen()).toEqual([
      'Example Dune Partners IV: SB-060, 4100000, SB-060',
      expect.stringMatching(/^Example Dune Partners V: (INV-\d+), 4200000, \1$/),
    ]);
    // The team's own number takes the place of the one the book gave.
    await takeAndApprove(ops, [
      listed({ ...five, investmentNumber: 'SB-061', asOf: '2025-03-31', value: '4300000.00' }),
    ]);
    expect((await seen())[1]).toBe('Example Dune Partners V: SB-061, 4300000, SB-061');
  });

  it('is a co-investment vehicle when the file shows it holding a company, wherever that row is', async () => {
    const vehicle = 'Sample Ridge Vehicle';
    const rows: GivenRow[] = [
      committed(vehicle, 'Example Ridge Partners I'),
      {
        kind: 'holding',
        values: {
          company: 'Trial Ridge Bakeries',
          vehicle,
          sponsor: 'Example Growth Partners',
          asOf: '2025-03-31',
          cost: '1000000.00',
        },
      },
    ];
    expect((await ops.read(rows)).rows.map(says)).toEqual([
      `No type is given for the vehicle ${vehicle}: it is opened as a co-investment vehicle. Change it in the vehicle's form if it is another.`,
      undefined,
    ]);
    await takeAndApprove(ops, rows);
    expect(await typeOf(vehicle)).toBe('vehicle_type.co_invest');
  });
});

describe('the forms', () => {
  it('add a holding, and change what is on record of one', async () => {
    const saved = await deal.enter({
      kind: 'holding',
      values: {
        company: 'Trial Harbor Marine',
        vehicle: CO_INVEST,
        sponsor: 'Placeholder Capital',
        entryDate: '2024-09-30',
        asOf: '2025-06-30',
        cost: '2000000.00',
        value: '2100000.00',
      },
    });
    expect(saved.rows[0]?.status).toBe('promoted');
    const held = await heldAs('Harbor Marine');
    expect(held.source).toBe('Entered in the Holding form');
    // The answer says which record it is, so that what follows can be about it.
    expect(saved.rows[0]?.recordId).toBe(held.id);

    // A form sends every field it shows; only what differs is a change.
    const changed = await ops.enter({
      kind: 'holding',
      recordId: held.id,
      values: { ...held.values, sector: 'sector.industrials', cost: '2050000.00' },
    });
    expect(changesOf(changed.rows[0])).toEqual([
      'Sector: none to sector.industrials',
      'Cost at Jun 30, 2025: 2000000.00 to 2050000.00',
    ]);
    expect(changed.rows[0]?.recordId).toBe(held.id);
    const after = await heldAs('Harbor Marine');
    expect(after.values).toMatchObject({
      sector: 'sector.industrials',
      cost: '2050000.00',
      value: '2100000.00',
    });
  });

  it('move a holding to another vehicle, and give it the number the team uses', async () => {
    const held = await heldAs('Harbor Marine');
    const moved = await ops.enter({
      kind: 'holding',
      recordId: held.id,
      values: { vehicle: CONTINUATION, investmentNumber: 'SB-020' },
    });
    expect(changesOf(moved.rows[0])).toEqual([
      expect.stringMatching(/^Investment number: INV-\d{4} to SB-020$/) as string,
      `Vehicle: ${CO_INVEST} to ${CONTINUATION}`,
    ]);
    const page = investmentDetail.parse(
      (
        await h
          .http()
          .get(`/api/v1/investments/${held.id}`)
          .set('authorization', h.as('ops.one'))
          .expect(200)
      ).body,
    );
    expect(page).toMatchObject({ vehicleName: CONTINUATION, investmentNumber: 'SB-020' });
    const refused = problemDetails.parse(
      (
        await ops
          .post('entries', {
            kind: 'holding',
            recordId: held.id,
            values: { investmentNumber: 'SB-001' },
          })
          .expect(400)
      ).body,
    );
    expect(refused.errors?.[0]).toMatchObject({ path: 'values.investmentNumber' });
  });

  it('clear a figure that is emptied, and keep the version before it', async () => {
    const held = await heldAs('Harbor Marine');
    const cleared = await ops.enter({
      kind: 'holding',
      recordId: held.id,
      values: { cost: null },
    });
    expect(changesOf(cleared.rows[0])).toEqual(['Cost at Jun 30, 2025: 2050000.00 to none']);
    expect((await heldAs('Harbor Marine')).values).toMatchObject({
      cost: null,
      value: '2100000.00',
    });
  });

  it('write nothing over a value that someone changed after the form was opened', async () => {
    const held = await heldAs('Harbor Marine');
    const { cost = null, sector = null } = held.values;
    const form = { kind: 'holding' as const, recordId: held.id, shown: { cost, sector } };
    await ops.enter({ ...form, values: { cost: '2060000.00' } });
    const refused = problemDetails.parse(
      (await deal.post('entries', { ...form, values: { cost: '2070000.00' } }).expect(412)).body,
    );
    expect(refused.errors).toEqual([
      { path: 'values.cost', message: expect.stringContaining('after the form was opened') },
    ]);
    expect((await heldAs('Harbor Marine')).values.cost).toBe('2060000.00');
    // The same change by both, or a change to something else, goes over nothing.
    await deal.enter({ ...form, values: { cost: '2060000.00' } });
    await deal.enter({ ...form, values: { sector: 'sector.software' } });
    // Once the form shows what stands there, it may take its place.
    const seen = { ...form, shown: { cost: '2060000.00' } };
    await deal.enter({ ...seen, values: { cost: '2070000.00' } });
    expect((await heldAs('Harbor Marine')).values).toMatchObject({
      cost: '2070000.00',
      sector: 'sector.software',
    });
  });

  it('change a locked value for an approver who says why, and for nobody else', async () => {
    const held = await heldAs('Harbor Marine');
    const body = { kind: 'holding' as const, recordId: held.id, values: { value: '2200000.00' } };
    await ops.post('entries', { ...body, reason: 'A typing error' }).expect(403);
    const asked = problemDetails.parse((await head.post('entries', body).expect(422)).body);
    expect(asked.errors?.[0]?.path).toBe('reason');
    const done = await head.enter({ ...body, reason: 'A typing error' });
    expect(done.rows[0]?.status).toBe('promoted');
    expect((await heldAs('Harbor Marine')).values.value).toBe('2200000.00');
  });

  it('put another date beside the one on record, and carry no figure over to it', async () => {
    const held = await heldAs('Harbor Marine');
    const added = await ops.enter({
      kind: 'holding',
      recordId: held.id,
      values: { asOf: '2025-03-31', value: '2050000.00' },
    });
    expect(changesOf(added.rows[0])).toEqual(['Value at Mar 31, 2025: none to 2050000.00']);
    const dates = await h.runtime.db.query<{ as_of: string }>(
      'select period_end::text as as_of from mon.valuation where investment_id = $1 and state = $2 order by 1',
      [held.id, 'Locked'],
    );
    expect(dates.map((d) => d.as_of)).toEqual(['2025-03-31', '2025-06-30']);
    // A date with no figure says nothing, so what is missing is said.
    const asked = problemDetails.parse(
      (
        await ops
          .post('entries', {
            kind: 'holding',
            recordId: held.id,
            values: { asOf: '2024-12-31' },
          })
          .expect(400)
      ).body,
    );
    expect(asked.errors?.[0]?.message).toContain('Give at least one of');
  });

  it('change an investment nobody has given a figure of yet', async () => {
    const [vehicle] = (await ops.records('vehicle', '?q=co-invest')).items;
    const [company] = (await ops.records('company', '?q=cedar')).items;
    const [sponsor] = (await ops.records('sponsor', '?q=placeholder')).items;
    const id = 'aaaaaaaa-0000-4000-8000-000000000001';
    await h.runtime.db.query(
      `insert into core.investment (id, investment_number, vehicle_id, portfolio_company_id, sponsor_id, deal_type, entry_date)
       values ($1, 'SB-030', $2, $3, $4, 'deal_type.co_invest_equity', '2025-01-31')`,
      [id, vehicle?.id, company?.id, sponsor?.id],
    );
    const [held] = (await ops.records('holding', '?q=SB-030')).items;
    expect(held?.values).toMatchObject({ asOf: null, value: null, cost: null });
    // The form sends every field it shows, the empty ones as well.
    const changed = await ops.enter({
      kind: 'holding',
      recordId: id,
      values: { ...held?.values, entryDate: '2025-02-28' },
    });
    expect(changesOf(changed.rows[0])).toEqual(['Investment date: 2025-01-31 to 2025-02-28']);
  });

  it('show no date that nobody has stated: the first one known is not taken for it', async () => {
    const harbor = 'Example Harbor Fund II';
    await takeAndApprove(ops, [
      holding({ ...foods, company: 'Trial Kestrel Foods', investmentNumber: 'SB-031' }),
      commitment({
        vehicle: PROGRAM,
        fund: harbor,
        sponsor: 'Example Growth Partners',
        committed: '7000000.00',
        asOf: '2025-03-31',
        paidIn: '1000000.00',
      }),
    ]);
    const each = [
      ['holding', '?q=SB-031', 'entryDate', 'Investment date'],
      ['commitment', '?q=harbor%20fund', 'commitmentDate', 'Commitment date'],
    ] as const;
    for (const [kind, query, key, label] of each) {
      const held = async (): Promise<BookRecord> => (await ops.records(kind, query)).items[0]!;
      const shown = await held();
      expect(shown.values).toMatchObject({ [key]: null, asOf: '2025-03-31' });
      // The list as a workbook, taken in again: that is nobody stating the date.
      const again = await ops.read([{ kind, values: shown.values }]);
      expect(effectsOf(again.rows)).toEqual(['unchanged']);
      const emptied = await ops.enter({ kind, recordId: shown.id, values: { [key]: null } });
      expect([emptied.rows[0]?.effect, codesOf(emptied.rows[0])]).toEqual(['unchanged', []]);
      // The first one known may be the right one. Then somebody says so, by giving it.
      const given = await ops.enter({
        kind,
        recordId: shown.id,
        values: { [key]: '2025-03-31' },
      });
      expect(changesOf(given.rows[0])).toEqual([`${label}: none to 2025-03-31`]);
      expect((await held()).values[key]).toBe('2025-03-31');
    }
  });

  it('add and change a fund commitment, and refuse to turn it into another', async () => {
    await ops.enter({
      kind: 'commitment',
      values: {
        vehicle: PROGRAM,
        fund: 'Example Growth Partners VII',
        sponsor: 'Example Growth Partners',
        committed: '9000000.00',
        commitmentDate: '2025-06-01',
      },
    });
    const held = await heldAs('Partners VII', 'commitment');
    const changed = await ops.enter({
      kind: 'commitment',
      recordId: held.id,
      values: { committed: '9500000.00', asOf: '2025-06-30', paidIn: '0.00' },
    });
    expect(changesOf(changed.rows[0])).toEqual([
      'Commitment: 9000000.00 to 9500000.00',
      'Paid in to date at Jun 30, 2025: none to 0.00',
    ]);
    const refused = problemDetails.parse(
      (
        await ops
          .post('entries', {
            kind: 'commitment',
            recordId: held.id,
            values: { fund: 'Example Growth Partners IV' },
          })
          .expect(400)
      ).body,
    );
    expect(refused.errors?.[0]).toMatchObject({ path: 'values.fund' });
  });
});

describe('a file of 2,000 rows', () => {
  it('is read, staged and approved in seconds: nothing in it is compared row against row', async () => {
    const dates = ['2024-03-31', '2024-06-30', '2024-09-30', '2024-12-31', '2025-03-31'];
    const rows = dates.flatMap((asOf) =>
      Array.from({ length: 400 }, (_, i): GivenRow => ({
        kind: 'holding',
        values: {
          investmentNumber: `T-${1000 + i}`,
          company: `Trial Speedwell Company ${1 + (i % 200)}`,
          vehicle: `Sample Speedwell Vehicle ${i < 200 ? 'One' : 'Two'}`,
          sponsor: `Example Speedwell Partners ${1 + (i % 20)}`,
          asOf,
          cost: `${1000000 + i}.00`,
          value: `${1500000 + i}.00`,
        },
      })),
    );
    const start = performance.now();
    const done = await takeAndApprove(ops, rows);
    // About six seconds on a shared core; a comparison that grew with the square would take minutes.
    expect(performance.now() - start).toBeLessThan(45_000);
    expect(done.counts).toEqual({ new: 2000, changed: 0, unchanged: 0, problem: 0 });
    expect(new Set(done.rows.map((row) => row.status))).toEqual(new Set(['promoted']));
  }, 60_000);
});
