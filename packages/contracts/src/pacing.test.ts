import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { exposureAgainstRanges, pacingByVintage } from '@pb/calc';
import {
  EXPOSURE_BASES,
  EXPOSURE_DIMENSIONS,
  ROUTES,
  pacingConfig,
  pacingPlanFor,
  pacingPlansOffRecord,
  pacingView,
} from './index.js';

/*
 * The lint of config/pacing.json (docs/04 M17, docs/08 section 14, decision 0033): the committed
 * file is read against its contract, and the contract refuses what the rules could not use.
 */

function committed(): unknown {
  return JSON.parse(readFileSync(new URL('../../../config/pacing.json', import.meta.url), 'utf8'));
}

/** The smallest file the contract accepts. */
function smallFile(): {
  plans: Record<string, unknown>[];
  exposure: { base: unknown; ranges: Record<string, unknown> };
} {
  return {
    plans: [{ vehicle: 'Example Program', currency: 'USD', years: { '2024': '1000000.00' } }],
    exposure: { base: 'held_nav', ranges: {} },
  };
}

const problems = (file: unknown): string[] => {
  const parsed = pacingConfig.safeParse(file);
  return parsed.success ? [] : parsed.error.issues.map((issue) => issue.path.join('.'));
};

describe('config/pacing.json as committed', () => {
  it('is read by its contract, with money and shares as decimal strings', () => {
    const config = pacingConfig.parse(committed());
    expect(config.plans.length).toBeGreaterThan(0);
    expect(EXPOSURE_BASES).toContain(config.exposure.base);
    for (const plan of config.plans) {
      for (const amount of Object.values(plan.years)) expect(amount).toMatch(/^\d+\.\d{2}$/);
    }
    for (const dimension of EXPOSURE_DIMENSIONS) {
      const ranges = Object.entries(config.exposure.ranges[dimension]);
      expect(ranges.length, dimension).toBeGreaterThan(0);
      for (const [code] of ranges) expect(code.startsWith(`${dimension}.`), code).toBe(true);
    }
  });

  it('is taken by both rules as it stands', () => {
    const config = pacingConfig.parse(committed());
    for (const entry of config.plans) {
      const plan = pacingPlanFor(config, entry.vehicle);
      expect(plan).toEqual({ currency: entry.currency, years: entry.years });
      const answer = pacingByVintage({ currency: entry.currency, commitments: [], plan });
      // With nothing committed every plan year is listed, with a zero the record proves.
      expect(answer.years.map((y) => String(y.year))).toEqual(Object.keys(entry.years).sort());
      expect(answer.total.plannedYears).toBe(answer.years.length);
      for (const year of answer.years) expect(year.committed).toBe('0');
    }
    for (const dimension of EXPOSURE_DIMENSIONS) {
      const ranges = config.exposure.ranges[dimension];
      const answer = exposureAgainstRanges([], ranges);
      expect(answer.lines.map((l) => l.key)).toEqual(Object.keys(ranges).sort());
    }
  });

  it('gives no plan to a vehicle it does not name, to the letter', () => {
    const config = pacingConfig.parse(committed());
    const named = config.plans[0]!.vehicle;
    expect(pacingPlanFor(config, named)).not.toBeNull();
    expect(pacingPlanFor(config, named.toLowerCase())).toBeNull();
    expect(pacingPlanFor(config, `${named} `)).toBeNull();
    expect(pacingPlanFor(config, 'No such vehicle')).toBeNull();
  });
});

