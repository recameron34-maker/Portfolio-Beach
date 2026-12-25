import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { D } from '@pb/calc';
import {
  auditPage,
  capitalStructure,
  companyClasses,
  positionSecurities,
  problemDetails,
  taxonomy,
} from '@pb/contracts';
import type { BookEntryBody, BookKind, BookRecord, BookRow, BookValues } from '@pb/contracts';
import { bookFieldsOf } from '@pb/validation';
import { writeWorkbook } from '@pb/xlsx';
import { bookFileReader } from '../book/file-reader.js';
import type { BookFileReader } from '../book/reader.js';
import {
  CO_INVEST,
  FUND_FOUR,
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
 * The classes of shares of a company and their rights, from the entry workbook and from their forms
 * (decision 0041, D21): what a row writes, what the next one changes, what somebody is asked, and
 * what a person outside a deal wall is told of them.
 */

let h: Harness;
let ops: BookAs;
const INSIDER = 'ops.inside';
const INSIDER_ID = randomUUID();

/** Workbooks go through the reader the API runs with, and rows as they are given. */
const reader: BookFileReader = {
  read: (file) => (file.bytes[0] === 'P'.charCodeAt(0) ? bookFileReader : rowsReader).read(file),
};

const ALDER = 'Trial Alder Systems';
const ROWAN = 'Trial Rowan Foods';
const HAZEL = 'Trial Hazel Clinics';
const LINDEN = 'Trial Linden Freight';
const MAPLE = 'Trial Maple Software';
const ASPEN = 'Trial Aspen Tools';
const ELM = 'Trial Elm Dental';
const WILLOW = 'Trial Willow Foundry';
const LENDER = 'Trial Beach Private Credit I';

const holding = (investmentNumber: string, company: string, more: BookValues = {}): GivenRow => ({
  kind: 'holding',
  values: {
    investmentNumber,
    company,
    vehicle: CO_INVEST,
    sponsor: 'Placeholder Capital',
    dealType: 'deal_type.co_invest_equity',
    entryDate: '2021-05-14',
    asOf: '2025-03-31',
    cost: '12500000.00',
    ...more,
  },
});

beforeAll(async () => {
  h = await startHarness({
    emptyBook: true,
    bookReader: reader,
    extraUsers: () => [
      {
        id: INSIDER_ID,
        externalId: INSIDER,
        displayName: 'Test inside',
        email: 'inside@portfolio-beach.example',
        roles: ['operations' as const],
        clientIds: [],
      },
    ],
  });
  ops = bookAs(h, 'ops.one');
  await takeAndApprove(ops, smallBook);
  await takeAndApprove(ops, [
    { kind: 'vehicle', values: { vehicle: LENDER, vehicleType: 'vehicle_type.private_credit' } },
    ...[ALDER, ROWAN, HAZEL, LINDEN, MAPLE, ASPEN, ELM, WILLOW].map((company, i) =>
      holding(`SC-00${i + 1}`, company),
    ),
    holding('SC-010', 'Trial Yew Plastics', {
      vehicle: LENDER,
      dealType: 'deal_type.private_credit',
    }),
  ]);
}, 120_000);
afterAll(() => h.close());

const security = (company: string, securityClass: string, values: BookValues = {}): GivenRow => ({
  kind: 'security',
  sheet: 'Securities',
  values: { company, vehicle: CO_INVEST, securityClass, ...values },
});
const right = (company: string, securityClass: string, values: BookValues = {}): GivenRow => ({
  kind: 'security_right',
  sheet: 'Security rights',
  values: { company, vehicle: CO_INVEST, securityClass, ...values },
});
const PREFERRED: BookValues = {
  securityType: 'security_type.preferred',
  issuePrice: '10',
  seniorityRank: '1',
  preferenceMultiple: '1',
  preferenceBase: 'preference_base.issue_price',
  participation: 'participation.none',
};
const COMMON: BookValues = { securityType: 'security_type.common' };

const listed = async (kind: BookKind, q: string): Promise<BookRecord[]> =>
  (await ops.records(kind, `?q=${encodeURIComponent(q)}`)).items;
const only = async (kind: BookKind, q: string): Promise<BookRecord> => {
  const items = await listed(kind, q);
  const [found] = items;
  if (found === undefined || items.length !== 1)
    throw new Error(`${items.length} records of ${kind} for "${q}"`);
  return found;
};
/** What a record says, without its gaps. */
const said = (values: BookValues): BookValues =>
  Object.fromEntries(Object.entries(values).filter(([, value]) => value !== null));
const codesOf = (row: BookRow | undefined): string[] => (row?.findings ?? []).map((f) => f.code);
const saysOf = (row: BookRow | undefined, code: string): string | undefined =>
  row?.findings.find((f) => f.code === code)?.message;
/** What a form that cannot be kept is told, field by field. */
const refusal = async (body: BookEntryBody): Promise<string[]> => {
  const { errors } = problemDetails.parse((await ops.post('entries', body).expect(400)).body);
  return (errors ?? []).map((e) => `${e.path}: ${e.message}`);
};
const positionOf = async (number: string): Promise<string> =>
  (
    await h.runtime.db.query<{ id: string }>(
      'select id from core.investment where investment_number = $1',
      [number],
    )
  )[0]?.id ?? '';
const read = async (who: string, path: string) =>
  h.http().get(`/api/v1/${path}`).set('authorization', h.as(who));

/* ---- The sheet ---- */

/** The headings of the sheet Securities as the entry workbook has them. */
const HEADINGS =
  'Investment number|Company|Vehicle|Class|Type|Terms from|Shares held|Cost|Cost per share|Issue price|Rank in a sale|Liquidation preference|Preference on|Participation|Participation cap|Dividend or interest rate|Cumulative|Dividend form|Compounding|Accrues from|Convertible|Conversion price|Conversion ratio|Accrued on conversion|Anti-dilution|Exercise price|Expiry|Maturity|Votes per share|Shares outstanding|Currency|Note'.split(
    '|',
  );
/** Four classes of one company that between them have something under every heading. */
const FILLED: readonly Readonly<Record<string, string>>[] = [
  {
    Class: 'Series B Preferred',
    Type: 'Preferred',
    'Terms from': '2021-05-14',
    'Shares held': '1250000',
    Cost: '12500000',
    'Cost per share': '10',
    'Issue price': '10',
    'Rank in a sale': '1',
    'Liquidation preference': '1',
    'Preference on': 'Issue price and accrued dividends',
    Participation: 'Capped participation',
    'Participation cap': '2.5',
    'Dividend or interest rate': '8%',
    Cumulative: 'Yes',
    'Dividend form': 'Accrues to the preference',
    Compounding: 'Quarterly',
    'Accrues from': '2021-05-14',
    Convertible: 'Yes',
    'Conversion ratio': '2',
    'Accrued on conversion': 'Converts with the shares',
    'Anti-dilution': 'Weighted average',
    'Votes per share': '1',
    'Shares outstanding': '3000000',
    Note: 'Page 4 of the certificate',
  },
  { Class: 'Common', Type: 'Common', 'Votes per share': '1', 'Shares outstanding': '8000000' },
  {
    Class: '2023 convertible note',
    Type: 'Convertible note',
    'Terms from': '2023-06-30',
    'Shares held': '500000',
    Cost: '500000',
    'Issue price': '1',
    'Rank in a sale': '1',
    'Dividend or interest rate': '6%',
    Cumulative: 'Yes',
    'Dividend form': 'Accrues to the preference',
    Compounding: 'Simple',
    'Accrues from': '2023-06-30',
    Convertible: 'Yes',
    'Conversion price': '12.5',
    'Accrued on conversion': 'Converts with the shares',
    Maturity: '2028-06-30',
    'Shares outstanding': '2000000',
  },
  {
    Class: 'Warrant',
    Type: 'Warrant',
    'Terms from': '2023-06-30',
    'Shares held': '25000',
    Cost: '0',
    'Exercise price': '0.01',
    Expiry: '2033-06-30',
    'Shares outstanding': '100000',
  },
].map((row) => ({
  'Investment number': 'SC-001',
  Company: ALDER,
  Vehicle: CO_INVEST,
  Currency: 'USD',
  ...row,
}));

describe('the sheet of the entry workbook', () => {
  const bytes = writeWorkbook([
    {
      name: 'Securities',
      rows: [
        ['One class of shares or notes of a company, with its terms.'],
        HEADINGS,
        ...FILLED.map((row) => HEADINGS.map((heading) => row[heading] ?? '')),
      ],
    },
  ]);
  const upload = { fileName: 'entry.xlsx', contentBase64: Buffer.from(bytes).toString('base64') };

  it('is read, approved and read back the same, every column of it', async () => {
    const staged = await ops.post('files', upload).expect(201);
    const file = await ops.file((staged.body as { id: string }).id);
    expect(problemsOf(file.rows)).toEqual([]);
    expect(effectsOf(file.rows)).toEqual(['new', 'new', 'new', 'new']);
    const stated = new Set(file.rows.flatMap((row) => Object.keys(said(row.values))));
    // Every column of the sheet stands in one of the rows, and each one is read into a field.
    expect(new Set(FILLED.flatMap((row) => Object.keys(row)))).toEqual(new Set(HEADINGS));
    // Only what the sheet leaves open is said, and each row says its own.
    expect(file.rows.map(codesOf)).toEqual([
      [],
      ['terms_from_taken'],
      ['no_preference', 'rank_shared'],
      [],
    ]);
    expect(stated.size).toBe(HEADINGS.length);

    const done = await ops.command(file.id, { command: 'approve' });
    expect(done.rows.map((row) => row.status)).toEqual(file.rows.map(() => 'promoted'));
    const records = await listed('security', 'alder');
    expect(records.map((record) => record.title)).toEqual(
      ['2023 convertible note', 'Common', 'Series B Preferred', 'Warrant'].map(
        (name) => expect.stringContaining(`${ALDER} in ${CO_INVEST}, ${name}, `) as string,
      ),
    );
    for (const row of file.rows) {
      const record = records.find(
        ({ values }) => values.securityClass === row.values.securityClass,
      );
      // The record works out what a share cost, also where the row leaves it to the other two.
      const { cost = null, sharesHeld = null } = row.values;
      const costPerShare =
        cost === null
          ? null
          : D(cost)
              .div(D(sharesHeld ?? '1'))
              .toFixed();
      expect(said(record?.values ?? {})).toEqual(
        said({ ...row.values, cost: cost === null ? null : D(cost).toFixed(2), costPerShare }),
      );
      expect(record?.source).toBe(`entry.xlsx, row ${row.row} of Securities`);
    }
  });

  it('changes nothing when it comes again, or when a workbook is made from the record', async () => {
    const again = await ops.post('readings', upload).expect(200);
    expect((again.body as { counts: object }).counts).toMatchObject({ unchanged: 4, problem: 0 });
    const { items } = await ops.records('security');
    const reading = await ops.read(items.map(({ values }) => ({ kind: 'security', values })));
    expect(problemsOf(reading.rows)).toEqual([]);
    expect(new Set(effectsOf(reading.rows))).toEqual(new Set(['unchanged']));
  });

  it('writes the class, its terms, what is held of it and how many there are, each with where it came from', async () => {
    const [cls] = await h.runtime.db.query<Record<string, unknown>>(
      `select c.short_name, c.security_type, v.version, v.state::text, v.effective_from::text,
              v.name_in_documents, v.preference_multiple::text, v.conversion_ratio_stated::text,
              v.source_note, v.note, v.approved_by = v.entered_by as one_person,
              m.movement_kind, m.held_via, m.movement_date::text, m.shares::text, m.cost::text,
              m.source_note as held_from, t.as_of_date::text, t.is_complete, l.outstanding::text
         from mon.security_class c
         join mon.security_class_version v on v.class_id = c.id
         join mon.holding_movement m on m.security_class_id = c.id
         join mon.capital_table_line l on l.security_class_id = c.id
         join mon.capital_table t on t.id = l.capital_table_id
        where c.short_name = 'Series B Preferred' and c.investment_id = $1`,
      [await positionOf('SC-001')],
    );
    expect(cls).toEqual({
      short_name: 'Series B Preferred',
      security_type: 'security_type.preferred',
      version: 1,
      state: 'Current',
      effective_from: '2021-05-14',
      name_in_documents: 'Series B Preferred',
      preference_multiple: '1.000000',
      conversion_ratio_stated: '2.0000000000',
      source_note: 'entry.xlsx, row 3 of Securities',
      note: 'Page 4 of the certificate',
      one_person: true,
      movement_kind: 'movement_kind.purchase',
      held_via: 'held_via.direct',
      movement_date: '2021-05-14',
      shares: '1250000.00000000',
      cost: '12500000.00',
      held_from: 'Opening balance. entry.xlsx, row 3 of Securities',
      as_of_date: '2021-05-14',
      is_complete: false,
      outstanding: '3000000.00000000',
    });
    // A class of which none is ours is there too, and nothing is said to be held of it.
    const [common] = await h.runtime.db.query<{ n: number }>(
      `select count(*)::int as n from mon.holding_movement m
         join mon.security_class c on c.id = m.security_class_id
        where c.short_name = 'Common' and c.investment_id = $1`,
      [await positionOf('SC-001')],
    );
    expect(common?.n).toBe(0);
  });

  it('is on the page of the position, which names what the sheet has no column for until a form gives it', async () => {
    const path = `investments/${await positionOf('SC-001')}/securities?asOf=2022-05-14`;
    const series = async () =>
      positionSecurities
        .parse((await read('ops.one', path)).body)
        .classes.find(({ shortName }) => shortName === 'Series B Preferred');
    expect(await series()).toMatchObject({
      holding: { held: '1250000' },
      count: { outstanding: '3000000', countedOn: '2021-05-14' },
      cost: { averageCost: '10' },
      // What has accrued converts too, and the sheet has no column for the days in a year.
      conversion: {
        stated: '2:1',
        words: null,
        missing: [{ record: 'class', terms: ['dayCount', 'firstCompoundingDate'] }],
      },
      note: 'Page 4 of the certificate',
      source: { note: 'entry.xlsx, row 3 of Securities' },
    });
    await ops.enter({
      kind: 'security',
      recordId: (await only('security', 'alder series b')).id,
      values: { dayCount: 'day_count.actual_365', firstCompounding: '2021-06-30' },
    });
    const { conversion, preference } = (await series()) ?? {};
    expect(conversion).toMatchObject({ stated: '2:1', reason: null, missing: [] });
    // Ten dollars and what a year at 8% adds to them, over five dollars a common share.
    expect(D(conversion?.perUnit ?? '0').toFixed(6)).toBe(
      D(preference?.perShare ?? '0')
        .div('5')
        .toFixed(6),
    );
    expect(D(preference?.perShare ?? '0').gt('10.8')).toBe(true);
  });
});

/* ---- The day of the terms, and what is held from it ---- */

describe('a class of shares', () => {
  it('has its terms from the investment date when no day is given, and says so', async () => {
    const [row] = (await ops.read([security(ROWAN, 'Common', COMMON)])).rows;
    expect(row?.values.termsFrom).toBe('2021-05-14');
    expect(saysOf(row, 'terms_from_taken')).toBe(
      'No day is given: the investment date is used, May 14, 2021.',
    );
    // Nobody has dated this investment, and the record says since when it is known.
    const [known] = (await ops.read([security('Sample Harbor Foods', 'Common', COMMON)])).rows;
    expect(saysOf(known, 'terms_from_taken')).toBe(
      'No day is given: Mar 31, 2025 is used, the earliest date known for the investment.',
    );
    // One that comes in the same file without a date asks for it.
    const { rows } = await ops.read([
      holding('SC-011', 'Trial Juniper Foods', { entryDate: null }),
      security('Trial Juniper Foods', 'Common', COMMON),
    ]);
    expect(saysOf(rows[1], 'missing')).toBe(
      `Give the day from which these terms hold: Trial Juniper Foods in ${CO_INVEST} has no investment date yet to take in its place. Add that date, or the cash of the investment, and it is used.`,
    );
  });

  it('has the third of shares, cost and price from the other two, and asks when the three disagree by more than a cent a share', async () => {
    const reading = await ops.read([
      security(ROWAN, 'Class A', { ...COMMON, sharesHeld: '300', cost: '1000.00' }),
      security(ROWAN, 'Class B', { ...COMMON, sharesHeld: '300', costPerShare: '3.3333' }),
      security(ROWAN, 'Class C', { ...COMMON, cost: '1000.00', costPerShare: '3.33' }),
      security(ROWAN, 'Class D', {
        ...COMMON,
        sharesHeld: '300',
        cost: '1000.00',
        costPerShare: '3.33',
      }),
      security(ROWAN, 'Class E', {
        ...COMMON,
        sharesHeld: '300',
        cost: '1000.00',
        costPerShare: '3.30',
      }),
      security(ROWAN, 'Class F', { ...COMMON, cost: '1000.00' }),
    ]);
    const figures = reading.rows.map(({ values: v }) => [v.sharesHeld, v.cost, v.costPerShare]);
    expect(figures.slice(0, 3)).toEqual([
      ['300', '1000.00', null],
      ['300', '999.99', '3.3333'],
      ['300', '1000.00', '3.33'],
    ]);
    expect(reading.rows.slice(0, 4).map(codesOf)).toEqual([
      ['terms_from_taken'],
      ['terms_from_taken', 'cost_worked_out'],
      ['terms_from_taken', 'shares_worked_out'],
      ['terms_from_taken'],
    ]);
    expect(saysOf(reading.rows[4], 'cost_disagrees')).toBe(
      '300 shares that cost $1,000 cost $3.3333 each, and the cost per share says $3.30. Correct one of the three.',
    );
    expect(saysOf(reading.rows[5], 'shares_missing')).toBe(
      'A cost is given, and not how many shares that is for. Give the shares held.',
    );
  });

  it('has a second row for a later day as the next version of its terms, over what stays', async () => {
    const first = security(ROWAN, 'Series A Preferred', {
      ...PREFERRED,
      termsFrom: '2021-05-14',
      sharesHeld: '1000000',
      cost: '10000000.00',
      conversionRatio: '1',
      convertible: 'true',
      sharesOutstanding: '4000000',
    });
    const second = security(ROWAN, 'series a preferred', {
      securityType: 'security_type.preferred',
      termsFrom: '2023-06-30',
      sharesHeld: '1200000',
      cost: '14000000.00',
      preferenceMultiple: '1.5',
    });
    const done = await takeAndApprove(ops, [second, first]);
    expect(effectsOf(done.rows)).toEqual(['new', 'new']);
    expect(saysOf(done.rows[0], 'read_as_bought')).toBe(
      '200,000 shares more than the 1,000,000 held from May 14, 2021, for $4,000,000 more: read as bought on Jun 30, 2023.',
    );
    const [early, late] = await listed('security', 'rowan');
    expect(early?.values).toMatchObject({
      termsFrom: '2021-05-14',
      preferenceMultiple: '1',
      sharesHeld: '1000000',
      costPerShare: '10',
    });
    expect(late?.values).toMatchObject({
      securityClass: 'series a preferred',
      termsFrom: '2023-06-30',
      preferenceMultiple: '1.5',
      issuePrice: null,
      sharesHeld: '1200000',
      cost: '14000000.00',
      sharesOutstanding: null,
    });
    // Both stand, and what the later one leaves out is that of the earlier one.
    const at = async (asOf: string) => {
      const path = `investments/${await positionOf('SC-002')}/securities?asOf=${asOf}`;
      const [cls] = positionSecurities.parse((await read('ops.one', path)).body).classes;
      return [cls?.holding.held, cls?.terms?.preferenceMultiple, cls?.terms?.originalIssuePrice];
    };
    expect(await at('2022-12-31')).toEqual(['1000000', '1.000000', '10.0000000000']);
    expect(await at('2023-12-31')).toEqual(['1200000', '1.500000', '10.0000000000']);
    expect(effectsOf((await ops.read([first, second])).rows)).toEqual(['unchanged', 'unchanged']);
  });

  it('says the ratio its terms state also while no common is on record, and names that class as what is missing', async () => {
    const path = `investments/${await positionOf('SC-002')}/securities?asOf=2022-12-31`;
    const [cls] = positionSecurities.parse((await read('ops.one', path)).body).classes;
    expect(cls?.terms).toMatchObject({ convertible: true, underlyingClassId: null });
    expect(cls?.conversion).toMatchObject({ stated: '1:1', words: null, perUnit: null });
    expect(cls?.conversion?.missing.flatMap(({ terms }) => terms)).toContain('underlyingClassId');
  });

  it('has a row for a day before those on record beside them, and the shares are not counted twice', async () => {
    const before = security(ROWAN, 'Series A Preferred', {
      ...PREFERRED,
      termsFrom: '2020-12-31',
      sharesHeld: '1000000',
      cost: '10000000.00',
    });
    const [row] = (await ops.read([before])).rows;
    expect(row?.effect).toBe('new');
    expect(saysOf(row, 'other_terms')).toBe(
      'The record has terms from May 14, 2021 on. These are for the time before, from Dec 31, 2020. If the day is a slip, correct it.',
    );
    expect(changesOf(row)).toEqual([
      'Shares added on May 14, 2021: 1000000 to none',
      'Cost added on May 14, 2021: 10000000.00 to none',
    ]);
  });

  it('is corrected by a later file that says something else of the same day', async () => {
    const [early] = await listed('security', 'rowan');
    const done = await takeAndApprove(ops, [
      security(ROWAN, 'Series A Preferred', {
        ...PREFERRED,
        termsFrom: '2021-05-14',
        preferenceMultiple: '1.25',
        sharesHeld: '900000',
        cost: '9000000.00',
        sharesOutstanding: '4500000',
      }),
    ]);
    expect(effectsOf(done.rows)).toEqual(['changed']);
    expect(changesOf(done.rows[0])).toEqual([
      'Liquidation preference from May 14, 2021: 1 to 1.25',
      'Shares outstanding from May 14, 2021: 4000000 to 4500000',
      'Shares held from May 14, 2021: 1000000 to 900000',
      'Cost from May 14, 2021: 10000000.00 to 9000000.00',
      'Shares added on Jun 30, 2023: 200000 to 300000',
      'Cost added on Jun 30, 2023: 4000000.00 to 5000000.00',
    ]);
    const [now, late] = await listed('security', 'rowan');
    expect(now?.id).not.toBe(early?.id);
    expect(now?.values).toMatchObject({
      preferenceMultiple: '1.25',
      conversionRatio: '1',
      sharesHeld: '900000',
      sharesOutstanding: '4500000',
    });
    expect(late?.values).toMatchObject({ sharesHeld: '1200000', cost: '14000000.00' });
    const events = await eventsOf(h, now?.id);
    expect(events.map((e) => e.action)).toEqual(['security_terms.update']);
    expect(events[0]?.details).toMatchObject({
      preferenceMultiple: { before: '1', after: '1.25' },
      fileName: 'holdings.xlsx',
      sheet: 'Securities',
      row: 2,
    });
    expect(
      await h.runtime.db.query(
        `select version, state::text, revision_reason is not null as has_reason
           from mon.security_class_version where class_id =
             (select class_id from mon.security_class_version where id = $1) order by version`,
        [now?.id],
      ),
    ).toEqual([
      // The earlier day is the earlier version, whichever row of the file came first.
      { version: 1, state: 'Superseded', has_reason: false },
      { version: 2, state: 'Current', has_reason: true },
      { version: 3, state: 'Current', has_reason: true },
    ]);
  });

  it('is told when two rows of a file speak of one day, and asked when they disagree', async () => {
    const day = { termsFrom: '2021-05-14' };
    const reading = await ops.read([
      security(HAZEL, 'Series C Preferred', { ...PREFERRED, ...day, sharesHeld: '100' }),
      security(HAZEL, 'Series C preferred', {
        securityType: 'security_type.preferred',
        ...day,
        cost: '1000.00',
        note: 'Second page',
      }),
      security(HAZEL, 'Series C Preferred', {
        securityType: 'security_type.preferred',
        ...day,
        sharesHeld: '200',
      }),
    ]);
    expect(problemsOf(reading.rows)).toEqual([
      `Securities 4: Row 2 gives another number of shares held for Series C Preferred of ${HAZEL} in ${CO_INVEST} from May 14, 2021. Correct one of the two. Two purchases of one class go in one row, with all the shares and what they cost.`,
    ]);
    expect(codesOf(reading.rows[1])).toContain('same_record');
  });

  it('asks about what cannot be right, in words that say what to do', async () => {
    const asked: [string, GivenRow][] = [
      [
        `${FUND_FOUR} for ${PROGRAM} is a commitment to a fund. Classes of shares are kept for a company that one of our vehicles holds itself.`,
        security(FUND_FOUR, 'Common', { ...COMMON, vehicle: PROGRAM }),
      ],
      [
        `Trial Yew Plastics in ${LENDER} is a loan, and a loan has no classes of shares. If it is an investment in the company's shares, correct its deal type first.`,
        security('Trial Yew Plastics', 'Term loan', {
          vehicle: LENDER,
          securityType: 'security_type.shareholder_loan_note',
        }),
      ],
      ['... holds no letter and no digit, so it names no class.', security(HAZEL, '...', COMMON)],
      [
        '200 shares are held, and the class has 100 outstanding. Those are all shares of the class, ours among them: correct one of the two.',
        security(HAZEL, 'Common', { ...COMMON, sharesHeld: '200', sharesOutstanding: '100' }),
      ],
      [
        `${HAZEL} in ${CO_INVEST} has no class called Ordinary. No other is on record yet: add that class first, or in the same file.`,
        security(HAZEL, 'Series D', {
          ...PREFERRED,
          convertible: 'true',
          convertsInto: 'Ordinary',
        }),
      ],
      [
        'The conversion price and the ratio do not agree: $10.00 over $5.00 is 2, and the ratio says 3. Correct one of the two, or leave it out.',
        security(HAZEL, 'Series E', {
          ...PREFERRED,
          convertible: 'true',
          conversionPrice: '5',
          conversionRatio: '3',
        }),
      ],
    ];
    for (const [message, row] of asked) {
      const [problem = ''] = problemsOf((await ops.read([row])).rows);
      expect(problem).toContain(message);
    }
  });

  it('says so when the last day of a warrant has passed, since a sale pays nothing for it then', async () => {
    const warrants = (expiryDate: string, securityType = 'security_type.warrant'): GivenRow =>
      security(HAZEL, 'Common Warrants', { securityType, exercisePrice: '5', expiryDate });
    const row = async (given: GivenRow) => (await ops.read([given])).rows[0];
    const passed = await row(warrants('2024-06-30'));
    expect(passed?.findings).toContainEqual(
      expect.objectContaining({
        severity: 'warning',
        code: 'has_expired',
        field: 'expiryDate',
        message:
          'The last day of Common Warrants, Jun 30, 2024, has passed: a sale of the company after it pays nothing for them. If that day was moved, give the new one. Shares that were bought with them are counted in the class they are of.',
      }),
    );
    expect(codesOf(await row(warrants('2034-06-30')))).not.toContain('has_expired');
    const preferred = await row(warrants('2024-06-30', 'security_type.preferred'));
    expect(codesOf(preferred)).not.toContain('has_expired');
  });

  it('is asked about when its rank pays shares before a loan, as ranks counted upside down do', async () => {
    const preferred = (seniorityRank: string): GivenRow =>
      security(HAZEL, 'Series A Preferred', { ...PREFERRED, seniorityRank });
    const debt = (seniorityRank: string, kind = 'shareholder_loan_note'): GivenRow =>
      security(HAZEL, 'Senior Notes', {
        securityType: `security_type.${kind}`,
        seniorityRank,
        preferenceMultiple: '1',
      });
    const asked = async (...rows: GivenRow[]) =>
      (await ops.read(rows)).rows.map((row) => saysOf(row, 'shares_before_loan'));
    const words =
      'By these ranks Series A Preferred is paid in a sale before Senior Notes, and a loan is usually repaid before any share: 1 is paid first. If the ranks were counted from the last, turn them round.';
    // Said once, on the later of the two rows, whichever comes first.
    expect(await asked(preferred('1'), debt('2'))).toEqual([undefined, words]);
    expect(await asked(debt('2'), preferred('1'))).toEqual([undefined, words]);
    expect(await asked(preferred('2'), debt('1'))).toEqual([undefined, undefined]);
    expect(await asked(preferred('1'), debt('1'))).toEqual([undefined, undefined]);
    // A SAFE stands beside the shares it will become, or after them.
    expect(await asked(preferred('1'), debt('2', 'safe'))).toEqual([undefined, undefined]);
  });

  it('is another class than one with a name that is close, and the row says so', async () => {
    const [row] = (
      await ops.read([
        security(ROWAN, 'Series A', { ...PREFERRED, termsFrom: '2021-05-14' }),
        security(ROWAN, 'Series A+ Preferred', { ...PREFERRED, termsFrom: '2021-05-14' }),
      ])
    ).rows;
    expect(saysOf(row, 'close_name')).toBe(
      `${ROWAN} in ${CO_INVEST} has series a preferred. Series A is added as another class: if it is the same one, write its name as it is there.`,
    );
  });
});

/* ---- What is held beside how many there are ---- */

describe('shares held and shares outstanding that are of two days', () => {
  /** 1,000.00 a share, 8% a year paid in more of the same shares each quarter. */
  const IN_SHARES: BookValues = {
    ...PREFERRED,
    termsFrom: '2023-06-30',
    issuePrice: '1000',
    preferenceBase: 'preference_base.issue_price_and_accrued',
    dividendRate: '0.08',
    cumulative: 'true',
    dividendForm: 'dividend_form.pik_shares',
    compounding: 'compounding.quarterly',
    dayCount: 'day_count.actual_365',
    accruesFrom: '2023-06-30',
    firstCompounding: '2023-09-30',
    convertible: 'false',
  };
  const later = (values: BookValues): GivenRow =>
    security(WILLOW, 'Series P', {
      securityType: 'security_type.preferred',
      termsFrom: '2025-03-31',
      ...values,
    });
  const first = (values: BookValues = {}): GivenRow =>
    security(WILLOW, 'Series P', {
      ...IN_SHARES,
      sharesHeld: '10000',
      cost: '10000000.00',
      sharesOutstanding: '100000',
      ...values,
    });
  const warned = async (...rows: GivenRow[]): Promise<string[]> =>
    (await ops.read(rows)).rows.flatMap((row) =>
      row.findings.filter((f) => f.severity === 'warning').map((f) => `${row.row}: ${f.message}`),
    );

  it('asks when shares counted on the first day may hold dividends that were paid in shares since', async () => {
    const read =
      'This class pays its dividend in shares: 117,166 outstanding is read as the number on Jun 30, 2023, and every dividend since then as still owed on top.';
    const asks = `2: ${read} If the number holds some of them already, give the shares again on a row of their own, from the day they were counted. Otherwise a sale pays this class for them twice.`;
    // 11,716 shares for what 10,000 cost: $853.53 each, less than they were issued at.
    const today = { sharesHeld: '11716', sharesOutstanding: '117166' };
    expect(await warned(first(today))).toEqual([asks]);
    expect(await warned(first({ ...today, sharesHeld: null, cost: null }))).toEqual([asks]);
    // Bought a year into the dividend, on the day the first row speaks of.
    expect(await warned(first({ ...today, accruesFrom: '2022-06-30' }))).toEqual([asks]);
    // At what they were issued at they are the first ones: how that is read is said, no more.
    const atPrice = first({ sharesOutstanding: '117166' });
    expect(await warned(atPrice)).toEqual([]);
    expect(saysOf((await ops.read([atPrice])).rows[0], 'counted_at_first')).toBe(
      `${read} A later number goes on a row of its own, from the day it was counted.`,
    );
    // With a later count beside them they are the first ones too.
    const { rows } = await ops.read([
      first({ cost: '9000000.00' }),
      later({ sharesHeld: '11487', cost: '9000000.00', sharesOutstanding: '114869' }),
    ]);
    expect(rows.flatMap(codesOf)).not.toContain('counted_at_first');
    // A dividend that is added to what is owed leaves the shares as many as they were.
    const accretes = { ...today, dividendForm: 'dividend_form.pik_accrete' };
    expect(await warned(first(accretes))).toEqual([]);
  });

  it('asks for the one that is left as it was when a dividend in shares made both grow', async () => {
    expect(await warned(first(), later({ sharesOutstanding: '114869' }))).toEqual([
      '3: 114,869 are outstanding from Mar 31, 2025, and the 10,000 held are from Jun 30, 2023. This class pays its dividend in shares: if that added to ours too, give what is held from Mar 31, 2025. Until then what we receive in a sale comes out too low.',
    ]);
    const grown = later({ sharesHeld: '11487', cost: '10000000.00' });
    expect(await warned(first(), grown)).toEqual([
      '3: 1,487 shares came in as a dividend, so there are more of this class since, and it was last counted on Jun 30, 2023. Give how many are outstanding from Mar 31, 2025 too. Until then nobody can say what each class receives in a sale.',
    ]);
    expect(
      await warned(
        first(),
        later({ sharesHeld: '11487', cost: '10000000.00', sharesOutstanding: '114869' }),
      ),
    ).toEqual([]);
  });

  it('asks whether shares we bought since the last count were new ones', async () => {
    const buys = later({ sharesHeld: '15000', cost: '15000000.00' });
    const plain = first({ dividendRate: '0', dividendForm: null });
    expect(await warned(plain, buys)).toEqual([
      '3: This class was last counted on Jun 30, 2023, at 100,000 outstanding. If the company issued the 5,000 shares bought on Mar 31, 2025, there are more since: give the number outstanding from that day too.',
    ]);
    expect(
      await warned(plain, { ...buys, values: { ...buys.values, sharesOutstanding: '105000' } }),
    ).toEqual([]);
  });

  it('works nothing out from a count that is older than a dividend in shares, and says which class it is', async () => {
    await takeAndApprove(ops, [
      first(),
      later({ sharesHeld: '11487', cost: '10000000.00' }),
      security(WILLOW, 'Common', { ...COMMON, sharesOutstanding: '1000000' }),
    ]);
    const path = `investments/${await positionOf('SC-008')}/securities?asOf=`;
    const at = async (asOf: string) =>
      positionSecurities.parse((await read('ops.one', path + asOf)).body);
    const series = ({ classes }: Awaited<ReturnType<typeof at>>) =>
      classes.find(({ shortName }) => shortName === 'Series P');
    const stale = await at('2025-03-31');
    expect(stale.company.withoutCount).toEqual([series(stale)?.classId]);
    expect(series(stale)).toMatchObject({
      count: { outstanding: '100000', countedOn: '2023-06-30' },
      ourPart: null,
      preference: { perShare: '1000' },
    });
    const before = await at('2025-03-30');
    expect(before.company.withoutCount).toEqual([]);
    expect(series(before)?.ourPart).toBe('0.1');
    await takeAndApprove(ops, [later({ sharesOutstanding: '114869' })]);
    const now = await at('2025-03-31');
    expect(now.company.withoutCount).toEqual([]);
    expect(D(series(now)?.ourPart ?? '0').toFixed(4)).toBe('0.1000');
  });
});

/* ---- Its form ---- */

describe('the form of a class', () => {
  beforeAll(async () => {
    await takeAndApprove(ops, [
      security(LINDEN, 'Series A Preferred', {
        ...PREFERRED,
        sharesHeld: '500000',
        cost: '5000000.00',
        sharesOutstanding: '2000000',
        note: 'Certificate of 2021',
      }),
      security(LINDEN, 'Common', COMMON),
    ]);
  });
  const series = () => only('security', 'linden series a');

  it('makes the next version of the terms, and the audit trail has them as they were and as they are', async () => {
    const before = await series();
    const file = await ops.enter({
      kind: 'security',
      recordId: before.id,
      values: { preferenceMultiple: '2', conversionRatio: '2', convertible: 'true' },
      shown: { preferenceMultiple: '1', conversionRatio: null, convertible: null },
      reason: 'The amended certificate',
    });
    expect(changesOf(file.rows[0])).toEqual([
      'Liquidation preference from May 14, 2021: 1 to 2',
      'Convertible from May 14, 2021: none to true',
      'Conversion ratio from May 14, 2021: none to 2',
    ]);
    const after = await series();
    expect(after.id).not.toBe(before.id);
    expect(said(after.values)).toEqual({
      ...said(before.values),
      preferenceMultiple: '2',
      conversionRatio: '2',
      convertible: 'true',
    });
    expect(after.source).toBe('Entered in the Security form');
    const events = await eventsOf(h, after.id);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      action: 'security_terms.update',
      reason: 'The amended certificate',
      details: {
        preferenceMultiple: { before: '1', after: '2' },
        conversionRatio: { before: null, after: '2' },
        convertible: { before: null, after: 'true' },
      },
    });
    // Nothing of the holding or of the count is written again.
    const [held] = await h.runtime.db.query<{ movements: number; counts: number }>(
      `select (select count(*)::int from mon.holding_movement where investment_id = $1) as movements,
              (select count(*)::int from mon.capital_table where investment_id = $1) as counts`,
      [await positionOf('SC-004')],
    );
    expect(held).toEqual({ movements: 1, counts: 1 });
    // The one it replaced is not opened again.
    await ops
      .post('entries', { kind: 'security', recordId: before.id, values: { note: 'Late' } })
      .expect(404);
  });

  it('says so when the record is no longer what it showed', async () => {
    const { id } = await series();
    await ops
      .post('entries', {
        kind: 'security',
        recordId: id,
        values: { preferenceMultiple: '3' },
        shown: { preferenceMultiple: '1' },
      })
      .expect(412);
  });

  it('corrects what is held and the count, and leaves the terms as they are', async () => {
    const before = await series();
    const file = await ops.enter({
      kind: 'security',
      recordId: before.id,
      values: { sharesHeld: '510000', costPerShare: '10', sharesOutstanding: '2100000' },
    });
    expect(changesOf(file.rows[0])).toEqual([
      'Shares outstanding from May 14, 2021: 2000000 to 2100000',
      'Shares held from May 14, 2021: 500000 to 510000',
      'Cost from May 14, 2021: 5000000.00 to 5100000.00',
    ]);
    const after = await series();
    expect(after.id).toBe(before.id);
    expect(after.values).toMatchObject({
      sharesHeld: '510000',
      cost: '5100000.00',
      costPerShare: '10',
      sharesOutstanding: '2100000',
      preferenceMultiple: '2',
    });
    const trail = await h.runtime.db.query<{ action: string; details: object }>(
      `select action, details from audit.event
        where action in ('holding_movement.update', 'capital_table.update')
          and entity_id in (select id from mon.holding_movement where investment_id = $1
                            union select id from mon.capital_table where investment_id = $1)
        order by action`,
      [await positionOf('SC-004')],
    );
    expect(trail).toMatchObject([
      {
        action: 'capital_table.update',
        details: { sharesOutstanding: { before: '2000000', after: '2100000' } },
      },
      {
        action: 'holding_movement.update',
        details: {
          sharesAdded: { before: '500000', after: '510000' },
          costAdded: { before: '5000000.00', after: '5100000.00' },
        },
      },
    ]);
  });

  it('takes out a figure that is emptied, and keeps what was there with the reason', async () => {
    const { id } = await series();
    await ops.enter({
      kind: 'security',
      recordId: id,
      values: { sharesHeld: null, sharesOutstanding: null },
      reason: 'Counted for another class',
    });
    expect((await series()).values).toMatchObject({
      sharesHeld: null,
      cost: null,
      costPerShare: null,
      sharesOutstanding: null,
    });
    const left = await h.runtime.db.query(
      `select 'held' as what, state::text, withdrawn_reason from mon.holding_movement
        where investment_id = $1 and state <> 'Superseded'
       union all
       select 'count', state::text, withdrawn_reason from mon.capital_table
        where investment_id = $1 and state <> 'Superseded' order by what`,
      [await positionOf('SC-004')],
    );
    const withdrawn = { state: 'Withdrawn', withdrawn_reason: 'Counted for another class' };
    expect(left).toEqual([
      { what: 'count', ...withdrawn },
      { what: 'held', ...withdrawn },
    ]);
    await ops.enter({
      kind: 'security',
      recordId: id,
      values: { sharesHeld: '500000', cost: '5000000.00', sharesOutstanding: '2000000' },
    });
    expect((await series()).values).toMatchObject({ sharesHeld: '500000', costPerShare: '10' });
  });

  it('moves the day of its terms with what is held and counted from it, and not past another day', async () => {
    const { id } = await series();
    const file = await ops.enter({
      kind: 'security',
      recordId: id,
      values: { termsFrom: '2021-06-01' },
    });
    expect(changesOf(file.rows[0])).toEqual(['Terms from: 2021-05-14 to 2021-06-01']);
    const moved = await series();
    expect(moved.values).toMatchObject({
      termsFrom: '2021-06-01',
      sharesHeld: '500000',
      sharesOutstanding: '2000000',
      preferenceMultiple: '2',
    });
    await takeAndApprove(ops, [
      security(LINDEN, 'Series A Preferred', {
        securityType: 'security_type.preferred',
        termsFrom: '2022-01-01',
        preferenceMultiple: '1',
      }),
    ]);
    expect(
      await refusal({
        kind: 'security',
        recordId: moved.id,
        values: { termsFrom: '2022-06-30' },
      }),
    ).toEqual([
      'values.termsFrom: The record has other terms of this class from Jan 1, 2022, between the two days. Add the terms from Jun 30, 2022 as new ones, and leave these as they are.',
    ]);
  });

  it('gives a class another name and another type, and not the name of another class', async () => {
    const { id } = await only('security', 'linden common');
    const file = await ops.enter({
      kind: 'security',
      recordId: id,
      values: { securityClass: 'Class A Common' },
    });
    expect(changesOf(file.rows[0])).toEqual(['Class: Common to Class A Common']);
    const renamed = await only('security', 'linden class a common');
    // The terms are what they were: only the class is called otherwise.
    expect(renamed.id).toBe(id);
    const cls = await h.runtime.db.query<{ class_id: string }>(
      'select class_id from mon.security_class_version where id = $1',
      [id],
    );
    expect((await eventsOf(h, cls[0]?.class_id)).map((e) => [e.action, e.details])).toMatchObject([
      ['security_class.create', { securityClass: { before: null, after: 'Common' } }],
      ['security_class.update', { securityClass: { before: 'Common', after: 'Class A Common' } }],
    ]);
    expect(
      await refusal({
        kind: 'security',
        recordId: id,
        values: { securityClass: 'series a PREFERRED' },
      }),
    ).toEqual([
      `values.securityClass: Series A Preferred is another class of ${LINDEN} in ${CO_INVEST}. Give this one a name of its own.`,
    ]);
  });
});

