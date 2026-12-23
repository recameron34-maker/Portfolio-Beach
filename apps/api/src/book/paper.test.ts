import { describe, expect, it } from 'vitest';
import type { BookValues } from '@pb/contracts';
import type { Commitment, DraftRow, Entity, Holder, Party, PartyKind, Position } from './model.js';
import { NAME_AT_HEAD } from '@pb/statements';
import type { BookSheet } from '@pb/contracts';
import { filingOf, notKept, pageOf, withKnownNames } from './paper.js';

const party = (kind: PartyKind, name: string, sponsor: Party | null = null): Party => ({
  kind,
  id: name,
  name,
  sponsor,
  onRecord: true,
  standsForFund: false,
  facts: {},
  said: new Map(),
});
const SPONSOR = party('sponsor', 'Placeholder Capital');
const FUND = party('fund', 'Placeholder Fund II', SPONSOR);
const OTHER_FUND = party('fund', 'Placeholder Fund III', SPONSOR);
const COMPANY = party('company', 'Trial Fern Logistics');
const OTHER = party('company', 'Trial Birch Clinics');
const VEHICLE = party('vehicle', 'Sample Beach Co-Invest I');

const position = (number: string, company = COMPANY, over: Partial<Position> = {}): Position => ({
  kind: 'investment',
  id: number,
  number,
  vehicle: VEHICLE,
  company,
  fund: FUND,
  sponsor: SPONSOR,
  commitment: null,
  onRecord: true,
  facts: {},
  said: new Map(),
  ...over,
});
const commitment = (fund: Party, client: Party | null = null): Commitment => ({
  kind: 'commitment',
  id: `commitment to ${fund.name}`,
  vehicle: VEHICLE,
  fund,
  client,
  position: client === null ? position(`position in ${fund.name}`) : null,
  onRecord: true,
  facts: {},
  said: new Map(),
});
const row = (
  kind: DraftRow['kind'],
  values: BookValues,
  holders: Holder[],
  subject: Entity | null = null,
): Pick<DraftRow, 'kind' | 'values' | 'holders' | 'subject'> => ({
  kind,
  values,
  holders,
  subject,
});

type Walls = Parameters<typeof filingOf>[1];
const NONE: Walls = new Map();
const walls = (...records: (Position | Party)[]): Walls =>
  new Map(records.map((r) => [r.id, r.kind === 'investment' ? r : null]));
const there = (record: Entity): boolean => record.onRecord;
const statement = (holder: Holder, asOf = '2025-03-31') => row('statement', { asOf }, [holder]);

describe('what a paper is filed as', () => {
  it('goes by the first of its rows, with the period they share', () => {
    const call = row('notice', { noticeType: 'notice_type.capital_call' }, []);
    const paid = row('notice', { noticeType: 'notice_type.distribution' }, []);
    const fees = row('notice', { noticeType: 'notice_type.fee_notice' }, []);
    const equalized = row('notice', { noticeType: 'notice_type.equalization' }, []);
    const quarter = row('quarter', { periodEnd: '2025-03-31' }, []);
    const typed = (rows: Parameters<typeof filingOf>[0]) => {
      const filing = filingOf(rows, NONE, there);
      return [filing?.docType, filing?.periodEnd];
    };
    expect(typed([call])).toEqual(['doc_type.capital_call', null]);
    expect(typed([fees])).toEqual(['doc_type.capital_call', null]);
    expect(typed([paid])).toEqual(['doc_type.distribution_notice', null]);
    expect(typed([equalized])).toEqual(['doc_type.distribution_notice', null]);
    expect(typed([quarter])).toEqual(['doc_type.quarterly_financials', '2025-03-31']);
    expect(typed([quarter, statement(position('SB-001'))])).toEqual([
      'doc_type.quarterly_financials',
      '2025-03-31',
    ]);
    expect(typed([quarter, statement(position('SB-001'), '2024-12-31')])).toEqual([
      'doc_type.quarterly_financials',
      null,
    ]);
    expect(filingOf([], NONE, there)).toBeNull();
  });
});

