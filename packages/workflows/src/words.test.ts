import { describe, expect, it } from 'vitest';
import { WORD_ENDS, givenAway, namesHold, searchWords } from './words.js';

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

  it('finds a name written with accents by the plain letters, and the other way round', () => {
    const names = [
      'Soci\u00e9t\u00e9 Trial',
      'Wei\u00df & S\u00f8nner',
      'Example \u0141\u00f3d\u017a',
    ];
    for (const words of ['societe', 'SOCI\u00c9T\u00c9', 'weiss', 'sonner', 'lodz'])
      expect(namesHold(names, words), words).toBe(true);
    expect(namesHold(['Societe Trial'], 'soci\u00e9t\u00e9')).toBe(true);
    // Some files keep an accent as a sign of its own after its letter.
    expect(namesHold(['Socie\u0301te\u0301 Trial'], 'soci\u00e9t\u00e9')).toBe(true);
    expect(namesHold(['Soci\u00e9t\u00e9 Trial'], 'societa')).toBe(false);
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

describe('what a text gives away of a name behind a wall', () => {
  const open = ['Example Growth Partners III', 'Trial Harbor Clinics', 'Sample Foods', 'QRT-002'];
  const says = (text: string, behind = 'Quillon Harbor Partners'): boolean =>
    givenAway(text, [behind], open) !== undefined;

  it('is told by one word that no name in the open has, as people write it', () => {
    for (const text of ['Quillon', "Quillon's, what is late", 'To do for quillon', 'quil'])
      expect(says(text), text).toBe(true);
    expect(givenAway('Quillon', ['Sample Reef', 'Quillon Harbor Partners'], open)).toBe(
      'Quillon Harbor Partners',
    );
  });

  it('is told by words that stand together in no name in the open', () => {
    expect(says('Harbor partners')).toBe(true);
    expect(says('Harbor')).toBe(false);
    expect(says('Partners')).toBe(false);
    expect(says('Growth partners')).toBe(false);
  });

  it('is not told by a short beginning, and is by a short name', () => {
    expect(says('All of them', 'Alliance Works')).toBe(false);
    expect(says('Owl papers', 'Project Owl')).toBe(true);
    expect(says('Own papers', 'Project Owl')).toBe(false);
  });

  it('is not told by the little words that every sentence has', () => {
    for (const behind of ['House of Cedar', 'The Quillon Group', 'Cedar and Sons', 'At One Trial'])
      expect(says('What is due at the end of June, and to whom', behind), behind).toBe(false);
    expect(says('For the house', 'House of Cedar')).toBe(true);
    // Nor by the sign that something is somebody's, in the text and in the name.
    expect(says("The quarter's review", "Quillon's Trial Foods")).toBe(false);
    expect(says('The quarter\u2019s review', "Quillon's Trial Foods")).toBe(false);
    expect(says('Project S, what is late', 'Project S')).toBe(true);
    expect(says("Quillon's review", "Quillon's Trial Foods")).toBe(true);
  });

  it('is told by a name typed without its accents', () => {
    expect(says('Merieux, what is late', 'M\u00e9rieux Trial Foods')).toBe(true);
    expect(says('Mérieux', 'Me\u0301rieux Trial Foods')).toBe(true);
    expect(says('For the sale of Weiss', 'Wei\u00df Test Works')).toBe(true);
    // A word of a name in the open is one with an accent or without.
    expect(
      givenAway('Soci\u00e9t\u00e9', ['Soci\u00e9t\u00e9 Quillon'], ['Societe Trial']),
    ).toBeUndefined();
  });

  it('is told by nothing when the text has no word of it', () => {
    expect(says('Waiting for approval')).toBe(false);
    expect(says(' & ')).toBe(false);
    expect(givenAway('Quillon', [], open)).toBeUndefined();
  });
});
