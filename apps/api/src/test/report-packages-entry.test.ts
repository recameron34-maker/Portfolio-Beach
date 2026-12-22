import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { investmentPage, reportPackageDetail } from '@pb/contracts';
import type { ReportPackageDetail } from '@pb/contracts';
import { bookAs, problemsOf, rowsReader, takeAndApprove } from './book-kit.js';
import type { BookAs, GivenRow } from './book-kit.js';
import { approveStatistic, startHarness } from './harness.js';
import type { Harness } from './harness.js';

/*
 * The quarter a position was entered in (docs/08 section 7). A book is often opened with totals to
 * date, so what was paid in years before is first on record in the quarter of the opening. A
 * package starts a line from nothing only for a position somebody said was entered in the quarter:
 * for any other the opening totals would be shown as paid in, and gained, within three months.
 *
 *   Trial Cedar   20,000,000 in and 1,000,000 back by 2025-03-31, worth 25,000,000; no entry date
 *   Trial Birch   entered on 2025-02-10: 5,000,000 in by 2025-03-31, worth 5,200,000
 */

const VEHICLE = 'Trial Harbor Co-Invest';
const CLIENT = 'Example Pension Plan';
/** Written before the book, so the person who prepares its packages can be entitled to it. */
const CLIENT_ID = '5e000000-0000-4000-8000-0000000000c1';
const PREPARER = 'ir.trial';
const Q4 = '2024-12-31';
const Q1 = '2025-03-31';

const holding = (values: GivenRow['values']): GivenRow => ({
  kind: 'holding',
  values: {
    vehicle: VEHICLE,
    sponsor: 'Example Growth Partners',
    dealType: 'deal_type.co_invest_equity',
    ...values,
  },
});

const book: readonly GivenRow[] = [
  { kind: 'vehicle', values: { vehicle: VEHICLE, vehicleType: 'vehicle_type.co_invest' } },
  holding({
    investmentNumber: 'EN-001',
    company: 'Trial Cedar Holdings',
    asOf: Q1,
    paidIn: '20000000.00',
    distributions: '1000000.00',
    value: '25000000.00',
  }),
  holding({
    investmentNumber: 'EN-002',
    company: 'Trial Birch Clinics',
    entryDate: '2025-02-10',
    asOf: Q1,
    paidIn: '5000000.00',
    distributions: '0.00',
    value: '5200000.00',
  }),
  {
    kind: 'client_commitment',
    values: {
      client: CLIENT,
      vehicle: VEHICLE,
      committed: '20000000.00',
      commitmentDate: '2019-01-15',
      ownership: '0.4',
    },
  },
];

describe('a client package and the day a position was entered', () => {
  let h: Harness;
  let ops: BookAs;

  beforeAll(async () => {
    h = await startHarness({
      emptyBook: true,
      bookReader: rowsReader,
      extraUsers: () => [
        {
          id: '5e000000-0000-4000-8000-000000000001',
          externalId: PREPARER,
          displayName: 'Test ir trial',
          email: 'ir.trial@portfolio-beach.example',
          roles: ['investor_relations'],
          clientIds: [CLIENT_ID],
        },
      ],
    });
    await h.runtime.db.query('insert into core.client (id, name) values ($1, $2)', [
      CLIENT_ID,
      CLIENT,
    ]);
    ops = bookAs(h, 'ops.one');
    await takeAndApprove(ops, book);
    await approveStatistic(h, Q1);
  });
  afterAll(async () => {
    await h.close();
  });

  const post = async (path: string, body: object, status = 200): Promise<ReportPackageDetail> =>
    reportPackageDetail.parse(
      (
        await h
          .http()
          .post(`/api/v1/report-packages${path}`)
          .set('authorization', h.as(PREPARER))
          .set('idempotency-key', randomUUID())
          .send(body)
          .expect(status)
      ).body,
    );
  const linesOf = ({ content }: ReportPackageDetail) =>
    (content?.lines ?? []).map((l) => [
      l.ref,
      l.beginNav,
      l.contributions,
      l.distributions,
      l.gainLoss,
      l.endNav,
    ]);
  /** What the checks of the lines ask for, by rule. */
  const askedOf = ({ findings }: ReportPackageDetail) =>
    Object.fromEntries(
      findings
        .filter((f) => !f.passed && f.entityRef.startsWith('EN-'))
        .map((f) => [`${f.rule} ${f.entityRef}`, f.detail]),
    );

  it('shows no totals of years as one quarter: it asks for the value the quarter started from, or for the entry date', async () => {
    const draft = await post(
      '',
      {
        clientId: CLIENT_ID,
        periodEnd: Q1,
        asOf: h.dataset.asOf,
        basis: 'gross',
        label: 'preliminary',
      },
      201,
    );
    const first = await post(`/${draft.id}/commands`, { command: 'generate' });
    const birch = ['EN-002', null, '5000000', '0', '200000', '5200000'];
    expect(linesOf(first)).toEqual([['EN-001', null, null, null, null, '25000000'], birch]);
    expect(first.state).toBe('QAFailed');
    expect(askedOf(first)['QA-QTD-01 EN-001']).toBe(
      'There is no Locked mark at the end of the prior quarter to start the quarter from. Add it, or the entry date if the position was entered in the quarter, and generate the package again.',
    );

    // Entered long before: what it was worth, paid and received by the last quarter end is given.
    const { items } = investmentPage.parse(
      (
        await h
          .http()
          .get(`/api/v1/investments?limit=200&asOf=${Q1}`)
          .set('authorization', h.as('ops.one'))
          .expect(200)
      ).body,
    );
    const dated = await ops.enter({
      kind: 'holding',
      recordId: items.find((i) => i.investmentNumber === 'EN-001')!.id,
      values: { entryDate: '2019-05-15' },
    });
    expect(problemsOf(dated.rows)).toEqual([]);
    await takeAndApprove(ops, [
      holding({
        investmentNumber: 'EN-001',
        company: 'Trial Cedar Holdings',
        asOf: Q4,
        paidIn: '20000000.00',
        distributions: '1000000.00',
        value: '24500000.00',
      }),
    ]);
    const second = await post(`/${draft.id}/commands`, { command: 'regenerate' });
    expect(linesOf(second)).toEqual([
      ['EN-001', '24500000', '0', '0', '500000', '25000000'],
      birch,
    ]);
    expect(askedOf(second)).toEqual({});
  });
});
