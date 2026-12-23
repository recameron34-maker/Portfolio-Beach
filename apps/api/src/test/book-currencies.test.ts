import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { problemDetails, sponsorDetail } from '@pb/contracts';
import type { BookFile, BookKind, BookRecord, BookRow, BookValues } from '@pb/contracts';
import {
  bookAs,
  changesOf,
  effectsOf,
  eventsOf,
  problemsOf,
  rowsReader,
  takeAndApprove,
} from './book-kit.js';
import type { BookAs, GivenRow } from './book-kit.js';
import {
  ALDER,
  DOLLARS,
  DUNE_FUND,
  EUROS,
  FUNDS,
  HEATH,
  OAK,
  PENSION,
  TEACHERS,
  currencyBook,
  flowOf,
  markOf,
  rates,
  recordsInAnotherCurrency,
} from './currency-book.js';
import { startHarness } from './harness.js';
import type { Harness } from './harness.js';

/*
 * What the amounts of a row are in (docs/08 rule 19.1, decision 0041 D26): a record keeps the
 * currency it was given in, every figure of an investment or a commitment is in its own, and
 * nothing is converted on the way in.
 */

let h: Harness;
let ops: BookAs;
/** Someone of the deal team who also loads files, as the owner of the private portal does. */
let team: BookAs;
let opening: BookFile;

