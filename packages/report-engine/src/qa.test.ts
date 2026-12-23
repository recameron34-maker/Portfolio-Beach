import { describe, expect, it } from 'vitest';
import { QA_RULES, STALE_FOOTNOTE, moversKey, qaPassed, rankMovers, runReportQa } from './qa.js';
import type { QaFinding, QaLine, QaRule, QaSnapshot } from './qa.js';

/*
 * Report QA (docs/08 section 7, fixture 25): one package snapshot per rule, passing and failing,
 * and each scenario of docs/14 the gate must catch. Every amount is worked by hand in the comment
 * beside it.
 */

const SETTINGS = { toleranceUsd: '1', moversCount: 2 };
const PERIOD = '2025-06-30';
const PRIOR = '2025-03-31';

/** 100 + 10 - 5 + 15 = 120: a line that rolls forward. */
const line = (ref: string, over: Partial<QaLine> = {}): QaLine => ({
  ref,
  enteredInPeriod: false,
  beginNav: '100',
  contributions: '10',
  distributions: '5',
  gainLoss: '15',
  endNav: '120',
  endNavPeriodEnd: PERIOD,
  endNavMarkDate: PERIOD,
  recordedQuarterStartNav: '100',
  latestFigureDate: PERIOD,
  ...over,
});

/** Three clean lines: A up 20%, B up 50%, C down 10%. Movers of two: B then A. */
const clean = (over: Partial<QaSnapshot> = {}): QaSnapshot => {
  const lines = [
    line('INV-A'),
    // 200 + 0 - 0 + 100 = 300
    line('INV-B', {
      beginNav: '200',
      contributions: '0',
      distributions: '0',
      gainLoss: '100',
      endNav: '300',
      recordedQuarterStartNav: '200',
    }),
    // 50 + 0 - 0 - 5 = 45
    line('INV-C', {
      beginNav: '50',
      contributions: '0',
      distributions: '0',
      gainLoss: '-5',
      endNav: '45',
      recordedQuarterStartNav: '50',
    }),
  ];
  return {
    periodEnd: PERIOD,
    asOf: '2025-08-09',
    status: 'final',
    basis: 'gross',
    lines,
    movers: ['INV-B', 'INV-A'],
    commentary: [{ ref: 'INV-B', moversKey: moversKey(['INV-B', 'INV-A']) }],
    footnotes: [],
    clientLines: [{ clientRef: 'CLIENT-1', ref: 'INV-A', ownershipPct: '0.25', nav: '30' }],
    priorRelease: {
      endNav: { 'INV-A': '100', 'INV-B': '200', 'INV-C': '50' },
      explanations: {},
    },
    ...over,
  };
};

const failed = (findings: readonly QaFinding[]): string[] =>
  findings.filter((f) => !f.passed).map((f) => `${f.rule} ${f.entityRef}`);
const of = (findings: readonly QaFinding[], rule: QaRule, entityRef: string): QaFinding => {
  const found = findings.find((f) => f.rule === rule && f.entityRef === entityRef);
  if (found === undefined) throw new Error(`no finding ${rule} ${entityRef}`);
  return found;
};
const withLine = (
  ref: string,
  over: Partial<QaLine>,
  rest: Partial<QaSnapshot> = {},
): QaSnapshot => {
  const base = clean(rest);
  return { ...base, lines: base.lines.map((l) => (l.ref === ref ? { ...l, ...over } : l)) };
};

