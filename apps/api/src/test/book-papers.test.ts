import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  bookFile,
  bookPages,
  bookReading,
  documentAddResult,
  documentDetail,
  documentPage,
  expectedDocumentPage,
} from '@pb/contracts';
import type { BookChoices, BookFile, BookReading, BookRecord, DocumentDetail } from '@pb/contracts';
import { writePdf } from '@pb/pdf';
import { bookFileReader } from '../book/file-reader.js';
import type { BookFileReader } from '../book/reader.js';
import { looksLikePdf } from '../documents/receive.js';
import {
  CLIENT,
  CLIENT_FUND,
  FUND_FOUR,
  PROGRAM,
  bookAs,
  countOf,
  eventsOf,
  problemsOf,
  rowsReader,
  smallBook,
  takeAndApprove,
} from './book-kit.js';
import { startHarness } from './harness.js';
import type { Harness } from './harness.js';

/*
 * A statement, a notice or a report added to the book is kept as the document it is, and every
 * figure read from it names that document and the page it stands on (decision 0041 D10, CLAUDE.md
 * rule 6). What is about a record behind a wall stays behind it (SEC-5.3).
 */

let h: Harness;
const INSIDER = 'ops.inside';
const INSIDER_ID = randomUUID();
const CEDAR = 'Trial Cedar Holdings';
const FERN = 'Trial Fern Logistics';

/** Papers go through the reader the API runs with, and the rows of the small book as they are given. */
const reader: BookFileReader = {
  pages: (file) => bookFileReader.pages(file),
  read: (file) => (looksLikePdf(file.bytes) ? bookFileReader : rowsReader).read(file),
};

beforeAll(async () => {
  h = await startHarness({
    emptyBook: true,
    bookReader: reader,
    extraUsers: () => [
      {
        id: INSIDER_ID,
        externalId: INSIDER,
        displayName: 'Test inside',
        email: 'inside@portfolio-beach.example',
        roles: ['operations' as const],
        clientIds: [],
      },
    ],
  });
  await takeAndApprove(bookAs(h, INSIDER), smallBook);
}, 120_000);
afterAll(() => h.close());

type Line = readonly [string, string?];
/** A made-up paper: each page a list of lines, a label with its figure to the right. */
const paper = (...pages: (readonly Line[])[]): Uint8Array =>
  writePdf({
    pages: pages.map((lines) => ({
      items: lines.flatMap((columns, line) =>
        columns.flatMap((text, column) =>
          text === undefined
            ? []
            : [
                {
                  kind: 'text' as const,
                  text,
                  x: 72 + column * 300,
                  y: 720 - line * 18,
                  size: 10,
                  font: 'Helvetica' as const,
                },
              ],
        ),
      ),
    })),
  });

const statementOf = (fund: string, investor: string, asOf: string, value = 1_075_000): Uint8Array =>
  paper([
    [fund],
    ['Capital Account Statement'],
    [`As of ${asOf}`],
    [`Investor: ${investor}`],
    ['Beginning balance', '$ 1,000,000'],
    ['Net gain', (value - 1_000_000).toLocaleString('en-US')],
    ['Ending balance', `$ ${value.toLocaleString('en-US')}`],
  ]);
const reportOf = (company: string, quarterEnd: string, revenue = '120.5'): Uint8Array =>
  paper(
    [[company], ['Quarterly Report'], [`Quarter ended ${quarterEnd}`], ['A word on the quarter.']],
    [['($ in millions)'], ['LTM revenue', revenue], ['LTM EBITDA', '24.1'], ['Net debt', '60.0']],
  );

const post = (who: string, path: string, body: object) =>
  h
    .http()
    .post(`/api/v1/${path}`)
    .set('authorization', h.as(who))
    .set('idempotency-key', randomUUID())
    .send(body);
const base64 = (bytes: Uint8Array): string => Buffer.from(bytes).toString('base64');
const take = async (
  who: string,
  fileName: string,
  bytes: Uint8Array,
  choices?: BookChoices,
): Promise<BookFile> =>
  bookFile.parse(
    (
      await post(who, 'book/files', {
        fileName,
        contentBase64: base64(bytes),
        ...(choices === undefined ? {} : { choices }),
      }).expect(201)
    ).body,
  );
const approve = async (who: string, file: BookFile): Promise<BookFile> => {
  expect(problemsOf(file.rows)).toEqual([]);
  return bookAs(h, who).command(file.id, { command: 'approve' });
};
const open = async (who: string, id: string | undefined): Promise<DocumentDetail> =>
  documentDetail.parse(
    (await h.http().get(`/api/v1/documents/${id}`).set('authorization', h.as(who)).expect(200))
      .body,
  );
const documents = async (who: string, query = ''): Promise<string[]> =>
  documentPage
    .parse(
      (
        await h
          .http()
          .get(`/api/v1/documents?limit=200${query}`)
          .set('authorization', h.as(who))
          .expect(200)
      ).body,
    )
    .items.map((item) => item.fileName);
