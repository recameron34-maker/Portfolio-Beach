import { describe, expect, it } from 'vitest';
import { securityPreference, waterfallOnDate } from '@pb/calc';
import type { PositionSecurityRecords, SecurityClassVersionRow, SecurityRightRow } from '@pb/db';
import { costOf, stackOn, unpaidSince, wordOnClasses } from './records.js';
import { noteLacks, settled, termsFromEachDay, termsOf } from './terms.js';
import type { Beside } from './terms.js';

/*
 * What a record leaves to its reader (docs/08 section 15, "What the words of a record settle"): the
 * terms carried from one version to the next, the terms the words of the sheet settle, the counts
 * put together class by class, notes counted by the note, and a cost nobody gave. Every class,
 * count and price here is made up.
 */

const COMMON = 'c-common';
const PREFERRED = 'c-preferred';
const NOTE = 'c-note';
const DAY = '2021-05-14';

const NO_TERMS = Object.fromEntries(
  Object.keys(termsOf({} as SecurityClassVersionRow)).map((term) => [term, null]),
);
type Stated = Partial<SecurityClassVersionRow>;
const version = (classId: string, effectiveFrom: string, terms: Stated = {}) =>
  ({
    ...NO_TERMS,
    id: `${classId}@${effectiveFrom}`,
    classId,
    effectiveFrom,
    nameInDocuments: classId,
    currency: 'USD',
    ...terms,
  }) as SecurityClassVersionRow;

/** Series B as the sheet's own example has it: $10.00, 1x of the issue price, 2:1, no dividend. */
const SERIES_B: Stated = {
  originalIssuePrice: '10.00',
  seniorityRank: 1,
  preferenceMultiple: '1',
  preferenceBase: 'preference_base.issue_price',
  participation: 'participation.none',
  dividendRate: '0',
  conversionPrice: '5.00',
};

interface Company {
  versions: SecurityClassVersionRow[];
  types?: Record<string, string>;
  counts?: [classId: string, day: string, outstanding: string, whole?: boolean][];
  held?: [classId: string, day: string, shares: string, cost: string | null, kind?: string][];
  all?: { complete: boolean; classIds: string[] };
  rights?: [classId: string, affects: boolean | null][];
}
const TYPES: Record<string, string> = {
  [COMMON]: 'security_type.common',
  [PREFERRED]: 'security_type.preferred',
  [NOTE]: 'security_type.shareholder_loan_note',
};
/** The records of a made-up position, as the queries of @pb/db give them: only what a rule reads. */
const company = (of: Company): PositionSecurityRecords =>
  ({
    classes: [...new Set(of.versions.map((v) => v.classId))].map((id) => ({
      id,
      shortName: id,
      securityType: of.types?.[id] ?? TYPES[id],
    })),
    versions: of.versions,
    rights: (of.rights ?? []).map(([securityClassId, affectsWaterfall], n) => ({
      id: `right-${String(n)}`,
      securityClassId,
      affectsWaterfall,
    })) as SecurityRightRow[],
    tables: (of.counts ?? []).map(([securityClassId, asOfDate, outstanding, whole], n) => ({
      table: {
        id: `table-${String(n)}`,
        asOfDate,
        isComplete: whole === true,
        reservedUnissuedOptions: whole === true ? '0' : null,
      },
      lines: [{ securityClassId, outstanding }],
    })),
    events: [],
    movements: (of.held ?? []).map(([securityClassId, movementDate, shares, cost, kind], n) => ({
      recordKey: `buy-${String(n)}`,
      securityClassId,
      movementDate,
      movementKind: `movement_kind.${kind ?? 'purchase'}`,
      heldVia: 'held_via.direct',
      shares,
      cost,
    })),
    vehicleInterests: [],
    classList:
      of.all === undefined ? null : { isComplete: of.all.complete, classIds: of.all.classIds },
  }) as unknown as PositionSecurityRecords;

describe('the terms from each day they changed', () => {
  it('a version that leaves a term out keeps what was stated before, and says which version said it', () => {
    const [first, second] = termsFromEachDay([
      version(PREFERRED, DAY, SERIES_B),
      version(PREFERRED, '2024-01-01', { seniorityRank: 2 }),
    ]);
    expect(first!.terms).toMatchObject({ seniorityRank: 1, originalIssuePrice: '10.00' });
    expect(second!.terms).toMatchObject({
      effectiveFrom: '2024-01-01',
      seniorityRank: 2,
      originalIssuePrice: '10.00',
      conversionPrice: '5.00',
      // What no version states stays missing: nothing usual is put in its place.
      dividendForm: null,
    });
    expect(second!.statedIn.seniorityRank).toBe(`${PREFERRED}@2024-01-01`);
    expect(second!.statedIn.originalIssuePrice).toBe(`${PREFERRED}@${DAY}`);
    expect(second!.statedIn).not.toHaveProperty('dividendForm');
  });

  it('a price and a ratio are two ways to say one thing: the later one ends the earlier', () => {
    const [, second] = termsFromEachDay([
      version(PREFERRED, DAY, SERIES_B),
      version(PREFERRED, '2024-01-01', { conversionRatioStated: '3' }),
    ]);
    expect(second!.terms).toMatchObject({ conversionPrice: null, conversionRatioStated: '3' });
  });

  it('an amount a share is not carried past a split: it meant another share', () => {
    const versions = [
      version(PREFERRED, DAY, SERIES_B),
      version(PREFERRED, '2024-01-01', { seniorityRank: 2 }),
    ];
    const [, second] = termsFromEachDay(versions, ['2023-06-30']);
    expect(second!.terms).toMatchObject({
      originalIssuePrice: null,
      conversionPrice: null,
      preferenceMultiple: '1',
      seniorityRank: 2,
    });
    // A split before the terms, or after the version, changes nothing of what is carried.
    for (const day of ['2020-06-30', '2024-06-30']) {
      expect(termsFromEachDay(versions, [day])[1]!.terms.originalIssuePrice).toBe('10.00');
    }
  });
});