describe('the plans of config/pacing.json beside the record', () => {
  it('finds no plan off the record when the record holds every vehicle the plans name', () => {
    const config = pacingConfig.parse(committed());
    const names = new Set(config.plans.map((plan) => plan.vehicle));
    expect(pacingPlansOffRecord(config, names)).toEqual([]);
  });

  it('names each plan whose vehicle the record does not hold by its path, never by the name it gives', () => {
    const file = smallFile();
    file.plans.push({ vehicle: 'Example Programme', currency: 'USD', years: { '2024': '1.00' } });
    const config = pacingConfig.parse(file);
    const offRecord = pacingPlansOffRecord(config, new Set(['Example Program']));
    expect(offRecord).toEqual([
      { path: 'plans.1.vehicle', message: 'the vehicle is not on record' },
    ]);
    // A vehicle's name is business content: the path finds the plan, so no name is repeated.
    expect(JSON.stringify(offRecord)).not.toContain('Example');
    // Matched exactly, as pacingPlanFor matches: another case or a trailing space is another name.
    expect(
      pacingPlansOffRecord(
        config,
        new Set(['example program', 'Example Program ', 'Example Programme']),
      ),
    ).toEqual([{ path: 'plans.0.vehicle', message: 'the vehicle is not on record' }]);
    expect(pacingPlansOffRecord(config, new Set())).toHaveLength(2);
  });
});

describe('the contract of config/pacing.json', () => {
  it('accepts the smallest file, with no plan and no range at all', () => {
    expect(problems(smallFile())).toEqual([]);
    const empty = pacingConfig.parse({ plans: [], exposure: { base: 'held_nav', ranges: {} } });
    expect(empty.exposure.ranges).toEqual({ sector: {}, geography: {} });
    // A bound left out is none, never a zero and never a one.
    const one = pacingConfig.parse({
      plans: [],
      exposure: { base: 'held_nav', ranges: { sector: { 'sector.software': { high: '0.25' } } } },
    });
    expect(one.exposure.ranges.sector).toEqual({ 'sector.software': { low: null, high: '0.25' } });
  });

  it('refuses a plan the rule could not use', () => {
    const withPlan = (plan: Record<string, unknown>): unknown => ({
      ...smallFile(),
      plans: [plan],
    });
    const plan = smallFile().plans[0]!;
    // Money is never a number, never below zero and never finer than a cent.
    for (const amount of [1000000, '-1.00', '1.005', '1e6', '01.00', '']) {
      expect(problems(withPlan({ ...plan, years: { '2024': amount } })), String(amount)).toEqual([
        'plans.0.years.2024',
      ]);
    }
    for (const year of ['24', '02024', '2024.0', 'next'])
      expect(problems(withPlan({ ...plan, years: { [year]: '1.00' } })), year).not.toEqual([]);
    expect(problems(withPlan({ ...plan, years: {} }))).toEqual(['plans.0.years']);
    expect(problems(withPlan({ ...plan, currency: 'usd' }))).toEqual(['plans.0.currency']);
    expect(problems(withPlan({ ...plan, vehicle: '' }))).toEqual(['plans.0.vehicle']);
    expect(problems(withPlan({ ...plan, vehicleId: 'x' }))).toEqual(['plans.0']);
    expect(problems({ ...smallFile(), plans: [plan, { ...plan }] })).toEqual(['plans']);
  });

  it('refuses a range the rule could not use', () => {
    const withRanges = (ranges: Record<string, unknown>): unknown => ({
      ...smallFile(),
      exposure: { base: 'held_nav', ranges },
    });
    const sector = (range: unknown): unknown =>
      withRanges({ sector: { 'sector.software': range } });
    expect(problems(sector({ low: '0.10', high: '0.30' }))).toEqual([]);
    expect(problems(sector({ low: '0.30', high: '0.30' }))).toEqual([]);
    expect(problems(sector({ low: '0', high: '1' }))).toEqual([]);
    // A floor above its ceiling and a range with no bound are the rule's own refusals.
    expect(problems(sector({ low: '0.31', high: '0.30' }))).toEqual(['exposure.ranges.sector']);
    expect(problems(sector({}))).toEqual(['exposure.ranges.sector']);
    expect(problems(sector({ low: null, high: null }))).toEqual(['exposure.ranges.sector']);
    // A share is a decimal string from 0 to 1.
    for (const share of [0.25, '1.01', '-0.1', '25%', '0.12345678901']) {
      expect(problems(sector({ high: share })), String(share)).toEqual([
        'exposure.ranges.sector.sector.software.high',
      ]);
    }
    expect(problems(sector({ high: '0.25', target: '0.2' }))).not.toEqual([]);
    // A key is a code of its own dimension, and a dimension is one the readers know.
    expect(problems(withRanges({ sector: { 'geography.europe': { high: '0.5' } } }))).not.toEqual(
      [],
    );
    expect(problems(withRanges({ sector: { Software: { high: '0.5' } } }))).not.toEqual([]);
    expect(problems(withRanges({ strategy: {} }))).toEqual(['exposure.ranges']);
    expect(problems({ ...smallFile(), exposure: { base: 'commitments', ranges: {} } })).toEqual([
      'exposure.base',
    ]);
    expect(problems({ ...smallFile(), targets: {} })).toEqual(['']);
  });
});