const idOf = async (number: string): Promise<string> =>
  (
    await h.runtime.db.query<{ id: string }>(
      'select id from core.investment where investment_number = $1',
      [number],
    )
  )[0]?.id ?? '';
const positionOfFund = async (fund: string): Promise<string> =>
  (
    await h.runtime.db.query<{ id: string }>(
      `select c.position_id as id from core.commitment c
         join core.sponsor_fund f on f.id = c.sponsor_fund_id
        where f.name = $1 and c.client_id is null`,
      [fund],
    )
  )[0]?.id ?? '';
/** Has the tracker wait for the reports of a quarter. */
const waitForReports = (periodEnd: string) =>
  post('ops.one', 'expected-documents/generate', { periodEnd }).expect(201);
/** The report the tracker has for each position of a quarter a reader is shown; null where it waits. */
const tracked = async (
  periodEnd: string,
  who = 'ops.one',
): Promise<Record<string, string | null>> => {
  const { items } = expectedDocumentPage.parse(
    (
      await h
        .http()
        .get(`/api/v1/expected-documents?limit=200&periodEnd=${periodEnd}`)
        .set('authorization', h.as(who))
        .expect(200)
    ).body,
  );
  const reports: Record<string, string | null> = {};
  for (const { docType, investmentNumber, receivedDocumentId, receivedOn } of items)
    if (docType === 'doc_type.quarterly_financials' && investmentNumber !== null) {
      if (receivedDocumentId === null) expect(receivedOn).toBeNull();
      reports[investmentNumber] =
        receivedDocumentId === null ? null : (await open(who, receivedDocumentId)).fileName;
    }
  return reports;
};
/** Only those that came. */
const reportsHere = async (periodEnd: string): Promise<Record<string, string | null>> =>
  Object.fromEntries(Object.entries(await tracked(periodEnd)).filter(([, file]) => file !== null));

describe('a statement added to the book', () => {
  const NAME = 'Growth IV statement.pdf';
  const BYTES = statementOf(FUND_FOUR, PROGRAM, 'March 31, 2025');
  let staged: BookFile;

  beforeAll(async () => {
    staged = await take('ops.one', NAME, BYTES);
  });

  it('is kept as the document it is, for the fund it is about, before anyone approves it', async () => {
    const document = await open('head.one', staged.documentId);
    expect(document).toMatchObject({
      fileName: NAME,
      title: 'Growth IV statement',
      docType: 'doc_type.capital_account_statement',
      periodEnd: '2025-03-31',
      reviewStatus: 'Classified',
      // Our account in a fund is the fund's: the tracker of expected statements waits for that.
      investmentId: null,
      sponsorFundName: FUND_FOUR,
    });
    const file = await h
      .http()
      .get(`/api/v1/documents/${staged.documentId}/file`)
      .set('authorization', h.as('head.one'))
      .buffer()
      .parse((res, done) => {
        const parts: Buffer[] = [];
        res.on('data', (part: Buffer) => parts.push(part));
        res.on('end', () => done(null, Buffer.concat(parts)));
      })
      .expect(200);
    expect(Buffer.compare(file.body as Buffer, Buffer.from(BYTES))).toBe(0);
  });

  it('is said in the trail as a document added and filed by who added it', async () => {
    const events = await eventsOf(h, staged.documentId);
    expect(events.map((event) => event.action)).toEqual([
      'document.add',
      'document.classify',
      // The two reads above.
      'document.read',
      'document.file.read',
    ]);
    expect(events[0]?.details).toMatchObject({ intakeFileId: staged.id, fileName: NAME });
  });

  it('gives each figure its page and the words it was read from, read and taken in alike', async () => {
    const value = {
      column: 'Ending capital balance',
      page: 1,
      cell: null,
      words: 'Ending balance $ 1,075,000',
    };
    const read = bookReading.parse(
      (
        await post('ops.one', 'book/readings', {
          fileName: NAME,
          contentBase64: base64(BYTES),
        }).expect(200)
      ).body,
    );
    expect(read.rows[0]?.cells).toMatchObject({ value, fund: { page: 1, words: FUND_FOUR } });
    // The currency stands in no words of the paper, so it has no place on it.
    expect(read.rows[0]?.cells).not.toHaveProperty('currency');
    expect(staged.rows[0]?.cells).toEqual(read.rows[0]?.cells);
    expect(read.sheets[0]?.columns.every(({ page }) => page === 1)).toBe(true);
  });

  it('is among the documents of our position in that fund', async () => {
    const position = await positionOfFund(FUND_FOUR);
    expect(await documents('head.one', `&investmentId=${position}`)).toEqual([NAME]);
    expect(await documents('head.one', `&investmentId=${await idOf('SB-001')}`)).toEqual([]);
  });

  it('gives its figures the document, the page and the row they came from', async () => {
    const file = await approve('ops.one', staged);
    const [row] = file.rows;
    const [statement] = await h.runtime.db.query<Record<string, unknown>>(
      `select source_document_id, source_page, source_locator
         from mon.position_statement where id = $1`,
      [row?.recordId],
    );
    expect(statement).toEqual({
      source_document_id: staged.documentId,
      source_page: 1,
      source_locator: `intake_file:${staged.id}/row:1`,
    });
    const { items } = await bookAs(h, 'ops.one').records('statement');
    expect(items.map((item) => item.source)).toEqual([`${NAME}, page 1`]);
  });

  it('gives the value it locks the same source', async () => {
    const [value] = await h.runtime.db.query<{ inputs: Record<string, unknown> }>(
      `select inputs from mon.valuation where investment_id = $1 and period_end = '2025-03-31'`,
      [await positionOfFund(FUND_FOUR)],
    );
    expect(value?.inputs).toMatchObject({ source: `${NAME}, page 1` });
  });

  it('is one document however often it is added', async () => {
    const before = await countOf(h, 'doc.document');
    const again = await take('ops.two', 'The same statement.pdf', BYTES, {
      sheets: [{ sheet: 'The same statement', use: true, fixed: { currency: 'USD' } }],
    });
    expect(again.id).not.toBe(staged.id);
    expect(again.documentId).toBe(staged.documentId);
    expect(await countOf(h, 'doc.document')).toBe(before);
    expect((await open('head.one', staged.documentId)).fileName).toBe(NAME);
  });
});