describe('what the words of a record settle', () => {
  const ALONE: Beside = { common: null, onlyClaim: null };
  const read = (securityType: string, terms: Stated, beside = ALONE) =>
    settled({ id: PREFERRED, securityType }, termsOf(version(PREFERRED, DAY, terms)), beside);
  const preferred = 'security_type.preferred';

  it('a conversion price converts the class, divides its issue price, and is into the one common class', () => {
    const { terms, settled: why } = read(preferred, SERIES_B, { common: COMMON, onlyClaim: null });
    expect(terms).toMatchObject({
      convertible: true,
      conversionNumerator: 'conversion_numerator.issue_price',
      underlyingClassId: COMMON,
    });
    expect(why).toEqual([
      { term: 'convertible', by: 'has_conversion_terms' },
      { term: 'conversionNumerator', by: 'price_divides_the_issue_price' },
      { term: 'underlyingClassId', by: 'one_common_class' },
    ]);
    // On a preference of a stated amount, the price divides that amount.
    expect(
      read(preferred, {
        ...SERIES_B,
        preferenceBase: 'preference_base.stated_amount',
        preferenceStatedAmount: '1000',
      }).terms.conversionNumerator,
    ).toBe('conversion_numerator.stated_amount');
  });

  it('a ratio is the issue price over the conversion price, so it gives the price at which accrued dividends convert', () => {
    const ratio = {
      ...SERIES_B,
      conversionPrice: null,
      conversionRatioStated: '2',
      dividendRate: '0.08',
      accruedOnConversion: 'accrued_on_conversion.converts',
    };
    const { terms, settled: why } = read(preferred, ratio);
    expect(terms).toMatchObject({
      conversionPrice: '5',
      conversionRatioStated: '2',
      conversionNumerator: 'conversion_numerator.issue_price',
    });
    expect(why).toContainEqual({ term: 'conversionPrice', by: 'ratio_gives_the_price' });
    // On a stated amount it is that amount over the price.
    expect(
      read(preferred, {
        ...ratio,
        preferenceBase: 'preference_base.stated_amount',
        preferenceStatedAmount: '1000',
      }).terms,
    ).toMatchObject({
      conversionPrice: '500',
      conversionNumerator: 'conversion_numerator.stated_amount',
    });
    // Nothing accrued converts here, so the ratio says all there is to say.
    for (const other of [{ accruedOnConversion: null }, { originalIssuePrice: null }])
      expect(read(preferred, { ...ratio, ...other }).terms.conversionPrice).toBeNull();
  });

  it('what is stated is never touched, and with two classes of common the one it converts into is asked for', () => {
    const { terms, settled: why } = read(
      preferred,
      { ...SERIES_B, convertible: false },
      { common: COMMON, onlyClaim: PREFERRED },
    );
    expect(terms).toMatchObject({ convertible: false, underlyingClassId: null, seniorityRank: 1 });
    expect(why.map(({ term }) => term)).toEqual(['conversionNumerator']);
    expect(read(preferred, SERIES_B).terms.underlyingClassId).toBeNull();
  });

  it('a dividend that accrues to the preference is in it; one that does not carry forward is owed to nobody', () => {
    const accretes = read(preferred, {
      dividendRate: '0.08',
      dividendForm: 'dividend_form.pik_accrete',
    });
    expect(accretes.terms.accruedInPreference).toBe(true);
    // What happens to it on conversion is a term of its own: asked for, never assumed.
    expect(accretes.terms.accruedOnConversion).toBeNull();
    const lost = read(preferred, {
      dividendRate: '0.08',
      dividendForm: 'dividend_form.cash',
      dividendCumulative: false,
    });
    expect(lost.terms).toMatchObject({
      accruedInPreference: false,
      accruedOnConversion: 'accrued_on_conversion.forfeited',
    });
    const carried = read(preferred, {
      dividendRate: '0.08',
      dividendForm: 'dividend_form.cash',
      dividendCumulative: true,
    });
    expect(carried.terms.accruedInPreference).toBeNull();
    expect(carried.settled).toEqual([]);
    expect(
      read(preferred, {
        dividendRate: '0.08',
        dividendForm: 'dividend_form.cash',
        dividendCumulative: true,
        preferenceBase: 'preference_base.issue_price_and_accrued',
      }).terms.accruedInPreference,
    ).toBe(true);
  });

  it('the preference of a note is what it is repaid in a sale, where it says so of its interest too', () => {
    const repaid = (terms: Stated) =>
      read('security_type.shareholder_loan_note', { dividendRate: '0.10', ...terms }).terms
        .saleRepaymentMultiple;
    const onFace = { preferenceBase: 'preference_base.issue_price' };
    const onBoth = { preferenceBase: 'preference_base.issue_price_and_accrued' };
    expect(repaid({ preferenceMultiple: '1.5', ...onBoth })).toBe('1.5');
    // Once is once of both, whatever it is said to be on.
    expect(repaid({ preferenceMultiple: '1' })).toBe('1');
    expect(repaid({ preferenceMultiple: '1.000000', ...onFace })).toBe('1.000000');
    // 1.5 times the face amount and the interest once is not 1.5 times both, and nobody said which.
    expect(repaid({ preferenceMultiple: '1.5' })).toBeNull();
    expect(repaid({ preferenceMultiple: '1.5', ...onFace })).toBeNull();
    // With no interest there is nothing else it could be on.
    expect(repaid({ preferenceMultiple: '1.5', dividendRate: '0' })).toBe('1.5');
    expect(repaid({ preferenceMultiple: '1.5', dividendRate: '0', ...onFace })).toBe('1.5');
    // A note repaid nothing is none: what it is repaid is not said.
    expect(repaid({ preferenceMultiple: '0', ...onBoth })).toBeNull();
    // An amount of its own is another thing than its face amount.
    const stated = { preferenceBase: 'preference_base.stated_amount' };
    expect(repaid({ preferenceMultiple: '1', dividendRate: '0', ...stated })).toBeNull();
  });

  it('a convertible note converts in a sale at its price, or at what its ratio makes of its face amount', () => {
    const note = 'security_type.convertible_note';
    expect(read(note, { conversionPrice: '4' }).terms).toMatchObject({
      convertible: true,
      saleConversionPrice: '4',
    });
    expect(
      read(note, { conversionRatioStated: '250', originalIssuePrice: '1000' }).terms
        .saleConversionPrice,
    ).toBe('4');
    expect(read(note, { conversionRatioStated: '250' }).terms.saleConversionPrice).toBeNull();
  });

  it('the one class with a claim comes first; a warrant is over the one common class', () => {
    expect(
      read(preferred, { ...SERIES_B, seniorityRank: null }, { common: null, onlyClaim: PREFERRED })
        .terms.seniorityRank,
    ).toBe(1);
    const warrant = read(
      'security_type.warrant',
      { exercisePrice: '0.01' },
      { common: COMMON, onlyClaim: null },
    );
    expect(warrant.terms.underlyingClassId).toBe(COMMON);
    const profits = read('security_type.profits_interest', { exercisePrice: '12' });
    expect(profits.terms.participationThreshold).toBe('12');
  });

  it('a note asks for its face amount, and for what its interest does when it converts', () => {
    const lacks = (kind: string, terms: Stated) => noteLacks(kind, read(kind, terms).terms);
    expect(lacks('security_type.shareholder_loan_note', {})).toEqual(['originalIssuePrice']);
    expect(
      lacks('security_type.convertible_note', {
        originalIssuePrice: '1000',
        conversionPrice: '4',
        dividendRate: '0.06',
      }),
    ).toEqual(['accruedOnConversion']);
    expect(
      lacks('security_type.convertible_note', {
        originalIssuePrice: '1000',
        conversionPrice: '4',
        dividendRate: '0',
      }),
    ).toEqual([]);
    expect(lacks(preferred, {})).toEqual([]);
  });
});

