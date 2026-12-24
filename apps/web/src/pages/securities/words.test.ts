import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { positionSecurities } from '@pb/contracts';
import type { ClassHeld, PositionSecurities, SecurityTerms } from '@pb/contracts';
import { SECURITY_TYPE } from '@pb/validation';
import { clearTaxonomyLabels, MISSING, registerTaxonomyLabels } from '../../lib/format.js';
import {
  boughtAt,
  classId,
  classOf,
  COMMON,
  movementOf,
  rightOf,
  SEC_AS_OF,
  securitiesFixture,
  SERIES_B,
} from './securities.fixtures.js';
import {
  behindWords,
  classRow,
  costWords,
  expiredWords,
  findingWords,
  heldAs,
  inOrder,
  leadOf,
  movementWords,
  notBegunWords,
  ownedCell,
  unpaidWords,
  whyNot,
  worthWords,
} from './words.js';

beforeAll(() =>
  registerTaxonomyLabels([
    { code: 'security_type.preferred', label: 'Preferred shares' },
    { code: 'security_type.common', label: 'Common shares' },
    { code: 'dividend_form.pik_accrete', label: 'Accrues to the preference' },
    { code: 'dividend_form.cash', label: 'Paid in cash' },
    { code: 'preference_base.issue_price', label: 'Issue price' },
    { code: 'participation.full', label: 'Fully participating' },
  ]),
);
afterAll(clearTaxonomyLabels);

/** Series B with some of its terms said another way. */
const seriesB = (terms: Partial<SecurityTerms>) => ({
  ...SERIES_B,
  terms: { ...SERIES_B.terms!, ...terms },
});

/** The sentences of a class among those beside it, on the day of the fixture. */
const lead = (
  cls: typeof SERIES_B,
  beside: readonly (typeof SERIES_B)[] = [COMMON],
): readonly string[] => leadOf(cls, { asOf: SEC_AS_OF, classes: [cls, ...beside] });

const say = (cls: typeof SERIES_B, beside?: readonly (typeof SERIES_B)[]): string =>
  lead(cls, beside).join(' ');

describe('the fixtures of this page', () => {
  it('are what the API may answer', () => {
    expect(positionSecurities.parse(securitiesFixture())).toEqual(securitiesFixture());
  });
});

