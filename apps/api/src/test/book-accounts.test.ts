import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { bookFile, bookReading } from '@pb/contracts';
import type { BookChoices, BookFile, BookReading } from '@pb/contracts';
import { writePdf } from '@pb/pdf';
import { bookFileReader } from '../book/file-reader.js';
import type { BookFileReader } from '../book/reader.js';
import { looksLikePdf } from '../documents/receive.js';
import {
  CLIENT,
  CLIENT_FUND,
  CO_INVEST,
  CO_INVEST_TWO,
  FUND_FOUR,
  bookAs,
  countOf,
  problemsOf,
  rowsReader,
  smallBook,
  takeAndApprove,
} from './book-kit.js';
import { startHarness } from './harness.js';
import type { Harness } from './harness.js';

/*
 * One paper with several of our accounts (decision 0041, D41): the vehicles and clients on record
 * are read from it without being asked for, each is a row of its own that is approved by itself,
 * and the file is kept once.
 */

let h: Harness;
const reader: BookFileReader = {
  pages: (file) => bookFileReader.pages(file),
  read: (file) => (looksLikePdf(file.bytes) ? bookFileReader : rowsReader).read(file),
};
const OTHER = 'Trial Pension Trust';

beforeAll(async () => {
  h = await startHarness({ emptyBook: true, bookReader: reader });
  await takeAndApprove(bookAs(h, 'ops.one'), [
    ...smallBook,
    ...[CO_INVEST, CO_INVEST_TWO].map((vehicle, i) => ({
      kind: 'commitment' as const,
      values: {
        vehicle,
        fund: FUND_FOUR,
        sponsor: 'Example Growth Partners',
        committed: `${String(25 - i * 10)}000000.00`,
        commitmentDate: '2023-01-15',
      },
    })),
  ]);
}, 120_000);
afterAll(() => h.close());

type Line = readonly string[];
const COLUMNS = [40, 330, 470];
const paper = (...pages: (readonly Line[])[]): string =>
  Buffer.from(
    writePdf({
      pages: pages.map((lines) => ({
        items: lines.flatMap((columns, line) =>
          columns.map((text, column) => ({
            kind: 'text' as const,
            text,
            x: COLUMNS[column] ?? 40,
            y: 720 - line * 18,
            size: 10,
            font: 'Helvetica' as const,
          })),
        ),
      })),
    }),
  ).toString('base64');

/** A call with a line for each partner of the fund. */
const callOf = (fund: string, dueDate: string, ...partners: Line[]): string =>
  paper([
    [fund],
    ['Capital Call Notice'],
    ['Notice Date: March 10, 2025'],
    [`Due Date: ${dueDate}`],
    ['Limited partner', 'Commitment', 'Amount due'],
    ...partners,
  ]);

const post = (path: string, body: object) =>
  h
    .http()
    .post(`/api/v1/book/${path}`)
    .set('authorization', h.as('ops.one'))
    .set('idempotency-key', randomUUID())
    .send(body);
const read = async (
  fileName: string,
  contentBase64: string,
  choices?: BookChoices,
): Promise<BookReading> =>
  bookReading.parse(
    (
      await post('readings', {
        fileName,
        contentBase64,
        ...(choices === undefined ? {} : { choices }),
      }).expect(200)
    ).body,
  );
const take = async (fileName: string, contentBase64: string): Promise<BookFile> =>
  bookFile.parse((await post('files', { fileName, contentBase64 }).expect(201)).body);
const notices = () =>
  h.runtime.db.query<{ vehicle: string; amount: string; document: string }>(
    `select v.name as vehicle, n.amount::text as amount, n.source_document_id as document
       from mon.capital_notice n join core.vehicle v on v.id = n.vehicle_id
      order by v.name, n.amount`,
  );

