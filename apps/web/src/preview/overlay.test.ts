import { describe, expect, it } from 'vitest';
import { missingData } from '@pb/contracts';
import type {
  CapitalNoticePage,
  InvestmentPerformance,
  MissingData,
  QuarterRow,
  UnderwritingCaseVersion,
  ValuationPage,
} from '@pb/contracts';
import { caseFixture } from '../pages/deal/underwriting.fixtures.js';
import { LACKING, missingFixture } from '../test/fixtures-missing.js';
import { Recordings } from './fixtures.js';
import { recordedNoticeDetail } from './routes/register.js';
import {
  overlayCapitalNoticeDetail,
  overlayCapitalNoticePage,
  overlayDataHealth,
  overlayFlags,
  overlayInvestmentDetail,
  overlayInvestmentPerformance,
  overlayLatestQuarter,
  overlayMissing,
  overlayRecordedBody,
  overlayValuationPage,
  withPriorMark,
} from './overlay.js';
import type { VersionsOf } from './overlay.js';
import { createPreviewState } from './state.js';
import type { SimException, SimNotice, SimPromotedQuarter, SimValuation } from './state.js';
import {
  AS_OF,
  FixtureBuilder,
  IDS,
  USERS,
  buildWorld,
  investmentFixture,
  noticeFixture,
  valuationFixture,
} from './test-fixtures.js';

const open = investmentFixture(IDS.open, {
  valuations: [
    { periodEnd: '2025-03-31', version: 1, state: 'Locked', fairValue: '1000.00', method: 'm' },
  ],
});
const walled = investmentFixture(IDS.walled);
const recordedRow = valuationFixture(IDS.valuation.openPrior, open, { fairValue: '1000.00' });

const sim = (row: SimValuation['row'], extra: Partial<SimValuation> = {}): SimValuation => ({
  row,
  origin: 'recorded',
  changed: true,
  vehicleId: null,
  preparedByIds: [],
  dealTeamApprovedByIds: [],
  approvedByIds: [],
  approvals: [],
  inputs: null,
  ...extra,
});

/** The versions of a position as they stand with the given sims: its recorded one-pager list with them laid over. */
const standing =
  (sims: readonly SimValuation[]): VersionsOf =>
  (investmentId) =>
    overlayInvestmentDetail(investmentId === IDS.walled ? walled : open, sims).valuations;

const page = (items: ValuationPage['items']): ValuationPage => ({
  items,
  nextCursor: null,
  asOf: AS_OF,
  periods: ['2025-03-31'],
});

const created = valuationFixture('50000000-0000-4000-8000-000000000001', open, {
  periodEnd: '2025-06-30',
  state: 'Draft',
});
const createdWalled = valuationFixture('50000000-0000-4000-8000-000000000002', walled, {
  periodEnd: '2025-06-30',
  state: 'Draft',
});
const everyone = (): boolean => true;
const notWalled = (id: string): boolean => id !== IDS.walled;