describe('what we hold, in one look', () => {
  it('says what we hold, what it cost a share, and what a sale gives', () => {
    expect(say(SERIES_B)).toBe(
      'We hold 1,250,000 Series B Preferred, bought at $10.00 a share. ' +
        'In a sale they are paid first, 1.0x of the issue price, or convert into common at 2:1.',
    );
  });

  it('says so when several purchases make up the cost, and when it is not known or nothing', () => {
    const said = (cost: Partial<(typeof SERIES_B)['cost']>) =>
      lead({ ...SERIES_B, cost: { ...SERIES_B.cost, ...cost } })[0];
    expect(said(boughtAt('1250000', '12500000', '9.0909090909', { times: 2 }))).toBe(
      'We hold 1,250,000 Series B Preferred, bought at $9.0909 a share on average.',
    );
    expect(said({ cost: null, averageCost: null, reason: 'cost_not_recorded' })).toBe(
      'We hold 1,250,000 Series B Preferred. What they cost is not on record.',
    );
    expect(said({ cost: '0', averageCost: '0' })).toBe(
      'We hold 1,250,000 Series B Preferred, which cost nothing.',
    );
  });

  it('says how a class that takes part shares in the rest, and what stops it', () => {
    expect(say(seriesB({ participation: 'participation.full' }))).toContain(
      'paid first, 1.0x of the issue price, and then share in what is left as if converted at 2:1.',
    );
    const capped = { participation: 'participation.capped', participationCapMultiple: '3.000000' };
    expect(
      say(seriesB({ ...capped, participationCapBasis: 'cap_basis.total', convertible: true })),
    ).toContain(
      '1.0x of the issue price, and then share in what is left as if converted at 2:1, up to 3.0x in all, or convert into common.',
    );
    expect(
      say(seriesB({ ...capped, participationCapBasis: 'cap_basis.participation_only' })),
    ).toContain('up to 3.0x more, or convert into common.');
    expect(say(seriesB({ convertible: false }))).toContain(
      'paid first, 1.0x of the issue price, and nothing more.',
    );
  });

  it('names the classes that are paid before it, and those that are paid beside it', () => {
    const c = classOf({ n: 3, shortName: 'Series C Preferred', terms: { seniorityRank: 1 } });
    expect(say(seriesB({ seniorityRank: 2 }), [COMMON, c])).toContain(
      'In a sale they are paid after Series C Preferred, 1.0x of the issue price',
    );
    expect(say(SERIES_B, [COMMON, c])).toContain(
      'In a sale they are paid first, side by side with Series C Preferred, 1.0x of the issue price',
    );
    // A class with nothing outstanding stands in nobody's way.
    const gone = { ...c, count: { outstanding: '0', countedOn: '2022-03-31' } };
    expect(say(seriesB({ seniorityRank: 2 }), [COMMON, gone])).toContain(
      'In a sale they are paid at rank 2, 1.0x',
    );
  });

  it('says what a dividend adds, and what they are owed with it on the day', () => {
    const accruing = {
      ...seriesB({
        dividendRate: '0.08000000',
        dividendForm: 'dividend_form.pik_accrete',
        accruedInPreference: true,
      }),
      preference: {
        perShare: '12.36',
        accreted: '12.36',
        accrued: '2.36',
        reason: null,
        missing: [],
      },
    };
    expect(say(accruing)).toContain('1.0x of the issue price and unpaid dividends, or convert');
    expect(lead(accruing).at(-1)).toBe(
      'They earn 8.00% a year, added to what they are owed (PIK): $12.36 a share on Mar 31, 2025.',
    );
    const built = {
      ...accruing,
      terms: { ...accruing.terms, dividendForm: 'dividend_form.cash' },
    };
    expect(lead(built).at(-1)).toBe(
      'They earn 8.00% a year, paid in cash. With what has built up they are owed $12.36 a share on Mar 31, 2025.',
    );
    const form = (dividendForm: string | null) =>
      lead(seriesB({ dividendRate: '0.08000000', dividendForm }))[2];
    expect(form('dividend_form.cash')).toBe('They earn 8.00% a year, paid in cash.');
    expect(form('dividend_form.pik_shares')).toBe(
      'They earn 8.00% a year, paid in more of the same shares (PIK).',
    );
    expect(form('dividend_form.election')).toBe(
      'They earn 8.00% a year, in cash or in kind as chosen each time.',
    );
    expect(form(null)).toBe('They earn 8.00% a year.');
  });

  it('says so when the terms of a class start after the day', () => {
    expect(lead({ ...SERIES_B, terms: null, versionId: null })).toEqual([
      'We hold 1,250,000 Series B Preferred, bought at $10.00 a share.',
      'Its terms start after Mar 31, 2025, so none of them counts yet.',
    ]);
  });

  it('leaves out what nobody gave, and names it', () => {
    const bare = classOf({
      n: 1,
      held: '1000',
      cost: boughtAt('1000', '10000', '10'),
      shortName: 'Series B Preferred',
    });
    expect(say(bare)).toBe(
      'We hold 1,000 Series B Preferred, bought at $10.00 a share. ' +
        'In a sale they are paid ahead of the common. ' +
        'Not on record: their rank, their preference, what the preference is on, whether they share in what is left, whether they convert and their dividend rate.',
    );
    const half = {
      ...seriesB({ conversionPrice: null, conversionRatioStated: null }),
      conversion: {
        perUnit: null,
        words: null,
        stated: null,
        reason: 'term_missing' as const,
        missing: [],
      },
    };
    expect(say(half)).toContain(
      'or convert into common. Not on record: the conversion price or ratio.',
    );
    expect(
      say(seriesB({ participation: 'participation.capped', participationCapMultiple: null })),
    ).toContain('Not on record: the cap and what the cap counts.');
    expect(
      say(seriesB({ participation: 'participation.capped', participationCapMultiple: '3' })),
    ).toContain('Not on record: what the cap counts.');
  });

  it('says the ratio also while the common it converts into is not on record', () => {
    const alone = {
      ...seriesB({ conversionPrice: null, underlyingClassId: null }),
      conversion: {
        perUnit: null,
        words: null,
        stated: '2:1',
        reason: 'term_missing' as const,
        missing: [
          { record: 'class' as const, key: classId(1), terms: ['underlyingClassId' as const] },
        ],
      },
    };
    expect(say(alone, [])).toContain('or convert into common at 2:1.');
    expect(say(alone, [])).not.toContain('Not on record');
    expect(classRow(alone, securitiesFixture({ classes: [alone] })).conversion).toEqual({
      text: '2:1',
    });
  });

  it('says of common what is paid before it', () => {
    const common = { ...COMMON, ...classOf({ n: 2, held: '500000', shortName: 'Common Stock' }) };
    const ours = {
      ...common,
      securityType: SECURITY_TYPE.common,
      cost: boughtAt('500000', '6000000', '12'),
    };
    expect(say(ours, [SERIES_B])).toBe(
      'We hold 500,000 Common Stock, bought at $12.00 a share. ' +
        'In a sale they share in what is left once Series B Preferred is paid.',
    );
    expect(say(ours, [])).toBe(
      'We hold 500,000 Common Stock, bought at $12.00 a share. ' +
        'In a sale they share in all of the equity: no class on record is paid before them.',
    );
  });

  it('counts a note by its face amount, or by the note', () => {
    const note = classOf({
      n: 4,
      shortName: 'Shareholder Loan Note',
      securityType: SECURITY_TYPE.loanNote,
      held: '5000000',
      cost: boughtAt('5000000', '5000000', '1'),
      terms: {
        originalIssuePrice: '1.0000000000',
        seniorityRank: 1,
        saleRepaymentMultiple: '1.000000',
        preferenceMultiple: '1.000000',
        dividendRate: '0.10000000',
        dividendForm: 'dividend_form.pik_accrete',
      },
    });
    expect(say(note)).toBe(
      'We hold $5,000,000 of the Shareholder Loan Note, bought at face value. ' +
        'In a sale it is repaid first, 1.0x of its face amount and unpaid interest. ' +
        'It earns 10.00% a year, added to what is owed (PIK).',
    );
    const below = { ...note, cost: boughtAt('5000000', '4900000', '0.98') };
    expect(lead(below)[0]).toContain('bought at 98.00% of face value.');
    const byTheNote = {
      ...note,
      holding: { ...note.holding, held: '5000' },
      terms: { ...note.terms!, originalIssuePrice: '1000.0000000000' },
      cost: boughtAt('5000', '4900000', '980'),
    };
    expect(lead(byTheNote)[0]).toBe(
      'We hold 5,000 Shareholder Loan Note of $1,000.00 each, bought at $980.00 each.',
    );
    const converts = {
      ...note,
      securityType: SECURITY_TYPE.convertibleNote,
      terms: { ...note.terms!, convertible: true, saleConversionPrice: '12.5000000000' },
    };
    expect(say(converts)).toContain(
      '1.0x of its face amount and unpaid interest, or converts into common at $12.50 a share.',
    );
  });

  it('says what a note is repaid as its document has it, also where no rule works it out', () => {
    const note = classOf({
      n: 4,
      shortName: 'Shareholder Loan Note',
      securityType: SECURITY_TYPE.loanNote,
      held: '5000',
      cost: boughtAt('5000', '5000000', '1000'),
      terms: {
        originalIssuePrice: '1000.0000000000',
        seniorityRank: 1,
        dividendRate: '0.10000000',
        dividendForm: 'dividend_form.pik_accrete',
      },
    });
    const inSale = (terms: Partial<NonNullable<typeof note.terms>>): string[] =>
      lead({ ...note, terms: { ...note.terms!, ...terms } }).slice(1);
    const gapAfter = ['It earns 10.00% a year, added to what is owed (PIK).', expect.any(String)];
    expect(inSale({})).toEqual([
      'In a sale it is repaid first.',
      gapAfter[0],
      'Not on record: what it is repaid in a sale.',
    ]);
    // Nought says nothing of a note: it is asked for like a preference nobody gave.
    expect(inSale({ preferenceMultiple: '0.000000' })).toEqual(inSale({}));
    expect(inSale({ preferenceMultiple: '1.500000' })).toEqual([
      'In a sale it is repaid first, 1.5x.',
      gapAfter[0],
      'Not on record: what the preference is on.',
    ]);
    const more = { preferenceMultiple: '1.500000' };
    expect(inSale({ ...more, preferenceBase: 'preference_base.issue_price' })[0]).toBe(
      'In a sale it is repaid first, 1.5x of its face amount, with unpaid interest on top.',
    );
    const onAmount = { ...more, preferenceBase: 'preference_base.stated_amount' };
    expect(inSale({ ...onAmount, preferenceStatedAmount: '1100.0000000000' })[0]).toBe(
      'In a sale it is repaid first, 1.5x of the stated amount of $1,100.00 a note.',
    );
    expect(inSale(onAmount)).toEqual([
      'In a sale it is repaid first, 1.5x of its stated amount.',
      gapAfter[0],
      'Not on record: the stated amount.',
    ]);
  });

  it('says what a warrant buys, at what price and until when', () => {
    const warrant = classOf({
      n: 5,
      shortName: 'Common Warrants',
      securityType: SECURITY_TYPE.warrant,
      held: '50000',
      cost: boughtAt('50000', '0', '0'),
      terms: {
        exercisePrice: '5.0000000000',
        expiryDate: '2030-06-30',
        underlyingClassId: classId(2),
      },
    });
    expect(say(warrant)).toBe(
      'We hold 50,000 Common Warrants, which cost nothing. ' +
        'Each buys one share of Common at $5.00, until Jun 30, 2030. ' +
        'In a sale it is worth what a share of common is paid above that price.',
    );
    expect(lead({ ...warrant, cost: boughtAt('50000', '121230', '2.4246') })[0]).toBe(
      'We hold 50,000 Common Warrants, bought at $2.4246 each.',
    );
    const bare = {
      ...warrant,
      terms: { ...warrant.terms!, exercisePrice: null, expiryDate: null },
    };
    expect(say(bare)).toContain(
      'Each buys one share of Common. Not on record: the exercise price.',
    );
  });

  it('says of a warrant whose last day has passed that a sale pays nothing for it', () => {
    const warrant = classOf({
      n: 5,
      shortName: 'Common Warrants',
      securityType: SECURITY_TYPE.warrant,
      held: '50000',
      cost: boughtAt('50000', '0', '0'),
      count: { outstanding: '100000', countedOn: '2022-03-31' },
      ownership: {
        outstanding: '0',
        ratio: null,
        asConverted: '0',
        fullyDiluted: '0',
        ours: '0',
        part: '0',
      },
      terms: {
        exercisePrice: '5.0000000000',
        expiryDate: '2025-03-30',
        underlyingClassId: classId(2),
      },
    });
    expect(say(warrant)).toBe(
      'We hold 50,000 Common Warrants, which cost nothing. ' +
        'Each could buy one share of Common at $5.00 until Mar 30, 2025. ' +
        'That day has passed, so a sale pays nothing for them.',
    );
    const answer = securitiesFixture({ classes: [COMMON, warrant] });
    expect(classRow(warrant, answer).ownership).toEqual({ text: '0.0%', sub: 'expired' });
    const words = 'Common Warrants: nothing, since they could be exercised until Mar 30, 2025.';
    expect(expiredWords([COMMON, warrant], '2025-03-31')).toEqual([words]);
    // On its last day it still counts.
    expect(expiredWords([COMMON, warrant], '2025-03-30')).toEqual([]);
    const units = {
      ...warrant,
      shortName: 'Class P Units',
      securityType: SECURITY_TYPE.profitsInterest,
    };
    expect(say({ ...units, terms: { ...units.terms!, participationThreshold: '15' } })).toContain(
      'They took part until Mar 30, 2025. That day has passed, so a sale pays nothing for them.',
    );
  });

  it('says of a profits interest and of a type of its own what is on record, and no more', () => {
    const profits = classOf({
      n: 6,
      shortName: 'Class P Units',
      securityType: SECURITY_TYPE.profitsInterest,
      held: '100',
      cost: { cost: null, averageCost: null, reason: 'cost_not_recorded' },
      terms: { participationThreshold: '15.0000000000', underlyingClassId: classId(2) },
    });
    expect(say(profits)).toContain(
      'In a sale each takes what a share of common is paid above $15.00.',
    );
    const other = classOf({
      n: 7,
      shortName: 'Royalty Units',
      securityType: SECURITY_TYPE.other,
      held: '100',
      cost: boughtAt('100', '100', '1'),
    });
    expect(say(other)).toContain('What they are paid in a sale is not on record.');
    expect(say({ ...other, rights: [rightOf()] })).toContain(
      'What they are paid in a sale is in their rights.',
    );
  });

  it('says what a position is held as in a line, for the overview, in the order of a sale', () => {
    const held = (
      shortName: string,
      securityType: string,
      count: string | null,
      terms: ClassHeld['terms'] = { originalIssuePrice: '10.0000000000', seniorityRank: null },
    ): ClassHeld => ({ classId: classId(1), shortName, securityType, terms, held: count });
    const common = held('Common', 'security_type.common', '0');
    const preferred = held('Series B Preferred', 'security_type.preferred', '1250000');
    const warrants = held('Common Warrants', 'security_type.warrant', '50000.0000000000');
    expect(heldAs([common, preferred])).toBe('1,250,000 Series B Preferred');
    expect(heldAs([common, warrants, preferred])).toBe(
      '1,250,000 Series B Preferred and 50,000 Common Warrants',
    );
    // A note of a dollar each is told by what is owed on it.
    const note = held('Loan Notes', 'security_type.shareholder_loan_note', '2000000', {
      originalIssuePrice: '1.0000',
      seniorityRank: 1,
    });
    expect(heldAs([common, preferred, note])).toBe(
      '$2,000,000 of the Loan Notes and 1,250,000 Series B Preferred',
    );
    // How much of it is ours turns on our share of a vehicle that is not on record.
    expect(heldAs([held('Common', 'security_type.common', null)])).toBe('Common');
    expect(heldAs([common])).toBe('None of the classes on record');
    expect(heldAs([])).toBe('No class recorded yet');
  });
});

