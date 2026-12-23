import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { analyticsSummary, vehicleDetail } from '@pb/contracts';
import type { BookFile, BookPool, PooledMetrics } from '@pb/contracts';
import { bookAs, rowsReader, takeAndApprove } from './book-kit.js';
import type { BookAs } from './book-kit.js';
import {
  ALDER,
  BACK,
  DOLLARS,
  EUROS,
  FUNDS,
  PAID,
  VALUED,
  currencyBook,
  flowOf,
  rate,
  rates,
  ratesBut,
} from './currency-book.js';
import { startHarness } from './harness.js';
import type { Harness } from './harness.js';

/*
 * What a file did to a book in more than one currency (decision 0041, D23 and D26): a vehicle in
 * its own, everything together in US dollars, and an exchange rate that closes a figure is part of
 * what its file did. Each is held against the pages, and the tests stand in the order of the loads.
 */

/** A second payment back to the vehicle in euros, whose rate comes last. */
const LATER = '2022-09-30';

let h: Harness;
let ops: BookAs;
let opening: BookFile;
beforeAll(async () => {
  h = await startHarness({ emptyBook: true, bookReader: rowsReader });
  ops = bookAs(h, 'ops.one');
  opening = await takeAndApprove(ops, [
    ...currencyBook,
    flowOf(ALDER, EUROS, [LATER, 'distribution', '1000000.00']),
  ]);
});
afterAll(async () => {
  await h.close();
});

const read = async (path: string): Promise<unknown> =>
  (await h.http().get(`/api/v1/${path}`).set('authorization', h.as('ops.one')).expect(200)).body;
/** The figures of a page as the page of a file shows them: it has no IRR. */
const asPooled = (metrics: PooledMetrics, held: number): BookPool => {
  const { count, invested, distributions, nav, grossMoic, coverage } = metrics;
  return {
    count,
    held,
    invested,
    distributions,
    nav,
    grossMoic,
    coverage: coverage === null ? null : { ...coverage, irrOver: null },
  };
};
/** What the pages say now: of every position, and of each vehicle a file names. */
const pagesSay = async (file: BookFile): Promise<BookPool[]> => {
  const { totals, activeInvestments } = analyticsSummary.parse(await read('analytics/summary'));
  const vehicles = await Promise.all(
    (file.figures?.vehicles ?? []).map(async ({ id }) => {
      const page = vehicleDetail.parse(await read(`vehicles/${id}`));
      return asPooled(page.metrics, page.activeInvestments);
    }),
  );
  return [asPooled(totals, activeInvestments), ...vehicles];
};
const fileSays = ({ figures }: BookFile): (BookPool | undefined)[] => [
  figures?.all.after,
  ...(figures?.vehicles ?? []).map(({ after }) => after),
];
/** What moved, vehicle by vehicle: its currency, what it had paid in and what it is worth. */
const moved = (file: BookFile): string[] | undefined =>
  file.figures?.vehicles.map(({ name, currency = 'USD', before, after }) =>
    [name, currency, before.invested, after.invested, before.nav, after.nav].join(' | '),
  );

describe('what a file did to a book in three currencies', () => {
  it('is in the currency of each vehicle, and open where a rate is missing', async () => {
    expect(moved(opening)).toEqual([
      `${FUNDS} | USD |  |  |  | `,
      `${EUROS} | EUR |  | 10000000 |  | 12000000`,
      `${DOLLARS} | USD |  |  |  | `,
    ]);
    expect(fileSays(opening)).toEqual(await pagesSay(opening));
    expect(opening.figures?.all.after.coverage).toMatchObject({ withoutRate: 3 });
  });

  it('no longer waits for a rate it brought, where another keeps the figure open', async () => {
    const file = await takeAndApprove(ops, [rate('EUR', BACK, '1.05')]);
    expect(moved(file)).toEqual([]);
    expect(file.figures?.unchanged).toBe(3);
    expect(fileSays(file)).toEqual(await pagesSay(file));
    const daysOf = (pool: BookPool | undefined): string[] | undefined =>
      pool?.coverage?.ratesMissing?.find(({ currency }) => currency === 'EUR')?.days;
    expect(daysOf(file.figures?.all.before)).toContain(BACK);
    expect(daysOf(file.figures?.all.after)).toEqual([
      PAID,
      LATER,
      VALUED,
      '2024-03-28',
      '2024-12-31',
    ]);
  });

  it('counts exchange rates that close a figure, and says which are still missing', async () => {
    const file = await takeAndApprove(
      ops,
      ratesBut(`EUR ${PAID}`, 'GBP 2023-12-29', 'EUR 2024-12-31'),
    );
    // The vehicle in euros stands as it did in its own currency, whatever the dollar did.
    expect(moved(file)).toEqual([
      `${FUNDS} | USD |  | 12960000 |  | `,
      `${DOLLARS} | USD |  | 10600000 |  | `,
    ]);
    expect(file.figures?.unchanged).toBe(1);
    expect(fileSays(file)).toEqual(await pagesSay(file));
    expect(file.figures?.all.after.coverage?.ratesMissing).toEqual([
      { currency: 'EUR', days: [PAID, LATER, '2024-12-31'] },
      { currency: 'GBP', days: [VALUED] },
    ]);
  });

  it('gives everything together once the last of them is in', async () => {
    const file = await takeAndApprove(ops, [...rates, rate('EUR', LATER, '1')]);
    expect(moved(file)).toEqual([
      `${FUNDS} | USD | 12960000 | 12960000 |  | 13000000`,
      `${DOLLARS} | USD | 10600000 | 10600000 |  | 12350000`,
    ]);
    expect(fileSays(file)).toEqual(await pagesSay(file));
    expect(file.figures?.all).toMatchObject({
      before: { invested: null, nav: null },
      after: { invested: '35560000', distributions: '3100000', nav: '38550000', coverage: null },
    });
    // The files that came before keep what they did.
    expect((await ops.file(opening.id)).figures).toEqual(opening.figures);
  });

  it('moves with a rate that is corrected', async () => {
    const file = await takeAndApprove(ops, [rate('GBP', '2023-12-29', '1.28')]);
    expect(moved(file)).toEqual([`${DOLLARS} | USD | 10600000 | 10600000 | 12350000 | 12400000`]);
    expect(fileSays(file)).toEqual(await pagesSay(file));
  });
});
