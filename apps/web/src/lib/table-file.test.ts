import { describe, expect, it } from 'vitest';
import { LISTS } from '@pb/contracts';
import { BOOK_KIND_ORDER, BOOK_KIND_SPECS } from '@pb/validation';
import { sheetNameProblem } from '@pb/xlsx';

/*
 * A file's second sheet has the name of its table (decision 0041, D31). The writer refuses a name
 * that Excel would not take, so one that is too long would be found by whoever presses the button.
 */
describe('the name of a sheet', () => {
  it('may be the title of any table that can be taken away', () => {
    const problems = Object.entries(LISTS).flatMap(([list, { title }]) => {
      const problem = sheetNameProblem(title);
      return problem === null ? [] : [`${list} ("${title}"): ${problem}`];
    });
    expect(problems).toEqual([]);
  });

  it('may be the plural of any kind of record, which is what its list is called', () => {
    for (const kind of BOOK_KIND_ORDER)
      expect(sheetNameProblem(BOOK_KIND_SPECS[kind].plural), kind).toBeNull();
  });
});
