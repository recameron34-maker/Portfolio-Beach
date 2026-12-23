import { SECURITY_TERM_OF } from '@pb/validation';
import { describe, expect, it } from 'vitest';
import { columnsOfTerms, factsOfTerms, laidOver, readTerms } from './security-terms.js';
import type { TermsGiven } from './security-terms.js';

/*
 * The terms of a class as a row gives them (decision 0041, D21): what contradicts itself is an
 * error, what is missing is said, and nothing is filled in with a usual value.
 */

const LABELS: Record<string, string> = {
  'security_type.common': 'Common',
  'security_type.preferred': 'Preferred',
  'security_type.shareholder_loan_note': 'Shareholder loan note',
  'security_type.convertible_note': 'Convertible note',
  'security_type.warrant': 'Warrant',
  'security_type.option': 'Option',
  'security_type.other': 'Other',
  'participation.none': 'Non-participating',
  'participation.full': 'Fully participating',
  'participation.capped': 'Capped participation',
  'preference_base.issue_price': 'Issue price',
  'preference_base.issue_price_and_accrued': 'Issue price and accrued dividends',
  'preference_base.stated_amount': 'Stated amount',
  'dividend_form.election': 'Chosen at each payment',
  'dividend_form.cash': 'Paid in cash',
  'dividend_form.pik_accrete': 'Accrues to the preference',
  'compounding.none': 'Simple',
};

const read = (
  securityType: string,
  stated: TermsGiven['stated'],
  more: Partial<TermsGiven> = {},
): ReturnType<typeof readTerms> =>
  readTerms({
    stated,
    held: {},
    before: {},
    securityType: `security_type.${securityType}`,
    label: (code) => LABELS[code] ?? code,
    inMoney: false,
    ...more,
  });
/** What a row is told in one line each: how grave, which rule, beside which field. */
const told = (...given: Parameters<typeof read>): string[] =>
  read(...given).told.map(({ severity, code, field }) => `${severity} ${code} ${field}`);

const ONE_TO_ONE = { preferenceMultiple: '1', preferenceBase: 'preference_base.issue_price' };

describe('the terms of a row that can be read', () => {
  it('keeps every term it states and says nothing', () => {
    const stated = {
      issuePrice: '10',
      seniorityRank: '1',
      ...ONE_TO_ONE,
      participation: 'participation.none',
      dividendRate: '0.08',
      cumulative: 'true',
      dividendForm: 'dividend_form.pik_accrete',
      convertible: 'true',
      conversionRatio: '2',
    };
    const { terms, told: said } = read('preferred', stated);
    expect(said).toEqual([]);
    expect(terms).toEqual({ ...stated, conversionPrice: null });
  });

  it('keeps nought where it says that there is none', () => {
    const stated = {
      preferenceMultiple: '0',
      dividendRate: '0',
      participation: 'participation.none',
    };
    expect(told('common', { ...stated, convertible: 'false' })).toEqual([]);
    expect(told('option', { exercisePrice: '0' })).toEqual([]);
  });
});