describe('a figure a person points at on the page', () => {
  /** The closing balance stands under a name the reader does not know. */
  const NAME = 'Growth IV pointed statement.pdf';
  const BYTES = paper([
    [FUND_FOUR],
    ['Capital Account Statement'],
    ['As of September 30, 2025'],
    [`Investor: ${PROGRAM}`],
    ['Beginning balance', '$ 1,000,000'],
    ['Net gain', '86,000'],
    ['Your interest stands at', '$ 1,086,000'],
  ]);
  const SHEET = 'Growth IV pointed statement';
  const pagesOf = (who: string, body: object) => post(who, 'book/pages', body);
  const upload = { fileName: NAME, contentBase64: base64(BYTES) };
  let choices: BookChoices;
  let staged: BookFile;

  beforeAll(async () => {
    const { pages } = bookPages.parse(
      (await pagesOf('ops.one', { ...upload, from: 1 }).expect(200)).body,
    );
    const piece = pages[0]?.pieces.find(({ text }) => text === '$ 1,086,000');
    if (piece === undefined) throw new Error('the figure is not on the page as it is drawn');
    choices = {
      sheets: [
        {
          sheet: SHEET,
          use: true,
          pointed: [
            {
              field: 'value',
              page: 1,
              pieces: [{ left: piece.left, up: piece.up, words: piece.text }],
            },
          ],
        },
      ],
    };
    staged = await take('ops.one', NAME, BYTES, choices);
  });

  it('is said to be missing until somebody has, and is the value once it is pointed at', async () => {
    const read = async (said?: BookChoices): Promise<BookReading> =>
      bookReading.parse(
        (
          await post('ops.one', 'book/readings', {
            ...upload,
            ...(said === undefined ? {} : { choices: said }),
          }).expect(200)
        ).body,
      );
    const unread = await read();
    expect(unread.rows[0]?.values.value ?? null).toBeNull();
    const missing = 'ending capital balance are left out. The account has a line whose name is not';
    const saysIt = ({ rows }: BookReading): boolean =>
      rows[0]?.findings.some(({ message }) => message.includes(missing)) === true;
    expect(saysIt(unread)).toBe(true);
    const pointed = await read(choices);
    expect(pointed.rows[0]?.values.value).toBe('1086000.00');
    expect(saysIt(pointed)).toBe(false);
    expect(pointed.sheets[0]?.columns.find(({ field }) => field === 'value')).toMatchObject({
      pointed: true,
      page: 1,
      samples: ['Your interest stands at $ 1,086,000'],
    });
  });

  it('is taken in with its page, its place there and its words, and says that a person pointed at it', () => {
    expect(staged.rows[0]?.cells?.value).toEqual({
      column: 'Closing balance',
      page: 1,
      cell: null,
      words: 'Your interest stands at $ 1,086,000',
      place: { left: 372, right: expect.closeTo(424.8, 0) as number, up: 612, size: 10 },
      pointed: true,
    });
    // What the reader found by itself has its place as well, and nobody pointed at it.
    expect(staged.rows[0]?.cells?.opening).toMatchObject({ page: 1, place: { up: 648 } });
    expect(staged.rows[0]?.cells?.opening).not.toHaveProperty('pointed');
  });

  it('keeps all of that with the row, before and after it is approved', async () => {
    const before = await bookAs(h, 'head.one').file(staged.id);
    expect(before.rows[0]?.cells).toEqual(staged.rows[0]?.cells);
    const after = await approve('ops.one', staged);
    expect(after.rows[0]?.cells).toEqual(staged.rows[0]?.cells);
    const [statement] = await h.runtime.db.query<Record<string, unknown>>(
      `select source_document_id, source_page from mon.position_statement where id = $1`,
      [after.rows[0]?.recordId],
    );
    expect(statement).toEqual({ source_document_id: staged.documentId, source_page: 1 });
  });

  it('draws a page for whoever may add papers, and says why there is none', async () => {
    const past = bookPages.parse(
      (await pagesOf('deal.one', { ...upload, from: 9 }).expect(200)).body,
    );
    expect(past).toEqual({ pageCount: 1, pages: [] });
    await pagesOf('head.one', { ...upload, from: 1 }).expect(403);
    const sheet = await pagesOf('ops.one', {
      fileName: 'Holdings.csv',
      contentBase64: Buffer.from('Vehicle').toString('base64'),
      from: 1,
    }).expect(422);
    expect(sheet.body).toMatchObject({ detail: 'Only a PDF has pages to point at.' });
  });
});