/* ---- Its rights ---- */

describe('a right of a class', () => {
  const BOARD = 'Holders appoint one director while they hold 5% of the shares.';

  it('is taken in with its class in one file, whichever comes first', async () => {
    const done = await takeAndApprove(ops, [
      right(MAPLE, 'Series B Preferred', {
        rightType: 'right_type.board_seat',
        summary: BOARD,
        affectsWaterfall: 'false',
        note: 'Section 4.2',
      }),
      security(MAPLE, 'Series B Preferred', { ...PREFERRED, sharesHeld: '10', cost: '100.00' }),
    ]);
    expect(effectsOf(done.rows)).toEqual(['new', 'new']);
    const record = await only('security_right', 'maple');
    expect(record.title).toBe(`${MAPLE} in ${CO_INVEST}, Series B Preferred, Board seat`);
    expect(said(record.values)).toEqual({
      investmentNumber: 'SC-005',
      company: MAPLE,
      vehicle: CO_INVEST,
      securityClass: 'Series B Preferred',
      rightType: 'right_type.board_seat',
      summary: BOARD,
      affectsWaterfall: 'false',
      note: 'Section 4.2',
    });
    expect((await eventsOf(h, record.id)).map((e) => e.action)).toEqual(['security_right.create']);
  });

  it('of a class nobody has named is a problem that says which there are', async () => {
    const asked = async (company: string, name: string): Promise<string> => {
      const rows = [right(company, name, { rightType: 'right_type.board_seat', summary: BOARD })];
      return problemsOf((await ops.read(rows)).rows).join();
    };
    expect(await asked(MAPLE, 'Common')).toBe(
      `Security rights 2: ${MAPLE} in ${CO_INVEST} has no class called Common. It has Series B Preferred. Write one of those, or add that class first, or in the same file.`,
    );
    expect(await asked(MAPLE, 'Series B')).toBe(
      `Security rights 2: ${MAPLE} in ${CO_INVEST} has no class called Series B. If Series B Preferred is meant, write it like that. If not, add that class first, or in the same file.`,
    );
    expect(await asked(ELM, 'Common')).toBe(
      `Security rights 2: ${ELM} in ${CO_INVEST} has no class called Common. None is on record yet: add that class first, or in the same file.`,
    );
  });

  it('waits for the row of its class when that one has a problem', async () => {
    const [cls, waiting] = (
      await ops.read([
        security(ELM, 'Common', { ...COMMON, cost: '1.00' }),
        right(ELM, 'Common', { rightType: 'right_type.information', summary: 'Yearly accounts.' }),
      ])
    ).rows;
    expect(cls?.effect).toBe('problem');
    expect(waiting?.effect).toBe('problem');
    expect(codesOf(waiting)).toContain('waits_for_row');
  });

  it('is said to change who is paid by its type when the sheet leaves that out, and somebody is asked when the type does not say', async () => {
    const answer = async (rightType: string, affectsWaterfall: string | null = null) => {
      const [row] = (
        await ops.read([
          right(MAPLE, 'Series B Preferred', {
            rightType: `right_type.${rightType}`,
            summary: `Words of the ${rightType}`,
            affectsWaterfall,
          }),
        ])
      ).rows;
      const [found] = (row?.findings ?? []).filter((f) => f.field === 'affectsWaterfall');
      return [row?.values.affectsWaterfall ?? null, found?.severity ?? null, found?.code ?? null];
    };
    expect(await answer('information')).toEqual(['false', 'note', 'effect_from_type']);
    expect(await answer('management_ratchet')).toEqual(['true', 'note', 'effect_from_type']);
    expect(await answer('redemption')).toEqual([null, 'warning', 'effect_not_said']);
    expect(await answer('redemption', 'false')).toEqual(['false', null, null]);
    expect(await answer('board_seat', 'true')).toEqual(['true', 'warning', 'against_its_type']);
    expect(await answer('catch_up', 'false')).toEqual(['false', 'warning', 'against_its_type']);
  });

  it('is the same one in the same words, and another one in others', async () => {
    const again = await ops.read([
      right(MAPLE, 'series b preferred', {
        rightType: 'right_type.board_seat',
        summary: `  ${BOARD.toUpperCase().replace(' ONE ', '\nONE ')}`,
      }),
    ]);
    expect(effectsOf(again.rows)).toEqual(['unchanged']);
    expect(codesOf(again.rows[0])).toEqual([]);
    const other = await ops.read([
      right(MAPLE, 'Series B Preferred', {
        rightType: 'right_type.board_seat',
        summary: 'Holders appoint two directors.',
      }),
    ]);
    expect(effectsOf(other.rows)).toEqual(['new']);
    expect(saysOf(other.rows[0], 'another_right')).toContain(`"${BOARD}"`);
    // Two rows of one file that say it twice are one right.
    const twice = await ops.read([
      right(MAPLE, 'Series B Preferred', {
        rightType: 'right_type.drag_along',
        summary: 'A majority sells all.',
      }),
      right(MAPLE, 'Series B Preferred', {
        rightType: 'right_type.drag_along',
        summary: 'A majority sells all.',
      }),
    ]);
    expect(problemsOf(twice.rows)).toEqual([]);
    expect(codesOf(twice.rows[1])).toContain('same_record');
  });

  it('is changed in its form, with what it said before in the audit trail', async () => {
    const before = await only('security_right', 'maple');
    const file = await ops.enter({
      kind: 'security_right',
      recordId: before.id,
      values: { summary: 'Holders appoint one director.', note: null },
      reason: 'The words of the amended agreement',
    });
    expect(changesOf(file.rows[0])).toEqual([
      `Summary: ${BOARD} to Holders appoint one director.`,
      'Note: Section 4.2 to none',
    ]);
    const after = await only('security_right', 'maple');
    expect(after.id).not.toBe(before.id);
    expect(after.values).toMatchObject({
      summary: 'Holders appoint one director.',
      affectsWaterfall: 'false',
      note: null,
    });
    const [event] = await eventsOf(h, after.id);
    expect(event).toMatchObject({
      action: 'security_right.update',
      reason: 'The words of the amended agreement',
      details: { summary: { before: BOARD, after: 'Holders appoint one director.' } },
    });
    expect(
      await refusal({
        kind: 'security_right',
        recordId: after.id,
        values: { securityClass: 'Common' },
      }),
    ).toEqual([
      'values.securityClass: This form is about a right of Series B Preferred. Add the one of Common as a new right.',
    ]);
  });
});