describe('what a class cannot be worked out without', () => {
  it('is said for a preferred and a note without a preference, and never filled in', () => {
    const { terms } = read('preferred', { issuePrice: '10' });
    expect(told('preferred', { issuePrice: '10' })).toEqual([
      'warning no_preference preferenceMultiple',
    ]);
    expect(terms.preferenceMultiple).toBeUndefined();
    expect(told('shareholder_loan_note', { issuePrice: '1' })).toEqual([
      'warning no_preference preferenceMultiple',
    ]);
    expect(told('common', {})).toEqual([]);
  });

  it('is said for a rate that has no form', () => {
    expect(told('preferred', { ...ONE_TO_ONE, dividendRate: '0.08' })).toEqual([
      'warning rate_without_form dividendForm',
    ]);
    expect(told('preferred', { ...ONE_TO_ONE, dividendRate: '0' })).toEqual([]);
  });

  it('is said for a dividend paid in shares when nobody says how often', () => {
    const paid = {
      ...ONE_TO_ONE,
      dividendRate: '0.08',
      dividendForm: 'dividend_form.pik_shares',
      compounding: 'compounding.none',
    };
    expect(read('preferred', paid).told).toEqual([
      {
        severity: 'warning',
        code: 'paid_how_often',
        field: 'compounding',
        message:
          'A dividend paid in shares is paid every so often, and "Simple" does not say how often. Choose that here: once the shares are counted again, a sale of the company is not worked out without it.',
      },
    ]);
    expect(told('preferred', { ...paid, dividendForm: 'dividend_form.election' })).toEqual([
      'warning paid_how_often compounding',
    ]);
    expect(told('preferred', { ...paid, compounding: 'compounding.quarterly' })).toEqual([]);
    expect(told('preferred', { ...paid, dividendForm: 'dividend_form.pik_accrete' })).toEqual([]);
    expect(told('preferred', { ...paid, dividendRate: '0' })).toEqual([]);
  });

  it('is said for a warrant and an option without an exercise price', () => {
    expect(read('warrant', {}).told[0]?.message).toBe(
      'A warrant has an exercise price, and none is given. Until then what it is worth in a sale is not worked out.',
    );
    expect(read('option', {}).told[0]?.message).toMatch(/^An option has/);
  });

  it('is said for a class that converts, and nobody says at what', () => {
    expect(told('preferred', { ...ONE_TO_ONE, convertible: 'true' })).toEqual([
      'warning no_conversion_terms conversionRatio',
    ]);
  });

  it('counts what the versions before it state', () => {
    const before = {
      ...ONE_TO_ONE,
      dividendForm: 'dividend_form.pik_accrete',
      conversionRatio: '1',
    };
    expect(told('preferred', { dividendRate: '0.08', convertible: 'true' }, { before })).toEqual(
      [],
    );
  });
});

describe('terms that contradict each other', () => {
  it('are a cap for a class that does not share, and one for a class that shares in full', () => {
    const cap = { ...ONE_TO_ONE, participationCap: '3' };
    expect(told('preferred', { ...cap, participation: 'participation.none' })).toEqual([
      'error cap_without_participation participationCap',
    ]);
    expect(told('preferred', { ...cap, participation: 'participation.full' })).toEqual([
      'error cap_without_participation participationCap',
    ]);
  });

  it('are not a cap without a word on participation: it is read as capped, and says so', () => {
    const { terms, told: said } = read('preferred', { ...ONE_TO_ONE, participationCap: '3' });
    expect(terms.participation).toBe('participation.capped');
    expect(said.map(({ code }) => code)).toEqual(['read_as_capped']);
    const before = { participation: 'participation.capped' };
    expect(told('preferred', { ...ONE_TO_ONE, participationCap: '3' }, { before })).toEqual([]);
  });

  it('are a stated amount beside a preference on something else', () => {
    expect(told('preferred', { ...ONE_TO_ONE, statedAmount: '12' })).toEqual([
      'error stated_amount_unused statedAmount',
    ]);
    const { terms } = read('preferred', { preferenceMultiple: '1', statedAmount: '12' });
    expect(terms.preferenceBase).toBe('preference_base.stated_amount');
  });

  it('are a form for when nobody chooses, for a dividend nobody chooses', () => {
    const cash = 'dividend_form.cash';
    const chosen = 'dividend_form.election';
    const form = (dividendForm: string | null, formUnlessChosen: string): string[] =>
      told('preferred', { ...ONE_TO_ONE, dividendForm, formUnlessChosen });
    expect(form(cash, 'dividend_form.pik_accrete')).toEqual([
      'error form_unless_chosen formUnlessChosen',
    ]);
    expect(form(chosen, chosen)).toEqual(['error form_unless_chosen formUnlessChosen']);
    expect(form(chosen, cash)).toEqual([]);
  });

  it('are a first compounding date on or before the day the dividend accrues from', () => {
    const dates = { ...ONE_TO_ONE, accruesFrom: '2021-05-14' };
    expect(told('preferred', { ...dates, firstCompounding: '2021-05-14' })).toEqual([
      'error compounding_order firstCompounding',
    ]);
    expect(told('preferred', { ...dates, firstCompounding: '2021-06-30' })).toEqual([]);
  });

  it('are conversion terms for a class that does not convert', () => {
    const { told: said } = read('preferred', {
      ...ONE_TO_ONE,
      convertible: 'false',
      conversionRatio: '2',
    });
    expect(said.map(({ code }) => code)).toEqual(['not_convertible']);
    expect(said[0]?.message).toBe(
      '"Convertible" says no, and a conversion ratio is given. Correct one of the two.',
    );
  });

  it('are judged on what the record states already, too', () => {
    const held = { ...ONE_TO_ONE, participation: 'participation.none' };
    expect(told('preferred', { participationCap: '3' }, { held })).toEqual([
      'error cap_without_participation participationCap',
    ]);
    // A form that takes the word out leaves nothing to contradict.
    const { told: said } = read(
      'preferred',
      { participationCap: '3', participation: null },
      { held },
    );
    expect(said.map(({ code }) => code)).toEqual(['read_as_capped']);
  });
});

