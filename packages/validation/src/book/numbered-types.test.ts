import { describe, expect, it } from 'vitest';
import { withoutItsNumber } from './numbered-types.js';
import { readList } from './payment-fixtures.js';

/*
 * "Capital call no. 11" is a capital call (decision 0041, D51). Each number was asked about as a
 * type of its own, one question for every line of the list.
 */

describe('the type of a payment with its number', () => {
  it('is what is left without what counts or dates it', () => {
    for (const [said, type] of [
      ['call no 11', 'call'],
      ['distribution 14', 'distribution'],
      ['3rd drawdown', 'drawdown'],
      ['final distribution', 'distribution'],
      ['call 2 of 4', 'call'],
      ['distribution q2 2026', 'distribution'],
      ['capital call iv', 'capital call'],
      ['october call', 'call'],
    ] as const)
      expect(withoutItsNumber(said), said).toBe(type);
    for (const said of ['call', 'dividend recap', '11', 'no 4'])
      expect(withoutItsNumber(said), said).toBeNull();
  });

  it('is read on each line of a list, and asked of none', () => {
    const { rows, asked } = readList(`
Date | Fund | Vehicle | Type | Amount
2026-01-22 | Example Growth Partners III | Sample Beach Fund II | Capital call no. 11 | 2450000
2026-04-09 | Trial Buyout Fund IV | Sample Beach Fund II | Distribution 9 | 3310250
2026-05-18 | Trial Buyout Fund IV | Sample Beach Fund II | 4th drawdown | 1800000
2026-09-03 | Trial Buyout Fund IV | Sample Beach Fund II | Dist. #3 (recallable) | 512400`);
    expect(rows).toEqual([
      '2026-01-22 flowType contribution amount 2450000.00',
      '2026-04-09 flowType distribution amount 3310250.00',
      '2026-05-18 flowType contribution amount 1800000.00',
      '2026-09-03 flowType recallable amount 512400.00',
    ]);
    expect(asked).toEqual([]);
  });

  it('is read on a log of notices as well', () => {
    const { as, rows, asked } = readList(
      `
Received | Fund | Our vehicle | Notice | Value date | Amount
2026-10-01 | Example Growth Partners III | Sample Beach Fund II | Capital call no. 11 | 2026-10-15 | 1250000
2026-10-07 | Trial Buyout Fund IV | Sample Beach Fund II | Distribution no. 14 | 2026-10-09 | 2310500`,
      'Notices',
    );
    expect(as).toBe('notice');
    expect(rows.map((row) => /noticeType (\w+)/.exec(row)?.[1])).toEqual([
      'capital_call',
      'distribution',
    ]);
    expect(asked).toEqual([]);
  });

  it('is no such thing where the number is part of the word', () => {
    // A class of shares and a stage of a deal keep their numbers.
    const { said, asked } = readList(`
Company | Vehicle | Share class | Cost | Value | As of
Trial Cedar Holdings | Sample Beach Co-Invest I | Class A-2 | 15000000 | 29800000 | 2026-09-30
Demo Foundry Group | Sample Beach Co-Invest I | Class B | 13000000 | 16900000 | 2026-09-30`);
    expect(said).not.toContain('"Class A-2" is read as');
    expect(asked).toEqual([]);
  });
});