describe('a notice and a report added to the book', () => {
  it('files a notice as a capital call, and the notice on record names it', async () => {
    const staged = await take(
      'ops.one',
      'Call 4.pdf',
      paper([
        [FUND_FOUR],
        ['Capital Call Notice'],
        ['Notice Date:', 'March 10, 2025'],
        ['Due Date:', 'March 24, 2025'],
        ['Investor:', PROGRAM],
        ['Total capital call', '$2,000,000'],
      ]),
    );
    expect(await open('head.one', staged.documentId)).toMatchObject({
      docType: 'doc_type.capital_call',
      // A notice is for a day, not for a quarter.
      periodEnd: null,
      investmentId: null,
      sponsorFundName: FUND_FOUR,
    });
    const file = await approve('ops.one', staged);
    const [notice] = await h.runtime.db.query<Record<string, unknown>>(
      'select source_document_id from mon.capital_notice where id = $1',
      [file.rows[0]?.recordId],
    );
    expect(notice).toEqual({ source_document_id: staged.documentId });
    const { items } = await bookAs(h, 'ops.one').records('notice');
    expect(items.map((item) => item.source)).toEqual(['Call 4.pdf, page 1']);
    expect(items[0]?.document).toEqual({ id: staged.documentId, page: 1 });
  });

  it('files a report on a company two vehicles hold for the first of them, and both quarters name it', async () => {
    const staged = await take('ops.one', 'Fern Q1.pdf', reportOf(FERN, 'March 31, 2025'));
    expect(await open('head.one', staged.documentId)).toMatchObject({
      docType: 'doc_type.quarterly_financials',
      periodEnd: '2025-03-31',
      investmentId: await idOf('SB-003'),
    });
    await approve('ops.one', staged);
    const quarters = await h.runtime.db.query<Record<string, unknown>>(
      `select investment_id, source_document_id, source_page, source_locator
         from mon.quarterly_performance
        where period_end = '2025-03-31' and status = 'record_status.approved'
        order by investment_id`,
    );
    expect(quarters).toEqual(
      [await idOf('SB-003'), await idOf('SB-004')].toSorted().map((investment) => ({
        investment_id: investment,
        source_document_id: staged.documentId,
        // The figures stand on the second page.
        source_page: 2,
        source_locator: `intake_file:${staged.id}/row:1`,
      })),
    );
    const { items } = await bookAs(h, 'ops.one').records('quarter');
    expect(items.map((item) => item.source)).toEqual([
      'Fern Q1.pdf, page 2',
      'Fern Q1.pdf, page 2',
    ]);
    for (const { document } of items) expect(document).toEqual({ id: staged.documentId, page: 2 });
  });

  it('counts as the quarterly report the tracker waits for', async () => {
    const investment = await idOf('SB-001');
    const waits = async () => {
      const res = await h
        .http()
        .get(`/api/v1/expected-documents?periodEnd=2025-03-31&investmentId=${investment}`)
        .set('authorization', h.as('ops.one'))
        .expect(200);
      return expectedDocumentPage
        .parse(res.body)
        .items.map((line) => [line.dueDate, line.status, line.receivedDocumentId]);
    };
    // The quarter opened by itself, and the report was late.
    expect(await waits()).toEqual([['2025-05-15', 'late', null]]);
    const staged = await take('ops.one', 'Cedar Q1.pdf', reportOf(CEDAR, 'March 31, 2025', '90.0'));
    expect(await waits()).toEqual([['2025-05-15', 'received', staged.documentId]]);
  });

  it('counts for each vehicle that holds the company, whichever came first: the report or the wait for it', async () => {
    await waitForReports('2025-03-31');
    expect(await reportsHere('2025-03-31')).toEqual({
      'SB-001': 'Cedar Q1.pdf',
      'SB-003': 'Fern Q1.pdf',
      'SB-004': 'Fern Q1.pdf',
    });
    await waitForReports('2025-06-30');
    await take('ops.one', 'Fern Q2.pdf', reportOf(FERN, 'June 30, 2025', '131.0'));
    expect(await reportsHere('2025-06-30')).toEqual({
      'SB-003': 'Fern Q2.pdf',
      'SB-004': 'Fern Q2.pdf',
    });
  });
});