describe('the counts of a company, put together class by class', () => {
  const versions = [version(COMMON, '2019-03-01'), version(PREFERRED, DAY, SERIES_B)];
  const counts: Company['counts'] = [
    [COMMON, '2019-03-01', '5000000'],
    [PREFERRED, DAY, '1250000'],
  ];
  const held: Company['held'] = [[PREFERRED, DAY, '1250000', '12500000']];
  const all = { complete: true, classIds: [COMMON, PREFERRED] };
  const at = (records: PositionSecurityRecords, value: string, asOf = '2026-09-30') =>
    waterfallOnDate({ ...stackOn(records, asOf).input, value });

  it('the latest count of each class, and the whole company once a person says these are all the classes', () => {
    const silent = company({ versions, counts, held });
    expect(at(silent, '60000000').reason).toBe('stack_incomplete');
    expect(stackOn(silent, '2026-09-30').counts.withoutCount).toEqual([]);

    const said = company({ versions, counts, held, all });
    // At 5.00 a common share, 37.5m, the class is paid the same either way. Below, its 12.5m; above,
    // a third of the company: 2,500,000 of the 7,500,000 common shares there would be.
    expect(at(said, '20000000').ourPayout!.toFixed()).toBe('12500000');
    expect(at(said, '60000000').ourPayout!.toFixed()).toBe('20000000');
    expect(at(said, '60000000').converted).toEqual([PREFERRED]);
  });

  it('a class added since a person said so ends their word, and one with no count is named', () => {
    const later = company({
      versions: [...versions, version('c-new', '2025-01-01', SERIES_B)],
      types: { ...TYPES, 'c-new': 'security_type.preferred' },
      counts,
      held,
      all,
    });
    expect(wordOnClasses(later)).toEqual({ complete: false, addedSince: ['c-new'] });
    expect(at(later, '60000000').reason).toBe('stack_incomplete');
    expect(stackOn(later, '2026-09-30').counts.withoutCount).toEqual(['c-new']);
    // On a date before its terms the new class is not in the company, so it is not asked for.
    expect(stackOn(later, '2024-12-31').counts.withoutCount).toEqual([]);
  });

  it('a later count of one class leaves the others as they were counted', () => {
    const records = company({
      versions,
      counts: [...counts, [COMMON, '2025-06-30', '7500000']],
      held,
      all,
    });
    // 60m over 10,000,000 common shares, 2,500,000 of them ours.
    expect(at(records, '60000000').ourPayout!.toFixed()).toBe('15000000');
    // A year before, the earlier count stands.
    expect(at(records, '60000000', '2025-06-29').ourPayout!.toFixed()).toBe('20000000');
    expect([...stackOn(records, '2026-09-30').counts.countedOn]).toEqual([
      [COMMON, '2025-06-30'],
      [PREFERRED, DAY],
    ]);
  });

  it('after a table of the whole company, a class counted later is added to it, and one that came later needs its own count', () => {
    const whole: Company['counts'] = [[COMMON, '2022-01-01', '5000000', true]];
    const newer = [version(COMMON, '2019-03-01'), version(PREFERRED, '2023-05-14', SERIES_B)];
    const counted = company({
      versions: newer,
      counts: [...whole, [PREFERRED, '2023-05-14', '1250000']],
      held: [[PREFERRED, '2023-05-14', '1250000', '12500000']],
    });
    expect(at(counted, '60000000').ourPayout!.toFixed()).toBe('20000000');
    // The table could have listed a class that was there on its day: it had none.
    const listed = company({
      versions: [...newer, version('c-old', '2020-01-01')],
      types: { ...TYPES, 'c-old': 'security_type.common' },
      counts: [...whole, [PREFERRED, '2023-05-14', '1250000']],
      held,
    });
    const { byUnit } = stackOn(listed, '2026-09-30');
    expect(byUnit.tables[0]!.lines.find((line) => line.classId === 'c-old')!.outstanding).toBe('0');
  });

  it('two counts of one day are both read, one of them of the whole company or not', () => {
    const records = company({
      versions,
      counts: [
        [COMMON, DAY, '5000000', true],
        [PREFERRED, DAY, '1250000'],
      ],
      held,
    });
    expect(at(records, '60000000').ourPayout!.toFixed()).toBe('20000000');
  });

  it('a preference of nought is nought of anything: nobody is asked what it is on', () => {
    const none = { ...SERIES_B, preferenceMultiple: '0', preferenceBase: null };
    const answer = at(
      company({
        versions: [version(COMMON, DAY), version(PREFERRED, DAY, none)],
        counts,
        held,
        all,
      }),
      '60000000',
    );
    expect(answer.reason).toBeNull();
  });

  it('a right that changes who is paid what stops the answer, said or not said, and can be left out', () => {
    for (const affects of [true, null]) {
      const records = company({ versions, counts, held, all, rights: [[PREFERRED, affects]] });
      expect(at(records, '60000000').reason).toBe('right_not_modeled');
      const without = stackOn(records, '2026-09-30', { leaveRightsOut: true });
      expect(waterfallOnDate({ ...without.input, value: '60000000' }).reason).toBeNull();
      expect(without.rights).toHaveLength(1);
    }
    const harmless = company({ versions, counts, held, all, rights: [[PREFERRED, false]] });
    expect(at(harmless, '60000000').reason).toBeNull();
  });
});

