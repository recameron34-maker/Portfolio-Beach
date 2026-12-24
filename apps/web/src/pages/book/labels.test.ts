import { describe, expect, it } from 'vitest';
import type { Principal } from '@pb/contracts';
import {
  CLOSING,
  givenOf,
  inUseLabel,
  LABELLED,
  labelOf,
  offLabel,
  papersOf,
  trialOf,
  UNFUNDED,
} from '../../test/fixtures-labels.js';
import {
  hiddenWords,
  labelName,
  leadOf,
  stepsOf,
  toRemember,
  trialWords,
  whichWords,
  whoWords,
} from './labels.js';

/* What the papers of a manager call a figure, in words (docs/18 section 29, decision 0041 D41). */

const ME = LABELLED.me.id;
const by = (...roles: Principal['roles']): Pick<Principal, 'userId' | 'roles'> => ({
  userId: ME,
  roles,
});
const steps = (...asked: Parameters<typeof stepsOf>): string[] =>
  stepsOf(...asked).map(
    ({ command, to, needsReason }) => `${command} to ${to}${needsReason ? ', with a reason' : ''}`,
  );

describe('what came of trying a label', () => {
  it('is said in the papers it was tried on', () => {
    expect(trialWords(trialOf())).toBe(
      'Tried on 5 papers of this manager: 2 that needed a hand read by itself now, 1 reads as before, 2 do not have its words.',
    );
    expect(trialWords(trialOf({ tried: 1, silent: 0, right: 1, same: 0 }))).toBe(
      'Tried on 1 paper of this manager: 1 that needed a hand reads by itself now.',
    );
  });

  it('says which could not be read again, and how many it was not tried on', () => {
    expect(trialWords(trialOf({ silent: 1, same: 3, unread: 1, beyond: 1200 }))).toBe(
      'Tried on 5 papers of this manager: 2 that needed a hand read by itself now, 3 read as before, 1 does not have its words. 1 paper could not be read again. 1,200 older ones were not tried.',
    );
    expect(trialWords(trialOf({ unread: 2, beyond: 1 }))).toContain(
      '2 papers could not be read again. 1 older one was not tried.',
    );
  });

  it('counts the papers whoever reads it may not open, and names none', () => {
    expect(hiddenWords(1)).toBe(
      'It would also give a figure that is not on record on 1 paper you may not open.',
    );
    expect(hiddenWords(3)).toContain('on 3 papers you may not open');
  });
});

describe('who stands behind a label', () => {
  it('is whoever proposed it, and whoever put it where it is', () => {
    expect(whoWords(labelOf())).toEqual(['Proposed by Robin Sample, Jul 14, 2026']);
    expect(whoWords(inUseLabel())).toEqual([
      'Proposed by Robin Sample, Jul 14, 2026',
      'Put in use by Avery Example, Jul 20, 2026',
    ]);
    expect(whoWords(offLabel())[1]).toBe('Taken out of use by Avery Example, Aug 3, 2026');
    expect(labelName(labelOf())).toBe('"Your interest stands at" for Example Growth Partners');
  });
});

describe('what a person may do with a label', () => {
  it('is what its table allows them, with a reason where it asks for one', () => {
    expect(steps(labelOf(), by('approver'))).toEqual([
      'approve to in_use',
      'turn_down to off, with a reason',
    ]);
    // Whoever proposed it takes it back, and says nothing.
    expect(steps(labelOf({ proposedBy: LABELLED.me }), by('operations'))).toEqual([
      'turn_down to off',
    ]);
    expect(steps(labelOf(), by('operations', 'deal_team'))).toEqual([]);
    expect(steps(labelOf({ proposedBy: LABELLED.me }), by('deal_team', 'approver'))).toEqual([
      'approve to in_use',
      'turn_down to off',
    ]);
    for (const role of ['operations', 'deal_team', 'approver'] as const)
      expect(steps(inUseLabel(), by(role))).toEqual(['switch_off to off, with a reason']);
    expect(steps(offLabel(), by('approver'))).toEqual(['switch_on to in_use']);
    expect(steps(offLabel(), by('operations'))).toEqual([]);
    for (const label of [labelOf(), inUseLabel(), offLabel()])
      expect(steps(label, by('auditor'))).toEqual([]);
  });
});

describe('what was given by hand of a paper', () => {
  const second = givenOf({ rowId: LABELLED.second });

  it('is asked about once for a manager, whatever number of accounts it was given on', () => {
    expect(toRemember([givenOf(), second, givenOf({ field: UNFUNDED })])).toEqual([
      { key: `${LABELLED.growth.id} value`, first: givenOf(), times: 2 },
      { key: `${LABELLED.growth.id} unfunded`, first: givenOf({ field: UNFUNDED }), times: 1 },
    ]);
    // The funds of two managers on one paper have words of their own.
    expect(toRemember([givenOf(), givenOf({ manager: LABELLED.harvest })])).toHaveLength(2);
  });

  it('stands with the label that was proposed for it, on whichever account that was', () => {
    const proposed = { ...second, remembered: labelOf() };
    for (const items of [
      [givenOf(), proposed],
      [proposed, givenOf()],
      [proposed, givenOf(), second],
    ])
      expect(toRemember(items)).toMatchObject([{ first: proposed, times: items.length }]);
  });
});

describe('how much of the papers needed a hand', () => {
  it('is said of all of them first, and of each manager by what it was', () => {
    expect(
      leadOf([
        papersOf(),
        papersOf({ paperKind: 'capital_call', papers: 1200, figures: 6000, byHand: 1 }),
        papersOf({ manager: LABELLED.harvest, papers: 1, figures: 9, byHand: 0, fields: [] }),
      ]),
    ).toBe('1,206 papers of 2 managers filled 6,057 fields, 5 of them by hand.');
    expect(leadOf([papersOf({ papers: 1, figures: 1, byHand: 0 })])).toBe(
      '1 paper of 1 manager filled 1 field, none of them by hand.',
    );
    expect(whichWords(papersOf())).toBe('Closing balance (3), Unfunded');
    expect(whichWords(papersOf({ fields: [{ ...CLOSING, times: 1200 }] }))).toBe(
      'Closing balance (1,200)',
    );
  });
});