describe('a paper whose figures are all on record already', () => {
  const read = async (fileName: string, bytes: Uint8Array): Promise<BookReading> =>
    bookReading.parse(
      (
        await post('ops.one', 'book/readings', { fileName, contentBase64: base64(bytes) }).expect(
          200,
        )
      ).body,
    );
  /** The same account in other words: another file, with the figures of the first. */
  const sentAgain = (fund: string, investor: string): Uint8Array =>
    paper([
      [fund],
      ['Capital Account Statement'],
      ['As of December 31, 2025'],
      [`Investor: ${investor}`],
      ['Beginning balance', '$ 1,000,000'],
      ['Net gain', '95,000'],
      ['Ending balance', '$ 1,095,000'],
      ['Sent again at your request'],
    ]);

  it('adds nothing, and is offered to be kept as the document it is', async () => {
    const first = statementOf(FUND_FOUR, PROGRAM, 'December 31, 2025', 1_095_000);
    const name = 'Growth IV year end.pdf';
    // It has figures to add: it is kept with them, and nothing is asked.
    expect((await read(name, first)).keepAs).toBeUndefined();
    const { documentId } = await approve('ops.one', await take('ops.one', name, first));
    const again = await read('Growth IV, second copy.pdf', sentAgain(FUND_FOUR, PROGRAM));
    expect(again.counts).toEqual({ new: 0, changed: 0, unchanged: 1, problem: 0 });
    expect(again.keepAs).toMatchObject({
      docType: 'doc_type.capital_account_statement',
      sure: true,
      periodEnd: '2025-12-31',
      about: { kind: 'fund', name: FUND_FOUR },
      document: null,
    });
    // The file itself was kept when its figures were taken in.
    expect((await read(name, first)).keepAs?.document?.id).toBe(documentId);
    const report = reportOf(CEDAR, 'December 31, 2025');
    await approve('ops.one', await take('ops.one', 'Cedar Q4.pdf', report));
    expect((await read('Cedar Q4.pdf', report)).keepAs?.about).toMatchObject({
      kind: 'position',
      name: expect.stringContaining(CEDAR) as string,
    });
  });

  it('is not offered where the book keeps none: the account of a client is not for everyone', async () => {
    const first = statementOf(CLIENT_FUND, CLIENT, 'December 31, 2025', 1_095_000);
    await approve('ops.one', await take('ops.one', 'Harvest II year end.pdf', first));
    const again = await read('Harvest II, second copy.pdf', sentAgain(CLIENT_FUND, CLIENT));
    expect(again.counts).toEqual({ new: 0, changed: 0, unchanged: 1, problem: 0 });
    expect(again.keepAs).toBeUndefined();
  });
});

describe('what is not kept as a document', () => {
  it('is a workbook: it may hold figures of every vehicle', async () => {
    const before = await countOf(h, 'doc.document');
    const file = await bookAs(h, 'ops.one').take(
      [{ kind: 'mark', values: { investmentNumber: 'SB-005', asOf: '2024-12-31', value: '1.00' } }],
      undefined,
      'marks.xlsx',
    );
    expect(file.documentId).toBeUndefined();
    expect(await countOf(h, 'doc.document')).toBe(before);
  });

  it('is a client\u2019s own account, which not everyone who opens documents may read', async () => {
    const before = await countOf(h, 'doc.document');
    const staged = await take(
      'ops.one',
      'Harvest II.pdf',
      statementOf(CLIENT_FUND, CLIENT, 'March 31, 2025', 4_400_000),
    );
    // The investor the paper names is the client, not a vehicle of ours.
    expect(problemsOf(staged.rows)).toEqual([]);
    expect(staged.rows.map((row) => row.title)).toEqual([
      `${CLIENT_FUND} for ${PROGRAM}, ${CLIENT}, Mar 31, 2025`,
    ]);
    expect(staged.documentId).toBeUndefined();
    expect(await countOf(h, 'doc.document')).toBe(before);
    expect(staged.findings.map((finding) => finding.message)).toEqual([
      'The file itself is not kept: it is about a client\u2019s own account, and everyone who signs in may open a document. Its figures are taken in like any others.',
    ]);
  });

  it('is a PDF nothing was read from', async () => {
    const before = await countOf(h, 'doc.document');
    const letter = paper([['Dear partners,'], ['We had a good year.']]);
    await post('ops.one', 'book/files', {
      fileName: 'letter.pdf',
      contentBase64: base64(letter),
    });
    expect(await countOf(h, 'doc.document')).toBe(before);
  });
});

