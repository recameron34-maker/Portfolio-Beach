import { describe, expect, it } from 'vitest';
import { WORD_ENDS, namesHold, searchWords } from './words.js';

describe('how a name is found by what a person types', () => {
  it('finds a word by how it begins, whatever its case', () => {
    expect(namesHold(['Example Growth Partners III'], 'grow')).toBe(true);
    expect(namesHold(['Example Growth Partners III'], 'EXAMPLE part')).toBe(true);
    expect(namesHold(['Example Growth Partners III'], 'rowth')).toBe(false);
  });

  it('needs every word, in whichever of the names it stands', () => {
    expect(
      namesHold(['Trial Cedar Holdings', null, 'Sample Beach Co-Invest I'], 'cedar beach'),
    ).toBe(true);
    expect(namesHold(['Trial Cedar Holdings'], 'cedar beach')).toBe(false);
  });

  it('ends a word at every sign, so a number and a name are found without theirs', () => {
    expect(namesHold(['INV-0012'], '0012')).toBe(true);
    expect(namesHold(['INV-0012'], 'inv-00')).toBe(true);
    expect(namesHold(["O'Hara & Sons (Trial)"], 'ohara')).toBe(false);
    expect(namesHold(["O'Hara & Sons (Trial)"], "o'hara trial")).toBe(true);
    expect(namesHold(['Quarterly_Report-Q3.pdf'], 'report q3 pdf')).toBe(true);
  });

  it('finds nothing for a search with no word in it', () => {
    expect(searchWords(' & - ')).toEqual([]);
    expect(namesHold(['Trial & Co.'], '&')).toBe(false);
    expect(namesHold([], 'trial')).toBe(false);
  });

  it('names each sign once', () => {
    expect(new Set(WORD_ENDS).size).toBe(WORD_ENDS.length);
  });
});
