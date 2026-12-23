import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { contentVersionOf, reportPackageDetail } from '@pb/contracts';
import type { ReportPackageDetail } from '@pb/contracts';
import { nodeInflateRaw } from '@pb/xlsx/node';
import { readWorkbook } from '@pb/xlsx';
import { bookAs, rowsReader, takeAndApprove } from './book-kit.js';
import type { GivenRow } from './book-kit.js';
import {
  ALDER,
  DOLLARS,
  EUROS,
  HEATH,
  OAK,
  PENSION,
  TEACHERS,
  flowOf,
  investments,
  markOf,
  rate,
  rates,
  vehicles,
} from './currency-book.js';
import { approveStatistic, startHarness } from './harness.js';
import type { Harness } from './harness.js';

/*
 * Client packages over the book in three currencies (docs/08 section 7 and rules 19.2 and 19.8,
 * decision 0041 D26), for the last quarter of 2023 and the first of 2024. Every figure below is
 * worked out by hand in the comment beside it.
 */

const BASE = '/api/v1/report-packages';
const START = '2023-09-30';
const END = '2023-12-31';
const NEXT = '2024-03-31';
/** One payment inside the quarter, on a Wednesday. */
const PAID = '2023-11-15';

const committed = (client: string, vehicle: string, ownership: string): GivenRow => ({
  kind: 'client_commitment',
  sheet: 'Client commitments',
  values: {
    client,
    vehicle,
    committed: '10000000.00',
    commitmentDate: '2021-01-29',
    ownership,
  },
});

/** The three investments with a value at the start of the quarter and at the next quarter end. */
const book: readonly GivenRow[] = [
  ...vehicles,
  committed(PENSION, EUROS, '0.75'),
  committed(TEACHERS, EUROS, '0.25'),
  committed(TEACHERS, DOLLARS, '0.8'),
  ...investments,
  markOf(ALDER, EUROS, START, '11000000.00'),
  flowOf(ALDER, EUROS, [PAID, 'contribution', '500000.00']),
  markOf(OAK, DOLLARS, START, '5800000.00'),
  markOf(HEATH, DOLLARS, START, '4800000.00'),
  markOf(ALDER, EUROS, NEXT, '12400000.00'),
  markOf(OAK, DOLLARS, NEXT, '6100000.00'),
  markOf(HEATH, DOLLARS, NEXT, '5100000.00'),
];
/** The start of the quarter is a Saturday, and the end of the next one a Sunday after Good Friday. */
const ofTheQuarter: readonly GivenRow[] = [
  ...rates,
  rate('EUR', '2023-09-29', '1.06'),
  rate('GBP', '2023-09-29', '1.22'),
  rate('GBP', '2024-03-28', '1.26'),
];

let h: Harness;
const ids = new Map<string, string>();

beforeAll(async () => {
  h = await startHarness({ emptyBook: true, bookReader: rowsReader });
  const ops = bookAs(h, 'ops.one');
  await takeAndApprove(ops, book);
  await takeAndApprove(ops, ofTheQuarter);
  // The document of a vehicle cites a statistic of the register.
  await approveStatistic(h, START);
  for (const { id, name } of await h.runtime.db.query<{ id: string; name: string }>(
    'select id, name from core.client',
  ))
    ids.set(name, id);
  // Investor relations prepare a package for the clients they are entitled to; these are new.
  const entitled = h.dataset.users.find((u) => u.externalId === 'ir.one')?.clientIds;
  entitled?.push(ids.get(PENSION)!, ids.get(TEACHERS)!);
});
afterAll(async () => {
  await h.close();
});

const post = (who: string, path: string, body: Record<string, unknown>) =>
  h.http().post(path).set('authorization', h.as(who)).send(body);
const started = async (client: string, periodEnd: string): Promise<ReportPackageDetail> =>
  reportPackageDetail.parse(
    (
      await post('ir.one', BASE, {
        clientId: ids.get(client),
        periodEnd,
        asOf: '2024-06-28',
        basis: 'gross',
        label: 'preliminary',
      }).expect(201)
    ).body,
  );
const command = async (
  who: string,
  id: string,
  body: Record<string, unknown>,
): Promise<ReportPackageDetail> =>
  reportPackageDetail.parse((await post(who, `${BASE}/${id}/commands`, body).expect(200)).body);
const generated = async (client: string, periodEnd: string): Promise<ReportPackageDetail> =>
  command('ir.one', (await started(client, periodEnd)).id, { command: 'generate' });
const failed = (d: ReportPackageDetail): string[] =>
  d.findings.filter((f) => !f.passed).map((f) => `${f.rule} ${f.entityRef}`);
const figures = (d: ReportPackageDetail) =>
  d.content?.lines.map((l) => [
    l.ref,
    l.beginNav,
    l.contributions,
    l.distributions,
    l.gainLoss,
    l.endNav,
  ]);