describe('a row of the table of classes', () => {
  const answer = securitiesFixture();

  it('gives every figure as the page shows it', () => {
    expect(classRow(SERIES_B, answer)).toEqual({
      classId: classId(1),
      name: 'Series B Preferred',
      type: 'Preferred shares',
      held: { text: '1,250,000' },
      cost: { text: '$12,500,000' },
      costPerShare: { text: '$10.00' },
      preference: { text: '1.0x', sub: 'of the issue price' },
      dividend: { text: 'None' },
      conversion: { text: '2:1', sub: 'at $5.00 a share' },
      ourPart: { text: '62.5%' },
      ownership: { text: '25.0%' },
    });
    // Common has no preference, no set dividend and nothing to convert into; none of it is ours.
    expect(classRow(COMMON, answer)).toMatchObject({
      held: { text: '0' },
      cost: { text: '$0' },
      costPerShare: { text: MISSING, why: 'We hold none of this class.' },
      preference: { text: 'None' },
      dividend: { text: 'None' },
      conversion: { text: 'None' },
      ourPart: { text: '0.0%' },
      ownership: { text: '0.0%' },
    });
  });

  it('shows a gap as a gap, and says which term it is', () => {
    const gaps = classOf({
      n: 3,
      shortName: 'Series C Preferred',
      held: '100',
      cost: { cost: null, averageCost: null, reason: 'cost_not_recorded' },
      conversion: {
        perUnit: null,
        words: null,
        stated: null,
        reason: 'term_missing',
        missing: [{ record: 'class', key: classId(3), terms: ['convertible'] }],
      },
    });
    const row = classRow(gaps, { ...answer, classes: [...answer.classes, gaps] });
    expect(row.preference).toEqual({
      text: MISSING,
      why: 'The liquidation preference is not on record.',
    });
    expect(row.dividend).toEqual({
      text: MISSING,
      why: 'The dividend or interest rate is not on record.',
    });
    expect(row.conversion).toEqual({
      text: MISSING,
      why: 'Whether it converts is not on record.',
    });
    expect(row.cost).toEqual({ text: MISSING, why: 'What we paid is not on record.' });
    expect(row.ourPart).toEqual({
      text: MISSING,
      why: 'The number of shares outstanding is not on record.',
    });
    expect(row.ownership).toEqual({
      text: MISSING,
      why: 'The number of shares outstanding is not on record.',
    });
  });

  it('shows the dividend with its form, and a note with its conversion price', () => {
    const paid = seriesB({ dividendRate: '0.08000000', dividendForm: 'dividend_form.cash' });
    expect(classRow(paid, answer).dividend).toEqual({ text: '8.00%', sub: 'Paid in cash' });
    const note = classOf({
      n: 4,
      shortName: 'Convertible Note',
      securityType: SECURITY_TYPE.convertibleNote,
      held: '500000',
      cost: boughtAt('500000', '500000', '1'),
      terms: {
        originalIssuePrice: '1',
        convertible: true,
        conversionPrice: '12.5000000000',
        saleConversionPrice: '12.5000000000',
        saleRepaymentMultiple: '1.000000',
        preferenceMultiple: '1.000000',
      },
    });
    expect(classRow(note, answer)).toMatchObject({
      held: { text: '$500,000' },
      costPerShare: { text: '100.00%', sub: 'of face value' },
      preference: { text: '1.0x', sub: 'of the face amount' },
      conversion: { text: '$12.50', sub: 'a share' },
    });
    const on = (terms: Partial<NonNullable<typeof note.terms>>) =>
      classRow({ ...note, terms: { ...note.terms!, ...terms } }, answer).preference;
    const bears = { dividendRate: '0.08000000' };
    expect(on(bears)).toEqual({ text: '1.0x', sub: 'of the face amount and interest' });
    const unsettled = { ...bears, preferenceMultiple: '1.500000', saleRepaymentMultiple: null };
    expect(on(unsettled)).toEqual({ text: '1.5x' });
    expect(on({ ...unsettled, preferenceBase: 'preference_base.issue_price' })).toEqual({
      text: '1.5x',
      sub: 'of the face amount',
    });
    expect(on({ ...unsettled, preferenceBase: 'preference_base.stated_amount' })).toEqual({
      text: '1.5x',
      sub: 'of the stated amount',
    });
    const warrant = classOf({
      n: 5,
      securityType: SECURITY_TYPE.warrant,
      terms: { exercisePrice: '5.0000000000' },
    });
    expect(classRow(warrant, answer).conversion).toEqual({
      text: '$5.00',
      sub: 'exercise price',
    });
  });
});

