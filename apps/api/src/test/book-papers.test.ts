import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  bookFile,
  bookReading,
  documentAddResult,
  documentDetail,
  documentPage,
} from '@pb/contracts';
import type { BookChoices, BookFile, DocumentDetail } from '@pb/contracts';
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
  });

  it('counts as the quarterly report the tracker waits for', async () => {
    const investment = await idOf('SB-001');
    await h.runtime.db.query(
      `insert into doc.expected_document (investment_id, period_end, doc_type, due_date)
       values ($1, '2025-03-31', 'doc_type.quarterly_financials', '2025-05-15')`,
      [investment],
    );
    const staged = await take('ops.one', 'Cedar Q1.pdf', reportOf(CEDAR, 'March 31, 2025', '90.0'));
    const [expected] = await h.runtime.db.query<Record<string, unknown>>(
      'select received_document_id from doc.expected_document where investment_id = $1',
      [investment],
    );
    expect(expected).toEqual({ received_document_id: staged.documentId });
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

describe('a paper about something behind a wall', () => {
  const wall = async (
    name: string,
    entity: 'investment' | 'sponsor',
    records: readonly string[],
  ): Promise<void> => {
    const id = randomUUID();
    const query = (sql: string, params: unknown[]) => h.runtime.db.query(sql, params);
    await query('insert into core.wall (id, name) values ($1, $2)', [id, name]);
    await query('insert into core.wall_member (wall_id, user_id) values ($1, $2)', [
      id,
      INSIDER_ID,
    ]);
    for (const record of records)
      await query(
        'insert into core.walled_record (wall_id, entity, entity_id) values ($1, $2, $3)',
        [id, entity, record],
      );
  };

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
});