describe('a class that shares in what is left and does not convert', () => {
  const SHARES = {
    ...ONE_TO_ONE,
    participation: 'participation.capped',
    participationCap: '3',
    convertible: 'false',
  };

  it('has a ratio all the same: as how many common shares each of its own counts', () => {
    const { terms, told: said } = read('preferred', { ...SHARES, conversionRatio: '1' });
    expect(terms).toMatchObject({ convertible: 'false', conversionRatio: '1' });
    expect(said.map(({ severity, message }) => [severity, message])).toEqual([
      [
        'note',
        'This class does not convert, so its ratio is read as how many common shares each of its own counts as while it shares in what is left.',
      ],
    ]);
    // On one row, or on two that say it one after the other.
    const before = { participation: 'participation.full' };
    expect(
      told('preferred', { convertible: 'false', conversionRatio: '1', ...ONE_TO_ONE }, { before }),
    ).toEqual(['note ratio_to_share conversionRatio']);
    expect(told('preferred', { ...SHARES, conversionRatio: '0.5' })).toEqual([
      'note ratio_to_share conversionRatio',
      'warning ratio_below_one conversionRatio',
    ]);
  });

  it('is asked for that ratio, which nothing else says', () => {
    const { told: said } = read('preferred', SHARES);
    expect(said.map(({ severity, field, message }) => [severity, field, message])).toEqual([
      [
        'warning',
        'conversionRatio',
        'This class shares in what is left and does not convert, and nothing says as how many common shares each of its own counts. Give that under "Conversion ratio", 1 when it counts as one: until then nobody can say what each class receives in a sale.',
      ],
    ]);
  });

  it('has no price to convert at', () => {
    const { told: said } = read('preferred', { ...SHARES, conversionPrice: '10' });
    expect(said.map(({ severity, field, message }) => [severity, field, message])).toEqual([
      [
        'error',
        'conversionPrice',
        '"Convertible" says no, and a conversion price is given. This class shares in what is left all the same: give as how many common shares each of its own counts under "Conversion ratio" instead.',
      ],
    ]);
  });
});

