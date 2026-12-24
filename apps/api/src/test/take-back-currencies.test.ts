import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { analyticsSummary, reportPackageDetail } from '@pb/contracts';
import type { TakeBack } from '@pb/contracts';
import { everyAnswer, saysOtherwise } from './answers-kit.js';
import { bookAs, effectsOf, rowsReader, takeAndApprove } from './book-kit.js';
import type { BookAs, GivenRow } from './book-kit.js';
import {
  ALDER,
  DUNE_FUND,
  EUROS,
  FRIDAY,
  PAID,
  PENSION,
  TEACHERS,
  VALUED,
  currencyBook,
  flowOf,
  rate,
  rates,
} from './currency-book.js';
import { approveStatistic, startHarness } from './harness.js';
import type { Harness } from './harness.js';
import { differences, takeBackAs, takeItBack, trailOf, wholeBook } from './take-back-kit.js';
import type { TakeBackAs } from './take-back-kit.js';

/*
 * A book in more than one currency goes back like any other (decision 0041, D26 and D39): with a
 * file of exchange rates goes every figure that stood on one, and an amount that goes back or has
 * left is told in the currency of its record.
 */

let h: Harness;
let ops: BookAs;
let back: TakeBackAs;
beforeAll(async () => {
  h = await startHarness({ emptyBook: true, bookReader: rowsReader });
  ops = bookAs(h, 'ops.one');
  back = takeBackAs(h, 'ops.one');
  await takeAndApprove(ops, currencyBook);
}, 120_000);
afterAll(async () => {
  await h.close();
});

const invested = async (): Promise<string | null> => {
  const answer = await h
    .http()
    .get('/api/v1/analytics/summary')
    .set('authorization', h.as('head.one'))
    .expect(200);
  return analyticsSummary.parse(answer.body).totals.invested;
};
const leavesOf = ({ leaves }: TakeBack): string[] =>
  leaves.map(({ count, called, titles }) => `${count} ${called}: ${titles.slice(0, 2).join('; ')}`);

describe('exchange rates taken back', () => {
  it('leave the book as if they had never come: every figure that stood on one is open again', async () => {
    const [before, told] = [await wholeBook(h), await everyAnswer(h, 'head.one')];
    expect(await invested()).toBeNull();
    const file = await takeAndApprove(ops, rates);
    expect(await invested()).toBe('35560000');

    const shown = await back.show(file.id);
    expect(leavesOf(shown)).toEqual([
      '10 exchange rates: EUR on Dec 29, 2023; EUR on Dec 31, 2024',
    ]);
    expect(shown).toMatchObject({ stays: [], goesBack: [], stops: null });
    // The page of a rate leads to the file it came with.
    const [one] = (await ops.records('exchange_rate')).items;
    expect((await back.origins('exchange_rate', one?.id ?? '')).items).toMatchObject([
      { fileId: file.id, added: true, rows: 10 },
    ]);
    await takeItBack(h, file.id);
    expect(await invested()).toBeNull();
    expect(differences(before, await wholeBook(h))).toEqual([]);
    expect(saysOtherwise(told, await everyAnswer(h, 'head.one'))).toEqual([]);

    // The right file, and the same one again, are new.
    const again = await ops.take(rates);
    expect([again.duplicate, ...new Set(effectsOf(again.rows))]).toEqual([false, 'new']);
    await ops.command(again.id, { command: 'approve' });
    expect(await invested()).toBe('35560000');
  }, 240_000);

  it('put the rate they had replaced back in force, and wait while another took their place', async () => {
    const before = await wholeBook(h);
    const first = await takeAndApprove(ops, [rate('EUR', PAID, '1.25')]);
    // Ten million euros paid at five cents more for each.
    expect(await invested()).toBe('36060000');
    const one = await wholeBook(h);
    const second = await takeAndApprove(ops, [rate('EUR', PAID, '1.21')]);

    const waits = await back.show(first.id);
    expect(waits.leaves).toEqual([]);
    // The one the first file brought, and the one of the opening list that it had replaced.
    expect(waits.stays).toMatchObject([
      { because: 'file', fileId: second.id, rows: [{ called: 'exchange rates', count: 2 }] },
    ]);
    const shown = await back.show(second.id);
    expect(leavesOf(shown)).toEqual(['1 exchange rate: EUR on Mar 15, 2021']);
    expect(shown.goesBack).toEqual([{ title: 'Exchange rate: EUR on Mar 15, 2021', changes: [] }]);
    await takeItBack(h, second.id);
    expect(differences(one, await wholeBook(h))).toEqual([]);
    await takeItBack(h, first.id);
    expect(differences(before, await wholeBook(h))).toEqual([]);
    expect(await invested()).toBe('35560000');
  });
});