/* ---- What stands around them ---- */

/* ---- What the classes cost, beside the cost of the position ---- */

describe('what our shares cost beside what the position has at cost', () => {
  const POPLAR = 'Trial Poplar Rail';
  const PINE = 'Trial Pine Dental';
  const seriesA = (cost: string, values: BookValues = {}): GivenRow =>
    security(POPLAR, 'Series A Preferred', {
      ...PREFERRED,
      sharesHeld: '1000000',
      cost,
      ...values,
    });
  const apart = async (number: string, asOf = '2025-06-30') =>
    positionSecurities.parse(
      (await read('ops.one', `investments/${await positionOf(number)}/securities?asOf=${asOf}`))
        .body,
    ).costApart;

  it('is given while the two are more than 2% apart, whichever is the larger', async () => {
    // The schedule of Mar 31, 2025 has 12.5M at cost; ten million of it is in the first class.
    await takeAndApprove(ops, [holding('SC-020', POPLAR), seriesA('10000000.00')]);
    expect(await apart('SC-020')).toEqual({
      classes: '10000000',
      onRecord: '12500000',
      statedOn: '2025-03-31',
    });
    // No schedule has a cost before that day, and nobody says what was paid in by then.
    expect(await apart('SC-020', '2024-12-31')).toBeNull();
    // The common makes it 12.3M, which is within 2% of 12.5M.
    const common = (cost: string | null): GivenRow =>
      security(POPLAR, 'Common', { ...COMMON, sharesHeld: '500000', cost });
    await takeAndApprove(ops, [common('2300000.00')]);
    expect(await apart('SC-020')).toBeNull();
    await takeAndApprove(ops, [common('5000000.00')]);
    expect(await apart('SC-020')).toEqual({
      classes: '15000000',
      onRecord: '12500000',
      statedOn: '2025-03-31',
    });
  });

  it('counts what was paid in since the schedule, and says nothing once money came back', async () => {
    const flow = (values: BookValues): GivenRow => ({
      kind: 'cash_flow',
      values: { investmentNumber: 'SC-021', ...values },
    });
    await takeAndApprove(ops, [
      holding('SC-021', PINE),
      flow({ date: '2025-05-15', contribution: '2500000.00' }),
      security(PINE, 'Common', { ...COMMON, sharesHeld: '1500000', cost: '15000000.00' }),
    ]);
    // 12.5M at cost on Mar 31 and 2.5M paid in on May 15: the 15M that the shares cost.
    expect(await apart('SC-021', '2025-06-30')).toBeNull();
    // On the day of the schedule the shares, which are on record from the first day, cost more.
    expect(await apart('SC-021', '2025-03-31')).toEqual({
      classes: '15000000',
      onRecord: '12500000',
      statedOn: '2025-03-31',
    });
    await takeAndApprove(ops, [flow({ date: '2025-07-15', distribution: '6000000.00' })]);
    // Part of it may have been sold for that, and nobody says what is left at cost.
    expect(await apart('SC-021', '2025-07-31')).toBeNull();
  });
});