describe('a conversion price and a ratio', () => {
  const priced = { ...ONE_TO_ONE, issuePrice: '15', convertible: 'true' };

  it('that agree are kept as the price, and the row says so', () => {
    const { terms, told: said } = read('preferred', {
      ...priced,
      conversionPrice: '7.5',
      conversionRatio: '2',
    });
    expect(terms).toMatchObject({ conversionPrice: '7.5', conversionRatio: null });
    expect(said.map(({ code }) => code)).toEqual(['ratio_from_price']);
  });

  it('agree when each is only rounded', () => {
    const rounded = { ...priced, issuePrice: '10', conversionPrice: '3.33', conversionRatio: '3' };
    expect(told('preferred', rounded)).toEqual(['note ratio_from_price conversionRatio']);
    expect(told('preferred', { ...rounded, conversionRatio: '3.0030' })).toEqual([
      'note ratio_from_price conversionRatio',
    ]);
  });

  it('that do not agree are asked about, with the numbers', () => {
    const { told: said } = read('preferred', {
      ...priced,
      conversionPrice: '7.5',
      conversionRatio: '3',
    });
    expect(said.map(({ severity, message }) => [severity, message])).toEqual([
      [
        'error',
        'The conversion price and the ratio do not agree: $15.00 over $7.50 is 2, and the ratio says 3. Correct one of the two, or leave it out.',
      ],
    ]);
  });

  it('cannot be held against each other without an issue price', () => {
    const both = { ...ONE_TO_ONE, conversionPrice: '7.5', conversionRatio: '2' };
    expect(told('preferred', both)).toEqual(['error price_or_ratio conversionRatio']);
    expect(told('preferred', both, { before: { issuePrice: '15' } })).toEqual([
      'note ratio_from_price conversionRatio',
    ]);
  });

  it('end each other: the one that is given takes the place of the one on record', () => {
    const held = { ...priced, conversionRatio: '2' };
    expect(read('preferred', { conversionPrice: '5' }, { held }).terms).toEqual({
      conversionPrice: '5',
      conversionRatio: null,
    });
    expect(laidOver(held, { conversionPrice: '5' })).toMatchObject({
      conversionPrice: '5',
      conversionRatio: null,
    });
  });

  it('below one is asked about, in the direction it may have been meant', () => {
    const { told: said } = read('preferred', { ...priced, conversionRatio: '0.5' });
    expect(said.map(({ severity, message }) => [severity, message])).toEqual([
      [
        'warning',
        'One share converts into 0.5 of a common share. If it is one common share that takes that many of these, write 2.',
      ],
    ]);
  });

  it('of a warrant is one: it is counted by the shares it buys', () => {
    const warrant = { exercisePrice: '4', convertible: 'true' };
    expect(told('warrant', { ...warrant, conversionRatio: '1' })).toEqual([]);
    expect(told('warrant', { ...warrant, conversionRatio: '10' })).toEqual([
      'error counted_by_shares conversionRatio',
    ]);
  });
});

describe('a dividend that is lost when it is not paid, and is added to what is owed', () => {
  const ADDED = {
    ...ONE_TO_ONE,
    dividendRate: '0.08',
    cumulative: 'false',
    dividendForm: 'dividend_form.pik_accrete',
  };
  const says = (...given: Parameters<typeof read>) =>
    read(...given).told.map(({ severity, code, field, message }) => [
      `${severity} ${code} ${field}`,
      message,
    ]);

  it('cannot be both: a sale counts it as added, and the row is asked which it is', () => {
    const asked = [
      'warning lost_or_added cumulative',
      '"Cumulative" says no, so a dividend that is not paid is lost, and "Dividend form" is "Accrues to the preference", which adds each one to what is owed. A sale counts them as added. Correct one of the two.',
    ];
    expect(says('preferred', ADDED)).toEqual([asked]);
    // The two may come on rows of two days.
    const { cumulative, ...before } = ADDED;
    expect(says('preferred', { cumulative }, { before })).toEqual([asked]);
    expect(says('preferred', { seniorityRank: '1' }, { before: ADDED })).toEqual([]);
    for (const more of [
      { cumulative: 'true' },
      { dividendForm: 'dividend_form.cash' },
      { dividendRate: '0' },
    ])
      expect(says('preferred', { ...ADDED, ...more })).toEqual([]);
  });
});