describe('notes, counted by the note', () => {
  /** 4,000 notes of 1,000 each at 10% simple from the day they were issued, repaid once, and common. */
  const LOAN: Stated = {
    originalIssuePrice: '1000',
    seniorityRank: 1,
    preferenceMultiple: '1',
    dividendRate: '0.10',
    dividendForm: 'dividend_form.pik_accrete',
    compounding: 'compounding.none',
    dayCount: 'day_count.actual_365',
    accrualStartDate: '2024-01-01',
  };
  const records = (loan: Stated) =>
    company({
      versions: [version(COMMON, '2024-01-01'), version(NOTE, '2024-01-01', loan)],
      counts: [
        [COMMON, '2024-01-01', '1000000'],
        [NOTE, '2024-01-01', '4000'],
      ],
      held: [[NOTE, '2024-01-01', '1000', '1000000']],
      all: { complete: true, classIds: [COMMON, NOTE] },
    });

  it('4,000 notes of 1,000 are owed 4.4m after a year at 10%, and the answer comes back by the note', () => {
    // 365 days from 2024-01-01 is 2024-12-31.
    const stack = stackOn(records(LOAN), '2024-12-31');
    const answer = waterfallOnDate({ ...stack.input, value: '10000000' });
    const note = stack.inUnits(answer.classes.find((row) => row.classId === NOTE)!);
    expect(note.payout.toFixed()).toBe('4400000');
    expect(note.units.toFixed()).toBe('4000');
    expect(note.perUnit.toFixed()).toBe('1100');
    expect(note.claim!.toFixed()).toBe('1100');
    expect(note.ours!.toFixed()).toBe('1000');
    expect(note.ourPayout!.toFixed()).toBe('1100000');
    // Common is not touched: 5.6m over a million shares.
    const common = stack.inUnits(answer.classes.find((row) => row.classId === COMMON)!);
    expect(common.perUnit.toFixed()).toBe('5.6');
  });

  it('repaid 1.5 times: of what is asked for, unless the record says it or there is no interest', () => {
    const asked = (loan: Stated) => {
      const stack = stackOn(records({ ...LOAN, preferenceMultiple: '1.5', ...loan }), '2024-12-31');
      const answer = waterfallOnDate({ ...stack.input, value: '10000000' });
      const note = answer.classes.find((row) => row.classId === NOTE);
      return {
        reason: answer.reason,
        terms: stack.lacking(answer.missing).flatMap((row) => row.terms),
        payout: note?.payout.toFixed() ?? null,
      };
    };
    const onFace = { preferenceBase: 'preference_base.issue_price' };
    expect(asked({})).toEqual({
      reason: 'term_missing',
      terms: ['saleRepaymentMultiple'],
      payout: null,
    });
    // 1.5 times 4m and the 400,000 of interest.
    const onBoth = { preferenceBase: 'preference_base.issue_price_and_accrued' };
    expect(asked(onBoth)).toMatchObject({ reason: null, payout: '6600000' });
    expect(asked({ dividendRate: '0' })).toMatchObject({ reason: null, payout: '6000000' });
    // On its face amount with interest on top, and on an amount of its own: said, and no rule repays it.
    const noRule = { reason: 'instrument_not_modeled', terms: [], payout: null };
    expect(asked(onFace)).toEqual(noRule);
    expect(
      asked({
        preferenceMultiple: '1',
        preferenceBase: 'preference_base.stated_amount',
        preferenceStatedAmount: '1100',
      }),
    ).toEqual(noRule);
    // What such a note lacks beside it is asked for, and not what it is repaid.
    expect(asked({ ...onFace, originalIssuePrice: null })).toEqual({
      reason: 'term_missing',
      terms: ['originalIssuePrice'],
      payout: null,
    });
    expect(asked({ ...onFace, dividendRate: null })).toEqual({
      reason: 'term_missing',
      terms: ['dividendRate'],
      payout: null,
    });
  });

  it('repaid nothing is no note: what it is repaid is asked for', () => {
    const stack = stackOn(records({ ...LOAN, preferenceMultiple: '0' }), '2024-12-31');
    const answer = waterfallOnDate({ ...stack.input, value: '10000000' });
    expect(answer.reason).toBe('term_missing');
    expect(stack.lacking(answer.missing)).toEqual([
      { record: 'class', key: NOTE, terms: ['saleRepaymentMultiple'] },
    ]);
  });

  it('with no face amount nothing is worked out, and that is what is asked for', () => {
    const { originalIssuePrice: _price, ...without } = LOAN;
    const stack = stackOn(records(without), '2024-12-31');
    const answer = waterfallOnDate({ ...stack.input, value: '10000000' });
    expect(answer.reason).toBe('term_missing');
    expect(stack.lacking(answer.missing)).toEqual([
      { record: 'class', key: NOTE, terms: ['originalIssuePrice'] },
    ]);
    // What it lacks beside it is still named.
    const { preferenceMultiple: _multiple, ...bare } = without;
    const barer = stackOn(records(bare), '2024-12-31');
    expect(
      barer.lacking(waterfallOnDate({ ...barer.input, value: '1' }).missing)[0]!.terms,
    ).toEqual(['originalIssuePrice', 'saleRepaymentMultiple']);
  });
});

