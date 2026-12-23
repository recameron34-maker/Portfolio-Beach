import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sponsorDetail } from '@pb/contracts';
import type { BookRecord, BookRow, SponsorDetail } from '@pb/contracts';
import {
  CO_INVEST,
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
 * What a sponsor's fund has in each of its companies at a date (decision 0041, D22): the figures of
 * the whole fund, one row in force for a fund, a company and a date.
 */

const FUND = 'Example Harbor Fund IV';
const SPONSOR = 'Example Harbor Partners';
const OAK = 'Trial Oak Group';
const ELM = 'Trial Elm Foods';
const FIRST = '2025-03-31';
const SECOND = '2025-06-30';

let h: Harness;
let ops: BookAs;
/** Operations inside the walls that are put up here. */
let inside: BookAs;
const INSIDER_ID = randomUUID();

beforeAll(async () => {
  h = await startHarness({
    emptyBook: true,
    bookReader: rowsReader,
    extraUsers: () => [
      {
        id: INSIDER_ID,
        externalId: 'ops.inside',
        displayName: 'Test inside',
        email: 'inside@portfolio-beach.example',
        roles: ['operations' as const],
        clientIds: [],
      },
    ],
  });
  ops = bookAs(h, 'ops.one');
  inside = bookAs(h, 'ops.inside');
});
afterAll(async () => {
  await h.close();
});

const held = (values: GivenRow['values']): GivenRow => ({
  kind: 'fund_holding',
  values: { fund: FUND, sponsor: SPONSOR, company: OAK, ...values },
});
const said = (row: BookRow | undefined, severity: string): string[] =>
  (row?.findings ?? []).filter((f) => f.severity === severity).map((f) => f.message);
const recordOf = async (company: string, who = ops): Promise<BookRecord | undefined> =>
  (await who.records('fund_holding')).items.find((r) => r.values.company === company);

/** The rows of one company as the table keeps them, oldest date first. */
const kept = (company: string): Promise<Record<string, unknown>[]> =>
  h.runtime.db.query(
    `select x.id, x.as_of::text as "asOf", x.cost::text, x.value::text, x.ownership::float8 as ownership,
            replace(x.status, 'record_status.', '') as status, x.approval_reason as reason, x.source_locator as locator
       from mon.fund_holding_value x join core.portfolio_company c on c.id = x.portfolio_company_id
      where c.name = $1 order by x.as_of, x.created_at`,
    [company],
  );

const sponsorPage = async (who = 'ops.one', asOf = ''): Promise<SponsorDetail> => {
  const [sponsor] = (await inside.records('sponsor', '?q=harbor')).items;
  const path = `/api/v1/sponsors/${sponsor?.id ?? ''}${asOf === '' ? '' : `?asOf=${asOf}`}`;
  return sponsorDetail.parse(
    (await h.http().get(path).set('authorization', h.as(who)).expect(200)).body,
  );
};

describe('what a fund holds', () => {
  it('is a link while no figure is given, and asks for no date', async () => {
    const staged = await ops.take([held({ sector: 'sector.software' })]);
    expect(problemsOf(staged.rows)).toEqual([]);
    // There is no amount here to be in a currency.
    expect(staged.findings).toEqual([]);
    await ops.command(staged.id, { command: 'approve' });
    expect(await countOf(h, 'mon.fund_holding_value')).toBe(0);
    expect((await recordOf(OAK))?.values).toMatchObject({
      fund: FUND,
      company: OAK,
      sector: 'sector.software',
      asOf: null,
      cost: null,
      value: null,
      ownership: null,
      currency: null,
    });
    const [fund] = (await sponsorPage()).funds;
    expect(fund?.held).toMatchObject({ asOf: null, laterAsOf: null, total: null });
    expect(fund?.held.companies).toMatchObject([
      { companyName: OAK, sector: 'sector.software', asOf: null, cost: null, multiple: null },
    ]);
  });

  it('keeps the figures of the whole fund at their date, with who approved them and from where', async () => {
    const staged = await ops.take([
      held({ asOf: FIRST, cost: '120000000.00', value: '180000000.00', ownership: '0.62' }),
      held({ company: ELM, asOf: FIRST, cost: '80000000.00', value: '60000000.00' }),
    ]);
    expect(problemsOf(staged.rows)).toEqual([]);
    expect(effectsOf(staged.rows)).toEqual(['changed', 'new']);
    expect(changesOf(staged.rows[0])).toEqual([
      "Fund's cost at Mar 31, 2025: none to 120000000.00",
      "Fund's value at Mar 31, 2025: none to 180000000.00",
      "Fund's ownership at Mar 31, 2025: none to 0.62",
    ]);
    await ops.command(staged.id, { command: 'approve', reason: 'The report of the first quarter' });

    const [row] = await kept(OAK);
    expect(row).toMatchObject({
      asOf: FIRST,
      cost: '120000000.00',
      value: '180000000.00',
      ownership: 0.62,
      status: 'approved',
      reason: 'The report of the first quarter',
      locator: `intake_file:${staged.id}/row:1`,
    });
    const [event] = await eventsOf(h, String(row?.id));
    expect(event).toMatchObject({
      action: 'fund_holding_value.create',
      entity: 'mon.fund_holding_value',
      reason: 'The report of the first quarter',
      details: {
        about: `${OAK} held by ${FUND}`,
        asOf: FIRST,
        cost: { before: null, after: '120000000.00' },
        ownership: { before: null, after: '0.62' },
        fileName: 'holdings.xlsx',
      },
    });
    const record = await recordOf(OAK);
    expect(record).toMatchObject({ source: 'holdings.xlsx, row 2 of Sheet 1' });
    expect(record?.values).toMatchObject({
      asOf: FIRST,
      cost: '120000000.00',
      value: '180000000.00',
      ownership: '0.62',
      currency: 'USD',
    });
  });

  it('is on the page of its sponsor with its multiple, added up over one date', async () => {
    const [fund] = (await sponsorPage()).funds;
    expect(fund?.holdings).toBe(2);
    expect(fund?.held).toMatchObject({
      asOf: FIRST,
      laterAsOf: null,
      total: { companies: 2, cost: '200000000', value: '240000000', multiple: '1.2' },
      companies: [
        { companyName: OAK, asOf: FIRST, multiple: '1.5', ownership: '0.62' },
        { companyName: ELM, asOf: FIRST, multiple: '0.75', ownership: null, currency: 'USD' },
      ],
    });
  });

  it('says the same again without changing anything', async () => {
    const again = await ops.read([
      held({ asOf: FIRST, cost: '120000000.00', value: '180000000.00', ownership: '0.62' }),
    ]);
    expect(effectsOf(again.rows)).toEqual(['unchanged']);
  });

  it('is another row at another date, and the page tells the newer from the older', async () => {
    await takeAndApprove(ops, [
      held({ asOf: SECOND, cost: '120000000.00', value: '210000000.00' }),
    ]);
    expect((await kept(OAK)).map((row) => [row.asOf, row.value, row.status])).toEqual([
      [FIRST, '180000000.00', 'approved'],
      [SECOND, '210000000.00', 'approved'],
    ]);
    expect((await recordOf(OAK))?.values).toMatchObject({ asOf: SECOND, ownership: null });
    const [now] = (await sponsorPage()).funds;
    expect(now?.held).toMatchObject({
      asOf: SECOND,
      laterAsOf: null,
      // Only what is of the same date adds up.
      total: { companies: 1, cost: '120000000', value: '210000000', multiple: '1.75' },
      companies: [
        { companyName: OAK, asOf: SECOND },
        { companyName: ELM, asOf: FIRST },
      ],
    });
    // The page of an earlier day shows what was known for it, and that there is more.
    const [then] = (await sponsorPage('ops.one', '2025-05-15')).funds;
    expect(then?.held).toMatchObject({
      asOf: FIRST,
      laterAsOf: SECOND,
      total: { companies: 2 },
      companies: [{ asOf: FIRST, value: '180000000.00' }, { asOf: FIRST }],
    });
  });

  it('is superseded by a correction, which carries what nobody restated', async () => {
    const staged = await ops.take([held({ asOf: FIRST, value: '175000000.00' })]);
    expect(changesOf(staged.rows[0])).toEqual([
      "Fund's value at Mar 31, 2025: 180000000.00 to 175000000.00",
    ]);
    await ops.command(staged.id, { command: 'approve' });
    const [old, corrected] = await kept(OAK);
    expect(old).toMatchObject({ value: '180000000.00', status: 'superseded' });
    expect(corrected).toMatchObject({
      asOf: FIRST,
      cost: '120000000.00',
      value: '175000000.00',
      ownership: 0.62,
      status: 'approved',
    });
    const [event] = await eventsOf(h, String(corrected?.id));
    expect(event?.details).toMatchObject({
      value: { before: '180000000.00', after: '175000000.00' },
      supersedes: old?.id,
    });
    expect(event?.details).not.toHaveProperty('cost');
  });
});

describe('a figure of a fund that cannot be kept', () => {
  it('needs its date', async () => {
    const { rows } = await ops.read([
      held({ cost: '1.00', value: '2.00' }),
      held({ company: ELM, ownership: '0.1' }),
    ]);
    expect(problemsOf(rows)).toEqual([
      "Sheet 1 2: As of is missing: fund's cost and fund's value are for a date. Give it here, or once for the whole sheet.",
      "Sheet 1 3: As of is missing: fund's ownership is for a date. Give it here, or once for the whole sheet.",
    ]);
  });

  it('is asked about when two rows disagree, and kept as one when they say the same', async () => {
    const { rows } = await ops.read([
      held({ company: 'Trial Ash Tools', asOf: FIRST, cost: '5.00' }),
      held({ company: 'Trial Ash Tools', asOf: FIRST, cost: '5.00', value: '7.00' }),
      held({ company: 'Trial Ash Tools', asOf: FIRST, value: '8.00' }),
    ]);
    expect(said(rows[1], 'note')).toEqual([
      'Row 2 is about the same fund holding: the two are kept as one.',
    ]);
    expect(problemsOf(rows)).toEqual([
      "Sheet 1 4: Row 3 gives another fund's value for Trial Ash Tools held by Example Harbor Fund IV at Mar 31, 2025. Correct one of the two.",
    ]);
  });

  it('is a share of more than all of it, in another currency, or less than nothing', async () => {
    const { rows } = await ops.read([
      held({ asOf: SECOND, ownership: '62' }),
      held({ company: ELM, asOf: SECOND, cost: '1.00', currency: 'EUR' }),
      held({ company: 'Trial Ash Tools', asOf: SECOND, value: '-5.00' }),
      // The names alone are in no currency.
      held({ company: 'Trial Fir Yards', currency: 'EUR' }),
    ]);
    expect(problemsOf(rows)).toEqual([
      "Sheet 1 2: The fund's ownership must be between 0 and 1, where 1 is all of it.",
      'Sheet 1 3: This is in EUR. The book holds USD only for now, so the row cannot be taken in yet.',
    ]);
    expect(said(rows[2], 'warning')).toContain('The value is less than zero. Check its sign.');
  });
});

describe('the form of what a fund holds', () => {
  const change = async (values: BookRecord['values'], company = OAK): Promise<BookRow[]> => {
    const record = await recordOf(company);
    const sent = await ops.enter({ kind: 'fund_holding', recordId: record?.id ?? '', values });
    await ops.command(sent.id, { command: 'approve' });
    return sent.rows;
  };

  it('puts right the figures at their date, and starts from none at another', async () => {
    const [row] = await change({ ownership: '0.6' });
    expect(changesOf(row)).toEqual(["Fund's ownership at Jun 30, 2025: none to 0.6"]);
    expect((await recordOf(OAK))?.values).toMatchObject({
      asOf: SECOND,
      cost: '120000000.00',
      value: '210000000.00',
      ownership: '0.6',
    });
    await change({ asOf: '2025-07-31', value: '215000000.00' });
    expect((await recordOf(OAK))?.values).toMatchObject({
      asOf: '2025-07-31',
      cost: null,
      value: '215000000.00',
      ownership: null,
    });
  });

  it('takes out the figures of a date once all are emptied', async () => {
    await change({ value: null });
    expect((await recordOf(OAK))?.values).toMatchObject({ asOf: SECOND, value: '210000000.00' });
    const last = (await kept(OAK)).at(-1);
    expect(last).toMatchObject({ asOf: '2025-07-31', status: 'superseded' });
    expect((await eventsOf(h, String(last?.id))).at(-1)).toMatchObject({
      action: 'fund_holding_value.supersede',
      details: { value: { before: '215000000.00', after: null } },
    });
  });

  it('does not take out figures without their date', async () => {
    const record = await recordOf(OAK);
    const answer = await ops
      .post('entries', {
        kind: 'fund_holding',
        recordId: record?.id ?? '',
        values: { asOf: null, cost: null, value: null, ownership: null },
      })
      .expect(400);
    expect(answer.body).toMatchObject({
      errors: [
        {
          path: 'values.asOf',
          message:
            'As of is missing: it says whose figures are taken out. Leave it as it was, or leave the figures.',
        },
      ],
    });
  });

  it('is about one fund and one company, whatever is typed over their names', async () => {
    const record = await recordOf(OAK);
    const answer = await ops
      .post('entries', {
        kind: 'fund_holding',
        recordId: record?.id ?? '',
        values: { company: ELM },
      })
      .expect(400);
    expect(answer.body).toMatchObject({
      errors: [
        {
          path: 'values.company',
          message: `This is what ${FUND} holds of ${OAK}. Add another company or another fund as a new one.`,
        },
      ],
    });
  });
});

describe('what a report says of a company beside its figures', () => {
  const ROWAN = 'Trial Rowan Clinics';
  const valuesOf = async (company: string): Promise<BookRecord['values'] | undefined> =>
    (await recordOf(company))?.values;
  const holdingEvents = async (company: string) =>
    eventsOf(h, (await recordOf(company))?.id).then((events) =>
      events.map(({ action, details }) => [action, details.firstInvested]),
    );

  it('is kept with the company and with since when the fund holds it', async () => {
    const staged = await ops.take([
      held({
        company: ROWAN,
        sector: 'sector.healthcare',
        geography: 'geography.north_america',
        headOfficeCountry: 'US',
        firstInvested: '2022-03-14',
        asOf: FIRST,
        cost: '84500000.00',
      }),
    ]);
    expect(staged.rows[0]?.findings.filter((f) => f.severity !== 'note')).toEqual([]);
    await ops.command(staged.id, { command: 'approve' });
    expect(await valuesOf(ROWAN)).toMatchObject({
      sector: 'sector.healthcare',
      headOfficeCountry: 'US',
      firstInvested: '2022-03-14',
    });
    expect((await ops.records('company', '?q=rowan')).items[0]?.values).toMatchObject({
      sector: 'sector.healthcare',
      geography: 'geography.north_america',
      headOfficeCountry: 'US',
    });
    expect(await holdingEvents(ROWAN)).toEqual([
      ['fund_holding.create', { before: null, after: '2022-03-14' }],
    ]);
  });

  it('fills what our record lacks and changes nothing that it has', async () => {
    const before = await ops.records('company', '?q=trial%20oak');
    expect(before.items[0]?.values).toMatchObject({
      sector: 'sector.software',
      geography: null,
      headOfficeCountry: null,
    });
    const staged = await ops.take([
      held({
        sector: 'sector.business_services',
        geography: 'geography.europe',
        headOfficeCountry: 'DE',
      }),
    ]);
    expect(changesOf(staged.rows[0])).toEqual([
      'Geography: none to geography.europe',
      'Country: none to DE',
    ]);
    expect(said(staged.rows[0], 'note')).toEqual([
      `Sector is Business services here and Software on record for ${OAK}: ours is kept. Change it in the company's own form if this one is right.`,
    ]);
    await ops.command(staged.id, { command: 'approve' });
    expect((await ops.records('company', '?q=trial%20oak')).items[0]?.values).toMatchObject({
      sector: 'sector.software',
      geography: 'geography.europe',
      headOfficeCountry: 'DE',
    });
    // What is typed over a fact in the record's own form is meant.
    const record = await recordOf(OAK);
    const sent = await ops.enter({
      kind: 'fund_holding',
      recordId: record?.id ?? '',
      values: { sector: 'sector.business_services' },
    });
    expect(changesOf(sent.rows[0])).toEqual([
      'Sector: sector.software to sector.business_services',
    ]);
  });

  it('gives a day where only the month was known, and not a month where the day is', async () => {
    // The month alone is read as the last day of it (values.ts of @pb/validation).
    const again = await ops.read([held({ company: ROWAN, firstInvested: '2022-03-31' })]);
    expect(effectsOf(again.rows)).toEqual(['unchanged']);
    await takeAndApprove(ops, [held({ company: ELM, firstInvested: '2021-06-30' })]);
    const staged = await ops.take([held({ company: ELM, firstInvested: '2021-06-08' })]);
    expect(changesOf(staged.rows[0])).toEqual(['First invested: 2021-06-30 to 2021-06-08']);
    await ops.command(staged.id, { command: 'approve' });
    expect(await holdingEvents(ELM)).toEqual([
      ['fund_holding.create', undefined],
      ['fund_holding.update', { before: null, after: '2021-06-30' }],
      ['fund_holding.update', { before: '2021-06-30', after: '2021-06-08' }],
    ]);
  });

  it('is asked about when it cannot be, and when two rows disagree', async () => {
    const { rows } = await ops.read([
      held({ company: ELM, firstInvested: '2025-05-02', asOf: FIRST, cost: '80000000.00' }),
      held({ company: 'Trial Ash Tools', firstInvested: '2026-02-01' }),
      held({ company: 'Trial Fir Yards', firstInvested: '2020-01-15' }),
      held({ company: 'Trial Fir Yards', firstInvested: '2020-02-15' }),
    ]);
    expect(rows.map((row) => said(row, 'warning'))).toEqual([
      [
        'The first investment is on May 2, 2025, after Mar 31, 2025, the day these figures are for. Check the two dates.',
      ],
      ['Feb 1, 2026 has not come yet.'],
      [],
      [
        `Row 4 gives another first invested for Trial Fir Yards held by ${FUND}: that one is kept, this one is not.`,
      ],
    ]);
  });

  it('is taken out again in the form of the record', async () => {
    const record = await recordOf(ELM);
    const sent = await ops.enter({
      kind: 'fund_holding',
      recordId: record?.id ?? '',
      values: { firstInvested: null },
    });
    expect(changesOf(sent.rows[0])).toEqual(['First invested: 2021-06-08 to none']);
    await ops.command(sent.id, { command: 'approve' });
    expect(await valuesOf(ELM)).toMatchObject({ firstInvested: null, cost: '80000000.00' });
  });
});

describe('a wall', () => {
  const wall = async (name: string, entity: string, id: string): Promise<void> => {
    const { db } = h.runtime;
    const [made] = await db.query<{ id: string }>(
      'insert into core.wall (name) values ($1) returning id',
      [name],
    );
    await db.query('insert into core.wall_member (wall_id, user_id) values ($1, $2)', [
      made?.id,
      INSIDER_ID,
    ]);
    await db.query(
      'insert into core.walled_record (wall_id, entity, entity_id) values ($1, $2, $3)',
      [made?.id, entity, id],
    );
  };

  it('around a position of ours keeps its company off the page of the fund that holds it too', async () => {
    await takeAndApprove(ops, [
      {
        kind: 'holding',
        values: {
          investmentNumber: 'SB-001',
          company: ELM,
          vehicle: CO_INVEST,
          sponsor: 'Placeholder Capital',
          entryDate: '2023-05-31',
          asOf: FIRST,
          cost: '10000000.00',
        },
      },
    ]);
    const [position] = (await ops.records('holding')).items;
    await wall('Project Shoal', 'investment', position?.id ?? '');
    const of = async (who: string): Promise<unknown> => {
      const [fund] = (await sponsorPage(who)).funds;
      const { companies = [], total } = fund?.held ?? {};
      return { companies: companies.map((c) => c.companyName), total: total?.companies };
    };
    const ROWAN = 'Trial Rowan Clinics';
    expect(await of('ops.inside')).toEqual({ companies: [OAK, ELM, ROWAN], total: 1 });
    expect(await of('ops.one')).toEqual({ companies: [OAK, ROWAN], total: 1 });
    expect(await recordOf(ELM)).toBeUndefined();
    expect(await recordOf(ELM, inside)).toBeDefined();
  });

  it('around its sponsor keeps all of it from whoever is outside', async () => {
    const [sponsor] = (await inside.records('sponsor', '?q=harbor')).items;
    await wall('Project Reef', 'sponsor', sponsor?.id ?? '');
    expect((await ops.records('fund_holding')).items).toEqual([]);
    const sent = await ops.read([held({ asOf: FIRST, value: '1.00' })]);
    expect(sent.rows).toEqual([]);
    expect(JSON.stringify(sent)).not.toContain('175000000');
    expect((await recordOf(OAK, inside))?.values.value).toBe('210000000.00');
    await h
      .http()
      .get(`/api/v1/sponsors/${sponsor?.id ?? ''}`)
      .set('authorization', h.as('ops.one'))
      .expect(404);
  });
});