describe('what a row of a later day cannot say on its own', () => {
  const says = (stated: TermsGiven['stated'], more: Partial<TermsGiven>) =>
    read('preferred', stated, more).told.map(({ code, message }) => [code, message]);
  const FIRST = { ...ONE_TO_ONE, issuePrice: '10' };

  it('is asked about another issue price, which every share of the class then has', () => {
    // 1,000,000 shares at $10.00 and 250,000 at $12.00 are owed 13.0M, and 15.0M at one price.
    expect(says({ issuePrice: '12' }, { before: FIRST })).toEqual([
      [
        'issue_price_moves',
        'The issue price of this class was $10.00 before this day and is $12.00 from it on, for every share of it: a sale then owes the earlier ones by $12.00 as well. After a split that is right. If only later shares were issued at $12.00, record them as a class of their own. If it is what was paid for them, give it under "Cost per share" and leave the issue price empty.',
      ],
    ]);
    expect(says({ issuePrice: '10.00' }, { before: FIRST })).toEqual([]);
    expect(says({ issuePrice: '12' }, { before: ONE_TO_ONE })).toEqual([]);
    // Said before, and approved with the question beside it.
    expect(says({ issuePrice: '12' }, { before: FIRST, held: { issuePrice: '12' } })).toEqual([]);
  });

  it('is told that the day a dividend accrues from is that of the first terms', () => {
    const accrues = {
      ...FIRST,
      dividendRate: '0.08',
      dividendForm: 'dividend_form.pik_accrete',
      accruesFrom: '2021-06-30',
    };
    const later = { dividendRate: '0.1', accruesFrom: '2024-06-30' };
    expect(says(later, { before: accrues })).toEqual([
      [
        'accrues_from_first_terms',
        'What has built up is counted from Jun 30, 2021, which the first terms of this class give, at the rate of each day. The day here does not move it: if nothing was owed on Jun 30, 2024 any more, correct the day in those terms.',
      ],
    ]);
    expect(says(later, { before: { ...accrues, accruesFrom: null } })).toEqual([
      [
        'accrues_from_first_terms',
        'What has built up is counted from the day the first terms of this class give, and they give none. Give it there: the day here is not used.',
      ],
    ]);
    for (const [stated, more] of [
      [{ ...later, accruesFrom: '2021-06-30' }, { before: accrues }],
      [later, { before: accrues, held: { accruesFrom: '2024-06-30' } }],
      // No dividend until now: these are the first terms that give one.
      [
        { ...later, dividendForm: 'dividend_form.pik_accrete' },
        { before: { ...FIRST, dividendRate: '0' } },
      ],
    ] as const)
      expect(says(stated, more)).toEqual([]);
  });
});

describe('figures in another unit', () => {
  it('are refused when they cannot be what they stand for', () => {
    expect(told('preferred', { ...ONE_TO_ONE, issuePrice: '0' })).toEqual([
      'error not_above_zero issuePrice',
    ]);
    expect(told('preferred', { preferenceMultiple: '-1' })).toEqual([
      'error negative preferenceMultiple',
    ]);
    expect(told('preferred', { preferenceMultiple: '12.5' })).toEqual([
      'error preference_scale preferenceMultiple',
    ]);
    expect(told('preferred', { ...ONE_TO_ONE, dividendRate: '-0.08' })).toEqual([
      'error negative dividendRate',
    ]);
  });

  it('are asked about when they may be', () => {
    expect(told('preferred', { issuePrice: '2', preferenceMultiple: '2' })).toEqual([
      'warning preference_scale preferenceMultiple',
    ]);
    // Three times is seen; more is as likely an amount a share in the column of the multiple.
    const times = (preferenceMultiple: string, issuePrice: string | null = null) =>
      read('preferred', { ...ONE_TO_ONE, preferenceMultiple, issuePrice }).told.map(
        ({ severity, code, message }) => [severity, code, message],
      );
    expect(times('3', '10')).toEqual([]);
    expect(times('8', '10')).toEqual([
      [
        'warning',
        'preference_scale',
        'The liquidation preference reads as 8x, so each is paid $80.00 before anything behind it. If $8.00 a share is meant, that is 0.8x.',
      ],
    ]);
    expect(times('8')).toEqual([
      [
        'warning',
        'preference_scale',
        'The liquidation preference reads as 8x what was paid for the class. If $8.00 a share is meant, divide it by the issue price.',
      ],
    ]);
    const paid = { ...ONE_TO_ONE, dividendForm: 'dividend_form.cash' };
    expect(read('preferred', { ...paid, dividendRate: '8' }).told[0]?.message).toBe(
      'The rate reads as 800.0% a year. If 8% is meant, correct it.',
    );
  });
});

