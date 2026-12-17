import { describe, expect, it } from 'vitest';
import { packageTotals, sinceInception } from '@pb/calc';
import { buildPackageContent } from './content.js';
import type { ContentSettings, PackageContent } from './content.js';
import { runReportQa } from './qa.js';
import type { PositionSource, SnapshotSource } from './snapshot.js';
import { checkTotals } from './totals.js';

/*
 * The totals and since-inception figures in a package's content, and the rule that reads them
 * (docs/08 section 17 and section 7's QA-TOT-01, decision 0031 S17). Every amount is worked by
 * hand in the comment beside it. Fictional names.
 */

const PERIOD = '2025-06-30';
const START = '2025-03-31';
const SETTINGS: ContentSettings = {
  notes: (code) => ({ code, version: 1, text: `The note ${code}.` }),
  files: [],
  statistics: () => ({ statistics: [], refused: [] }),
};
const QA = { toleranceUsd: '1', moversCount: 3 };

const position = (ref: string, over: Partial<PositionSource> = {}): PositionSource => ({
  ref,
  vehicleRef: 'VEH-1',
  companyName: `Company ${ref}`,
  vehicleName: 'Harbor Co-Invest Fund I',
  sponsorName: 'Tidewater Capital',
  entryDate: '2022-01-15',
  exitDate: null,
  valuations: [
    { periodEnd: START, state: 'Locked', fairValue: '100' },
    { periodEnd: PERIOD, state: 'Locked', fairValue: '120' },
  ],
  flows: [{ date: '2022-01-15', flowType: 'flow_type.contribution', amount: '-80' }],
  ...over,
});

/**
 * Three positions in two vehicles. INV-A: 100 to 120, no flow in the quarter. INV-B: 200, a
 * contribution of 10 and a distribution of 5 in the quarter, 230 at the end (gain 25). INV-C, in
 * the second vehicle: 50 to 45.
 */
const book = (over: Partial<SnapshotSource> = {}): SnapshotSource => ({
  clientRef: 'CLIENT-1',
  clientName: 'Client Alpha Pension',
  periodEnd: PERIOD,
  asOf: '2025-08-09',
  label: 'final',
  basis: 'gross',
  commitments: [
    { vehicleRef: 'VEH-1', ownershipPct: '0.25' },
    { vehicleRef: 'VEH-2', ownershipPct: '0.5' },
  ],
  positions: [
    position('INV-A'),
    position('INV-B', {
      valuations: [
        { periodEnd: START, state: 'Locked', fairValue: '200' },
        { periodEnd: PERIOD, state: 'Locked', fairValue: '230' },
      ],
      flows: [
        { date: '2022-01-15', flowType: 'flow_type.contribution', amount: '-150' },
        { date: '2025-05-01', flowType: 'flow_type.contribution', amount: '-10' },
        { date: '2025-05-20', flowType: 'flow_type.distribution', amount: '5' },
        // A fee is in neither figure, and a flow after the period end is not read.
        { date: '2025-05-21', flowType: 'flow_type.fee', amount: '-1' },
        { date: '2025-07-15', flowType: 'flow_type.distribution', amount: '40' },
      ],
    }),
    position('INV-C', {
      vehicleRef: 'VEH-2',
      vehicleName: 'Harbor Co-Invest Fund II',
      valuations: [
        { periodEnd: START, state: 'Locked', fairValue: '50' },
        { periodEnd: PERIOD, state: 'Locked', fairValue: '45' },
      ],
      flows: [{ date: '2023-03-01', flowType: 'flow_type.contribution', amount: '-60' }],
    }),
  ],
  released: [],
  explanations: {},
  moversCount: 3,
  toleranceDays: 7,
  ...over,
});

const content = (over: Partial<SnapshotSource> = {}): PackageContent =>
  buildPackageContent(book(over), SETTINGS);
const tot = (findings: ReturnType<typeof runReportQa>) =>
  findings.filter((f) => f.rule === 'QA-TOT-01');