describe('our ownership as converted', () => {
  const over = (n: number, securityType: string, held = '50000') =>
    classOf({
      n,
      held,
      securityType,
      count: { outstanding: '100000', countedOn: '2022-03-31' },
      ownership: {
        outstanding: '100000',
        ratio: '0',
        asConverted: '0',
        fullyDiluted: '100000',
        ours: held,
        part: '0',
      },
    });

  it('says of ours over another class why they add nothing yet', () => {
    const answer = securitiesFixture();
    const owned = (cls: typeof SERIES_B) => classRow(cls, answer).ownership;
    expect(owned(over(5, SECURITY_TYPE.warrant))).toEqual({ text: '0.0%', sub: 'until exercised' });
    expect(owned(over(5, SECURITY_TYPE.option))).toEqual({ text: '0.0%', sub: 'until exercised' });
    expect(owned(over(5, SECURITY_TYPE.profitsInterest))).toEqual({
      text: '0.0%',
      sub: 'not counted',
    });
    // None of these is ours, so there is nothing to explain.
    expect(owned(over(5, SECURITY_TYPE.warrant, '0'))).toEqual({ text: '0.0%' });
  });

  it('says beside the whole what of ours it leaves out', () => {
    const base = securitiesFixture();
    expect(ownedCell(base)).toEqual({ text: '25.0%' });
    const held = (...types: string[]) =>
      ownedCell({ ...base, classes: [...base.classes, ...types.map((t, i) => over(5 + i, t))] });
    expect(held(SECURITY_TYPE.warrant)).toEqual({ text: '25.0%', sub: 'without our warrants' });
    expect(held(SECURITY_TYPE.warrant, SECURITY_TYPE.warrant, SECURITY_TYPE.option)).toEqual({
      text: '25.0%',
      sub: 'without our warrants and options',
    });
    const none = { total: null, ours: null, ownership: null, reason: 'stack_incomplete' as const };
    expect(
      ownedCell({
        ...base,
        company: { ...base.company, complete: false, said: null },
        ownership: { ...base.ownership, asConverted: none },
      }),
    ).toEqual({
      text: MISSING,
      why: 'Nobody has said yet that these are all the classes of the company.',
    });
  });
});

