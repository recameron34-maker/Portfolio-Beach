import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ACCOUNTING_RULES } from '../rules/accounting.js';
import type { Finding } from '../types.js';
import {
  HOLDINGS_FIELDS,
  HOLDINGS_FIGURE_UNITS,
  holdingsColumns,
  teamHoldingsConfig,
} from './config.js';
import type { HoldingsField, HoldingsFigureUnit, TeamHoldingsWorkbookSource } from './config.js';
import { holdingsKeyFields, holdingsRowsOf, readHoldingsSheet } from './rows.js';
import type { HoldingsControlTotal, HoldingsRow } from './rows.js';
import {
  HOLDINGS_BOOK_RULES,
  HOLDINGS_FIGURE_MAX_CHARS,
  HOLDINGS_NOT_CHECKED_WORDS,
  HOLDINGS_ROW_RULES,
  HOLDINGS_RULES,
  HOLDINGS_TIE_RULES,
  HOLDINGS_TIE_WORDS,
  checkHoldings,
  holdingsCurrency,
  holdingsFigure,
  holdingsFigureText,
  holdingsFullAmount,
  holdingsKeyOf,
  holdingsTotals,
} from './rules.js';
import type { HoldingsCheck } from './rules.js';

/*
 * The rules of the Team holdings read (decision 0034, slice A2): a passing and a failing case
 * for each, a passing and a failing tie-out, and the property that a figure that is not there is
 * a finding and a blank, never a zero. Every company, vehicle and figure is invented.
 */

function committed(name: string): unknown {
  return JSON.parse(readFileSync(new URL(`../../../../config/${name}`, import.meta.url), 'utf8'));
}

const AS_OF = '2025-12-31';
const KEY: readonly HoldingsField[] = ['investmentNumber', 'periodEnd'];

function row(overrides: Partial<HoldingsRow> = {}): HoldingsRow {
  return {
    rowNo: 2,
    investmentNumber: 'INV-0001',
    companyName: 'Meridian Data Partners',
    vehicle: 'Synthetic Co-Invest Fund I',
    currency: 'USD',
    cost: '1000000.00',
    fairValue: '1250000.50',
    periodEnd: AS_OF,
    ...overrides,
  };
}
const SILVERLINE = row({
  rowNo: 3,
  investmentNumber: 'INV-0004',
  companyName: 'Silverline Staffing Holdings',
  cost: '2000000.00',
  fairValue: '1900000.25',
});
const HARBOR = row({
  rowNo: 4,
  investmentNumber: 'INV-0021',
  companyName: 'Harbor Logistics Group',
  vehicle: 'Synthetic Continuation Fund A',
  currency: 'EUR',
  cost: '500000.00',
  fairValue: '640000.00',
});
const BOOK = [row(), SILVERLINE, HARBOR];

const total = (
  currency: string,
  field: 'cost' | 'fairValue',
  ...values: (string | null)[]
): HoldingsControlTotal => ({
  currency,
  field,
  found: values.map((value, i) => ({ value, where: `row ${6 + i}` })),
});
/** The totals the rows of BOOK add up to. */
const TOTALS: readonly HoldingsControlTotal[] = [
  total('USD', 'cost', '3000000.00'),
  total('USD', 'fairValue', '3150000.75'),
  total('EUR', 'cost', '500000.00'),
  total('EUR', 'fairValue', '640000.00'),
];

function check(
  rows: readonly HoldingsRow[],
  controlTotals: readonly HoldingsControlTotal[] | null = null,
  keyFields: readonly HoldingsField[] = KEY,
): HoldingsCheck {
  return checkHoldings({ rows, controlTotals, asOf: AS_OF, keyFields });
}

/** The findings of one rule on one row checked alone. */
function fired(ruleId: string, overrides: Partial<HoldingsRow>, keyFields = KEY): Finding[] {
  const findings = check([row(overrides)], null, keyFields).rows[0]?.findings ?? [];
  return findings.filter((finding) => finding.ruleId === ruleId);
}
const ids = (findings: readonly Finding[]): string[] => findings.map((finding) => finding.ruleId);