describe('a cap on participation', () => {
  it('that reads as an amount a share is asked about, with the multiple it would be', () => {
    const capped = {
      ...ONE_TO_ONE,
      issuePrice: '10',
      participation: 'participation.capped',
      capCounts: 'cap_basis.total',
      dividendRate: '0',
      convertible: 'true',
      conversionRatio: '1',
    };
    expect(told('preferred', { ...capped, participationCap: '3' })).toEqual([]);
    const amount = read('preferred', { ...capped, participationCap: '30' }).told;
    expect(amount.map(({ severity, code, field }) => `${severity} ${code} ${field}`)).toEqual([
      'warning cap_scale participationCap',
    ]);
    expect(amount[0]?.message).toBe(
      'The participation cap reads as 30x the issue price. If $30.00 a share is meant, that is 3x.',
    );
    const { issuePrice: _price, ...unpriced } = capped;
    expect(read('preferred', { ...unpriced, participationCap: '30' }).told[0]?.message).toBe(
      'The participation cap reads as 30x the issue price. If $30.00 a share is meant, divide it by the issue price.',
    );
  });
});

describe('a note', () => {
  it('counted in dollars has an issue price of one, and says so', () => {
    const note = { preferenceMultiple: '1' };
    const { terms, told: said } = read('shareholder_loan_note', note, { inMoney: true });
    expect(terms.issuePrice).toBe('1');
    expect(said.map(({ code }) => code)).toEqual(['face_unit']);
    // The price it is given with is its own.
    const priced = read(
      'shareholder_loan_note',
      { ...note, issuePrice: '1000' },
      { inMoney: true },
    );
    expect(priced.terms.issuePrice).toBe('1000');
    // Without that proof nobody knows what one of them is.
    expect(read('shareholder_loan_note', note).terms.issuePrice).toBeUndefined();
  });

  it('that is repaid more than once is asked on what, as long as it bears interest', () => {
    const more = {
      preferenceMultiple: '1.5',
      dividendRate: '0.08',
      dividendForm: 'dividend_form.pik_accrete',
    };
    const onFace = { preferenceBase: 'preference_base.issue_price' };
    const onBoth = { preferenceBase: 'preference_base.issue_price_and_accrued' };
    const asked = ['warning note_on_its_face preferenceBase'];
    const unsaid = read('shareholder_loan_note', more).told;
    expect(unsaid.map(({ message }) => message)).toEqual([
      'A note is owed its face amount and its interest, and this one is repaid 1.5x. Say what that is on: "Issue price and accrued dividends", or "Issue price" when its interest is paid on top. Until then nobody can say what each class receives in a sale.',
    ]);
    const { told: said } = read('shareholder_loan_note', { ...more, ...onFace });
    expect(said.map(({ message }) => message)).toEqual([
      'A note is owed its face amount and its interest, and this one is repaid 1.5x its face amount. If that is on both, choose "Issue price and accrued dividends". With the interest on top a sale of the company is not worked out.',
    ]);
    expect(told('shareholder_loan_note', { ...more, ...onFace })).toEqual(asked);
    expect(told('shareholder_loan_note', { preferenceMultiple: '1.5' })).toEqual(asked);
    // On both, once, or with no interest at all there is nothing to ask.
    expect(told('shareholder_loan_note', { ...more, ...onBoth })).toEqual([]);
    expect(told('shareholder_loan_note', { ...more, ...onFace, preferenceMultiple: '1' })).toEqual(
      [],
    );
    const { dividendForm: _form, ...none } = { ...more, dividendRate: '0' };
    expect(told('shareholder_loan_note', none)).toEqual([]);
    expect(told('shareholder_loan_note', { ...none, ...onFace })).toEqual([]);
  });

  it('that is repaid an amount of its own, or nothing, is told what that means', () => {
    const stated = {
      preferenceMultiple: '1',
      preferenceBase: 'preference_base.stated_amount',
      statedAmount: '1100',
    };
    expect(read('shareholder_loan_note', stated).told).toEqual([
      {
        severity: 'warning',
        code: 'note_on_its_face',
        field: 'preferenceBase',
        message:
          'A note is repaid its face amount and its interest, and this one is repaid a stated amount. It is kept as it is given, and a sale of the company is not worked out with it.',
      },
    ]);
    const nothing = read('shareholder_loan_note', { preferenceMultiple: '0' }).told;
    expect(nothing.map(({ code, field }) => [code, field])).toEqual([
      ['no_preference', 'preferenceMultiple'],
    ]);
    expect(nothing[0]?.message).toBe(
      'This is a note, and a liquidation preference of 0 says that it is repaid nothing in a sale. Give 1 when that is its face amount and its interest once: until then nobody can say what each class receives.',
    );
  });
});

