import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  problemDetails,
  reportPackageDetail,
  weeklyIssueDetail,
  weeklyReport,
} from '@pb/contracts';
import type { ReportPackageDetail } from '@pb/contracts';
import { readPdf } from '@pb/pdf';
import { nodeInflate } from '@pb/pdf/node';
import { readWorkbook } from '@pb/xlsx';
import { nodeInflateRaw } from '@pb/xlsx/node';
import { bookAs, rowsReader, takeAndApprove } from './book-kit.js';
import type { GivenRow } from './book-kit.js';
import {
  ALDER,
  BACK,
  DOLLARS,
  EUROS,
  HEATH,
  OAK,
  PAID,
  TEACHERS,
  clients,
  flowOf,
  investments,
  markOf,
  rate,
  vehicles,
} from './currency-book.js';
import { approveStatistic, startHarness } from './harness.js';
import type { Harness } from './harness.js';

/*
 * What is written down of a book in several currencies (decision 0031 D16, docs/08 section 19): a
 * rate has up to eight places, so an amount put into US dollars has fractions of a cent, and more
 * digits than the number of a workbook keeps. The weekly report and a client package write every
 * amount to the cent, rounded half up once, and their files are made. Every figure below is worked
 * out by hand in the comment beside it.
 */

const LAST = '2024-12-31';
const NOW = '2025-03-31';
const IN = '2024-05-15';
const OUT = '2025-02-14';

const book: readonly GivenRow[] = [
  ...vehicles,
  ...clients,
  ...investments,
  flowOf(ALDER, EUROS, [IN, 'contribution', '1234567.89']),
  flowOf(ALDER, EUROS, [OUT, 'distribution', '345678.91']),
  markOf(ALDER, EUROS, LAST, '12987654.32'),
  markOf(OAK, DOLLARS, LAST, '6012345.67'),
  markOf(HEATH, DOLLARS, LAST, '5432109.87'),
  markOf(ALDER, EUROS, NOW, '13456789.01'),
  markOf(OAK, DOLLARS, NOW, '6123456.78'),
  markOf(HEATH, DOLLARS, NOW, '5678901.23'),
];
const rates: readonly GivenRow[] = [
  rate('EUR', PAID, '1.19453271'),
  rate('EUR', BACK, '1.0432187'),
  rate('EUR', IN, '1.0834567'),
  rate('EUR', LAST, '1.0394215'),
  rate('EUR', OUT, '1.0478139'),
  rate('EUR', NOW, '1.0823451'),
  rate('GBP', PAID, '1.39274351'),
  rate('GBP', LAST, '1.25318347'),
  rate('GBP', NOW, '1.29361283'),
];

let h: Harness;
let keys = 0;

beforeAll(async () => {
  h = await startHarness({ emptyBook: true, bookReader: rowsReader });
  await takeAndApprove(bookAs(h, 'ops.one'), [...book, ...rates]);
  // The document of a vehicle cites a statistic of the register.
  await approveStatistic(h, LAST);
});
afterAll(async () => {
  await h.close();
});

const get = (who: string, path: string) =>
  h.http().get(`/api/v1${path}`).set('authorization', h.as(who));
const post = (who: string, path: string, body: Record<string, unknown>) =>
  h
    .http()
    .post(`/api/v1${path}`)
    .set('authorization', h.as(who))
    .set('idempotency-key', `to-the-cent-${String(++keys).padStart(6, '0')}`)
    .send(body);
const fileOf = async (who: string, path: string): Promise<Uint8Array> =>
  new Uint8Array((await get(who, path).responseType('blob').expect(200)).body as Buffer);
/** Every number a workbook holds, each as it is kept in its cell. */
const numbersOf = async (bytes: Uint8Array): Promise<string[]> => {
  const { sheets } = await readWorkbook(bytes, { inflateRaw: nodeInflateRaw });
  return sheets
    .flatMap((sheet) => sheet.rows.flat())
    .filter((cell) => /^-?\d+(\.\d+)?$/.test(cell));
};

