import { describe, expect, it } from 'vitest';
import { citeDisclosure, isCitationRefusal } from './controls-disclosure.js';
import { citedStatisticRefusals, statisticCiter } from './controls-statistic.js';
import type { RegisterStatistic } from './controls-statistic.js';

/*
 * Which statistic a report cites, and the register judged again at a package's approval
 * (docs/18 section 21, decision 0031 D26 and "As built: Group E, S29 and S30", decision 2).
 * The clock is injected: every call names the day it is taken on.
 */

const LABEL = (name: string): string =>
  name === 'co_investments_completed' ? 'Co-investments completed' : name;
const CO = 'co_investments_completed';

const statistic = (asOf: string, over: Partial<RegisterStatistic> = {}): RegisterStatistic => ({
  id: `5a000000-0000-4000-8000-${asOf.replaceAll('-', '').padStart(12, '0')}`,
  name: CO,
  value: '12',
  unit: 'count',
  asOf,
  expiresAt: '2030-06-30',
  state: 'Approved',
  ...over,
});

const cited = ({ id, name, value, unit, asOf, expiresAt }: RegisterStatistic) => ({
  id,
  name,
  value,
  unit,
  asOf,
  expiresAt,
});

describe('a report refused for something it must cite', () => {
  const refusalOf = (answer: object): string =>
    'refused' in answer && typeof answer.refused === 'string' ? answer.refused : '';

  it('is told apart, whichever of the two registers it is settled in, as the page shows it', () => {
    const none = statisticCiter([], '2025-08-01', LABEL)(CO, '2025-06-30');
    const expired = statisticCiter(
      [statistic('2025-03-31', { expiresAt: '2025-07-31' })],
      '2025-08-01',
      LABEL,
    )(CO, '2025-06-30');
    const moved = statisticCiter(
      [statistic('2025-03-31', { recounted: '13' })],
      '2025-08-01',
      LABEL,
    )(CO, '2025-06-30');
    const wording = citeDisclosure([], 'classification', '2025-06-30', {
      report: 'package',
      basis: 'gross',
      formats: ['xlsx'],
    });
    for (const answer of [none, expired, moved, wording]) {
      expect(refusalOf(answer)).not.toBe('');
      expect(isCitationRefusal(`Generate: Blocked by a rule. ${refusalOf(answer)}`)).toBe(true);
    }
    expect(isCitationRefusal('The package preparer cannot approve it')).toBe(false);
  });
});

describe('which statistic a report cites (decision 2)', () => {
  it('generation cites the latest Approved statistic not after the period end', () => {
    const register = [
      statistic('2024-12-31', { value: '10' }),
      statistic('2025-03-31', { value: '11' }),
      // Not Approved, or after the period end: never cited for it.
      statistic('2025-06-30', { value: '13', state: 'Proposed' }),
      statistic('2025-06-30', {
        value: '13',
        state: 'Withdrawn',
        id: '5a000000-0000-4000-8000-0000000000aa',
      }),
      statistic('2025-09-30', { value: '14' }),
      // Another statistic of the register is not this one.
      statistic('2025-06-30', { name: 'another', value: '99' }),
    ];
    const cite = statisticCiter(register, '2025-08-01', LABEL);
    expect(cite(CO, '2025-06-30')).toEqual(cited(register[1]!));
    // On the as-of date itself it is cited; a later period end cites the later one.
    expect(cite(CO, '2025-03-31')).toEqual(cited(register[1]!));
    expect(cite(CO, '2025-12-31')).toEqual(cited(register[4]!));
  });

  it('with no Approved statistic as of the period end or earlier, refuses by name and day', () => {
    const cite = statisticCiter([statistic('2025-03-31')], '2025-08-01', LABEL);
    expect(cite(CO, '2024-12-31')).toEqual({
      refused:
        'Co-investments completed: no Approved statistic is as of Dec 31, 2024 or an earlier day, so the package cannot cite it. Investor relations propose one and another person approves it first.',
    });
    expect(statisticCiter([], '2025-08-01', LABEL)(CO, '2025-06-30')).toHaveProperty('refused');
  });

  it('an expired statistic refuses generation, naming it, and an earlier one never stands in', () => {
    const register = [
      statistic('2024-12-31', { expiresAt: '2030-06-30' }),
      statistic('2025-03-31', { expiresAt: '2025-07-31' }),
    ];
    // On its expiry day it is still cited; the day after, the latest is expired and refused.
    expect(statisticCiter(register, '2025-07-31', LABEL)(CO, '2025-06-30')).toEqual(
      cited(register[1]!),
    );
    expect(statisticCiter(register, '2025-08-01', LABEL)(CO, '2025-06-30')).toEqual({
      refused:
        'Co-investments completed as of Mar 31, 2025 expired on Jul 31, 2025, so the package cannot cite it. Investor relations propose it again with a later expiry and another person approves it first.',
    });
  });
});

