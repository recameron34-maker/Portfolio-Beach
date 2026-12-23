import { describe, expect, it } from 'vitest';
import { addDays, isQuarterEnd } from '@pb/calc';
import {
  EXPECTED_DOC_TYPES,
  expectedLineId,
  expectedLineKey,
  expectedLines,
  expectedRows,
  expectedStanding,
  isLate,
  lateByManager,
  paperOf,
  paperWords,
  quartersFollowed,
  receiptsOf,
  reminderText,
  rowByPosition,
  rowsOfPosition,
  usualArrivals,
  usualDay,
} from './controls-expected.js';
import type {
  Arrival,
  ExpectedCommitment,
  ExpectedLine,
  ExpectedPosition,
  ExpectedRecord,
  ExpectedRow,
  ExpectedSettings,
  NamedCommitment,
  NamedPosition,
  OnFile,
} from './controls-expected.js';

const {
  quarterlyFinancials: REPORT,
  capitalAccountStatement: STATEMENT,
  auditedFinancials: AUDITED,
  taxForm: K1,
} = EXPECTED_DOC_TYPES;

const SETTINGS: ExpectedSettings = {
  expectedDueDaysAfterQuarterEnd: 45,
  fundReportDueDays: {
    fund: { quarter: 60, yearEnd: 120 },
    fundOfFunds: { quarter: 120, yearEnd: 180 },
    fundOfFundsStrategies: ['strategy.fund_of_funds', 'strategy.secondaries'],
  },
  lateAfterDays: 15,
  missingAfterDays: 75,
  usualArrival: { ofLast: 8, atLeast: 3 },
};
const TOLERANCE = 7;

const Q3 = '2026-09-30';
const Q4 = '2026-12-31';

const position = (id: string, over: Partial<ExpectedPosition> = {}): ExpectedPosition => ({
  id,
  dealType: 'deal_type.co_invest_equity',
  companyId: `company of ${id}`,
  vehicleId: 'our co-invest fund',
  sponsorFundId: 'their fund',
  sponsorFundStrategy: 'strategy.buyout',
  entryDate: '2020-05-01',
  exitDate: null,
  ...over,
});
const commitment = (id: string, over: Partial<ExpectedCommitment> = {}): ExpectedCommitment => ({
  id,
  vehicleId: 'our program',
  sponsorFundId: 'their fund',
  strategy: 'strategy.buyout',
  positionId: null,
  commitmentDate: '2019-03-31',
  ...over,
});

const linesOf = (
  quarterEnd: string,
  positions: ExpectedPosition[],
  commitments: ExpectedCommitment[] = [],
): ExpectedLine[] => expectedLines(quarterEnd, { positions, commitments }, SETTINGS);
const brief = (lines: readonly ExpectedLine[]): string[] =>
  lines.map(
    ({ docType, source, dueDate }) =>
      `${docType} ${source.investmentId ?? source.commitmentId ?? `${source.sponsorFundId ?? ''} for ${source.vehicleId ?? 'everyone'}`} ${dueDate}`,
  );

describe('quartersFollowed: the quarters whose documents are asked for', () => {
  it.each([
    // A quarter is asked for from the day after it ends, not on its last day.
    ['2026-12-22', '2026-12-22', [], [Q3]],
    ['2026-12-31', '2026-12-22', [], [Q3]],
    ['2027-01-01', '2026-12-22', [], [Q3, Q4]],
    // The book was begun on the last day of a quarter: that quarter had not ended.
    ['2026-10-01', '2026-09-30', [], ['2026-06-30', Q3]],
    ['2026-10-01', '2026-10-01', [], [Q3]],
    // Years later every quarter since is there, and one somebody opened from before, alone.
    [
      '2027-07-15',
      '2026-12-22',
      ['2025-06-30'],
      ['2025-06-30', Q3, Q4, '2027-03-31', '2027-06-30'],
    ],
    // A quarter opened by hand that is there by itself is there once.
    ['2027-01-01', '2026-12-22', [Q4, Q3, Q4], [Q3, Q4]],
    // The day asked is before the book was begun: the quarter that was last then.
    ['2025-06-30', '2026-12-22', [], ['2025-03-31']],
    // Nothing on record yet.
    ['2026-12-22', null, [], []],
  ] as const)(
    'on %s, with a book begun on %s and %j opened',
    (asOf, bookFrom, opened, expected) => {
      expect(quartersFollowed(asOf, bookFrom, opened)).toEqual(expected);
    },
  );

  it('is every quarter end without a gap, on every day of three years', () => {
    for (let day = '2026-12-22'; day < '2029-12-31'; day = addDays(day, 1)) {
      const quarters = quartersFollowed(day, '2026-12-22', []);
      expect(quarters.every(isQuarterEnd), day).toBe(true);
      expect(quarters[0], day).toBe(Q3);
      const last = quarters.at(-1) ?? '';
      expect(last < day && day <= addDays(last, 92 + 1), day).toBe(true);
    }
  });
});