describe('a document that was there before', () => {
  it('is the one the figures name, and one that waits for a person is filed as what it was read as', async () => {
    const bytes = statementOf(FUND_FOUR, PROGRAM, 'December 31, 2024', 1_020_000);
    const { document } = documentAddResult.parse(
      (
        await post('ops.one', 'documents', {
          fileName: 'scan 0012.pdf',
          contentBase64: base64(bytes),
        }).expect(201)
      ).body,
    );
    const staged = await take('ops.one', 'scan 0012.pdf', bytes);
    expect(staged.documentId).toBe(document?.id);
    expect(await open('head.one', staged.documentId)).toMatchObject({
      docType: 'doc_type.capital_account_statement',
      reviewStatus: 'Classified',
      sponsorFundName: FUND_FOUR,
    });
  });
});

describe('a paper from a program that could not name one of its letters', () => {
  /** What such a program says of "~": that it is the character zero, which no database keeps. */
  const unnamed = (bytes: Uint8Array): Uint8Array => {
    const says =
      'begincmap 1 begincodespacerange <00> <FF> endcodespacerange 1 beginbfchar <7E> <0000> endbfchar endcmap';
    return Buffer.from(
      Buffer.from(bytes)
        .toString('latin1')
        .replace('/Encoding /WinAnsiEncoding', '/ToUnicode 99 0 R')
        .replace(
          'xref\n',
          `99 0 obj\n<< /Length ${says.length} >>\nstream\n${says}\nendstream\nendobj\nxref\n`,
        ),
      'latin1',
    );
  };

  it('is taken in with its figures and kept, like any other', async () => {
    const bytes = unnamed(
      paper([
        [FUND_FOUR],
        ['Capital Account Statement'],
        ['As of June 30, 2024'],
        [`Investor: ${PROGRAM}`],
        ['~ Not audited'],
        ['Beginning balance', '$ 1,000,000'],
        ['Net gain', '50,000'],
        ['Ending balance', '$ 1,050,000'],
      ]),
    );
    const file = await take('ops.one', 'Growth IV June 2024.pdf', bytes);
    expect(problemsOf(file.rows)).toEqual([]);
    expect(file.rows[0]?.values.value).toBe('1050000.00');
    expect((await open('head.one', file.documentId)).title).toBe('Growth IV June 2024');
  });
});

describe('a name that only stands at the head of a paper', () => {
  const said = async (company: string): Promise<string[]> => {
    const paperOf = reportOf(company, 'December 31, 2023', '91.0');
    const { rows } = await take('ops.one', `${company} Q4.pdf`, paperOf);
    return rows.flatMap(({ findings }) => findings.map(({ message }) => message));
  };
  const NOBODY_SAYS =
    'Company: It stands at the head of the paper, and nothing says whose name it is.';

  it('is pointed out when it is not on record, and is no question when it is', async () => {
    expect(await said('Trial Willow Works')).toContain(NOBODY_SAYS);
    expect(await said(FERN)).not.toContain(NOBODY_SAYS);
    expect(await said(`${FERN}, Inc.`)).not.toContain(NOBODY_SAYS);
  });
});

describe('a paper about something that is on record only later', () => {
  it('belongs to it from the day its figures are approved', async () => {
    const [NEW_FUND, NAME] = ['Sample Harbor Fund VI', 'Harbor VI.pdf'];
    const bytes = statementOf(NEW_FUND, PROGRAM, 'March 31, 2025', 2_000_000);
    const staged = await take('ops.one', NAME, bytes);
    expect(staged.rows.map((row) => row.effect)).toEqual(['problem']);
    expect(await open('head.one', staged.documentId)).toMatchObject({
      docType: 'doc_type.capital_account_statement',
      periodEnd: '2025-03-31',
      investmentId: null,
      sponsorFundName: null,
    });
    await takeAndApprove(bookAs(h, 'ops.one'), [
      {
        kind: 'commitment',
        values: {
          vehicle: PROGRAM,
          fund: NEW_FUND,
          sponsor: 'Sample Harbor Partners',
          committed: '20000000.00',
          commitmentDate: '2024-01-31',
        },
      },
    ]);
    const again = await take('ops.one', NAME, bytes);
    expect(again).toMatchObject({ id: staged.id, documentId: staged.documentId });
    await approve('ops.one', again);
    expect(await open('head.one', staged.documentId)).toMatchObject({
      investmentId: null,
      sponsorFundName: NEW_FUND,
    });
    const link = (await eventsOf(h, staged.documentId)).find((e) => e.action === 'document.link');
    expect(link?.details).toMatchObject({
      before: { investmentId: null, sponsorFundId: null },
      after: { investmentId: null },
      intakeFileId: staged.id,
    });
  });
});