describe('the register judged again at approval (decision 2)', () => {
  const live = statistic('2025-03-31', { expiresAt: '2025-09-30' });

  it('passes a cited statistic still Approved and not expired, even once a later one is approved', () => {
    const later = statistic('2025-06-30');
    expect(citedStatisticRefusals([cited(live)], [live, later], '2025-09-30', LABEL)).toEqual([]);
    expect(citedStatisticRefusals([], [live], '2025-09-30', LABEL)).toEqual([]);
  });

  it('a withdrawn statistic refuses approval by name', () => {
    const withdrawn = { ...live, state: 'Withdrawn' };
    expect(citedStatisticRefusals([cited(live)], [withdrawn], '2025-08-01', LABEL)).toEqual([
      'Co-investments completed as of Mar 31, 2025 is no longer Approved: it was withdrawn after the package cited it. Send the package back and generate it again to cite the statistic approved now.',
    ]);
    // One the register no longer holds is refused the same way: nothing is approved on a guess.
    expect(citedStatisticRefusals([cited(live)], [], '2025-08-01', LABEL)).toHaveLength(1);
  });

  it('an expired statistic refuses approval if it expired since the generation', () => {
    expect(citedStatisticRefusals([cited(live)], [live], '2025-10-01', LABEL)).toEqual([
      'Co-investments completed as of Mar 31, 2025 expired on Sep 30, 2025, after the package cited it. Send the package back and generate it again to cite one that has not expired.',
    ]);
  });
});

describe('a statistic counted again at its own as-of date (finding 6)', () => {
  it('refuses generation when the rule no longer gives its value, naming both figures', () => {
    const stale = statistic('2025-03-31', { recounted: '13' });
    expect(statisticCiter([stale], '2025-08-01', LABEL)(CO, '2025-06-30')).toEqual({
      refused:
        'Co-investments completed as of Mar 31, 2025 reads 12, but the positions on record now count 13 at that date, so the package cannot cite it. An approver withdraws it and investor relations propose it again.',
    });
    // The same figure written another way, or a register not counted again, cites it.
    expect(
      statisticCiter(
        [statistic('2025-03-31', { recounted: '12.0' })],
        '2025-08-01',
        LABEL,
      )(CO, '2025-06-30'),
    ).toHaveProperty('value', '12');
    expect(
      statisticCiter([statistic('2025-03-31')], '2025-08-01', LABEL)(CO, '2025-06-30'),
    ).toHaveProperty('value', '12');
  });

  it('refuses approval and release of a package whose cited statistic no longer counts the same', () => {
    const live = statistic('2025-03-31');
    expect(
      citedStatisticRefusals([cited(live)], [{ ...live, recounted: '13' }], '2025-08-01', LABEL),
    ).toEqual([
      'Co-investments completed as of Mar 31, 2025 reads 12, but the positions on record now count 13 at that date. An approver withdraws it and investor relations propose it again; then send the package back and generate it again.',
    ]);
    expect(
      citedStatisticRefusals([cited(live)], [{ ...live, recounted: '12' }], '2025-08-01', LABEL),
    ).toEqual([]);
  });
});
