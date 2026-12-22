import { describe, expect, it } from 'vitest';
import { capitalStructure } from '@pb/contracts';
import type { CapitalStructure } from '@pb/contracts';
import { SECURITY_TYPE } from '@pb/validation';
import { MISSING } from '../../lib/format.js';
import {
  classId,
  classOf,
  COMMON,
  rightId,
  rightOf,
  saleFixture,
  SERIES_B,
  versionId,
} from './securities.fixtures.js';
import {
  changeRows,
  multipleOf,
  needsOf,
  payoffLine,
  rightsWords,
  saleRows,
  startWords,
  stopsSale,
} from './sale.js';

const CLASSES = [SERIES_B, COMMON];

describe('the fixture of a sale', () => {
  it('is what the API may answer', () => {
    expect(capitalStructure.parse(saleFixture())).toEqual(saleFixture());
  });
});

describe('who is paid what in a sale', () => {
  it('has a row for each class, with what comes first, what comes after and what is ours', () => {
    expect(saleRows(saleFixture(), CLASSES)).toEqual([
      {
        classId: classId(1),
        name: 'Series B Preferred',
        note: 'Converts into common',
        first: '$0.0M',
        rest: '$24.0M',
        payout: '$24.0M',
        each: '$12.00',
        ours: '$15.0M',
      },
      {
        classId: classId(2),
        name: 'Common',
        first: '$0.0M',
        rest: '$36.0M',
        payout: '$36.0M',
        each: '$6.00',
        ours: '$0.0M',
      },
    ]);
  });

  it('has none while the sale has no figures', () => {
    expect(
      saleRows(saleFixture({ sale: { ...saleFixture().sale, waterfall: null } }), CLASSES),
    ).toEqual([]);
  });

  it('gives our multiple, or says why there is none', () => {
    const of = (sale: Partial<CapitalStructure['sale']>) =>
      multipleOf({ ...saleFixture().sale, ...sale });
    expect(of({})).toEqual({ value: '1.20x', hint: 'What we receive over what we paid' });
    expect(of({ multiple: null, multipleReason: 'cost_not_recorded' })).toEqual({
      value: MISSING,
      hint: 'What our shares cost is not on record',
    });
    expect(of({ multiple: null, multipleReason: 'no_cost' })).toEqual({
      value: MISSING,
      hint: 'Our shares cost nothing',
    });
  });

  it('says where the equity value comes from', () => {
    expect(startWords(saleFixture())).toBe(
      'It starts at the equity value of the quarter ended Dec 31, 2024: enterprise value $75.0M less net debt $15.0M.',
    );
    const mark = saleFixture({
      sale: { ...saleFixture().sale, from: 'mark' },
      mark: { ...saleFixture().mark, periodEnd: '2024-12-31', mark: '12500000' },
    });
    expect(startWords(mark)).toBe(
      'It starts at the equity value at which our shares are worth the $12.5M they are valued at as of Dec 31, 2024.',
    );
    expect(startWords(saleFixture({ sale: { ...saleFixture().sale, from: 'asked' } }))).toBeNull();
    expect(
      startWords(saleFixture({ sale: { ...saleFixture().sale, from: null, value: null } })),
    ).toBe(
      'No quarter and no value of this position is on record to start from: type an equity value.',
    );
  });
});

describe('where the split of a sale changes', () => {
  it('says what changes at each point, and what we receive there', () => {
    expect(changeRows(saleFixture(), CLASSES)).toEqual([
      {
        value: '$20.0M',
        words: 'Series B Preferred is paid in full. Common starts to be paid.',
        ours: '$12.5M',
      },
      {
        value: '$50.0M',
        words:
          'Series B Preferred converts into common: above this it receives more that way. A share of common is paid $5.00 here.',
        ours: '$12.5M',
      },
    ]);
  });

  it('says when a warrant takes part and when a cap is reached', () => {
    const base = saleFixture();
    const [start, whole] = base.curve.points;
    const at = (changes: (typeof base.curve.points)[number]['changes']) =>
      changeRows(
        saleFixture({
          curve: { ...base.curve, points: [start!, { ...whole!, price: '5', changes }] },
        }),
        CLASSES,
      )[0]?.words;
    expect(at([{ code: 'takes_above', classId: classId(1), rank: null }])).toBe(
      'Series B Preferred starts to gain: a share of common is paid $5.00 here.',
    );
    expect(at([{ code: 'cap_reached', classId: classId(1), rank: null }])).toBe(
      'Series B Preferred reaches its cap.',
    );
  });
});