const wall = async (
  name: string,
  entity: 'investment' | 'sponsor' | 'opportunity',
  records: readonly string[],
): Promise<void> => {
  const id = randomUUID();
  const query = (sql: string, params: unknown[]) => h.runtime.db.query(sql, params);
  await query('insert into core.wall (id, name) values ($1, $2)', [id, name]);
  await query('insert into core.wall_member (wall_id, user_id) values ($1, $2)', [id, INSIDER_ID]);
  for (const record of records)
    await query('insert into core.walled_record (wall_id, entity, entity_id) values ($1, $2, $3)', [
      id,
      entity,
      record,
    ]);
};
/** A copy of a file that came in another way, about nothing: everyone signed in may open it. */
const copyOf = async (fileId: string, name: string): Promise<string> =>
  (
    await h.runtime.db.query<{ id: string }>(
      `insert into doc.document (source_system, source_item_id, file_name, folder, title,
         content_hash, size_bytes, received_at)
       select 'local_folder', 'inbox/' || $2, $2, 'inbox', $2, reading ->> 'fileHash', 4096, now()
         from stg.intake_file where id = $1
       returning id`,
      [fileId, name],
    )
  )[0]?.id ?? '';

describe('what was read from a document', () => {
  const NAME = 'Growth IV June.pdf';
  const BYTES = statementOf(FUND_FOUR, PROGRAM, 'June 30, 2025', 1_100_000);
  let staged: BookFile;
  const taken = ({ id, receivedAt }: BookFile) => ({ fileId: id, receivedAt });
  /** The document a record names, found by the day its figure is for. */
  const documentOf = async (
    who: string,
    kind: 'statement' | 'mark',
    asOf: string,
  ): Promise<BookRecord['document']> => {
    const { items } = await bookAs(h, who).records(kind);
    const found = items.filter(({ values }) => values.asOf === asOf);
    expect(found).toHaveLength(1);
    return found[0]?.document;
  };

  it('is found from it as soon as it is taken in, by whoever may read its rows', async () => {
    staged = await take('ops.one', NAME, BYTES);
    for (const who of ['ops.one', 'deal.one', 'head.one'])
      expect((await open(who, staged.documentId)).takenInAs).toEqual([taken(staged)]);
    // A viewer opens the paper itself and reads no file of the book.
    expect((await open('viewer.one', staged.documentId)).takenInAs).toEqual([]);
  });

  it('is every file that holds the same, the last one first', async () => {
    const again = await take('ops.two', NAME, BYTES, {
      sheets: [{ sheet: 'Growth IV June', use: true, fixed: { currency: 'USD' } }],
    });
    expect((await open('ops.one', staged.documentId)).takenInAs).toEqual([
      taken(again),
      taken(staged),
    ]);
    // A copy that came in another way says the same of itself.
    const copy = await copyOf(staged.id, 'june copy.pdf');
    expect((await open('ops.one', copy)).takenInAs).toHaveLength(2);
  });

  it('leads each figure on record to the page it stands on', async () => {
    await approve('ops.one', staged);
    const place = { id: staged.documentId, page: 1 };
    expect(await documentOf('ops.one', 'statement', '2025-06-30')).toEqual(place);
    // The value it stated keeps its source in words, and they are the words of that row.
    expect(await documentOf('ops.one', 'mark', '2025-06-30')).toEqual(place);
  });

  it('is not claimed of a value that something else stated', async () => {
    const asOf = '2024-06-30';
    await takeAndApprove(bookAs(h, 'ops.one'), [
      { kind: 'mark', values: { fund: FUND_FOUR, vehicle: PROGRAM, asOf, value: '1060000.00' } },
    ]);
    // The statement of that day says the same: the value stays as it was first stated.
    await approve(
      'ops.one',
      await take(
        'ops.one',
        'Growth IV mid 2024.pdf',
        statementOf(FUND_FOUR, PROGRAM, 'June 30, 2024', 1_060_000),
      ),
    );
    expect(await documentOf('ops.one', 'statement', asOf)).toMatchObject({ page: 1 });
    expect(await documentOf('ops.one', 'mark', asOf)).toBeUndefined();
  });

  it('has no page where it came from a sheet, and no document where none is kept', async () => {
    const file = await takeAndApprove(bookAs(h, 'ops.one'), [
      {
        kind: 'mark',
        values: { investmentNumber: 'SB-005', asOf: '2024-09-30', value: '7100000.00' },
      },
    ]);
    expect(await documentOf('ops.one', 'mark', '2024-09-30')).toBeUndefined();
    const kept = await copyOf(file.id, 'marks of September.xlsx');
    expect(await documentOf('ops.one', 'mark', '2024-09-30')).toEqual({ id: kept, page: null });
  });
});

