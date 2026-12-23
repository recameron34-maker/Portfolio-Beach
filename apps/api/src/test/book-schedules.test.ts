import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { bookFile, bookReading, sponsorDetail } from '@pb/contracts';
import type { BookChoices, BookFile, BookReading, BookRow } from '@pb/contracts';
import { measureText, writePdf } from '@pb/pdf';
import { bookFileReader } from '../book/file-reader.js';
import type { BookFileReader } from '../book/reader.js';
import { looksLikePdf } from '../documents/receive.js';
import {
  FUND_FOUR,
  bookAs,
  changesOf,
  countOf,
  effectsOf,
  eventsOf,
  problemsOf,
  rowsReader,
  smallBook,
  takeAndApprove,
} from './book-kit.js';
import { startHarness } from './harness.js';
import type { Harness } from './harness.js';

/*
 * The schedule of investments of a manager's quarterly report, from its page to what is on record of
 * what the fund holds (decision 0041, D41): each company is tied to the one on record by its name or
 * by another name of it, a name that is only close is asked about, and nothing is taken in twice.
 */

let h: Harness;
const reader: BookFileReader = {
  pages: (file) => bookFileReader.pages(file),
  read: (file) => (looksLikePdf(file.bytes) ? bookFileReader : rowsReader).read(file),
};
const CEDAR = 'Trial Cedar Holdings';
const FERN = 'Trial Fern Logistics';
const BIRCH = 'Trial Birch Clinics';
const OAK = 'Trial Oak Software';
const FIRST = '2025-03-31';
const SECOND = '2025-06-30';

beforeAll(async () => {
  h = await startHarness({ emptyBook: true, bookReader: reader });
  await takeAndApprove(bookAs(h, 'ops.one'), [
    ...smallBook,
    { kind: 'company', values: { company: CEDAR, sector: 'sector.consumer' } },
    { kind: 'company', values: { company: FERN, alsoKnownAs: 'TFL Group' } },
  ]);
}, 120_000);
afterAll(() => h.close());

/** Where each cell stands: from the left for words, up to the right for figures. */
const STOPS = [
  { x: 54 },
  { x: 190 },
  { x: 290 },
  { x: 430, isFigure: true },
  { x: 520, isFigure: true },
] as const;
const schedule = (asOf: string, ...companies: string[]): string =>
  Buffer.from(
    writePdf({
      pages: [
        {
          items: [
            `${FUND_FOUR}, L.P.`,
            'Quarterly Report',
            `Schedule of Investments as of ${asOf}`,
            '(in thousands of U.S. dollars)',
            'Portfolio Company|Location|First Invested|Cost|Fair Value',
            ...companies,
          ].flatMap((line, down) =>
            line.split('|').flatMap((cell, column) => {
              const text = cell.trim();
              const stop = STOPS[column];
              if (text === '' || stop === undefined) return [];
              const wide = 'isFigure' in stop ? measureText(text, 'Helvetica', 9) : 0;
              const y = 720 - down * 16;
              return [
                {
                  kind: 'text' as const,
                  text,
                  x: stop.x - wide,
                  y,
                  size: 9,
                  font: 'Helvetica' as const,
                },
              ];
            }),
          ),
        },
      ],
    }),
  ).toString('base64');

const post = (path: string, body: object) =>
  h
    .http()
    .post(`/api/v1/book/${path}`)
    .set('authorization', h.as('ops.one'))
    .set('idempotency-key', randomUUID())
    .send(body);
const sent = (contentBase64: string, choices?: BookChoices): object => ({
  fileName: 'Report.pdf',
  contentBase64,
  ...(choices === undefined ? {} : { choices }),
});
const read = async (paper: string, choices?: BookChoices): Promise<BookReading> =>
  bookReading.parse((await post('readings', sent(paper, choices)).expect(200)).body);
const take = async (paper: string, choices?: BookChoices): Promise<BookFile> =>
  bookFile.parse((await post('files', sent(paper, choices)).expect(201)).body);
const approve = (file: BookFile): Promise<BookFile> =>
  bookAs(h, 'ops.one').command(file.id, { command: 'approve' });

const said = (rows: readonly BookRow[], severity: string): string[] =>
  rows.flatMap((row) => row.findings.filter((f) => f.severity === severity).map((f) => f.message));
/** What the fund holds at each date, as the table keeps it. */
const held = () =>
  h.runtime.db.query<Record<string, string | null>>(
    `select c.name as company, x.as_of::text as "asOf", x.cost::text, x.value::text,
            h.first_invested_on::text as since, c.hq_country as country, c.sector,
            x.source_page as page, x.source_document_id is not null as kept
       from mon.fund_holding_value x
       join core.portfolio_company c on c.id = x.portfolio_company_id
       join core.fund_holding h on h.portfolio_company_id = c.id and h.sponsor_fund_id = x.sponsor_fund_id
      where x.status = 'record_status.approved' order by x.as_of, c.name`,
  );

const MARCH = schedule(
  'March 31, 2025',
  'Trial Cedar Holdings, Inc.|Austin, TX|March 14, 2022|84,500|161,200',
  'TFL Group|Denver, CO|June 2023|41,250|40,100',
  'Trial Birch Clinic|Munich, Germany|January 5, 2021|120,000|310,750',
  'Trial Oak Software|Boston, MA|October 1, 2024|66,300|66,300',
  'Total|||312,050|578,350',
);

