import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { exposureAgainstRanges, pacingByVintage } from '@pb/calc';
import { EXPOSURE_BASES, EXPOSURE_DIMENSIONS, pacingConfig, pacingPlanFor } from './index.js';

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