describe('a package of a client whose vehicles are in more than one currency', () => {
  it('is in the currency of the book, each line at the rates of its own days', async () => {
    const d = await generated(TEACHERS, END);
    // The rate of the payment is the only one that is not on record.
    expect(d.state).toBe('QAFailed');
    expect(failed(d)).toEqual(['QA-RF-01 FX-001', 'QA-SIGN-01 FX-001']);
    expect(d.findings.find((f) => f.rule === 'QA-RF-01' && !f.passed)?.detail).toBe(
      'The roll-forward cannot be checked. What was paid in over the quarter is known in EUR, and no exchange rate for EUR on Nov 15, 2023 is on record. Add it and generate the package again.',
    );
    expect(figures(d)?.[0]).toEqual(['FX-001', '11660000', null, '0', null, '13200000']);

    await takeAndApprove(bookAs(h, 'ops.one'), [rate('EUR', PAID, '1.085')]);
    const again = await command('ir.one', d.id, { command: 'regenerate' });
    expect(failed(again)).toEqual([]);
    expect(again.state).toBe('QAPassed');
    expect(contentVersionOf(again.content!)).toBe(6);
    expect(again.content!.currency).toBe('USD');
    expect(figures(again)).toEqual([
      // 11m at 1.06, 0.5m at 1.085 paid in and 12m at 1.1: a gain of 997,500.
      ['FX-001', '11660000', '542500', '0', '997500', '13200000'],
      // In US dollars throughout.
      ['FX-002', '5800000', '0', '0', '200000', '6000000'],
      // 4.8m pounds at 1.22 and 5m at 1.27: a gain of 494,000.
      ['FX-003', '5856000', '0', '0', '494000', '6350000'],
    ]);
    expect(again.content!.lines.map((l) => l.exchange?.from)).toEqual(['EUR', undefined, 'GBP']);
    expect(again.content!.lines[2]!.exchange!.note).toBe(
      'Kept in GBP and shown in USD at the exchange rates on record: 1.2200 US dollars for 1 GBP on Sep 29, 2023, the last before Sep 30, 2023; 1.2700 US dollars for 1 GBP on Dec 29, 2023, the last before Dec 31, 2023. The gain or loss holds what the exchange rate did.',
    );
    // A quarter of 13.2m, and eight tenths of 6m and of 6.35m.
    expect(new Map(again.content!.clientLines.map((l) => [l.ref, l.nav]))).toEqual(
      new Map([
        ['FX-001', '3300000'],
        ['FX-002', '4800000'],
        ['FX-003', '5080000'],
      ]),
    );
    expect(again.content!.movers).toEqual(['FX-001', 'FX-003', 'FX-002']);
  });
});

describe('a package of a client all of whose vehicles are in one other currency', () => {
  let nextId: string;

  it('is in that one, names it in its files, and ties to the next one', async () => {
    const d = await generated(PENSION, END);
    expect(failed(d)).toEqual([]);
    expect([contentVersionOf(d.content!), d.content!.currency]).toEqual([6, 'EUR']);
    // In euros: 11m, 0.5m paid in, 12m, and three quarters of it are the client's. No rate is used.
    expect(figures(d)).toEqual([['FX-001', '11000000', '500000', '0', '500000', '12000000']]);
    expect(d.content!.lines[0]).not.toHaveProperty('exchange');
    expect(d.content!.clientLines.map((l) => l.nav)).toEqual(['9000000']);

    await command('ir.one', d.id, { command: 'submit' });
    await command('head.one', d.id, { command: 'approve' });
    const kept = await h
      .http()
      .get(`${BASE}/${d.id}/files/client_quarterly_workbook`)
      .set('authorization', h.as('ir.one'))
      .buffer(true)
      .parse((res, done) => {
        const parts: Buffer[] = [];
        res.on('data', (part: Buffer) => parts.push(part));
        res.on('end', () => done(null, Buffer.concat(parts)));
      })
      .expect(200);
    const { sheets } = await readWorkbook(new Uint8Array(kept.body as Buffer), {
      inflateRaw: nodeInflateRaw,
    });
    const words = sheets.flatMap((sheet) => sheet.rows.flat());
    expect(words.filter((word) => /\((?:EUR|USD)\)$/.test(word))).toEqual([
      'Begin NAV (EUR)',
      'Contributions (EUR)',
      'Distributions (EUR)',
      'Gain or loss (EUR)',
      'End NAV (EUR)',
      'Share of NAV (EUR)',
    ]);
    await command('ops.one', d.id, { command: 'release' });

    // The next quarter starts where this one ended: 12m euros.
    const next = await generated(PENSION, NEXT);
    nextId = next.id;
    expect(failed(next)).toEqual([]);
    expect(figures(next)?.[0]?.[1]).toBe('12000000');
    expect(next.content!.priorRelease).toEqual({
      endNav: { 'FX-001': '12000000' },
      explanations: {},
    });
  });

  it('is in the currency of the book once it joins a vehicle in another, and asks why it moved', async () => {
    await takeAndApprove(bookAs(h, 'ops.one'), [committed(PENSION, DOLLARS, '0.2')]);
    // The package that passed goes back to its preparer, who generates it again.
    await command('ir.one', nextId, {
      command: 'sendBack',
      reason: 'The client joined a vehicle.',
    });
    const d = await command('ir.one', nextId, { command: 'generate' });
    expect(d.content!.currency).toBe('USD');
    expect(d.content!.priorRelease).toMatchObject({ currency: 'EUR' });
    // 12m euros at 1.1 at the start; the other two were in no package of this client.
    expect(figures(d)?.[0]?.[1]).toBe('13200000');
    expect(failed(d)).toEqual(['QA-TIE-01 FX-001', 'QA-TIE-01 FX-002', 'QA-TIE-01 FX-003']);
    expect(d.findings.find((f) => f.rule === 'QA-TIE-01' && f.entityRef === 'FX-001')?.detail).toBe(
      'The last released package is in EUR, so its end NAV cannot be set against the begin NAV of this one, and no explanation is recorded.',
    );
    const why = 'The client joined a vehicle kept in US dollars.';
    const explained = await command('ir.one', d.id, {
      command: 'regenerate',
      explanations: { 'FX-001': why, 'FX-002': why, 'FX-003': why },
    });
    expect(failed(explained)).toEqual([]);
  });
});
