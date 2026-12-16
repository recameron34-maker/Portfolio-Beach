import { describe, expect, it } from 'vitest';
import {
  joinWords,
  overrideCommandRecord,
  overrideElementOf,
  overrideElementWords,
  overrideSinceGenerationRefusal,
} from './controls-override.js';

/*
 * The record of a command on one element of a package (docs/18 section 19), as the API and the
 * static preview build it for reportOverrideMachine: what the element names and how it reads.
 */

const MARKS = { realization: ['none', 'partial', 'full'] };

describe('the record of an override command', () => {
  it('names the kind and the position of an element, and nothing for a text that names none', () => {
    expect(overrideElementOf('realization:INV-0001')).toEqual({
      kind: 'realization',
      ref: 'INV-0001',
    });
    for (const text of ['INV-0001', 'Realization:INV-0001', 'realization:', 'realization:a/b'])
      expect(overrideElementOf(text), text).toBeNull();
    expect(overrideElementWords('realization:INV-0001')).toBe('the realization of INV-0001');
    expect(overrideElementWords('exit_route:INV-0002')).toBe('the exit route of INV-0002');
    expect(overrideElementWords('INV-0001')).toBe('an element of the package');
    expect(joinWords(['none', 'partial', 'full'], 'or')).toBe('none, partial or full');
    expect(joinWords(['a'])).toBe('a');
  });

  it("reads the package's state, whether its latest content holds the position, the marked list and the value", () => {
    const record = (over: Partial<Parameters<typeof overrideCommandRecord>[0]>) =>
      overrideCommandRecord({
        packageState: 'QAFailed',
        elementId: 'realization:INV-0001',
        positions: ['INV-0001', 'INV-0002'],
        marks: MARKS,
        value: 'full',
        ...over,
      });
    expect(record({})).toEqual({
      packageState: 'QAFailed',
      positionHeld: true,
      allowedValues: ['none', 'partial', 'full'],
      overrideValue: 'full',
      elementWords: 'the realization of INV-0001',
    });
    // No content holds no position; an unmarked kind has no list; a withdrawal asks no value.
    expect(record({ positions: null }).positionHeld).toBe(false);
    expect(record({ elementId: 'realization:INV-0003' }).positionHeld).toBe(false);
    expect(record({ elementId: 'INV-0001' }).positionHeld).toBe(false);
    expect(record({ marks: {} }).allowedValues).toBeNull();
    expect(record({ elementId: 'commentary:INV-0001' }).allowedValues).toBeNull();
    expect(record({ value: null }).overrideValue).toBeNull();
  });
});

describe('the refusal while an override is newer than the latest generation', () => {
  const names = new Map([['INV-0001', 'Tidewater Analytics']]);
  const companyOf = (ref: string): string | undefined => names.get(ref);

  it('names each box by its position as the package page does, and says who does what next', () => {
    expect(overrideSinceGenerationRefusal(['realization:INV-0001'], 'overrideQa', companyOf)).toBe(
      'The override of the realization box of INV-0001 Tidewater Analytics was set or withdrawn after the package was last generated, so no file shows the change yet. Investor relations entitled to this client must generate the package again. An approver can override the checks that still fail after that.',
    );
    // A position the caller has no company for is named by its number alone.
    expect(
      overrideSinceGenerationRefusal(
        ['realization:INV-0001', 'realization:INV-0002'],
        'submit',
        companyOf,
      ),
    ).toBe(
      'The overrides of the realization box of INV-0001 Tidewater Analytics and the realization box of INV-0002 were set or withdrawn after the package was last generated, so no file shows the change yet. The package must be sent back to Draft and generated again by investor relations entitled to this client. It can be submitted after that.',
    );
    // Another kind reads by its own words, and a text that names no element is still refused in words.
    expect(overrideSinceGenerationRefusal(['exit_route:INV-0002'], 'overrideQa')).toMatch(
      /^The override of the exit route of INV-0002 was set or withdrawn /,
    );
    expect(overrideSinceGenerationRefusal(['INV-0001'], 'overrideQa')).toMatch(
      /^The override of an element of the package was set or withdrawn /,
    );
  });

  it('is full sentences that name no key or code word', () => {
    for (const step of ['overrideQa', 'submit'] as const) {
      const sentence = overrideSinceGenerationRefusal(['realization:INV-0001'], step);
      expect(sentence).toMatch(/\.$/);
      expect(sentence).not.toMatch(/realization:|overrideQa|[a-z][A-Z]|_/);
    }
  });
});