describe('the rules of the Team holdings read', () => {
  it('pass the baseline rows with no finding, tied to their totals', () => {
    const result = check(BOOK, TOTALS);
    expect(result.rows.map((checked) => checked.findings)).toEqual([[], [], []]);
    expect(result.fileFindings).toEqual([]);
    expect(result.rows.map((checked) => checked.row)).toEqual(BOOK);
  });

  it('carry the TH prefix and the prefix of their category, and no two share an id', () => {
    const prefix: Record<string, string> = {
      required: 'TH-REQ-',
      types_units: 'TH-TYPE-',
      ranges: 'TH-RANGE-',
      period_continuity: 'TH-PERIOD-',
      duplicates: 'TH-DUP-',
      totals_tie: 'TH-TIE-',
    };
    const own = [...HOLDINGS_ROW_RULES, ...HOLDINGS_TIE_RULES];
    for (const rule of own) expect(rule.id.startsWith(prefix[rule.category] ?? '?')).toBe(true);
    const all = HOLDINGS_RULES.map((rule) => rule.id);
    expect(new Set(all).size).toBe(all.length);
    expect(all).toEqual([...own, ...HOLDINGS_BOOK_RULES].map((rule) => rule.id));
  });

  it('are each marked by whether they need the book', () => {
    for (const rule of HOLDINGS_RULES) expect(typeof rule.needsBook).toBe('boolean');
    expect(HOLDINGS_ROW_RULES.every((rule) => !rule.needsBook)).toBe(true);
    expect(HOLDINGS_TIE_RULES.every((rule) => !rule.needsBook)).toBe(true);
    expect(HOLDINGS_BOOK_RULES.every((rule) => rule.needsBook)).toBe(true);
  });

  it('refuse a date read that is no calendar date', () => {
    expect(() =>
      checkHoldings({ rows: [], controlTotals: null, asOf: '2025-02-30', keyFields: KEY }),
    ).toThrow('not a calendar date');
  });
});

describe('TH-REQ-01: a number or a name identifies the row', () => {
  it('passes a row with a number alone, and one with a name alone when the name keys nothing', () => {
    expect(fired('TH-REQ-01', { companyName: null })).toEqual([]);
    expect(fired('TH-REQ-01', { investmentNumber: null }, ['companyName', 'periodEnd'])).toEqual(
      [],
    );
  });

  it('fails a row with neither, and a row whose key column is the blank one', () => {
    const neither = fired('TH-REQ-01', { investmentNumber: null, companyName: null });
    expect(neither).toHaveLength(1);
    expect(neither[0]).toMatchObject({ severity: 'error', field: 'investmentNumber' });
    expect(neither[0]?.message).toContain('names no investment');

    const keyBlank = fired('TH-REQ-01', { investmentNumber: null });
    expect(keyBlank.map((finding) => finding.field)).toEqual(['investmentNumber']);
    expect(keyBlank[0]?.message).toBe('The investment number keys the row and is blank');
  });
});

describe('TH-REQ-02 to TH-REQ-06: the as-of date, the vehicle, the currency, the cost and the fair value are present', () => {
  const cases: [string, HoldingsField, string][] = [
    ['TH-REQ-02', 'periodEnd', 'The as-of date is blank'],
    ['TH-REQ-03', 'vehicle', 'The vehicle is blank'],
    ['TH-REQ-04', 'currency', 'The currency is blank'],
    ['TH-REQ-05', 'cost', 'The cost is blank'],
    ['TH-REQ-06', 'fairValue', 'The fair value is blank'],
  ];
  it.each(cases)('%s passes a filled cell and fails a blank one', (id, field, message) => {
    expect(fired(id, {})).toEqual([]);
    const failed = fired(id, { [field]: null });
    expect(failed).toHaveLength(1);
    expect(failed[0]).toMatchObject({ ruleId: id, severity: 'error', field, message });
  });

  it('passes a cost and a fair value of zero: a zero is a figure, a blank is not', () => {
    expect(ids(check([row({ cost: '0', fairValue: '0.00' })]).rows[0]?.findings ?? [])).toEqual([]);
  });
});

describe('TH-TYPE-01: the as-of date is a calendar date', () => {
  it('passes an ISO day', () => {
    expect(fired('TH-TYPE-01', { periodEnd: AS_OF })).toEqual([]);
  });
  it('fails a day written another way, an impossible day and a spreadsheet serial; the date rule then says nothing of it', () => {
    for (const periodEnd of ['31/12/2025', '2025-02-30', '46022', 'December 2025']) {
      const failed = fired('TH-TYPE-01', { periodEnd });
      expect(failed, periodEnd).toHaveLength(1);
      expect(failed[0]).toMatchObject({ field: 'periodEnd', actual: periodEnd });
      expect(fired('TH-PERIOD-01', { periodEnd }), periodEnd).toEqual([]);
    }
  });
});

describe('TH-TYPE-02: the currency is a currency code', () => {
  it('passes three capital letters', () => {
    for (const currency of ['USD', 'EUR', 'GBP', 'JPY'])
      expect(fired('TH-TYPE-02', { currency }), currency).toEqual([]);
  });
  it('fails a symbol, a name, lower case and a code with a space inside', () => {
    for (const currency of ['$', 'US$', 'usd', 'Usd', 'Dollars', 'US D', 'USDX', 'U5D']) {
      const failed = fired('TH-TYPE-02', { currency });
      expect(failed, currency).toHaveLength(1);
      expect(failed[0]).toMatchObject({ field: 'currency', actual: currency });
      expect(holdingsCurrency({ currency }), currency).toBeNull();
    }
  });
});