describe('expectedLines: what a quarter waits for', () => {
  it('is a report of each company and each borrower held on its last day, 45 days after', () => {
    const lines = linesOf(Q3, [
      position('a company'),
      position('a loan', { dealType: 'deal_type.private_credit' }),
      position('sold that day', { exitDate: Q3 }),
      position('sold a day later', { exitDate: '2026-10-01' }),
      position('bought that day', { entryDate: Q3 }),
      position('bought a day later', { entryDate: '2026-10-01' }),
    ]);
    expect(brief(lines)).toEqual([
      `${REPORT} a company 2026-11-14`,
      `${REPORT} a loan 2026-11-14`,
      `${REPORT} sold a day later 2026-11-14`,
      `${REPORT} bought that day 2026-11-14`,
    ]);
    expect(lines[0]).toMatchObject({
      positionId: 'a company',
      fundId: null,
      vehicleId: 'our co-invest fund',
      quarterEnd: Q3,
    });
  });

  it('is a statement for each commitment of ours, by the kind of the fund', () => {
    const funds = [
      commitment('to a fund'),
      commitment('to the same fund, of a client', { vehicleId: 'their separate account' }),
      commitment('to a fund of funds', {
        sponsorFundId: 'a fund of funds',
        strategy: 'strategy.fund_of_funds',
      }),
      commitment('to a secondaries fund', {
        sponsorFundId: 'a secondaries fund',
        strategy: 'strategy.secondaries',
      }),
      commitment('to a fund nobody said the kind of', {
        sponsorFundId: 'any fund',
        strategy: null,
      }),
      commitment('made a day later', { commitmentDate: '2026-10-01' }),
    ];
    expect(brief(linesOf(Q3, [], funds))).toEqual([
      `${STATEMENT} to a fund 2026-11-29`,
      `${STATEMENT} to the same fund, of a client 2026-11-29`,
      `${STATEMENT} to a fund of funds 2027-01-28`,
      `${STATEMENT} to a secondaries fund 2027-01-28`,
      `${STATEMENT} to a fund nobody said the kind of 2026-11-29`,
    ]);
  });

  it('asks at the year end for the audited accounts of a fund once and for a tax form of each vehicle', () => {
    const lines = linesOf(
      Q4,
      [position('a company')],
      [
        commitment('first'),
        commitment('second, of the same vehicle'),
        commitment('of another vehicle', { vehicleId: 'their separate account' }),
        commitment('to a fund of funds', {
          sponsorFundId: 'a fund of funds',
          strategy: 'strategy.fund_of_funds',
        }),
      ],
    );
    expect(brief(lines)).toEqual([
      // A company's report keeps its own days; a fund's come later at the year end.
      `${REPORT} a company 2027-02-14`,
      `${STATEMENT} first 2027-04-30`,
      `${STATEMENT} second, of the same vehicle 2027-04-30`,
      `${STATEMENT} of another vehicle 2027-04-30`,
      `${STATEMENT} to a fund of funds 2027-06-29`,
      `${AUDITED} their fund for everyone 2027-04-30`,
      `${K1} their fund for our program 2027-04-30`,
      `${K1} their fund for their separate account 2027-04-30`,
      `${AUDITED} a fund of funds for everyone 2027-06-29`,
      `${K1} a fund of funds for our program 2027-06-29`,
    ]);
    expect(new Set(lines.map(({ key }) => key)).size).toBe(lines.length);
  });

  it('asks once for a commitment that has a position, while that position is held', () => {
    const fund = position('the position of a commitment', {
      dealType: 'deal_type.primary_fund',
      vehicleId: 'our program',
    });
    const named = commitment('its commitment', { positionId: fund.id });
    const [line, ...more] = linesOf(Q3, [fund], [named]);
    expect(more).toEqual([]);
    expect(line).toMatchObject({
      docType: STATEMENT,
      source: { investmentId: null, commitmentId: named.id, sponsorFundId: null, vehicleId: null },
      positionId: fund.id,
      fundId: 'their fund',
      vehicleId: 'our program',
    });
    expect(linesOf(Q3, [{ ...fund, exitDate: '2026-08-01' }], [named])).toEqual([]);
    // Not entered yet, whatever the day of the commitment says.
    expect(linesOf(Q3, [{ ...fund, entryDate: '2026-11-01' }], [named])).toEqual([]);
  });

  it('asks for the statement of a fund position no commitment names, by the position', () => {
    const fund = position('a fund we hold', { dealType: 'deal_type.primary_fund' });
    expect(brief(linesOf(Q3, [fund]))).toEqual([`${STATEMENT} a fund we hold 2026-11-29`]);
    expect(linesOf(Q3, [fund])[0]).toMatchObject({ positionId: fund.id, fundId: 'their fund' });
    const ofFunds = { ...fund, sponsorFundStrategy: 'strategy.fund_of_funds' };
    expect(linesOf(Q3, [ofFunds])[0]?.dueDate).toBe('2027-01-28');
  });

  it('leaves a commitment out whose position the reader cannot see', () => {
    // The caller reads both under its own rights; a position that is not there is not asked for.
    expect(linesOf(Q3, [], [commitment('of a position', { positionId: 'behind a wall' })])).toEqual(
      [],
    );
  });
});

