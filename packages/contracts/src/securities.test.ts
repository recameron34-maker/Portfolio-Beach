import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { SHARE_COUNT_PLACES, markOnDate, payoffCurve, tableTieOut } from '@pb/calc';
import { securitiesConfig } from './index.js';

/*
 * The lint of config/securities.json (docs/08 section 15, decision 0035): the committed file is
 * read against its contract, its values are tried on the rules that read them, and the contract
 * refuses what those rules could not use.
 */

function committed(): unknown {
  return JSON.parse(
    readFileSync(new URL('../../../config/securities.json', import.meta.url), 'utf8'),
  );
}

/** The smallest file the contract accepts. */
function smallFile(): {
  tieOut: Record<string, unknown>;
  payoffCurve: Record<string, unknown>;
  rollForward: Record<string, unknown>;
} {
  return {
    tieOut: { tolerancePct: '0', toleranceUsd: '0' },
    payoffCurve: { reach: '1' },
    rollForward: { toleranceShares: '0' },
  };
}

const problems = (file: unknown): string[] => {
  const parsed = securitiesConfig.safeParse(file);
  return parsed.success ? [] : parsed.error.issues.map((issue) => issue.path.join('.'));
};

/** A stack of 1,000 common shares, 100 of them ours, and 100 preferred shares owed 10.00 each. */
const SHARES = {
  classId: 'common',
  securityType: null,
  role: 'residual',
  units: '1000',
  ours: '100',
  rank: null,
  claim: null,
  participation: null,
  capBasis: null,
  cap: null,
  ratio: null,
  convertible: false,
  kept: null,
  strike: null,
};
const PREFERRED = {
  ...SHARES,
  classId: 'preferred',
  role: 'claim',
  units: '100',
  ours: '0',
  rank: 1,
  claim: '10',
  participation: 'participation.none',
};

describe('config/securities.json as committed', () => {
  it('is read by its contract, with every figure a decimal string and a note that says what each is', () => {
    const config = securitiesConfig.parse(committed());
    expect(config._note).toContain('docs/08 section 15');
    for (const figure of [
      config.tieOut.tolerancePct,
      config.tieOut.toleranceUsd,
      config.payoffCurve.reach,
      config.rollForward.toleranceShares,
    ]) {
      expect(typeof figure).toBe('string');
    }
    expect(config.tieOut.toleranceUsd).toMatch(/^\d+\.\d{2}$/);
  });

  it('gives the payoff curve its reach: the end point is that part past the last breakpoint (rule 15.8)', () => {
    const { reach } = securitiesConfig.parse(committed()).payoffCurve;
    const curve = payoffCurve({ classes: [SHARES, PREFERRED], reach });
    expect(curve.reason).toBeNull();
    const [last, end] = curve.points.slice(-2);
    expect(last?.value.toFixed()).toBe('1000');
    expect(end?.value.eq(last?.value.times(reach).plus(1000) ?? 0)).toBe(true);
  });

  it('gives the tie-out its tolerance: the greater of the share of the mark and the dollars (rule 15.9)', () => {
    const { tolerancePct, toleranceUsd } = securitiesConfig.parse(committed()).tieOut;
    const common = { id: 'common', securityType: 'security_type.common', versions: [] };
    const answer = markOnDate({
      asOf: '2026-09-30',
      classes: [common],
      tables: [
        {
          asOfDate: '2026-06-30',
          isComplete: true,
          reservedUnissuedOptions: '0',
          lines: [{ classId: 'common', outstanding: '1000' }],
        },
      ],
      events: [],
      movements: [
        {
          key: 'buy',
          classId: 'common',
          movementDate: '2026-06-30',
          movementKind: 'movement_kind.purchase',
          heldVia: 'held_via.direct',
          shares: '100',
          cost: '100.00',
        },
      ],
      vehicleInterests: [],
      mark: '50000000.00',
      ev: '510000000.00',
      netDebt: '10000000.00',
      tolerancePct,
      toleranceUsd,
    });
    // A tenth of 500,000,000.00 is the mark exactly, so the two tie whatever the tolerance.
    expect(answer.tieOutReason).toBeNull();
    expect(answer.difference?.isZero()).toBe(true);
    expect(answer.ties).toBe(true);
    const share = answer.mark?.times(tolerancePct);
    expect(answer.tolerance?.eq(share?.gt(toleranceUsd) === true ? share : toleranceUsd)).toBe(
      true,
    );
  });

  it('gives the roll-forward its tolerance: a table staged with the counts the record rolls to ties (rule 15.5)', () => {
    const { toleranceShares } = securitiesConfig.parse(committed()).rollForward;
    const table = (asOfDate: string): Parameters<typeof tableTieOut>[0]['staged'] => ({
      asOfDate,
      isComplete: true,
      reservedUnissuedOptions: '0',
      lines: [{ classId: 'common', outstanding: '1000' }],
    });
    const answer = tableTieOut({
      staged: table('2026-09-30'),
      toleranceShares,
      tables: [table('2026-06-30')],
      events: [],
    });
    expect(answer.reason).toBeNull();
    expect(answer.ties).toBe(true);
  });
});

