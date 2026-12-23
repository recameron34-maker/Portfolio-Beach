import { describe, expect, it } from 'vitest';
import { securityClassRead } from '@pb/contracts';
import type { SecurityClassRead } from '@pb/contracts';
import { SECURITY_TYPE } from '@pb/validation';
import { classHistory } from './history.js';
import {
  classId,
  COMMON,
  historyFixture,
  rightVersionOf,
  SERIES_B,
  versionOf,
} from './securities.fixtures.js';

const CLASSES = [SERIES_B, COMMON];
const told = (over: Partial<SecurityClassRead>) => classHistory(historyFixture(over), CLASSES);

describe('what was recorded of a class', () => {
  it('has fixtures the API may answer', () => {
    expect(securityClassRead.parse(historyFixture())).toEqual(historyFixture());
  });

  it('tells the first version by what it says, with who and when', () => {
    const [first] = told({
      versions: [versionOf({ terms: { originalIssuePrice: '10', seniorityRank: 1 } })],
    });
    expect(first).toEqual({
      key: versionOf({}).id,
      what: 'Terms from Mar 31, 2022',
      version: 1,
      state: 'Current',
      who: 'Entered and approved by Sample Operations One on Jan 5, 2026.',
      why: null,
      source: versionOf({}).source,
      changes: [
        { label: 'Issue price', was: null, is: '$10.00' },
        { label: 'Rank in a sale', was: null, is: '1' },
      ],
    });
  });

  it('tells a correction by what it changed, old and new, and a term it took out', () => {
    const [second, first] = told({
      versions: [
        versionOf({
          state: 'Superseded',
          terms: { originalIssuePrice: '10', conversionPrice: '5', dividendRate: '0.08' },
        }),
        versionOf({
          n: 2,
          version: 2,
          revisionReason: 'The agreement says $12.50.',
          approvedAt: '2026-02-01T09:00:00.000Z',
          terms: { originalIssuePrice: '12.5', conversionPrice: '5' },
          note: 'See the side letter.',
        }),
      ],
    });
    expect(first).toMatchObject({ version: 1, state: 'Replaced' });
    expect(second).toMatchObject({
      version: 2,
      state: 'Current',
      why: 'The agreement says $12.50.',
      changes: [
        { label: 'Issue price', was: '$10.00', is: '$12.50' },
        { label: 'Dividend or interest rate', was: '8.00%', is: null },
        { label: 'Note', was: null, is: 'See the side letter.' },
      ],
    });
  });

  it('gives no reason where the only one is the row of a file it came from', () => {
    const [second] = told({
      versions: [
        versionOf({ state: 'Superseded' }),
        versionOf({ n: 2, version: 2, revisionReason: versionOf({}).source.note }),
      ],
    });
    expect(second?.why).toBeNull();
  });

  it('tells terms from a later day by what they change, and says nothing of what they leave as it is', () => {
    const [later] = told({
      versions: [
        versionOf({ terms: { originalIssuePrice: '10', dividendRate: '0.08' } }),
        versionOf({
          n: 2,
          version: 2,
          approvedAt: '2026-02-01T09:00:00.000Z',
          terms: { effectiveFrom: '2024-06-30', originalIssuePrice: '10', dividendRate: '0.1' },
        }),
      ],
    });
    expect(later).toMatchObject({
      what: 'Terms from Jun 30, 2024',
      changes: [{ label: 'Dividend or interest rate', was: '8.00%', is: '10.00%' }],
    });
  });

  it('tells terms that were moved to another day from the ones they replaced', () => {
    const [moved] = told({
      versions: [
        versionOf({ state: 'Superseded', terms: { originalIssuePrice: '10' } }),
        versionOf({
          n: 2,
          version: 2,
          approvedAt: '2026-02-01T09:00:00.000Z',
          terms: { effectiveFrom: '2022-06-30', originalIssuePrice: '10' },
        }),
      ],
    });
    expect(moved?.changes).toEqual([
      { label: 'Terms from', was: 'Mar 31, 2022', is: 'Jun 30, 2022' },
    ]);
  });

  it('names the class another converts into, and who entered it apart from who approved it', () => {
    const [first] = told({
      versions: [
        versionOf({
          terms: { underlyingClassId: classId(2) },
          enteredBy: { id: classId(90), name: 'Sample Deal Lead' },
        }),
      ],
    });
    expect(first).toMatchObject({
      who: 'Entered by Sample Deal Lead, approved by Sample Operations One on Jan 5, 2026.',
      changes: [{ label: 'Converts into', was: null, is: 'Common' }],
    });
  });

  it('tells rights beside the terms, the latest first, each against its own earlier version', () => {
    const history = told({
      versions: [versionOf({ terms: { originalIssuePrice: '10' } })],
      rights: [
        rightVersionOf({ state: 'Superseded', summary: 'One seat on the board.' }),
        rightVersionOf({
          n: 2,
          version: 2,
          approvedAt: '2026-03-01T09:00:00.000Z',
          summary: 'Two seats on the board.',
          affectsWaterfall: false,
        }),
        rightVersionOf({
          n: 3,
          key: 2,
          state: 'Withdrawn',
          withdrawnReason: 'It belongs to another class.',
          approvedAt: '2026-01-06T09:00:00.000Z',
          rightType: 'right_type.redemption',
          summary: 'May be redeemed after year five.',
          affectsWaterfall: null,
        }),
      ],
    });
    expect(history.map(({ what, version, state }) => [what, version, state])).toEqual([
      ['Board seat', 2, 'Current'],
      ['Redemption', 1, 'Taken out'],
      ['Terms from Mar 31, 2022', 1, 'Current'],
      ['Board seat', 1, 'Replaced'],
    ]);
    expect(history[0]?.changes).toEqual([
      { label: 'Summary', was: 'One seat on the board.', is: 'Two seats on the board.' },
    ]);
    expect(history[1]).toMatchObject({
      why: 'It belongs to another class.',
      changes: [{ label: 'Summary', was: null, is: 'May be redeemed after year five.' }],
    });
  });

  it('reads every kind of class', () => {
    const [first] = classHistory(
      historyFixture({
        securityType: SECURITY_TYPE.loanNote,
        versions: [versionOf({ terms: { maturityDate: '2029-12-31' } })],
      }),
      [],
    );
    expect(first?.changes).toEqual([{ label: 'Maturity', was: null, is: 'Dec 31, 2029' }]);
  });
});
