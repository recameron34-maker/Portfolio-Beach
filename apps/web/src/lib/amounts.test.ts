import { describe, expect, it } from 'vitest';
import { amountsIn } from './amounts.js';
import { formatMoneyM, inItsCurrency, MISSING } from './format.js';

describe('the amounts of a page that is in one currency', () => {
  const euros = amountsIn('EUR');
  const dollars = amountsIn('USD');

  it('are written as before in US dollars', () => {
    expect(dollars.money('12500000')).toBe(formatMoneyM('12500000'));
    expect(dollars.words('Up $1.2M since Jun 30, 2025')).toBe('Up $1.2M since Jun 30, 2025');
    expect(dollars.unit).toBe('dollars');
    expect(dollars.sign).toBe('$');
  });

  it('name any other currency, in an amount and in words', () => {
    expect(euros.money('12500000')).toBe('EUR 12.5M');
    expect(euros.money(null)).toBe(MISSING);
    expect(euros.words('Up $1.2M since Jun 30, 2025, at $10.00 a share')).toBe(
      'Up EUR 1.2M since Jun 30, 2025, at EUR 10.00 a share',
    );
    expect(euros.unit).toBe('EUR');
    expect(euros.sign).toBe('EUR');
  });

  it('leave out the sign on the axis of a chart, whose subtitle names the currency', () => {
    expect(euros.axis(['$0', '$2.5M'])).toEqual(['0', '2.5M']);
    expect(dollars.axis(['$0', '$2.5M'])).toEqual(['$0', '$2.5M']);
    expect(`Locked versions only${euros.named}`).toBe('Locked versions only, in EUR');
    expect(`Locked versions only${dollars.named}`).toBe('Locked versions only');
  });

  it('turn every text of a cell', () => {
    expect(euros.cell({ text: '$4.0M', sub: 'of $5.0M', why: 'Known as $4.0M only' })).toEqual({
      text: 'EUR 4.0M',
      sub: 'of EUR 5.0M',
      why: 'Known as EUR 4.0M only',
    });
    expect(euros.cell({ text: '12' })).toEqual({ text: '12' });
  });
});

describe('a text written with the sign of the US dollar', () => {
  it('stays as it is in dollars', () => {
    expect(inItsCurrency('$0.05 on a dollar of earnings', 'USD')).toBe(
      '$0.05 on a dollar of earnings',
    );
  });

  it('is turned as a whole: the amounts, and the dollar that is counted by', () => {
    expect(inItsCurrency('$0.05 on a dollar of earnings', 'EUR')).toBe(
      'EUR 0.05 on 1 EUR of earnings',
    );
  });
});