describe('why a figure is not there', () => {
  const answer = securitiesFixture();
  it('names the class and the term in words', () => {
    expect(
      whyNot(
        'term_missing',
        [{ record: 'class', key: classId(1), terms: ['dayCount', 'firstCompoundingDate'] }],
        answer,
      ),
    ).toBe('Not on record for Series B Preferred: the day count and the first compounding date.');
  });
  it('says what is not said of the company', () => {
    const company = (over: Partial<typeof answer.company>) => ({
      ...answer,
      classes: answer.classes.map((cls) => ({ ...cls, count: null })),
      company: { ...answer.company, complete: false, ...over },
    });
    expect(whyNot('stack_incomplete', [], company({ said: null }))).toBe(
      'Nobody has said yet that these are all the classes of the company.',
    );
    expect(whyNot('stack_incomplete', [], company({ addedSince: [classId(2)] }))).toBe(
      'Common was recorded after someone said that these are all the classes of the company.',
    );
    expect(
      whyNot('stack_incomplete', [], company({ withoutCount: [classId(2), classId(1)] })),
    ).toBe('The number of shares outstanding is not on record for Common and Series B Preferred.');
  });
  it('says every other reason in words', () => {
    expect(whyNot('instrument_not_modeled', [], { ...answer })).toBe(
      'The record holds a class of a kind this figure is not worked out for.',
    );
    expect(whyNot('no_residual_holder', [], answer)).toBe(
      'No class of common with shares outstanding is on record.',
    );
    expect(whyNot('no_locked_mark', [], answer)).toBe('No approved value is on record.');
  });
});

