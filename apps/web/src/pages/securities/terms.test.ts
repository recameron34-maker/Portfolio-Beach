import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { SecurityHolding, SecurityTerms } from '@pb/contracts';
import { SECURITY_TYPE } from '@pb/validation';
import { clearTaxonomyLabels, MISSING, registerTaxonomyLabels } from '../../lib/format.js';
import { classOf, COMMON, SERIES_B } from './securities.fixtures.js';
import { fieldOfTerm, gapWords, termGroups, unsaidTerms } from './terms.js';
import type { TermRow } from './terms.js';

beforeAll(() =>
  registerTaxonomyLabels([
    { code: 'preference_base.issue_price', label: 'Issue price' },
    { code: 'participation.none', label: 'Non-participating' },
    { code: 'compounding.quarterly', label: 'Quarterly' },
    { code: 'anti_dilution.weighted_average', label: 'Weighted average' },
  ]),
);
afterAll(clearTaxonomyLabels);

const rowsOf = (cls: SecurityHolding, others: readonly SecurityHolding[] = [COMMON]): TermRow[] =>
  termGroups(cls, [cls, ...others]).flatMap((group) => group.rows);
const labels = (cls: SecurityHolding): string[] => rowsOf(cls).map((row) => row.label);
const preferred = (terms: Partial<SecurityTerms>): SecurityHolding => classOf({ terms });

describe('the terms of a class', () => {
  it('stand by part, each with its value as the page shows a figure', () => {
    expect(
      termGroups(SERIES_B, [SERIES_B, COMMON]).map(({ label, rows }) => [
        label,
        rows.map(({ label: term, text }) => [term, text]),
      ]),
    ).toEqual([
      [
        'The class',
        [
          ['Terms from', 'Mar 31, 2022'],
          ['Issue price', '$10.00'],
          ['Votes per share', '1'],
          ['Shares outstanding', '2,000,000'],
        ],
      ],
      [
        'In a sale',
        [
          ['Rank in a sale', '1'],
          ['Liquidation preference', '1.0x'],
          ['Preference on', 'Issue price'],
          ['Participation', 'Non-participating'],
        ],
      ],
      ['Dividend or interest', [['Dividend or interest rate', '0.00%']]],
      [
        'Conversion or exercise',
        [
          ['Convertible', 'Yes'],
          ['Conversion price', '$5.00'],
          ['Conversion ratio', '2:1'],
          ['Converts into', 'Common'],
          ['Anti-dilution', 'Weighted average'],
        ],
      ],
    ]);
  });

  it('that nobody gave show the placeholder, and are named', () => {
    const rows = rowsOf(preferred({}));
    const price = rows.find((row) => row.label === 'Issue price')!;
    expect(price).toMatchObject({ text: MISSING, isMissing: true, field: 'issuePrice' });
    expect(unsaidTerms(preferred({}), [COMMON])).toEqual([
      'issuePrice',
      'votesPerShare',
      'sharesOutstanding',
      'seniorityRank',
      'preferenceMultiple',
      'preferenceBase',
      'participation',
      'dividendRate',
      'convertible',
    ]);
  });

  it('that the other terms leave without a meaning are not asked for', () => {
    const none = preferred({ dividendRate: '0', convertible: false });
    for (const label of [
      'Cumulative',
      'Compounding',
      'Day count',
      'Accrues from',
      'Conversion price',
      'Conversion ratio',
      'Anti-dilution',
      'Stated amount',
      'Participation cap',
    ])
      expect(labels(none), label).not.toContain(label);
    // Each comes back when it means something, and when somebody gave it all the same.
    expect(labels(preferred({ dividendRate: '0.08' }))).toEqual(
      expect.arrayContaining(['Cumulative', 'Dividend form', 'Compounding', 'Day count']),
    );
    expect(labels(preferred({ preferenceBase: 'preference_base.stated_amount' }))).toContain(
      'Stated amount',
    );
    expect(labels(preferred({ participation: 'participation.capped' }))).toEqual(
      expect.arrayContaining(['Participation cap', 'What the cap counts']),
    );
    expect(labels(preferred({ dividendRate: '0', dayCount: 'day_count.actual_365' }))).toContain(
      'Day count',
    );
    expect(
      labels(preferred({ dividendRate: '0.08', compounding: 'compounding.none' })),
    ).not.toContain('First compounding date');
    expect(
      labels(preferred({ dividendRate: '0.08', compounding: 'compounding.quarterly' })),
    ).toContain('First compounding date');
    // A dividend that is lost when it is not paid never builds up.
    expect(labels(preferred({ dividendRate: '0.08', dividendCumulative: false }))).not.toContain(
      'Day count',
    );
    expect(
      labels(preferred({ dividendRate: '0.08', dividendForm: 'dividend_form.election' })),
    ).toContain('Form when nobody chooses');
    // One that shares without converting shares at a ratio its documents state.
    expect(
      labels(preferred({ participation: 'participation.full', convertible: false })),
    ).toContain('Conversion ratio');
  });

  it('that belong to another type are not asked of it', () => {
    const warrant = classOf({ securityType: SECURITY_TYPE.warrant, terms: {} });
    expect(labels(warrant)).toEqual([
      'Terms from',
      'Shares outstanding',
      'Converts into',
      'Anti-dilution',
      'Exercise price',
      'Expiry',
    ]);
    // What common was first sold for settles nothing, so only one that is given is shown.
    const common = (terms: Partial<SecurityTerms>) =>
      labels(classOf({ securityType: SECURITY_TYPE.common, terms }));
    expect(common({})).toEqual(['Terms from', 'Votes per share', 'Shares outstanding']);
    expect(common({ originalIssuePrice: '2' })).toContain('Issue price');
    const other = classOf({ securityType: SECURITY_TYPE.other, terms: { seniorityRank: 3 } });
    expect(labels(other)).toEqual(['Terms from', 'Shares outstanding', 'Rank in a sale']);
    const note = classOf({
      securityType: SECURITY_TYPE.loanNote,
      terms: { dividendRate: '0.1' },
    });
    expect(labels(note)).toContain('Maturity');
    expect(labels(note)).not.toContain('Unpaid dividends in the preference');
    expect(labels(note)).not.toContain('Votes per share');
  });

  it('do not ask what a preference is on where it is the same whatever it is on', () => {
    const missing = (cls: SecurityHolding): boolean =>
      rowsOf(cls).some((row) => row.field === 'preferenceBase' && row.isMissing);
    expect(missing(preferred({ preferenceMultiple: '1.000000' }))).toBe(true);
    expect(missing(preferred({ preferenceMultiple: '0.000000' }))).toBe(false);
    const note = (terms: Partial<SecurityTerms>): SecurityHolding =>
      classOf({ securityType: SECURITY_TYPE.loanNote, terms });
    expect(missing(note({}))).toBe(false);
    expect(missing(note({ preferenceMultiple: '0.000000' }))).toBe(false);
    expect(missing(note({ preferenceMultiple: '1.500000' }))).toBe(true);
    const settled = { preferenceMultiple: '1.000000', saleRepaymentMultiple: '1.000000' };
    expect(missing(note(settled))).toBe(false);
  });

  it('that the record settles say why they are known', () => {
    const only = {
      ...preferred({ seniorityRank: 1, convertible: true }),
      settled: [
        { term: 'seniorityRank' as const, by: 'only_claim' as const },
        { term: 'convertible' as const, by: 'has_conversion_terms' as const },
      ],
    };
    const rows = rowsOf(only);
    expect(rows.find((row) => row.label === 'Rank in a sale')).toMatchObject({
      text: '1',
      note: 'It is the only class with a claim of its own.',
      isMissing: false,
    });
    expect(rows.find((row) => row.label === 'Convertible')?.note).toBe(
      'It has a conversion price, a ratio or a class it converts into.',
    );
    // A ratio worked out from the price says so.
    expect(rowsOf(SERIES_B).find((row) => row.label === 'Conversion ratio')?.note).toBe(
      'The issue price over the conversion price.',
    );
  });

  it('say on which day the shares outstanding were counted', () => {
    expect(rowsOf(SERIES_B).find((row) => row.label === 'Shares outstanding')?.note).toBe(
      'Counted on Mar 31, 2022.',
    );
  });

  it('say of a dividend paid in shares that the count holds what was paid by its day', () => {
    const noteOf = (terms: Partial<SecurityTerms>): string | undefined =>
      rowsOf({ ...SERIES_B, terms: { ...SERIES_B.terms!, ...terms } }).find(
        (row) => row.label === 'Shares outstanding',
      )?.note;
    const inShares = { dividendRate: '0.08', dividendForm: 'dividend_form.pik_shares' };
    const words = 'Counted on Mar 31, 2022, with what was paid in shares by then.';
    expect(noteOf(inShares)).toBe(words);
    expect(noteOf({ ...inShares, dividendForm: 'dividend_form.election' })).toBe(words);
    expect(noteOf({ ...inShares, dividendRate: '0' })).toBe('Counted on Mar 31, 2022.');
  });

  it('of a class whose terms start later show only that', () => {
    expect(termGroups(classOf({ terms: null }), [])).toEqual([]);
  });
});

