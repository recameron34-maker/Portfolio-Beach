import { describe, expect, it } from 'vitest';
import { dollarOf, moneyNote } from './scale.js';

const said = (text: string): string | null => {
  const note = moneyNote(text);
  return note === null ? null : `${note.currency ?? 'no currency'}, ${note.scale ?? 'no scale'}`;
};

describe('moneyNote', () => {
  it.each([
    ['US$ millions', 'USD, millions'],
    ['US$ thousands', 'USD, thousands'],
    ['EUR millions', 'EUR, millions'],
    ['$ in thousands', '$, thousands'],
    ['($ in millions)', '$, millions'],
    ['(in thousands)', 'no currency, thousands'],
    ['(in thousands of U.S. dollars)', 'USD, thousands'],
    ['Expressed in thousands of US dollars', 'USD, thousands'],
    ['(USD in thousands)', 'USD, thousands'],
    ['Amounts in USD thousands', 'USD, thousands'],
    ['Fund fair value and fund cost are in US dollars, millions; ownership is', 'USD, millions'],
    ['($000s)', '$, thousands'],
    ["$'000", '$, thousands'],
    ["(US$ '000)", 'USD, thousands'],
    ['€’000', 'EUR, thousands'],
    ['(000s)', 'no currency, thousands'],
    ["(000's omitted)", 'no currency, thousands'],
    ['USDm', 'USD, millions'],
    ['US$m', 'USD, millions'],
    ['$mm', '$, millions'],
    ['(USD mm)', 'USD, millions'],
    ['€m', 'EUR, millions'],
    ['£ million', 'GBP, millions'],
    ['LTM revenue (USD m)', 'USD, millions'],
    ['Net asset value ($k)', '$, thousands'],
    ['(in billions of euros)', 'EUR, billions'],
    ['Thousands', 'no currency, thousands'],
    ['US dollars', 'USD, no scale'],
    ['USD', 'USD, no scale'],
    ['(US$)', 'USD, no scale'],
    ['$', '$, no scale'],
    ['(expressed in US dollars)', 'USD, no scale'],
    ['Amounts are stated in US dollars.', 'USD, no scale'],
    ['All amounts in EUR', 'EUR, no scale'],
    ['Currency: GBP', 'GBP, no scale'],
    ['Reporting currency USD', 'USD, no scale'],
    ['Expressed in Swiss francs', 'CHF, no scale'],
    ['stated in Canadian dollars', 'CAD, no scale'],
    ['As of 30 June 2026, EUR in millions', 'EUR, millions'],
    ['Quarter ended June 30, 2026 | USD thousands', 'USD, thousands'],
    ['Units: Thousands', 'no currency, thousands'],
    ['Unit: USD thousands', 'USD, thousands'],
    ['Currency: US Dollar | Units: Thousands', 'USD, thousands'],
    ['Scale: millions', 'no currency, millions'],
    ['Rounded to the nearest thousand', 'no currency, thousands'],
    ['Reported in USD (000s)', 'USD, thousands'],
    ['(All dollar amounts in thousands)', '$, thousands'],
    ['Dollar amounts in millions, except per unit data', '$, millions'],
    ['(USD thousands, except percentages)', 'USD, thousands'],
    ['TEUR', 'EUR, thousands'],
    ['in kUSD', 'USD, thousands'],
    ['Net debt (MEUR)', 'EUR, millions'],
    ['T€', 'EUR, thousands'],
    ['CCY: USD', 'USD, no scale'],
    ['Curr. EUR', 'EUR, no scale'],
    ['Amounts shown in whole dollars', '$, no scale'],
  ])('reads %s', (text, expected) => {
    expect(said(text)).toBe(expected);
  });

  it.each([
    ['(EUR ‘000)', 'EUR, thousands'],
    ['US$‘000s', 'USD, thousands'],
    ['(‘000)', 'no currency, thousands'],
    ['£‘000', 'GBP, thousands'],
    ['in ‘000s', 'no currency, thousands'],
  ])('reads %s, with the quote a word processor sets before a word', (text, expected) => {
    expect(said(text)).toBe(expected);
  });

  it.each([
    ['EUR mln', 'EUR, millions'],
    ['US$ mil.', 'USD, millions'],
    ['(€ thsd.)', 'EUR, thousands'],
    ['EUR ths', 'EUR, thousands'],
    ['USDMM', 'USD, millions'],
    ['EUR in mio.', 'EUR, millions'],
    ['in Mio. €', 'EUR, millions'],
    ['(mln EUR)', 'EUR, millions'],
    ['M USD', 'USD, millions'],
    ['in T EUR', 'EUR, thousands'],
    ['MM€', 'EUR, millions'],
    ['(US Dollars, 000s)', 'USD, thousands'],
    ['($1,000s)', '$, thousands'],
    ["('000 USD)", 'USD, thousands'],
  ])('reads %s, a unit cut short', (text, expected) => {
    expect(said(text)).toBe(expected);
  });

  it.each([
    'LTM revenue rose to $41.2 million',
    'saving customers millions of dollars in fees each year across every market',
    'USD 12.34 million',
    '$1,000',
    'Contributions to date',
    '10 000',
    '000 000 000',
    '000 12',
    'a commitment of 25,000,000',
    'The dollar was weaker in the quarter',
    'one of several thousand units',
    'Class A units: 12 million',
    'Units outstanding',
    'MAPLE',
    'Total units: 1,234',
    'Class M USD hedged units',
    'Invested by a company in MN',
    '',
  ])('takes "%s" for no statement of how amounts are given', (text) => {
    expect(moneyNote(text)).toBeNull();
  });

  it('answers where the words stand, so a label can be read without them', () => {
    const text = 'LTM revenue (USD m)';
    const note = moneyNote(text)!;
    expect(text.slice(0, note.from).trim()).toBe('LTM revenue');
    expect(note.end).toBe(text.length);
  });
});

describe('dollarOf', () => {
  it('takes a bare dollar sign for the US dollar unless the paper names another alone', () => {
    expect(dollarOf(['Capital contributions $1,234'])).toBe('USD');
    expect(dollarOf(['All amounts in Canadian dollars', '$1,234'])).toBe('CAD');
    expect(dollarOf(['A$1,234', '$1,234'])).toBe('AUD');
    expect(dollarOf(['Canadian dollars', 'US dollars'])).toBe('USD');
  });
});