describe('a class whose terms start after the day of a sale', () => {
  const LARCH = 'Trial Larch Bakeries';

  it('is left out of it, and the answer names it', async () => {
    await takeAndApprove(ops, [
      holding('SC-022', LARCH),
      security(LARCH, 'Common', { ...COMMON, sharesOutstanding: '4000000' }),
      security(LARCH, 'Series A Preferred', {
        ...PREFERRED,
        termsFrom: '2025-07-01',
        sharesHeld: '1250000',
        cost: '12500000.00',
        sharesOutstanding: '2000000',
      }),
    ]);
    const path = `investments/${await positionOf('SC-022')}`;
    const { classes } = positionSecurities.parse(
      (await read('ops.one', `${path}/securities`)).body,
    );
    const series = classes.find(({ shortName }) => shortName === 'Series A Preferred')!;
    const leftOut = async (asOf: string) =>
      capitalStructure.parse((await read('ops.one', `${path}/capital-structure?asOf=${asOf}`)).body)
        .notBegun;
    expect(await leftOut('2025-06-30')).toEqual([series.classId]);
    expect(await leftOut('2025-07-01')).toEqual([]);
  });
});

describe('all the classes of a company', () => {
  const classList = async (): Promise<string> =>
    `investments/${await positionOf('SC-005')}/securities/class-list`;
  const say = async (classIds: string[]) =>
    h
      .http()
      .post(`/api/v1/${await classList()}`)
      .set('authorization', h.as('ops.one'))
      .set('idempotency-key', randomUUID())
      .send({ complete: true, classIds });
  const company = async () =>
    positionSecurities.parse(
      (await read('ops.one', `investments/${await positionOf('SC-005')}/securities`)).body,
    );

  it('are on record until a row brings another one, which says so', async () => {
    const { classes } = await company();
    const answer = companyClasses.parse((await say(classes.map((c) => c.classId))).body);
    expect(answer).toMatchObject({ complete: true, addedSince: [] });
    const done = await takeAndApprove(ops, [security(MAPLE, 'Common', COMMON)]);
    expect(saysOf(done.rows[0], 'class_list_ends')).toBe(
      'Somebody said that every class of this company was on record. Common is a new one, so say it again on the Securities tab once all of them are.',
    );
    const now = await company();
    const common = now.classes.find(({ shortName }) => shortName === 'Common');
    expect(now.company).toMatchObject({ complete: false, addedSince: [common?.classId] });
  });
});

