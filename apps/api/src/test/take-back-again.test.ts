import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { bookFile, documentAddResult, problemDetails } from '@pb/contracts';
import type { BookChoices, BookFile, BookKind, BookSheetChoice, BookValues } from '@pb/contracts';
import { writePdf } from '@pb/pdf';
import { bookFileReader } from '../book/file-reader.js';
import type { BookFileReader } from '../book/reader.js';
import { looksLikePdf } from '../documents/receive.js';
import {
  CO_INVEST,
  FUND_FOUR,
  PROGRAM,
  bookAs,
  effectsOf,
  eventsOf,
  problemsOf,
  rowsReader,
  smallBook,
  takeAndApprove,
} from './book-kit.js';
import type { BookAs, GivenRow } from './book-kit.js';
import { startHarness } from './harness.js';
import type { Harness } from './harness.js';
import { differences, outcomeInList, takeBackAs, takeItBack, wholeBook } from './take-back-kit.js';
import type { TakeBackAs } from './take-back-kit.js';

/*
 * A record added by hand taken back from its own page, a file added a second time, and the paper a
 * figure was read from (decision 0041 D39, docs/18 section 28).
 */

let h: Harness;
let ops: BookAs;
let back: TakeBackAs;

/** Papers go through the reader the API runs with, and rows as they are given. */
const reader: BookFileReader = {
  read: (file) => (looksLikePdf(file.bytes) ? bookFileReader : rowsReader).read(file),
};

beforeAll(async () => {
  h = await startHarness({ emptyBook: true, bookReader: reader });
  ops = bookAs(h, 'ops.one');
  back = takeBackAs(h, 'ops.one');
  await takeAndApprove(ops, smallBook);
}, 120_000);
afterAll(async () => {
  await h.close();
});

const company = (name: string, values: BookValues = {}): GivenRow => ({
  kind: 'company',
  values: { company: name, ...values },
});
const post = (path: string, body: object) =>
  h
    .http()
    .post(`/api/v1/${path}`)
    .set('authorization', h.as('ops.one'))
    .set('idempotency-key', randomUUID())
    .send(body);

describe('a record added by hand', () => {
  const FORMS: readonly [BookKind, BookValues][] = [
    ['vehicle', { vehicle: 'Sample Beach Co-Invest IX', vehicleType: 'vehicle_type.co_invest' }],
    ['company', { company: 'Sample Alder Works', headOfficeCity: 'Oslo' }],
    ['client', { client: 'Sample Teachers Plan' }],
    [
      'holding',
      {
        investmentNumber: 'SB-801',
        company: 'Sample Elm Works',
        vehicle: CO_INVEST,
        sponsor: 'Sample Elm Partners',
        dealType: 'deal_type.co_invest_equity',
        entryDate: '2023-05-31',
        asOf: '2025-03-31',
        cost: '3000000.00',
        value: '3500000.00',
      },
    ],
    [
      'cash_flow',
      {
        investmentNumber: 'SB-001',
        vehicle: CO_INVEST,
        date: '2025-01-15',
        flowType: 'flow_type.distribution',
        amount: '250000.00',
      },
    ],
  ];

  it.each(FORMS)(
    'a %s is taken back from its own page, with all it brought',
    async (kind, values) => {
      const before = await wholeBook(h);
      const entered = await ops.enter({ kind, values });
      const id = entered.rows[0]?.recordId ?? '';
      // The page of the record knows the form it came from.
      const { items } = await back.origins(kind, id);
      expect(items).toEqual([
        expect.objectContaining({ fileId: entered.id, source: 'entry', added: true, rows: 1 }),
      ]);
      const shown = await back.show(entered.id);
      expect(shown).toMatchObject({ source: 'entry', stays: [], stops: null });
      expect(shown.leaves.length).toBeGreaterThan(0);
      await takeItBack(h, entered.id);
      expect(differences(before, await wholeBook(h))).toEqual([]);
      expect((await back.origins(kind, id)).items).toEqual([]);
      // The same form filled in again is a new record.
      const again = await ops.enter({ kind, values });
      expect(again.rows[0]?.effect).toBe('new');
      await takeItBack(h, again.id);
    },
  );

  it('stays while something rests on it, and says what', async () => {
    const vehicle = await ops.enter({
      kind: 'vehicle',
      values: { vehicle: 'Sample Beach Co-Invest X', vehicleType: 'vehicle_type.co_invest' },
    });
    const holding = await ops.enter({
      kind: 'holding',
      values: {
        investmentNumber: 'SB-802',
        company: 'Sample Yew Works',
        vehicle: 'Sample Beach Co-Invest X',
        sponsor: 'Sample Yew Partners',
        dealType: 'deal_type.co_invest_equity',
        asOf: '2025-03-31',
        cost: '3000000.00',
      },
    });
    const { leaves, stays, stops } = await back.show(vehicle.id);
    expect(leaves).toEqual([]);
    expect(stays).toEqual([
      expect.objectContaining({
        because: 'form',
        fileId: holding.id,
        rows: [{ called: 'vehicle', count: 1, titles: ['Sample Beach Co-Invest X'] }],
      }),
    ]);
    expect(stops).toMatch(/^Something rests on everything this file added\./);
    await takeItBack(h, holding.id);
    await takeItBack(h, vehicle.id);
  });

  it('a change made by hand goes back to what the record said', async () => {
    const [found] = (await ops.records('company', '?q=Cedar')).items;
    const before = await wholeBook(h);
    const changed = await ops.enter({
      kind: 'company',
      recordId: found?.id,
      values: { company: 'Trial Cedar Homes', headOfficeCity: 'Oslo' },
    });
    expect(
      (await back.origins('company', found?.id ?? '')).items.map(({ added }) => added),
    ).toEqual([false, true]);
    const shown = await back.show(changed.id);
    expect(shown.goesBack[0]).toMatchObject({
      title: 'Company: Trial Cedar Homes',
      changes: expect.arrayContaining([
        { label: 'Name', now: 'Trial Cedar Homes', before: 'Trial Cedar Holdings' },
      ]) as unknown[],
    });
    await takeItBack(h, changed.id);
    expect(differences(before, await wholeBook(h))).toEqual([]);
  });
});