describe('the line of what we receive', () => {
  it('goes through every point of the curve and the sale itself, in order of value', () => {
    expect(payoffLine(saleFixture())).toEqual({
      x: ['$0.0M', '$20.0M', '$50.0M', '$60.0M', '$62.5M'],
      at: [0, 20000000, 50000000, 60000000, 62500000],
      values: [0, 12500000, 12500000, 15000000, 15625000],
      sale: 3,
    });
  });
  it('marks the sale where the curve has a point there already', () => {
    const sale = { ...saleFixture().sale, value: '50000000' };
    expect(payoffLine(saleFixture({ sale }))).toMatchObject({
      at: [0, 20000000, 50000000, 62500000],
      sale: 2,
    });
  });
  it('is not drawn from one point', () => {
    const base = saleFixture();
    expect(
      payoffLine(
        saleFixture({
          curve: { ...base.curve, points: base.curve.points.slice(0, 1) },
          sale: { ...base.sale, value: null, waterfall: null },
        }),
      ),
    ).toBeNull();
  });
});

describe('what a sale needs before it can be worked out', () => {
  const lacks = (over: Partial<CapitalStructure>): CapitalStructure =>
    saleFixture({ reason: 'term_missing', ...over });

  it('names each class once, with its gaps and the field its form opens at', () => {
    const answer = lacks({
      company: { ...saleFixture().company, withoutCount: [classId(2)] },
      missing: [{ record: 'class', key: classId(1), terms: ['dayCount', 'firstCompoundingDate'] }],
    });
    expect(needsOf(answer, CLASSES)).toEqual([
      {
        classId: classId(1),
        name: 'Series B Preferred',
        gaps: 'the day count and the first compounding date',
        versionId: versionId(1),
        beginAt: 'dayCount',
      },
      {
        classId: classId(2),
        name: 'Common',
        gaps: 'the number of shares outstanding',
        versionId: versionId(2),
        beginAt: 'sharesOutstanding',
      },
    ]);
  });

  it('gives a term in the first version, and a count in the one in effect', () => {
    const twice = { ...SERIES_B, versionId: versionId(9), firstVersionId: versionId(1) };
    const count = lacks({
      company: { ...saleFixture().company, withoutCount: [classId(1)] },
    });
    expect(needsOf(count, [twice])[0]).toMatchObject({ versionId: versionId(9) });
    const both = {
      ...count,
      missing: [{ record: 'class' as const, key: classId(1), terms: ['participation' as const] }],
    };
    expect(needsOf(both, [twice])[0]).toMatchObject({
      gaps: 'the number of shares outstanding and whether it shares in what is left',
      versionId: versionId(1),
    });
  });

  it('says what stops it that no form can mend', () => {
    const royalty = classOf({
      n: 7,
      shortName: 'Royalty Units',
      securityType: SECURITY_TYPE.other,
    });
    expect(
      stopsSale(lacks({ reason: 'instrument_not_modeled', notModeled: [classId(7)] }), [
        ...CLASSES,
        royalty,
      ]),
    ).toBe(
      'Royalty Units has terms of a kind a sale is not worked out for, so nobody can say here what is left for the others.',
    );
    expect(stopsSale(lacks({ reason: 'no_residual_holder' }), CLASSES)).toBe(
      'No class of common with shares outstanding is on record, so what is left after the others has nobody to go to.',
    );
    expect(stopsSale(lacks({ reason: 'term_missing' }), CLASSES)).toBeNull();
  });

  it('names the rights that change who is paid what', () => {
    const cls = {
      ...SERIES_B,
      rights: [
        rightOf({
          n: 1,
          rightType: 'right_type.catch_up',
          summary: 'Takes 20% after the preference.',
          affectsWaterfall: true,
        }),
        rightOf({ n: 2, affectsWaterfall: null, summary: 'Pays to play.' }),
      ],
    };
    expect(rightsWords([rightId(1), rightId(2)], [cls])).toEqual([
      {
        id: rightId(1),
        name: 'Series B Preferred',
        summary: 'Takes 20% after the preference.',
        isSaid: true,
      },
      { id: rightId(2), name: 'Series B Preferred', summary: 'Pays to play.', isSaid: false },
    ]);
  });
});