describe('valuation list overlay', () => {
  it('returns the recorded page itself when nothing was simulated', () => {
    const p = page([recordedRow]);
    expect(overlayValuationPage(p, [], {}, everyone, standing([]))).toBe(p);
    const untouched = [sim(recordedRow, { changed: false })];
    expect(overlayValuationPage(p, untouched, {}, everyone, standing(untouched))).toBe(p);
  });

  it('replaces changed rows by id and keeps the recorded order', () => {
    const reopened = { ...recordedRow, state: 'Reopened' as const, rowVersion: 2 };
    const sims = [sim(reopened)];
    const out = overlayValuationPage(page([recordedRow]), sims, {}, everyone, standing(sims));
    expect(out.items).toEqual([reopened]);
  });

  it('adds created rows only where the credential can open the investment, and syncs the periods', () => {
    const sims = [sim(created, { origin: 'created' }), sim(createdWalled, { origin: 'created' })];
    const out = overlayValuationPage(page([recordedRow]), sims, {}, notWalled, standing(sims));
    expect(out.items.map((r) => r.id)).toEqual([created.id, recordedRow.id]);
    expect(out.periods).toEqual(['2025-06-30', '2025-03-31']);
    const member = overlayValuationPage(page([recordedRow]), sims, {}, everyone, standing(sims));
    expect(member.items).toHaveLength(3);
  });

  it('respects the filters of the recorded query', () => {
    const sims = [sim(created, { origin: 'created', vehicleId: IDS.vehicle }), sim(createdWalled)];
    const byInvestment = overlayValuationPage(
      page([]),
      sims,
      { investmentId: IDS.walled },
      everyone,
      standing(sims),
    );
    expect(byInvestment.items.map((r) => r.id)).toEqual([createdWalled.id]);
    const byState = overlayValuationPage(
      page([recordedRow]),
      sims,
      { state: 'Locked' },
      everyone,
      standing(sims),
    );
    expect(byState.items).toEqual([recordedRow]);
    const reopened = [sim({ ...recordedRow, state: 'Reopened' as const })];
    expect(
      overlayValuationPage(
        page([recordedRow]),
        reopened,
        { state: 'Locked' },
        everyone,
        standing(reopened),
      ).items,
    ).toEqual([]);
    // A vehicle filter adds a row only when its vehicle is known and matches.
    const byVehicle = overlayValuationPage(
      page([]),
      sims,
      { vehicleId: IDS.vehicle },
      everyone,
      standing(sims),
    );
    expect(byVehicle.items.map((r) => r.id)).toEqual([created.id]);
  });

  it('reads the prior Locked mark of every row of a touched position from the versions as they now stand (VAL-5)', () => {
    // The recorded board: the Q1 Locked mark of the open position and its Q2 version against
    // it, and a row of another position with its own recorded mark.
    const june = valuationFixture('50000000-0000-4000-8000-000000000003', open, {
      periodEnd: '2025-06-30',
      state: 'DealTeamApproved',
      fairValue: '1200.00',
      priorFairValue: '1000.00',
      changePct: '0.2',
    });
    const other = valuationFixture('50000000-0000-4000-8000-000000000004', walled, {
      periodEnd: '2025-06-30',
      fairValue: '700.00',
      priorFairValue: '500.00',
      changePct: '0.4',
    });
    const board = page([june, other, recordedRow]);
    const juneOf = (out: ValuationPage): ValuationPage['items'][number] | undefined =>
      out.items.find((r) => r.id === june.id);
    // Q1 is reopened this session: no Locked version stands for it, so the Q2 row has no prior
    // mark and no change, although nothing touched the Q2 row itself.
    const reopened = sim({ ...recordedRow, state: 'Reopened' as const, rowVersion: 2 });
    const draft = { ...recordedRow, id: '50000000-0000-4000-8000-000000000005', version: 2 };
    const open1 = [reopened, sim({ ...draft, state: 'Draft' as const }, { origin: 'created' })];
    const afterReopen = overlayValuationPage(board, open1, {}, everyone, standing(open1));
    expect(juneOf(afterReopen)).toEqual({ ...june, priorFairValue: null, changePct: null });
    // The corrected version of Q1 locks: the Q2 row reads the new mark and the change against it.
    const open2 = [
      reopened,
      sim({ ...draft, state: 'Locked' as const, fairValue: '960.00' }, { origin: 'created' }),
    ];
    const afterLock = overlayValuationPage(board, open2, {}, everyone, standing(open2));
    expect(juneOf(afterLock)).toEqual({ ...june, priorFairValue: '960.00', changePct: '0.25' });
    // A position nothing changed on keeps the figures as recorded, the same row object.
    for (const out of [afterReopen, afterLock])
      expect(out.items.find((r) => r.id === other.id)).toBe(other);
  });

  it('takes the latest Locked version that reports for the quarter before, and no ratio against a zero or missing mark', () => {
    const row = valuationFixture('50000000-0000-4000-8000-000000000006', open, {
      periodEnd: '2025-06-27',
      quarterEnd: '2025-06-30',
      state: 'Draft',
      fairValue: '1320.00',
    });
    const version = (
      periodEnd: string,
      n: number,
      state: string,
      fairValue: string,
    ): {
      periodEnd: string;
      version: number;
      state: string;
      fairValue: string;
      method: string;
    } => ({
      periodEnd,
      version: n,
      state,
      fairValue,
      method: 'm',
    });
    // A sponsor that closed a few days early counts for its quarter; a Reopened version does not.
    expect(
      withPriorMark(
        row,
        [
          version('2025-03-28', 1, 'Reopened', '900.00'),
          version('2025-03-28', 2, 'Locked', '1100.00'),
        ],
        7,
      ),
    ).toMatchObject({ priorFairValue: '1100.00', changePct: '0.2' });
    // The quarter before only: an older Locked mark is not carried forward (rule 10).
    expect(withPriorMark(row, [version('2024-12-31', 1, 'Locked', '800.00')], 7)).toBe(row);
    expect(withPriorMark(row, [version('2025-03-31', 1, 'Locked', '0.00')], 7)).toMatchObject({
      priorFairValue: '0.00',
      changePct: null,
    });
    const marked = { ...row, priorFairValue: '1100.00', changePct: '0.2' };
    expect(withPriorMark(marked, [], 7)).toEqual(row);
    expect(withPriorMark(marked, [version('2025-03-28', 2, 'Locked', '1100.00')], 7)).toBe(marked);
  });
});