describe('the schedule of investments of a report', () => {
  it('ties each company to the one on record by its name or another name of it, and asks about a close one', async () => {
    const { rows } = await read(MARCH);
    expect(
      rows.map(({ values, links }) => [
        values.company,
        links.find(({ party }) => party === 'company')?.recordName ?? null,
      ]),
    ).toEqual([
      ['Trial Cedar Holdings, Inc.', CEDAR],
      ['TFL Group', FERN],
      ['Trial Birch Clinic', null],
      [OAK, null],
    ]);
    expect(problemsOf(rows)).toHaveLength(1);
    expect(problemsOf(rows)[0]).toContain(BIRCH);
  });

  it('is on record once it is approved, with its page, its paper and what the record lacked', async () => {
    const [close] = (await read(MARCH)).rows.flatMap(({ links }) =>
      links.filter(({ party, name }) => party === 'company' && name === 'Trial Birch Clinic'),
    );
    const birch = close?.candidates?.find((one) => one.name === BIRCH)?.id ?? '';
    const file = await take(MARCH, {
      names: [{ party: 'company', name: 'Trial Birch Clinic', recordId: birch }],
    });
    expect(problemsOf(file.rows)).toEqual([]);
    expect(said(file.rows, 'warning')).toEqual([]);
    await approve(file);
    const line = { asOf: FIRST, page: 1, kept: true };
    expect(await held()).toEqual([
      {
        ...line,
        company: BIRCH,
        cost: '120000000.00',
        value: '310750000.00',
        since: '2021-01-05',
        country: 'DE',
        sector: null,
      },
      // The report names no sector, and ours stays.
      {
        ...line,
        company: CEDAR,
        cost: '84500000.00',
        value: '161200000.00',
        since: '2022-03-14',
        country: 'US',
        sector: 'sector.consumer',
      },
      {
        ...line,
        company: FERN,
        cost: '41250000.00',
        value: '40100000.00',
        since: '2023-06-30',
        country: 'US',
        sector: null,
      },
      {
        ...line,
        company: OAK,
        cost: '66300000.00',
        value: '66300000.00',
        since: '2024-10-01',
        country: 'US',
        sector: null,
      },
    ]);
  });

  it('is on the page of its manager, with where each company is and since when', async () => {
    const [sponsor] = (await bookAs(h, 'ops.one').records('sponsor', '?q=example%20growth')).items;
    const { body } = await h
      .http()
      .get(`/api/v1/sponsors/${sponsor?.id ?? ''}`)
      .set('authorization', h.as('ops.one'))
      .expect(200);
    const fund = sponsorDetail.parse(body).funds.find((one) => one.name === FUND_FOUR);
    expect(fund?.held).toMatchObject({
      asOf: FIRST,
      total: { companies: 4, cost: '312050000', value: '578350000' },
      companies: [
        { companyName: BIRCH, country: 'DE', firstInvested: '2021-01-05' },
        { companyName: CEDAR, country: 'US', firstInvested: '2022-03-14' },
        { companyName: OAK, country: 'US', firstInvested: '2024-10-01' },
        { companyName: FERN, country: 'US', firstInvested: '2023-06-30' },
      ],
    });
  });

  it('changes nothing when it is read again, under the names it is known by now', async () => {
    const before = await countOf(h, 'mon.fund_holding_value');
    const again = await read(MARCH);
    expect(problemsOf(again.rows)).toEqual([]);
    expect(effectsOf(again.rows)).toEqual(['unchanged', 'unchanged', 'unchanged', 'unchanged']);
    expect(await countOf(h, 'mon.fund_holding_value')).toBe(before);
  });

  it('adds the next quarter beside it, and says what a correction would change', async () => {
    const june = await take(
      schedule(
        'June 30, 2025',
        'Trial Cedar Holdings, Inc.|Austin, TX|March 2022|84,500|170,000',
        'TFL Group|Denver, CO|June 9, 2023|41,250|38,000',
        'Trial Birch Clinic|Munich, Germany|January 5, 2021|120,000|320,000',
        'Total|||245,750|528,000',
      ),
    );
    expect(problemsOf(june.rows)).toEqual([]);
    expect(changesOf(june.rows[0])).toEqual([
      "Fund's cost at Jun 30, 2025: none to 84500000.00",
      "Fund's value at Jun 30, 2025: none to 170000000.00",
    ]);
    // A day of the month it was known by.
    expect(changesOf(june.rows[1])[0]).toBe('First invested: 2023-06-30 to 2023-06-09');
    await approve(june);
    const now = await held();
    expect(now.filter((one) => one.asOf === FIRST)).toHaveLength(4);
    expect(now.filter((one) => one.asOf === SECOND).map((one) => [one.company, one.value])).toEqual(
      [
        [BIRCH, '320000000.00'],
        [CEDAR, '170000000.00'],
        [FERN, '38000000.00'],
      ],
    );
    const [holding] = (await bookAs(h, 'ops.one').records('fund_holding', '?q=fern')).items;
    expect((await eventsOf(h, holding?.id)).map(({ action }) => action)).toEqual([
      'fund_holding.create',
      'fund_holding.update',
    ]);
  });

  it('is asked about when its rows do not add up to its total, and says by how much', async () => {
    const { sheets, rows } = await read(
      schedule(
        'June 30, 2025',
        'Trial Cedar Holdings, Inc.|Austin, TX|March 14, 2022|84,500|170,000',
        'TFL Group|Denver, CO|June 9, 2023|41,250|38,000',
        'Total|||125,750|228,000',
      ),
    );
    expect(sheets.flatMap(({ totals }) => totals)).toMatchObject([
      { page: 1, field: 'cost', stated: '125750000.00', added: '125750000.00', agrees: true },
      { page: 1, field: 'value', stated: '228000000.00', added: '208000000.00', agrees: false },
    ]);
    // No row of it is added before somebody has looked at the difference.
    expect(problemsOf(rows)).not.toEqual([]);
    expect(sheets.flatMap(({ findings }) => findings.map((f) => f.message)).join(' ')).toContain(
      '208,000',
    );
  });
});