describe('the same file added again', () => {
  const rows = (tag: string): GivenRow[] => [
    company(`Sample ${tag} North`),
    company(`Sample ${tag} South`),
    // Not written until somebody says what it is: a value without the day it is for.
    { kind: 'mark', values: { investmentNumber: 'SB-001', value: '1.00' } },
  ];
  const statuses = ({ rows: of }: BookFile): string[] => of.map(({ status }) => status);
  /** The same bytes read with another answer. */
  const otherwise = (answer: Partial<BookSheetChoice>): BookChoices => ({
    sheets: [{ sheet: 'Sheet 1', use: true, ...answer }],
  });

  it('while the first still waits takes its place, and what was approved stays', async () => {
    const first = await ops.take(rows('Alder'));
    const [north] = first.rows;
    await ops.command(first.id, { command: 'approve', rowIds: [north?.id ?? ''] });
    // Read again with another answer: the same bytes, and another file of the book.
    const second = await ops.take(rows('Alder'), otherwise({ fixed: { asOf: '2024-03-31' } }));
    expect(second.duplicate).toBe(false);
    expect(second.id).not.toBe(first.id);
    const aside = await ops.file(first.id);
    expect(statuses(aside)).toEqual(['promoted', 'rejected', 'rejected']);
    expect(aside.setAside).toMatchObject({ replacedBy: second.id });
    expect(aside.setAside?.by).toEqual(expect.any(String));
    expect(aside.rows[1]?.decided).toMatchObject({
      reason: 'The same file was added again, and that reading took its place.',
    });
    expect(effectsOf(second.rows)).toEqual(['unchanged', 'new', 'problem']);
    const said = (await eventsOf(h, first.id)).find(({ action }) => action === 'intake.set_aside');
    expect(said?.details).toEqual({ fileName: 'holdings.xlsx', replacedBy: second.id });
    // What was approved from the first is the first one's, and is taken back with it.
    await ops.command(second.id, { command: 'approve' });
    await takeItBack(h, second.id);
    await takeItBack(h, first.id);
    expect((await ops.records('company', '?q=Alder')).items).toEqual([]);
  });

  it('after every row of it was turned down is read as new', async () => {
    const first = await ops.take(rows('Birch'));
    await ops.command(first.id, { command: 'reject', reason: 'A test file' });
    const again = await ops.take(rows('Birch'));
    expect(again.duplicate).toBe(false);
    expect(again.id).not.toBe(first.id);
    expect((await ops.file(first.id)).setAside).toMatchObject({ replacedBy: again.id });
    expect(await outcomeInList(h, first.id)).toBe('set_aside');
    await ops.command(again.id, { command: 'reject', reason: 'A test file' });
  });

  it('while it is in the book is the file on record, and new again once that was taken back', async () => {
    const file = await takeAndApprove(ops, [company('Sample Rowan North')]);
    const same = await ops.take([company('Sample Rowan North')]);
    expect(same).toMatchObject({ duplicate: true, id: file.id });
    await takeItBack(h, file.id);
    const new_ = await ops.take([company('Sample Rowan North')]);
    expect(new_.duplicate).toBe(false);
    expect(effectsOf(new_.rows)).toEqual(['new']);
    expect((await ops.file(file.id)).setAside).toBeUndefined();
    await ops.command(new_.id, { command: 'reject', reason: 'A test file' });
  });

  it('is found again for as long as a part of it is in the book, and says so in the list', async () => {
    const given = [company('Sample Larch North'), company('Sample Larch South')];
    const file = await takeAndApprove(ops, given);
    const later = await takeAndApprove(ops, [
      company('Sample Larch South', { headOfficeCity: 'Bergen' }),
    ]);
    await takeItBack(h, file.id, { restOnly: true });
    expect(await outcomeInList(h, file.id)).toBe('partly_taken_back');
    // Read in thousands this time: what stayed would stand in the book beside itself.
    const thousands = otherwise({ scale: '1000' });
    expect((await ops.read(given, thousands)).fileId).toBe(file.id);
    await takeItBack(h, later.id);
    await back.ask(file.id);
    expect(await outcomeInList(h, file.id)).toBe('take_back_asked');
    await takeBackAs(h, 'head.one').approve(file.id);
    expect(await outcomeInList(h, file.id)).toBe('taken_back');
    expect((await ops.read(given, thousands)).fileId).toBeNull();
  });

  it('brings back what left while a part of it stayed, and takes no more than that with it again', async () => {
    const given = [company('Sample Juniper North'), company('Sample Juniper South')];
    const first = await takeAndApprove(ops, given);
    const later = await takeAndApprove(ops, [
      company('Sample Juniper South', { headOfficeCity: 'Bergen' }),
    ]);
    await takeItBack(h, first.id, { restOnly: true });
    const before = await wholeBook(h);
    const again = await ops.take(given);
    expect(again.duplicate).toBe(false);
    expect(effectsOf(again.rows)).toEqual(['new', 'unchanged']);
    await ops.command(again.id, { command: 'approve' });
    await takeItBack(h, again.id);
    expect(differences(before, await wholeBook(h))).toEqual([]);
    // What stayed is still of the first one, and leaves with it once nothing rests on it.
    await takeItBack(h, later.id);
    await takeItBack(h, first.id);
    expect((await ops.records('company', '?q=Juniper')).items).toEqual([]);
  });

  it('is found by the reading whose rows are in the book, once the one that took its place left', async () => {
    const first = await ops.take(rows('Aspen'));
    await ops.command(first.id, { command: 'approve', rowIds: [first.rows[0]?.id ?? ''] });
    const answered = otherwise({ fixed: { asOf: '2024-03-31' } });
    const second = await ops.take(rows('Aspen'), answered);
    await ops.command(second.id, { command: 'approve' });
    expect((await ops.read(rows('Aspen'))).fileId).toBe(second.id);
    await takeItBack(h, second.id);
    expect((await ops.read(rows('Aspen'))).fileId).toBe(first.id);
    await takeItBack(h, first.id);
    expect((await ops.read(rows('Aspen'))).fileId).toBeNull();
  });

  it('under another name says where the first one is', async () => {
    const given = [company('Sample Spruce North')];
    const first = await takeAndApprove(ops, given);
    const copy = await ops.take(given, otherwise({ scale: '1000' }), 'copy.xlsx');
    expect(copy.sameAs).toEqual([
      { id: first.id, fileName: 'holdings.xlsx', receivedAt: first.receivedAt },
    ]);
    expect((await ops.file(first.id)).sameAs?.map(({ fileName }) => fileName)).toEqual([
      'copy.xlsx',
    ]);
    await ops.command(copy.id, { command: 'reject', reason: 'A copy' });
    await takeItBack(h, first.id);
  });

  it('turns down what still waits of a file that is taken back', async () => {
    const file = await ops.take(rows('Willow'));
    await ops.command(file.id, { command: 'approve' });
    expect(statuses(await ops.file(file.id))).toEqual(['promoted', 'promoted', 'flagged']);
    await takeItBack(h, file.id);
    const page = await ops.file(file.id);
    expect(statuses(page)).toEqual(['promoted', 'promoted', 'rejected']);
    expect(page.rows[2]?.decided).toMatchObject({ reason: 'The file was taken back.' });
    // Nothing of it is written any more, whoever presses the button of a page opened before.
    const after = await wholeBook(h);
    await ops.command(file.id, { command: 'approve' });
    expect(differences(after, await wholeBook(h))).toEqual([]);
  });

  it('is not taken back while nothing of it is in the book', async () => {
    const file = await ops.take(rows('Hazel'));
    const { stops, digest } = await back.show(file.id);
    expect(stops).toBe('Nothing of this file is in the book yet. Turn its rows down instead.');
    const refused = await back
      .send(file.id, { command: 'ask', reason: 'A test file', digest: digest || 'none' })
      .expect(422);
    expect(problemDetails.parse(refused.body).detail).toBe(stops);
    await ops.command(file.id, { command: 'reject', reason: 'A test file' });
  });

  it('that said only what was on record holds on to it until it is taken back too', async () => {
    const given = [company('Sample Maple North')];
    const first = await takeAndApprove(ops, given);
    const same = await ops.take(given, otherwise({ scale: '1000' }), 'copy.xlsx');
    expect(effectsOf(same.rows)).toEqual(['unchanged']);
    await ops.command(same.id, { command: 'approve' });
    expect((await back.show(first.id)).stays).toEqual([
      expect.objectContaining({ because: 'file', fileId: same.id }),
    ]);
    const before = await wholeBook(h);
    expect(await back.show(same.id)).toMatchObject({
      leaves: [],
      goingBack: 0,
      stays: [],
      stops: null,
    });
    await takeItBack(h, same.id);
    expect(differences(before, await wholeBook(h))).toEqual([]);
    await takeItBack(h, first.id);
    expect((await ops.records('company', '?q=Maple')).items).toEqual([]);
  });
});

