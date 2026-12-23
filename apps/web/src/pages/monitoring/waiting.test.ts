import { describe, expect, it } from 'vitest';
import type { UnderwritingHeld } from '@pb/contracts';
import { ApiError } from '../../api/client.js';
import { draftFixture, reunderwriteFixture } from '../deal/underwriting.fixtures.js';
import { waitingFixture } from './fixtures.js';
import {
  confirmAllLabel,
  confirmedWords,
  heldLines,
  leftOutWords,
  notConfirmed,
  planLabel,
  whatItIs,
} from './waiting.js';

const held = (...reasons: (UnderwritingHeld | null)[]) =>
  reasons.map((reason) => waitingFixture({ held: reason }));

describe('the words of the base cases that wait', () => {
  it('counts what is confirmed, and says when that is not the whole list', () => {
    expect(confirmAllLabel(30, 30)).toBe('Confirm all 30');
    expect(confirmAllLabel(28, 30)).toBe('Confirm 28 of 30');
    expect(leftOutWords(0)).toBeNull();
    expect(leftOutWords(1)).toBe('1 of the list is left out. The list says why.');
    expect(leftOutWords(2)).toBe('2 of the list are left out. The list says why.');
    expect(confirmedWords(held(null))).toBe('The base case of Meridian Data Partners is confirmed');
    expect(confirmedWords(held(null, null))).toBe('2 base cases confirmed');
  });

  it('says what moves on each case the reader cannot confirm, and nothing of a role', () => {
    expect(heldLines(held(null, 'role'))).toEqual([]);
    expect(heldLines(held('own_figures', 'own_figures'))).toEqual([
      'You entered the figures of all 2. A second person confirms them.',
    ]);
    expect(heldLines(held(null, 'own_figures', 'own_figures'))).toEqual([
      'You entered the figures of 2 of these. A second person confirms them.',
    ]);
    expect(heldLines(held(null, 'own_figures', 'no_source', 'plan_past_exit'))).toEqual([
      'You entered the figures of 1 of these. A second person confirms it.',
      '1 names no source. Open the investment and edit the draft: name its document, or say where the model is kept.',
      '1 has a year of the plan after the planned exit. Open the investment and correct one of the two dates.',
    ]);
    expect(heldLines(held('no_source', 'no_source'))[0]).toMatch(/^2 name no source\./);
  });

  it('does not count a list of one', () => {
    expect(heldLines(held('own_figures'))).toEqual([
      'You entered its figures. A second person confirms it.',
    ]);
    expect(heldLines(held('no_source'))[0]).toMatch(/^It names no source\./);
    expect(heldLines(held('plan_past_exit'))[0]).toMatch(/^It has a year of the plan after/);
  });

  it('says what a case would do to the one that stands', () => {
    expect(whatItIs(draftFixture())).toBeNull();
    expect(whatItIs(draftFixture({ kind: 'correction', version: 2 }))).toBe(
      'Corrects the case of Jun 30, 2021',
    );
    expect(whatItIs({ ...reunderwriteFixture(), kind: 'reunderwrite' })).toBe('A new underwriting');
  });

  it('says how much of a plan there is', () => {
    expect([0, 1, 4].map(planLabel)).toEqual(['No plan dates', '1 plan date', '4 plan dates']);
  });

  it('says of a list that is out of date that it was read again', () => {
    const refusal = (status: number, detail: string): ApiError =>
      new ApiError({
        type: 'https://portfolio-beach.example/problems/x',
        title: 'Refused',
        status,
        detail,
        request_id: 'test',
      });
    expect(notConfirmed(refusal(412, 'underwriting_case: the record changed'))).toBe(
      'Nothing was confirmed: a base case changed since you opened this list. It is up to date now, so look it over again.',
    );
    expect(
      notConfirmed(
        refusal(
          422,
          'underwriting_case: a case names its source. None was confirmed, because of the base case of SB-005',
        ),
      ),
    ).toMatch(/^Confirm: .*None was confirmed, because of the base case of SB-005\.?$/);
  });
});
