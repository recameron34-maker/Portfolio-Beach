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
        each: { text: '$12.00' },
        ours: '$15.0M',
      },
      {
        classId: classId(2),
        name: 'Common',
        first: '$0.0M',
        rest: '$36.0M',
        payout: '$36.0M',
        each: { text: '$6.00' },
        ours: '$0.0M',
      },
    ]);
  });

  it('follows the order a sale pays them in, and puts a class no longer on record last', () => {
    const { sale } = saleFixture();
    const waterfall = sale.waterfall!;
    const [preferred, common] = waterfall.classes;
    const gone = { ...common!, classId: classId(9) };
    const answer = saleFixture({
      sale: { ...sale, waterfall: { ...waterfall, classes: [gone, common!, preferred!] } },
    });
    expect(saleRows(answer, [COMMON, SERIES_B]).map(({ name }) => name)).toEqual([
      'Series B Preferred',
      'Common',
      'A class no longer on record',
    ]);
  });

  it('says what one of them is paid: of a note its part of the face value, of a warrant by the warrant', () => {
    const { sale } = saleFixture();
    const waterfall = sale.waterfall!;
    const [first] = waterfall.classes;
    const each = (cls: typeof SERIES_B, perUnit: string) =>
      saleRows(
        saleFixture({
          sale: { ...sale, waterfall: { ...waterfall, classes: [{ ...first!, perUnit }] } },
        }),
        [cls],
      )[0]?.each;
    const note = (originalIssuePrice: string) =>
      classOf({ securityType: SECURITY_TYPE.loanNote, terms: { originalIssuePrice } });
    expect(each(note('1'), '1.1141')).toEqual({ text: '111.41%', sub: 'of face value' });
    expect(each(note('1000'), '1114.1')).toEqual({ text: '$1,114.10', sub: 'a note' });
    expect(each(classOf({ securityType: SECURITY_TYPE.warrant }), '2.5')).toEqual({
      text: '$2.50',
      sub: 'a warrant',
    });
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
      hint: 'What we paid is not on record',
    });
    expect(of({ multiple: null, multipleReason: 'no_cost' })).toEqual({
      value: MISSING,
      hint: 'What we hold cost nothing',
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
      // Also of a company that reports in another currency than the position is kept in.
    ).toBe('Nothing on record gives an equity value to start from: type one.');
  });
});

describe('where the split of a sale changes', () => {
  it('says what changes at each point, and what we receive there', () => {
    expect(changeRows(saleFixture(), CLASSES)).toEqual([
      {
        value: '$20.0M',
        words: 'Series B Preferred: paid in full. Common: paid from here on.',
        ours: '$12.5M',
      },
      {
        value: '$50.0M',
        words:
          'Series B Preferred: worth more converted into common above this. A share of common is paid $5.00 here.',
        ours: '$12.5M',
      },
    ]);
  });

  const at = (
    changes: CapitalStructure['curve']['points'][number]['changes'],
    classes = CLASSES,
  ): string | undefined => {
    const base = saleFixture();
    const [start, whole] = base.curve.points;
    return changeRows(
      saleFixture({
        curve: { ...base.curve, points: [start!, { ...whole!, price: '5', changes }] },
      }),
      classes,
    )[0]?.words;
  };

  it('says when a warrant takes part and when a cap is reached', () => {
    const over = (securityType: string) =>
      at(
        [{ code: 'takes_above', classId: classId(5), rank: null }],
        [...CLASSES, classOf({ n: 5, shortName: 'Class P', securityType })],
      );
    expect(over(SECURITY_TYPE.warrant)).toBe(
      'Class P: worth exercising above this. A share of common is paid $5.00 here.',
    );
    expect(over(SECURITY_TYPE.option)).toBe(over(SECURITY_TYPE.warrant));
    expect(over(SECURITY_TYPE.profitsInterest)).toBe(
      'Class P: takes part above this. A share of common is paid $5.00 here.',
    );
    expect(at([{ code: 'cap_reached', classId: classId(1), rank: null }])).toBe(
      'Series B Preferred: the cap is reached.',
    );
  });

  it('says of notes that they are repaid', () => {
    const notes = classOf({
      n: 1,
      shortName: 'Loan Notes',
      securityType: SECURITY_TYPE.loanNote,
    });
    expect(at([{ code: 'rank_whole', classId: null, rank: 1 }], [notes, COMMON])).toBe(
      'Loan Notes: repaid in full.',
    );
  });

  it('has no row for a company that is worth nothing: nobody is paid there', () => {
    const base = saleFixture();
    const [start, , , end] = base.curve.points;
    const changes = [
      { code: 'start' as const, classId: null, rank: null },
      { code: 'residual_starts' as const, classId: null, rank: null },
    ];
    expect(
      changeRows(
        saleFixture({ curve: { ...base.curve, points: [{ ...start!, changes }, end!] } }),
        CLASSES,
      ),
    ).toEqual([]);
  });
});

describe('the line of what we receive', () => {
  it('goes through every point of the curve and the sale itself, in order of value', () => {
    expect(payoffLine(saleFixture())).toEqual({
      x: ['$0', '$20.0M', '$50.0M', '$60.0M', '$62.5M'],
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
    expect(needsOf(answer, [SERIES_B, { ...COMMON, count: null }])).toEqual([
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
    const twice = {
      ...SERIES_B,
      versionId: versionId(9),
      firstVersionId: versionId(1),
      count: null,
    };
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

  it('asks for a new count of a class that grew by a dividend in shares since its last one', () => {
    const answer = lacks({ company: { ...saleFixture().company, withoutCount: [classId(1)] } });
    expect(needsOf(answer, CLASSES)[0]).toMatchObject({
      name: 'Series B Preferred',
      gaps: 'the number of shares outstanding now (it was last counted on Mar 31, 2022, and more were paid to us as a dividend since)',
      beginAt: 'sharesOutstanding',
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