describe('a class that pays its dividend in shares', () => {
  const PAID = {
    ...seriesB({ dividendRate: '0.08000000', dividendForm: 'dividend_form.pik_shares' }),
    shortName: 'Series P Preferred',
  };
  const { company, ownership } = securitiesFixture();

  it('and was counted before the last ones came to us has no figure made of that count', () => {
    const cls = { ...PAID, ourPart: null };
    const none = { total: null, ours: null, ownership: null, reason: 'stack_incomplete' as const };
    const answer = securitiesFixture({
      classes: [COMMON, cls],
      company: { ...company, withoutCount: [classId(1)] },
      ownership: { ...ownership, asConverted: none },
    });
    const why =
      'Series P Preferred was last counted on Mar 31, 2022, and more of it was paid to us as a dividend since. How many are outstanding now is not on record.';
    expect(classRow({ ...cls, ownership: null }, answer)).toMatchObject({
      ourPart: { text: MISSING, why },
      ownership: { text: MISSING, why },
    });
    // One that was never counted is named beside it.
    const both = { ...answer, company: { ...company, withoutCount: [classId(1), classId(2)] } };
    const common = { ...COMMON, count: null };
    expect(whyNot('stack_incomplete', [], { ...both, classes: [common, cls] })).toBe(
      `The number of shares outstanding is not on record for Common. ${why}`,
    );
  });

  it('and was counted after what we hold of it was last on record asks about ours', () => {
    const counted = { ...PAID, count: { outstanding: '2343320', countedOn: '2024-03-31' } };
    const says = (cls: typeof SERIES_B, over: Partial<typeof counted.terms> = {}) =>
      behindWords(
        securitiesFixture({ classes: [COMMON, { ...cls, terms: { ...cls.terms!, ...over } }] }),
      );
    const words =
      'Series P Preferred pays its dividend in shares and was counted on Mar 31, 2024. What we hold of it is on record from Mar 31, 2022: if that dividend added to ours too, give what we hold from Mar 31, 2024 on. Until then our part of a sale comes out too low.';
    expect(says(counted)).toEqual([words]);
    expect(says(counted, { dividendForm: 'dividend_form.election' })).toEqual([words]);
    // Counted on the day of what we hold, paid another way, or none of it ours: nothing to ask.
    expect(says(PAID)).toEqual([]);
    expect(says(counted, { dividendForm: 'dividend_form.pik_accrete' })).toEqual([]);
    expect(says(counted, { dividendRate: '0.00000000' })).toEqual([]);
    expect(says({ ...counted, holding: { ...counted.holding, held: '0' } })).toEqual([]);
  });
});

