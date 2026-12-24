import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { bookFile, bookReading, documentDetail, expectedDocumentPage } from '@pb/contracts';
import type { BookChoices, BookFile, BookReading, BookRow } from '@pb/contracts';
import { writeTableWorkbook } from '@pb/xlsx';
import type { TableCell } from '@pb/xlsx';
import {
  CO_INVEST,
  CO_INVEST_TWO,
  FUND_FOUR,
  bookAs,
  countOf,
  papersReader,
  problemsOf,
  smallBook,
  takeAndApprove,
} from './book-kit.js';
import { startHarness } from './harness.js';
import type { Harness } from './harness.js';

/*
 * A statement or a notice in a workbook, laid out as its PDF is (decision 0041, D41): it is read by
 * the same labels, every figure names its cell, and the workbook is kept as the document it is.
 */

let h: Harness;

beforeAll(async () => {
  h = await startHarness({ emptyBook: true, bookReader: papersReader });
  await takeAndApprove(bookAs(h, 'ops.one'), [
    ...smallBook,
    ...[CO_INVEST, CO_INVEST_TWO].map((vehicle) => ({
      kind: 'commitment' as const,
      values: {
        vehicle,
        fund: FUND_FOUR,
        sponsor: 'Example Growth Partners',
        committed: '25000000.00',
        commitmentDate: '2023-01-15',
      },
    })),
  ]);
}, 120_000);
afterAll(() => h.close());

/** A line of a sheet: words, a day as an ISO date, or an amount as a number. */
type Line = readonly (string | number)[];
const cellOf = (value: string | number): TableCell => {
  if (typeof value === 'number') return { t: 'number', v: String(value), style: 'money' };
  if (value === '') return { t: 'empty' };
  const isDay = /^\d{4}-\d{2}-\d{2}$/.test(value);
  return isDay ? { t: 'day', v: value } : { t: 'text', v: value };
};
const workbook = (sheets: Readonly<Record<string, readonly Line[]>>): string =>
  Buffer.from(
    writeTableWorkbook({
      sheets: Object.entries(sheets).map(([name, lines]) => ({
        name,
        rows: lines.map((line) => line.map(cellOf)),
      })),
    }),
  ).toString('base64');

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
  choices: BookChoices = {},
): Promise<BookReading> =>
  bookReading.parse(
    (await post('readings', { fileName, contentBase64, choices }).expect(200)).body,
  );
const take = async (fileName: string, contentBase64: string): Promise<BookFile> =>
  bookFile.parse((await post('files', { fileName, contentBase64 }).expect(201)).body);
const approve = async (file: BookFile, rows?: readonly BookRow[]): Promise<BookFile> => {
  expect(problemsOf(file.rows)).toEqual([]);
  return bookAs(h, 'ops.one').command(file.id, {
    command: 'approve',
    ...(rows === undefined ? {} : { rowIds: rows.flatMap(({ id }) => id ?? []) }),
  });
};
const statements = () =>
  h.runtime.db.query<{ vehicle: string; day: string; value: string; document: string | null }>(
    `select v.name as vehicle, s.as_of::text as day, s.value::text as value,
            s.source_document_id as document
       from mon.position_statement s
       join core.commitment c on c.id = s.commitment_id
       join core.vehicle v on v.id = c.vehicle_id
      where s.status = 'record_status.approved'
      order by s.as_of, v.name`,
  );

/** As a manager lays one out: the account of the quarter beside the commitment, each with its labels. */
const statementOf = (
  investor: string,
  [from, to]: readonly [string, string],
  [opening, called, gain]: readonly [number, number, number],
): Line[] => [
  [FUND_FOUR],
  ['Investor Capital Statement', '', '', '', to],
  [`${investor}, L.P.`],
  [],
  ['Capital account', '', '', 'Commitment'],
  [`Balance, ${from}`, opening, '', 'Commitment', 25_000_000],
  ['Contributions', called, '', 'Paid in to date', opening + called],
  ['Net gain', gain, '', 'Unfunded', 25_000_000 - opening - called],
  [`Balance, ${to}`, opening + called + gain],
];
const Q4 = ['September 30, 2024', 'December 31, 2024'] as const;
const Q1 = ['December 31, 2024', 'March 31, 2025'] as const;

