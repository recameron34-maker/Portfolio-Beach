import { describe, expect, it } from 'vitest';
import type { PaperLine } from './paper.js';
import { quoteOf } from './quotes.js';

const lines = (...texts: string[]): PaperLine[] =>
  texts.map((text, index) => ({ page: 1, line: index + 1, text, cells: [] }));

describe('quoteOf', () => {
  it('runs from the label to the figure on its line', () => {
    const page = lines('  Contributions  2,000,000 3,000,000 18,420,000');
    const quote = quoteOf(page, [{ at: 0, text: 'Contributions', from: 2 }], 0, {
      from: 27,
      end: 36,
    });
    expect(quote).toBe('Contributions 2,000,000 3,000,000');
  });

  it('takes the line above in when the label starts there and nothing stands between', () => {
    const page = lines("Net increase in partners' capital", 'resulting from operations 870,000');
    const label = [
      { at: 0, text: "Net increase in partners' capital", from: 0 },
      { at: 1, text: 'resulting from operations', from: 0 },
    ];
    const figure = { from: 26, end: 33 };
    expect(quoteOf(page, label, 1, figure)).toBe(
      "Net increase in partners' capital resulting from operations 870,000",
    );
    const parted = lines(
      "Net increase in partners' capital 25,000",
      'resulting from operations 870,000',
    );
    expect(quoteOf(parted, label, 1, figure)).toBe('resulting from operations 870,000');
  });

  it('keeps the figure when the line is too long, and hides what is private', () => {
    const long = `${'A label that goes on and on '.repeat(8)}1,234`;
    const quote = quoteOf(lines(long), [{ at: 0, text: 'A label', from: 0 }], 0, {
      from: long.length - 5,
      end: long.length,
    });
    expect([...quote].length).toBeLessThanOrEqual(150);
    expect(quote.endsWith('on and on 1,234')).toBe(true);
    const mail = 'Contact someone@example.com for 1,234';
    expect(
      quoteOf(lines(mail), [{ at: 0, text: 'Contact', from: 0 }], 0, { from: 32, end: 37 }),
    ).toBe('Contact [redacted:email] for 1,234');
  });
});