describe('the classes in the order a sale pays them', () => {
  it('puts the claims first by rank, then the common, then what is exercised over it', () => {
    const of = (n: number, shortName: string, securityType: string, seniorityRank: number | null) =>
      classOf({ n, shortName, securityType, terms: { seniorityRank } });
    const classes = [
      COMMON,
      of(3, 'Warrants', SECURITY_TYPE.warrant, null),
      of(4, 'Series A Preferred', SECURITY_TYPE.preferred, 2),
      of(5, 'Series S Preferred', SECURITY_TYPE.preferred, null),
      of(6, 'Loan Note', SECURITY_TYPE.loanNote, 1),
      { ...SERIES_B, terms: { ...SERIES_B.terms!, seniorityRank: 2 } },
    ];
    expect(inOrder(classes).map(({ shortName }) => shortName)).toEqual([
      'Loan Note',
      'Series A Preferred',
      'Series B Preferred',
      'Series S Preferred',
      'Common',
      'Warrants',
    ]);
  });
});

describe('what the record says that cannot be right', () => {
  it('says it once, with the class it is about', () => {
    const { ownership } = securitiesFixture();
    const finding = {
      code: 'holding_above_outstanding' as const,
      classId: classId(1),
      eventKey: null,
      shares: '250000',
    };
    const answer = securitiesFixture({ ownership: { ...ownership, findings: [finding, finding] } });
    expect(findingWords(answer)).toEqual([
      'By the record we hold more Series B Preferred than there are: check the shares held and the shares outstanding.',
    ]);
    expect(findingWords(securitiesFixture())).toEqual([]);
  });
});

describe('the classes a sale on a day leaves out', () => {
  it('names one whose terms start after that day', () => {
    expect(notBegunWords([classId(1)], [COMMON, SERIES_B], '2022-03-30')).toEqual([
      'Series B Preferred: left out, since its terms on record start after Mar 30, 2022. If it was there by then, the day in "Terms from" is too late.',
    ]);
    expect(notBegunWords([], [COMMON, SERIES_B], '2022-03-30')).toEqual([]);
  });
});

describe('what our shares cost beside what the position has at cost', () => {
  const says = (costApart: PositionSecurities['costApart']) =>
    costWords(securitiesFixture({ costApart }));
  const TAIL =
    'A class, a purchase or a cost is missing here or wrong. Until it is put right, what we paid and the multiple of a sale are those of the classes alone.';

  it('is said while the two are apart, with the day of the schedule that says the other', () => {
    expect(says({ classes: '12500000', onRecord: '15000000', statedOn: '2025-03-31' })).toEqual([
      `By the classes on record what we hold cost $12,500,000, and this position has $15,000,000 at cost as of Mar 31, 2025. ${TAIL}`,
    ]);
    expect(says({ classes: '12500000', onRecord: '10000000', statedOn: null })).toEqual([
      `By the classes on record what we hold cost $12,500,000, and $10,000,000 was paid in for this position. ${TAIL}`,
    ]);
    expect(says(null)).toEqual([]);
  });
});

describe('a dividend or an interest in cash that nobody recorded a payment of', () => {
  const inCash = { dividendRate: '0.08', dividendForm: 'dividend_form.cash' };
  const preference = {
    perShare: '14.2',
    accreted: '10',
    accrued: '4.2',
    reason: null,
    missing: [],
  };
  const cls = { ...seriesB(inCash), preference, unpaidSince: '2019-12-31' };
  const note = classOf({
    n: 3,
    shortName: 'Loan Notes',
    securityType: 'security_type.shareholder_loan_note',
    held: '5000000',
    terms: { ...inCash, originalIssuePrice: '1' },
  });

  it('is said to count as owed since the day it accrues from', () => {
    expect(say(cls)).toContain(
      'They earn 8.00% a year, paid in cash. No payment of it is on record, so all of it since Dec 31, 2019 counts as still owed: $14.20 a share on Mar 31, 2025.',
    );
    expect(say({ ...note, unpaidSince: '2019-12-31' })).toContain(
      'It earns 8.00% a year, paid in cash. No payment of it is on record, so all of it since Dec 31, 2019 counts as still owed.',
    );
    expect(say(note)).not.toContain('No payment of it is on record');
  });

  it('is said beside a sale, class by class, with what to put right', () => {
    expect(
      unpaidWords(
        securitiesFixture({ classes: [COMMON, cls, { ...note, unpaidSince: '2021-06-30' }] }),
      ),
    ).toEqual([
      'No payment of the dividend on Series B Preferred is on record, so a sale counts all of it since Dec 31, 2019 as still owed. If it was paid up to a later day, correct the day it accrues from.',
      'No payment of the interest on Loan Notes is on record, so a sale counts all of it since Jun 30, 2021 as still owed. If it was paid up to a later day, correct the day it accrues from.',
    ]);
    expect(unpaidWords(securitiesFixture())).toEqual([]);
  });
});