describe('the pacing view (GET /analytics/pacing)', () => {
  const VEHICLE = '7e000000-0000-4000-8000-000000000001';
  const years = { '2024': '10.00', '2025': '0.00' };
  const commitments = [{ vintage: 2024, amount: '12.50', currency: 'USD' }];
  const answer = pacingByVintage({
    currency: 'USD',
    commitments,
    plan: { currency: 'USD', years },
  });
  const vehicle = {
    vehicleId: VEHICLE,
    vehicleName: 'Example Program',
    hasPlan: true,
    commitments: 1,
    partial: false,
    ...answer,
    years: answer.years.map((year) => ({ ...year, ahead: false })),
  };
  const cut = exposureAgainstRanges(
    [
      { key: 'sector.software', amount: '5.00' },
      { key: 'unknown', amount: '1.00', unplaced: true },
    ],
    {
      'sector.software': { low: '0.10', high: null },
      'sector.healthcare': { low: null, high: '0.10' },
    },
  );
  const view = {
    asOf: '2025-06-30',
    vehicles: [vehicle],
    exposure: {
      base: 'held_nav',
      heldNav: cut.base,
      activePositions: 1,
      partial: true,
      dimensions: [
        {
          dimension: 'sector',
          outOfRange: cut.outOfRange,
          lines: cut.lines.map((line) => ({ ...line, label: 'Software' })),
        },
      ],
    },
    calcVersion: '0.1.0',
  };

  it('is one read route for any signed-in caller, with only an as-of date to ask for', () => {
    const route = ROUTES.find((r) => r.path === '/api/v1/analytics/pacing');
    expect(route).toMatchObject({ method: 'GET', auth: true, roles: [] });
    expect(route?.response).toBe(pacingView);
    expect(route?.query?.safeParse({ asOf: '2025-06-30' }).success).toBe(true);
    expect(route?.query?.safeParse({ vehicle: 'x' }).success).toBe(false);
  });

  it('takes what both rules answer as they answer it, with money and shares as decimal strings', () => {
    expect(pacingView.safeParse(view).success).toBe(true);
    // One line of each kind: a share that could be another, one that stands, one with no range.
    expect(cut.lines.map((line) => line.status ?? line.reason)).toEqual([
      'unplaced',
      'within',
      'no_range',
    ]);
    const refused = (change: (copy: typeof view) => unknown): boolean =>
      !pacingView.safeParse(change(structuredClone(view))).success;
    expect(refused((v) => Object.assign(v.vehicles[0]!, { committedAllYears: 12.5 }))).toBe(true);
    expect(refused((v) => Object.assign(v.exposure, { heldNav: 5 }))).toBe(true);
    expect(refused((v) => Object.assign(v.exposure, { base: 'commitments' }))).toBe(true);
    expect(refused((v) => Object.assign(v.exposure, { partial: 2 }))).toBe(true);
    expect(refused((v) => Object.assign(v.vehicles[0]!.years[0]!, { ahead: undefined }))).toBe(
      true,
    );
    expect(
      refused((v) => Object.assign(v.exposure.dimensions[0]!.lines[0]!, { status: 'over' })),
    ).toBe(true);
  });
});