describe('a term of another type of class', () => {
  it('is kept and said to count for nothing', () => {
    const { terms, told: said } = read('common', { preferenceMultiple: '1', dividendRate: '0.05' });
    expect(terms).toMatchObject({ preferenceMultiple: '1', dividendRate: '0.05' });
    expect(said.map(({ code }) => code)).toEqual(['term_of_another_type']);
    expect(said[0]?.message).toBe(
      'The type of this class is "Common", and liquidation preference and dividend or interest rate count for another type. They are kept, and count for nothing in a sale. Correct the type if it is another.',
    );
  });

  it('is said of every term that one type has and another has not', () => {
    const [cumulative] = read('common', { cumulative: 'true' }).told;
    expect(cumulative?.code).toBe('term_of_another_type');
    const [expiry] = read('common', { expiryDate: '2030-12-31' }).told;
    expect(expiry?.message).toContain('expiry counts for another type');
  });

  it('is not said of what is true of any class, or says that there is none', () => {
    const ofAny = {
      issuePrice: '1',
      seniorityRank: '3',
      maturityDate: '2030-12-31',
      votesPerShare: '1',
    };
    expect(told('common', ofAny)).toEqual([]);
    const none = {
      dividendRate: '0',
      cumulative: 'false',
      compounding: 'compounding.none',
      participation: 'participation.none',
      antiDilution: 'anti_dilution.none',
      accruedOnConversion: 'accrued_on_conversion.forfeited',
    };
    expect(told('common', none)).toEqual([]);
  });

  it('is not said of a class whose type is not on the list', () => {
    expect(told('other', { preferenceMultiple: '1' })).toEqual([]);
  });
});

describe('the columns of a version', () => {
  it('hold what a row states and give it back the same', () => {
    const terms = {
      issuePrice: '10',
      seniorityRank: '2',
      preferenceMultiple: '1.5',
      accruedInPreference: 'true',
      cumulative: 'false',
      dividendRate: '0.08',
      accruesFrom: '2021-05-14',
      votesPerShare: null,
      note: 'Section 4.2, page 11',
    };
    const columns = columnsOfTerms(terms);
    expect(columns).toEqual({
      originalIssuePrice: '10',
      seniorityRank: 2,
      preferenceMultiple: '1.5',
      accruedInPreference: true,
      dividendCumulative: false,
      dividendRate: '0.08',
      accrualStartDate: '2021-05-14',
      votesPerShare: null,
      note: 'Section 4.2, page 11',
    });
    const empty = Object.fromEntries(
      Object.values(SECURITY_TERM_OF).map((column) => [column, null]),
    );
    const padded = { ...empty, ...columns, originalIssuePrice: '10.0000000000' };
    expect(factsOfTerms(padded as Parameters<typeof factsOfTerms>[0])).toMatchObject(terms);
  });
});
