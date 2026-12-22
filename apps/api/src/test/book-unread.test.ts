import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { bookFile, bookReading, documentAddResult, problemDetails } from '@pb/contracts';
import type {
  BookReading,
  DocumentAddResult,
  DocumentFacts,
  OpportunityDetail,
} from '@pb/contracts';
import { writePdf } from '@pb/pdf';
import { CAST, dealKit } from './deal-kit.js';
import type { NewDeal } from './deal-kit.js';
import { startHarness } from './harness.js';
import type { Harness } from './harness.js';
import { MACRO_WORD_MAIN, deckFile, wordFile } from './office-files.js';

/*
 * Files without a figure on "Add files" (decision 0041, D24): a memo, a letter, an agreement, a
 * deck, a scan. None is lost: each comes back with what it can be kept as, told by its first page
 * and its name, and is a document once the person says so.
 */

const MEMO = 'doc_type.investment_memo';
const LETTER = 'doc_type.quarterly_letter';
const DECK = 'doc_type.management_presentation';

const base64 = (bytes: Uint8Array): string => Buffer.from(bytes).toString('base64');
/** A paper with these lines on its one page, from the top; none is a scan. */
const paper = (...lines: string[]): Uint8Array =>
  writePdf({
    pages: [
      {
        items: lines.map((text, line) => ({
          kind: 'text' as const,
          text,
          x: 72,
          y: 720 - line * 18,
          size: 10,
          font: 'Helvetica' as const,
        })),
      },
    ],
  });

