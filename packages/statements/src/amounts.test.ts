import { describe, expect, it } from 'vitest';
import {
  amountAt,
  amountOf,
  decimalMarkOf,
  isStrongAmount,
  loneLead,
  opensAmount,
  seamsOf,
  tailAmount,
} from './amounts.js';

const EN = String.fromCharCode(0x2013);
const EM = String.fromCharCode(0x2014);
const MINUS = String.fromCharCode(0x2212);

/** What an amount says in one line: value, kind, currency, scale. */
const said = (text: string, mark: '.' | ',' = '.'): string | null => {
  const amount = amountOf(text, mark);
  if (amount === null) return null;
  const parts = [amount.value ?? 'nothing', amount.kind, amount.currency, amount.scale];
  return parts.filter((part) => part !== null && part !== 'plain').join(' ');
};

describe('amountOf', () => {
  it.each([
    ['1,234,567', '1234567'],
    ['1,234.50', '1234.50'],
    ['1234.5', '1234.5'],
    ['0.00', '0.00'],
    ['.5', '0.5'],
    ['$1,234', '1234 $'],
    ['$ 1,234', '1234 $'],
    ['US$1.2m', '1.2 USD millions'],
    ['USD 12.34 million', '12.34 USD millions'],
    ['1,234 USD', '1234 USD'],
    ['€12.5 bn', '12.5 EUR billions'],
    ['CHF 1’234’567.90', '1234567.90 CHF'],
    ["1'234'567", '1234567'],
    ['1‘234‘567', '1234567'],
    ['£250k', '250 GBP thousands'],
    ['1 234 567', '1234567'],
    ['12,34,567.00', '1234567.00'],
    ['+1,234', '1234'],
  ])('reads %s', (text, expected) => {
    expect(said(text)).toBe(expected);
  });

  it.each([
    ['(1,234)', '-1234'],
    ['($1,234.50)', '-1234.50 $'],
    ['$(1,234)', '-1234 $'],
    ['$ (1,234)', '-1234 $'],
    ['[1,234]', '-1234'],
    ['-1,234', '-1234'],
    ['-$1,234', '-1234 $'],
    [`${EN}1,234`, '-1234'],
    [`${MINUS}1,234`, '-1234'],
    ['1,234-', '-1234'],
    [`1,234.00${EN}`, '-1234.00'],
    ['(0.35)', '-0.35'],
    ['(0)', '0'],
  ])('reads %s as negative', (text, expected) => {
    expect(said(text)).toBe(expected);
  });

  it.each([
    ['62.50%', '0.6250 percent'],
    ['(12.5)%', '-0.125 percent'],
    ['(12.5%)', '-0.125 percent'],
    ['12.5 %', '0.125 percent'],
    ['100%', '1.00 percent'],
    ['7 percent', '0.07 percent'],
    ['1.85x', '1.85 multiple'],
    ['1.85 x', '1.85 multiple'],
    ['0.9X', '0.9 multiple'],
  ])('reads %s with its kind', (text, expected) => {
    expect(said(text)).toBe(expected);
  });

  it('reads a European paper by its own marks', () => {
    expect(said('1.234.567,89', ',')).toBe('1234567.89');
    expect(said('1.234', ',')).toBe('1234');
    expect(said('1,234', ',')).toBe('1.234');
    expect(said('12,5 %', ',')).toBe('0.125 percent');
    expect(said('1 234 567,00', ',')).toBe('1234567.00');
    expect(said('(1.234,00) €', ',')).toBe('-1234.00 EUR');
  });

  it('reads both marks in one figure whatever the paper does elsewhere', () => {
    expect(said('1.234,50', '.')).toBe('1234.50');
    expect(said('1,234.50', ',')).toBe('1234.50');
  });

  it.each(['-', EN, EM, '--', '$ -', `$${EM}`, '-%', `(${EM})`, 'n/a', 'N/A', 'n.m.', 'NM'])(
    'takes %s as nothing stated',
    (text) => {
      expect(amountOf(text, '.')).toMatchObject({ value: null });
    },
  );

  it('takes nil and -0- as nought, which is stated', () => {
    expect(said('nil')).toBe('0');
    expect(said('-0-')).toBe('0');
    expect(said('Nil')).toBe('0');
  });

  it('leaves a footnote mark after a figure out of it', () => {
    expect(said('1,234 (1)')).toBe('1234');
    expect(said('1,234*')).toBe('1234');
    expect(said('1,234(a)')).toBe('1234');
    expect(said(`1,234${String.fromCharCode(0xb2)}`)).toBe('1234');
    expect(said('(1,234) [2]')).toBe('-1234');
  });

  it.each([
    'June 30, 2026',
    '30.06.2026',
    '6/30/2026',
    '06-30-2026',
    '2Q26',
    '30th',
    '10-12',
    '10:30',
    '1.2.3',
    '1,2345,678',
    '0012345',
    '12 months',
    '3 and 4',
    'III',
    '',
    '(a)',
    '%',
    '$',
  ])('says "%s" is no amount', (text) => {
    expect(amountOf(text, '.')).toBeNull();
  });

  it('reads a comma with two figures after it as a decimal comma, for it can be nothing else', () => {
    expect(said('1,23')).toBe('1.23');
  });

  it('knows a figure only a figure can be from a plain whole number', () => {
    expect(amountOf('1,234', '.')).toMatchObject({ strong: true, places: 0 });
    expect(amountOf('12.40', '.')).toMatchObject({ strong: true, places: 2 });
    expect(amountOf('127', '.')).toMatchObject({ strong: false });
    expect(amountOf('2026', '.')).toMatchObject({ strong: false });
  });
});

