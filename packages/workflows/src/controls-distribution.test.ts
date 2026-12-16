import { describe, expect, it } from 'vitest';
import { distributionRefusal, mayRecordDistribution, releaseDay } from './controls-distribution.js';
import type { DistributionFacts } from './controls-distribution.js';

const CLIENT_A = '20000000-0000-4000-8000-000000000001';
const CLIENT_B = '20000000-0000-4000-8000-000000000002';

/** A Released package whose file the record names, released on 12 May 2025; the clock reads 30 June 2025. */
const FACTS: DistributionFacts = {
  state: 'Released',
  releasedAt: '2025-05-12T15:00:00.000Z',
  fileServed: true,
  sentOn: '2025-05-15',
  today: '2025-06-30',
};
const refused = (over: Partial<DistributionFacts>) => distributionRefusal({ ...FACTS, ...over });

describe('the distribution log, as the API and the preview judge a record (decision 0031 D27)', () => {
  it('is recorded by operations for any client, and by investor relations for a client they are entitled to', () => {
    expect(mayRecordDistribution(['operations'], [], CLIENT_A)).toBe(true);
    expect(mayRecordDistribution(['investor_relations'], [CLIENT_A], CLIENT_A)).toBe(true);
    // Investor relations of another client, even with a role that reads every client, may not.
    expect(mayRecordDistribution(['investor_relations'], [CLIENT_B], CLIENT_A)).toBe(false);
    expect(mayRecordDistribution(['investor_relations', 'approver'], [CLIENT_B], CLIENT_A)).toBe(
      false,
    );
    for (const role of ['viewer', 'deal_team', 'approver', 'auditor', 'platform_admin', 'service'])
      expect(mayRecordDistribution([role], [CLIENT_A], CLIENT_A), role).toBe(false);
  });

  it('counts the release day in UTC, as the API clock counts days', () => {
    expect(releaseDay('2025-05-12T15:00:00.000Z')).toBe('2025-05-12');
    expect(releaseDay('2025-05-12T23:30:00-04:00')).toBe('2025-05-13');
  });

  it('accepts the served file of a Released package sent from its release day to today', () => {
    expect(refused({})).toBeNull();
    expect(refused({ sentOn: '2025-05-12' })).toBeNull();
    expect(refused({ sentOn: '2025-06-30' })).toBeNull();
  });

  it('refuses a record unless the package is Released and the file is the one served', () => {
    for (const state of ['Draft', 'Generated', 'QAFailed', 'QAPassed', 'InReview', 'Approved'])
      expect(refused({ state, releasedAt: null }), state).toBe(
        'A distribution is recorded only for a Released package, and this package is not released yet.',
      );
    expect(refused({ fileServed: false })).toBe(
      'The package serves no such file: record one of the files the package lists.',
    );
  });

  it('refuses a day after today or before the package was released, in a sentence naming both days', () => {
    expect(refused({ sentOn: '2025-07-01' })).toBe(
      'Jul 1, 2025 is after today, Jun 30, 2025: record a distribution once the file has been sent.',
    );
    expect(refused({ sentOn: '2025-05-11' })).toBe(
      'May 11, 2025 is before the package was released on May 12, 2025: a file is not sent before its package is released.',
    );
  });
});