describe('investment detail overlay', () => {
  it('lays simulated versions over the one-pager list in period and version order', () => {
    const lockedAgain = { ...recordedRow, version: 1, state: 'Reopened' as const };
    const out = overlayInvestmentDetail(open, [sim(created), sim(lockedAgain), sim(createdWalled)]);
    expect(out.valuations).toEqual([
      {
        periodEnd: '2025-03-31',
        version: 1,
        state: 'Reopened',
        fairValue: '1000.00',
        method: recordedRow.method,
      },
      {
        periodEnd: '2025-06-30',
        version: 1,
        state: 'Draft',
        fairValue: created.fairValue,
        method: created.method,
      },
    ]);
    expect(out.nav).toBe(open.nav);
    expect(overlayInvestmentDetail(open, [sim(createdWalled)])).toBe(open);
  });
});

describe('capital notice overlays', () => {
  const extracted = noticeFixture(IDS.notice.Extracted, { state: 'Extracted' });
  const reconciled = noticeFixture(IDS.notice.Reconciled);
  const reviewed: SimNotice = {
    row: { ...extracted, state: 'Reviewed', rowVersion: 2 },
    changed: true,
    flags: null,
    cashFlows: [],
    payment: null,
    fundedBy: null,
  };
  const notices: CapitalNoticePage = {
    items: [extracted, reconciled],
    nextCursor: null,
    asOf: AS_OF,
    attention: [extracted],
    toConfirm: [],
    otherAmounts: [],
    toCheck: [{ id: extracted.id, count: 2 }],
    alertDaysBeforeDue: 3,
  };

  it('replaces by id in the items and the attention list', () => {
    const none = () => ({ payments: [], otherAmounts: [] });
    const out = overlayCapitalNoticePage(notices, [reviewed], {}, none);
    expect(out.items[0]?.state).toBe('Reviewed');
    expect(out.attention[0]?.state).toBe('Reviewed');
    expect(out.items[1]).toBe(reconciled);
    // A list filtered to Extracted loses the notice once it moves on; attention keeps it.
    const onlyExtracted = { ...notices, items: [extracted] };
    const filtered = overlayCapitalNoticePage(
      onlyExtracted,
      [reviewed],
      { state: 'Extracted' },
      none,
    );
    expect(filtered.items).toEqual([]);
    expect(filtered.attention[0]?.state).toBe('Reviewed');
    // What stood out about it is not asked of the list once somebody has reviewed it.
    expect(filtered.toCheck).toEqual([]);
    expect(overlayCapitalNoticePage(notices, [{ ...reviewed, changed: false }], {}, none)).toBe(
      notices,
    );
    // A step on a notice this reader cannot open changes nothing they see.
    expect(overlayCapitalNoticePage(notices, [reviewed], {}, () => null)).toBe(notices);
  });

  it('lays the session controls over a changed detail: the state, the hold from the register, the ticket, the alerts', () => {
    const detail = recordedNoticeDetail.parse({
      ...extracted,
      cashFlows: [],
      wireChangeHold: null,
      notes: ['n'],
    });
    const state = createPreviewState();
    const ctx = {
      credential: USERS.viewer.externalId,
      recordings: new Recordings(buildWorld().fixtures),
      state,
    };
    expect(overlayCapitalNoticeDetail(detail, undefined, ctx)).toBe(detail);
    state.notices = new Map([[extracted.id, { ...reviewed, changed: false }]]);
    expect(overlayCapitalNoticeDetail(detail, state.notices.get(extracted.id), ctx)).toBe(detail);
    state.notices.set(extracted.id, reviewed);
    const out = overlayCapitalNoticeDetail(detail, reviewed, ctx);
    // The notice is on the first fund, whose fourth version is Proposed inside the hold window.
    // The viewer is outside the register: its row is withheld, and the alerts say one is on file.
    expect(out).toMatchObject({
      state: 'Reviewed',
      rowVersion: 2,
      wireChangeHold: { until: '2025-07-30', holdDays: 30 },
      ticket: null,
      activeWireInstruction: null,
      alerts: ['due_within_two_business_days'],
    });
    expect(out.notes[0]).toContain('release is held until Jul 30, 2025 (SEC-12.3)');
    expect(out.notes[1]).toBe('No cash flow has been recorded for this notice.');
    // A reader of the register gets the active version, masked.
    expect(
      overlayCapitalNoticeDetail(detail, reviewed, { ...ctx, credential: USERS.ops.externalId }),
    ).toMatchObject({ activeWireInstruction: { id: IDS.wire.Verified, active: true } });
  });
});