describe('the contract of config/securities.json', () => {
  it('accepts the smallest file, and a note is not required', () => {
    expect(problems(smallFile())).toEqual([]);
    expect(problems({ ...smallFile(), _note: 'What each setting is.' })).toEqual([]);
  });

  it('holds no default: a block or a setting left out is refused', () => {
    expect(problems({})).toEqual(['tieOut', 'payoffCurve', 'rollForward']);
    for (const [block, key] of [
      ['tieOut', 'tolerancePct'],
      ['tieOut', 'toleranceUsd'],
      ['payoffCurve', 'reach'],
      ['rollForward', 'toleranceShares'],
    ] as const) {
      const file = smallFile();
      delete file[block][key];
      expect(problems(file), key).toEqual([`${block}.${key}`]);
    }
  });

  it('refuses a figure the rules could not use', () => {
    const withFigure = (block: keyof ReturnType<typeof smallFile>, key: string, value: unknown) => {
      const file = smallFile();
      file[block][key] = value;
      return problems(file);
    };
    // Never a number, never below zero, never an exponent, never with a leading zero.
    for (const bad of [0.01, '-0.01', '1e-2', '00.01', '', '.01', null]) {
      expect(withFigure('tieOut', 'tolerancePct', bad), String(bad)).toEqual([
        'tieOut.tolerancePct',
      ]);
      expect(withFigure('tieOut', 'toleranceUsd', bad), String(bad)).toEqual([
        'tieOut.toleranceUsd',
      ]);
      expect(withFigure('payoffCurve', 'reach', bad), String(bad)).toEqual(['payoffCurve.reach']);
      expect(withFigure('rollForward', 'toleranceShares', bad), String(bad)).toEqual([
        'rollForward.toleranceShares',
      ]);
    }
    // A share of the mark is from 0 to 1, at up to ten places.
    for (const good of ['0', '1', '1.0', '0.0000000001', '0.25']) {
      expect(withFigure('tieOut', 'tolerancePct', good), good).toEqual([]);
    }
    for (const bad of ['1.01', '2', '0.00000000001']) {
      expect(withFigure('tieOut', 'tolerancePct', bad), bad).toEqual(['tieOut.tolerancePct']);
    }
    // Dollars are never finer than a cent.
    expect(withFigure('tieOut', 'toleranceUsd', '25000.5')).toEqual([]);
    expect(withFigure('tieOut', 'toleranceUsd', '25000.005')).toEqual(['tieOut.toleranceUsd']);
    // A reach is above zero, as rule 15.8 requires, and may be above one.
    for (const bad of ['0', '0.0', '0.0000000000']) {
      expect(withFigure('payoffCurve', 'reach', bad), bad).toEqual(['payoffCurve.reach']);
    }
    for (const good of ['0.0000000001', '0.5', '2.5', '10']) {
      expect(withFigure('payoffCurve', 'reach', good), good).toEqual([]);
    }
    // A count of shares is recorded with at most the places the rules compare a count at.
    expect(SHARE_COUNT_PLACES).toBe(8);
    const finest = `0.${'0'.repeat(SHARE_COUNT_PLACES - 1)}1`;
    expect(withFigure('rollForward', 'toleranceShares', finest)).toEqual([]);
    expect(withFigure('rollForward', 'toleranceShares', finest.replace('1', '01'))).toEqual([
      'rollForward.toleranceShares',
    ]);
  });

  it('refuses a setting it does not know, in the file or in a block', () => {
    // A term of a security is never a setting: it comes from the record.
    expect(problems({ ...smallFile(), conversionPrice: '10.00' })).toEqual(['']);
    const file = smallFile();
    file.tieOut.toleranceEur = '1.00';
    expect(problems(file)).toEqual(['tieOut']);
  });

  it('refuses the same reach the rule refuses', () => {
    expect(() => payoffCurve({ classes: [SHARES], reach: '0' })).toThrow('must be above zero');
    expect(problems({ ...smallFile(), payoffCurve: { reach: '0' } })).toEqual([
      'payoffCurve.reach',
    ]);
  });
});