describe('a dividend paid in shares', () => {
  /**
   * 1,000.00 a share at 8% a year, 2% paid in shares each quarter: 100,000 of them, 10,000 ours, are
   * 117,166 and 11,716 after eight quarters, by the company's own count.
   */
  const PAID_IN_SHARES: Stated = {
    originalIssuePrice: '1000',
    seniorityRank: 1,
    preferenceMultiple: '1',
    preferenceBase: 'preference_base.issue_price_and_accrued',
    participation: 'participation.none',
    dividendRate: '0.08',
    dividendCumulative: true,
    dividendForm: 'dividend_form.pik_shares',
    compounding: 'compounding.quarterly',
    dayCount: 'day_count.actual_365',
    accrualStartDate: '2023-06-30',
    firstCompoundingDate: '2023-09-30',
    convertible: false,
  };
  const [START, COUNTED] = ['2023-06-30', '2025-06-30'];
  type Figures = Required<Pick<Company, 'counts' | 'held'>>;
  const records = ({ counts, held }: Figures, terms: Stated = {}) =>
    company({
      versions: [
        version(COMMON, START),
        version(PREFERRED, START, { ...PAID_IN_SHARES, ...terms }),
      ],
      counts: [[COMMON, START, '1000000'], ...counts],
      held,
      all: { complete: true, classIds: [COMMON, PREFERRED] },
    });
  /** What the class, one share of it and ours are paid in a sale at 200m, or why nobody can say. */
  const sold = (of: PositionSecurityRecords, asOf: string) => {
    const stack = stackOn(of, asOf);
    const { reason, classes, ourPayout } = waterfallOnDate({ ...stack.input, value: '200000000' });
    const paid = classes.find((row) => row.classId === PREFERRED);
    return reason ?? [paid?.payout, paid?.perUnit, ourPayout].map((figure) => figure?.toFixed());
  };
  const FIRST: Figures = {
    counts: [[PREFERRED, START, '100000']],
    held: [[PREFERRED, START, '10000', '10000000']],
  };
  const BOTH: Figures = {
    counts: [...FIRST.counts, [PREFERRED, COUNTED, '117166']],
    held: [...FIRST.held, [PREFERRED, COUNTED, '1716', '0', 'pik_shares']],
  };

  it('is in a later count of the shares: it is not owed again on top of them', () => {
    expect(sold(records(BOTH), COUNTED)).toEqual(['117166000', '1000', '11716000']);
    // The quarter after that count is owed as it goes: 46 of its 92 days, and then all of it.
    expect(sold(records(BOTH), '2025-08-15')).toEqual(['118337660', '1010', '11833160']);
    expect(sold(records(BOTH), '2025-09-30')).toEqual(['119509320', '1020', '11950320']);
  });

  it('is in a count made inside a quarter, which is owed as it goes', () => {
    const { held } = BOTH;
    const later = records({ counts: [[PREFERRED, '2025-07-20', '117166']], held });
    expect(sold(later, '2025-08-15')).toEqual(['118337660', '1010', '11833160']);
  });

  it('is owed for every quarter since the only count there is', () => {
    expect(sold(records(FIRST), COUNTED)).toEqual(['116000000', '1160', '11600000']);
    // A count of the day it starts to accrue holds none of it.
    expect(sold(records(FIRST), START)).toEqual(['100000000', '1000', '10000000']);
  });

  it('asks for a count when ours have grown by it since the last one', () => {
    const { counts } = FIRST;
    const stale = records({ counts, held: BOTH.held });
    expect(sold(stale, COUNTED)).toBe('stack_incomplete');
    expect(stackOn(stale, COUNTED).counts.withoutCount).toEqual([PREFERRED]);
    // What one of them is owed is known all the same: each was paid up to that day.
    const { classes, events } = stackOn(stale, COUNTED).input;
    const { versions } = classes.find(({ id }) => id === PREFERRED)!;
    expect(securityPreference({ asOf: COUNTED, versions, events }).value?.toFixed()).toBe('1000');
    // The day before that dividend, the count still stands.
    expect(sold(stale, '2025-06-29')).not.toBe('stack_incomplete');
    // Shares we bought since are no sign that the class has more of them.
    const bought = records({
      counts,
      held: [...FIRST.held, [PREFERRED, COUNTED, '500', '500000']],
    });
    expect(sold(bought, COUNTED)).toEqual(['116000000', '1160', '12180000']);
  });

  it('that names no period is not worked out once the shares are counted again', () => {
    const terms = { compounding: 'compounding.none', firstCompoundingDate: null };
    expect(sold(records(BOTH, terms), COUNTED)).toBe('instrument_not_modeled');
  });

  it('is the same for notes paid in more notes', () => {
    const of = company({
      versions: [
        version(COMMON, START),
        version(NOTE, START, { ...PAID_IN_SHARES, preferenceBase: null, participation: null }),
      ],
      counts: [
        [COMMON, START, '1000000'],
        [NOTE, COUNTED, '117166'],
      ],
      held: [[NOTE, COUNTED, '11716', '10000000']],
      all: { complete: true, classIds: [COMMON, NOTE] },
    });
    const answer = waterfallOnDate({ ...stackOn(of, COUNTED).input, value: '200000000' });
    expect(answer.classes.find((row) => row.classId === NOTE)?.payout.toFixed()).toBe('117166000');
    expect(answer.ourPayout?.toFixed()).toBe('11716000');
  });
});

