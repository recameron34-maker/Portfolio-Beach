import { describe, expect, it } from 'vitest';
import {
  BOOK_KINDS,
  bookFile,
  bookPages,
  bookReading,
  bookRecordList,
  intakeFile,
  problemDetails,
} from '@pb/contracts';
import type { BookChoices, BookFile, BookPages, BookReading } from '@pb/contracts';
import { STAND_IN_FILES, standInBook } from './test-api.js';
import type { StandInBook } from './test-api.js';

/* The stand-in is only worth walking through while its answers are ones the API could give. */

const read = (book: StandInBook, fileName: string, choices?: BookChoices): BookReading => {
  const answer = book.answer('POST', '/api/v1/book/readings', {
    fileName,
    contentBase64: 'AAAA',
    ...(choices === undefined ? {} : { choices }),
  });
  return bookReading.parse(answer?.body);
};
const stage = (book: StandInBook, fileName: string, choices?: BookChoices): BookFile =>
  bookFile.parse(
    book.answer('POST', '/api/v1/book/files', {
      fileName,
      contentBase64: 'AAAA',
      ...(choices === undefined ? {} : { choices }),
    })?.body,
  );

describe('the stand-in for the book', () => {
  it('reads the holdings schedule as 38 new, 3 changed and 1 with a name to settle', () => {
    const reading = read(standInBook(), STAND_IN_FILES.holdings);
    expect(reading.counts).toEqual({ new: 38, changed: 3, unchanged: 0, problem: 1 });
    const near = reading.rows.flatMap((row) => row.links.filter((link) => link.state === 'near'));
    expect(near.map((link) => [link.name, link.candidates.map((c) => c.name)])).toEqual([
      ['Example Growth Prtnrs III', ['Example Growth Partners III']],
    ]);
    expect(reading.opens.map((open) => open.party)).toContain('vehicle');
    expect(reading.sheets[0]?.totals[0]?.agrees).toBe(true);
  });

  it('settles a name when it is said, and reads the sheet as the person says', () => {
    const book = standInBook();
    const fund = book.records('fund').find((one) => one.title === 'Example Growth Partners III');
    const settled = read(book, STAND_IN_FILES.holdings, {
      names: [{ party: 'fund', name: 'Example Growth Prtnrs III', recordId: fund?.id ?? null }],
      sheets: [{ sheet: 'Holdings', use: true, leaveOut: [5], columns: { I: null } }],
    });
    expect(settled.counts).toEqual({ new: 39, changed: 2, unchanged: 0, problem: 0 });
    expect(settled.sheets[0]?.skipped).toContainEqual(
      expect.objectContaining({ row: 5, reason: 'You left it out.' }),
    );
    expect(settled.rows.every((row) => row.values.distributions === null)).toBe(true);
  });

  it('reads a paper by its figures, each with the words it was read from', () => {
    const reading = read(standInBook(), STAND_IN_FILES.statement);
    expect(reading.counts).toEqual({ new: 1, changed: 0, unchanged: 0, problem: 0 });
    const [sheet] = reading.sheets;
    expect(sheet).toMatchObject({ name: 'statement-q2', kind: 'statement', headerRow: null });
    expect(sheet?.columns[6]).toEqual({
      letter: 'G',
      heading: 'Ending capital balance',
      field: 'value',
      scale: '1',
      samples: ['Ending capital account balance $20,050,000'],
      page: 1,
      place: { left: 485, right: 540, up: 612, size: 10 },
    });
    expect(reading.rows[0]).toMatchObject({
      row: 1,
      values: { value: '20050000', paidIn: '19500000', currency: 'USD', periodStart: null },
    });
  });

  it('draws the pages of a paper, and reads what a person points at there', () => {
    const book = standInBook();
    const draw = (fileName: string, from = 1): BookPages =>
      bookPages.parse(
        book.answer('POST', '/api/v1/book/pages', { fileName, contentBase64: 'AAAA', from })?.body,
      );
    const { pageCount, pages } = draw(STAND_IN_FILES.statement);
    expect([pageCount, pages.length, pages[0]?.state]).toEqual([2, 2, 'read']);
    const balance = pages[0]?.pieces.find((piece) => piece.text === '$20,050,000');
    expect(balance).toMatchObject({ kind: 'amount', left: 485, right: 540, up: 612 });
    // A scan is one page with nothing on it, and a workbook has no pages.
    expect(draw(STAND_IN_FILES.scan).pages).toMatchObject([{ state: 'picture', pieces: [] }]);
    expect(
      book.answer('POST', '/api/v1/book/pages', {
        fileName: STAND_IN_FILES.holdings,
        contentBase64: 'AAAA',
        from: 1,
      })?.status,
    ).toBe(422);
    const { left = 0, up = 0, text = '' } = balance ?? {};
    const reading = read(book, STAND_IN_FILES.statement, {
      sheets: [
        {
          sheet: 'statement-q2',
          use: true,
          pointed: [
            { field: 'opening', page: 1, pieces: [{ left, up, words: text }] },
            { field: 'value', page: 1, typed: '20050001' },
          ],
        },
      ],
    });
    expect(reading.rows[0]).toMatchObject({
      values: { opening: '20050000', value: '20050001' },
      cells: {
        opening: { page: 1, words: '$20,050,000', pointed: true, place: { left: 485, up: 612 } },
        value: { page: 1, words: null, pointed: true },
      },
    });
    // What was read for the two before is left out and stays to be seen.
    const columns = reading.sheets[0]?.columns ?? [];
    expect(columns.filter(({ field }) => field === 'value')).toHaveLength(1);
    expect(columns.find(({ letter }) => letter === 'G')?.field).toBeNull();
  });

  it('asks a person about a paper that contradicts itself, and what one is that does not say', () => {
    const book = standInBook();
    const sheet = 'statement-to-check';
    const asked = read(book, STAND_IN_FILES.doubtful);
    expect(asked.sheets[0]?.needs.map((need) => need.field)).toEqual(['asPrinted']);
    const said = (asPrinted: string): BookReading =>
      read(book, STAND_IN_FILES.doubtful, {
        sheets: [{ sheet, use: true, fixed: { asPrinted, vehicle: 'Example Shore Income Fund' } }],
      });
    expect(said('yes').rows[0]?.values.value).toBe('1190000');
    expect(said('no').rows[0]?.values.value).toBeNull();
    // A statement is of a commitment, which has to be on record first.
    expect(said('yes').rows[0]?.findings.map((finding) => finding.code)).toEqual([
      'as_printed',
      'no_commitment',
    ]);
    const letter = read(book, STAND_IN_FILES.letter);
    expect(letter.rows).toEqual([]);
    expect(letter.sheets[0]?.findings[0]?.code).toBe('not_recognized');
    const chosen = read(book, STAND_IN_FILES.letter, {
      sheets: [{ sheet: 'letter', use: true, kind: 'statement' }],
    });
    expect(chosen.sheets[0]?.needs.map((need) => need.label)).toEqual([
      'Sponsor fund',
      'Period end',
      'Closing balance',
    ]);
    expect(read(book, STAND_IN_FILES.report).rows.map((row) => row.values.company)).toHaveLength(4);
  });

  it('asks the tracker for a date and a currency, and shows a total that disagrees', () => {
    const book = standInBook();
    const first = read(book, STAND_IN_FILES.tracker);
    const commitments = first.sheets.find((sheet) => sheet.name === 'Commitments');
    expect(commitments?.needs.map((need) => need.field)).toEqual(['asOf', 'currency']);
    expect(commitments?.totals.map((total) => total.agrees)).toEqual([false]);
    expect(first.sheets.filter((sheet) => !sheet.use).map((sheet) => sheet.name)).toEqual([
      'Read me',
      'People',
      'Chart',
    ]);
    const told = read(book, STAND_IN_FILES.tracker, {
      sheets: [
        { sheet: 'Commitments', use: true, fixed: { asOf: '2026-09-30', currency: 'USD' } },
        { sheet: 'People', use: true, kind: 'contact' },
      ],
    });
    expect(told.sheets.flatMap((sheet) => sheet.needs)).toEqual([]);
    expect(told.sheets.find((sheet) => sheet.name === 'People')).toMatchObject({
      rowCount: 3,
      kind: 'contact',
    });
    // The amounts of the second sheet are in thousands.
    expect(told.rows.find((row) => row.sheet === 'Cash flows 2026')?.values.contribution).toBe(
      '850000',
    );
  });

  it('asks about the totals of holdings, and makes the payments a yes gives', () => {
    const book = standInBook();
    const say = (
      fixed: Record<string, string>,
      except?: Record<string, number[]>,
    ): BookChoices => ({
      sheets: [
        { sheet: 'Holdings', use: true, fixed, ...(except === undefined ? {} : { except }) },
      ],
    });
    const asks = ({ sheets }: BookReading): unknown[] =>
      sheets.flatMap(({ needs }) => needs.map(({ field, rows }) => [field, rows?.length]));
    expect(asks(read(book, STAND_IN_FILES.once))).toEqual([['noneReceived', 7]]);
    const none = read(book, STAND_IN_FILES.once, say({ noneReceived: 'yes' }));
    expect(asks(none)).toEqual([['paidOnce', 7]]);
    expect(none.rows.every((row) => row.values.distributions === '0')).toBe(true);
    const file = stage(
      book,
      STAND_IN_FILES.once,
      say({ noneReceived: 'yes', paidOnce: 'yes' }, { paidOnce: [5] }),
    );
    expect(file.sheets[0]).toMatchObject({ needs: [], rowCount: 7 });
    // Seven holdings, then a payment for each but the one the answer was taken back for.
    expect(file.rows.map(({ kind, row }) => `${kind} ${row}`)).toEqual([
      ...[4, 5, 6, 7, 8, 9, 10].map((row) => `holding ${row}`),
      ...[4, 6, 7, 8, 9, 10].map((row) => `cash_flow ${row}`),
    ]);
    expect(file.rows[7]).toMatchObject({
      title: 'Sample Atrium Bakery in Sample Beach Co-Invest I, Jan 15, 2021',
      values: { date: '2021-01-15', amount: '4000000', flowType: 'flow_type.contribution' },
      findings: [{ code: 'from_answer', severity: 'note' }],
    });
  });

  it('reads two hundred cash flows, twelve on record and two it cannot read', () => {
    const reading = read(standInBook(), STAND_IN_FILES.flows);
    expect(reading.rows).toHaveLength(200);
    expect(reading.counts).toEqual({ new: 186, changed: 0, unchanged: 12, problem: 2 });
    expect(reading.rows.flatMap((row) => row.findings.map((finding) => finding.cell))).toEqual([
      'A59',
      'E142',
    ]);
  });

  it('knows a file it has taken in, and refuses one it cannot open', () => {
    const book = standInBook();
    expect(read(book, STAND_IN_FILES.takenIn).fileId).not.toBeNull();
    expect(read(book, STAND_IN_FILES.takenIn).counts.unchanged).toBe(3);
    expect(read(book, STAND_IN_FILES.holdings).fileId).toBeNull();
    const refused = book.answer('POST', '/api/v1/book/readings', {
      fileName: STAND_IN_FILES.damaged,
      contentBase64: 'AAAA',
    });
    expect(refused?.status).toBe(422);
    expect(problemDetails.parse(refused?.body).detail).toContain('damaged');
  });

  it('takes a file in once, adds the rows that are named and keeps them on record', () => {
    const book = standInBook();
    const file = stage(book, STAND_IN_FILES.holdings);
    expect(file.rows.filter((row) => row.status === 'flagged')).toHaveLength(1);
    expect(stage(book, STAND_IN_FILES.holdings)).toMatchObject({ id: file.id, duplicate: true });
    const rowIds = file.rows.filter((row) => row.status === 'validated').map((row) => row.id ?? '');
    const done = bookFile.parse(
      book.answer('POST', `/api/v1/book/files/${file.id}/commands`, { command: 'approve', rowIds })
        ?.body,
    );
    expect(done.rows.filter((row) => row.status === 'promoted')).toHaveLength(41);
    expect(book.records('holding')).toHaveLength(41);
    expect(book.records('company').length).toBeGreaterThan(38);
    // Read again, the same schedule changes nothing.
    expect(read(book, STAND_IN_FILES.holdings).counts).toMatchObject({ unchanged: 41, new: 0 });
  });

  it('leaves a locked value to an approver with a reason', () => {
    let roles = ['operations'];
    const book = standInBook({ roles: () => roles });
    const file = stage(book, STAND_IN_FILES.values);
    const approve = (reason?: string, rowIds?: string[]): number | undefined =>
      book.answer('POST', `/api/v1/book/files/${file.id}/commands`, {
        command: 'approve',
        ...(reason === undefined ? {} : { reason }),
        ...(rowIds === undefined ? {} : { rowIds }),
      })?.status;
    expect(
      file.rows.filter((row) => row.findings.some((f) => f.code === 'value_locked')),
    ).toHaveLength(1);
    const lockedId = file.rows.find((row) => row.effect === 'changed')?.id ?? '';
    const waits = (): number => {
      const now = book.answer('GET', `/api/v1/book/files/${file.id}`)?.body;
      return bookFile.parse(now).rows.filter((row) => row.status === 'validated').length;
    };
    // Everything that waits for this person is added; naming the locked row is refused.
    expect(approve(undefined, [lockedId])).toBe(403);
    expect(approve()).toBe(200);
    expect(waits()).toBe(1);
    roles = ['approver'];
    expect(approve()).toBe(422);
    expect(approve('The manager restated June')).toBe(200);
    expect(waits()).toBe(0);
  });

  it('keeps what totals should be, and adds rows while one differs only with a reason', () => {
    const book = standInBook();
    const paidIn = { sheet: 'Holdings', measure: 'rows', given: '42' };
    const upload = {
      fileName: STAND_IN_FILES.holdings,
      contentBase64: 'AAAA',
      expected: [paidIn],
    };
    const file = bookFile.parse(book.answer('POST', '/api/v1/book/files', upload)?.body);
    expect(file.expected).toMatchObject([{ ...paidIn, by: 'Operations One', reason: null }]);
    const total = (given: string | null) =>
      book.answer('POST', `/api/v1/book/files/${file.id}/totals`, {
        totals: [{ ...paidIn, given }],
      });
    expect(total('some')?.status).toBe(400);
    expect(bookFile.parse(total('41')?.body).expected).toMatchObject([{ given: '41' }]);
    total('42');
    const approve = (reason?: string) =>
      book.answer('POST', `/api/v1/book/files/${file.id}/commands`, {
        command: 'approve',
        ...(reason === undefined ? {} : { reason }),
      });
    // One row has a name to settle, so 41 go into the book.
    expect(approve()?.status).toBe(422);
    expect(bookFile.parse(approve('One is settled later')?.body).expected).toMatchObject([
      { given: '42', reason: { text: 'One is settled later', inBook: '41' } },
    ]);
    expect(approve()?.status).toBe(200);
    expect(bookFile.parse(total(null)?.body).expected).toEqual([]);
  });

  it('answers a form as a file of one row, and says what is missing by field', () => {
    const book = standInBook();
    const refused = book.answer('POST', '/api/v1/book/entries', { kind: 'holding', values: {} });
    expect(refused?.status).toBe(400);
    expect(problemDetails.parse(refused?.body)).toMatchObject({
      detail: 'Some of what was entered needs another look.',
      errors: [
        { path: 'values.company', message: 'Company is missing.' },
        { path: 'values.vehicle' },
        { path: 'values.asOf' },
        { path: 'values', message: expect.stringMatching(/^Give one of these: cost, /) },
      ],
    });
    const made = bookFile.parse(
      book.answer('POST', '/api/v1/book/entries', {
        kind: 'client',
        values: { client: 'Trial Insurance Pool' },
      })?.body,
    );
    expect(made).toMatchObject({ source: 'entry', fileName: 'Client form', sheets: [] });
    expect(made.rows[0]?.status).toBe('promoted');
    expect(book.records('client').map((one) => one.title)).toContain('Trial Insurance Pool');
  });

  it('changes only what a form sends, and asks about a name close to one on record', () => {
    const book = standInBook();
    const entry = (body: object) => book.answer('POST', '/api/v1/book/entries', body);
    const fund = book.records('fund')[0];
    if (fund === undefined) throw new Error('a fund is on record');
    expect(entry({ kind: 'fund', recordId: fund.id, values: { vintage: '2022' } })?.status).toBe(
      201,
    );
    expect(book.records('fund').find((one) => one.id === fund.id)).toMatchObject({
      title: fund.title,
      values: { ...fund.values, vintage: '2022' },
      source: 'Entered in the Sponsor fund form',
    });
    const near = {
      kind: 'fund',
      values: { fund: 'Trial Opportunity Fund', sponsor: 'Example Growth Partnrs' },
    };
    const asked = problemDetails.parse(entry(near)?.body);
    expect(asked.errors).toEqual([
      {
        path: 'values.sponsor',
        message:
          '"Example Growth Partnrs" is close to Example Growth Partners. Say whether it is the same sponsor or a new one.',
      },
    ]);
    const names = [{ party: 'sponsor', name: 'Example Growth Partnrs', recordId: null }];
    expect(entry({ ...near, names })?.status).toBe(201);
  });

  it('lists every kind page by page and by name, and the files taken in', () => {
    const book = standInBook();
    for (const kind of BOOK_KINDS)
      bookRecordList.parse(book.answer('GET', `/api/v1/book/records/${kind}`)?.body);
    const first = bookRecordList.parse(
      book.answer('GET', '/api/v1/book/records/cash_flow?limit=5')?.body,
    );
    expect([first.items.length, first.nextCursor]).toEqual([5, '5']);
    const found = bookRecordList.parse(
      book.answer('GET', '/api/v1/book/records/vehicle?q=primary')?.body,
    );
    expect(found.items.map((one) => one.title)).toEqual(['Trial Primary Program 2021']);
    const listed = book.answer('GET', '/api/v1/intake/files?limit=200&source=book')?.body as {
      items: { source: string }[];
    };
    expect(listed.items.map((file) => file.source)).toEqual(['book']);
    // As the contract has it but for the source, which it does not list yet.
    intakeFile.omit({ source: true }).parse(listed.items[0]);
  });

  it('holds two thousand rows, and nothing at all on the first day', () => {
    const empty = standInBook({ empty: true });
    expect(BOOK_KINDS.every((kind) => empty.records(kind).length === 0)).toBe(true);
    expect(read(empty, STAND_IN_FILES.large).rows).toHaveLength(2_000);
    expect(read(empty, STAND_IN_FILES.charts).rows).toEqual([]);
    expect(empty.answer('GET', '/api/v1/portfolio')).toBeNull();
  });
});
