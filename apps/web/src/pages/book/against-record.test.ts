import { describe, expect, it } from 'vitest';
import { STATEMENT_LINES } from '@pb/calc';
import type { CheckedLine } from '@pb/contracts';
import {
  earlierStatement,
  growthStatement,
  oneAccountFixture,
  STATED,
  statementsFixture,
} from '../../test/fixtures-statements.js';
import {
  differenceOf,
  groupOf,
  leadWords,
  lineName,
  ofWhich,
  openWords,
  parseStatementsSearch,
  paymentMissing,
  resultOf,
} from './against-record.js';

/** A statement against our record, in words (docs/08 section 28, decision 0041 D41). */

const line = (more: Partial<CheckedLine>): CheckedLine => ({
  line: 'contributions',
  stated: '1',
  ours: '1',
  difference: '0',
  answer: 'agrees',
  because: null,
  says: null,
  ...more,
});

describe('a line', () => {
  it('has the name its form gives it, whichever it is', () => {
    const names = STATEMENT_LINES.map((one) => lineName({ line: one }));
    expect(names).toEqual([
      'Commitment',
      'Opening balance',
      'Contributions in the period',
      'Distributions in the period',
      'Contributions to date',
      'Distributions to date',
      'Recallable distributions to date',
      'Unfunded',
      'Closing balance',
    ]);
  });

  it('says by how much the statement gives more or less, in its own currency', () => {
    const apart = (difference: string, currency = 'USD'): string =>
      differenceOf(line({ answer: 'differs', difference }), currency);
    expect(apart('250000')).toBe('$250,000 more');
    expect(apart('-250000.5')).toBe('$250,000.50 less');
    expect(apart('-1200000', 'EUR')).toBe('EUR 1,200,000 less');
    expect(differenceOf(line({ difference: '0.4' }), 'USD')).toBe('Agrees');
    expect(differenceOf(line({ answer: 'not_compared', difference: '3' }), 'USD')).toBe(
      'Not compared',
    );
  });
});

describe('a statement', () => {
  const [growth, client, fern, cedar] = statementsFixture().items;
  if (!growth || !client || !fern || !cedar) throw new Error('four statements');

  it('stands in the list of what came of it', () => {
    expect([growth, client, fern, cedar].map(groupOf)).toEqual([
      'differs',
      'differs',
      'open',
      'agrees',
    ]);
    expect([growth, client, fern, cedar].map((said) => resultOf(said))).toEqual([
      { tone: 'watch', words: '1 line differs' },
      { tone: 'watch', words: '2 lines differ' },
      { tone: 'neutral', words: '1 of 2 lines compared' },
      { tone: 'good', words: 'Every line agrees' },
    ]);
    const open = line({ answer: 'not_compared', ours: null, difference: null });
    expect(resultOf({ ...fern, lines: [open] }).words).toBe('Nothing to compare it with');
    expect(resultOf({ ...cedar, lines: [line({})] }).words).toBe('Its line agrees');
  });

  it('names the lines the record says nothing of, and its source and day', () => {
    expect(openWords(fern)).toBe('Not compared: contributions to date.');
    expect(openWords(cedar)).toBeNull();
    expect(ofWhich(growth)).toBe('Sep 30, 2026, capital account statement');
    expect(ofWhich(fern)).toBe('Sep 30, 2026, holdings schedule');
  });

  it('asks for a payment where more was stated than is on record, and only there', () => {
    expect(paymentMissing(growth)).toBe('contribution');
    // It states less than we have, and what may be called again is no payment of its own.
    expect(paymentMissing(client)).toBeNull();
    const received = line({ line: 'received', answer: 'differs', difference: '5' });
    expect(paymentMissing({ ...growth, lines: [received] })).toBe('distribution');
    // The first payments of an account are what the opening balances are for.
    expect(paymentMissing(fern)).toBeNull();
    expect(paymentMissing(earlierStatement())).toBeNull();
  });
});

it('says how many of the accounts have something to compare', () => {
  const all = statementsFixture();
  expect(leadWords(all)).toBe(
    '4 of 7 accounts on record have a statement to compare. The latest of each is shown.',
  );
  expect(leadWords({ ...all, items: [growthStatement()] })).toMatch(
    /^1 of 7 accounts on record has /,
  );
  expect(leadWords({ ...all, accounts: 4 })).toMatch(/^Each of the 4 accounts on record has /);
  expect(leadWords({ ...oneAccountFixture(), accounts: 1, items: [growthStatement()] })).toBe(
    'The one account on record has a statement to compare.',
  );
});

it('takes from the address the id of one account, and nothing else', () => {
  expect(parseStatementsSearch({ account: STATED.growthPosition, page: 2 })).toEqual({
    account: STATED.growthPosition,
  });
  expect(parseStatementsSearch({ account: 'growth' })).toEqual({});
  expect(parseStatementsSearch({})).toEqual({});
});