describe('a notice that lists every partner of a fund', () => {
  const list = callOf(
    FUND_FOUR,
    'March 24, 2025',
    [OTHER, '$50,000,000', '$1,000,000'],
    [`${CO_INVEST}, L.P.`, '25,000,000', '500,000'],
    [`${CO_INVEST_TWO}, L.P.`, '15,000,000', '300,000'],
    ['Total', '$90,000,000', '$1,800,000'],
  );

  it('is read for our vehicles by their names on record, each against its own commitment', async () => {
    const reading = await read('Call 7.pdf', list);
    expect(problemsOf(reading.rows)).toEqual([]);
    expect(
      reading.rows.map(({ sheet, values, effect, links }) => [
        sheet,
        values.vehicle,
        values.amount,
        effect,
        links.find(({ party }) => party === 'vehicle')?.recordName,
      ]),
    ).toEqual([
      [`Call 7, ${CO_INVEST}, L.P.`, `${CO_INVEST}, L.P.`, '500000.00', 'new', CO_INVEST],
      [
        `Call 7, ${CO_INVEST_TWO}, L.P.`,
        `${CO_INVEST_TWO}, L.P.`,
        '300000.00',
        'new',
        CO_INVEST_TWO,
      ],
    ]);
    expect(
      reading.sheets.map(({ use, account }) => [use, account?.name, account?.known?.name]),
    ).toEqual([
      [false, undefined, undefined],
      [false, OTHER, undefined],
      [true, `${CO_INVEST}, L.P.`, CO_INVEST],
      [true, `${CO_INVEST_TWO}, L.P.`, CO_INVEST_TWO],
    ]);
  });

  it('is kept once, and each account is approved by itself', async () => {
    const before = await countOf(h, 'doc.document');
    const file = await take('Call 7.pdf', list);
    expect(await countOf(h, 'doc.document')).toBe(before + 1);
    const [first, second] = file.rows;
    // Adding all of them at once is not offered: each has figures of its own to be checked.
    const { body: refused } = await post(`files/${file.id}/commands`, {
      command: 'approve',
    }).expect(400);
    expect(refused).toMatchObject({
      errors: [{ path: 'rowIds', message: expect.stringMatching(/^This file has 2 papers in it/) }],
    });
    expect(await notices()).toEqual([]);
    const one = await bookAs(h, 'ops.one').command(file.id, {
      command: 'approve',
      rowIds: [first?.id ?? ''],
    });
    expect(one.rows.map(({ status }) => status)).toEqual(['promoted', 'validated']);
    expect(await notices()).toEqual([
      { vehicle: CO_INVEST, amount: '500000.00', document: file.documentId },
    ]);
    await bookAs(h, 'ops.one').command(file.id, {
      command: 'approve',
      rowIds: [second?.id ?? ''],
    });
    expect(await notices()).toEqual([
      { vehicle: CO_INVEST, amount: '500000.00', document: file.documentId },
      { vehicle: CO_INVEST_TWO, amount: '300000.00', document: file.documentId },
    ]);
  });

  it('keeps no name of another investor with the file, only how many there are', async () => {
    const file = await take('Call 7.pdf', list);
    expect(file.duplicate).toBe(true);
    expect(file.sheets.map(({ account }) => account?.name)).toEqual([
      undefined,
      `${CO_INVEST}, L.P.`,
      `${CO_INVEST_TWO}, L.P.`,
    ]);
    expect(JSON.stringify(file)).not.toContain(OTHER);
    expect(file.findings).toMatchObject([
      {
        code: 'accounts_listed',
        message: expect.stringMatching(/The paper gives 3 accounts .* The other is left out\.$/),
      },
    ]);
  });

  it('is read for another name on record too', async () => {
    await h.runtime.db.query(
      `insert into core.record_alias (vehicle_id, alias)
       select id, 'SBCI Two' from core.vehicle where name = $1`,
      [CO_INVEST_TWO],
    );
    const reading = await read(
      'Call 8.pdf',
      callOf(
        FUND_FOUR,
        'June 24, 2025',
        [OTHER, '$50,000,000', '$2,000,000'],
        ['SBCI Two', '15,000,000', '600,000'],
      ),
    );
    expect(reading.rows.map(({ values }) => values.amount)).toEqual(['600000.00']);
  });

  it('adds nothing when none is ours, and is read for the one a person chooses', async () => {
    const others = callOf(
      FUND_FOUR,
      'June 24, 2025',
      [OTHER, '$50,000,000', '$2,000,000'],
      ['Placeholder Endowment', '15,000,000', '600,000'],
    );
    const reading = await read('Call 9.pdf', others);
    expect(reading.rows).toEqual([]);
    expect(reading.findings).toMatchObject([{ code: 'whose_accounts', severity: 'error' }]);
    const chosen = await read('Call 9.pdf', others, {
      sheets: [{ sheet: `Call 9, ${OTHER}`, use: true }],
    });
    expect(chosen.rows.map(({ values }) => values.amount)).toEqual(['2000000.00']);
    // Nobody of that name is on record, so the row asks who it is before it can be added.
    expect(problemsOf(chosen.rows)).not.toEqual([]);
  });
});