describe('how what we hold came to us', () => {
  it('says what was bought, for how much, and at what price', () => {
    expect(movementWords(movementOf(), SERIES_B)).toBe(
      'Bought 1,250,000 for $12,500,000, $10.00 a share.',
    );
    expect(movementWords(movementOf({ cost: null }), SERIES_B)).toBe(
      'Bought 1,250,000. What they cost is not on record.',
    );
    expect(movementWords(movementOf({ cost: '0' }), SERIES_B)).toBe(
      'Bought 1,250,000 for nothing.',
    );
  });

  it('names any other change by its kind, and counts what went out without a sign', () => {
    const sold = movementOf({ movementKind: 'movement_kind.sale', shares: '-250000', cost: null });
    expect(movementWords(sold, SERIES_B)).toBe('Sale: 250,000.');
    const viaFund = movementOf({ heldVia: 'held_via.vehicle' });
    expect(movementWords(viaFund, SERIES_B)).toBe(
      'Bought 1,250,000 for $12,500,000, $10.00 a share, through a vehicle.',
    );
  });

  it('counts a note of a dollar each by its face amount', () => {
    const note = classOf({
      shortName: 'Loan Note',
      securityType: SECURITY_TYPE.loanNote,
      terms: { originalIssuePrice: '1' },
      cost: boughtAt('5000000', '4900000', '0.98'),
    });
    expect(movementWords(movementOf({ shares: '5000000', cost: '4900000' }), note)).toBe(
      'Bought $5,000,000 for $4,900,000, 98.00% of face value.',
    );
  });
});

describe('what a share is worth at the value on record', () => {
  const at = (cls: Partial<typeof SERIES_B>, mark = {}) => {
    const answer = securitiesFixture();
    return worthWords(
      { ...SERIES_B, ...cls },
      { ...answer, mark: { ...answer.mark, periodEnd: '2024-12-31', ...mark } },
    );
  };

  it('says the value of a share, of ours, and over what they cost', () => {
    expect(
      at({ valuePerShare: '12', value: '15000000', valueReason: null, valueToCost: '1.2' }),
    ).toBe(
      'At the approved value as of Dec 31, 2024 a share is worth $12.00 and ours $15.0M in all, 1.20x what they cost.',
    );
    expect(at({ valuePerShare: '12', value: '15000000', valueReason: null })).toBe(
      'At the approved value as of Dec 31, 2024 a share is worth $12.00 and ours $15.0M in all.',
    );
  });

  it('says it of a note by its face value or by the note, and of a warrant by the warrant', () => {
    const worth = { valueReason: null, value: '19400000', valueToCost: '1.11' };
    const note = (originalIssuePrice: string): Partial<typeof SERIES_B> => ({
      ...worth,
      securityType: SECURITY_TYPE.loanNote,
      terms: { ...SERIES_B.terms!, originalIssuePrice },
    });
    expect(at({ ...note('1'), valuePerShare: '1.1141' })).toBe(
      'At the approved value as of Dec 31, 2024 ours is worth 111.41% of its face value, $19.4M in all, 1.11x what it cost.',
    );
    expect(at({ ...note('1000'), valuePerShare: '1114.1' })).toBe(
      'At the approved value as of Dec 31, 2024 a note is worth $1,114.10 and ours $19.4M in all, 1.11x what they cost.',
    );
    const warrant = { ...worth, securityType: SECURITY_TYPE.warrant, valuePerShare: '2.5' };
    expect(at(warrant)).toContain('a warrant is worth $2.50 and ours $19.4M in all');
    expect(at({ ...warrant, valuePerShare: null, valueReason: 'no_locked_mark' })).toBe(
      'What a warrant is worth is not known. No approved value is on record.',
    );
  });

  it('says what it lacks, and nothing of a class we do not hold', () => {
    expect(at({ valueReason: 'no_locked_mark' }, { periodEnd: null })).toBe(
      'What a share is worth is not known. No approved value is on record.',
    );
    expect(worthWords(COMMON, securitiesFixture())).toBeNull();
  });
});