describe('the field a missing term is given in', () => {
  const cls = preferred({});
  it('is the one of the sheet, for every term a form asks for', () => {
    expect(fieldOfTerm('dayCount', cls)).toBe('dayCount');
    expect(fieldOfTerm('underlyingClassId', cls)).toBe('convertsInto');
    expect(fieldOfTerm('terms', cls)).toBe('termsFrom');
    expect(fieldOfTerm('conversionNumerator', cls)).toBe('conversionPrice');
    expect(fieldOfTerm('participationThreshold', cls)).toBe('exercisePrice');
    // What a note is repaid in a sale is its preference, and what that is on.
    expect(fieldOfTerm('saleRepaymentMultiple', cls)).toBe('preferenceMultiple');
    expect(fieldOfTerm('saleRepaymentMultiple', preferred({ preferenceMultiple: '1.5' }))).toBe(
      'preferenceBase',
    );
    // A note repaid nought times is none: the figure is what is missing.
    expect(fieldOfTerm('saleRepaymentMultiple', preferred({ preferenceMultiple: '0' }))).toBe(
      'preferenceMultiple',
    );
    // A term of a company event is given in no form of a class.
    expect(fieldOfTerm('firstIssue', cls)).toBeUndefined();
  });
  it('is named in the middle of a sentence', () => {
    expect(gapWords('dayCount')).toBe('the day count');
    expect(gapWords('convertible')).toBe('whether it converts');
    expect(gapWords('convertsInto')).toBe('the class it converts into');
    expect(gapWords('sharesOutstanding')).toBe('the number of shares outstanding');
    // "The votes per share is not on record" is no sentence.
    expect(gapWords('votesPerShare')).toBe('how it votes');
    expect(gapWords('antiDilution')).toBe('whether it is protected against dilution');
  });
});
