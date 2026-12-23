import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { problemDetails, reportPackageDetail } from '@pb/contracts';
import { bookAs, rowsReader, takeAndApprove } from './book-kit.js';
import { PENSION, currencyBook, rates } from './currency-book.js';
import { startHarness } from './harness.js';
import type { Harness } from './harness.js';

/*
 * A client package over positions in another currency than the book's (docs/08 section 19,
 * decision 0041 D26): never an amount in euros printed as US dollars.
 */

const BASE = '/api/v1/report-packages';

let h: Harness;
let pension: string;

beforeAll(async () => {
  h = await startHarness({ emptyBook: true, bookReader: rowsReader });
  const ops = bookAs(h, 'ops.one');
  await takeAndApprove(ops, currencyBook);
  await takeAndApprove(ops, rates);
  const [client] = await h.runtime.db.query<{ id: string }>(
    'select id from core.client where name = $1',
    [PENSION],
  );
  if (client === undefined) throw new Error('the client is not on record');
  pension = client.id;
  // Investor relations prepare a package for the clients they are entitled to; this one is new.
  h.dataset.users.find((u) => u.externalId === 'ir.one')?.clientIds.push(pension);
});
afterAll(async () => {
  await h.close();
});

const post = (path: string, body: Record<string, unknown>) =>
  h.http().post(path).set('authorization', h.as('ir.one')).send(body);

describe('a package of a client with a position in another currency', () => {
  it('is not made, and says which currency it is', async () => {
    const draft = reportPackageDetail.parse(
      (
        await post(BASE, {
          clientId: pension,
          periodEnd: '2023-12-31',
          asOf: '2024-03-31',
          basis: 'gross',
          label: 'preliminary',
        }).expect(201)
      ).body,
    );
    const refused = problemDetails.parse(
      (await post(`${BASE}/${draft.id}/commands`, { command: 'generate' }).expect(422)).body,
    );
    expect(refused.type).toMatch(/\/problems\/package-currency$/);
    expect(refused.detail).toContain('kept in EUR');
    // Nothing was written.
    const after = await h
      .http()
      .get(`${BASE}/${draft.id}`)
      .set('authorization', h.as('ir.one'))
      .expect(200);
    expect(reportPackageDetail.parse(after.body).state).toBe('Draft');
  });
});