beforeAll(async () => {
  h = await startHarness({
    emptyBook: true,
    bookReader: rowsReader,
    extraUsers: () => [
      {
        id: randomUUID(),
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
  opening = await ops.take([...currencyBook, ...rates], undefined, 'opening.xlsx');
  await ops.command(opening.id, { command: 'approve' });
});
afterAll(async () => {
  await h.close();
});

const said = (row: BookRow | undefined, severity: string): string[] =>
  (row?.findings ?? []).filter((f) => f.severity === severity).map((f) => f.message);
const notes = (rows: readonly BookRow[]): string[] =>
  rows.flatMap((row) => said(row, 'note')).filter((text) => text.startsWith('No currency'));
const given = (kind: BookKind, values: BookValues, sheet = 'Sheet 1'): GivenRow => ({
  kind,
  values,
  sheet,
});
/** The currencies a table holds, each with how many rows are in it. */
const inTable = async (table: string, where = 'true'): Promise<string> =>
  (
    await h.runtime.db.query<{ said: string }>(
      `select coalesce(string_agg(currency || ' ' || n, ', ' order by currency), 'none') as said
         from (select currency, count(*) as n from ${table} where ${where} group by currency) t`,
    )
  )[0]?.said ?? '';
const currencyOf = async (table: string, name: string, where: string): Promise<string> =>
  (
    await h.runtime.db.query<{ currency: string }>(
      `select currency from ${table} where ${name} = $1`,
      [where],
    )
  )[0]?.currency ?? 'none';
const recordOf = async (kind: BookKind, is: BookValues): Promise<BookRecord> => {
  const found = (await ops.records(kind)).items.find(({ values }) =>
    Object.entries(is).every(([field, value]) => values[field] === value),
  );
  if (found === undefined) throw new Error(`no ${kind} is on record there`);
  return found;
};
/** The form of a record sends what it changes, and is approved where it may be. */
const change = async (kind: BookKind, id: string, values: BookValues): Promise<BookRow> => {
  const sent = await ops.enter({ kind, recordId: id, values });
  const [row] = sent.rows;
  if (row === undefined) throw new Error('the form answered no row');
  await ops.command(sent.id, { command: 'approve' });
  return row;
};
/** What a form that is refused says is wrong with it. */
const refusal = async (kind: BookKind, id: string, values: BookValues): Promise<string[]> =>
  (
    problemDetails.parse(
      (await ops.post('entries', { kind, recordId: id, values }).expect(400)).body,
    ).errors ?? []
  ).map(({ message }) => message);

describe('a book in three currencies', () => {
  it('is taken in as it was given, and each row that names no currency says what it was read in', async () => {
    expect(problemsOf(opening.rows)).toEqual([]);
    expect(opening.rows.flatMap((row) => said(row, 'warning'))).toEqual([]);
    const taken = (of: string, currency: string): string =>
      `No currency is given: ${currency} is used, the one of the ${of}.`;
    expect(notes(opening.rows)).toEqual([
      taken('vehicle', 'EUR'),
      taken('vehicle', 'EUR'),
      // The investment in euros, then its two payments, the one in pounds, and the two values.
      taken('vehicle', 'EUR'),
      taken('investment', 'EUR'),
      taken('investment', 'EUR'),
      taken('investment', 'GBP'),
      taken('investment', 'EUR'),
      taken('investment', 'GBP'),
      taken('commitment', 'EUR'),
      taken('commitment', 'EUR'),
    ]);
    // The rest is in the currency of the book, which is said once for the file.
    expect(opening.findings.map(({ message }) => message)).toEqual([
      'No currency is given on 4 rows: USD is used, the currency of the book.',
    ]);

    expect(await inTable('core.vehicle')).toBe('EUR 1, USD 2');
    expect(await inTable('core.lp_commitment')).toBe('EUR 2, USD 1');
    expect(await inTable('core.commitment')).toBe('EUR 1');
    // The position that carries the value of the commitment is in its currency.
    expect(await inTable('core.investment')).toBe('EUR 2, GBP 1, USD 1');
    expect(await inTable('mon.cash_flow')).toBe('EUR 3, GBP 1, USD 1');
    expect(await inTable('mon.valuation')).toBe('EUR 2, GBP 1, USD 1');
    // Not one amount was changed on the way in.
    const flows = await h.runtime.db.query<{ amount: string }>(
      "select amount::text from mon.cash_flow where currency = 'EUR' order by flow_date",
    );
    expect(flows.map(({ amount }) => amount)).toEqual([
      '-10000000.00',
      '2000000.00',
      '-12000000.00',
    ]);
  });

  it('comes back from its records as it was given, and a second time changes nothing', async () => {
    const again = await ops.read([...currencyBook, ...rates]);
    expect(problemsOf(again.rows)).toEqual([]);
    expect(new Set(effectsOf(again.rows))).toEqual(new Set(['unchanged']));
    const values = async (kind: BookKind): Promise<string[]> =>
      (await ops.records(kind)).items.map(({ values: v }) => v.currency ?? 'none').sort();
    expect(await values('holding')).toEqual(['EUR', 'GBP', 'USD']);
    expect(await values('commitment')).toEqual(['EUR']);
    expect(await values('client_commitment')).toEqual(['EUR', 'EUR', 'USD']);
    expect(await values('cash_flow')).toEqual(['EUR', 'EUR', 'EUR', 'GBP', 'USD']);
    expect(await values('mark')).toEqual(['EUR', 'EUR', 'GBP', 'USD']);
  });

  it('says in the audit trail what a new record that is not in US dollars is in', async () => {
    const [position] = await h.runtime.db.query<{ id: string }>(
      "select id from core.investment where investment_number = 'FX-003'",
    );
    const [event] = await eventsOf(h, position?.id);
    expect(event?.details.currency).toBe('GBP');
  });
});

describe('a figure in another currency than its investment', () => {
  it('is asked about in every kind of row, with what to do about it', async () => {
    const other = { currency: 'USD' };
    const reading = await ops.read([
      flowOf(ALDER, EUROS, ['2024-05-31', 'distribution', '1.00'], other),
      markOf(ALDER, EUROS, '2024-06-30', '1.00', other),
      given('statement', {
        company: ALDER,
        vehicle: EUROS,
        asOf: '2024-06-30',
        paidIn: '1.00',
        ...other,
      }),
      given('notice', {
        company: ALDER,
        vehicle: EUROS,
        noticeType: 'notice_type.capital_call',
        issueDate: '2024-06-03',
        dueDate: '2024-06-17',
        amount: '1.00',
        ...other,
      }),
      given('security', {
        company: ALDER,
        vehicle: EUROS,
        securityClass: 'Common',
        securityType: 'security_type.common',
        cost: '1.00',
        ...other,
      }),
      given('holding', {
        company: ALDER,
        vehicle: EUROS,
        asOf: '2024-06-30',
        cost: '1.00',
        ...other,
      }),
    ]);
    const says =
      'This is in USD, and Trial Alder Works in Sample Elbow Co-Invest is kept in EUR. Nothing is converted on the way in: give it in EUR, or leave this row out. The currency of an investment is changed in its own form, while it has no amounts.';
    expect(reading.rows.map((row) => said(row, 'error'))).toEqual(reading.rows.map(() => [says]));
    expect(reading.rows.flatMap((row) => row.findings.map(({ field }) => field))).toContain(
      'currency',
    );
  });

  it('is asked about for a commitment and for what a client committed', async () => {
    const reading = await ops.read([
      given('cash_flow', {
        date: '2024-06-28',
        fund: DUNE_FUND,
        vehicle: FUNDS,
        flowType: 'flow_type.contribution',
        amount: '1.00',
        currency: 'USD',
      }),
      given('client_commitment', {
        client: PENSION,
        vehicle: DOLLARS,
        committed: '5000000.00',
        commitmentDate: '2024-01-31',
        currency: 'EUR',
      }),
    ]);
    expect(problemsOf(reading.rows)).toEqual([
      `Sheet 1 2: This is in USD, and ${DUNE_FUND} for ${FUNDS} is kept in EUR. Nothing is converted on the way in: give it in EUR, or leave this row out. The currency of a commitment is changed in its own form, while it has no amounts.`,
      `Sheet 1 3: This is in EUR, and ${DOLLARS} is kept in USD. What a client commits is kept in the currency of the vehicle: give it in USD, or give EUR as the currency of the vehicle.`,
    ]);
  });
});

describe('a new investment nobody names a currency for', () => {
  const NEW = 'Trial Maple Yards';
  const opens = (values: BookValues = {}): GivenRow =>
    given('holding', {
      company: NEW,
      vehicle: DOLLARS,
      sponsor: 'Example Tide Partners',
      dealType: 'deal_type.co_invest_equity',
      entryDate: '2023-05-31',
      ...values,
    });
  const paid = flowOf(NEW, DOLLARS, ['2023-05-31', 'contribution', '7000000.00'], {
    currency: 'GBP',
  });
  const worth = markOf(NEW, DOLLARS, '2023-12-31', '7500000.00', { currency: 'GBP' });

  it('takes the one its figures name, when it has no amount of its own', async () => {
    const reading = await ops.read([opens(), paid, worth]);
    expect(problemsOf(reading.rows)).toEqual([]);
    expect(notes(reading.rows)).toEqual([
      'No currency is given: GBP is used, the one of its figures.',
    ]);
  });

  it('takes the one of its vehicle when it lists amounts, and asks about figures in another', async () => {
    const reading = await ops.read([opens({ asOf: '2023-12-31', cost: '7000000.00' }), paid]);
    expect(problemsOf(reading.rows)).toEqual([
      `Cash flows 2: This is in GBP, and ${NEW} in ${DOLLARS} is kept in USD. Nothing is converted on the way in: give it in USD, or give GBP in the row that adds the investment.`,
    ]);
    const named = await ops.read([
      opens({ asOf: '2023-12-31', cost: '7000000.00', currency: 'GBP' }),
      paid,
    ]);
    expect(problemsOf(named.rows)).toEqual([]);
  });

  it('takes the one of its vehicle when its figures name two, and asks about the one that differs', async () => {
    const reading = await ops.read([
      opens(),
      paid,
      flowOf(NEW, DOLLARS, ['2023-08-31', 'contribution', '1000000.00'], { currency: 'USD' }),
    ]);
    expect(problemsOf(reading.rows)).toEqual([
      expect.stringContaining('Cash flows 2: This is in GBP'),
    ]);
  });
});

describe('the quarters of a company', () => {
  const quarter = (company: string, periodEnd: string, values: BookValues): GivenRow =>
    given('quarter', { company, periodEnd, revenueLtm: '90000000.00', ...values }, 'Quarters');

  it('are in the currency it reports in, which need not be the one of our investment', async () => {
    // Held in US dollars, and it reports in pounds.
    const staged = await ops.take([
      quarter(OAK, '2023-12-31', { currency: 'GBP' }),
      quarter(OAK, '2024-03-31', {}),
      quarter(HEATH, '2023-12-31', {}),
    ]);
    expect(problemsOf(staged.rows)).toEqual([]);
    expect(notes(staged.rows)).toEqual([
      'No currency is given: GBP is used, the one of the company\u2019s other quarters.',
      'No currency is given: GBP is used, the one of the investment.',
    ]);
    await ops.command(staged.id, { command: 'approve' });
    expect(await inTable('mon.quarterly_performance')).toBe('GBP 3');
  });

  it('keep the one they are on record in, but in their own form', async () => {
    const reading = await ops.read([quarter(OAK, '2023-12-31', { currency: 'USD', ev: '1.00' })]);
    expect(problemsOf(reading.rows)).toEqual([
      'Quarters 2: This is in USD, and the quarter at Dec 31, 2023 is on record in GBP. Nothing is converted on the way in: give the figures in GBP, or put the currency right in the form of that quarter.',
    ]);
    const record = await recordOf('quarter', { company: OAK, periodEnd: '2024-03-31' });
    const changed = await change('quarter', record.id, { currency: 'USD' });
    expect(changesOf(changed)).toEqual(['Currency at Mar 31, 2024: GBP to USD']);
    const [row] = await h.runtime.db.query<{ currency: string; revenue: string }>(
      'select currency, revenue_ltm::text as revenue from mon.quarterly_performance where id = $1',
      [record.id],
    );
    // Read in dollars from here on, as it is written: no figure is converted.
    expect(row).toEqual({ currency: 'USD', revenue: '90000000.00' });
    const event = (await eventsOf(h, record.id)).at(-1);
    expect(event?.details).toMatchObject({
      before: { currency: 'GBP' },
      after: { currency: 'USD' },
    });
    await change('quarter', record.id, { currency: 'GBP' });
  });
});

describe('the currency of a record', () => {
  it('stays while an investment has amounts, in its own form too', async () => {
    const record = await recordOf('holding', { company: ALDER });
    expect(await refusal('holding', record.id, { currency: 'USD' })).toEqual([
      `${ALDER} in ${EUROS} has amounts on record in EUR, so it stays in EUR: none of them is converted, or read in another currency than it was given in. If the currency is wrong, take those amounts out first.`,
    ]);
    const commitment = await recordOf('commitment', { fund: DUNE_FUND });
    expect(await refusal('commitment', commitment.id, { currency: 'USD' })).toEqual([
      expect.stringContaining('has amounts on record in EUR, so it stays in EUR'),
    ]);
  });

  it('changes in its form while it has none, and takes the position of a commitment with it', async () => {
    const [NEW, FUND] = ['Trial Birch Yards', 'Placeholder Ridge Fund I'];
    await ops.command(
      (
        await ops.take([
          given('holding', {
            company: NEW,
            vehicle: DOLLARS,
            sponsor: 'Example Tide Partners',
            dealType: 'deal_type.co_invest_equity',
            entryDate: '2024-05-31',
          }),
          given('commitment', {
            vehicle: FUNDS,
            fund: FUND,
            sponsor: 'Example Tide Partners',
            committed: '4000000.00',
            commitmentDate: '2024-05-31',
          }),
        ])
      ).id,
      { command: 'approve' },
    );
    const holding = await recordOf('holding', { company: NEW });
    expect(changesOf(await change('holding', holding.id, { currency: 'EUR' }))).toEqual([
      'Currency: USD to EUR',
    ]);
    const commitment = await recordOf('commitment', { fund: FUND });
    expect(changesOf(await change('commitment', commitment.id, { currency: 'GBP' }))).toEqual([
      'Currency: USD to GBP',
    ]);
    const carrier = await h.runtime.db.query<{ currency: string }>(
      `select i.currency from core.commitment c join core.investment i on i.id = c.position_id
        where c.id = $1`,
      [commitment.id],
    );
    expect(carrier).toEqual([{ currency: 'GBP' }]);
  });

  it('is that of its clients’ commitments when it is a vehicle’s, and its investments keep theirs', async () => {
    const record = await recordOf('vehicle', { vehicle: DOLLARS });
    const row = await change('vehicle', record.id, { currency: 'GBP' });
    expect(said(row, 'warning')).toEqual([
      `${DOLLARS} is in GBP from here on. The investments and the fund commitments it has on record stay in their own currency. What 1 client committed to it is read in GBP from here on, as it is written: no amount is converted.`,
    ]);
    expect(await currencyOf('core.vehicle', 'name', DOLLARS)).toBe('GBP');
    const committed = await recordOf('client_commitment', { client: TEACHERS, vehicle: DOLLARS });
    expect(committed.values).toMatchObject({ currency: 'GBP', committed: '20000000.00' });
    expect(await currencyOf('core.investment', 'investment_number', 'FX-002')).toBe('USD');
    await change('vehicle', record.id, { currency: 'USD' });
    expect(await inTable('core.lp_commitment')).toBe('EUR 2, USD 1');
  });
});

describe('the rest of the book', () => {
  it('takes a plan in another currency than its vehicle, given anew as one figure', async () => {
    const plan = (values: BookValues): GivenRow =>
      given('commitment_plan', { vehicle: FUNDS, year: '2026', ...values }, 'Commitment plan');
    const staged = await ops.take([plan({ planned: '30000000.00', currency: 'EUR' })]);
    expect(problemsOf(staged.rows)).toEqual([]);
    await ops.command(staged.id, { command: 'approve' });
    expect(await inTable('mon.pacing_plan')).toBe('EUR 1');
    const [silent, dollars] = await Promise.all([
      ops.read([plan({ planned: '35000000.00' })]),
      ops.read([plan({ planned: '35000000.00', currency: 'USD' })]),
    ]);
    // A row that names none is about the plan as it stands.
    expect(changesOf(silent.rows[0])).toEqual([
      'Planned commitments in 2026: 30000000.00 to 35000000.00',
    ]);
    expect(changesOf(dollars.rows[0])).toEqual([
      'Planned commitments in 2026: 30000000.00 to 35000000.00',
      'Currency in 2026: EUR to USD',
    ]);
  });

  it('keeps what a fund holds in the currency of the fund, and its form puts it right', async () => {
    const held = (values: BookValues): GivenRow =>
      given('fund_holding', { fund: DUNE_FUND, company: 'Trial Reed Mills', ...values }, 'Held');
    const staged = await ops.take([held({ asOf: '2024-12-31', cost: '60000000.00' })]);
    expect(notes(staged.rows)).toEqual(['No currency is given: EUR is used, the one of the fund.']);
    await ops.command(staged.id, { command: 'approve' });
    expect(await inTable('mon.fund_holding_value')).toBe('EUR 1');
    const other = await ops.read([
      held({ asOf: '2024-12-31', value: '70000000.00', currency: 'USD' }),
    ]);
    expect(problemsOf(other.rows)).toEqual([
      'Held 2: This is in USD, and the figures on record at Dec 31, 2024 are in EUR. Nothing is converted on the way in: give them in EUR, or put the currency right in the form of that record.',
    ]);
    const record = await recordOf('fund_holding', { company: 'Trial Reed Mills' });
    const row = await change('fund_holding', record.id, { currency: 'USD' });
    expect(changesOf(row)).toEqual(['Currency at Dec 31, 2024: EUR to USD']);
    expect(await inTable('mon.fund_holding_value', "status = 'record_status.approved'")).toBe(
      'USD 1',
    );
  });

  it('lists what a fund holds by value within one currency, and adds up no two', async () => {
    const held = (company: string, value: string, currency?: string): GivenRow =>
      given('fund_holding', {
        fund: DUNE_FUND,
        company,
        asOf: '2024-12-31',
        cost: '8000000.00',
        value,
        ...(currency === undefined ? {} : { currency }),
      });
    await takeAndApprove(ops, [
      held('Trial Moss Pumps', '40000000.00', 'JPY'),
      held('Sample Fern Kilns', '9000000.00'),
      held('Trial Vetch Yarns', '900000000.00', 'JPY'),
      held('Sample Quill Print', '30000000.00'),
    ]);
    const { items } = await ops.records('sponsor', '?q=dune');
    const page = sponsorDetail.parse(
      (
        await h
          .http()
          .get(`/api/v1/sponsors/${items[0]?.id ?? ''}`)
          .set('authorization', h.as('ops.one'))
          .expect(200)
      ).body,
    );
    const fund = page.funds.find(({ name }) => name === DUNE_FUND);
    expect(fund?.held.companies.map((c) => [c.companyName, c.currency, c.value])).toEqual([
      ['Sample Quill Print', 'EUR', '30000000.00'],
      ['Sample Fern Kilns', 'EUR', '9000000.00'],
      ['Trial Vetch Yarns', 'JPY', '900000000.00'],
      ['Trial Moss Pumps', 'JPY', '40000000.00'],
      ['Trial Reed Mills', 'USD', null],
    ]);
    expect(fund?.held.total).toBeNull();
  });

  it('reads a base case like the quarters of its company, and like its investment without them', async () => {
    const kase = (company: string, vehicle: string, values: BookValues = {}): GivenRow =>
      given(
        'base_case',
        {
          company,
          vehicle,
          caseDate: '2021-03-01',
          plannedExit: '2026-06-30',
          exitMultiple: '11',
          moic: '2.2',
          irr: '0.18',
          note: 'The paper of the investment committee',
          ...values,
        },
        'Base cases',
      );
    const year = (company: string, vehicle: string, values: BookValues = {}): GivenRow =>
      given(
        'base_case_year',
        {
          company,
          vehicle,
          caseDate: '2021-03-01',
          periodEnd: '2024-12-31',
          revenueLtm: '100000000.00',
          ...values,
        },
        'Base case years',
      );
    const staged = await team.take([
      kase(OAK, DOLLARS),
      year(OAK, DOLLARS),
      kase(ALDER, EUROS),
      kase(HEATH, DOLLARS, { currency: 'USD' }),
      year(HEATH, DOLLARS),
    ]);
    expect(problemsOf(staged.rows)).toEqual([]);
    expect(notes(staged.rows)).toEqual([
      'No currency is given: GBP is used, the one of the company\u2019s quarters.',
      'No currency is given: GBP is used, the one of the company\u2019s quarters.',
      'No currency is given: EUR is used, the one of the investment.',
    ]);
    await team.command(staged.id, { command: 'approve' });
    expect(await inTable('mon.underwriting_case')).toBe('EUR 1, GBP 1, USD 1');
    const mixed = await team.read([year(OAK, DOLLARS, { currency: 'EUR' })]);
    expect(problemsOf(mixed.rows)[0]).toContain('This is in EUR');
  });

  it('keeps a class of shares in the currency of its investment', async () => {
    const staged = await ops.take([
      given(
        'security',
        {
          company: HEATH,
          vehicle: DOLLARS,
          securityClass: 'Common',
          securityType: 'security_type.common',
          sharesHeld: '1000',
          cost: '4000000.00',
        },
        'Securities',
      ),
    ]);
    expect(problemsOf(staged.rows)).toEqual([]);
    expect(notes(staged.rows)).toContain(
      'No currency is given: GBP is used, the one of the investment.',
    );
    await ops.command(staged.id, { command: 'approve' });
    expect(await inTable('mon.security_class_version')).toBe('GBP 1');
    expect(await inTable('mon.holding_movement')).toBe('GBP 1');
  });

  it('says of a class in its own currency what the row leaves to work out or to correct', async () => {
    const holds = (company: string, vehicle: string, values: BookValues): GivenRow =>
      given(
        'security',
        {
          company,
          vehicle,
          securityClass: 'Series A',
          securityType: 'security_type.preferred',
          cost: '3000000.00',
          costPerShare: '1500.00',
          ...values,
        },
        'Securities',
      );
    const { rows } = await ops.read([
      holds(HEATH, DOLLARS, {}),
      holds(OAK, DOLLARS, {}),
      holds(ALDER, EUROS, { sharesHeld: '1500' }),
    ]);
    const says = rows.flatMap((row) =>
      row.findings
        .filter(({ code }) => code === 'shares_worked_out' || code === 'cost_disagrees')
        .map(({ message }) => message),
    );
    expect(says).toEqual([
      'The number of shares follows from the others: GBP 3,000,000 at GBP 1,500.00 a share is 2,000 shares.',
      'The number of shares follows from the others: $3,000,000 at $1,500.00 a share is 2,000 shares.',
      '1,500 shares that cost EUR 3,000,000 cost EUR 2,000.00 each, and the cost per share says EUR 1,500.00. Correct one of the three.',
    ]);
  });

  it('leaves the record of an investment alone when a payment moves to one in another currency', async () => {
    const flow = await recordOf('cash_flow', { company: OAK, amount: '5000000.00' });
    expect(
      await refusal('cash_flow', flow.id, { company: ALDER, vehicle: EUROS, currency: 'USD' }),
    ).toEqual([
      expect.stringContaining(`This is in USD, and ${ALDER} in ${EUROS} is kept in EUR.`),
    ]);
  });

  it('says of a row the version before held for its currency what to do now, and takes it in', async () => {
    const rows = [
      flowOf(ALDER, EUROS, ['2023-05-31', 'distribution', '250000.00'], { currency: 'EUR' }),
      flowOf(ALDER, EUROS, ['2023-08-31', 'distribution', '150000.00']),
    ];
    const first = await ops.take(rows, undefined, 'held-before.xlsx');
    // As a book saved by the version before this one holds the two.
    const held = [`This is in EUR`, `${EUROS} is kept in EUR`];
    for (const [i, why] of held.entries())
      await h.runtime.db.query(
        `update stg.intake_row
            set status = 'flagged', payload = jsonb_set(payload, '{effect}', '"problem"'), validation = $2::jsonb
          where id = $1`,
        [
          first.rows[i]!.id,
          JSON.stringify([
            {
              code: 'currency',
              severity: 'error',
              message: `${why}. The book holds USD only for now, so the row cannot be taken in yet.`,
              field: 'currency',
              cell: null,
            },
          ]),
        ],
      );
    const kept = await ops.file(first.id);
    expect(kept.counts).toMatchObject({ new: 0, problem: 2 });
    expect(kept.rows.map((row) => said(row, 'error'))).toEqual(
      held.map((why) => [
        `${why}. When this file was added, the book could hold USD alone. Add the file again to take the row in.`,
      ]),
    );
    const again = await ops.take(rows, undefined, 'held-before.xlsx');
    expect(again).toMatchObject({ id: first.id, duplicate: true, counts: { new: 2, problem: 0 } });
    expect(again.rows.map(({ status, findings }) => [status, findings.map((f) => f.code)])).toEqual(
      first.rows.map(({ findings }) => ['validated', findings.map((f) => f.code)]),
    );
    const added = await ops.command(first.id, { command: 'approve' });
    expect(added.rows.map((row) => row.status)).toEqual(['promoted', 'promoted']);
    const paid = (await ops.records('cash_flow', '?q=alder')).items.map(({ values }) => values);
    expect(
      paid
        .filter(({ date }) => date?.startsWith('2023'))
        .map(({ date, amount, currency }) => `${date} ${amount} ${currency}`)
        .sort(),
    ).toEqual(['2023-05-31 250000.00 EUR', '2023-08-31 150000.00 EUR']);
  });

  it('has no record in another currency than what it belongs to, whichever way it came in', async () => {
    expect(await recordsInAnotherCurrency(h)).toEqual([]);
  });
});