describe('amountAt', () => {
  it('finds an amount inside a sentence and where it ends', () => {
    const text = 'Your portion of the call is $1,750,000. After this notice';
    const at = text.indexOf('$');
    const found = amountAt(text, at, '.');
    expect(found?.amount).toMatchObject({ value: '1750000', currency: '$' });
    expect(text.slice(at, found?.end)).toBe('$1,750,000');
  });
});

describe('tailAmount', () => {
  it.each([
    ['Capital contributions 1,234,567', 'Capital contributions', '1234567'],
    ['Net asset value: $1,234.50', 'Net asset value:', '1234.50'],
    ['Sponsor ownership 62.50%', 'Sponsor ownership', '0.6250'],
    ['Net gain (loss) (1,234)', 'Net gain (loss)', '-1234'],
    ['Amount due USD 12.34 million', 'Amount due', '12.34'],
    [`Distributions ${EM}`, 'Distributions', null],
    // A label as wide as its column runs into its figure.
    [
      'Unrealized appreciation (depreciation)1,973,806',
      'Unrealized appreciation (depreciation)',
      '1973806',
    ],
    [
      'Unrealized appreciation (depreciation)(113,050.00)',
      'Unrealized appreciation (depreciation)',
      '-113050.00',
    ],
    ['Net investment income$1,250', 'Net investment income', '1250'],
    ['Investment in Trial Cedar, Inc.$1,430.00', 'Investment in Trial Cedar, Inc.', '1430.00'],
    ['Investment in Trial Alder LLC51,517.00', 'Investment in Trial Alder LLC', '51517.00'],
  ])('parts %s', (text, label, value) => {
    const found = tailAmount(text, '.');
    expect(found?.label).toBe(label);
    expect(found?.amount.value).toBe(value);
    expect(text.slice(found?.at)).toBe(text.slice(label.length).trim());
  });

  it('takes a sign that touches the label for the start of the figure', () => {
    const tail = tailAmount('Return of capital - Sample Maple Logistics$ 147,164,050', '.');
    expect(tail?.label).toBe('Return of capital - Sample Maple Logistics');
    expect(tail?.amount).toMatchObject({ value: '147164050', currency: '$' });
    expect(tailAmount('Commitment in US$ 5,000,000', '.')?.label).toBe('Commitment in');
    // The "C" is the company's, and makes no Canadian dollars of them.
    const company = tailAmount('Investment in Trial Alder Foods LLC$192,409,720', '.');
    expect(company?.label).toBe('Investment in Trial Alder Foods LLC');
    expect(company?.amount).toMatchObject({ value: '192409720', currency: '$' });
    // The stop of a short form is no part of the figure behind it.
    const short = tailAmount('Return of capital - Trial Cedar Holdings, Inc.57,181,680', '.');
    expect(short?.label).toBe('Return of capital - Trial Cedar Holdings, Inc.');
    expect(short?.amount.value).toBe('57181680');
    expect(tailAmount('Reference No.57,181', '.')).toBeNull();
  });

  it('answers a plain whole number only as such, and nothing where no amount ends the text', () => {
    expect(tailAmount('Headcount 127', '.')?.amount.strong).toBe(false);
    expect(tailAmount('Example Growth Partners III', '.')).toBeNull();
    expect(tailAmount('at $1,234 a share', '.')).toBeNull();
    expect(tailAmount('Fund investments1234', '.')).toBeNull();
    expect(tailAmount('Unrealized gain (note 1)', '.')).toBeNull();
    expect(tailAmount('1,234', '.')).toBeNull();
    expect(tailAmount('for the quarter ended June 30, 2026', '.')?.amount.strong).toBe(false);
  });
});