describe('a paper', () => {
  const lines = (fund: string, asOf: string): (readonly [string, string?])[] => [
    [fund],
    ['Capital Account Statement'],
    [`As of ${asOf}`],
    [`Investor: ${PROGRAM}`],
    ['Beginning balance', '$ 1,000,000'],
    ['Net gain', '75,000'],
    ['Ending balance', '$ 1,075,000'],
  ];
  const statement = (asOf: string): Uint8Array =>
    writePdf({
      pages: [
        {
          items: lines(FUND_FOUR, asOf).flatMap((columns, line) =>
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
        },
      ],
    });
  const contentBase64 = (bytes: Uint8Array): string => Buffer.from(bytes).toString('base64');
  const take = async (fileName: string, bytes: Uint8Array): Promise<BookFile> =>
    bookFile.parse(
      (await post('book/files', { fileName, contentBase64: contentBase64(bytes) }).expect(201))
        .body,
    );

  it('leaves the documents with the statement read from it, and is kept again when it comes back', async () => {
    const before = await wholeBook(h);
    const bytes = statement('March 31, 2025');
    const file = await take('Q1 statement.pdf', bytes);
    expect(problemsOf(file.rows)).toEqual([]);
    await ops.command(file.id, { command: 'approve' });
    const shown = await back.show(file.id);
    expect(shown.leaves.map(({ called }) => called)).toEqual(
      expect.arrayContaining(['statement', 'document']),
    );
    await takeItBack(h, file.id);
    expect(differences(before, await wholeBook(h))).toEqual([]);
    const again = await take('Q1 statement.pdf', bytes);
    expect(again.duplicate).toBe(false);
    expect(again.documentId).not.toBe(file.documentId);
    await ops.command(again.id, { command: 'approve' });
    await takeItBack(h, again.id);
    expect(differences(before, await wholeBook(h))).toEqual([]);
  });

  it('takes along what was noted about its data and nobody has settled', async () => {
    const before = await wholeBook(h);
    const file = await take('Q3 statement.pdf', statement('September 30, 2025'));
    expect(problemsOf(file.rows)).toEqual([]);
    await ops.command(file.id, { command: 'approve' });
    await h.runtime.db.query(
      `insert into ops.data_exception (source, entity, entity_id, rule_id, severity)
       values ('test', 'doc.document', $1, 'unreadable', 'exception_severity.medium')`,
      [file.documentId],
    );
    await takeItBack(h, file.id);
    expect(differences(before, await wholeBook(h))).toEqual([]);
  });

  it('that was among the documents before stays there, and is filed as it was', async () => {
    const bytes = statement('June 30, 2024');
    const added = documentAddResult.parse(
      (
        await post('documents', {
          fileName: 'From the archive.pdf',
          contentBase64: contentBase64(bytes),
          filedAs: { docType: 'doc_type.other' },
        }).expect(201)
      ).body,
    );
    const before = await wholeBook(h);
    const file = await take('From the archive.pdf', bytes);
    expect(problemsOf(file.rows)).toEqual([]);
    await ops.command(file.id, { command: 'approve' });
    expect(added.alreadyHere).toBe(false);
    await takeItBack(h, file.id);
    expect(differences(before, await wholeBook(h))).toEqual([]);
  });
});