describe('where a paper belongs', () => {
  const linksOf = (rows: Parameters<typeof filingOf>[0], walls = NONE) =>
    filingOf(rows, walls, there)?.links ?? null;
  // Its rows are about what is on record: a deal's own papers are filed by hand (D24).
  const NOWHERE = { investmentId: null, sponsorFundId: null, sponsorId: null, opportunityId: null };

  it('is the position its rows are about, with its fund and its sponsor', () => {
    expect(linksOf([statement(position('SB-001'))])).toEqual({
      ...NOWHERE,
      investmentId: 'SB-001',
      sponsorFundId: FUND.id,
      sponsorId: SPONSOR.id,
    });
  });

  it('is the fund alone for our account in a fund, which no position stands for', () => {
    expect(linksOf([statement(commitment(FUND))])).toEqual({
      ...NOWHERE,
      sponsorFundId: FUND.id,
      sponsorId: SPONSOR.id,
    });
    const holding: Entity = {
      kind: 'fund_holding',
      id: 'line 1',
      fund: FUND,
      company: COMPANY,
      dated: [],
      onRecord: false,
      facts: {},
      said: new Map(),
    };
    expect(linksOf([row('fund_holding', {}, [], holding)])).toMatchObject({
      sponsorFundId: FUND.id,
    });
  });

  it('is the first of the positions in one company, by number', () => {
    const report = row('quarter', { periodEnd: '2025-03-31' }, [
      position('SB-004'),
      position('SB-003'),
    ]);
    expect(linksOf([report])).toMatchObject({ investmentId: 'SB-003' });
  });

  it('is nowhere in particular for papers about different things', () => {
    expect(linksOf([statement(position('SB-001')), statement(position('SB-005', OTHER))])).toEqual(
      NOWHERE,
    );
    expect(linksOf([statement(commitment(FUND)), statement(commitment(OTHER_FUND))])).toEqual(
      NOWHERE,
    );
    expect(linksOf([statement(commitment(FUND)), statement(position('SB-001'))])).toEqual(NOWHERE);
    expect(linksOf([row('statement', { asOf: '2025-03-31' }, [])])).toEqual(NOWHERE);
  });

  it('names no record that is not there yet', () => {
    const unnamed = party('sponsor', 'Not on record');
    const fund = { ...FUND, onRecord: false, sponsor: { ...unnamed, onRecord: false } };
    expect(linksOf([statement(position('SB-001', COMPANY, { onRecord: false }))])).toEqual(NOWHERE);
    expect(linksOf([statement(commitment(fund))])).toEqual(NOWHERE);
    expect(linksOf([statement(position('SB-001', COMPANY, { fund, sponsor: null }))])).toEqual({
      ...NOWHERE,
      investmentId: 'SB-001',
    });
  });

  it('is behind the one wall its rows stand behind, also for a fund', () => {
    const walled = position('SB-001');
    expect(
      linksOf([statement(walled), statement(position('SB-005', OTHER))], walls(walled)),
    ).toMatchObject({ investmentId: 'SB-001' });
    const inFund = commitment(FUND);
    const carries = inFund.position ?? position('SB-009');
    expect(linksOf([statement(inFund)], walls(carries))).toMatchObject({
      investmentId: carries.id,
      sponsorFundId: FUND.id,
    });
    // Whoever is outside the wall adds a row that says nothing of what it is about.
    expect(linksOf([row('quarter', { periodEnd: '2025-03-31' }, [])], walls(walled))).toMatchObject(
      { investmentId: 'SB-001' },
    );
  });

  it('is not in the hub when one link cannot hold every wall', () => {
    const [a, b] = [position('SB-001'), position('SB-005', OTHER)];
    expect(linksOf([statement(a), statement(b)], walls(a, b))).toBeNull();
    expect(linksOf([statement(a)], walls(SPONSOR))).toBeNull();
    expect(linksOf([statement(a)], walls(a, SPONSOR))).toBeNull();
  });

  it('is not in the hub for a client\u2019s own account', () => {
    const client = party('client', 'Example Pension Plan');
    expect(linksOf([statement(commitment(FUND, client))])).toBeNull();
  });

  it('is said when it is nowhere, unless saying so tells of a wall', () => {
    const rows = [statement(position('SB-001'))];
    expect(notKept(rows, NONE).map((said) => said.code)).toEqual(['paper_not_kept']);
    expect(notKept(rows, walls(SPONSOR))).toEqual([]);
    expect(notKept([], NONE)).toEqual([]);
  });
});

describe('the page a row stands on', () => {
  it('is the page of its figures, not of its names and dates', () => {
    expect(
      pageOf('quarter', {
        company: 'page 1',
        periodEnd: 'page 1',
        sponsor: 'page 1',
        revenueLtm: 'page 3',
        ebitdaLtm: 'page 3',
        netDebt: 'page 4',
      }),
    ).toBe(3);
  });

  it('is the first of two that hold as many', () => {
    expect(pageOf('statement', { value: 'page 12', committed: 'page 2' })).toBe(2);
  });

  it('is the line of the list for a company a report only names, not the first page of the report', () => {
    expect(pageOf('fund_holding', { fund: 'page 1', company: 'page 7' })).toBe(7);
  });

  it('is none for a row of a workbook', () => {
    expect(pageOf('statement', { value: 'F12', committed: 'G12' })).toBeNull();
    expect(pageOf('statement', {})).toBeNull();
  });
});

describe('a name that only stands at the head of a paper', () => {
  const at = (field: string, code = NAME_AT_HEAD) => ({
    code,
    severity: 'warning' as const,
    message: `${field}: whose name it is`,
    field,
    cell: 'page 1',
  });
  const sheet: BookSheet = {
    name: 'Fund II Q2',
    use: true,
    kind: 'fund_holding',
    confidence: 'sure',
    headerRow: null,
    scale: '1',
    columns: [],
    fixed: [],
    needs: [],
    skipped: [],
    totals: [],
    findings: [at('fund'), at('sponsor'), at('fund', 'unsure')],
    rowCount: 2,
  };
  const naming = (fund: Party, on = sheet.name) => ({
    sheet: on,
    named: new Map([['fund', fund]]),
  });
  const left = (rows: Parameters<typeof withKnownNames>[1]) =>
    withKnownNames([sheet], rows).flatMap(({ findings }) =>
      findings.map(({ field, code }) => [field, code]),
    );

  it('is said of the sheet until every row of it is linked to one on record', () => {
    expect(left([naming(FUND), naming(FUND)])).toEqual([
      ['sponsor', NAME_AT_HEAD],
      ['fund', 'unsure'],
    ]);
    const all = sheet.findings.map(({ field, code }) => [field, code]);
    expect(left([naming(FUND), naming({ ...OTHER_FUND, onRecord: false })])).toEqual(all);
    expect(left([naming(FUND, 'Another paper')])).toEqual(all);
    expect(left([])).toEqual(all);
  });
});
