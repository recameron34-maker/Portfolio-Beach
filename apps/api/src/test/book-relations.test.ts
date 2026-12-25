import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { investmentPage, problemDetails } from '@pb/contracts';
import type { BookEntryBody, BookKind, BookRecord, BookRow, BookValues } from '@pb/contracts';
import {
  CLIENT,
  CO_INVEST,
  CO_INVEST_TWO,
  FUND_THREE,
  PROGRAM,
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
 * Every kind of record that says who and what there is, when a later file or its form says
 * something else of it, and what stops it (decision 0041, D6 and D7).
 */

let h: Harness;
let ops: BookAs;
const GROWTH = 'Example Growth Partners';
const PLACEHOLDER = 'Placeholder Capital';

beforeAll(async () => {
  h = await startHarness({ emptyBook: true, bookReader: rowsReader });
  ops = bookAs(h, 'ops.one');
  await takeAndApprove(ops, smallBook);
});
afterAll(async () => {
  await h.close();
});

const only = async (kind: BookKind, q: string): Promise<BookRecord> => {
  const { items } = await ops.records(kind, `?q=${encodeURIComponent(q)}`);
  const [found] = items;
  if (found === undefined || items.length !== 1)
    throw new Error(`${items.length} records of ${kind} for "${q}"`);
  return found;
};
const codesOf = (row: BookRow | undefined): string[] => (row?.findings ?? []).map((f) => f.code);
const saysOf = (row: BookRow | undefined, code: string): string | undefined =>
  row?.findings.find((f) => f.code === code)?.message;
/** What a form that cannot be kept is told, field by field. */
const refusal = async (body: BookEntryBody): Promise<string[]> => {
  const { errors } = problemDetails.parse((await ops.post('entries', body).expect(400)).body);
  return (errors ?? []).map((e) => `${e.path}: ${e.message}`);
};

describe('a deal', () => {
  const deal = (values: BookValues): GivenRow => ({ kind: 'deal', values });
  const kite = { name: 'Project Example Kite', sponsor: GROWTH };

  it('is opened with what the file gives, and is listed for its form', async () => {
    const rows = [
      deal({
        ...kite,
        company: 'Trial Kite Works',
        fund: FUND_THREE,
        receivedDate: '2025-03-03',
        source: 'Sponsor call',
      }),
    ];
    const reading = await ops.read(rows);
    expect(reading.rows[0]?.findings.map((f) => f.message)).toEqual([
      'No deal type is given: it is opened as a co-investment.',
    ]);
    await takeAndApprove(ops, rows);
    const record = await only('deal', 'kite');
    const { owner, ...values } = record.values;
    // Whoever approved it leads it, and what the file does not say of it stays empty.
    expect(owner).not.toBeNull();
    expect(Object.fromEntries(Object.entries(values).filter(([, v]) => v !== null))).toEqual({
      name: 'Project Example Kite',
      company: 'Trial Kite Works',
      sponsor: GROWTH,
      fund: FUND_THREE,
      dealType: 'deal_type.co_invest_equity',
      receivedDate: '2025-03-03',
      currency: 'USD',
      source: 'Sponsor call',
      stage: 'deal_stage.sourced',
    });
    expect(values).toMatchObject({ sector: null, geography: null, targetCommitment: null });
    expect(values).toMatchObject({ note: null, answerBy: null, nextStep: null, outcome: null });
    expect(effectsOf((await ops.read(rows)).rows)).toEqual(['unchanged']);
  });

  it('is changed by what a later file knows of it, figure by figure, and never moves a stage', async () => {
    const rows = [
      deal({
        ...kite,
        company: 'Trial Kite Industries',
        dealType: 'deal_type.cv_single_asset',
        sector: 'sector.industrials',
        geography: 'geography.europe',
        receivedDate: '2025-02-27',
        targetCommitment: '7500000.00',
      }),
    ];
    const done = await takeAndApprove(ops, rows);
    expect(changesOf(done.rows[0]).sort()).toEqual(
      [
        'Company: Trial Kite Works to Trial Kite Industries',
        'Date received: 2025-03-03 to 2025-02-27',
        'Deal type: deal_type.co_invest_equity to deal_type.cv_single_asset',
        'Geography: none to geography.europe',
        'Sector: none to sector.industrials',
        'Target commitment: none to 7500000.00',
      ].sort(),
    );
    const record = await only('deal', 'kite');
    expect(record.values).toMatchObject({
      company: 'Trial Kite Industries',
      dealType: 'deal_type.cv_single_asset',
      targetCommitment: '7500000.00',
      source: 'Sponsor call',
    });
    const [stage] = await h.runtime.db.query<{ stage: string }>(
      'select stage from deal.opportunity where id = $1',
      [record.id],
    );
    expect(stage?.stage).toBe('Sourced');
    const events = await eventsOf(h, record.id);
    expect(events.map((e) => e.action)).toEqual(['opportunity.create', 'opportunity.update']);
    expect(events[1]?.details).toMatchObject({
      targetCommitment: { before: null, after: '7500000.00' },
      fileName: 'holdings.xlsx',
      row: 2,
    });
  });

  it('is renamed in its form, which can also take its fund away', async () => {
    const { id } = await only('deal', 'kite');
    const changed = await ops.enter({
      kind: 'deal',
      recordId: id,
      values: { name: 'Project Example Heron', fund: null },
    });
    expect(changesOf(changed.rows[0]).sort()).toEqual([
      'Deal name: Project Example Kite to Project Example Heron',
      `Sponsor fund: ${FUND_THREE} to none`,
    ]);
    expect((await only('deal', 'heron')).values).toMatchObject({ fund: null, sponsor: GROWTH });
  });

  it('stays with its sponsor, and needs the day it came in', async () => {
    const { id } = await only('deal', 'heron');
    expect(await refusal({ kind: 'deal', recordId: id, values: { sponsor: PLACEHOLDER } })).toEqual(
      [
        `values.sponsor: This deal is on record with ${GROWTH}. Add a deal of another sponsor as a new one.`,
      ],
    );
    expect(
      await refusal({ kind: 'deal', values: { name: 'Project Example Wren', sponsor: GROWTH } }),
    ).toEqual([
      'values.receivedDate: Date received is missing. Give it here, or once for the whole sheet.',
    ]);
  });

  it('is opened by the row that gives its fund a sponsor, from a file and in a form', async () => {
    const fundOf = async (fund: string): Promise<void> => {
      const values = { vehicle: PROGRAM, fund, committed: '1000000.00', asOf: '2025-03-31' };
      await takeAndApprove(ops, [{ kind: 'commitment', values }]);
      expect((await only('fund', fund)).values.sponsor).toBeNull();
    };
    const plover = { fund: 'Trial Plover Fund I', sponsor: 'Example Plover Capital' };
    await fundOf(plover.fund);
    const given = [deal({ ...plover, name: 'Project Example Plover', receivedDate: '2025-04-01' })];
    const done = await takeAndApprove(ops, given);
    expect(effectsOf(done.rows)).toEqual(['new']);
    expect(changesOf(done.rows[0])).toEqual(['Sponsor: Not stated to Example Plover Capital']);
    expect((await only('deal', 'plover')).values).toMatchObject(plover);
    expect((await only('fund', 'plover')).values.sponsor).toBe(plover.sponsor);
    expect(effectsOf((await ops.read(given)).rows)).toEqual(['unchanged']);

    const curlew = { fund: 'Trial Curlew Fund I', sponsor: PLACEHOLDER };
    await fundOf(curlew.fund);
    await ops.enter({
      kind: 'deal',
      values: { ...curlew, name: 'Project Example Curlew', receivedDate: '2025-04-01' },
    });
    expect((await only('deal', 'curlew')).values).toMatchObject(curlew);
  });

  it('is asked about when a sponsor has two of one name', async () => {
    const [sponsor] = (await ops.records('sponsor', '?q=growth')).items;
    for (const company of ['Trial Swift One', 'Trial Swift Two'])
      await h.runtime.db.query(
        `insert into deal.opportunity (id, name, company_name, sponsor_id, deal_type, received_date, currency)
         values ($1, 'Project Example Swift', $2, $3, 'deal_type.co_invest_equity', '2025-01-06', 'USD')`,
        [randomUUID(), company, sponsor?.id],
      );
    const reading = await ops.read([
      deal({
        name: 'Project Example Swift',
        sponsor: GROWTH,
        receivedDate: '2025-01-06',
        sector: 'sector.software',
      }),
    ]);
    expect(problemsOf(reading.rows)).toEqual([
      `Sheet 1 2: 2 deals of ${GROWTH} are called "Project Example Swift". Change the one you mean in the pipeline.`,
    ]);
  });
});

describe('a person at a sponsor', () => {
  const person = (values: BookValues): GivenRow => ({ kind: 'contact', values });
  const ada = { sponsor: GROWTH, fullName: 'Ada Sample', email: 'ada@example.test' };

  it('is known by the email address, whatever the name is written as', async () => {
    await takeAndApprove(ops, [person({ ...ada, title: 'Principal' })]);
    const done = await takeAndApprove(ops, [
      person({ ...ada, fullName: 'Ada B. Sample', email: 'ADA@example.test', title: 'Partner' }),
    ]);
    expect(changesOf(done.rows[0]).sort()).toEqual([
      'Name: Ada Sample to Ada B. Sample',
      'Title: Principal to Partner',
    ]);
    const record = await only('contact', 'ada');
    expect(record.values).toEqual({
      sponsor: GROWTH,
      fullName: 'Ada B. Sample',
      email: 'ada@example.test',
      title: 'Partner',
    });
    // The trail says which facts changed, not what they are: a person's details stay in the record.
    const events = await eventsOf(h, record.id);
    expect(events.at(-1)).toMatchObject({
      action: 'contact.update',
      details: { fields: ['fullName', 'title'] },
    });
    expect(JSON.stringify(events)).not.toContain('Ada');
  });

  it('is changed in the form, an address that another person has aside', async () => {
    await ops.enter({
      kind: 'contact',
      values: { sponsor: PLACEHOLDER, fullName: 'Ben Trial', email: 'ben@example.test' },
    });
    const { id } = await only('contact', 'ada');
    await ops.enter({
      kind: 'contact',
      recordId: id,
      values: { email: 'ada.sample@example.test', title: null },
    });
    expect((await only('contact', 'ada')).values).toMatchObject({
      email: 'ada.sample@example.test',
      title: null,
    });
    expect(
      await refusal({ kind: 'contact', recordId: id, values: { email: 'ben@example.test' } }),
    ).toEqual(['values.email: Another contact on record has this email address.']);
  });

  it('is at a sponsor somebody named', async () => {
    const reading = await ops.read([
      person({ sponsor: 'Not stated', fullName: 'Dan Example', email: 'dan@example.test' }),
      {
        kind: 'deal',
        values: { name: 'Project Example Lark', sponsor: 'NOT STATED', receivedDate: '2025-01-06' },
      },
    ]);
    expect(problemsOf(reading.rows)).toEqual([
      'Sheet 1 2: Sponsor is missing.',
      'Sheet 1 3: Sponsor is missing.',
    ]);
  });

  it('is at one sponsor, on record and in the file', async () => {
    const reading = await ops.read([
      person({ sponsor: GROWTH, fullName: 'Ben Trial', email: 'ben@example.test' }),
      person({ sponsor: GROWTH, fullName: 'Cleo Example', email: 'cleo@example.test' }),
      person({ sponsor: PLACEHOLDER, fullName: 'Cleo Example', email: 'cleo@example.test' }),
    ]);
    expect(problemsOf(reading.rows)).toEqual([
      `Sheet 1 2: The person with this email address is on record at ${PLACEHOLDER}. A person who moves is added with a new address.`,
      `Sheet 1 4: Another row of the file has this email address at ${GROWTH}. Correct one of the two.`,
    ]);
  });
});

describe('what a client committed to a vehicle', () => {
  const committed = (values: BookValues): GivenRow => ({
    kind: 'client_commitment',
    values: { client: CLIENT, vehicle: CO_INVEST, ...values },
  });

  it('is changed by a later list, with its closing and its share', async () => {
    await takeAndApprove(ops, [
      committed({ committed: '25000000.00', commitmentDate: '2022-01-31' }),
    ]);
    const done = await takeAndApprove(ops, [
      committed({ committed: '25000000.00', closingNumber: '2', ownership: '0.125' }),
    ]);
    expect(changesOf(done.rows[0]).sort()).toEqual([
      'Closing: 1 to 2',
      'Share of the vehicle: none to 0.125',
    ]);
    expect((await only('client_commitment', 'pension')).values).toMatchObject({
      closingNumber: '2',
      ownership: '0.125',
      commitmentDate: '2022-01-31',
    });
    const again = [committed({ committed: '25000000.00', ownership: '0.125', closingNumber: '2' })];
    expect(effectsOf((await ops.read(again)).rows)).toEqual(['unchanged']);
  });

  it('needs its day, and a share between none and all of the vehicle', async () => {
    const reading = await ops.read([
      committed({ vehicle: CO_INVEST_TWO, committed: '1000000.00' }),
      committed({ committed: '25000000.00', ownership: '1.25' }),
    ]);
    expect(problemsOf(reading.rows)).toEqual([
      'Sheet 1 2: Commitment date is missing. Give it here, or once for the whole sheet.',
      'Sheet 1 3: The share of the vehicle must be between 0 and 1, where 1 is all of it.',
    ]);
  });

  it('is of one client to one vehicle: its form changes neither, and empties the share', async () => {
    const { id } = await only('client_commitment', 'pension');
    expect(
      await refusal({
        kind: 'client_commitment',
        recordId: id,
        values: { vehicle: CO_INVEST_TWO },
      }),
    ).toEqual([
      `values.vehicle: This is what ${CLIENT} committed to ${CO_INVEST}. Add another client's or another vehicle's as a new one.`,
    ]);
    await ops.enter({ kind: 'client_commitment', recordId: id, values: { ownership: null } });
    expect((await only('client_commitment', 'pension')).values.ownership).toBeNull();
  });
});

describe('a client', () => {
  it('is listed, and renamed with the name it had kept', async () => {
    const { id, values } = await only('client', 'pension');
    // Nothing else was said of it: every other fact is there, and open.
    expect(Object.entries(values).filter(([, value]) => value !== null)).toEqual([
      ['client', CLIENT],
    ]);
    await ops.enter({
      kind: 'client',
      recordId: id,
      values: { client: 'Example Retirement Plan' },
    });
    const reading = await ops.read([{ kind: 'client', values: { client: CLIENT } }]);
    expect(reading.rows[0]).toMatchObject({
      effect: 'unchanged',
      links: [{ party: 'client', state: 'found', recordName: 'Example Retirement Plan' }],
    });
    await ops.enter({ kind: 'client', recordId: id, values: { client: CLIENT } });
  });
});

describe('a sponsor', () => {
  it('is changed by a file, and its form can empty what says something of it', async () => {
    const done = await takeAndApprove(ops, [
      {
        kind: 'sponsor',
        values: { sponsor: GROWTH, tier: 'sponsor_tier.core', description: 'Buys small companies' },
      },
    ]);
    expect(done.rows[0]?.effect).toBe('changed');
    const { id, values } = await only('sponsor', 'growth');
    expect(values).toMatchObject({
      tier: 'sponsor_tier.core',
      description: 'Buys small companies',
    });
    await ops.enter({ kind: 'sponsor', recordId: id, values: { description: null } });
    expect((await only('sponsor', 'growth')).values.description).toBeNull();
  });

  it('cannot take the name of another', async () => {
    const { id } = await only('sponsor', 'placeholder');
    expect(await refusal({ kind: 'sponsor', recordId: id, values: { sponsor: GROWTH } })).toEqual([
      `values.sponsor: ${GROWTH} already goes by the name "${GROWTH}".`,
    ]);
  });
});

describe('a company', () => {
  it('gets another name in its form, unless a company goes by it', async () => {
    const { id } = await only('company', 'cedar');
    const saved = await ops.enter({
      kind: 'company',
      recordId: id,
      values: { alsoKnownAs: 'Cedar Example Group', description: 'Makes shelves' },
    });
    expect(changesOf(saved.rows[0]).sort()).toEqual([
      'Also known as: none to Cedar Example Group',
      'Description: none to Makes shelves',
    ]);
    expect((await only('company', 'cedar')).values).toMatchObject({
      alsoKnownAs: 'Cedar Example Group',
      description: 'Makes shelves',
    });
    expect(
      await refusal({
        kind: 'company',
        recordId: id,
        values: { alsoKnownAs: 'Sample Harbor Foods' },
      }),
    ).toEqual([
      'values.alsoKnownAs: "Sample Harbor Foods" is the name of Sample Harbor Foods, so it cannot be another name of Trial Cedar Holdings.',
    ]);
  });

  it('keeps a name it is found by when its form leaves it out, and says so', async () => {
    const { id } = await only('company', 'cedar');
    const enter = async (alsoKnownAs: string | null): Promise<BookRow | undefined> =>
      (await ops.enter({ kind: 'company', recordId: id, values: { alsoKnownAs } })).rows[0];
    const one = await enter('Cedar Example Works');
    expect(changesOf(one)).toEqual(['Also known as: none to Cedar Example Works']);
    expect(saysOf(one, 'names_kept')).toBe(
      'Trial Cedar Holdings is still found by "Cedar Example Group": a name it goes by is not taken away.',
    );
    const none = await enter(null);
    expect(none?.effect).toBe('unchanged');
    expect(saysOf(none, 'names_kept')).toBe(
      'Trial Cedar Holdings is still found by "Cedar Example Group" and "Cedar Example Works": a name it goes by is not taken away.',
    );
    const all = await enter('cedar example group; Cedar Example Works');
    expect(saysOf(all, 'names_kept')).toBeUndefined();
    expect((await only('company', 'cedar')).values.alsoKnownAs).toBe(
      'Cedar Example Group; Cedar Example Works',
    );
  });

  it('is not opened under the name of a fund we committed to', async () => {
    const reading = await ops.read([
      { kind: 'company', values: { company: 'Example Growth Partners IV' } },
    ]);
    expect(problemsOf(reading.rows)).toEqual([
      `Sheet 1 2: "Example Growth Partners IV" is on record as a sponsor's fund, not as a company. Give it as the fund.`,
    ]);
  });
});

describe('a fund', () => {
  it('is changed by a file: its sizes, its year and what it does', async () => {
    const done = await takeAndApprove(ops, [
      {
        kind: 'fund',
        values: {
          fund: FUND_THREE,
          sponsor: GROWTH,
          vintage: '2021',
          strategy: 'strategy.growth',
          sizeTarget: '500000000.00',
          sizeHardCap: '650000000.00',
        },
      },
    ]);
    expect(changesOf(done.rows[0]).sort()).toEqual([
      'Hard cap: none to 650000000.00',
      'Strategy: none to strategy.growth',
      'Target size: none to 500000000.00',
      'Vintage: none to 2021',
    ]);
  });

  it('that is on record with one sponsor is not moved by a file, and is by its form', async () => {
    const said = { kind: 'fund', values: { fund: FUND_THREE, sponsor: PLACEHOLDER } } as const;
    expect(problemsOf((await ops.read([said])).rows)).toEqual([
      `Sheet 1 2: ${FUND_THREE} is on record as a fund of ${GROWTH}, not ${PLACEHOLDER}. If the record is wrong, change it in the fund's own form first.`,
    ]);
    const { id } = await only('fund', 'partners iii');
    const moved = await ops.enter({
      kind: 'fund',
      recordId: id,
      values: { sponsor: PLACEHOLDER },
    });
    expect(changesOf(moved.rows[0])).toContain(`Sponsor: ${GROWTH} to ${PLACEHOLDER}`);
    // What is held through the fund took its sponsor from it, and follows it.
    expect((await only('holding', 'SB-001')).values.sponsor).toBe(PLACEHOLDER);
    await ops.enter({ kind: 'fund', recordId: id, values: { sponsor: GROWTH } });
    expect((await only('holding', 'SB-001')).values.sponsor).toBe(GROWTH);
  });

  it('takes its deals along to the sponsor it moves to, and their forms go on working', async () => {
    const fund = 'Trial Shoreline Fund I';
    const deal = { name: 'Project Example Shoreline', fund, sponsor: GROWTH };
    await takeAndApprove(ops, [
      { kind: 'deal', values: { ...deal, receivedDate: '2025-04-07' } },
      // A deal of the same sponsor that is on no fund stays where it is.
      {
        kind: 'deal',
        values: { name: 'Project Example Breaker', sponsor: GROWTH, receivedDate: '2025-04-07' },
      },
    ]);
    const { id } = await only('fund', 'shoreline');
    const moved = await ops.enter({
      kind: 'fund',
      recordId: id,
      values: { sponsor: PLACEHOLDER },
    });
    expect(changesOf(moved.rows[0])).toEqual([`Sponsor: ${GROWTH} to ${PLACEHOLDER}`]);
    const followed = await only('deal', 'shoreline');
    expect(followed.values).toMatchObject({ fund, sponsor: PLACEHOLDER });
    expect((await only('deal', 'breaker')).values.sponsor).toBe(GROWTH);
    expect((await eventsOf(h, followed.id)).at(-1)).toMatchObject({
      action: 'opportunity.update',
      details: { sponsor: { before: GROWTH, after: PLACEHOLDER } },
    });
    const [saved] = (
      await ops.enter({ kind: 'deal', recordId: followed.id, values: { source: 'Sponsor call' } })
    ).rows;
    expect(changesOf(saved)).toEqual(['Source: none to Sponsor call']);
  });

  it('is said to have two sponsors when the rows of one file disagree', async () => {
    const reading = await ops.read([
      { kind: 'fund', values: { fund: 'Trial Lagoon Fund I', sponsor: GROWTH } },
      { kind: 'fund', values: { fund: 'Trial Lagoon Fund I', sponsor: PLACEHOLDER } },
    ]);
    expect(problemsOf(reading.rows)).toEqual([
      `Sheet 1 3: Trial Lagoon Fund I is a fund of ${GROWTH} in another row of the file, and of ${PLACEHOLDER} here. Correct one of the two.`,
    ]);
  });

  it('whose sponsor nobody had named takes the one a later file names, with what is held through it', async () => {
    const fund = 'Trial Estuary Fund II';
    await takeAndApprove(ops, [
      {
        kind: 'commitment',
        values: {
          vehicle: PROGRAM,
          fund,
          committed: '4000000.00',
          commitmentDate: '2024-03-28',
        },
      },
    ]);
    expect((await only('fund', 'estuary')).values.sponsor).toBeNull();
    const named = { kind: 'fund', values: { fund, sponsor: 'Example Estuary Capital' } } as const;
    const two = await ops.read([
      named,
      {
        kind: 'deal',
        values: {
          name: 'Project Example Estuary',
          fund,
          sponsor: PLACEHOLDER,
          receivedDate: '2025-04-01',
        },
      },
    ]);
    expect(problemsOf(two.rows)).toEqual([
      `Sheet 1 3: ${fund} is a fund of Example Estuary Capital in another row of the file, and of ${PLACEHOLDER} here. Correct one of the two.`,
    ]);
    const done = await takeAndApprove(ops, [named]);
    expect(done.rows[0]?.effect).toBe('changed');
    expect((await only('fund', 'estuary')).values.sponsor).toBe('Example Estuary Capital');
    expect((await only('commitment', 'estuary')).values.sponsor).toBe('Example Estuary Capital');
    const page = investmentPage.parse(
      (await h.http().get('/api/v1/investments').set('authorization', h.as('ops.one')).expect(200))
        .body,
    );
    expect(page.items.find((i) => i.sponsorFundName === fund)?.sponsorName).toBe(
      'Example Estuary Capital',
    );
  });
});

describe('what a fund holds', () => {
  const holds = (values: BookValues): GivenRow => ({
    kind: 'fund_holding',
    values: { fund: FUND_THREE, ...values },
  });

  it('is listed once, says something of the company too, and changes nothing the second time', async () => {
    const rows = [
      holds({ company: 'Trial Marsh Bakeries', sector: 'sector.consumer', sponsor: GROWTH }),
    ];
    await takeAndApprove(ops, rows);
    expect((await only('company', 'marsh')).values.sector).toBe('sector.consumer');
    expect(effectsOf((await ops.read(rows)).rows)).toEqual(['unchanged']);
    const twice = await ops.read([
      holds({ company: 'Trial Marsh Dairies' }),
      holds({ company: 'Trial Marsh Dairies' }),
    ]);
    expect(twice.counts).toMatchObject({ problem: 0 });
    expect(twice.opens.filter((o) => o.party === 'company')).toHaveLength(1);
  });

  it('is refused when the file names another sponsor for the fund', async () => {
    const [row] = (await ops.read([holds({ company: 'Trial Marsh Mills', sponsor: PLACEHOLDER })]))
      .rows;
    expect(codesOf(row)).toEqual(['fund_of_another']);
  });
});

describe('a vehicle', () => {
  it('is changed by a file, and says that its type is kept when its form empties it', async () => {
    const done = await takeAndApprove(ops, [
      {
        kind: 'vehicle',
        values: { vehicle: CO_INVEST, vintage: '2022', finalCloseDate: '2022-12-16' },
      },
    ]);
    expect(changesOf(done.rows[0]).sort()).toEqual([
      'Final close: none to 2022-12-16',
      'Vintage: none to 2022',
    ]);
    const { items } = await ops.records('vehicle');
    const id = items.find((v) => v.values.vehicle === CO_INVEST)?.id ?? '';
    const [row] = (
      await ops.enter({ kind: 'vehicle', recordId: id, values: { vehicleType: null } })
    ).rows;
    expect(row?.findings.map((f) => f.message)).toEqual([
      'Type is never empty, so the one on record is kept. Give another to change it.',
    ]);
    expect(row?.effect).toBe('unchanged');
  });
});
