import { describe, expect, it } from 'vitest';
import type { ClassOnRecord, Party, Position } from './model.js';
import { PositionClasses, classKey } from './security-classes.js';

/* Which class of shares a name means, and which it may well mean (decision 0041, D21). */

const party = (kind: Party['kind'], name: string): Party => ({
  kind,
  id: name,
  onRecord: true,
  facts: { [kind]: name },
  said: new Map(),
  name,
  sponsor: null,
  standsForFund: false,
});
const position: Position = {
  kind: 'investment',
  id: 'position',
  onRecord: true,
  facts: {},
  said: new Map(),
  number: 'SB-001',
  company: party('company', 'Trial Cedar Holdings'),
  vehicle: party('vehicle', 'Sample Beach Co-Invest I'),
  sponsor: party('sponsor', 'Example Growth Partners'),
  fund: null,
  commitment: null,
};
const onRecord = (name: string): ClassOnRecord => ({
  id: name,
  name,
  securityType: 'security_type.preferred',
  terms: [],
  movements: [],
  counts: [],
  rights: [],
});
const classesOf = (...names: string[]): PositionClasses =>
  new PositionClasses(position, { classes: names.map(onRecord), saidToBeAll: false });

describe('the name of a class', () => {
  it('is the same whatever its case, accents, spaces and punctuation', () => {
    const classes = classesOf('Series B-1 Preferred', 'Series B Preferred');
    for (const written of ['series b1 preferred', 'SERIES B 1 PREFERRED', '"Series B-1" Préferred'])
      expect(classes.named(written)?.cls.name).toBe('Series B-1 Preferred');
    expect(classKey('Series B-1 Preferred')).toBe('seriesb1preferred');
  });

  it('is another one with a plus, which is no punctuation there', () => {
    const classes = classesOf('Series A Preferred');
    expect(classes.named('Series A+ Preferred')).toBeNull();
    expect(classes.closeTo('Series A+ Preferred')).toEqual([]);
    expect(classesOf('Series A+').named('Series A +')?.cls.name).toBe('Series A+');
  });

  it('is close to one that only has the words every class has beside it', () => {
    const classes = classesOf('Series B Preferred', 'Series B-1 Preferred', 'Common');
    const close = (name: string): string[] => classes.closeTo(name).map(({ cls }) => cls.name);
    expect(close('Series B')).toEqual(['Series B Preferred']);
    expect(close('Class B Preferred Stock')).toEqual(['Series B Preferred']);
    expect(close('Common Shares')).toEqual(['Common']);
    expect(close('Series C Preferred')).toEqual([]);
    // The same name is no close one.
    expect(close('series b preferred')).toEqual([]);
  });

  it('of no class is answered with the ones there are', () => {
    const held = 'Trial Cedar Holdings in Sample Beach Co-Invest I has no class called';
    const add = 'add that class first, or in the same file.';
    expect(classesOf().hasNone('Common')).toBe(`${held} Common. None is on record yet: ${add}`);
    expect(classesOf('Series B Preferred').hasNone('Series B')).toBe(
      `${held} Series B. If Series B Preferred is meant, write it like that. If not, ${add}`,
    );
    expect(classesOf('Series B Preferred', 'Common').hasNone('Warrant')).toBe(
      `${held} Warrant. It has Series B Preferred and Common. Write one of those, or ${add}`,
    );
    // Asked for a class of the investment itself, that one is no answer.
    const alone = classesOf('Series B Preferred');
    expect(alone.hasNone('Common', alone.all[0])).toBe(
      `${held} Common. No other is on record yet: ${add}`,
    );
  });

  it('that a row opens is found by the rows after it', () => {
    const classes = classesOf();
    const opened = classes.open('Series C Preferred');
    expect(classes.named('SERIES C PREFERRED')).toBe(opened);
    expect(classes.byId(opened.cls.id)).toBe(opened);
    expect(opened.cls.onRecord).toBe(false);
  });
});