describe("the content's totals (docs/08 17.1 and 17.3)", () => {
  it("are 17.1's for its lines, overall and per vehicle", () => {
    const c = content();
    // Begin 100 + 200 + 50 = 350; contributions 10; distributions 5; gain 20 + 25 - 5 = 40;
    // end 120 + 230 + 45 = 395. Check: 350 + 10 - 5 + 40 = 395.
    expect(c.totals.overall).toEqual({
      beginNav: { value: '350', missing: [] },
      contributions: { value: '10', missing: [] },
      distributions: { value: '5', missing: [] },
      gainLoss: { value: '40', missing: [] },
      endNav: { value: '395', missing: [] },
    });
    expect(c.totals.vehicles.map((v) => [v.vehicleRef, v.refs, v.totals.endNav.value])).toEqual([
      ['VEH-1', ['INV-A', 'INV-B'], '350'],
      ['VEH-2', ['INV-C'], '45'],
    ]);
    // The same rule the calculations hold, over the same lines.
    const vehicleOf: Record<string, string> = { 'INV-A': 'VEH-1', 'INV-B': 'VEH-1', 'INV-C': 'VEH-2' };
    const worked = packageTotals(c.lines.map((l) => ({ ...l, vehicleRef: vehicleOf[l.ref]! })));
    expect(c.totals.overall).toEqual(worked.overall);
    expect(c.totals.vehicles.map((v) => v.totals)).toEqual(worked.vehicles.map((v) => v.totals));
  });

  it("totals the client's share as its stored client lines, never a share of the total", () => {
    // 120 x 0.25 = 30; 230 x 0.25 = 57.5; 45 x 0.5 = 22.5; total 110.
    expect(content().totals.clientShare).toEqual({
      clientRef: 'CLIENT-1',
      value: '110',
      missing: [],
    });
  });

  it('a missing end NAV makes its totals missing and names the line, and the rest stand', () => {
    const c = content({
      positions: [...book().positions, position('INV-D', { valuations: [] })],
    });
    expect(c.totals.overall.endNav).toEqual({ value: null, missing: ['INV-D'] });
    expect(c.totals.overall.contributions.value).toBe('10');
    expect(c.totals.clientShare).toEqual({ clientRef: 'CLIENT-1', value: null, missing: ['INV-D'] });
    expect(c.sinceInception.total.totalValue).toBeNull();
    expect(c.sinceInception.total.missing).toEqual(['INV-D']);
    expect(tot(runReportQa(c, QA))).toEqual([
      expect.objectContaining({ entityRef: 'package', passed: true }),
    ]);
  });

  it('two commitments to one vehicle give a position two client lines, and both count', () => {
    const c = content({
      commitments: [
        { vehicleRef: 'VEH-1', ownershipPct: '0.25' },
        { vehicleRef: 'VEH-1', ownershipPct: '0.1' },
        { vehicleRef: 'VEH-2', ownershipPct: '0.5' },
      ],
    });
    // 30 + 57.5 + 22.5 = 110, and the second commitment's 12 + 23 = 35: 145.
    expect(c.totals.clientShare.value).toBe('145');
    expect(tot(runReportQa(c, QA)).map((f) => f.passed)).toEqual([true]);
  });

  it("a vehicle with no ownership on record has no client lines, so the client's total is missing", () => {
    const c = content({
      commitments: [
        { vehicleRef: 'VEH-1', ownershipPct: '0.25' },
        { vehicleRef: 'VEH-2', ownershipPct: null },
      ],
    });
    expect(c.totals.clientShare).toEqual({ clientRef: 'CLIENT-1', value: null, missing: ['INV-C'] });
  });
});

describe("the content's since-inception figures (docs/08 17.4 and 17.5)", () => {
  it('reads every approved flow of the position to the period end, and the end NAV', () => {
    const c = content();
    const b = c.sinceInception.lines.find((l) => l.ref === 'INV-B')!;
    // Invested 150 + 10 = 160; distributions 5 (the fee and the July flow are not read);
    // total value 5 + 230 = 235.
    expect([b.invested, b.distributions, b.totalValue]).toEqual(['160', '5', '235']);
    const { missing: _m, ...worked } = sinceInception(
      {
        ref: 'INV-B',
        endNav: '230',
        flows: [
          { date: '2022-01-15', kind: 'contribution', amount: '-150' },
          { date: '2025-05-01', kind: 'contribution', amount: '-10' },
          { date: '2025-05-20', kind: 'distribution', amount: '5' },
        ],
      },
      PERIOD,
    );
    expect(b).toEqual({ ref: 'INV-B', ...worked });
    // Invested 80 + 160 + 60 = 300; distributions 5; total value 5 + 395 = 400.
    expect(c.sinceInception.total).toMatchObject({
      invested: '300',
      distributions: '5',
      totalValue: '400',
      missing: [],
    });
    expect(c.sinceInception.lines.map((l) => l.ref)).toEqual(c.lines.map((l) => l.ref));
  });
});