describe('TH-TYPE-03: the cost and the fair value are plain decimal numbers', () => {
  it('passes a whole number, a fraction and a signed figure', () => {
    for (const value of ['0', '1250000', '1250000.50', '-12.5', '0010.500'])
      expect(fired('TH-TYPE-03', { cost: value, fairValue: value }), value).toEqual([]);
  });
  it('fails a separator, a unit, a symbol, exponent form and a bare point, one finding for each cell', () => {
    for (const value of ['1,250,000', '1.25m', '$1250000', '1.25E+6', '.5', '5.', '+5', 'n/a']) {
      const failed = fired('TH-TYPE-03', { cost: value, fairValue: value });
      expect(
        failed.map((finding) => finding.field),
        value,
      ).toEqual(['cost', 'fairValue']);
      expect(failed[0]?.actual, value).toBe(value);
      expect(holdingsFigure(value), value).toBeNull();
    }
  });
  it('fails a number longer than any figure, so a sum is always exact', () => {
    const longest = '9'.repeat(HOLDINGS_FIGURE_MAX_CHARS);
    expect(fired('TH-TYPE-03', { fairValue: longest })).toEqual([]);
    expect(fired('TH-TYPE-03', { fairValue: `${longest}9` })).toHaveLength(1);
    expect(holdingsFigure(`${longest}9`)).toBeNull();
  });
  it('gives a page the text of a plain number, and nothing for any other cell', () => {
    for (const value of ['0', '1250000.50', '-12.5']) expect(holdingsFigureText(value)).toBe(value);
    for (const value of [null, '', '   ', '1e5', '0x10', 'n/a', '1,5', `${'9'.repeat(41)}`])
      expect(holdingsFigureText(value), String(value)).toBeNull();
  });
  it('makes a figure written in thousands or millions a full amount exactly, the point moved', () => {
    const cases: [string, HoldingsFigureUnit, string][] = [
      ['1250000.50', 'units', '1250000.50'],
      ['1250.5', 'thousands', '1250500'],
      ['1.25', 'millions', '1250000'],
      ['0.0000005', 'millions', '0.5'],
      ['-12.5', 'thousands', '-12500'],
      ['0.000', 'millions', '0'],
      ['-0.0', 'thousands', '0'],
      [
        '123456789012345678901234567890.123456789',
        'millions',
        '123456789012345678901234567890123456.789',
      ],
    ];
    for (const [value, unit, amount] of cases)
      expect(holdingsFullAmount(value, unit), `${value} in ${unit}`).toBe(amount);
    // A sum may be longer than a figure: it is moved as exactly.
    const long = `${'9'.repeat(45)}.5`;
    expect(holdingsFullAmount(long, 'thousands')).toBe(`${'9'.repeat(45)}500`);
    // Nothing that is not a plain number becomes one, and the placeholder stays the placeholder.
    for (const unit of HOLDINGS_FIGURE_UNITS)
      for (const value of [null, '', '1e5', 'n/a', '1,5', ' 1'])
        expect(holdingsFullAmount(value, unit), `${String(value)} in ${unit}`).toBeNull();
  });
});

describe('TH-RANGE-01 and TH-RANGE-02: the cost and the fair value are not negative', () => {
  it('pass zero and above', () => {
    expect(fired('TH-RANGE-01', { cost: '0' })).toEqual([]);
    expect(fired('TH-RANGE-02', { fairValue: '0.01' })).toEqual([]);
  });
  it('fail a negative figure, each on its own cell, and say nothing of a cell that is no number', () => {
    expect(fired('TH-RANGE-01', { cost: '-0.01' })[0]).toMatchObject({
      field: 'cost',
      actual: '-0.01',
      message: 'The cost is negative',
    });
    expect(fired('TH-RANGE-02', { fairValue: '-640000' })[0]).toMatchObject({
      field: 'fairValue',
      message: 'The fair value is negative',
    });
    expect(fired('TH-RANGE-01', { cost: '-0.01' })).toHaveLength(1);
    expect(fired('TH-RANGE-02', { cost: '-0.01' })).toEqual([]);
    expect(fired('TH-RANGE-01', { cost: '-1m' })).toEqual([]);
  });
});

describe('TH-PERIOD-01: the row is as of the date that was read', () => {
  it('passes a row of that date', () => {
    expect(fired('TH-PERIOD-01', { periodEnd: AS_OF })).toEqual([]);
  });
  it('fails a row of another date, and names both', () => {
    const failed = fired('TH-PERIOD-01', { periodEnd: '2025-09-30' });
    expect(failed).toHaveLength(1);
    expect(failed[0]).toMatchObject({ field: 'periodEnd', expected: AS_OF, actual: '2025-09-30' });
    expect(failed[0]?.message).toBe(
      'The row is as of 2025-09-30, not the date that was read (2025-12-31)',
    );
  });
});