describe('an option or a warrant that has expired', () => {
  /*
   * 1,000,000 of common, 100,000 of them ours, and 1,000,000 warrants to buy one at $1.00 until
   * 2024-06-30, 200,000 of them ours. In a sale at 20m on that day a share is paid (20m + 1m) / 2m,
   * $10.50, and a warrant $9.50. From the day after the common is all there is, at $20.00.
   */
  const WARRANT = 'c-warrant';
  const LAST_DAY = '2024-06-30';
  const records = (
    securityType: string,
    { events = [], ...of }: Partial<Company> & { events?: object[] } = {},
  ): PositionSecurityRecords => ({
    ...company({
      versions: [
        version(COMMON, DAY),
        version(WARRANT, DAY, {
          expiryDate: LAST_DAY,
          exercisePrice: '1',
          participationThreshold: '1',
        }),
      ],
      types: { [WARRANT]: securityType },
      counts: [
        [COMMON, DAY, '1000000'],
        [WARRANT, DAY, '1000000'],
      ],
      held: [
        [COMMON, DAY, '100000', '500000'],
        [WARRANT, DAY, '200000', '1000'],
      ],
      all: { complete: true, classIds: [COMMON, WARRANT] },
      ...of,
    }),
    events: events as PositionSecurityRecords['events'],
  });
  /** What a share of common, all the warrants and ours are paid in a sale at 20m. */
  const sold = (of: PositionSecurityRecords, asOf: string) => {
    const answer = waterfallOnDate({ ...stackOn(of, asOf).input, value: '20000000' });
    if (answer.reason !== null) return answer.reason;
    const warrants = answer.classes.find((row) => row.classId === WARRANT);
    return [answer.price, warrants?.payout ?? null, answer.ourPayout].map((figure) =>
      Number(figure?.toFixed(4) ?? 0),
    );
  };

  it.each(['warrant', 'option', 'profits_interest'])(
    'is paid nothing from the day after its last: %s',
    (type) => {
      const of = records(`security_type.${type}`);
      expect(sold(of, LAST_DAY)).toEqual([10.5, 9500000, 2950000]);
      expect(sold(of, '2024-07-01')).toEqual([20, 0, 2000000]);
    },
  );

  it('is still what was counted and what we hold of it: only a sale leaves it out', () => {
    const { byUnit, input, counts } = stackOn(records('security_type.warrant'), '2025-06-30');
    const of = <T extends { classId: string }>(rows: readonly T[]) =>
      rows.filter(({ classId }) => classId === WARRANT);
    expect(of(byUnit.tables[0]!.lines)).toEqual([{ classId: WARRANT, outstanding: '1000000' }]);
    expect(of(byUnit.movements)).toHaveLength(1);
    expect(counts.countedOn.get(WARRANT)).toBe(DAY);
    expect(of(input.tables[0]!.lines).map((line) => String(line.outstanding))).toEqual(['0']);
    expect(of(input.movements)).toEqual([]);
  });

  it('leaves the shares that were bought with it before that day', () => {
    // 400,000 of them were exercised: 1,400,000 shares of common share 20m.
    const exercised = {
      recordKey: 'exercise-1',
      eventDate: '2024-03-31',
      eventKind: 'capital_event_kind.option_exercise',
      securityClassId: WARRANT,
      counterClassId: COMMON,
      shares: '-400000',
      counterShares: '400000',
    };
    const of = records('security_type.warrant', { events: [exercised] });
    expect(sold(of, LAST_DAY)).toEqual([10.3, 5580000, 2890000]);
    expect(sold(of, '2024-07-01')).toEqual([14.2857, 0, 1428571.4286]);
  });

  it('is asked for nothing: what it would need does not matter any more', () => {
    const versions = [version(COMMON, DAY), version(WARRANT, DAY, { expiryDate: LAST_DAY })];
    const of = records('security_type.warrant', { versions });
    expect(sold(of, LAST_DAY)).toBe('term_missing');
    expect(sold(of, '2024-07-01')).toEqual([20, 0, 2000000]);
  });

  it('needs no count once its last day has passed: the others are all there is to pay', () => {
    const counts: Company['counts'] = [[COMMON, DAY, '1000000']];
    const of = records('security_type.warrant', { counts, held: [[COMMON, DAY, '100000', '1']] });
    expect(sold(of, LAST_DAY)).toBe('stack_incomplete');
    expect(sold(of, '2024-07-01')).toEqual([20, 0, 2000000]);
    expect(stackOn(of, '2024-07-01').counts.withoutCount).toEqual([]);
  });

  it('counts again where later terms move its last day', () => {
    const extended = [
      version(COMMON, DAY),
      version(WARRANT, DAY, { expiryDate: LAST_DAY, exercisePrice: '1' }),
      version(WARRANT, '2024-06-01', { expiryDate: '2027-06-30' }),
    ];
    const of = records('security_type.warrant', { versions: extended });
    expect(sold(of, '2025-06-30')).toEqual([10.5, 9500000, 2950000]);
  });

  it('is a day of another kind on a class of its own: a preferred with one is still paid', () => {
    const of = company({
      versions: [
        version(COMMON, DAY),
        version(PREFERRED, DAY, { ...SERIES_B, expiryDate: LAST_DAY }),
      ],
      counts: [
        [COMMON, DAY, '1000000'],
        [PREFERRED, DAY, '100000'],
      ],
      held: [[PREFERRED, DAY, '100000', '1000000']],
      all: { complete: true, classIds: [COMMON, PREFERRED] },
    });
    const answer = waterfallOnDate({ ...stackOn(of, '2025-06-30').input, value: '1000000' });
    expect(answer.ourPayout?.toFixed()).toBe('1000000');
  });
});