describe('an investment with classes on record', () => {
  it('is not moved to another company, nor turned into a loan', async () => {
    const { id } = await only('holding', 'linden');
    expect(await refusal({ kind: 'holding', recordId: id, values: { company: HAZEL } })).toEqual([
      `values.company: ${LINDEN} in ${CO_INVEST} has Class A Common and Series A Preferred on record, and those are shares of ${LINDEN}. Add the investment in ${HAZEL} as one of its own. If only the name is wrong, correct it in the form of the company.`,
    ]);
    expect(
      await refusal({
        kind: 'holding',
        recordId: id,
        values: { dealType: 'deal_type.private_credit' },
      }),
    ).toContainEqual(
      `values.dealType: ${LINDEN} in ${CO_INVEST} has Class A Common and Series A Preferred on record, and a loan has no classes of shares. The deal type stays as it is.`,
    );
  });
});

describe('a wall around an investment', () => {
  const SERIES = 'Series W Preferred';
  let position = '';
  let classId = '';

  beforeAll(async () => {
    await takeAndApprove(ops, [
      security(ASPEN, SERIES, { ...PREFERRED, sharesHeld: '40', cost: '400.00' }),
      right(ASPEN, SERIES, { rightType: 'right_type.board_seat', summary: 'One director.' }),
    ]);
    position = await positionOf('SC-006');
    const { classes } = positionSecurities.parse(
      (await read(INSIDER, `investments/${position}/securities`)).body,
    );
    classId = classes[0]?.classId ?? '';
    const wall = randomUUID();
    const query = (sql: string, params: unknown[]) => h.runtime.db.query(sql, params);
    await query("insert into core.wall (id, name) values ($1, 'Project Sandbar')", [wall]);
    await query('insert into core.wall_member (wall_id, user_id) values ($1, $2)', [
      wall,
      INSIDER_ID,
    ]);
    await query(
      "insert into core.walled_record (wall_id, entity, entity_id) values ($1, 'investment', $2)",
      [wall, position],
    );
  });

  it('keeps its classes from whoever is outside: not found, and in no list', async () => {
    for (const path of [
      `investments/${position}/securities`,
      `investments/${position}/capital-structure`,
      `security-classes/${classId}`,
    ])
      expect([
        path,
        (await read('ops.one', path)).status,
        (await read(INSIDER, path)).status,
      ]).toEqual([path, 404, 200]);
    for (const kind of ['security', 'security_right'] as const) {
      const seenBy = async (who: string) =>
        (await bookAs(h, who).records(kind, '?q=aspen')).items.length;
      expect([kind, await seenBy('ops.one'), await seenBy(INSIDER)]).toEqual([kind, 0, 1]);
      const { id } = (await bookAs(h, INSIDER).records(kind, '?q=aspen')).items[0] ?? { id: '' };
      await ops.post('entries', { kind, recordId: id, values: { note: 'Seen' } }).expect(404);
    }
  });

  it('keeps them out of the files and the audit trail of whoever is outside', async () => {
    const rows = [
      security(ASPEN, SERIES, { ...PREFERRED, sharesHeld: '50', cost: '500.00' }),
      right(ASPEN, SERIES, { rightType: 'right_type.information', summary: 'Yearly accounts.' }),
      security(ELM, 'Common', COMMON),
    ];
    const outside = await ops.take(rows);
    expect(outside.rows.map((row) => row.row)).toEqual([3]);
    expect(JSON.stringify(outside)).not.toContain(SERIES);
    expect(JSON.stringify(outside)).not.toContain(ASPEN);
    expect((await bookAs(h, INSIDER).file(outside.id)).rows).toHaveLength(3);

    const trail = async (who: string): Promise<string> =>
      JSON.stringify((await read(who, 'audit/events?limit=200')).body);
    expect(await trail(INSIDER)).toContain(SERIES);
    const seen = await trail('ops.one');
    expect(seen).not.toContain(SERIES);
    // Nobody else holds the company, so its name would tell of the position: it is said to be a
    // company and no more, as the list of companies leaves it out (docs/05 SEC-5.3).
    expect(seen).not.toContain(ASPEN);
    const { items } = auditPage.parse(JSON.parse(await trail(INSIDER)));
    const naming = items.filter((event) => JSON.stringify(event).includes(ASPEN));
    expect(naming.map(({ entity }) => entity)).toContain('core.portfolio_company');
  });
});