describe('TH-DUP-01: the cells that key a row appear once', () => {
  const dupOf = (result: HoldingsCheck): Finding[][] =>
    result.rows.map((checked) =>
      checked.findings.filter((finding) => finding.ruleId === 'TH-DUP-01'),
    );

  it('passes one company held through two vehicles under two numbers, and rows keyed by name and vehicle', () => {
    const twice = [row(), row({ rowNo: 3, investmentNumber: 'INV-0002' })];
    expect(dupOf(check(twice))).toEqual([[], []]);
    const byVehicle = [row(), row({ rowNo: 3, vehicle: 'Synthetic Continuation Fund A' })];
    expect(dupOf(check(byVehicle, null, ['companyName', 'vehicle', 'periodEnd']))).toEqual([
      [],
      [],
    ]);
  });

  it('fails the later of two rows with one key, however the number is spaced or cased, and names the first', () => {
    const result = check([row(), SILVERLINE, row({ rowNo: 9, investmentNumber: 'inv 0001' })]);
    const [first, other, later] = dupOf(result);
    expect(first).toEqual([]);
    expect(other).toEqual([]);
    expect(later).toHaveLength(1);
    expect(later?.[0]).toMatchObject({
      severity: 'error',
      message: 'Row 2 already carries this investment number and as-of date',
      expected: 'one row per investment number and as-of date',
      actual: 'rows 2 and 9',
    });
  });

  it('gives a row with a blank key cell no key, which the required rules report instead', () => {
    const blanks = [row({ investmentNumber: null }), row({ rowNo: 3, investmentNumber: null })];
    expect(dupOf(check(blanks))).toEqual([[], []]);
    expect(holdingsKeyOf(row({ investmentNumber: null }), KEY)).toBeNull();
    expect(holdingsKeyOf(row({ investmentNumber: '--' }), KEY)).toBeNull();
  });

  it('never reads two different keys as one because of what a cell holds', () => {
    const fields: readonly HoldingsField[] = ['periodEnd', 'currency'];
    const a = row({ periodEnd: 'a|b', currency: 'c' });
    const b = row({ periodEnd: 'a', currency: 'b|c' });
    expect(holdingsKeyOf(a, fields)).not.toBe(holdingsKeyOf(b, fields));
  });
});

describe('the totals of a read, per currency', () => {
  it('adds each currency on its own, exactly, and never one to another', () => {
    const { totals, rowsWithoutCurrency } = holdingsTotals(BOOK, null);
    expect(rowsWithoutCurrency).toBe(0);
    expect(totals.map((entry) => [entry.currency, entry.rows])).toEqual([
      ['EUR', 1],
      ['USD', 2],
    ]);
    expect(totals[1]?.cost.sum).toBe('3000000');
    expect(totals[1]?.fairValue.sum).toBe('3150000.75');
    expect(totals[0]?.fairValue.sum).toBe('640000');
  });

  it('is exact where a float is not, and at any size', () => {
    const tenths = [
      row({ fairValue: '0.1', cost: '0.1' }),
      row({ rowNo: 3, fairValue: '0.2', cost: '0.2' }),
    ];
    expect(holdingsTotals(tenths, null).totals[0]?.fairValue.sum).toBe('0.3');
    const big = '9'.repeat(HOLDINGS_FIGURE_MAX_CHARS);
    const small = `0.${'0'.repeat(HOLDINGS_FIGURE_MAX_CHARS - 3)}1`;
    const wide = [row({ fairValue: big }), row({ rowNo: 3, fairValue: small })];
    expect(holdingsTotals(wide, null).totals[0]?.fairValue.sum).toBe(`${big}${small.slice(1)}`);
    const many = Array.from({ length: 2000 }, (_, i) => row({ rowNo: i + 2, fairValue: '0.01' }));
    expect(holdingsTotals(many, null).totals[0]?.fairValue.sum).toBe('20');
  });

  it('writes a sum of nothing but zeros as 0, and takes a negative figure off', () => {
    const zeros = [row({ fairValue: '-0.00', cost: '0' })];
    expect(holdingsTotals(zeros, null).totals[0]?.fairValue.sum).toBe('0');
    const net = [row({ fairValue: '10.5' }), row({ rowNo: 3, fairValue: '-0.5' })];
    expect(holdingsTotals(net, null).totals[0]?.fairValue.sum).toBe('10');
  });

  it('is not calculable for the currency of a row whose figure is blank or no number, and only for it', () => {
    const rows = [row({ fairValue: null }), SILVERLINE, row({ rowNo: 5, cost: '1.5m' }), HARBOR];
    const { totals } = holdingsTotals(rows, null);
    const [eur, usd] = totals;
    expect(usd?.fairValue.sum).toBeNull();
    expect(usd?.cost.sum).toBeNull();
    expect(eur?.fairValue.sum).toBe('640000');
    expect(eur?.cost.sum).toBe('500000');
  });

  it('is not calculable in any currency while a row carries no currency code: the row may belong to any', () => {
    const rows = [
      row(),
      HARBOR,
      row({ rowNo: 7, currency: null }),
      row({ rowNo: 8, currency: '$' }),
    ];
    const result = holdingsTotals(rows, null);
    expect(result.rowsWithoutCurrency).toBe(2);
    for (const entry of result.totals) {
      expect(entry.cost.sum, entry.currency).toBeNull();
      expect(entry.fairValue.sum, entry.currency).toBeNull();
    }
    // No total is named, so nothing was to be compared and nothing more is said.
    expect(result.findings).toEqual([]);
  });
});