describe('the weekly report of a book in several currencies', () => {
  it('has every amount to the cent, on the page and in the issue made of it, with both files', async () => {
    const page = weeklyReport.parse(
      (await get('ops.one', `/reports/weekly?asOf=${NOW}`).expect(200)).body,
    );
    // Euros paid in: 10m x 1.19453271 and 1,234,567.89 x 1.0834567 = 13,282,927.952...; back: 2m x
    // 1.0432187 and 345,678.91 x 1.0478139 = 2,448,644.566...; worth 13,456,789.01 x 1.0823451 =
    // 14,564,889.646.... Pounds: 4m x 1.39274351 = 5,570,974.04 and 5,678,901.23 x 1.29361283 =
    // 7,346,299.491....
    const alder = { invested: '13282927.95', distributions: '2448644.57', nav: '14564889.65' };
    const oak = { invested: '5000000', distributions: '0', nav: '6123456.78' };
    const heath = { invested: '5570974.04', distributions: '0', nav: '7346299.49' };
    const lines = page.schedule.flatMap((vehicle) => vehicle.lines);
    expect(new Map(lines.map((line) => [line.investmentNumber, line]))).toEqual(
      new Map([
        ['FX-001', expect.objectContaining(alder)],
        ['FX-002', expect.objectContaining(oak)],
        ['FX-003', expect.objectContaining(heath)],
      ]),
    );
    // Each of the two vehicles and the whole are added up exactly, and then written to the cent.
    expect(page.byVehicle).toEqual([
      expect.objectContaining({ vehicleName: EUROS, ...alder }),
      expect.objectContaining({
        vehicleName: DOLLARS,
        invested: '10570974.04',
        distributions: '0',
        nav: '13469756.27',
      }),
    ]);
    expect(page.summary).toMatchObject({
      invested: '23853901.99',
      distributions: '2448644.57',
      nav: '28034645.92',
    });
    // The values of the quarter before: 12,987,654.32 x 1.0394215 = 13,499,647.134... and
    // 5,432,109.87 x 1.25318347 = 6,807,430.296....
    expect(
      new Map(page.movers.map((m) => [m.investmentNumber, [m.priorFairValue, m.fairValue]])),
    ).toEqual(
      new Map([
        ['FX-001', ['13499647.13', '14564889.65']],
        ['FX-002', ['6012345.67', '6123456.78']],
        ['FX-003', ['6807430.3', '7346299.49']],
      ]),
    );

    const answer = await post('ops.one', '/reports/weekly/issues', { asOf: NOW });
    expect(answer.status, problemDetails.safeParse(answer.body).data?.detail).toBe(201);
    const issue = weeklyIssueDetail.parse(answer.body);
    // An issue is the page its issuer read, figure for figure.
    expect(issue.report).toEqual(page);
    expect(issue.files.map((file) => file.format).sort()).toEqual(['pdf', 'xlsx']);
    const inTheWorkbook = await numbersOf(
      await fileOf('ops.one', `/reports/weekly/issues/${issue.id}/files/xlsx`),
    );
    for (const amount of ['23853901.99', '28034645.92', ...Object.values(alder), heath.nav])
      expect(inTheWorkbook, amount).toContain(amount);
    const pdf = await readPdf(
      await fileOf('ops.one', `/reports/weekly/issues/${issue.id}/files/pdf`),
      { inflate: nodeInflate },
    );
    const printed = JSON.stringify(pdf);
    for (const amount of ['28,034,645.92', '14,564,889.65', '7,346,299.49'])
      expect(printed, amount).toContain(amount);
  });
});

describe('a client package over it', () => {
  it('is approved, and its files hold every amount to the cent', async () => {
    const [client] = await h.runtime.db.query<{ id: string }>(
      'select id from core.client where name = $1',
      [TEACHERS],
    );
    // Investor relations prepare a package for the clients they are entitled to; this one is new.
    h.dataset.users.find((u) => u.externalId === 'ir.one')?.clientIds.push(client!.id);
    const read = (body: unknown): ReportPackageDetail => reportPackageDetail.parse(body);
    const started = read(
      (
        await post('ir.one', '/report-packages', {
          clientId: client!.id,
          periodEnd: NOW,
          asOf: '2025-06-30',
          basis: 'gross',
          label: 'final',
        }).expect(201)
      ).body,
    );
    const command = async (who: string, name: string): Promise<ReportPackageDetail> => {
      const answer = await post(who, `/report-packages/${started.id}/commands`, { command: name });
      expect(answer.status, problemDetails.safeParse(answer.body).data?.detail).toBe(200);
      return read(answer.body);
    };
    const made = await command('ir.one', 'generate');
    expect(made.findings.filter((f) => !f.passed)).toEqual([]);
    expect(
      made.content!.lines.map((l) => [
        l.ref,
        l.beginNav,
        l.contributions,
        l.distributions,
        l.gainLoss,
        l.endNav,
      ]),
    ).toEqual([
      // 345,678.91 x 1.0478139 = 362,207.166... came back, and the gain is of the amounts written:
      // 14,564,889.65 - 13,499,647.13 + 362,207.17.
      ['FX-001', '13499647.13', '0', '362207.17', '1427449.69', '14564889.65'],
      ['FX-002', '6012345.67', '0', '0', '111111.11', '6123456.78'],
      ['FX-003', '6807430.3', '0', '0', '538869.19', '7346299.49'],
    ]);
    // The client owns a quarter of the first vehicle, and a quarter of 14,564,889.65 is
    // 3,641,222.4125. Which vehicle of theirs comes first is left to the ids.
    expect(made.content!.clientLines.find((line) => line.ref === 'FX-001')?.nav).toBe('3641222.41');
    await command('ir.one', 'submit');
    const approved = await command('head.one', 'approve');
    expect(approved.state).toBe('Approved');
    const numbers = await numbersOf(
      await fileOf('ir.one', `/report-packages/${started.id}/files/client_quarterly_workbook`),
    );
    for (const amount of ['13499647.13', '362207.17', '1427449.69', '14564889.65', '3641222.41'])
      expect(numbers, amount).toContain(amount);
  });
});