describe('report QA: the release gate', () => {
  it('passes a clean package, with a finding for every rule', () => {
    const findings = runReportQa(clean(), SETTINGS);
    expect(failed(findings)).toEqual([]);
    expect(qaPassed(findings)).toBe(true);
    expect(new Set(findings.map((f) => f.rule))).toEqual(new Set(QA_RULES));
    // Every finding says something a person can read.
    for (const f of findings) expect(f.detail.length).toBeGreaterThan(10);
  });

  it('QA-RDY-01: a position with no end NAV is not ready', () => {
    const findings = runReportQa(
      withLine('INV-A', { endNav: null, endNavPeriodEnd: null, endNavMarkDate: null }),
      SETTINGS,
    );
    expect(of(findings, 'QA-RDY-01', 'INV-A')).toMatchObject({ passed: false, actual: null });
    expect(of(findings, 'QA-RDY-01', 'INV-B').passed).toBe(true);
    expect(qaPassed(findings)).toBe(false);
  });

  it('QA-STALE-01 (period_end_shift): a mark is judged by the quarter it reports for, not by the day the sponsor closed its books', () => {
    // Dated three days before the quarter end and reporting for it: the mark of the period.
    const early = { endNavPeriodEnd: PERIOD, endNavMarkDate: '2025-06-27' };
    const current = runReportQa(withLine('INV-C', early), SETTINGS);
    expect(of(current, 'QA-STALE-01', 'INV-C')).toMatchObject({
      passed: true,
      expected: PERIOD,
      actual: PERIOD,
      detail: 'The mark is for the period of the package.',
    });
    // So the package may be final, with no footnote.
    expect(failed(current)).toEqual([]);
    // The quarter before's mark, closed three days early, is stale whatever its date.
    const stale = { endNavPeriodEnd: PRIOR, endNavMarkDate: '2025-03-28' };
    const older = runReportQa(withLine('INV-C', stale), SETTINGS);
    expect(failed(older)).toEqual(['QA-STALE-01 INV-C', 'QA-LBL-01 status']);
  });

  it('QA-STALE-01 (stale_valuation): an older mark needs its footnote, and the package cannot be final', () => {
    const stale = { endNavPeriodEnd: PRIOR, endNavMarkDate: PRIOR };
    const bare = runReportQa(withLine('INV-C', stale, { status: 'preliminary' }), SETTINGS);
    expect(of(bare, 'QA-STALE-01', 'INV-C')).toMatchObject({
      passed: false,
      expected: PERIOD,
      actual: PRIOR,
    });
    const noted = runReportQa(
      withLine('INV-C', stale, {
        status: 'preliminary',
        footnotes: [{ ref: 'INV-C', code: STALE_FOOTNOTE }],
      }),
      SETTINGS,
    );
    expect(of(noted, 'QA-STALE-01', 'INV-C').passed).toBe(true);
    expect(failed(noted)).toEqual([]);
    // A footnote does not make a stale package final.
    const final = runReportQa(
      withLine('INV-C', stale, { footnotes: [{ ref: 'INV-C', code: STALE_FOOTNOTE }] }),
      SETTINGS,
    );
    expect(failed(final)).toEqual(['QA-LBL-01 status']);
    // A footnote on a line whose mark is current is not asked for, and does no harm.
    expect(
      failed(runReportQa(clean({ footnotes: [{ ref: 'INV-A', code: STALE_FOOTNOTE }] }), SETTINGS)),
    ).toEqual([]);
  });

  it('QA-ASOF-01 (forward_entry_snapshot): nothing in the package is dated after its as-of date', () => {
    const findings = runReportQa(withLine('INV-B', { latestFigureDate: '2025-09-15' }), SETTINGS);
    expect(of(findings, 'QA-ASOF-01', 'INV-B')).toMatchObject({
      passed: false,
      expected: '2025-08-09',
      actual: '2025-09-15',
    });
    expect(failed(findings)).toEqual(['QA-ASOF-01 INV-B']);
    // The as-of date itself is in; a period that ends after the as-of date is not.
    expect(
      failed(runReportQa(withLine('INV-B', { latestFigureDate: '2025-08-09' }), SETTINGS)),
    ).toEqual([]);
    const early = runReportQa(clean({ asOf: '2025-06-29' }), SETTINGS);
    expect(of(early, 'QA-ASOF-01', 'package').passed).toBe(false);
    expect(
      of(
        runReportQa(withLine('INV-A', { latestFigureDate: null }), SETTINGS),
        'QA-ASOF-01',
        'INV-A',
      ).passed,
    ).toBe(false);
  });

  it('QA-QTD-01 (qtd_ytd_basis): a quarter table starts from the end of the prior quarter', () => {
    // The table was started from the year: 80 at Dec 31 where the quarter began at 100.
    // 80 + 10 - 5 + 35 = 120 rolls forward, so only the basis rule sees it.
    const findings = runReportQa(
      withLine(
        'INV-A',
        { beginNav: '80', gainLoss: '35' },
        {
          priorRelease: {
            endNav: { 'INV-A': '80', 'INV-B': '200', 'INV-C': '50' },
            explanations: {},
          },
          movers: ['INV-A', 'INV-B'],
          commentary: [],
        },
      ),
      SETTINGS,
    );
    expect(of(findings, 'QA-QTD-01', 'INV-A')).toMatchObject({
      passed: false,
      expected: '100',
      actual: '80',
    });
    expect(of(findings, 'QA-RF-01', 'INV-A').passed).toBe(true);
    expect(failed(findings)).toEqual(['QA-QTD-01 INV-A']);
    // Inside the tolerance is the same figure.
    expect(
      failed(runReportQa(withLine('INV-A', { beginNav: '100.99', gainLoss: '14.01' }), SETTINGS)),
    ).toEqual([]);
  });

  it('QA-QTD-01 and QA-RF-01 (roll_forward_break): no starting NAV on record', () => {
    const findings = runReportQa(
      withLine('INV-A', { beginNav: null, recordedQuarterStartNav: null, gainLoss: null }),
      SETTINGS,
    );
    expect(of(findings, 'QA-QTD-01', 'INV-A')).toMatchObject({ passed: false, expected: null });
    // It says what to add: a mark, or the day of an entry in the quarter that nobody gave.
    expect(of(findings, 'QA-QTD-01', 'INV-A').detail).toBe(
      'There is no Locked mark at the end of the prior quarter to start the quarter from. ' +
        'Add it, or the entry date if the position was entered in the quarter, and generate the package again.',
    );
    expect(of(findings, 'QA-RF-01', 'INV-A').passed).toBe(false);
    expect(of(findings, 'QA-RF-01', 'INV-A').detail).toContain('begin NAV');
    expect(qaPassed(findings)).toBe(false);
  });

  it('QA-RF-01: payments that are not on record stop the package, and it says what to add', () => {
    const open = (over: Partial<QaLine>): string[] => {
      const findings = runReportQa(withLine('INV-A', { ...over, gainLoss: null }), SETTINGS);
      expect(failed(findings)).toEqual(['QA-RF-01 INV-A', 'QA-SIGN-01 INV-A']);
      return ['QA-RF-01', 'QA-SIGN-01'].map((r) => of(findings, r as QaRule, 'INV-A').detail);
    };
    const add =
      'Add the payments, or a statement with the totals at the start and at the end of the quarter';
    expect(open({ contributions: null, distributions: null })).toEqual([
      `The roll-forward cannot be checked. What was paid in and received over the quarter is not on record. ${add}, and generate the package again.`,
      'The sign cannot be checked. What was paid in and received over the quarter is not on record.',
    ]);
    expect(open({ contributions: null })[0]).toContain(
      `What was paid in over the quarter is not on record. ${add}, and`,
    );
    // Nothing on record of what a sale brought: its value says what is still owed.
    expect(open({ distributions: null })[0]).toContain(
      `What was received over the quarter is not on record. ${add}. For a sale that is not paid yet, add a value for what is still owed, or zero when nothing is. Then generate the package again.`,
    );
    // With no begin NAV either, that is said by the rule on it, and this one still says the payments.
    const both = runReportQa(
      withLine('INV-A', { beginNav: null, contributions: null, gainLoss: null }),
      SETTINGS,
    );
    expect(of(both, 'QA-RF-01', 'INV-A').detail).toContain('What was paid in over the quarter');
  });

  it('QA-RF-01: the roll-forward holds within the tolerance and not beyond it', () => {
    // 100 + 10 - 5 + 15 = 120; 121 is one dollar out, 121.01 is more.
    expect(
      failed(runReportQa(withLine('INV-A', { endNav: '121' }, { clientLines: [] }), SETTINGS)),
    ).toEqual([]);
    const out = runReportQa(withLine('INV-A', { endNav: '121.01' }, { clientLines: [] }), SETTINGS);
    expect(of(out, 'QA-RF-01', 'INV-A')).toMatchObject({
      passed: false,
      expected: '120',
      actual: '121.01',
    });
  });

  it('a position entered in the quarter rolls forward from zero and is passed over by the basis and tie-out rules', () => {
    // 0 + 40 - 0 + 2 = 42
    const entered = line('INV-N', {
      enteredInPeriod: true,
      beginNav: null,
      recordedQuarterStartNav: null,
      contributions: '40',
      distributions: '0',
      gainLoss: '2',
      endNav: '42',
    });
    const base = clean();
    const findings = runReportQa({ ...base, lines: [...base.lines, entered] }, SETTINGS);
    expect(failed(findings)).toEqual([]);
    expect(of(findings, 'QA-RF-01', 'INV-N').passed).toBe(true);
    // It is not a mover: there is no prior value to measure a change from.
    expect(rankMovers([...base.lines, entered], 5)).toEqual(['INV-B', 'INV-A', 'INV-C']);
    // A begin NAV on a line that was entered in the quarter is a mistake.
    const wrong = runReportQa(
      { ...base, lines: [...base.lines, { ...entered, beginNav: '10' }] },
      SETTINGS,
    );
    expect(of(wrong, 'QA-QTD-01', 'INV-N').passed).toBe(false);
  });

  it('QA-SIGN-01 (sign_flip): a gain shown as a loss', () => {
    // The figures imply +15; the draft says -15.
    const findings = runReportQa(withLine('INV-A', { gainLoss: '-15' }), SETTINGS);
    expect(of(findings, 'QA-SIGN-01', 'INV-A')).toMatchObject({
      passed: false,
      expected: '15',
      actual: '-15',
    });
    // The arithmetic breaks too, and both are reported.
    expect(failed(findings)).toEqual(['QA-RF-01 INV-A', 'QA-SIGN-01 INV-A']);
    // A flat quarter has no sign to get wrong: 100 + 10 - 5 + 0.5 against an end of 105.
    expect(
      of(
        runReportQa(withLine('INV-A', { gainLoss: '-0.5', endNav: '105' }), SETTINGS),
        'QA-SIGN-01',
        'INV-A',
      ).passed,
    ).toBe(true);
    // A negative flow total is a sign error of its own.
    expect(
      of(runReportQa(withLine('INV-A', { distributions: '-5' }), SETTINGS), 'QA-SIGN-01', 'INV-A')
        .passed,
    ).toBe(false);
  });

  it('QA-TIE-01 (restatement): the begin NAV ties to the last released package, or says why not', () => {
    // The sponsor restated the prior quarter from 100 to 97 after the last package went out.
    const restated = { beginNav: '97', recordedQuarterStartNav: '97', gainLoss: '18' };
    const silent = runReportQa(
      withLine('INV-A', restated, { movers: ['INV-B', 'INV-A'] }),
      SETTINGS,
    );
    expect(of(silent, 'QA-TIE-01', 'INV-A')).toMatchObject({
      passed: false,
      expected: '100',
      actual: '97',
    });
    expect(failed(silent)).toEqual(['QA-TIE-01 INV-A']);
    const explained = runReportQa(
      withLine('INV-A', restated, {
        priorRelease: {
          endNav: { 'INV-A': '100', 'INV-B': '200', 'INV-C': '50' },
          explanations: { 'INV-A': 'Sponsor restated the March mark.' },
        },
      }),
      SETTINGS,
    );
    expect(of(explained, 'QA-TIE-01', 'INV-A').passed).toBe(true);
    expect(of(explained, 'QA-TIE-01', 'INV-A').detail).toContain('explanation');
    // A blank explanation is none.
    const blank = runReportQa(
      withLine('INV-A', restated, {
        priorRelease: {
          endNav: { 'INV-A': '100', 'INV-B': '200', 'INV-C': '50' },
          explanations: { 'INV-A': '  ' },
        },
      }),
      SETTINGS,
    );
    expect(of(blank, 'QA-TIE-01', 'INV-A').passed).toBe(false);
    // The first package has nothing to tie to; a held position the last package did not carry does.
    const first = runReportQa(clean({ priorRelease: null }), SETTINGS);
    expect(of(first, 'QA-TIE-01', 'package').passed).toBe(true);
    const withoutC = { endNav: { 'INV-A': '100', 'INV-B': '200' }, explanations: {} };
    const absent = runReportQa(clean({ priorRelease: withoutC }), SETTINGS);
    expect(failed(absent)).toEqual(['QA-TIE-01 INV-C']);
    // A line that starts from nothing ties to a package without it: 0 + 0 - 1.5 + 1.5 = 0, money
    // held back after a sale that nobody had valued.
    const late = runReportQa(
      withLine(
        'INV-C',
        {
          beginNav: '0',
          recordedQuarterStartNav: '0',
          distributions: '1.5',
          gainLoss: '1.5',
          endNav: '0',
          endNavMarkDate: null,
        },
        { priorRelease: withoutC },
      ),
      SETTINGS,
    );
    expect(failed(late)).toEqual([]);
    expect(of(late, 'QA-TIE-01', 'INV-C').detail).toContain('starts from nothing');
  });

  it('QA-MOV-01: the movers are the movers of the figures as they now stand', () => {
    expect(rankMovers(clean().lines, 2)).toEqual(['INV-B', 'INV-A']);
    expect(rankMovers(clean().lines, 3)).toEqual(['INV-B', 'INV-A', 'INV-C']);
    // A tie on size is broken by position number.
    const tied = [line('INV-Z'), line('INV-Y')];
    expect(rankMovers(tied, 1)).toEqual(['INV-Y']);
    // A line with no value to compare, or a zero start, is not a mover.
    expect(
      rankMovers([line('INV-A', { endNav: null }), line('INV-B', { beginNav: '0' })], 2),
    ).toEqual([]);

    const stale = runReportQa(clean({ movers: ['INV-A', 'INV-B'] }), SETTINGS);
    expect(of(stale, 'QA-MOV-01', 'package')).toMatchObject({
      passed: false,
      expected: 'INV-B, INV-A',
      actual: 'INV-A, INV-B',
    });
    // A correction moved C from down 10% to down 60%: the list changes, and the blurb written
    // against the old list is flagged even after the list itself is put right.
    const corrected = withLine(
      'INV-C',
      { gainLoss: '-30', endNav: '20' },
      { movers: ['INV-C', 'INV-B'] },
    );
    const findings = runReportQa(corrected, SETTINGS);
    expect(of(findings, 'QA-MOV-01', 'package').passed).toBe(true);
    expect(of(findings, 'QA-MOV-01', 'INV-B')).toMatchObject({ passed: false });
    expect(of(findings, 'QA-MOV-01', 'INV-B').detail).toContain('superseded');
    expect(failed(findings)).toEqual(['QA-MOV-01 INV-B']);
  });

  it('QA-LBL-01: the package says preliminary or final, and gross or net', () => {
    const findings = runReportQa(clean({ status: null, basis: null }), SETTINGS);
    expect(failed(findings)).toEqual(['QA-LBL-01 status', 'QA-LBL-01 basis']);
    expect(failed(runReportQa(clean({ status: 'preliminary', basis: 'net' }), SETTINGS))).toEqual(
      [],
    );
  });

  it('QA-CLI-01 (two_clients_one_fund): a client line is its share of the position', () => {
    // Two clients hold the same position: 25% and 40% of 120 are 30 and 48.
    const two = clean({
      clientLines: [
        { clientRef: 'CLIENT-1', ref: 'INV-A', ownershipPct: '0.25', nav: '30' },
        { clientRef: 'CLIENT-2', ref: 'INV-A', ownershipPct: '0.4', nav: '48' },
      ],
    });
    expect(failed(runReportQa(two, SETTINGS))).toEqual([]);
    // The second client was given the first one's figure.
    const swapped = runReportQa(
      { ...two, clientLines: [two.clientLines[0]!, { ...two.clientLines[1]!, nav: '30' }] },
      SETTINGS,
    );
    expect(of(swapped, 'QA-CLI-01', 'CLIENT-2:INV-A')).toMatchObject({
      passed: false,
      expected: '48',
      actual: '30',
    });
    const orphan = runReportQa(
      clean({
        clientLines: [{ clientRef: 'CLIENT-1', ref: 'INV-X', ownershipPct: '0.5', nav: '1' }],
      }),
      SETTINGS,
    );
    expect(of(orphan, 'QA-CLI-01', 'CLIENT-1:INV-X').passed).toBe(false);
  });

  it('never throws on a figure it cannot read as a number: the rule fails and says so', () => {
    const findings = runReportQa(withLine('INV-A', { endNav: 'n/a' }), SETTINGS);
    expect(of(findings, 'QA-RF-01', 'INV-A').passed).toBe(false);
    expect(of(findings, 'QA-RF-01', 'INV-A').detail).toContain('not a number');
  });
});