describe('expectedLineId: the same line is the same row in every answer', () => {
  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

  it('is a uuid made of what the line is and of nothing else', () => {
    const once = linesOf(Q4, [position('a')], [commitment('b'), commitment('c')]);
    const again = linesOf(Q4, [position('a')], [commitment('c'), commitment('b')]);
    const ids = once.map(({ key }) => expectedLineId(key));
    expect(ids.every((id) => UUID.test(id))).toBe(true);
    expect(again.map(({ key }) => expectedLineId(key)).toSorted()).toEqual(ids.toSorted());
  });

  it('is another one for every line of a large book over ten years', () => {
    const ids = new Set<string>();
    let lines = 0;
    for (let year = 2020; year < 2030; year += 1)
      for (const end of ['03-31', '06-30', '09-30', '12-31'])
        for (let n = 0; n < 300; n += 1) {
          const uuid = `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
          ids.add(expectedLineId(`${REPORT}|i:${uuid}|${String(year)}-${end}`));
          lines += 1;
        }
    expect(ids.size).toBe(lines);
  });
});

describe('receiptsOf: what is on file counts, whichever came first', () => {
  const file = (over: Partial<OnFile>): OnFile => ({
    docType: REPORT,
    periodEnd: Q3,
    investmentId: null,
    commitmentId: null,
    sponsorFundId: null,
    documentId: 'a document',
    receivedOn: '2026-11-02',
    ...over,
  });
  const answered = (
    book: { positions?: ExpectedPosition[]; commitments?: ExpectedCommitment[] },
    files: OnFile[],
    quarterEnd = Q3,
  ): Record<string, unknown> => {
    const { positions = [], commitments = [] } = book;
    const lines = linesOf(quarterEnd, positions, commitments);
    const receipts = receiptsOf(lines, files, { positions }, TOLERANCE);
    return Object.fromEntries(
      brief(lines).map((name, index) => {
        const receipt = receipts.get(lines[index]?.key ?? '');
        return [
          name.replace(/ \d{4}-\d{2}-\d{2}$/, ''),
          receipt === undefined
            ? null
            : `${receipt.documentId ?? 'figures'}${receipt.fundOnly ? ', of the fund' : ''}`,
        ];
      }),
    );
  };

  it('takes the report of the position, or the figures on record when no paper is there', () => {
    const positions = [position('one'), position('two'), position('three')];
    expect(
      answered({ positions }, [
        file({ investmentId: 'one', documentId: null }),
        file({ investmentId: 'one', documentId: 'its report' }),
        file({ investmentId: 'two', documentId: null }),
        file({ investmentId: 'three', periodEnd: '2026-06-30' }),
        file({ investmentId: 'three', docType: STATEMENT }),
      ]),
    ).toEqual({
      [`${REPORT} one`]: 'its report',
      [`${REPORT} two`]: 'figures',
      [`${REPORT} three`]: null,
    });
  });

  it('takes a report dated a few days before the quarter end, and the first of two', () => {
    const positions = [position('one'), position('two')];
    expect(
      answered({ positions }, [
        file({ investmentId: 'one', periodEnd: '2026-09-26', documentId: 'dated early' }),
        file({ investmentId: 'one', documentId: 'sent again' }),
        file({ investmentId: 'two', periodEnd: '2026-09-15' }),
      ]),
    ).toEqual({ [`${REPORT} one`]: 'dated early', [`${REPORT} two`]: null });
  });

  it('takes the one report of a company several of our vehicles hold for each of them', () => {
    const positions = [
      position('ours', { companyId: 'one company' }),
      position('of the other vehicle', { companyId: 'one company', vehicleId: 'another' }),
      position('of another company'),
    ];
    expect(answered({ positions }, [file({ investmentId: 'ours' })])).toEqual({
      [`${REPORT} ours`]: 'a document',
      [`${REPORT} of the other vehicle`]: 'a document',
      [`${REPORT} of another company`]: null,
    });
  });

  it('takes the statement that says which commitment or position it is for', () => {
    const fund = position('p', { dealType: 'deal_type.primary_fund', vehicleId: 'our program' });
    const commitments = [
      commitment('with a position', { positionId: 'p' }),
      commitment('without one', { vehicleId: 'another' }),
      commitment('of a client', { vehicleId: 'their separate account' }),
    ];
    const book = { positions: [fund], commitments };
    expect(
      answered(book, [
        file({ docType: STATEMENT, investmentId: 'p', sponsorFundId: 'their fund' }),
        file({ docType: STATEMENT, commitmentId: 'without one', documentId: 'read already' }),
      ]),
    ).toEqual({
      [`${STATEMENT} with a position`]: 'a document',
      [`${STATEMENT} without one`]: 'read already',
      [`${STATEMENT} of a client`]: null,
    });
  });

  it('takes a paper that names only the fund for whoever has none, and says so when that is not sure', () => {
    const two = [commitment('ours'), commitment('of a client', { vehicleId: 'separate' })];
    const ofFund = file({
      docType: STATEMENT,
      sponsorFundId: 'their fund',
      documentId: 'fund paper',
    });
    expect(answered({ commitments: two.slice(0, 1) }, [ofFund])).toEqual({
      [`${STATEMENT} ours`]: 'fund paper',
    });
    expect(answered({ commitments: two }, [ofFund])).toEqual({
      [`${STATEMENT} ours`]: 'fund paper, of the fund',
      [`${STATEMENT} of a client`]: 'fund paper, of the fund',
    });
    // Once it was read we know whose it is, and it answers for nobody else.
    const read = file({ docType: STATEMENT, commitmentId: 'ours', documentId: 'fund paper' });
    expect(answered({ commitments: two }, [ofFund, read])).toEqual({
      [`${STATEMENT} ours`]: 'fund paper',
      [`${STATEMENT} of a client`]: null,
    });
    // The statement of a co-investment carries its fund's id, and is no statement of the fund.
    expect(
      answered({ commitments: two, positions: [position('a co-investment')] }, [
        { ...ofFund, investmentId: 'a co-investment' },
      ]),
    ).toMatchObject({ [`${STATEMENT} ours`]: null, [`${STATEMENT} of a client`]: null });
  });

  it('takes nothing from a paper that names no record, or that is of another kind', () => {
    expect(
      answered({ positions: [position('one')], commitments: [commitment('ours')] }, [
        file({ docType: STATEMENT }),
        file({ docType: REPORT, sponsorFundId: 'their fund' }),
        file({
          docType: 'doc_type.capital_call',
          investmentId: 'one',
          sponsorFundId: 'their fund',
        }),
      ]),
    ).toEqual({ [`${REPORT} one`]: null, [`${STATEMENT} ours`]: null });
  });

  it('takes the audited accounts of a fund, and a tax form for each vehicle in it', () => {
    const commitments = [
      commitment('ours'),
      commitment('to a second fund', { sponsorFundId: 'second' }),
      commitment('of a client, to the second', { sponsorFundId: 'second', vehicleId: 'separate' }),
    ];
    const year = { periodEnd: Q4 };
    expect(
      answered(
        { commitments },
        [
          file({ ...year, docType: AUDITED, sponsorFundId: 'their fund', documentId: 'audit' }),
          file({ ...year, docType: K1, sponsorFundId: 'their fund', documentId: 'form' }),
          file({ ...year, docType: K1, sponsorFundId: 'second', documentId: 'form 2' }),
        ],
        Q4,
      ),
    ).toMatchObject({
      [`${AUDITED} their fund for everyone`]: 'audit',
      [`${AUDITED} second for everyone`]: null,
      [`${K1} their fund for our program`]: 'form',
      [`${K1} second for our program`]: 'form 2, of the fund',
      [`${K1} second for separate`]: 'form 2, of the fund',
    });
  });
});

describe('expectedStanding: expected, received, late or missing on a day', () => {
  const due = '2026-11-14';
  it.each([
    ['2026-11-01', 'expected', -13],
    ['2026-11-14', 'expected', 0],
    ['2026-11-29', 'expected', 15],
    ['2026-11-30', 'late', 16],
    ['2027-01-28', 'late', 75],
    ['2027-01-29', 'missing', 76],
  ])('on %s it is %s', (asOf, status, ageDays) => {
    expect(expectedStanding(due, null, asOf, SETTINGS)).toEqual({ status, ageDays });
    expect(isLate(status)).toBe(status !== 'expected');
  });

  it('keeps the age it was answered with, by a paper or by figures on record', () => {
    const receipt = { documentId: 'd', receivedOn: '2026-12-01', fundOnly: false };
    expect(expectedStanding(due, receipt, '2027-06-30', SETTINGS)).toEqual({
      status: 'received',
      ageDays: 17,
    });
    const figures = { documentId: null, receivedOn: '2026-11-10', fundOnly: false };
    expect(expectedStanding(due, figures, '2027-06-30', SETTINGS)).toEqual({
      status: 'received',
      ageDays: -4,
    });
    expect(isLate('received')).toBe(false);
  });
});

describe('usualArrivals: when a manager usually sends', () => {
  const arrival = (quarterEnd: string, days: number, over: Partial<Arrival> = {}): Arrival => ({
    sponsorId: 'a manager',
    docType: STATEMENT,
    from: 'a fund',
    quarterEnd,
    receivedOn: addDays(quarterEnd, days),
    dueDays: 60,
    ...over,
  });
  const usual = (...all: Arrival[]): number | null =>
    usualArrivals(all, SETTINGS).get('a manager', STATEMENT);

  it('is the middle one of the last ones on record, and nothing with fewer than three', () => {
    expect(usual(arrival('2026-03-31', 50), arrival('2026-06-30', 58))).toBeNull();
    expect(
      usual(arrival('2026-03-31', 50), arrival('2026-06-30', 58), arrival('2025-12-31', 90)),
    ).toBe(58);
    // Of four, the later of the two in the middle: by then half of them had come.
    expect(
      usual(
        arrival('2026-03-31', 50),
        arrival('2026-06-30', 58),
        arrival('2025-12-31', 90),
        arrival('2025-09-30', 54),
      ),
    ).toBe(58);
  });

  it('forgets what came long ago', () => {
    const slowOnce = Array.from({ length: 9 }, (_, n) => arrival(`${String(2010 + n)}-03-31`, 130));
    const quickNow = Array.from({ length: 8 }, (_, n) => arrival(`${String(2019 + n)}-03-31`, 40));
    expect(usual(...slowOnce, ...quickNow)).toBe(40);
  });

  it('leaves out what was only added here years later, and a paper dated before its quarter ended', () => {
    const real = [arrival('2026-03-31', 50), arrival('2025-12-31', 62), arrival('2025-09-30', 55)];
    // 60 days and the 75 after which it is missing: 135 is the last day that says anything.
    expect(usual(...real, arrival('2024-12-31', 136), arrival('2024-09-30', 900))).toBe(55);
    expect(usual(...real, arrival('2024-12-31', 135), arrival('2024-09-30', 135))).toBe(62);
    expect(usual(...real, arrival('2024-12-31', -3))).toBe(55);
  });

  it('counts a paper sent twice once, by the day it first came', () => {
    expect(
      usual(
        arrival('2026-03-31', 50),
        arrival('2026-03-31', 80),
        arrival('2026-03-31', 81),
        arrival('2026-06-30', 58),
      ),
    ).toBeNull();
  });

  it('keeps managers and kinds of paper apart', () => {
    const all = usualArrivals(
      [
        ...['2025-09-30', '2025-12-31', '2026-03-31'].map((q) => arrival(q, 50)),
        ...['2025-09-30', '2025-12-31', '2026-03-31'].map((q) =>
          arrival(q, 30, { docType: REPORT }),
        ),
      ],
      SETTINGS,
    );
    expect(all.get('a manager', STATEMENT)).toBe(50);
    expect(all.get('a manager', REPORT)).toBe(30);
    expect(all.get('another manager', REPORT)).toBeNull();
    expect(usualDay(Q3, 50)).toBe('2026-11-19');
    expect(usualDay(Q3, null)).toBeNull();
  });
});

describe('expectedRows: the rows as every page shows them', () => {
  const named = (id: string, over: Partial<NamedPosition> = {}): NamedPosition => ({
    ...position(id),
    investmentNumber: `number of ${id}`,
    companyName: `name of ${id}`,
    vehicleName: 'Sample Beach Co-Invest I',
    sponsorFundName: 'Example Growth Partners III',
    sponsorId: 'manager one',
    sponsorName: 'Example Growth Partners',
    ...over,
  });
  const promised = (id: string, over: Partial<NamedCommitment> = {}): NamedCommitment => ({
    ...commitment(id),
    vehicleName: 'Sample Beach Program',
    sponsorFundName: 'Example Growth Partners III',
    sponsorId: 'manager one',
    sponsorName: 'Example Growth Partners',
    ...over,
  });
  const record = (over: Partial<ExpectedRecord> = {}): ExpectedRecord => ({
    positions: [],
    commitments: [],
    papers: [],
    figures: [],
    reminded: new Map(),
    ...over,
  });
  const rowsOn = (asOf: string, quarters: string[], over: Partial<ExpectedRecord>) =>
    expectedRows(record(over), { asOf, quarters }, SETTINGS, TOLERANCE);
  const rows = (made: readonly ExpectedRow[]) => made.map(({ row }) => row);

  it('names the company, the fund, our vehicle and the manager of each line', () => {
    const made = rowsOn('2027-01-05', [Q4], {
      positions: [named('p')],
      commitments: [
        promised('c', { sponsorFundId: 'fund two', sponsorFundName: 'Trial Harbor Fund II' }),
      ],
    });
    // The newest due date first; what a fund sends to all names no vehicle and no company.
    expect(
      rows(made).map(({ docType, companyName, sponsorFundName, vehicleName, dueDate }) => [
        docType,
        companyName,
        sponsorFundName,
        vehicleName,
        dueDate,
      ]),
    ).toEqual(
      expect.arrayContaining([
        [REPORT, 'name of p', null, 'Sample Beach Co-Invest I', '2027-02-14'],
        [STATEMENT, null, 'Trial Harbor Fund II', 'Sample Beach Program', '2027-04-30'],
        [AUDITED, null, 'Trial Harbor Fund II', null, '2027-04-30'],
        [K1, null, 'Trial Harbor Fund II', 'Sample Beach Program', '2027-04-30'],
      ]),
    );
    expect(made).toHaveLength(4);
    expect(made.at(-1)?.row.docType).toBe(REPORT);
    expect(rows(made).every(({ sponsorName }) => sponsorName === 'Example Growth Partners')).toBe(
      true,
    );
    expect(new Set(rows(made).map(({ id }) => id)).size).toBe(4);
  });

  it('says what came, when the manager usually sends, and who asked for it last', () => {
    const past = ['2026-03-31', '2025-12-31', '2025-09-30'];
    const paper = (periodEnd: string, receivedOn: string): OnFile => ({
      docType: REPORT,
      periodEnd,
      investmentId: 'p',
      commitmentId: null,
      sponsorFundId: null,
      documentId: `paper of ${periodEnd}`,
      receivedOn,
    });
    const source = {
      investmentId: 'p',
      commitmentId: null,
      sponsorFundId: null,
      vehicleId: null,
    };
    const made = rows(
      rowsOn('2026-12-10', ['2026-03-31', Q3], {
        positions: [named('p')],
        papers: past.map((quarter) => paper(quarter, addDays(quarter, 40))),
        reminded: new Map([
          [expectedLineKey(REPORT, source, Q3), { on: '2026-12-01', by: 'A colleague' }],
        ]),
      }),
    );
    expect(made).toMatchObject([
      {
        periodEnd: Q3,
        status: 'late',
        receivedDocumentId: null,
        receivedOn: null,
        usualOn: '2026-11-09',
        reminded: { on: '2026-12-01', by: 'A colleague' },
      },
      {
        periodEnd: '2026-03-31',
        status: 'received',
        receivedDocumentId: 'paper of 2026-03-31',
        receivedOn: '2026-05-10',
        usualOn: '2026-05-10',
        reminded: null,
      },
    ]);
  });

  it('has no row for a record the reader cannot see, and none of a paper filed for one', () => {
    const made = rowsOn('2026-12-10', [Q3], {
      positions: [named('p')],
      papers: [
        {
          docType: REPORT,
          periodEnd: Q3,
          investmentId: 'walled',
          commitmentId: null,
          sponsorFundId: null,
          documentId: 'their paper',
          receivedOn: '2026-11-01',
        },
      ],
    });
    expect(rows(made)).toMatchObject([{ investmentId: 'p', receivedDocumentId: null }]);
  });

  it('gives a position its own rows, and a fund position what its fund sends to all', () => {
    const all = rows(
      rowsOn('2027-01-05', [Q4], {
        positions: [
          named('p'),
          named('ours', { dealType: 'deal_type.primary_fund', sponsorFundId: 'their fund' }),
        ],
        commitments: [
          promised('c', { positionId: 'ours' }),
          promised('d', { sponsorFundId: 'another fund' }),
        ],
      }),
    );
    const kinds = (investmentId: string, fundId: string | null) =>
      rowsOfPosition(all, { investmentId, fundId })
        .map(({ docType }) => docType)
        .toSorted();
    expect(kinds('p', null)).toEqual([REPORT]);
    // The one paper that is about the position alone, which the monitoring board shows.
    expect([...rowByPosition(all)].map(([id, { docType }]) => [id, docType])).toEqual(
      expect.arrayContaining([
        ['p', REPORT],
        ['ours', STATEMENT],
      ]),
    );
    expect(rowByPosition(all).size).toBe(2);
    expect(kinds('ours', 'their fund')).toEqual([AUDITED, STATEMENT, K1].toSorted());
  });

  it('puts what is late under the manager to ask, the longest wait first', () => {
    const made = rows(
      rowsOn('2026-12-10', ['2026-06-30', Q3], {
        positions: [
          named('p'),
          named('q', { sponsorId: 'manager two', sponsorName: 'Trial Harbor Capital' }),
        ],
        papers: [
          {
            docType: REPORT,
            periodEnd: '2026-06-30',
            investmentId: 'p',
            commitmentId: null,
            sponsorFundId: null,
            documentId: 'came',
            receivedOn: '2026-08-01',
          },
        ],
      }),
    );
    expect(
      lateByManager(made).map(({ sponsorId, sponsorName, items }) => [
        sponsorId,
        sponsorName,
        items.map(({ periodEnd, status }) => [periodEnd, status]),
      ]),
    ).toEqual([
      [
        'manager two',
        'Trial Harbor Capital',
        [
          ['2026-06-30', 'missing'],
          [Q3, 'late'],
        ],
      ],
      ['manager one', 'Example Growth Partners', [[Q3, 'late']]],
    ]);
  });

  it('puts the papers of a manager in the order the reminder names them: by day, then by kind and by name', () => {
    const [report] = rows(
      rowsOn('2026-12-10', [Q3], { positions: [named('p')], papers: [] }),
    ).filter(({ status }) => status === 'late');
    if (report === undefined) throw new Error('no late report');
    const statement = (id: string, sponsorFundName: string, dueDate: string) => ({
      ...report,
      id,
      docType: STATEMENT,
      sponsorFundName,
      dueDate,
    });
    const late = [
      statement('a', 'Example Growth Partners III', '2026-11-29'),
      statement('b', 'Example Growth Partners II', '2026-11-29'),
      statement('c', 'Example Growth Partners IV', '2026-10-01'),
      report,
    ];
    const [manager] = lateByManager(late);
    const items = manager?.items ?? [];
    expect(items.map(({ id }) => id)).toEqual(['c', report.id, 'b', 'a']);
    const { body } = reminderText({ to: null, from: 'Alex Example', lines: late.map(paperOf) });
    expect(body.split('\n').filter((line) => line.startsWith('- '))).toEqual(
      items.map((row) => expect.stringContaining(paperWords(paperOf(row))) as string),
    );
  });
});

describe('reminderText: fixed sentences and only what is on record', () => {
  const FUND = 'Example Growth Partners III';
  const asked = {
    to: 'Robin Sample',
    from: 'Alex Example',
    lines: [
      {
        docType: STATEMENT,
        quarterEnd: Q3,
        dueDate: '2026-11-29',
        fund: FUND,
        vehicle: 'Sample Beach Program',
        company: null,
      },
      {
        docType: REPORT,
        quarterEnd: Q3,
        dueDate: '2026-11-14',
        fund: null,
        vehicle: 'Sample Beach Co-Invest I',
        company: 'Trial Cedar Holdings',
      },
      {
        docType: AUDITED,
        quarterEnd: Q4,
        dueDate: '2027-04-30',
        fund: FUND,
        vehicle: null,
        company: null,
      },
      {
        docType: K1,
        quarterEnd: Q4,
        dueDate: '2027-04-30',
        fund: FUND,
        vehicle: 'Sample Beach Program',
        company: null,
      },
    ],
  };

  it('asks for each paper by its name, its period and the day it was due', () => {
    const { subject, body } = reminderText(asked);
    expect(subject).toBe('4 documents we are waiting for');
    expect(body).toBe(
      [
        'Dear Robin Sample,',
        '',
        'We have not received these documents yet:',
        '',
        '- Quarterly report of Trial Cedar Holdings for Q3 2026, due Nov 14, 2026',
        '- Capital account statement of Sample Beach Program in Example Growth Partners III as of Sep 30, 2026, due Nov 29, 2026',
        '- Audited accounts of Example Growth Partners III for 2026, due Apr 30, 2027',
        '- Tax form (Schedule K-1) of Sample Beach Program from Example Growth Partners III for 2026, due Apr 30, 2027',
        '',
        'Please send them, or tell us when we can expect them. If you have sent them already, please send them again.',
        '',
        'Kind regards,',
        'Alex Example',
      ].join('\n'),
    );
  });

  it('is written to nobody by name when no contact is on record, and says one document as one', () => {
    const { subject, body } = reminderText({ ...asked, to: null, lines: asked.lines.slice(0, 1) });
    expect(subject).toBe(
      'Capital account statement of Sample Beach Program in Example Growth Partners III as of Sep 30, 2026',
    );
    expect(body.startsWith('Hello,\n\nWe have not received this document yet:\n')).toBe(true);
    expect(body).toContain(
      'Please send it, or tell us when we can expect it. If you have sent it already, please send it again.',
    );
  });

  it('leaves out a name that is not on record instead of making one up', () => {
    const { body } = reminderText({
      ...asked,
      lines: [
        {
          docType: STATEMENT,
          quarterEnd: Q3,
          dueDate: '2026-11-29',
          fund: null,
          vehicle: 'Sample Beach Program',
          company: null,
        },
      ],
    });
    expect(body).toContain(
      '- Capital account statement of Sample Beach Program as of Sep 30, 2026, due Nov 29, 2026\n',
    );
  });
});