describe('TH-TIE-01: the rows of each currency add up to the total the source holds', () => {
  it('passes a read whose rows add up to every total, however the total writes its zeros', () => {
    const result = check(BOOK, [
      total('USD', 'cost', '3000000'),
      total('USD', 'fairValue', '3150000.750'),
      total('EUR', 'cost', '500000.00'),
      total('EUR', 'fairValue', '0640000'),
    ]);
    expect(result.fileFindings).toEqual([]);
    for (const entry of result.totals) {
      expect(entry.cost.tie, entry.currency).toBe('tied');
      expect(entry.fairValue.tie, entry.currency).toBe('tied');
      expect(entry.fairValue.difference).toBeNull();
    }
    expect(result.totals[1]?.fairValue.controlTotal).toBe('3150000.750');
  });

  it('fails a read whose rows do not: the difference is a finding, to the last place, and nothing is corrected', () => {
    const totals = [
      ...TOTALS.slice(0, 1),
      total('USD', 'fairValue', '3150000.76'),
      ...TOTALS.slice(2),
    ];
    const before = structuredClone(BOOK);
    const result = check(BOOK, totals);
    expect(result.fileFindings).toHaveLength(1);
    expect(result.fileFindings[0]).toMatchObject({
      ruleId: 'TH-TIE-01',
      severity: 'error',
      field: 'fairValue',
      expected: '3150000.76',
      actual: '3150000.75',
      message:
        "The rows in USD add up to 3150000.75 in fair value; the source's own total reads 3150000.76 (row 6): a difference of 0.01",
    });
    const usd = result.totals.find((entry) => entry.currency === 'USD');
    expect(usd?.fairValue).toEqual({
      sum: '3150000.75',
      controlTotal: '3150000.76',
      tie: 'differs',
      difference: '-0.01',
    });
    // The other totals still tie, and the rows are as they came.
    expect(usd?.cost.tie).toBe('tied');
    expect(result.totals.find((entry) => entry.currency === 'EUR')?.fairValue.tie).toBe('tied');
    expect(result.rows.map((checked) => checked.row)).toEqual(before);
    expect(result.rows.every((checked) => checked.findings.length === 0)).toBe(true);
  });

  it('shows the tail a spreadsheet leaves on a total as the difference it is', () => {
    const result = check([row()], [total('USD', 'fairValue', '1250000.5000000001')]);
    expect(result.fileFindings.map((finding) => finding.ruleId)).toEqual(['TH-TIE-01']);
    expect(result.totals[0]?.fairValue.difference).toBe('-0.0000000001');
  });

  it('holds a total with no rows of its currency to the same rule: the rows add up to nothing', () => {
    const noEur = check([row(), SILVERLINE], [total('EUR', 'fairValue', '0.00')]);
    expect(noEur.fileFindings).toEqual([]);
    expect(noEur.totals.map((entry) => [entry.currency, entry.rows, entry.fairValue.tie])).toEqual([
      ['EUR', 0, 'tied'],
      ['USD', 2, 'no_total'],
    ]);
    const missing = check([row(), SILVERLINE], [total('EUR', 'fairValue', '640000.00')]);
    expect(ids(missing.fileFindings)).toEqual(['TH-TIE-01']);
    expect(missing.totals[0]?.fairValue).toMatchObject({ sum: '0', difference: '-640000' });
  });
});