describe('QA-TOT-01', () => {
  it('passes a generated package with one finding', () => {
    expect(tot(runReportQa(content(), QA))).toEqual([
      {
        rule: 'QA-TOT-01',
        entityRef: 'package',
        passed: true,
        detail: 'Every total equals the sum of its lines.',
        expected: null,
        actual: null,
      },
    ]);
  });

  it('fails a total that differs from its lines and names both figures', () => {
    const c = content();
    const changed = {
      ...c,
      totals: {
        ...c.totals,
        overall: { ...c.totals.overall, endNav: { value: '396', missing: [] } },
      },
    };
    const [finding, ...rest] = tot(runReportQa(changed, QA));
    expect(rest).toEqual([]);
    expect(finding).toMatchObject({
      entityRef: 'total:endNav',
      passed: false,
      expected: '395',
      actual: '396',
    });
    expect(finding!.detail).toContain('end NAV');
    expect(finding!.detail).toContain('396');
    expect(finding!.detail).toContain('395');
  });

  it('fails a line changed after its totals were taken, in the overall and the vehicle total', () => {
    const c = content();
    const lines = c.lines.map((l) => (l.ref === 'INV-C' ? { ...l, endNav: '46' } : l));
    expect(
      tot(runReportQa({ ...c, lines }, QA)).map((f) => [f.entityRef, f.expected, f.actual]),
    ).toEqual([
      ['total:endNav', '396', '395'],
      ['vehicle:VEH-2:endNav', '46', '45'],
    ]);
  });

  it('fails a total that stands where a line lacks the figure, and one missing where none does', () => {
    const c = content();
    const lines = c.lines.map((l) => (l.ref === 'INV-A' ? { ...l, gainLoss: null } : l));
    const found = tot(runReportQa({ ...c, lines }, QA));
    expect(found.map((f) => [f.entityRef, f.expected, f.actual])).toEqual([
      ['total:gainLoss', null, '40'],
      ['vehicle:VEH-1:gainLoss', null, '45'],
    ]);
    expect(found[0]!.detail).toContain('missing for INV-A');
    const blank = {
      ...c,
      totals: {
        ...c.totals,
        clientShare: { clientRef: 'CLIENT-1', value: null, missing: ['INV-B'] },
      },
    };
    expect(tot(runReportQa(blank, QA)).map((f) => [f.entityRef, f.expected, f.actual])).toEqual([
      ['total:clientShare', '110', null],
    ]);
  });

  it('fails since-inception totals that are not the sums of their lines', () => {
    const c = content();
    const since = {
      ...c.sinceInception,
      total: { ...c.sinceInception.total, invested: '299', totalValue: '401' },
    };
    expect(
      tot(runReportQa({ ...c, sinceInception: since }, QA)).map((f) => [
        f.entityRef,
        f.expected,
        f.actual,
      ]),
    ).toEqual([
      ['total:investedSinceInception', '300', '299'],
      ['total:totalValue', '400', '401'],
    ]);
  });

  it('fails vehicles that do not hold each line once, and figures that are not numbers', () => {
    const c = content();
    const vehicles = c.totals.vehicles.map((v) => ({ ...v, refs: ['INV-A'] }));
    expect(
      tot(runReportQa({ ...c, totals: { ...c.totals, vehicles } }, QA)).map((f) => f.entityRef),
    ).toEqual(['total:vehicles']);
    const lines = c.lines.map((l) => (l.ref === 'INV-A' ? { ...l, endNav: 'n/a' } : l));
    expect(checkTotals({ ...c, lines })).toEqual([
      expect.objectContaining({ entityRef: 'package', passed: false }),
    ]);
    const short = { ...c.sinceInception, lines: c.sinceInception.lines.slice(1) };
    expect(checkTotals({ ...c, sinceInception: short }).map((f) => f.entityRef)).toEqual([
      'total:sinceInception',
    ]);
  });

  it('writes no finding for a content that records no totals, and fails one that records only half', () => {
    const { totals: _t, sinceInception: since, ...older } = content();
    expect(checkTotals(older)).toEqual([]);
    expect(checkTotals({ ...older, sinceInception: since })).toEqual([
      expect.objectContaining({ entityRef: 'package', passed: false }),
    ]);
  });
});
