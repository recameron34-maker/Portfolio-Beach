import { describe, expect, it } from 'vitest';
import { BOOK_NEEDS, HELD_BACK } from '@pb/contracts';
import type { BookNeed, MissingGap, MissingItem } from '@pb/contracts';
import { LACKING, missingFixture } from '../../test/fixtures-missing.js';
import {
  aboutWords,
  heldBackWords,
  HOW_TO,
  isNeeded,
  NEED_WORDS,
  onRecordWords,
  whoWords,
  withoutWords,
} from './missing-words.js';

/* What is missing in words (docs/04 M1, decision 0041 D17). */

const gapOf = (need: BookNeed): MissingGap => {
  const found = missingFixture().gaps.find((gap) => gap.need === need);
  if (found === undefined) throw new Error(`nothing lacks ${need}`);
  return found;
};
const itemOf = (need: BookNeed, id: string): MissingItem => {
  const found = gapOf(need).items.find((item) => (item.investmentId ?? item.commitmentId) === id);
  if (found === undefined) throw new Error(`${id} does not lack ${need}`);
  return found;
};

describe('what is not worked out without it', () => {
  it.each([
    [['irr'], 'No IRR'],
    [['value', 'multiple', 'irr'], 'No value, multiple or IRR'],
    [
      ['paid_in', 'received', 'multiple', 'irr', 'holding_period'],
      'No total paid in, total received, multiple, IRR or holding period',
    ],
    [['company_figures', 'value_creation'], 'No complete company figures, not in value creation'],
    [['value_creation', 'entry_metrics'], 'No complete entry metrics, not in value creation'],
    [['plan'], 'No comparison with the base case'],
    [['value_creation'], 'Not in value creation'],
    [
      ['holding_period', 'vintage', 'earlier_dates'],
      'No holding period, vintage not known, not counted before the first date on record',
    ],
    [['vintage'], 'Vintage not known'],
    [['earlier_dates'], 'Not counted before the first date on record'],
    [['sector', 'geography'], 'Shown as "Not recorded" by sector and by geography'],
    [['sector'], 'Shown as "Not recorded" by sector'],
    [['geography'], 'Shown as "Not recorded" by geography'],
    [['client_figures'], 'No look-through figures for the client'],
    [['fund_terms'], 'Fees and end dates not known'],
    [['sale_proceeds'], 'No answer to what we would receive in a sale'],
    [['nav_by_quarter'], 'No NAV by quarter'],
    [['unfunded', 'committed'], 'No unfunded amount or commitment'],
  ] as const)('says %j once and in a line', (codes, words) => {
    expect(heldBackWords(codes)).toBe(words);
  });

  it('says of what is only useful that no figure needs it', () => {
    expect(withoutWords('base_case', ['plan'])).toBe(
      'Useful, not needed: no comparison with the base case',
    );
    expect(withoutWords('fund_terms', ['fund_terms'])).toBe(
      'Useful, not needed: fees and end dates not known',
    );
    // A quarter that is missing holds back the same comparison, and figures too.
    expect(withoutWords('quarter', ['company_figures', 'plan'])).toBe(
      'No complete company figures or comparison with the base case',
    );
  });

  it('says of an exchange rate that what waits for it is known in its own currency', () => {
    const [value, paid, latest] = missingFixture(['exchange_rate']).gaps[0]!.items;
    expect(
      [value, paid, latest].map((item) => withoutWords('exchange_rate', item!.holdsBack)),
    ).toEqual([
      'No value, multiple, IRR or NAV by quarter in another currency than its own',
      'No total paid in, multiple or IRR in another currency than its own',
      'No commitment or unfunded amount in another currency than its own',
    ]);
    // Where no figure is named there is nothing to say it of.
    expect(withoutWords('exchange_rate', ['value_creation'])).toBe('Not in value creation');
  });

  it('has words for everything a gap can hold back', () => {
    for (const code of HELD_BACK) expect(heldBackWords([code]), code).toMatch(/^[A-Z].{4,}[^.]$/);
  });
});

describe('how many have it', () => {
  it.each([
    [12, 12, 'All 12'],
    [11, 14, '11 of 14'],
    [0, 3, 'None of 3'],
    [1, 1, '1 of 1'],
    [0, 1, '0 of 1'],
    [1200, 2000, '1,200 of 2,000'],
    [2000, 2000, 'All 2,000'],
  ])('says %i of %i as "%s"', (has, of, words) => {
    expect(onRecordWords({ has, of })).toBe(words);
  });
});

describe('whom it is about', () => {
  it('counts the positions, and what is not one by its own name', () => {
    expect(whoWords(gapOf('payments'))).toBe('3 positions');
    expect(whoWords(gapOf('received'))).toBe('1 position');
    expect(whoWords(gapOf('value'))).toBe('2 positions and 1 commitment');
    expect(whoWords(gapOf('commitment_date'))).toBe('1 commitment');
    expect(whoWords(gapOf('client_share'))).toBe('1 client share');
    expect(whoWords(gapOf('fund_terms'))).toBe('1 fund');
    expect(whoWords(missingFixture(['exchange_rate']).gaps[0]!)).toBe('3 rates');
  });

  it('names an exchange rate by its currency and its day, and never by a vehicle', () => {
    const [value, , latest] = missingFixture(['exchange_rate']).gaps[0]!.items;
    expect(aboutWords(value!)).toBe(
      'EUR on Jun 30, 2026. For the value of MI-001 and the NAV by quarter of MI-001. Fill in US dollars for one unit.',
    );
    expect(aboutWords(latest!)).toMatch(
      /^EUR, the latest rate\. For what was committed .+ days old\. Fill in Date and US dollars for one unit\.$/,
    );
  });

  it('names one by what it is and where it is held, and says what to fill in', () => {
    expect(aboutWords(itemOf('payments', LACKING.alder))).toBe(
      'Trial Alder Systems in Sample Beach Co-Invest I. No payment is on record. Fill in Date and Amount.',
    );
    expect(aboutWords(itemOf('value', LACKING.clientsOwn))).toBe(
      'Example Growth Partners IV in Sample Harvest Account, for Example Pension Plan. Fill in Period end, Closing balance, Contributions to date and Distributions to date.',
    );
    // A label that explains itself after a comma is named by its first words.
    expect(aboutWords(itemOf('quarter', LACKING.cedar))).toBe(
      'Trial Cedar Holdings in Sample Beach Co-Invest I. Fill in Quarter end, Revenue, EBITDA, Enterprise value and Net debt.',
    );
  });
});

describe('each need', () => {
  it('has a name of its own', () => {
    const names = BOOK_NEEDS.map((need) => NEED_WORDS[need]);
    expect(new Set(names).size).toBe(names.length);
    for (const name of names) expect(name).toMatch(/^[A-Z][^.]+$/);
  });

  it('is needed, but for the three that are only useful to have', () => {
    expect(BOOK_NEEDS.filter((need) => !isNeeded(need))).toEqual([
      'base_case',
      'fund_terms',
      'securities',
    ]);
  });

  it('is explained in whole sentences, where it has to be', () => {
    for (const words of Object.values(HOW_TO)) expect(words).toMatch(/^[A-Z].+\.$/);
  });
});