describe('a statement in a workbook', () => {
  const book = workbook({
    'Q4 2024': statementOf(CO_INVEST, Q4, [1_000_000, 250_000, 50_000]),
  });

  it('is read by its labels, each figure with its cell', async () => {
    const { rows, sheets } = await read('Capital account Q4.xlsx', book);
    expect(problemsOf(rows)).toEqual([]);
    const [row] = rows;
    // The closing balance stands in row 9: that is the row a person looks for.
    expect(row).toMatchObject({ sheet: 'Q4 2024', row: 9, kind: 'statement', effect: 'new' });
    expect(row?.values).toMatchObject({
      fund: FUND_FOUR,
      asOf: '2024-12-31',
      opening: '1000000.00',
      contributionsInPeriod: '250000.00',
      gainInPeriod: '50000.00',
      paidIn: '1250000.00',
      value: '1300000.00',
    });
    const places = Object.entries(row?.cells ?? {}).map(([field, { cell }]) => [field, cell]);
    expect(Object.fromEntries(places)).toMatchObject({ fund: 'A1', vehicle: 'A3', paidIn: 'E7' });
    expect(row?.cells?.value).toEqual({
      column: 'Ending capital balance',
      page: null,
      cell: 'B9',
      words: null,
    });
    expect(sheets[0]).toMatchObject({ kind: 'statement', headerRow: null, confidence: 'sure' });
  });

  it('is recorded with its cell as the source, and the workbook is kept as a document', async () => {
    const before = await countOf(h, 'doc.document');
    const file = await take('Capital account Q4.xlsx', book);
    expect(file.documentId).toBeDefined();
    expect(await countOf(h, 'doc.document')).toBe(before + 1);
    await approve(file);
    expect(await statements()).toEqual([
      { vehicle: CO_INVEST, day: '2024-12-31', value: '1300000.00', document: file.documentId },
    ]);
    const document = documentDetail.parse(
      (
        await h
          .http()
          .get(`/api/v1/documents/${file.documentId}`)
          .set('authorization', h.as('ops.one'))
          .expect(200)
      ).body,
    );
    expect(document).toMatchObject({
      fileName: 'Capital account Q4.xlsx',
      docType: 'doc_type.capital_account_statement',
      periodEnd: '2024-12-31',
      sponsorFundName: FUND_FOUR,
    });
    const { items } = await bookAs(h, 'ops.one').records('statement');
    expect(items[0]?.source).toBe('Capital account Q4.xlsx, row 9 of Q4 2024');
  });

  it('answers the line that waits for the statement of its fund', async () => {
    const day = '2024-12-31';
    await h
      .http()
      .post('/api/v1/expected-documents/generate')
      .set('authorization', h.as('ops.one'))
      .set('idempotency-key', randomUUID())
      .send({ periodEnd: day })
      .expect(201);
    const { items } = expectedDocumentPage.parse(
      (
        await h
          .http()
          .get(`/api/v1/expected-documents?limit=200&periodEnd=${day}`)
          .set('authorization', h.as('ops.one'))
          .expect(200)
      ).body,
    );
    const waitedFor = items.filter(
      ({ docType, sponsorFundName }) =>
        docType === 'doc_type.capital_account_statement' && sponsorFundName === FUND_FOUR,
    );
    const receivedFor = (vehicle: string) =>
      waitedFor.find(({ vehicleName }) => vehicleName === vehicle)?.receivedDocumentId;
    const [kept] = await h.runtime.db.query<{ id: string }>(
      `select id from doc.document where file_name = 'Capital account Q4.xlsx'`,
    );
    expect(receivedFor(CO_INVEST)).toBe(kept?.id);
    // Our other vehicle in the fund still waits for its own.
    expect(receivedFor(CO_INVEST_TWO)).toBeNull();
  });

  it('adds nothing a second time', async () => {
    const { rows, keepAs } = await read('Capital account Q4 (copy).xlsx', book);
    expect(rows.map(({ effect }) => effect)).toEqual(['unchanged']);
    expect(keepAs?.document?.title).toBe('Capital account Q4');
  });
});