describe('flag overlay and the recorded-body dispatcher', () => {
  it('overrides flags by key', () => {
    const list = { flags: [{ key: 'ai.extraction', enabled: false, description: 'd' }] };
    expect(overlayFlags(list, new Map([['ai.extraction', true]])).flags[0]?.enabled).toBe(true);
    expect(overlayFlags(list, new Map([['other', true]]))).toBe(list);
  });

  it('adds the open and acknowledged simulated exceptions to the recorded Data Health count', () => {
    const health = {
      asOf: AS_OF,
      orphanInvestments: 0,
      openExceptions: 2,
      staleInvestments: 0,
      financialsDue: { quarterEnd: '2025-03-31', since: '2025-06-14', days: 75 },
      vehiclesWithOwnershipGap: [],
      latestValuationQuarter: '2025-06-30',
      lockedValuationsLatestQuarter: 1,
      activeInvestments: 1,
    };
    const exception = (id: string, state: SimException['state']): SimException => ({
      id,
      source: 'accounting_import',
      entity: 'stg.intake_row',
      entityId: 'r',
      ruleId: 'TIE-01',
      expected: null,
      actual: null,
      severity: 'exception_severity.high',
      ownerId: null,
      ownerName: null,
      state,
      externalTicket: null,
      candidates: [],
      createdAt: '2025-07-01T00:00:00.000Z',
      updatedAt: '2025-07-01T00:00:00.000Z',
      rowVersion: 1,
      context: { intakeFileId: 'f', intakeFileName: 'x.csv', rowNo: 1, investmentId: null },
    });
    expect(overlayDataHealth(health, [])).toBe(health);
    expect(
      overlayDataHealth(health, [
        exception('a', 'open'),
        exception('b', 'acknowledged'),
        exception('c', 'resolved'),
        exception('d', 'wont_fix'),
      ]).openExceptions,
    ).toBe(4);
    const recordings = new Recordings(new FixtureBuilder([USERS.viewer]).build());
    const state = createPreviewState();
    state.exceptions.set('a', exception('a', 'open'));
    const url = new URL('http://x.invalid/api/v1/data-health');
    const text = JSON.stringify(health);
    const out = JSON.parse(
      overlayRecordedBody(url, text, { credential: 'viewer.one', recordings, state }),
    ) as typeof health;
    expect(out.openExceptions).toBe(3);
  });

  it('counts the Locked valuations of the latest quarter again after a lock, the early reporter in its quarter (period_end_shift)', () => {
    const health = {
      asOf: AS_OF,
      orphanInvestments: 0,
      openExceptions: 0,
      staleInvestments: 0,
      financialsDue: { quarterEnd: '2025-03-31', since: '2025-06-14', days: 75 },
      vehiclesWithOwnershipGap: [],
      latestValuationQuarter: '2025-06-30',
      lockedValuationsLatestQuarter: 1,
      activeInvestments: 2,
    };
    // The sponsor of this position closes its books on Jun 27 and reports for the quarter to Jun 30.
    const early = valuationFixture('50000000-0000-4000-8000-000000000003', open, {
      periodEnd: '2025-06-27',
      quarterEnd: '2025-06-30',
      state: 'DealTeamApproved',
    });
    const onTheDay = valuationFixture('50000000-0000-4000-8000-000000000004', open, {
      periodEnd: '2025-06-30',
    });
    const board: ValuationPage = {
      items: [onTheDay, early, recordedRow],
      nextCursor: null,
      asOf: AS_OF,
      periods: ['2025-06-30', '2025-03-31'],
    };
    const builder = new FixtureBuilder([USERS.viewer]);
    builder.add('viewer.one', '/api/v1/valuations?limit=200', board);
    const recordings = new Recordings(builder.build());
    const state = createPreviewState();
    const url = new URL('http://x.invalid/api/v1/data-health');
    const text = JSON.stringify(health);
    const read = (): typeof health =>
      JSON.parse(
        overlayRecordedBody(url, text, { credential: 'viewer.one', recordings, state }),
      ) as typeof health;
    // Nothing moved this session: the recorded answer stands, to the letter.
    state.valuations = new Map([[early.id, sim(early, { changed: false })]]);
    expect(overlayRecordedBody(url, text, { credential: 'viewer.one', recordings, state })).toBe(
      text,
    );
    // The early reporter's version locks: it counts in the quarter to Jun 30, as on the board.
    state.valuations = new Map([[early.id, sim({ ...early, state: 'Locked' })]]);
    expect(read()).toMatchObject({
      latestValuationQuarter: '2025-06-30',
      lockedValuationsLatestQuarter: 2,
    });
    // A reopen takes a mark away again.
    state.valuations.set(onTheDay.id, sim({ ...onTheDay, state: 'Reopened' }));
    expect(read().lockedValuationsLatestQuarter).toBe(1);
    // A version on a walled position the reader cannot open is not counted for them.
    state.valuations.set(createdWalled.id, sim({ ...createdWalled, state: 'Locked' }));
    expect(read().lockedValuationsLatestQuarter).toBe(1);
    // The simulated exceptions still add to the same answer.
    expect(read().openExceptions).toBe(0);
  });

  it('takes a base case confirmed this session out of what is missing, and says when a draft waits', () => {
    const data = missingFixture(['base_case', 'value']);
    const { alder, cedar } = LACKING;
    const version = (
      investmentId: string,
      state: UnderwritingCaseVersion['state'],
    ): UnderwritingCaseVersion =>
      caseFixture({ id: `${investmentId}-${state}`, investmentId, state });
    // One position has a draft that waits and the other nothing, as recorded: to the letter.
    expect(overlayMissing(data, [version(alder, 'Draft'), version(cedar, 'Withdrawn')])).toBe(data);
    const gapOf = (answer: MissingData): (string | null)[][] =>
      answer.gaps
        .filter(({ need }) => need === 'base_case')
        .flatMap(({ items }) => items.map(({ investmentId, why }) => [investmentId, why]));
    expect(gapOf(data)).toEqual([
      [alder, 'A draft of it waits for a second person to confirm it.'],
      [cedar, null],
    ]);
    expect(
      gapOf(overlayMissing(data, [version(alder, 'Draft'), version(cedar, 'Draft')])).map(
        ([, why]) => why,
      ),
    ).toEqual([
      'A draft of it waits for a second person to confirm it.',
      'A draft of it waits for a second person to confirm it.',
    ]);

    const recordings = new Recordings(new FixtureBuilder([USERS.viewer]).build());
    const state = createPreviewState();
    const url = new URL('http://x.invalid/api/v1/data/missing');
    const text = JSON.stringify(data);
    const read = (): MissingData =>
      missingData.parse(
        JSON.parse(overlayRecordedBody(url, text, { credential: 'viewer.one', recordings, state })),
      );
    expect(read()).toEqual(data);
    const lineOf = (answer: MissingData): MissingData['lines'][number] | undefined =>
      answer.lines.find(({ need }) => need === 'base_case');
    expect(lineOf(read())).toMatchObject({ has: 10, of: 12 });
    state.underwritingCases = new Map(
      [version(alder, 'Draft'), version(cedar, 'Confirmed')].map((one) => [one.id, one]),
    );
    expect(gapOf(read()).map(([id]) => id)).toEqual([alder]);
    expect(lineOf(read())).toMatchObject({ has: 11, of: 12 });
    // The last one confirmed: the gap is gone, and what else is missing stands.
    state.underwritingCases = new Map(
      [version(alder, 'Confirmed'), version(cedar, 'Confirmed')].map((one) => [one.id, one]),
    );
    expect(read().gaps.map(({ need }) => need)).toEqual(['value']);
    expect(lineOf(read())).toMatchObject({ has: 12, of: 12 });
  });

  it('keeps the recorded count when the one recorded page cannot hold the whole latest quarter', () => {
    const health = {
      asOf: AS_OF,
      orphanInvestments: 0,
      openExceptions: 0,
      staleInvestments: 0,
      financialsDue: { quarterEnd: '2025-03-31', since: '2025-06-14', days: 75 },
      vehiclesWithOwnershipGap: [],
      latestValuationQuarter: '2025-06-30',
      lockedValuationsLatestQuarter: 40,
      activeInvestments: 40,
    };
    const row = valuationFixture('50000000-0000-4000-8000-000000000005', open, {
      periodEnd: '2025-06-27',
      quarterEnd: '2025-06-30',
    });
    const cut: ValuationPage = {
      items: [row],
      nextCursor: 'more',
      asOf: AS_OF,
      periods: ['2025-06-30'],
    };
    // More rows follow the page and none on it is older than the quarter: the count is not taken.
    expect(overlayLatestQuarter(health, cut, cut, 7)).toBe(health);
    // A row older than the quarter closes it: every version of the quarter is on the page.
    const whole: ValuationPage = { ...cut, items: [row, recordedRow] };
    expect(overlayLatestQuarter(health, whole, whole, 7)).toEqual({
      ...health,
      lockedValuationsLatestQuarter: 1,
    });
    // With nothing to tell the recorded answer from, the answer itself comes back.
    const same = { ...health, lockedValuationsLatestQuarter: 1 };
    expect(overlayLatestQuarter(same, whole, whole, 7)).toBe(same);
  });

  it('lays a promoted quarter over the recorded performance with its source and derives the ratios again', () => {
    const quarter = (periodEnd: string, revenue: string, ebitda: string): QuarterRow => ({
      periodEnd,
      isEntrySnapshot: false,
      status: 'record_status.approved',
      revenueLtm: revenue,
      ebitdaLtm: ebitda,
      ev: '500000000',
      netDebt: '100000000',
      cash: null,
      totalEquity: null,
      evToEbitda: '9.99',
      netDebtToEbitda: '9.99',
      ebitdaMargin: '9.99',
      revenueYoy: null,
      ebitdaYoy: null,
      highlights: ['As recorded.'],
      source: null,
    });
    const entry: QuarterRow = {
      ...quarter('2023-06-30', '80000000', '16000000'),
      isEntrySnapshot: true,
    };
    const perf: InvestmentPerformance = {
      investmentId: IDS.open,
      asOf: '2025-06-30',
      entry,
      quarters: [
        quarter('2024-06-30', '100000000', '20000000'),
        quarter('2025-03-31', '110000000', '22000000'),
      ],
      sinceEntry: null,
      credit: null,
      realizationOutlook: null,
      calcVersion: 'test',
    };
    const promoted = (
      periodEnd: string,
      figures: SimPromotedQuarter['figures'],
    ): SimPromotedQuarter => ({
      id: 'q-1',
      investmentId: IDS.open,
      periodEnd,
      created: false,
      figures,
      approvedById: USERS.deal.userId,
      approvedBy: USERS.deal.displayName,
      approvedAt: '2025-07-01T09:00:00.000Z',
      approvalReason: 'checked',
      highlights: ['LTM revenue rose.'],
      source: {
        documentId: IDS.states,
        runId: IDS.twoChains,
        page: 2,
        locator: 'field:revenue_ltm',
      },
      promptVersion: '1',
      modelId: 'mock',
    });
    // Nothing promoted for this investment: the answer is the very object.
    expect(
      overlayInvestmentPerformance(
        perf,
        [{ ...promoted('2025-06-30', { revenueLtm: '1' }), investmentId: IDS.walled }],
        7,
      ),
    ).toBe(perf);
    // A new quarter is added with its figures, the recorded one is replaced; both carry the source.
    const out = overlayInvestmentPerformance(
      perf,
      [
        promoted('2025-06-30', { revenueLtm: '120000000', ebitdaLtm: '30000000' }),
        { ...promoted('2025-03-31', { revenueLtm: '111000000' }), highlights: undefined },
      ],
      7,
    );
    expect(out.quarters.map((q) => q.periodEnd)).toEqual([
      '2024-06-30',
      '2025-03-31',
      '2025-06-30',
    ]);
    const added = out.quarters[2]!;
    expect(added.revenueLtm).toBe('120000000');
    expect(added.ebitdaLtm).toBe('30000000');
    expect(added.ev).toBeNull();
    expect(added.status).toBe('record_status.approved');
    expect(added.source).toEqual({
      documentId: IDS.states,
      runId: IDS.twoChains,
      page: 2,
      locator: 'field:revenue_ltm',
    });
    expect(added.highlights).toEqual(['LTM revenue rose.']);
    expect(added.ebitdaMargin).toBe('0.25');
    expect(added.evToEbitda).toBeNull();
    // Year on year against the quarter a year before, now that the promoted figures stand.
    expect(added.revenueYoy).toBe('0.2');
    expect(added.ebitdaYoy).toBe('0.5');
    const replaced = out.quarters[1]!;
    expect(replaced.revenueLtm).toBe('111000000');
    expect(replaced.ebitdaLtm).toBe('22000000');
    expect(replaced.ev).toBe('500000000');
    expect(replaced.highlights).toEqual(['As recorded.']);
    expect(replaced.evToEbitda).not.toBe('9.99');
    expect(replaced.source?.documentId).toBe(IDS.states);
    // An untouched quarter keeps the ratios the API answered.
    expect(out.quarters[0]?.evToEbitda).toBe('9.99');
    expect(out.quarters[0]?.highlights).toEqual(['As recorded.']);
    // Since entry is derived again from the latest approved quarter on or before the as-of day.
    expect(out.sinceEntry?.periodEnd).toBe('2025-06-30');
    expect(out.sinceEntry?.revenueGrowth).toBe('0.5');
    expect(out.sinceEntry?.ebitdaGrowth).toBe('0.875');
    expect(out.entry).toBe(perf.entry);
    // Through the recorded body, for the performance path only.
    const recordings = new Recordings(new FixtureBuilder([USERS.viewer]).build());
    const state = createPreviewState();
    state.promotedQuarters.set(
      `${IDS.open}|2025-06-30`,
      promoted('2025-06-30', { revenueLtm: '120000000' }),
    );
    const ctx = { credential: 'viewer.one', recordings, state };
    const text = JSON.stringify(perf);
    const url = new URL(`http://x.invalid/api/v1/investments/${IDS.open}/performance`);
    const laid = JSON.parse(overlayRecordedBody(url, text, ctx)) as InvestmentPerformance;
    expect(laid.quarters).toHaveLength(3);
    expect(laid.quarters[2]?.revenueLtm).toBe('120000000');
    expect(
      overlayRecordedBody(new URL(`http://x.invalid/api/v1/investments/${IDS.open}`), text, ctx),
    ).toBe(text);
    // Another position's recorded performance (its own id in the body) is left as recorded.
    const other = JSON.stringify({ ...perf, investmentId: IDS.walled });
    expect(
      overlayRecordedBody(
        new URL(`http://x.invalid/api/v1/investments/${IDS.walled}/performance`),
        other,
        ctx,
      ),
    ).toBe(other);
  });

  it('leaves the recorded text untouched when no overlay applies or the body is off contract', () => {
    const recordings = new Recordings(new FixtureBuilder([USERS.viewer]).build());
    const state = createPreviewState();
    const ctx = { credential: 'viewer.one', recordings, state };
    const url = new URL('http://x.invalid/api/v1/valuations?limit=200');
    expect(overlayRecordedBody(url, '{"items":[]}', ctx)).toBe('{"items":[]}');
    state.valuations = new Map([[created.id, sim(created)]]);
    expect(overlayRecordedBody(url, '{"not":"a page"}', ctx)).toBe('{"not":"a page"}');
    // The viewer has no recorded detail for the investment, so nothing is added.
    const text = JSON.stringify(page([]));
    expect(overlayRecordedBody(url, text, ctx)).toBe(text);
  });
});