describe('files without a figure (decision 0041, D24)', () => {
  let h: Harness;
  let open: OpportunityDetail;
  let walled: OpportunityDetail;

  const aDeal = (label: string): NewDeal => {
    const fund = h.dataset.sponsorFunds.find((f) => f.strategy !== 'strategy.credit')!;
    return {
      name: `Project ${label}`,
      companyName: `${label} Holdings Co`,
      sponsorId: fund.sponsorId,
      sponsorFundId: fund.id,
      dealType: 'deal_type.co_invest_equity',
      sector: 'sector.software',
    };
  };

  beforeAll(async () => {
    h = await startHarness();
    open = await dealKit(h).create(aDeal('Causeway'));
    walled = await dealKit(h, { ...CAST, team: 'deal.three' }).create(aDeal('Floodgate'));
    await h.runtime.db.query(
      "insert into core.walled_record (wall_id, entity, entity_id) values ($1, 'opportunity', $2)",
      [h.dataset.walls[0]!.id, walled.id],
    );
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });
  afterAll(async () => {
    await h.close();
  });

  const post = (who: string, path: string, body: object) =>
    h
      .http()
      .post(`/api/v1/${path}`)
      .set('authorization', h.as(who))
      .set('idempotency-key', randomUUID())
      .send(body);
  const upload = (fileName: string, bytes: Uint8Array) => ({
    fileName,
    contentBase64: base64(bytes),
  });
  const read = async (who: string, fileName: string, bytes: Uint8Array): Promise<BookReading> =>
    bookReading.parse((await post(who, 'book/readings', upload(fileName, bytes)).expect(200)).body);
  const keep = async (
    who: string,
    fileName: string,
    bytes: Uint8Array,
    filedAs?: DocumentFacts,
  ): Promise<DocumentAddResult> =>
    documentAddResult.parse(
      (await post(who, 'documents', { ...upload(fileName, bytes), filedAs }).expect(201)).body,
    );
  const counted = async (): Promise<unknown> =>
    (
      await h.runtime.db.query(
        `select (select count(*)::int from doc.document) as documents,
                (select count(*)::int from stg.intake_file) as files,
                (select count(*)::int from audit.event) as events`,
      )
    )[0];

  it('offers a Word memo as what its first page says, for the deal its name says', async () => {
    const before = await counted();
    const reading = await read(
      'deal.one',
      'Project Causeway - IC paper.docx',
      wordFile(['Investment memorandum', 'For the committee', 'Revenue of 120.5 million']),
    );
    expect(reading).toMatchObject({
      rows: [],
      sheets: [],
      findings: [{ code: 'not_read', severity: 'error' }],
      keepAs: {
        docType: MEMO,
        sure: true,
        periodEnd: null,
        about: { kind: 'deal', id: open.id, name: 'Project Causeway' },
        document: null,
      },
    });
    // Reading writes nothing, not even that it was read.
    expect(await counted()).toEqual(before);
  });

  it('says when only its name says what it is, and asks when nothing does', async () => {
    const scan = paper();
    expect(
      (await read('deal.one', 'management_presentation Q2.pptx', deckFile([{}]))).keepAs,
    ).toEqual({ docType: DECK, sure: false, periodEnd: null, about: null, document: null });
    const unsaid = await read('deal.one', 'Scan 0012.pdf', scan);
    expect(unsaid.keepAs).toEqual({
      docType: null,
      sure: false,
      periodEnd: null,
      about: null,
      document: null,
    });
    expect(unsaid.rows).toEqual([]);
  });

  it('finds the fund and the period of a letter', async () => {
    const fund = h.dataset.sponsorFunds[0]!;
    const { keepAs } = await read(
      'ops.one',
      'Q2.pdf',
      paper(fund.name, 'Letter to limited partners', 'For the quarter ended June 30, 2026'),
    );
    expect(keepAs).toEqual({
      docType: LETTER,
      sure: true,
      periodEnd: '2026-06-30',
      about: { kind: 'fund', id: fund.id, name: fund.name },
      document: null,
    });
  });

  it('is offered for a file the hub keeps and for no other', async () => {
    const words = new TextEncoder().encode('Notes of the week\nnothing with a figure\n');
    expect((await read('deal.one', 'Notes.csv', words)).keepAs).toMatchObject({ docType: null });
    expect((await read('deal.one', 'Notes.txt', words)).keepAs).toBeUndefined();
    // One with macros is refused in the words of the hub, before anybody is offered it.
    for (const [path, status] of [
      ['book/readings', 422],
      ['documents', 400],
    ] as const) {
      const macros = upload('Memo.docx', wordFile(['A memo'], { type: MACRO_WORD_MAIN }));
      const refused = await post('deal.one', path, macros).expect(status);
      expect(JSON.stringify(problemDetails.parse(refused.body)), path).toContain(
        'a file with macros is not kept',
      );
    }
  });

  it('is kept and never taken in, since it has no row to approve', async () => {
    const memo = upload('Memo.docx', wordFile(['Investment memo', 'Taken in']));
    const refused = await post('ops.one', 'book/files', memo).expect(422);
    expect(problemDetails.parse(refused.body).detail).toMatch(/^Figures are not read from a Word/);
    // A workbook without a row is taken in as before, with what is wrong with it.
    const empty = upload('Empty.csv', new TextEncoder().encode('Nothing\nhere\n'));
    expect(
      bookFile.parse((await post('ops.one', 'book/files', empty).expect(201)).body).rows,
    ).toEqual([]);
  });

  it('says that the same content is kept already, to those who can open it', async () => {
    const bytes = wordFile(['Investment memo', 'Project Causeway, kept once']);
    const { document } = await keep('deal.one', 'Causeway memo.docx', bytes, {
      docType: MEMO,
      opportunityId: open.id,
    });
    expect((await read('ops.one', 'Copy of it.docx', bytes)).keepAs).toMatchObject({
      about: { kind: 'deal', id: open.id },
      document: { id: document!.id, title: 'Causeway memo' },
    });
  });

  it('says nothing of a deal behind a wall to somebody outside it', async () => {
    const bytes = wordFile(['Investment memo', 'Project Floodgate', 'Floodgate Holdings Co']);
    const { document } = await keep('deal.three', 'Floodgate memo.docx', bytes, {
      docType: MEMO,
      opportunityId: walled.id,
    });
    const name = 'Project Floodgate memo.docx';
    expect((await read('deal.three', name, bytes)).keepAs).toMatchObject({
      about: { kind: 'deal', id: walled.id, name: 'Project Floodgate' },
      document: { id: document!.id },
    });
    const outside = await read('deal.one', name, bytes);
    expect(outside.keepAs).toEqual({
      docType: MEMO,
      sure: true,
      periodEnd: null,
      about: null,
      document: null,
    });
    // Nor is a position behind the wall named to them.
    const position = h.dataset.scenarios.walled_deal![0];
    const { portfolioCompanyId } = h.dataset.investments.find((i) => i.id === position)!;
    const company = h.dataset.portfolioCompanies.find((c) => c.id === portfolioCompanyId)!;
    const lease = paper(company.name, 'A lease');
    expect((await read('deal.one', 'Lease.pdf', lease)).keepAs?.about).toBeNull();
    expect((await read('deal.three', 'Lease.pdf', lease)).keepAs?.about).toMatchObject({
      kind: 'position',
    });
  });

  it('asks the model once about a file that is read again, and not at all when it is off', async () => {
    const asked = vi.spyOn(h.runtime.adapters.ai, 'complete');
    const bytes = paper('Side letter', 'Asked about once');
    const first = await read('deal.one', 'Agreement.pdf', bytes);
    expect(first.keepAs).toMatchObject({ docType: 'doc_type.side_letter', sure: true });
    expect(await read('deal.one', 'Agreement.pdf', bytes)).toEqual(first);
    expect(asked).toHaveBeenCalledTimes(1);
    const turn = async (enabled: boolean): Promise<void> => {
      await h
        .http()
        .patch('/api/v1/flags/ai.classifier')
        .set('authorization', h.as('platform_admin'))
        .send({ enabled, reason: 'test' })
        .expect(200);
    };
    await turn(false);
    try {
      const { keepAs } = await read('deal.one', 'Other.pdf', bytes);
      expect(keepAs).toMatchObject({ docType: null, sure: false });
      expect(asked).toHaveBeenCalledTimes(1);
    } finally {
      await turn(true);
    }
  });

  it('is read for its type when it is added by hand, a Word file and a deck by their first words', async () => {
    const memo = await keep(
      'deal.one',
      'What came by mail.docx',
      wordFile(['Investment memo', 'Harbour cranes and nothing else']),
    );
    expect(memo.document).toMatchObject({
      reviewStatus: 'Classified',
      docType: MEMO,
      pageCount: null,
    });
    const deck = await keep(
      'deal.one',
      'What came by mail.pptx',
      deckFile([{ title: 'A deck', lines: ['Lighthouse keepers of the year'] }]),
    );
    expect(deck.document).toMatchObject({ reviewStatus: 'NeedsReview', docType: null });
    // Both are found by words on their first page.
    for (const [words, id] of [
      ['harbour cranes', memo.document!.id],
      ['lighthouse keepers', deck.document!.id],
    ] as const) {
      const found = await h
        .http()
        .get(`/api/v1/documents?q=${encodeURIComponent(words)}`)
        .set('authorization', h.as('viewer.one'))
        .expect(200);
      expect((found.body as { items: { id: string }[] }).items.map((d) => d.id)).toEqual([id]);
    }
  });

  it('takes thirty files, twelve of them without a figure: eighteen are rows and twelve are offered', async () => {
    const flows = (n: number): Uint8Array =>
      new TextEncoder().encode(
        `Company,Vehicle,Date,Type,Amount\nTrial Pier ${n},Sample Beach Co-Invest I,2026-06-${String(n + 1).padStart(2, '0')},Capital call,1000\n`,
      );
    const files: [string, Uint8Array][] = [
      ...Array.from({ length: 18 }, (_, n): [string, Uint8Array] => [`Flows ${n}.csv`, flows(n)]),
      ...Array.from({ length: 4 }, (_, n): [string, Uint8Array] => [
        `Memo ${n}.docx`,
        wordFile(['Investment memo', `Number ${n}`]),
      ]),
      ...Array.from({ length: 3 }, (_, n): [string, Uint8Array] => [
        `Deck ${n}.pptx`,
        deckFile([{ title: 'Management presentation', lines: [`Number ${n}`] }]),
      ]),
      ...Array.from({ length: 3 }, (_, n): [string, Uint8Array] => [
        `Agreement ${n}.pdf`,
        paper('Limited partnership agreement', `Number ${n}`),
      ]),
      ['Scan 1.pdf', paper()],
      ['Scan 2.pdf', writePdf({ pages: [{ items: [] }, { items: [] }] })],
    ];
    expect(files).toHaveLength(30);
    const offered: string[] = [];
    for (const [name, bytes] of files) {
      const reading = await read('ops.one', name, bytes);
      expect(reading.rows.length > 0, name).toBe(reading.keepAs === undefined);
      if (reading.keepAs === undefined) continue;
      offered.push(name);
      const facts: DocumentFacts = { docType: reading.keepAs.docType ?? 'doc_type.other' };
      const { document, alreadyHere } = await keep('ops.one', name, bytes, facts);
      expect(document, name).toMatchObject({ reviewStatus: 'Classified', docType: facts.docType });
      expect(alreadyHere).toBe(false);
    }
    expect(offered).toHaveLength(12);
  });
});