describe('a statement whose labels the reader of tables knows as well', () => {
  it('is kept as the document it is too', async () => {
    const plain: Line[] = [
      [FUND_FOUR],
      ['Capital Account Statement'],
      ['As of', '2024-12-31'],
      ['Investor', `${CO_INVEST_TWO}, L.P.`],
      [],
      ['', 'Quarter to date'],
      ['Beginning capital', 1_900_000],
      ['Net gain', 100_000],
      ['Ending capital', 2_000_000],
    ];
    const file = await take('Capital account of Two.xlsx', workbook({ Statement: plain }));
    await approve(file);
    expect((await statements()).at(-1)).toEqual({
      vehicle: CO_INVEST_TWO,
      day: '2024-12-31',
      value: '2000000.00',
      document: file.documentId,
    });
    expect(file.documentId).toBeDefined();
  });
});

describe('a workbook with a statement for each of our vehicles', () => {
  const book = workbook({
    One: statementOf(CO_INVEST, Q1, [1_300_000, 0, 20_000]),
    Two: statementOf(CO_INVEST_TWO, Q1, [2_000_000, 0, 30_000]),
  });

  it('is kept once, and each sheet is approved by itself', async () => {
    const before = await countOf(h, 'doc.document');
    const file = await take('Statements Q1.xlsx', book);
    expect(await countOf(h, 'doc.document')).toBe(before + 1);
    expect(problemsOf(file.rows)).toEqual([]);
    const { body } = await post(`files/${file.id}/commands`, { command: 'approve' }).expect(400);
    expect(body).toMatchObject({
      errors: [{ path: 'rowIds', message: expect.stringMatching(/^This file has 2 papers in it/) }],
    });
    const [first, second] = file.rows;
    const one = await approve(file, first === undefined ? [] : [first]);
    expect(one.rows.map(({ status }) => status)).toEqual(['promoted', 'validated']);
    await approve(file, second === undefined ? [] : [second]);
    const added = (await statements()).filter(({ day }) => day === '2025-03-31');
    expect(added).toEqual([
      { vehicle: CO_INVEST, day: '2025-03-31', value: '1320000.00', document: file.documentId },
      { vehicle: CO_INVEST_TWO, day: '2025-03-31', value: '2030000.00', document: file.documentId },
    ]);
  });
});

describe('a notice in a workbook', () => {
  const NOTICE: Line[] = [
    ['Capital Call Notice'],
    ['Fund', FUND_FOUR],
    ['Limited partner', `${CO_INVEST}, L.P.`],
    ['Notice date', '2025-05-12'],
    ['Due date', '2025-05-27'],
    [],
    ['Investments', 400_000],
    ['Management fees', 100_000],
    ['Total amount due', 500_000],
  ];
  const noticeRows = () =>
    h.runtime.db.query<{ amount: string; due: string; document: string | null }>(
      `select amount::text as amount, due_date::text as due, source_document_id as document
         from mon.capital_notice order by due_date`,
    );

  it('is recorded as the notice it is', async () => {
    const file = await take('Call 9.xlsx', workbook({ Notice: NOTICE }));
    expect(file.rows[0]?.values).toMatchObject({
      noticeType: 'notice_type.capital_call',
      amount: '500000.00',
      dueDate: '2025-05-27',
    });
    await approve(file);
    expect(await noticeRows()).toEqual([
      { amount: '500000.00', due: '2025-05-27', document: file.documentId },
    ]);
  });

  it('is not kept as a document where the workbook holds more than papers', async () => {
    const before = await countOf(h, 'doc.document');
    const later = NOTICE.map((line) =>
      line.map((value) =>
        typeof value === 'string' ? value.replace('2025-05', '2025-06') : value,
      ),
    );
    const file = await take(
      'Call 10.xlsx',
      workbook({
        Notice: later,
        Vehicles: [
          ['Vehicle', 'Type', 'Currency'],
          ['Sample Meadow Co-Invest', 'Co-invest', 'USD'],
        ],
      }),
    );
    expect(file.rows.map(({ kind }) => kind)).toEqual(['notice', 'vehicle']);
    expect(file.documentId).toBeUndefined();
    expect(await countOf(h, 'doc.document')).toBe(before);
    // One paper among rows of a list is added with them, as any workbook is.
    await approve(file);
    expect(await noticeRows()).toHaveLength(2);
  });
});