describe('the shapes a line is parted by', () => {
  it('knows a whole amount and what opens one', () => {
    expect(isStrongAmount('1,234')).toBe(true);
    expect(isStrongAmount(EM)).toBe(true);
    expect(isStrongAmount('12')).toBe(false);
    expect(isStrongAmount('Fund III')).toBe(false);
    expect(opensAmount('1,234', '1,234')).toBe(true);
    expect(opensAmount('$', '$ 1,234')).toBe(true);
    expect(opensAmount('(1,234)', '1,234')).toBe(true);
    expect(opensAmount('€', '1.234,00')).toBe(false);
    expect(opensAmount('(1)', '1,234')).toBe(false);
    expect(opensAmount('(USD', '1,234')).toBe(true);
    expect(opensAmount('(approximately', '1,234')).toBe(false);
    // The sign behind an amount, with the stop or the comma of its sentence.
    expect(opensAmount('€.', '1.234,00')).toBe(false);
    expect(opensAmount('EUR,', '1,234')).toBe(false);
    expect(opensAmount('million', '12.5')).toBe(false);
    expect(opensAmount('567', '1 234')).toBe(false);
  });
});

describe('seamsOf', () => {
  /** The amounts a word of several is parted into, or the word itself. */
  const parted = (word: string): string[] =>
    [0, ...seamsOf(word)].map((from, index, all) => word.slice(from, all[index + 1]));

  it.each([
    ['$1,300,000.00$1,158,734.00', ['$1,300,000.00', '$1,158,734.00']],
    ['$1,300$1,158$1,016', ['$1,300', '$1,158', '$1,016']],
    ['US$1,300US$1,158', ['US$1,300', 'US$1,158']],
    ['1.300,00€1.158,73€', ['1.300,00€', '1.158,73€']],
    ['(1,234)(5,678)', ['(1,234)', '(5,678)']],
    ['($1,234)$5,678', ['($1,234)', '$5,678']],
    ['1,234(5,678)', ['1,234', '(5,678)']],
    ['11.3%12.4%', ['11.3%', '12.4%']],
    ['1.20x0.09x', ['1.20x', '0.09x']],
    ['11.3%$1,158,734', ['11.3%', '$1,158,734']],
  ])('parts %s where one amount ends and the next begins', (word, amounts) => {
    expect(parted(word)).toEqual(amounts);
  });

  it.each([
    '$1,300,000.00',
    '($1,300)',
    '-$1,300',
    '1,300,000€',
    '1,234(1)',
    '1,300.001,158.00',
    'A$1,300',
    'Fund(III)$1',
    '2025(3)',
    '$',
    '',
  ])('leaves %s as it is', (word) => {
    expect(parted(word)).toEqual([word]);
  });
});

describe('loneLead', () => {
  it('knows a sign that stands before its figure in a cell of its own', () => {
    expect(loneLead('$')).toEqual({ currency: '$', negative: false });
    expect(loneLead('-$')).toEqual({ currency: '$', negative: true });
    expect(loneLead('($')).toEqual({ currency: '$', negative: true });
    expect(loneLead('(')).toEqual({ currency: null, negative: true });
    expect(loneLead('USD')).toEqual({ currency: 'USD', negative: false });
    expect(loneLead('-')).toBeNull();
    expect(loneLead('$1')).toBeNull();
    expect(loneLead('')).toBeNull();
  });
});

describe('decimalMarkOf', () => {
  it('decides by the figures that can be written only one way', () => {
    expect(decimalMarkOf(['1,234,567', '12.5%'])).toBe('.');
    expect(decimalMarkOf(['1.234.567,89', '12,5 %'])).toBe(',');
    expect(decimalMarkOf(['1.234.567', '2.345.678'])).toBe(',');
    expect(decimalMarkOf(['1 234 567,00', '30.06.2026'])).toBe(',');
    expect(decimalMarkOf(['1,234', '5,678'])).toBe('.');
    expect(decimalMarkOf([])).toBe('.');
    expect(decimalMarkOf(['Section 3.3 of the agreement', '1.234,00', '2.000,00'])).toBe(',');
  });
});