describe('report QA: the overrides of a package (QA-OVR-01, decision 0031 D23)', () => {
  /** What the summary deck of version 2 marks: the realization of a line, from its closed list. */
  const MARKS = { realization: ['none', 'partial', 'full'] };
  const shown = (ref: string, value: 'none' | 'partial' | 'full'): QaSnapshot =>
    withLine(ref, { realization: { value, source: 'override' } });

  it('with no override in force, the package passes it once', () => {
    const findings = runReportQa(clean(), SETTINGS);
    expect(findings.filter((f) => f.rule === 'QA-OVR-01')).toEqual([
      {
        rule: 'QA-OVR-01',
        entityRef: 'package',
        expected: null,
        actual: null,
        passed: true,
        detail: 'No override is in force on the package.',
      },
    ]);
    const none = runReportQa(clean(), SETTINGS, { live: [], marks: MARKS, companies: {} });
    expect(none.filter((f) => f.rule === 'QA-OVR-01')).toHaveLength(1);
  });

  it('an override its line shows passes, saying the value it shows', () => {
    const live = [{ elementId: 'realization:INV-B', value: 'partial' }];
    const findings = runReportQa(shown('INV-B', 'partial'), SETTINGS, {
      live,
      marks: MARKS,
      companies: {},
    });
    expect(of(findings, 'QA-OVR-01', 'INV-B')).toMatchObject({
      passed: true,
      expected: 'partial',
      actual: 'partial',
      detail: 'The realization of the position shows its override.',
    });
    expect(findings.filter((f) => f.rule === 'QA-OVR-01')).toHaveLength(1);
    expect(failed(findings)).toEqual([]);
  });

  it('an override of a position this generation does not hold fails, naming the position by its number and its company', () => {
    const live = [{ elementId: 'realization:INV-0105', value: 'full' }];
    const findings = runReportQa(clean(), SETTINGS, {
      live,
      marks: MARKS,
      companies: { 'INV-0105': 'Marlow Street Foods' },
    });
    expect(of(findings, 'QA-OVR-01', 'INV-0105')).toMatchObject({
      passed: false,
      expected: 'full',
      actual: null,
      detail:
        'The realization of INV-0105 Marlow Street Foods is overridden, and this generation does not hold the position: withdraw the override or bring the position back.',
    });
    expect(failed(findings)).toEqual(['QA-OVR-01 INV-0105']);
    // With no company on record for it, the number alone names it: no name is made up.
    const unnamed = runReportQa(clean(), SETTINGS, { live, marks: MARKS, companies: {} });
    expect(of(unnamed, 'QA-OVR-01', 'INV-0105').detail).toBe(
      'The realization of INV-0105 is overridden, and this generation does not hold the position: withdraw the override or bring the position back.',
    );
  });

  it('an override the files of the package do not take fails: a kind none marks, or a value outside its list', () => {
    const narrow = { realization: ['none', 'full'] };
    const value = runReportQa(shown('INV-A', 'partial'), SETTINGS, {
      live: [{ elementId: 'realization:INV-A', value: 'partial' }],
      marks: narrow,
      companies: {},
    });
    expect(of(value, 'QA-OVR-01', 'INV-A')).toMatchObject({
      passed: false,
      expected: 'partial',
      actual: 'partial',
      detail: 'The files of the package do not take this override: withdraw it.',
    });
    const kind = runReportQa(clean(), SETTINGS, {
      live: [{ elementId: 'realization:INV-A', value: 'full' }],
      marks: {},
      companies: {},
    });
    expect(of(kind, 'QA-OVR-01', 'INV-A').passed).toBe(false);
  });

  it('a line that does not show the override in force fails, and says what it shows', () => {
    const live = [{ elementId: 'realization:INV-C', value: 'full' }];
    const record = withLine('INV-C', { realization: { value: 'none', source: 'record' } });
    const findings = runReportQa(record, SETTINGS, { live, marks: MARKS, companies: {} });
    expect(of(findings, 'QA-OVR-01', 'INV-C')).toMatchObject({
      passed: false,
      expected: 'full',
      actual: 'none',
      detail:
        'The realization of the position does not show its override: generate the package again.',
    });
  });
});