describe('a paper about something behind a wall', () => {
  it('is kept behind the wall, whoever added it', async () => {
    await wall('Project Sandbar', 'investment', [await idOf('SB-001')]);
    // Operations outside the wall may add it and are told nothing of what it is about.
    const staged = await take('ops.one', 'Cedar Q2.pdf', reportOf(CEDAR, 'June 30, 2024', '88.0'));
    expect(staged.documentId).toBeUndefined();
    expect(staged.rows).toEqual([]);
    expect(await documents('ops.one')).not.toContain('Cedar Q2.pdf');
    expect(await documents('head.one')).not.toContain('Cedar Q2.pdf');
    expect(await documents(INSIDER)).toContain('Cedar Q2.pdf');
    const seen = await bookAs(h, INSIDER).file(staged.id);
    expect(await open(INSIDER, seen.documentId)).toMatchObject({
      investmentId: await idOf('SB-001'),
      docType: 'doc_type.quarterly_financials',
    });
    // What is kept of the file as a whole says none of its words; the row, behind its wall, does.
    expect(JSON.stringify(seen.sheets)).not.toContain('88.0');
    expect(seen.rows[0]?.cells?.revenueLtm).toMatchObject({ page: 2, words: 'LTM revenue 88.0' });
    // The same content outside the wall does not say that it was ever taken in.
    const copy = await copyOf(staged.id, 'cedar copy.pdf');
    expect((await open(INSIDER, copy)).takenInAs).toHaveLength(1);
    for (const who of ['ops.one', 'head.one'])
      expect((await open(who, copy)).takenInAs).toEqual([]);
  });

  it('is the document of a figure only for those the deal that keeps it is open to', async () => {
    const inside = bookAs(h, INSIDER);
    await takeAndApprove(inside, [
      {
        kind: 'deal',
        values: {
          name: 'Project Example Tern',
          sponsor: 'Placeholder Capital',
          dealType: 'deal_type.co_invest_equity',
          receivedDate: '2025-05-30',
        },
      },
    ]);
    const [deal] = (await inside.records('deal', '?q=tern')).items;
    await wall('Project Tern', 'opportunity', [deal?.id ?? '']);
    // A client's own account is not kept by the book: the only copy is the one the deal keeps.
    const NAME = 'Harvest II June.pdf';
    const bytes = statementOf(CLIENT_FUND, CLIENT, 'June 30, 2025', 4_500_000);
    const { document } = documentAddResult.parse(
      (
        await post(INSIDER, 'documents', {
          fileName: NAME,
          contentBase64: base64(bytes),
          filedAs: { opportunityId: deal?.id, docType: 'doc_type.capital_account_statement' },
        }).expect(201)
      ).body,
    );
    await approve(INSIDER, await take(INSIDER, NAME, bytes));
    const statement = async (who: string): Promise<BookRecord | undefined> =>
      (await bookAs(h, who).records('statement')).items.find(
        ({ source }) => source === `${NAME}, page 1`,
      );
    expect((await statement(INSIDER))?.document).toEqual({ id: document?.id, page: 1 });
    const outside = await statement('ops.one');
    expect(outside?.values.asOf).toBe('2025-06-30');
    expect(outside?.document).toBeUndefined();
  });

  it('is not kept as a document when no position stands behind that wall with it', async () => {
    const [sponsor] = await h.runtime.db.query<{ id: string }>(
      `select id from core.sponsor where name = 'Example Growth Partners'`,
    );
    await wall('Project Shoal', 'sponsor', [sponsor?.id ?? '']);
    const before = await countOf(h, 'doc.document');
    // A statement of one of its funds: the fund's position is behind no wall of its own.
    const staged = await take(
      INSIDER,
      'Growth IV Q3.pdf',
      statementOf(FUND_FOUR, PROGRAM, 'September 30, 2024', 1_010_000),
    );
    expect(staged.rows).toHaveLength(1);
    expect(staged.documentId).toBeUndefined();
    expect(await countOf(h, 'doc.document')).toBe(before);
  });

  it('answers the tracker for those who read it: nobody else is told that it came', async () => {
    await wall('Project Shingle', 'investment', [await idOf('SB-004')]);
    await waitForReports('2024-03-31');
    await take(INSIDER, 'Fern March.pdf', reportOf(FERN, 'March 31, 2024', '99.0'));
    await take(INSIDER, 'Fern September.pdf', reportOf(FERN, 'September 30, 2023', '97.0'));
    await waitForReports('2023-09-30');
    for (const [quarter, file] of [
      ['2024-03-31', 'Fern March.pdf'],
      ['2023-09-30', 'Fern September.pdf'],
    ] as const) {
      // Two of our vehicles hold the company, one of them behind the wall: its report answers both.
      expect(await tracked(quarter, INSIDER)).toMatchObject({ 'SB-003': file, 'SB-004': file });
      const outside = await tracked(quarter);
      expect(outside).toHaveProperty('SB-003', null);
      expect(outside).not.toHaveProperty('SB-004');
    }
  });
});