describe('TH-TIE-02: every total the template points to is there once, as a plain number', () => {
  const tie02 = (result: HoldingsCheck): string[] =>
    result.fileFindings
      .filter((finding) => finding.ruleId === 'TH-TIE-02')
      .map((finding) => finding.message);

  it('passes when each total is there once, and says nothing of a currency no row is in', () => {
    expect(tie02(check(BOOK, TOTALS))).toEqual([]);
    // A total row the template names and the workbook leaves out, for a currency with no rows.
    const result = check([row(), SILVERLINE], [...TOTALS.slice(0, 2), total('EUR', 'cost')]);
    expect(result.fileFindings).toEqual([]);
    expect(result.totals.map((entry) => entry.currency)).toEqual(['USD']);
  });

  it('fails a total that is not there, is there twice, is blank or is no number, and compares none of them', () => {
    const result = check(BOOK, [
      total('USD', 'cost'),
      total('USD', 'fairValue', '3150000.75', '3150000.75'),
      total('EUR', 'cost', null),
      total('EUR', 'fairValue', '640,000.00'),
    ]);
    expect(tie02(result)).toEqual([
      'The total of the cost in EUR is blank (row 6)',
      'The total of the fair value in EUR is not a plain number (row 6)',
      'The source holds no total of the cost in USD, which its template points to',
      'The source holds more than one total of the fair value in USD (row 6 and row 7)',
    ]);
    expect(result.fileFindings.every((finding) => finding.severity === 'error')).toBe(true);
    expect(result.fileFindings[1]).toMatchObject({ field: 'fairValue', actual: '640,000.00' });
    for (const entry of result.totals) {
      expect(entry.cost).toMatchObject({ tie: 'not_compared', controlTotal: null });
      expect(entry.fairValue).toMatchObject({ tie: 'not_compared', controlTotal: null });
      // The rows still add up: what could not be read is the source's total, not the sum.
      expect(entry.fairValue.sum).not.toBeNull();
    }
  });

  it('fails a total whose rows cannot be added up, and never compares it with a sum that left a row out', () => {
    const result = check([row({ fairValue: null }), SILVERLINE, HARBOR], TOTALS);
    expect(tie02(result)).toEqual([
      'The total of the fair value in USD was not compared: not every row in USD carries a plain number there',
    ]);
    const usd = result.totals.find((entry) => entry.currency === 'USD');
    expect(usd?.fairValue).toEqual({
      sum: null,
      controlTotal: '3150000.75',
      tie: 'not_compared',
      difference: null,
    });
    // The cost of the same rows, and the other currency, still tie.
    expect(usd?.cost.tie).toBe('tied');
    expect(result.totals.find((entry) => entry.currency === 'EUR')?.fairValue.tie).toBe('tied');
    expect(ids(result.rows[0]?.findings ?? [])).toEqual(['TH-REQ-06']);
  });

  it('says once that no total was compared while a row carries no currency code', () => {
    const one = check([row(), HARBOR, row({ rowNo: 9, currency: null })], TOTALS);
    expect(tie02(one)).toEqual([
      'No total was compared: 1 row carries no currency code, so no total can be added up',
    ]);
    for (const entry of one.totals) {
      expect(entry.cost).toMatchObject({ sum: null, tie: 'not_compared' });
      expect(entry.fairValue).toMatchObject({ sum: null, tie: 'not_compared' });
    }
    const two = check([row({ currency: 'usd' }), row({ rowNo: 3, currency: null })], TOTALS);
    expect(tie02(two)[0]).toContain('2 rows carry no currency code');
  });

  it('never ties a total with a row of another date, or of no readable date, in the sum (rule 10)', () => {
    // Without the off-date row the USD figures would tie exactly (the total includes it).
    const offDate = row({
      rowNo: 9,
      investmentNumber: 'INV-0099',
      periodEnd: '2025-09-30',
      cost: '0',
      fairValue: '0',
    });
    for (const odd of [
      offDate,
      { ...offDate, periodEnd: 'not a date' },
      { ...offDate, periodEnd: null },
    ]) {
      const result = check([...BOOK, odd], TOTALS);
      expect(tie02(result)[0]).toContain('1 row carries a date other than the date read');
      for (const entry of result.totals) {
        expect(entry.cost).toMatchObject({ sum: null, tie: 'not_compared' });
        expect(entry.fairValue).toMatchObject({ sum: null, tie: 'not_compared' });
      }
    }
    expect(tie02(check(BOOK, TOTALS))).toEqual([]);
  });
});

describe('a source that holds no total of its own, as every table', () => {
  it('shows "not tied to a total" for every currency and money field, with no finding', () => {
    const result = check(BOOK, null);
    expect(result.fileFindings).toEqual([]);
    for (const entry of result.totals)
      for (const field of [entry.cost, entry.fairValue]) {
        expect(field.tie).toBe('no_total');
        expect(HOLDINGS_TIE_WORDS[field.tie]).toBe('not tied to a total');
        expect(field.controlTotal).toBeNull();
        expect(field.sum).not.toBeNull();
      }
  });

  it('shows the same for a currency and a money field the template names no total for', () => {
    const result = check(BOOK, [total('USD', 'fairValue', '3150000.75')]);
    expect(result.fileFindings).toEqual([]);
    const tieOf = (currency: string): string[] => {
      const entry = result.totals.find((candidate) => candidate.currency === currency);
      return [entry?.cost.tie ?? '', entry?.fairValue.tie ?? ''];
    };
    expect(tieOf('USD')).toEqual(['no_total', 'tied']);
    expect(tieOf('EUR')).toEqual(['no_total', 'no_total']);
  });

  it('words each state of a tie-out in its own way', () => {
    expect(new Set(Object.values(HOLDINGS_TIE_WORDS)).size).toBe(4);
  });
});