describe('amounts in another currency than US dollars', () => {
  const otherwise: readonly GivenRow[] = [
    {
      kind: 'client_commitment',
      values: { client: PENSION, vehicle: EUROS, committed: '31000000.50' },
    },
    flowOf(ALDER, EUROS, ['2024-06-28', 'fee', '250000.00']),
  ];

  it('name it where they go back, and on the audit trail once they left', async () => {
    const before = await wholeBook(h);
    const file = await takeAndApprove(ops, otherwise);
    const shown = await back.show(file.id);
    expect(shown.goesBack).toEqual([
      {
        title: `Client's commitment: ${PENSION} in ${EUROS}`,
        changes: [{ label: 'Amount', now: 'EUR 31,000,000.50', before: 'EUR 30,000,000' }],
      },
    ]);
    await takeItBack(h, file.id);
    expect(differences(before, await wholeBook(h))).toEqual([]);

    const [left] = await trailOf(h, 'record.take_out', 'audit.one', ALDER);
    expect(left).toMatchObject({
      entity: 'mon.cash_flow',
      record: { name: `${ALDER} in ${EUROS}`, currency: 'EUR', takenOut: true },
      changes: [{ field: 'amount', before: '-250000.00', after: null }],
    });
    const [gone] = await trailOf(h, 'record.put_back', 'audit.one', PENSION);
    expect(gone).toMatchObject({
      entity: 'core.lp_commitment',
      record: { currency: 'EUR' },
      changes: [{ field: 'amount', before: '31000000.50', after: '30000000.00' }],
    });
  });

  it('are told for a fund whose size is in euros, beside the shares and the years it states', async () => {
    const fund = (values: GivenRow['values']): GivenRow => ({
      kind: 'fund',
      values: { fund: DUNE_FUND, sponsor: 'Example Dune Partners', ...values },
    });
    await takeAndApprove(ops, [fund({ sizeFinal: '900000000.00', currency: 'EUR' })]);
    const file = await takeAndApprove(ops, [
      fund({ sizeFinal: '950000000.00', managementFee: '0.0175', vintage: '2023' }),
    ]);
    const { goesBack } = await back.show(file.id);
    expect(goesBack.flatMap(({ changes }) => changes)).toEqual(
      expect.arrayContaining([
        { label: 'Final size', now: 'EUR 950,000,000', before: 'EUR 900,000,000' },
        { label: 'Management fee', now: '1.75%', before: null },
        { label: 'Vintage', now: '2023', before: null },
      ]),
    );
    await takeItBack(h, file.id);
  });
});

describe('a report that shows figures at an exchange rate', () => {
  const post = (who: string, path: string, body: object) =>
    h
      .http()
      .post(`/api/v1/${path}`)
      .set('authorization', h.as(who))
      .set('idempotency-key', randomUUID())
      .send(body);
  const staysOf = ({ stays }: TakeBack): string[] =>
    stays.flatMap(({ words, rows }) =>
      rows.map(({ titles }) => `${words} ${[...new Set(titles)].join('; ')}`),
    );
  const PACKAGE = 'A client package was made with them since.';
  const WEEKLY = 'A weekly report was made with them since.';

  it('holds each rate it took: a client package by its day, a weekly report up to its own', async () => {
    const DAY = '2024-06-28';
    const file = await takeAndApprove(ops, [
      rate('EUR', FRIDAY, '1.11'),
      rate('EUR', DAY, '1.07'),
      rate('GBP', DAY, '1.26'),
      rate('CHF', DAY, '1.11'),
    ]);
    const all = [
      'CHF on Jun 28, 2024',
      'EUR on Dec 29, 2023',
      'EUR on Jun 28, 2024',
      'GBP on Jun 28, 2024',
    ];
    const leaves = async (): Promise<string[]> =>
      (await back.show(file.id)).leaves.flatMap(({ titles }) => titles);
    expect(await leaves()).toEqual(all);

    // The client has a share of both vehicles, so its package is in US dollars. The value of the
    // last quarter end of 2023, a Sunday, stands at the rate of the Friday before.
    await approveStatistic(h, '2023-09-30');
    const [client] = await h.runtime.db.query<{ id: string }>(
      'select id from core.client where name = $1',
      [TEACHERS],
    );
    h.dataset.users.find(({ externalId }) => externalId === 'ir.one')?.clientIds.push(client!.id);
    const { id } = reportPackageDetail.parse(
      (
        await post('ir.one', 'report-packages', {
          clientId: client?.id,
          periodEnd: VALUED,
          asOf: DAY,
          basis: 'gross',
          label: 'preliminary',
        }).expect(201)
      ).body,
    );
    await post('ir.one', `report-packages/${id}/commands`, { command: 'generate' }).expect(200);
    expect(staysOf(await takeBackAs(h, 'head.one').show(file.id))).toEqual([
      `${PACKAGE} EUR on Dec 29, 2023`,
    ]);
    expect(await leaves()).toEqual(all.filter((title) => title !== 'EUR on Dec 29, 2023'));

    // Nobody holds anything in francs, so no figure of the weekly report stands on their rate.
    await post('ops.one', 'reports/weekly/issues', {}).expect(201);
    expect(staysOf(await takeBackAs(h, 'head.one').show(file.id))).toEqual(
      expect.arrayContaining([
        `${PACKAGE} EUR on Dec 29, 2023`,
        `${WEEKLY} EUR on Dec 29, 2023; EUR on Jun 28, 2024; GBP on Jun 28, 2024`,
      ]),
    );
    expect(await leaves()).toEqual(['CHF on Jun 28, 2024']);
  }, 240_000);
});
