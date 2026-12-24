import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { problemDetails } from '@pb/contracts';
import type { BookKind, BookLink, BookRecord, BookRow, BookValues } from '@pb/contracts';
import {
  CLIENT,
  CLIENT_FUND,
  CO_INVEST,
  CO_INVEST_TWO,
  CONTINUATION,
  FUND_FOUR,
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
 * What a team's own files do to a record that is there already (decision 0041, D7): numbers
 * nobody has used, funds listed among the holdings, one sheet with several dates, and rows that
 * name an investment by less than it takes. The row says what was read and what to do next.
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

const row = (kind: BookKind, values: BookValues): GivenRow => ({ kind, values });
const holding = (values: BookValues): GivenRow => row('holding', values);
const mark = (values: BookValues): GivenRow =>
  row('mark', { asOf: '2025-03-31', value: '11000000.00', ...values });
const first = async (given: GivenRow): Promise<BookRow> => {
  const [read] = (await ops.read([given])).rows;
  if (read === undefined) throw new Error('no row was read');
  return read;
};
const said = (read: BookRow | undefined, code: string): string | undefined =>
  read?.findings.find((f) => f.code === code)?.message;
const linkOf = (read: BookRow, party: BookLink['party']): BookLink | undefined =>
  read.links.find((link) => link.party === party);
const recordOf = async (kind: BookKind, q: string): Promise<BookRecord> => {
  const [found] = (await ops.records(kind, `?q=${encodeURIComponent(q)}`)).items;
  if (found === undefined) throw new Error(`no ${kind} for ${q}`);
  return found;
};

describe('an investment number nobody has used', () => {
  const cedar = {
    company: 'Trial Cedar Holdings',
    vehicle: CO_INVEST,
    asOf: '2025-03-31',
    cost: '10000000.00',
  };

  it('is asked about when the vehicle holds the company under another, with what it may be', async () => {
    const asked = await first(holding({ ...cedar, investmentNumber: 'SB-101' }));
    expect(problemsOf([asked])).toEqual([
      `Sheet 1 2: Investment number SB-101 is not on record, and Trial Cedar Holdings in ${CO_INVEST} is there as SB-001. Say whether it is that investment or a second one.`,
    ]);
    expect(linkOf(asked, 'investment')).toMatchObject({
      name: 'SB-101',
      state: 'near',
      candidates: [{ name: `SB-001 Trial Cedar Holdings in ${CO_INVEST}` }],
    });
  });

  it('is a second investment when the person says so', async () => {
    const reading = await ops.read([holding({ ...cedar, investmentNumber: 'SB-101' })], {
      names: [{ party: 'investment', name: 'SB-101', recordId: null }],
    });
    expect(problemsOf(reading.rows)).toEqual([]);
    expect(effectsOf(reading.rows)).toEqual(['new']);
    expect(reading.opens).toContainEqual({
      party: 'investment',
      name: `Trial Cedar Holdings in ${CO_INVEST}`,
    });
  });

  it('takes the place of the old one when the person says it is that investment', async () => {
    const given = [holding({ ...cedar, investmentNumber: 'SB-101' })];
    const asked = await ops.read(given);
    const [candidate] =
      asked.rows[0]?.links.find((l) => l.party === 'investment')?.candidates ?? [];
    const done = await takeAndApprove(ops, given, {
      names: [{ party: 'investment', name: 'SB-101', recordId: candidate?.id ?? null }],
    });
    expect(changesOf(done.rows[0])).toEqual(['Investment number: SB-001 to SB-101']);
    expect((await recordOf('holding', 'cedar')).values.investmentNumber).toBe('SB-101');
    // The next file needs no answer: the number is on record.
    expect(effectsOf((await ops.read(given)).rows)).toEqual(['unchanged']);
    await ops.enter({
      kind: 'holding',
      recordId: candidate?.id ?? '',
      values: { investmentNumber: 'SB-001' },
    });
  });

  it('is asked about too when both look like numbers the book gives: the team may have given either', async () => {
    const reef = { company: 'Trial Reef Dairies', vehicle: CO_INVEST, sponsor: 'Example Reef' };
    const held = { ...reef, asOf: '2025-03-31', cost: '100.00' };
    await takeAndApprove(ops, [holding({ ...held, investmentNumber: 'INV-0912' })]);
    const asked = await first(holding({ ...held, investmentNumber: 'INV-0940', cost: '200.00' }));
    expect(problemsOf([asked])).toEqual([
      `Sheet 1 2: Investment number INV-0940 is not on record, and Trial Reef Dairies in ${CO_INVEST} is there as INV-0912. Say whether it is that investment or a second one.`,
    ]);
    // One in the team's own way of writing takes its place, as before.
    const named = await first(holding({ ...held, investmentNumber: 'SB-912' }));
    expect(changesOf(named)).toEqual(['Investment number: INV-0912 to SB-912']);
  });

  it('is said to be unknown on a row that gives a figure, with what to give instead', async () => {
    const number = 'SB-900';
    const company = 'Trial Cedar Holdings';
    const answers = [
      await first(mark({ investmentNumber: number })),
      await first(mark({ investmentNumber: number, company })),
      await first(mark({ investmentNumber: number, company, vehicle: CO_INVEST })),
      await first(mark({ investmentNumber: number, company, vehicle: CO_INVEST_TWO })),
    ];
    expect(problemsOf(answers)).toEqual([
      'Sheet 1 2: Investment number SB-900 is not on record. Correct it, or add the investment as a holding first.',
      'Sheet 1 2: Investment number SB-900 is not on record. Correct it, or name the company and the vehicle instead.',
      `Sheet 1 2: Investment number SB-900 is not on record. Trial Cedar Holdings in ${CO_INVEST} is SB-001: use that number, or leave it out.`,
      `Sheet 1 2: Investment number SB-900 is not on record, and Trial Cedar Holdings is not held by ${CO_INVEST_TWO}. Add it as a holding first, or put the holding in the same file.`,
    ]);
  });
});

describe('a number of the team on a figure, for what came in without one', () => {
  const linden = { company: 'Trial Linden Works', vehicle: CO_INVEST_TWO };
  const estate = { fund: 'Trial Linden Fund II', vehicle: PROGRAM };
  const flow = (values: BookValues): GivenRow =>
    row('cash_flow', { date: '2025-03-31', contribution: '250000.00', ...values });
  const lindenHeld = holding({ ...linden, asOf: '2024-12-31', cost: '5000000.00' });

  it('gives way to the names beside it, in the file that opens the holding and in a later one', async () => {
    const together = await ops.read([lindenHeld, flow({ ...linden, investmentNumber: 'SB-700' })]);
    expect(problemsOf(together.rows)).toEqual([]);
    expect(effectsOf(together.rows)).toEqual(['new', 'new']);

    await takeAndApprove(ops, [lindenHeld]);
    const { investmentNumber } = (await recordOf('holding', 'linden')).values;
    expect(investmentNumber).toMatch(/^INV-\d{4}$/);
    const later = [
      flow({ ...linden, investmentNumber: 'SB-700' }),
      mark({ company: linden.company, investmentNumber: 'sb-700' }),
    ];
    const done = await takeAndApprove(ops, later);
    const read = `is not on record: this is read as Trial Linden Works in ${CO_INVEST_TWO}, by the names. To keep the number, give it in the form of that investment.`;
    expect(done.rows.map((r) => said(r, 'number_not_on_record'))).toEqual([
      `Investment number SB-700 ${read}`,
      `Investment number sb-700 ${read}`,
    ]);
    const itself = `${investmentNumber} Trial Linden Works in ${CO_INVEST_TWO}`;
    expect(done.rows.map((r) => linkOf(r, 'investment')?.recordName)).toEqual([itself, itself]);
    expect((await recordOf('mark', 'linden')).values).toMatchObject({
      investmentNumber,
      value: '11000000.00',
    });
    expect(effectsOf((await ops.read(later)).rows)).toEqual(['unchanged', 'unchanged']);
  });

  it('is asked about when one investment is given two, whichever row comes first', async () => {
    const rows = [
      flow({ ...linden, investmentNumber: 'SB-701', contribution: '1.00' }),
      flow({ ...linden, investmentNumber: 'SB-702', contribution: '2.00' }),
      flow({ ...linden, investmentNumber: 'SB-701', contribution: '3.00' }),
    ];
    const asks = (number: string, other: string): string =>
      `Investment number ${number} is not on record, and the file gives Trial Linden Works in ${CO_INVEST_TWO} the number ${other} too. If they are two investments, add each as a holding with its number first; if they are one, leave the numbers out.`;
    expect(problemsOf((await ops.read(rows)).rows)).toEqual([
      `Sheet 1 2: ${asks('SB-701', 'SB-702')}`,
      `Sheet 1 3: ${asks('SB-702', 'SB-701')}`,
      `Sheet 1 4: ${asks('SB-701', 'SB-702')}`,
    ]);
    const ofOneFund = { fund: CLIENT_FUND, vehicle: PROGRAM };
    const [client] = (
      await ops.read([
        flow({ ...ofOneFund, investmentNumber: 'SB-703' }),
        flow({ ...ofOneFund, investmentNumber: 'SB-704', contribution: '2.00' }),
      ])
    ).rows;
    expect(said(client, 'no_investment')).toBe(
      `Investment number SB-703 is not on record, and the file gives ${CLIENT_FUND} for ${PROGRAM}, ${CLIENT} the number SB-704 too. If they are the commitments of two clients, name the client on each row; if they are one, leave the numbers out.`,
    );
  });

  it('is read the same way for a commitment, unless the team numbered that one itself', async () => {
    const committed = row('commitment', {
      ...estate,
      sponsor: 'Placeholder Capital',
      asOf: '2024-12-31',
      committed: '3000000.00',
    });
    await takeAndApprove(ops, [committed]);
    const read = await first(flow({ ...estate, investmentNumber: 'SB-710' }));
    expect(problemsOf([read])).toEqual([]);
    expect(said(read, 'number_not_on_record')).toBe(
      `Investment number SB-710 is not on record: this is read as Trial Linden Fund II for ${PROGRAM}, by the names. The number is not kept: a commitment goes by its names.`,
    );
    await takeAndApprove(ops, [
      holding({
        company: estate.fund,
        vehicle: PROGRAM,
        dealType: 'deal_type.primary_fund',
        investmentNumber: 'SB-711',
        asOf: '2024-12-31',
        committed: '3000000.00',
      }),
    ]);
    expect(problemsOf([await first(flow({ ...estate, investmentNumber: 'SB-710' }))])).toEqual([
      `Sheet 1 2: Investment number SB-710 is not on record. Trial Linden Fund II for ${PROGRAM} is SB-711: use that number, or leave it out.`,
    ]);
    expect(problemsOf([await first(flow({ ...estate, investmentNumber: 'SB-711' }))])).toEqual([]);
  });

  it('is read the same way for the account of one client', async () => {
    const read = await first(
      flow({ fund: CLIENT_FUND, vehicle: PROGRAM, client: CLIENT, investmentNumber: 'SB-720' }),
    );
    expect(problemsOf([read])).toEqual([]);
    expect(said(read, 'number_not_on_record')).toBe(
      `Investment number SB-720 is not on record: this is read as ${CLIENT_FUND} for ${PROGRAM}, ${CLIENT}, by the names. The number is not kept: a commitment goes by its names.`,
    );
  });
});

describe('a name that is close to one on record', () => {
  it('is never read as one it was said not to be, whatever the answer', async () => {
    await h.runtime.db.query(
      'insert into core.match_guard (name_a, name_b, reason) values ($1, $2, $3)',
      ['Trial Birch Clinics', 'Trial Birch Clinic', 'two companies, one in each country'],
    );
    const given = [
      holding({
        company: 'Trial Birch Clinic',
        vehicle: CONTINUATION,
        asOf: '2025-03-31',
        cost: '1.00',
      }),
    ];
    const [asked] = (await ops.read(given)).rows;
    const [candidate] =
      (asked === undefined ? undefined : linkOf(asked, 'company'))?.candidates ?? [];
    expect(candidate?.name).toBe('Trial Birch Clinics');
    const same = await ops.read(given, {
      names: [{ party: 'company', name: 'Trial Birch Clinic', recordId: candidate?.id ?? null }],
    });
    expect(said(same.rows[0], 'near_name')).toBe(
      '"Trial Birch Clinic" is never read as Trial Birch Clinics (two companies, one in each country). Say it is a new company, or write the name of the one it is.',
    );
    const other = await ops.read(given, {
      names: [{ party: 'company', name: 'Trial Birch Clinic', recordId: null }],
    });
    expect(said(other.rows[0], 'near_name')).toBeUndefined();
    expect(other.opens).toContainEqual({ party: 'company', name: 'Trial Birch Clinic' });
  });

  it('is asked about when two records go by it', async () => {
    const { id } = await recordOf('company', 'birch clinics');
    await h.runtime.db.query(
      'insert into core.company_alias (portfolio_company_id, alias) values ($1, $2)',
      [id, 'Trial Fern Logistics'],
    );
    const given = [
      holding({
        company: 'Trial Fern Logistics',
        vehicle: CO_INVEST,
        asOf: '2025-03-31',
        cost: '5000000.00',
      }),
    ];
    const [asked] = (await ops.read(given)).rows;
    expect(said(asked, 'near_name')).toMatch(
      /^"Trial Fern Logistics" is the name of more than one company: .* Say which one it is\.$/,
    );
    const candidates =
      (asked === undefined ? undefined : linkOf(asked, 'company'))?.candidates ?? [];
    expect(candidates.map((c) => c.name).sort()).toEqual([
      'Trial Birch Clinics',
      'Trial Fern Logistics',
    ]);
    const fern = candidates.find((c) => c.name === 'Trial Fern Logistics')?.id ?? null;
    const chosen = await ops.read(given, {
      names: [{ party: 'company', name: 'Trial Fern Logistics', recordId: fern }],
    });
    expect(problemsOf(chosen.rows)).toEqual([]);
    expect(effectsOf(chosen.rows)).toEqual(['unchanged']);
    await h.runtime.db.query('delete from core.company_alias where alias = $1', [
      'Trial Fern Logistics',
    ]);
  });
});

describe('a name that differs only by its legal form', () => {
  const cedar = 'Trial Cedar Holdings';
  const held = (company: string, vehicle = CO_INVEST): GivenRow =>
    holding({ company, vehicle, asOf: '2025-03-31', cost: '10000000.00' });

  it('is the record that goes by the rest of it, and the row says so', async () => {
    const reading = await ops.read([
      held(`${cedar}, Inc.`, `${CO_INVEST}, L.P.`),
      row('commitment', {
        vehicle: PROGRAM,
        fund: `${FUND_FOUR}, L.P.`,
        committed: '20000000.00',
      }),
    ]);
    expect(problemsOf(reading.rows)).toEqual([]);
    expect(effectsOf(reading.rows)).toEqual(['unchanged', 'unchanged']);
    expect(reading.opens).toEqual([]);
    const [company, fund] = reading.rows;
    expect(
      company?.findings.filter((f) => f.code === 'legal_form').map((f) => [f.field, f.message]),
    ).toEqual([
      [
        'vehicle',
        `"${CO_INVEST}, L.P." is read as ${CO_INVEST}: only the legal form at the end is different.`,
      ],
      [
        'company',
        `"${cedar}, Inc." is read as ${cedar}: only the legal form at the end is different.`,
      ],
    ]);
    expect(company === undefined ? undefined : linkOf(company, 'company')).toMatchObject({
      name: `${cedar}, Inc.`,
      state: 'found',
      recordName: cedar,
    });
    expect(said(fund, 'legal_form')).toContain(`is read as ${FUND_FOUR}`);
  });

  it('says what a holding is of: a fund with its form is the fund on record', async () => {
    const read = await first(
      holding({
        company: `${FUND_FOUR}, L.P.`,
        vehicle: PROGRAM,
        asOf: '2025-03-31',
        value: '8600000.00',
      }),
    );
    expect(problemsOf([read])).toEqual([]);
    expect(said(read, 'read_as_commitment')).toBeDefined();
  });

  it('is one record in a file that opens it, whichever sheet has the form', async () => {
    const reading = await ops.read([
      row('company', { company: 'Trial Willow Works, Inc.', sector: 'sector.software' }),
      { ...held('Trial Willow Works'), sheet: 'Holdings' },
    ]);
    expect(problemsOf(reading.rows)).toEqual([]);
    expect(reading.opens.filter((o) => o.party === 'company')).toEqual([
      { party: 'company', name: 'Trial Willow Works, Inc.' },
    ]);
    expect(said(reading.rows[1], 'near_in_file')).toBeUndefined();
    expect(said(reading.rows[1], 'legal_form')).toBe(
      '"Trial Willow Works" is read as Trial Willow Works, Inc.: only the legal form at the end is different.',
    );
  });

  it('is asked about when the file has the name with two forms', async () => {
    const reading = await ops.read([held(`${cedar}, Inc.`), held(`${cedar}, LLC`)]);
    expect(reading.rows.map((r) => said(r, 'near_name'))).toEqual([
      `"${cedar}, Inc." is close to ${cedar}. Say whether it is the same company or a new one.`,
      `"${cedar}, LLC" is close to ${cedar}. Say whether it is the same company or a new one.`,
    ]);
  });

  it('is a record of its own when the person says so', async () => {
    const reading = await ops.read([held(`${cedar}, Inc.`)], {
      names: [{ party: 'company', name: `${cedar}, Inc.`, recordId: null }],
    });
    expect(problemsOf(reading.rows)).toEqual([]);
    expect(reading.opens).toContainEqual({ party: 'company', name: `${cedar}, Inc.` });
  });
});

describe('a name the file writes in two ways', () => {
  const list = holding({
    company: 'Trial Tamarack Foods',
    vehicle: CO_INVEST,
    asOf: '2025-03-31',
    cost: '6000000.00',
  });
  const paid = (company: string): GivenRow => ({
    ...row('cash_flow', {
      company,
      vehicle: CO_INVEST,
      date: '2022-05-31',
      flowType: 'flow_type.contribution',
      amount: '6000000.00',
    }),
    sheet: 'Cash flows',
  });
  const slip = 'Trial Tamarac Foods';

  it('is asked about once, with the other name beside it', async () => {
    const { rows } = await ops.read([list, paid(slip)]);
    expect(problemsOf(rows)).toEqual([
      `Cash flows 2: ${slip} is not on record as an investment of ${CO_INVEST}. Add it as a holding first, or put the holding in the same file.`,
    ]);
    expect(rows[1]?.findings.find((f) => f.code === 'near_in_file')).toMatchObject({
      field: 'company',
      otherName: 'Trial Tamarack Foods',
    });
  });

  it('is one record when the person says so, which keeps the other way as another name', async () => {
    const same = [
      { party: 'company' as const, name: slip, recordId: null, sameAs: 'Trial Tamarack Foods' },
    ];
    const done = await takeAndApprove(ops, [list, paid(slip)], { names: same });
    expect(effectsOf(done.rows)).toEqual(['new', 'new']);
    expect(said(done.rows[1], 'name_kept')).toBe(
      `"${slip}" is read as Trial Tamarack Foods, and is kept as another name of it.`,
    );
    const { id, title } = await recordOf('company', 'tamarack');
    expect(title).toBe('Trial Tamarack Foods');
    expect((await eventsOf(h, id)).map(({ action }) => action)).toContain('company.keep_name');
    expect((await ops.records('company', '?q=tamarac')).items).toHaveLength(1);
    // The next file needs no answer.
    expect(effectsOf((await ops.read([paid(slip)])).rows)).toEqual(['unchanged']);
  });

  it('goes by the name it was said to have, also where its row comes first', async () => {
    const names = [
      {
        party: 'company' as const,
        name: 'Trial Hemlok Labs',
        recordId: null,
        sameAs: 'Trial Hemlock Labs',
      },
    ];
    const reading = await ops.read(
      [
        { ...list, values: { ...list.values, company: 'Trial Hemlok Labs' } },
        paid('Trial Hemlock Labs'),
      ],
      { names },
    );
    expect(problemsOf(reading.rows)).toEqual([]);
    expect(reading.opens.filter((o) => o.party === 'company')).toEqual([
      { party: 'company', name: 'Trial Hemlock Labs' },
    ]);
  });

  it('follows what was said of the other name, and never runs in a circle', async () => {
    const say = (name: string, sameAs: string) => ({
      party: 'company' as const,
      name,
      recordId: null,
      sameAs,
    });
    const three = ['Trial Hazel Works', 'Trial Hazell Works', 'Trial Hazelle Works'];
    const [a = '', b = '', c = ''] = three;
    const opened = async (names: ReturnType<typeof say>[]): Promise<string[]> =>
      (
        await ops.read(
          three.map((company) => row('company', { company })),
          { names },
        )
      ).opens.map(({ name }) => name);
    expect(await opened([say(b, a), say(c, b)])).toEqual([a]);
    expect(await opened([say(a, b), say(b, c)])).toEqual([c]);
    // In a circle the first in the alphabet counts.
    expect(await opened([say(a, b), say(b, c), say(c, a)])).toEqual([c]);
  });

  it('is asked about still when the other name is close to one on record', async () => {
    const names = [
      {
        party: 'company' as const,
        name: 'Sample Harbour Food',
        recordId: null,
        sameAs: 'Sample Harbour Foods',
      },
    ];
    const { rows } = await ops.read([paid('Sample Harbour Food')], { names });
    expect(said(rows[0], 'near_name')).toBe(
      '"Sample Harbour Foods" is close to Sample Harbor Foods. Say whether it is the same company or a new one.',
    );
  });
});

describe('a name that differs only by small words', () => {
  it('is the record that goes by the rest of it', async () => {
    const reading = await ops.read([
      holding({
        company: 'The Trial Cedar Holdings',
        vehicle: CO_INVEST,
        asOf: '2025-03-31',
        cost: '10000000.00',
      }),
    ]);
    expect(problemsOf(reading.rows)).toEqual([]);
    expect(effectsOf(reading.rows)).toEqual(['unchanged']);
    expect(said(reading.rows[0], 'legal_form')).toBe(
      '"The Trial Cedar Holdings" is read as Trial Cedar Holdings: only "The" or "and" is different.',
    );
  });
});

describe('another name the file itself gives a company', () => {
  const heron = 'Trial Heron Software';
  const known = row('company', { company: heron, alsoKnownAs: 'Heron Topco LLC; Project Teal' });
  const file: GivenRow[] = [
    // A schedule is often the first sheet, and the list of companies a later one.
    {
      ...holding({ company: 'Heron Topco LLC', vehicle: CO_INVEST, entryDate: '2022-05-31' }),
      sheet: 'Holdings',
    },
    {
      ...row('cash_flow', {
        company: 'Project Teal',
        vehicle: CO_INVEST,
        date: '2022-05-31',
        flowType: 'flow_type.contribution',
        amount: '6000000.00',
      }),
      sheet: 'Cash flows',
    },
    {
      ...row('quarter', {
        company: 'Heron Topco LLC',
        periodEnd: '2025-03-31',
        revenueLtm: '40000000.00',
      }),
      sheet: 'Company quarters',
    },
    { ...known, sheet: 'Companies' },
  ];

  it('is that company on every sheet of it, and each row says so', async () => {
    const reading = await ops.read(file);
    expect(problemsOf(reading.rows)).toEqual([]);
    expect(reading.opens.filter(({ party }) => party === 'company')).toEqual([
      { party: 'company', name: heron },
    ]);
    expect(reading.opens.filter(({ party }) => party === 'investment')).toEqual([
      { party: 'investment', name: `${heron} in ${CO_INVEST}` },
    ]);
    expect(reading.rows.map((read) => said(read, 'other_name'))).toEqual([
      `"Heron Topco LLC" is read as ${heron}: Row 2 of Companies gives it as another name of it.`,
      `"Project Teal" is read as ${heron}: Row 2 of Companies gives it as another name of it.`,
      `"Heron Topco LLC" is read as ${heron}: Row 2 of Companies gives it as another name of it.`,
      undefined,
    ]);
  });

  it('is on record with one company once the file is approved', async () => {
    await takeAndApprove(ops, file);
    const { items } = await ops.records('company', '?q=heron');
    expect(items.map(({ values }) => [values.company, values.alsoKnownAs])).toEqual([
      [heron, 'Heron Topco LLC; Project Teal'],
    ]);
    expect(effectsOf((await ops.read(file)).rows)).toEqual([
      'unchanged',
      'unchanged',
      'unchanged',
      'unchanged',
    ]);
  });

  it('is no name for a second company of the file', async () => {
    const reading = await ops.read([
      row('company', { company: 'Trial Egret Foods', alsoKnownAs: 'Project Amber' }),
      row('company', { company: 'Trial Bittern Steel', alsoKnownAs: 'Project Amber' }),
    ]);
    expect(problemsOf(reading.rows)).toEqual([
      'Sheet 1 3: "Project Amber" is the name of Trial Egret Foods, so it cannot be another name of Trial Bittern Steel.',
    ]);
  });
});

describe('a fund among the holdings', () => {
  it('keeps what a commitment has, and says what it does not keep', async () => {
    const read = await first(
      holding({
        company: FUND_FOUR,
        vehicle: PROGRAM,
        asOf: '2025-03-31',
        paidIn: '8000000.00',
        value: '8600000.00',
        sector: 'sector.software',
        geography: 'geography.europe',
      }),
    );
    expect(problemsOf([read])).toEqual([]);
    expect(said(read, 'read_as_commitment')).toBe(
      `Read as what ${PROGRAM} committed to the fund ${FUND_FOUR}: it is kept under fund commitments.`,
    );
    expect(said(read, 'not_kept_for_fund')).toBe(
      'Not kept for a fund commitment: sector and geography.',
    );
  });

  it('says that a company named beside it is not kept', async () => {
    const read = await first(
      holding({
        company: 'Trial Portfolio Line',
        fund: FUND_FOUR,
        vehicle: PROGRAM,
        dealType: 'deal_type.primary_fund',
        asOf: '2025-03-31',
        paidIn: '8000000.00',
      }),
    );
    expect(problemsOf([read])).toEqual([]);
    expect(said(read, 'company_not_kept')).toBe(
      `"Trial Portfolio Line" is not kept as a company: the commitment is to the fund ${FUND_FOUR}.`,
    );
  });

  it('is the account of the one client who committed, which has no number of its own', async () => {
    const read = await first(
      holding({
        company: CLIENT_FUND,
        vehicle: PROGRAM,
        investmentNumber: 'SB-050',
        asOf: '2025-03-31',
        paidIn: '4000000.00',
      }),
    );
    expect(problemsOf([read])).toEqual([]);
    expect(said(read, 'client_found')).toBe(
      `The only commitment to ${CLIENT_FUND} in ${PROGRAM} is ${CLIENT}'s: read as that one.`,
    );
    expect(said(read, 'number_not_kept')).toBe(
      "A client's own account has no investment number: SB-050 is not kept.",
    );
  });

  it('is not one when the record, or another row, holds it as a company', async () => {
    const asFund = (company: string): GivenRow =>
      holding({
        company,
        vehicle: CO_INVEST,
        dealType: 'deal_type.primary_fund',
        asOf: '2025-03-31',
        committed: '1000000.00',
        entryDate: '2024-01-31',
      });
    expect(problemsOf((await ops.read([asFund('Trial Cedar Holdings')])).rows)).toEqual([
      `Sheet 1 2: Trial Cedar Holdings in ${CO_INVEST} is on record as an investment in a company, not as a commitment to a fund. Give the deal type it has there, or correct the record first.`,
    ]);
    const twice = await ops.read([
      holding({
        company: 'Trial Aspen Fund I',
        vehicle: CO_INVEST,
        asOf: '2025-03-31',
        cost: '1.00',
      }),
      asFund('Trial Aspen Fund I'),
    ]);
    expect(problemsOf(twice.rows)).toEqual([
      `Sheet 1 3: Another row of the file reads Trial Aspen Fund I in ${CO_INVEST} as an investment in a company. Give both rows the same deal type.`,
    ]);
  });
});

describe('a fund that was taken in as a company', () => {
  const palm = 'Trial Palm Partners II';
  const listed = (vehicle: string): GivenRow =>
    holding({
      company: palm,
      vehicle,
      sponsor: 'Placeholder Capital',
      asOf: '2025-03-31',
      cost: '3000000.00',
      value: '3100000.00',
    });
  const committed = (vehicle: string, asOf = '2025-03-31'): GivenRow =>
    row('commitment', {
      fund: palm,
      vehicle,
      sponsor: 'Placeholder Capital',
      asOf,
      committed: '8000000.00',
      paidIn: '3000000.00',
    });

  it('is said to read like one while no deal type is given', async () => {
    const hint = async (company: string, dealType: string | null = null) =>
      said(
        await first(
          holding({ company, vehicle: CO_INVEST, asOf: '2025-03-31', cost: '1.00', dealType }),
        ),
        'deal_type_assumed',
      );
    const assumed =
      'No deal type is given: Co-investment (equity) is used, from the type of the vehicle.';
    for (const name of [palm, 'Trial Palm Fund, LP', 'Trial Palm Capital 4, L.P.'])
      expect(await hint(name)).toBe(
        `${assumed} ${name} reads like the name of a fund: if this is a commitment to one, give Fund commitment as its deal type.`,
      );
    expect(await hint('Trial Palm Bakeries')).toBe(assumed);
    expect(await hint(palm, 'deal_type.co_invest_equity')).toBeUndefined();
  });

  it('is said to count twice when the same vehicle commits to it', async () => {
    await takeAndApprove(ops, [listed(CO_INVEST)]);
    const { investmentNumber } = (await recordOf('holding', palm)).values;
    const read = await first(committed(CO_INVEST));
    expect(said(read, 'also_held')).toBe(
      `${palm} in ${CO_INVEST} is on record as an investment in a company, ${investmentNumber}, and both are counted. If it is the same money, reject this row, or empty the figures of that investment in its form first.`,
    );
    expect(problemsOf([read])).toEqual([]);
    // What another vehicle holds is other money.
    expect(said(await first(committed(PROGRAM)), 'also_held')).toBeUndefined();
  });

  it('is what a vehicle that committed to it means by the name', async () => {
    await takeAndApprove(ops, [committed(CO_INVEST_TWO, '2024-12-31')]);
    const given = [listed(CO_INVEST_TWO)];
    const done = await takeAndApprove(ops, given);
    expect(said(done.rows[0], 'read_as_commitment')).toBeDefined();
    expect((await recordOf('commitment', `${palm} ${CO_INVEST_TWO}`)).values).toMatchObject({
      asOf: '2025-03-31',
      value: '3100000.00',
    });
    expect(effectsOf((await ops.read(given)).rows)).toEqual(['unchanged']);
  });
});

describe('an account in a fund', () => {
  it('is asked for by its client when the vehicle keeps the fund for several', async () => {
    await takeAndApprove(ops, [
      row('commitment', {
        vehicle: PROGRAM,
        fund: CLIENT_FUND,
        client: 'Sample Teachers Plan',
        committed: '6000000.00',
        commitmentDate: '2023-02-28',
      }),
    ]);
    const flow = {
      fund: CLIENT_FUND,
      vehicle: PROGRAM,
      date: '2024-03-28',
      contribution: '100000.00',
    };
    const asked = await first(row('cash_flow', flow));
    expect(problemsOf([asked])).toEqual([
      `Sheet 1 2: ${PROGRAM} holds ${CLIENT_FUND} for ${CLIENT} and Sample Teachers Plan. Say which client this is for.`,
    ]);
    expect(
      problemsOf([await first(row('cash_flow', { ...flow, client: 'Sample Teachers Plan' }))]),
    ).toEqual([]);
  });
});

describe('the sponsor of an investment', () => {
  it('is that of its fund: a row that names another is asked for the fund', async () => {
    const read = await first(
      holding({
        company: 'Trial Cedar Holdings',
        vehicle: CO_INVEST,
        sponsor: 'Placeholder Capital',
        asOf: '2025-03-31',
        cost: '10000000.00',
      }),
    );
    expect(problemsOf([read])).toEqual([
      `Sheet 1 2: Trial Cedar Holdings in ${CO_INVEST} is held through ${FUND_THREE}, a fund of Example Growth Partners, not of Placeholder Capital. Name the fund too, or correct the sponsor.`,
    ]);
  });
});

describe('one sheet with several dates', () => {
  const at = (asOf: string, more: BookValues): GivenRow =>
    holding({ company: 'Sample Harbor Foods', vehicle: CO_INVEST, asOf, ...more });
  const older = at('2025-03-31', { sector: 'sector.software', cost: '3000000.00' });
  const newer = at('2025-06-30', { sector: 'sector.consumer', cost: '3100000.00' });

  it.each([
    ['the latest first', [newer, older], 1],
    ['the latest last', [older, newer], 0],
  ])('says what the position is as its latest date has it: %s', async (_order, rows, oldAt) => {
    const reading = await ops.read(rows);
    expect(problemsOf(reading.rows)).toEqual([]);
    const changes = reading.rows.map((r) => changesOf(r).filter((c) => c.startsWith('Sector')));
    expect(changes[oldAt]).toEqual([]);
    expect(changes[1 - oldAt]).toEqual(['Sector: none to sector.consumer']);
    // Each date keeps its own figures.
    expect(reading.rows.map((r) => changesOf(r).filter((c) => c.startsWith('Cost')))).toEqual(
      rows.map((r) => [
        r === newer
          ? 'Cost at Jun 30, 2025: none to 3100000.00'
          : 'Cost at Mar 31, 2025: none to 3000000.00',
      ]),
    );
  });

  it('is written that way', async () => {
    await takeAndApprove(ops, [newer, older]);
    expect((await recordOf('company', 'harbor')).values.sector).toBe('sector.consumer');
    const held = await recordOf('holding', 'harbor');
    expect(held.values).toMatchObject({ asOf: '2025-06-30', cost: '3100000.00' });
  });

  it('that disagrees with itself at one date keeps the first of two terms, and stops at two figures', async () => {
    const rows = [
      at('2025-06-30', {
        geography: 'geography.europe',
        entryDate: '2024-02-29',
        cost: '3100000.00',
      }),
      at('2025-06-30', {
        geography: 'geography.asia_pacific',
        entryDate: '2024-03-29',
        cost: '3100000.00',
      }),
    ];
    const reading = await ops.read(rows);
    expect(said(reading.rows[1], 'rows_differ')).toBe(
      'Row 2 gives another geography for Sample Harbor Foods: that one is kept, this one is not.',
    );
    expect(problemsOf(reading.rows)).toEqual([
      `Sheet 1 3: Row 2 gives another investment date for Sample Harbor Foods in ${CO_INVEST}. Correct one of the two.`,
    ]);
  });
});

describe('a commitment with no date at all', () => {
  it('cannot be opened: no day is made up for it', async () => {
    const given = { vehicle: PROGRAM, fund: 'Trial Juniper Fund I', committed: '5000000.00' };
    expect(problemsOf([await first(row('commitment', given))])).toEqual([
      'Sheet 1 2: Commitment date is missing, and there is no other date to take in its place. Give it here, or once for the whole sheet.',
    ]);
    // The first money called is a date to go by, when the same file has it.
    const both = await ops.read([
      row('commitment', given),
      row('cash_flow', {
        fund: 'Trial Juniper Fund I',
        vehicle: PROGRAM,
        date: '2024-06-14',
        contribution: '400000.00',
      }),
    ]);
    expect(problemsOf(both.rows)).toEqual([]);
    expect(said(both.rows[0], 'date_first_known')).toBe(
      'No commitment date is given: Jun 14, 2024 is used, the earliest date known for it.',
    );
  });
});

describe('a row of a ledger', () => {
  const flow = (values: BookValues): GivenRow =>
    row('cash_flow', { investmentNumber: 'SB-005', date: '2024-05-31', ...values });

  it('whose type and column disagree is kept as the column says, and says so', async () => {
    const read = await first(
      flow({ flowType: 'flow_type.contribution', distribution: '250000.00' }),
    );
    expect(problemsOf([read])).toEqual([]);
    expect(said(read, 'type_differs')).toBe(
      'The type says contribution, and the amount stands under distribution: it is kept as that.',
    );
  });

  it('that is on record in part adds the rest, and says so', async () => {
    await takeAndApprove(ops, [flow({ contribution: '900000.00' })]);
    const both = [flow({ contribution: '900000.00', fee: '9000.00' })];
    const done = await takeAndApprove(ops, both);
    expect(said(done.rows[0], 'part_on_record')).toBe(
      'Part of this row is on record already: 1 flow of its 2 is added.',
    );
    const { items } = await ops.records('cash_flow', '?q=birch');
    expect(items.map((f) => [f.values.flowType, f.values.amount]).sort()).toEqual([
      ['flow_type.contribution', '900000.00'],
      ['flow_type.fee', '9000.00'],
    ]);
    expect(effectsOf((await ops.read(both)).rows)).toEqual(['unchanged']);
  });
});

describe('a quarter somebody took out of the record', () => {
  it('is not put back by a file', async () => {
    const quarter = row('quarter', {
      investmentNumber: 'SB-005',
      periodEnd: '2024-06-30',
      revenueLtm: '50000000.00',
    });
    await takeAndApprove(ops, [quarter]);
    await h.runtime.db.query(
      `update mon.quarterly_performance set status = 'record_status.superseded'
        where period_end = '2024-06-30'`,
    );
    expect(problemsOf((await ops.read([quarter])).rows)).toEqual([
      'Sheet 1 2: The quarter at Jun 30, 2024 was taken out of the record, and is not put back from a file or a form. Leave this row out.',
    ]);
  });
});

describe('the form of a holding', () => {
  const refused = async (recordId: string, values: BookValues): Promise<string[]> => {
    const answer = await ops.post('entries', { kind: 'holding', recordId, values }).expect(400);
    const { errors } = problemDetails.parse(answer.body);
    return (errors ?? []).map((e) => `${e.path}: ${e.message}`);
  };

  it('keeps the number and the date an investment cannot be without, and says so', async () => {
    const { id } = await recordOf('holding', 'SB-003');
    const done = await ops.enter({
      kind: 'holding',
      recordId: id,
      values: { investmentNumber: null, entryDate: null },
    });
    expect(done.rows[0]?.effect).toBe('unchanged');
    expect(said(done.rows[0], 'number_kept')).toBe(
      'An investment always has a number, so the one on record is kept. Give another to change it.',
    );
    expect(said(done.rows[0], 'date_kept')).toBe('Investment date: the one on record is kept.');
  });

  it('cannot empty a value that is locked', async () => {
    await takeAndApprove(ops, [mark({ investmentNumber: 'SB-004', value: '5200000.00' })]);
    const { id } = await recordOf('holding', 'SB-004');
    expect(await refused(id, { value: null })).toEqual([
      'values.value: The value at Mar 31, 2025 is locked, so it cannot be emptied. Give the right value: an approver changes it, with a reason.',
    ]);
  });

  it('moves the notices of an investment with it to another vehicle', async () => {
    await takeAndApprove(ops, [
      row('notice', {
        investmentNumber: 'SB-002',
        vehicle: CO_INVEST,
        noticeType: 'notice_type.capital_call',
        issueDate: '2025-05-15',
        dueDate: '2025-05-30',
        amount: '250000.00',
      }),
    ]);
    const { id } = await recordOf('holding', 'SB-002');
    await ops.enter({
      kind: 'holding',
      recordId: id,
      values: { vehicle: CONTINUATION },
    });
    const notice = await recordOf('notice', 'harbor');
    expect(notice.values.vehicle).toBe(CONTINUATION);
    expect((await eventsOf(h, notice.id)).at(-1)).toMatchObject({
      action: 'capital_notice.update',
      details: { vehicle: { before: CO_INVEST, after: CONTINUATION } },
    });
  });
});