describe('a client among the accounts of a paper', () => {
  it('is read as the client\u2019s own account, and the paper is not kept for everyone', async () => {
    const before = await countOf(h, 'doc.document');
    const file = await take(
      'Harvest call.pdf',
      callOf(
        CLIENT_FUND,
        'April 24, 2025',
        [OTHER, '$50,000,000', '$1,000,000'],
        [CLIENT, '10,000,000', '200,000'],
      ),
    );
    expect(problemsOf(file.rows)).toEqual([]);
    expect(file.rows.map(({ values }) => [values.client, values.amount])).toEqual([
      [CLIENT, '200000.00'],
    ]);
    expect(file.documentId).toBeUndefined();
    expect(await countOf(h, 'doc.document')).toBe(before);
  });
});

describe('a pack of statements', () => {
  const statement = (investor: string, value: string, fund = FUND_FOUR): Line[] => [
    [fund],
    ['Capital Account Statement'],
    ['As of March 31, 2025'],
    [`Investor: ${investor}`],
    ['Beginning balance', '$ 1,000,000'],
    ['Net gain', value === '1,075,000' ? '75,000' : '100,000'],
    ['Ending balance', `$ ${value}`],
  ];

  it('is a row for each of ours, with the page it stands on', async () => {
    const reading = await read(
      'Growth IV Q1.pdf',
      paper(statement(CO_INVEST, '1,075,000'), statement(CO_INVEST_TWO, '1,100,000')),
    );
    expect(problemsOf(reading.rows)).toEqual([]);
    expect(
      reading.rows.map(({ values, cells }) => [values.vehicle, values.value, cells?.value?.page]),
    ).toEqual([
      [CO_INVEST, '1075000.00', 1],
      [CO_INVEST_TWO, '1100000.00', 2],
    ]);
  });

  it('belongs to a fund that is on record only later, once each of its papers is added', async () => {
    const fund = 'Sample Dune Fund II';
    const pack = paper(
      statement(CO_INVEST, '1,075,000', fund),
      statement(CO_INVEST_TWO, '1,100,000', fund),
    );
    const staged = await take('Dune II Q1.pdf', pack);
    const filedFor = async (): Promise<string | null | undefined> =>
      (
        await h.runtime.db.query<{ fund: string | null }>(
          `select f.name as fund from doc.document d
             left join core.sponsor_fund f on f.id = d.sponsor_fund_id where d.id = $1`,
          [staged.documentId],
        )
      )[0]?.fund;
    await takeAndApprove(
      bookAs(h, 'ops.one'),
      [CO_INVEST, CO_INVEST_TWO].map((vehicle) => ({
        kind: 'commitment' as const,
        values: {
          vehicle,
          fund,
          sponsor: 'Sample Dune Partners',
          committed: '10000000.00',
          commitmentDate: '2024-01-31',
        },
      })),
    );
    const again = await take('Dune II Q1.pdf', pack);
    expect(again.id).toBe(staged.id);
    expect(problemsOf(again.rows)).toEqual([]);
    for (const { id } of again.rows) {
      expect(await filedFor()).toBeNull();
      await bookAs(h, 'ops.one').command(again.id, { command: 'approve', rowIds: [id ?? ''] });
    }
    expect(await filedFor()).toBe(fund);
  });
});