describe('the lists a person picks from', () => {
  /** The entry workbook as it was given out: its sheet of lists, a column for each. */
  const SENT = join(
    import.meta.dirname,
    '../../../../packages/validation/src/book/entry-workbook.sent.ts',
  );
  const LISTS = {
    'Security type': 'security_type',
    'Preference on': 'preference_base',
    Participation: 'participation',
    'Dividend form': 'dividend_form',
    Compounding: 'compounding',
    'Accrued on conversion': 'accrued_on_conversion',
    'Anti-dilution': 'anti_dilution',
    'Security right': 'right_type',
  };

  it('are those of the workbook, word for word and in its order, each with what it means', async () => {
    const [, table = ''] = /'Lists',\n\s+`([^`]+)`/.exec(readFileSync(SENT, 'utf8')) ?? [];
    const [headings = [], ...rows] = table.split('\n').map((line) => line.split('|'));
    const { domains } = taxonomy.parse((await read('ops.one', 'taxonomy')).body);
    for (const [heading, domain] of Object.entries(LISTS)) {
      const at = headings.indexOf(heading);
      const given = rows.map((row) => row[at] ?? '').filter((label) => label !== '');
      const terms = domains.find((d) => d.domain === domain)?.terms ?? [];
      expect(given.length, heading).toBeGreaterThan(1);
      // The record goes on where the sheet stops: ten more kinds of right, and a security of another kind.
      const first = terms.slice(0, given.length).map(({ label }) => label);
      expect([heading, ...first]).toEqual([heading, ...given]);
      expect(terms.filter(({ plainWords }) => plainWords === undefined)).toEqual([]);
    }
  });
});

it('is listed with every field of its form, so that a workbook made from it has them all', async () => {
  for (const kind of ['security', 'security_right'] as const) {
    const [first] = (await ops.records(kind)).items;
    expect(Object.keys(first?.values ?? {})).toEqual(bookFieldsOf(kind).map(({ key }) => key));
  }
});

describe('interest that is paid in cash, which the sheet has no line for a payment of', () => {
  const CEDAR = 'Trial Cedar Dairies';
  /*
   * 10,000,000 of notes at $1.00, half of them ours, 10% a year on the days over 365, and common
   * behind them. On Jun 30, 2026 the interest since Jun 30, 2021 is 1,826 days of it, 5,002,739.73,
   * and since Mar 31, 2026, the last day it was paid up to, 91 days, 249,315.07.
   */
  const NOTES: BookValues = {
    securityType: 'security_type.shareholder_loan_note',
    issuePrice: '1',
    seniorityRank: '1',
    preferenceMultiple: '1',
    preferenceBase: 'preference_base.issue_price_and_accrued',
    dividendRate: '0.1',
    cumulative: 'true',
    dividendForm: 'dividend_form.cash',
    compounding: 'compounding.none',
    dayCount: 'day_count.actual_365',
    accruesFrom: '2021-06-30',
    convertible: 'false',
    sharesHeld: '5000000',
    cost: '5000000.00',
    sharesOutstanding: '10000000',
  };
  const notes = (values: BookValues = {}): GivenRow =>
    security(CEDAR, 'Loan Notes', { ...NOTES, ...values });
  const asked = async (values: BookValues) =>
    saysOf((await ops.read([notes(values)])).rows[0], 'owed_in_cash');

  it('is asked about when it would count as owed for more than a quarter', async () => {
    await takeAndApprove(ops, [holding('SC-023', CEDAR, { entryDate: '2021-06-30' })]);
    expect(await asked({})).toBe(
      'This interest is paid in cash, and a payment of it has no place in this sheet: a sale counts all of it since Jun 30, 2021 as still owed. If it was paid since, give the last day it was paid up to under "Accrues from".',
    );
    for (const settled of [
      { accruesFrom: '2026-07-31' },
      { cumulative: 'false' },
      { dividendForm: 'dividend_form.pik_accrete' },
      { dividendRate: '0' },
    ])
      expect(await asked(settled)).toBeUndefined();
    // Added to what is owed until Jun 30, 2024, so an earlier day cannot be moved past it.
    const { rows } = await ops.read([
      notes({ dividendForm: 'dividend_form.pik_accrete' }),
      security(CEDAR, 'Loan Notes', {
        securityType: 'security_type.shareholder_loan_note',
        termsFrom: '2024-06-30',
        dividendForm: 'dividend_form.cash',
      }),
    ]);
    expect(rows.map((row) => saysOf(row, 'owed_in_cash'))).toEqual([
      undefined,
      'This interest is paid in cash, and a payment of it has no place in this sheet: a sale counts all of it since Jun 30, 2024 as still owed.',
    ]);
  });

  it('is put right in the first terms: a later row with the day it was paid up to is told so', async () => {
    const { rows } = await ops.read([
      notes(),
      security(CEDAR, 'Loan Notes', {
        securityType: 'security_type.shareholder_loan_note',
        termsFrom: '2026-06-30',
        accruesFrom: '2026-06-30',
      }),
    ]);
    expect(saysOf(rows[1], 'accrues_from_first_terms')).toBe(
      'What has built up is counted from Jun 30, 2021, which the first terms of this class give, at the rate of each day. The day here does not move it: if nothing was owed on Jun 30, 2026 any more, correct the day in those terms.',
    );
    expect(saysOf(rows[1], 'owed_in_cash')).toBe(
      'This interest is paid in cash, and a payment of it has no place in this sheet: a sale counts all of it since Jun 30, 2021 as still owed. If it was paid since, give the last day it was paid up to under "Accrues from" in the terms from Jun 30, 2021.',
    );
  });

  it('is named in the answer until the day it was paid up to is given', async () => {
    await takeAndApprove(ops, [
      notes(),
      security(CEDAR, 'Common', { ...COMMON, sharesOutstanding: '1000000' }),
    ]);
    const path = `investments/${await positionOf('SC-023')}`;
    const company = async () =>
      positionSecurities.parse((await read('ops.one', `${path}/securities?asOf=2026-06-30`)).body)
        .classes;
    await h
      .http()
      .post(`/api/v1/${path}/securities/class-list`)
      .set('authorization', h.as('ops.one'))
      .set('idempotency-key', randomUUID())
      .send({ complete: true, classIds: (await company()).map(({ classId }) => classId) });
    /** Since when interest counts as owed, and what all the notes and ours are paid at $20,000,000. */
    const sold = async () => {
      const { classId, unpaidSince } = (await company()).find((c) => c.shortName === 'Loan Notes')!;
      const { sale } = capitalStructure.parse(
        (await read('ops.one', `${path}/capital-structure?asOf=2026-06-30&value=20000000`)).body,
      );
      const paid = sale.waterfall?.classes.find((row) => row.classId === classId);
      const figures = [paid?.payout, sale.waterfall?.ourPayout];
      return [unpaidSince, ...figures.map((figure) => Number(figure).toFixed(2))];
    };
    expect(await sold()).toEqual(['2021-06-30', '15002739.73', '7501369.86']);
    await takeAndApprove(ops, [notes({ accruesFrom: '2026-03-31' })]);
    expect(await sold()).toEqual([null, '10249315.07', '5124657.53']);
  });
});