describe('a dividend or an interest that is paid in cash and stays owed until it is', () => {
  /*
   * The sheet has no line for a payment, so the rules count all of it since the day it accrues
   * from: 10% a year on a note of $1.00 is 50 cents after five years, though it may all be paid.
   */
  const NOTES: Stated = {
    originalIssuePrice: '1',
    dividendRate: '0.1',
    dividendCumulative: true,
    dividendForm: 'dividend_form.cash',
    compounding: 'compounding.none',
    dayCount: 'day_count.actual_365',
    accrualStartDate: DAY,
  };
  const IN_KIND: Stated = { dividendForm: 'dividend_form.pik_accrete' };
  const since = (
    asOf: string,
    terms: Stated,
    {
      id = NOTE,
      later = [],
      events = [],
    }: { id?: string; later?: object[]; events?: object[] } = {},
  ) => {
    const versions = [
      version(id, DAY, terms),
      ...(later as (Stated & { effectiveFrom: string })[]).map((v) =>
        version(id, v.effectiveFrom, v),
      ),
    ];
    const records = {
      ...company({ versions }),
      events: events as PositionSecurityRecords['events'],
    };
    return unpaidSince(records, stackOn(records, asOf).classes[0]!, asOf);
  };

  it('counts as owed since the day it accrues from, once a payment of it would be late', () => {
    expect(since('2026-05-14', NOTES)).toBe(DAY);
    // A quarter and a little: the payment of the quarter may still be on its way.
    expect(since('2021-08-22', NOTES)).toBeNull();
    expect(since('2021-08-23', NOTES)).toBe(DAY);
    // The last day it was paid up to, given as the day it accrues from.
    expect(since('2026-05-14', { ...NOTES, accrualStartDate: '2026-03-31' })).toBeNull();
  });

  it('is nothing for one that is added to what is owed, that is lost when it is not paid, or that is none', () => {
    for (const terms of [IN_KIND, { dividendCumulative: false }, { dividendRate: '0' }])
      expect(since('2026-05-14', { ...NOTES, ...terms })).toBeNull();
    const chosen: Stated = { ...NOTES, dividendForm: 'dividend_form.election' };
    const unlessChosen = (dividendElectionDefault: string): Stated => ({
      ...chosen,
      dividendElectionDefault,
    });
    expect(since('2026-05-14', unlessChosen('dividend_form.cash'))).toBe(DAY);
    expect(since('2026-05-14', unlessChosen('dividend_form.pik_accrete'))).toBeNull();
  });

  it('is said of a preferred class only when a sale counts what has built up', () => {
    const paidFirst = (preferenceBase: string, more: Stated = {}) =>
      since('2026-05-14', { ...SERIES_B, ...NOTES, preferenceBase, ...more }, { id: PREFERRED });
    expect(paidFirst('preference_base.issue_price_and_accrued')).toBe(DAY);
    const alone = 'preference_base.issue_price';
    expect(paidFirst(alone, { accruedInPreference: true })).toBe(DAY);
    expect(paidFirst(alone, { accruedInPreference: false })).toBeNull();
    // It is paid when the class converts, or converts with it.
    const converted = { accruedInPreference: false, convertible: true };
    for (const [accruedOnConversion, day] of [
      ['accrued_on_conversion.paid', DAY],
      ['accrued_on_conversion.converts', DAY],
      ['accrued_on_conversion.forfeited', null],
    ] as const)
      expect(paidFirst(alone, { ...converted, accruedOnConversion })).toBe(day);
  });

  it('starts with the terms that say cash, after the years in which it was added', () => {
    const later = [{ effectiveFrom: '2024-05-14', dividendForm: 'dividend_form.cash' }];
    expect(since('2026-05-14', { ...NOTES, ...IN_KIND }, { later })).toBe('2024-05-14');
    expect(since('2024-05-13', { ...NOTES, ...IN_KIND }, { later })).toBeNull();
  });

  it('is nothing once a payment of it is on record', () => {
    const paid = (eventDate: string) => ({
      recordKey: 'paid-1',
      eventDate,
      eventKind: 'capital_event_kind.dividend_paid',
      securityClassId: NOTE,
      dividendPerShare: '0.1',
    });
    expect(since('2026-05-14', NOTES, { events: [paid('2022-05-14')] })).toBeNull();
    expect(since('2022-05-13', NOTES, { events: [paid('2022-05-14')] })).toBe(DAY);
  });
});

describe('what our shares cost', () => {
  const versions = [version(COMMON, DAY)];
  const none = { value: null, reason: 'no_locked_mark' as const };

  it('a purchase that does not say what it cost leaves the cost unknown, and the others their price', () => {
    const records = company({
      versions,
      held: [
        [COMMON, DAY, '100', '1000'],
        [COMMON, '2022-01-01', '50', null],
      ],
    });
    const cost = costOf(records, stackOn(records, '2026-09-30'), COMMON, none);
    expect(cost.held!.toFixed()).toBe('150');
    expect(cost).toMatchObject({
      cost: null,
      averageCost: null,
      reason: 'cost_not_recorded',
      valueToCostReason: 'cost_not_recorded',
    });
    expect(cost.purchases.map((p) => p.pricePaid?.toFixed() ?? null)).toEqual(['10', null]);
    // Before that purchase everything is known.
    const before = costOf(records, stackOn(records, '2021-12-31'), COMMON, none);
    expect(before.averageCost!.toFixed()).toBe('10');
    expect(before.reason).toBeNull();
  });
});
