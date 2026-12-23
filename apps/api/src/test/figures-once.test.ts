import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { PositionOnDateInput } from '@pb/calc';
import type * as Calc from '@pb/calc';
import type * as Metrics from '../portfolio/metrics.js';
import { startHarness } from './harness.js';
import type { Harness } from './harness.js';

/*
 * What the figures of a page cost (decision 0041, D30). A position stands in its own row, in the
 * total, in its vehicle's and in its sponsor's, and each asks what it came to on the date. It is
 * worked out for the first of them and not again, so a page costs what its positions cost and not
 * that times the totals it shows. A return costs more than all the rest of a position's figures,
 * so a page that shows none works none out. Counted, not timed.
 */

vi.mock('@pb/calc', async (importOriginal) => {
  const actual = await importOriginal<typeof Calc>();
  return {
    ...actual,
    commitmentAccount: vi.fn(actual.commitmentAccount),
    positionOnDate: vi.fn(actual.positionOnDate),
  };
});
vi.mock('../portfolio/metrics.js', async (importOriginal) => {
  const actual = await importOriginal<typeof Metrics>();
  return { ...actual, positionMetrics: vi.fn(actual.positionMetrics) };
});

describe('the figures of a page', () => {
  let h: Harness;
  let positionOnDate: ReturnType<typeof vi.mocked<typeof Calc.positionOnDate>>;
  let commitmentAccount: ReturnType<typeof vi.mocked<typeof Calc.commitmentAccount>>;
  let positionMetrics: ReturnType<typeof vi.mocked<typeof Metrics.positionMetrics>>;
  beforeAll(async () => {
    ({ positionOnDate, commitmentAccount } = vi.mocked(await import('@pb/calc')));
    ({ positionMetrics } = vi.mocked(await import('../portfolio/metrics.js')));
    h = await startHarness();
  }, 120_000);
  afterAll(async () => {
    await h.close();
  });

  async function open(path: string): Promise<void> {
    vi.clearAllMocks();
    await h
      .http()
      .get(`/api/v1${path}`)
      .set('authorization', h.as('ops.one'))
      .set('x-request-id', 'req-figures-once')
      .expect(200);
  }

  /** What a page works out of positions with payments: two without any may say the same. */
  async function workedOutFor(path: string): Promise<string[]> {
    await open(path);
    return positionOnDate.mock.calls
      .map(([input]: [PositionOnDateInput]) => input)
      .filter(({ flows }) => flows.length > 0)
      .map((input) => JSON.stringify(input));
  }

  it.each([
    '/analytics/summary',
    '/clients',
    '/data/missing',
    '/investments?limit=200',
    '/monitoring/watchlist',
    '/opportunities',
    '/reports/weekly',
  ])('%s works each position out once', async (path) => {
    const workedOut = await workedOutFor(path);
    expect(workedOut.length).toBeGreaterThan(10);
    expect(workedOut.length).toBe(new Set(workedOut).size);
  });

  it('so does a vehicle, a sponsor and an investment of its own', async () => {
    const investment = h.dataset.investments.find((i) => i.isActive);
    const { vehicleId, sponsorId, id } = investment ?? {};
    for (const path of [`/vehicles/${vehicleId}`, `/sponsors/${sponsorId}`, `/investments/${id}`]) {
      const workedOut = await workedOutFor(path);
      expect(workedOut.length).toBeGreaterThan(0);
      expect(workedOut.length).toBe(new Set(workedOut).size);
    }
  });

  it('a page that shows no return of a position works none out', async () => {
    await open('/investments?limit=200');
    expect(positionMetrics.mock.calls.length).toBeGreaterThan(10);
    for (const path of [
      '/analytics/pacing',
      '/analytics/summary',
      '/clients',
      '/monitoring/watchlist',
      '/opportunities',
    ]) {
      await open(path);
      expect(positionMetrics, path).not.toHaveBeenCalled();
    }
  });

  it('the fit of a deal is read off the amounts of our commitments, not off their accounts', async () => {
    await open('/commitments');
    expect(commitmentAccount.mock.calls.length).toBeGreaterThan(5);
    await open('/opportunities');
    expect(commitmentAccount).not.toHaveBeenCalled();
  });
});