describe('a figure that is not there is a finding and a blank, never a zero', () => {
  /** A small seeded generator (mulberry32), so the rows are the same on every run. */
  function seeded(seed: number): () => number {
    let state = seed;
    return () => {
      state = (state + 0x6d2b79f5) | 0;
      let t = Math.imul(state ^ (state >>> 15), 1 | state);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const random = seeded(34);
  const pick = <T>(values: readonly T[]): T => values[Math.floor(random() * values.length)] as T;
  const figure = (): string =>
    `${pick(['', '-'])}${Math.floor(random() * 1e9)}${pick(['', '.5', '.25', '.00'])}`;
  const CURRENCIES = ['USD', 'EUR', 'GBP'] as const;
  const someRow = (rowNo: number, overrides: Partial<HoldingsRow>): HoldingsRow =>
    row({
      rowNo,
      investmentNumber: `INV-${String(rowNo).padStart(4, '0')}`,
      currency: pick(CURRENCIES),
      cost: pick([figure(), figure(), null, 'n/a']),
      fairValue: figure(),
      ...overrides,
    });
  /**
   * What a missing figure looks like in a source: a column the row lacks, an empty cell, a cell of
   * spaces, or a cell that holds something other than a number.
   */
  const ABSENT = Symbol('the row lacks the column');
  const MISSING_CELLS: readonly (string | null | typeof ABSENT)[] = [
    ABSENT,
    null,
    '',
    '   ',
    'n/a',
    'TBD',
    '-',
    '1,5',
    '0,00',
  ];
  const table = teamHoldingsConfig.parse(committed('team_holdings_table.json')).source;
  const columns = holdingsColumns(table.layout);

  it('holds for 500 reads drawn at random, whichever money field is missing and however it is missing', () => {
    for (let read = 0; read < 500; read += 1) {
      const field = pick(['fairValue', 'cost'] as const);
      const missing = pick(MISSING_CELLS);
      const size = 1 + Math.floor(random() * 6);
      const at = Math.floor(random() * size);
      // The rows as a source gives them: text by column name, the missing cell as the source has it.
      const records = Array.from({ length: size }, (_, i) => {
        const cells = new Map<string, string | null>(
          HOLDINGS_FIELDS.map((name) => [columns[name], someRow(i + 1, {})[name]]),
        );
        if (i === at) {
          if (missing === ABSENT) cells.delete(columns[field]);
          else cells.set(columns[field], missing);
        }
        return cells;
      });
      const rows = holdingsRowsOf(records, table.layout);
      const target = rows[at]!;
      const result = check(rows, [total(target.currency ?? '', field, '0')]);
      const context = `read ${read}: ${field} of row ${target.rowNo} is ${String(missing)}`;

      // 1. A finding on the cell: required when it is blank, type when it is no number.
      const onCell = (result.rows[at]?.findings ?? []).filter((found) => found.field === field);
      const blank = typeof missing !== 'string' || missing.trim() === '';
      expect(onCell, context).toHaveLength(1);
      expect(onCell[0]?.ruleId.startsWith(blank ? 'TH-REQ-' : 'TH-TYPE-03'), context).toBe(true);
      expect(onCell[0]?.severity, context).toBe('error');

      // 2. The blank: the figure reads as nothing, which a page shows as the placeholder.
      expect(holdingsFigure(target[field]), context).toBeNull();
      expect(holdingsFigureText(target[field]), context).toBeNull();
      expect(target[field], context).not.toBe('0');

      // 3. Never a zero: the total the row belongs to is not calculable, and is not compared
      // with a total of zero as if the row had counted for nothing.
      const entry = result.totals.find((candidate) => candidate.currency === target.currency);
      expect(entry?.[field].sum, context).toBeNull();
      expect(entry?.[field].tie, context).toBe('not_compared');
      expect(entry?.[field].difference, context).toBeNull();
      expect(ids(result.fileFindings), context).toContain('TH-TIE-02');
      expect(ids(result.fileFindings), context).not.toContain('TH-TIE-01');
    }
  });

  it('tells a zero from a blank: a row of zero counts, a blank row stops the sum', () => {
    const zero = check([row({ fairValue: '0' }), SILVERLINE]);
    expect(zero.totals[0]?.fairValue.sum).toBe('1900000.25');
    expect(zero.rows[0]?.findings).toEqual([]);
    const blank = check([row({ fairValue: null }), SILVERLINE]);
    expect(blank.totals[0]?.fairValue.sum).toBeNull();
  });
});

describe('the rules that need the book', () => {
  it('are listed as "not checked in a live read", and none of them is run', () => {
    const result = check(BOOK, TOTALS);
    expect(HOLDINGS_NOT_CHECKED_WORDS).toBe('not checked in a live read');
    expect(result.notChecked).toEqual(HOLDINGS_BOOK_RULES);
    expect(result.notChecked.map((rule) => rule.id)).toEqual([
      'XREF-01',
      'XREF-02',
      'XREF-03',
      'XREF-04',
      'TIE-01',
      'TIE-03',
    ]);
    expect(result.checked.map((rule) => rule.id)).toEqual(
      [...HOLDINGS_ROW_RULES, ...HOLDINGS_TIE_RULES].map((rule) => rule.id),
    );
    expect([...result.checked, ...result.notChecked]).toEqual(HOLDINGS_RULES);
  });

  it("are the accounting import's own rules, by their ids and in their words", () => {
    for (const listed of HOLDINGS_BOOK_RULES) {
      const rule = ACCOUNTING_RULES.find((candidate) => candidate.id === listed.id);
      expect(rule, listed.id).toBeDefined();
      expect(listed).toEqual({
        id: rule?.id,
        category: rule?.category,
        severity: rule?.severity,
        title: rule?.title,
        needsBook: true,
      });
    }
    // The link to an investment on record and the tie to its Locked mark.
    expect(HOLDINGS_BOOK_RULES.map((rule) => rule.category)).toEqual([
      'cross_entity',
      'cross_entity',
      'cross_entity',
      'cross_entity',
      'totals_tie',
      'totals_tie',
    ]);
  });

  it('never put a finding on a live read: every finding is of a rule that was checked', () => {
    // Rows with something wrong in every cell, and totals with every kind of problem.
    const result = check(
      [
        row({ investmentNumber: null, companyName: null, vehicle: null, periodEnd: '2024-12-31' }),
        row({ rowNo: 3, currency: 'usd', cost: '-1', fairValue: 'n/a' }),
        row({ rowNo: 4 }),
        row({ rowNo: 5 }),
      ],
      [total('USD', 'cost'), total('USD', 'fairValue', null)],
    );
    const found = [...result.rows.flatMap((checked) => checked.findings), ...result.fileFindings];
    const checked = new Set(result.checked.map((rule) => rule.id));
    expect(found.length).toBeGreaterThan(6);
    for (const finding of found) expect(checked.has(finding.ruleId), finding.ruleId).toBe(true);
  });
});

describe('the made-up workbook example, read and checked end to end', () => {
  const source = teamHoldingsConfig.parse(committed('team_holdings_workbook.json'))
    .source as TeamHoldingsWorkbookSource;
  const template = source.template!;
  const sheet = [
    [
      'INV-0001',
      'Meridian Data Partners',
      'Synthetic Co-Invest Fund I',
      'Software',
      'USD',
      '1000000.00',
      '1250000.50',
      AS_OF,
    ],
    [
      'INV-0004',
      'Silverline Staffing Holdings',
      'Synthetic Co-Invest Fund I',
      'Services',
      'USD',
      '2000000.00',
      '1900000.25',
      AS_OF,
    ],
    [
      'INV-0021',
      'Harbor Logistics Group',
      'Synthetic Continuation Fund A',
      'Logistics',
      'EUR',
      '500000.00',
      '640000.00',
      AS_OF,
    ],
    ['', '', '', '', '', '', '', ''],
    ['', 'Total USD', '', '', '', '3000000.00', '3150000.75', ''],
    ['', 'Total EUR', '', '', '', '500000.00', '640000.00', ''],
  ];
  const read = (rows: readonly (readonly string[])[]): HoldingsCheck => {
    const { rows: holdings, controlTotals } = readHoldingsSheet(
      rows,
      template,
      source.layout,
      () => null,
    );
    return checkHoldings({
      rows: holdings,
      controlTotals,
      asOf: AS_OF,
      keyFields: holdingsKeyFields(source.layout),
    });
  };

  it('ties both currencies with no finding', () => {
    const result = read(sheet);
    expect(result.rows.map((checked) => checked.findings)).toEqual([[], [], []]);
    expect(result.fileFindings).toEqual([]);
    expect(
      result.totals.map((entry) => [entry.currency, entry.cost.tie, entry.fairValue.tie]),
    ).toEqual([
      ['EUR', 'tied', 'tied'],
      ['USD', 'tied', 'tied'],
    ]);
  });

  it('would count a total as a holding if the total rows were left in: they are not', () => {
    const result = read(sheet);
    // Three holdings, not five; and the sum is the holdings' own, not twice it.
    expect(result.rows).toHaveLength(3);
    expect(result.totals.find((entry) => entry.currency === 'USD')?.fairValue.sum).toBe(
      '3150000.75',
    );
  });

  it('shows a changed figure as a difference from the total the workbook still holds', () => {
    const changed = sheet.map((cells, i) =>
      i === 1 ? cells.map((cell, column) => (column === 6 ? '1900000.00' : cell)) : cells,
    );
    const result = read(changed);
    expect(ids(result.fileFindings)).toEqual(['TH-TIE-01']);
    expect(result.totals.find((entry) => entry.currency === 'USD')?.fairValue.difference).toBe(
      '-0.25',
    );
  });
});
