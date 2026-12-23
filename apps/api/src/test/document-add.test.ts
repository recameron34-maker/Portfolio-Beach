import { createHash } from 'node:crypto';
import { readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { AdapterError } from '@pb/adapters';
import {
  DOCUMENT_FILES,
  UNKNOWN_MEDIA_TYPE,
  documentAddResult,
  documentDetail,
  documentPage,
  problemDetails,
} from '@pb/contracts';
import type { DocumentAddBody, DocumentAddResult, DocumentDetail } from '@pb/contracts';
import { writePdf } from '@pb/pdf';
import type { SyntheticDocument } from '@pb/synthetic';
import { FILE_BODY_LIMIT_BYTES } from '../common/request-rules.js';
import { UNREADABLE_RULE } from '../documents/documents.service.js';
import { startHarness } from './harness.js';
import type { Harness } from './harness.js';
import { MACRO_WORD_MAIN, deckFile, wordFile, workbookFile } from './office-files.js';

/*
 * A document a person adds by hand (docs/04 M3, decision 0041) and its file, opened again: what
 * is taken and what is refused, the same content twice, who files it, and the walls.
 */

const PROBLEM = 'https://portfolio-beach.example/problems/';
const QF = 'doc_type.quarterly_financials';
const LETTER = 'doc_type.quarterly_letter';
const NO_SUCH_ID = '00000000-0000-4000-8000-00000000abcd';

const base64 = (bytes: Uint8Array | string): string => Buffer.from(bytes).toString('base64');
const sha256 = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');
const page = (text: string): Uint8Array =>
  writePdf({
    title: text,
    pages: [{ items: [{ kind: 'text', x: 72, y: 720, size: 12, font: 'Helvetica', text }] }],
  });

/** A page whose own table of characters says that "~" is the one no text of the database takes. */
const pageWithNul = (text: string): Uint8Array => {
  const stream = (body: string): string =>
    `<< /Length ${String(body.length)} >>\nstream\n${body}\nendstream`;
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    stream(`BT /F1 12 Tf 72 720 Td (${text}) Tj ET`),
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /ToUnicode 6 0 R >>',
    stream(
      'begincmap 1 begincodespacerange <00> <FF> endcodespacerange 1 beginbfchar <7E> <0000> endbfchar endcmap',
    ),
  ];
  const body = objects.map((object, at) => `${String(at + 1)} 0 obj\n${object}\nendobj\n`);
  return Buffer.from(`%PDF-1.7\n${body.join('')}trailer\n<< /Root 1 0 R >>\n%%EOF\n`);
};

describe('a document added by hand (docs/04 M3)', () => {
  let h: Harness;

  beforeAll(async () => {
    h = await startHarness();
    await h
      .http()
      .post('/api/v1/documents/index')
      .set('authorization', h.as('operations'))
      .expect(200);
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });
  afterAll(async () => {
    await h.close();
  });

  const post = (who: string, body: object, requestId = 'req-add') =>
    h
      .http()
      .post('/api/v1/documents')
      .set('authorization', h.as(who))
      .set('x-request-id', requestId)
      .send(body);
  const add = async (
    who: string,
    body: DocumentAddBody,
    requestId?: string,
  ): Promise<DocumentAddResult> =>
    documentAddResult.parse((await post(who, body, requestId).expect(201)).body);
  const added = async (
    who: string,
    body: DocumentAddBody,
    requestId?: string,
  ): Promise<DocumentDetail> => {
    const { document, alreadyHere } = await add(who, body, requestId);
    expect(alreadyHere).toBe(false);
    return document!;
  };
  const get = (who: string, path: string) =>
    h.http().get(path).set('authorization', h.as(who)).set('x-request-id', 'req-get');
  const file = (who: string, id: string) =>
    get(who, `/api/v1/documents/${id}/file`)
      .buffer(true)
      .parse((res, done) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => done(null, Buffer.concat(chunks)));
      });
  const query = <T extends object>(sql: string, params: unknown[] = []): Promise<T[]> =>
    h.runtime.db.query<T>(sql, params);
  const documents = async (): Promise<number> =>
    (await query<{ n: number }>('select count(*)::int as n from doc.document'))[0]!.n;
  const events = (requestId: string) =>
    query<{ action: string; entity_id: string; details: Record<string, unknown> }>(
      'select action, entity_id, details from audit.event where request_id = $1 order by at, id',
      [requestId],
    );
  const kept = (): string[] => {
    try {
      return readdirSync(join(h.runtime.config.PB_DOCUMENT_ROOT, 'uploads')).sort();
    } catch {
      return [];
    }
  };

  const walledId = (): string => h.dataset.scenarios.walled_deal![0]!;
  const reports = (): SyntheticDocument[] =>
    h.documents.documents.filter((d) => d.truth.docType === QF);
  const openReport = (at = 0): SyntheticDocument =>
    reports().filter((d) => d.truth.investmentId !== walledId())[at]!;
  const walledReport = (): SyntheticDocument =>
    reports().find((d) => d.truth.investmentId === walledId())!;
  /** The same report as a sponsor would send it once more: the pages are the same, the bytes are not. */
  const sentAgain = (report: SyntheticDocument, mark: string): Uint8Array =>
    Buffer.concat([report.bytes, Buffer.from(`\n% ${mark}\n`)]);

  it('is for the deal team and operations, and its file for anyone signed in', async () => {
    const body = { fileName: 'note.csv', contentBase64: base64('a,b') };
    for (const who of ['viewer', 'approver', 'investor_relations', 'auditor', 'platform_admin']) {
      const refused = await post(who, body).expect(403);
      expect(problemDetails.parse(refused.body).type).toBe(`${PROBLEM}forbidden`);
    }
    await h.http().post('/api/v1/documents').send(body).expect(401);
    await h.http().get(`/api/v1/documents/${NO_SUCH_ID}/file`).expect(401);
    expect(kept()).toEqual([]);
  });

  it('reads and files a report as the index does, when nothing is said about it', async () => {
    const report = openReport();
    const bytes = sentAgain(report, 'one');
    const document = await added(
      'deal.one',
      { fileName: `C:\\Reports\\${report.fileName}`, contentBase64: base64(bytes) },
      'req-add-read',
    );
    expect(document).toMatchObject({
      fileName: report.fileName,
      title: report.fileName.replace(/\.pdf$/, ''),
      folder: 'uploads',
      reviewStatus: 'Classified',
      docType: QF,
      investmentId: report.truth.investmentId,
      periodEnd: report.truth.periodEnd,
      contentHash: sha256(bytes),
      sizeBytes: bytes.length,
      receivedAt: h.runtime.adapters.clock.now(),
      classifiedBy: null,
      duplicates: [],
    });
    expect(document.pageCount).toBeGreaterThan(0);
    // The name in the store says nothing: only the record knows what the file is called.
    expect(kept()).toEqual([`${sha256(bytes)}.pdf`]);
    expect(await events('req-add-read')).toMatchObject([
      {
        action: 'document.add',
        entity_id: document.id,
        details: {
          fileName: report.fileName,
          command: 'autoClassify',
          state: { before: 'Received', after: 'Classified' },
          docType: QF,
        },
      },
    ]);
    // A scan of the inbox does not find it a second time.
    const before = await documents();
    await h
      .http()
      .post('/api/v1/documents/index')
      .set('authorization', h.as('operations'))
      .expect(200);
    expect(await documents()).toBe(before);
  });

  it('is what the person says it is, and the model is then not asked', async () => {
    const asked = vi.spyOn(h.runtime.adapters.ai, 'complete');
    const about = openReport().truth;
    const document = await added(
      'deal.one',
      {
        fileName: 'Letter from the sponsor.docx',
        contentBase64: base64(wordFile(['A letter'])),
        filedAs: {
          docType: LETTER,
          investmentId: about.investmentId!,
          periodEnd: about.periodEnd,
          reason: 'came with the quarter',
        },
      },
      'req-add-said',
    );
    expect(document).toMatchObject({
      title: 'Letter from the sponsor',
      reviewStatus: 'Classified',
      docType: LETTER,
      investmentId: about.investmentId,
      sponsorFundId: about.sponsorFundId,
      periodEnd: about.periodEnd,
      pageCount: null,
      classificationConfidence: null,
      classifiedBy: h.dataset.users.find((u) => u.externalId === 'deal.one')!.displayName,
    });
    expect(asked).not.toHaveBeenCalled();
    const trail = await events('req-add-said');
    expect(trail.map((e) => e.action)).toEqual(['document.add', 'document.classify']);
    expect(trail[1]!.details).toMatchObject({
      before: { reviewStatus: 'NeedsReview', docType: null },
      after: { reviewStatus: 'Classified', docType: LETTER, investmentId: about.investmentId },
    });
  });

  it('refuses a type or a link that cannot be used, before the file is kept', async () => {
    const before = [await documents(), kept().length];
    const refused = await post('deal.one', {
      fileName: 'Letter.docx',
      contentBase64: base64(wordFile(['Another letter'])),
      filedAs: { docType: 'doc_type.nope', investmentId: walledId(), sponsorFundId: NO_SUCH_ID },
    }).expect(400);
    expect(
      problemDetails
        .parse(refused.body)
        .errors?.map((e) => e.path)
        .sort(),
    ).toEqual(['filedAs.docType', 'filedAs.investmentId', 'filedAs.sponsorFundId']);
    expect(JSON.stringify(refused.body)).not.toContain('walled');
    // A link says nothing by itself: what the document is comes first.
    const bare = await post('deal.one', {
      fileName: 'Letter.docx',
      contentBase64: base64(wordFile(['Another letter'])),
      filedAs: { investmentId: openReport().truth.investmentId },
    }).expect(400);
    expect(problemDetails.parse(bare.body).errors?.map((e) => e.path)).toEqual(['filedAs.docType']);
    expect([await documents(), kept().length]).toEqual(before);
  });

  it('is one document when the same content comes again, under any name', async () => {
    const body = { fileName: 'Papers.pdf', contentBase64: base64(page('Some papers')) };
    const first = await added('deal.one', body);
    expect(first.reviewStatus).toBe('NeedsReview');
    const before = [await documents(), kept().length];
    const again = await add('operations', { ...body, fileName: 'Papers (1).pdf' }, 'req-again');
    expect(again).toEqual({ document: first, alreadyHere: true });
    expect(await events('req-again')).toMatchObject([
      {
        action: 'document.add',
        entity_id: first.id,
        details: { fileName: 'Papers (1).pdf', alreadyHere: true },
      },
    ]);
    // Saying what it is settles one that still waits for a person, and changes no other.
    const said = await add('deal.two', { ...body, filedAs: { docType: 'doc_type.side_letter' } });
    expect(said).toMatchObject({
      alreadyHere: true,
      document: { id: first.id, reviewStatus: 'Classified', docType: 'doc_type.side_letter' },
    });
    const later = await add('deal.one', { ...body, filedAs: { docType: LETTER } });
    expect(later).toEqual(said);
    expect([await documents(), kept().length]).toEqual(before);
    // One the index found is the same document too.
    const report = openReport(1);
    const known = await add('deal.one', {
      fileName: 'renamed.pdf',
      contentBase64: base64(report.bytes),
    });
    expect(known).toMatchObject({ alreadyHere: true, document: { fileName: report.fileName } });
    expect([await documents(), kept().length]).toEqual(before);
  });

  it('is one document when two people add it at once', async () => {
    const bytes = page('Added twice at once');
    const fn = 'public.pb_test_racing_writer';
    // The in-process database runs one transaction at a time, so the other writer is a trigger
    // that writes the same row first (as documents.test.ts does for the index).
    await h.runtime.db.exec(`
      create function ${fn}() returns trigger language plpgsql as $$
      begin
        if pg_trigger_depth() = 1 then
          insert into doc.document (source_system, source_item_id, file_name, folder, content_hash, size_bytes, received_at, title)
          values (new.source_system, new.source_item_id, new.file_name, new.folder, new.content_hash, new.size_bytes, new.received_at, 'theirs');
        end if;
        return new;
      end $$;
      create trigger pb_test_racing_writer before insert on doc.document for each row execute function ${fn}();`);
    try {
      const mine = await add('deal.one', { fileName: 'Twice.pdf', contentBase64: base64(bytes) });
      expect(mine).toMatchObject({ alreadyHere: true, document: { title: 'theirs' } });
    } finally {
      await h.runtime.db.exec(
        `drop trigger pb_test_racing_writer on doc.document; drop function ${fn}();`,
      );
    }
    expect(
      await query('select 1 from doc.document where content_hash = $1', [sha256(bytes)]),
    ).toHaveLength(1);
  });

  it('takes a workbook, a deck and a text file, and leaves each for a person', async () => {
    const files: Record<string, Uint8Array> = {
      'Quarterly Report June.xlsx': workbookFile(),
      'Notes.PPTX': deckFile([{ title: 'A deck' }]),
      'cash flows.csv': Buffer.from('date,amount\n2026-06-30,100\n'),
      'umlauts.csv': Buffer.from([0xff, 0xfe, 0x61, 0x00, 0x2c, 0x00]),
    };
    for (const [fileName, bytes] of Object.entries(files)) {
      const document = await added('operations', { fileName, contentBase64: base64(bytes) });
      expect(document, fileName).toMatchObject({
        reviewStatus: 'NeedsReview',
        docType: null,
        pageCount: null,
      });
      const answer = await file('viewer', document.id).expect(200);
      const ending = fileName.split('.')[1]!.toLowerCase() as keyof typeof DOCUMENT_FILES;
      expect(answer.headers['content-type'], fileName).toContain(DOCUMENT_FILES[ending]);
      expect(Buffer.compare(answer.body as Buffer, bytes), fileName).toBe(0);
    }
    const queue = documentPage.parse(
      (await get('viewer', '/api/v1/documents/review-queue?limit=200').expect(200)).body,
    );
    const waiting = queue.items.find((d) => d.fileName === 'Quarterly Report June.xlsx')!;
    expect(waiting.classifierEvidence.candidates).toEqual([
      { reason: 'no page of it can be read' },
    ]);
    // A deck is asked about by the words it opens with, and these say nothing of its kind.
    const deck = queue.items.find((d) => d.fileName === 'Notes.PPTX')!;
    expect(deck.classifierEvidence.candidates).toEqual([
      { reason: 'classifier suggestion: doc_type.other' },
    ]);
  });

  it('refuses what it does not take, and says what to do', async () => {
    const before = [await documents(), kept().length];
    const cases: [string, Uint8Array | string, string][] = [
      ['photo.png', 'x', 'Add a PDF, an Excel, Word or PowerPoint file, or a CSV file.'],
      ['message.eml', 'From: a', 'Add a PDF'],
      ['old book.xls', 'x', 'Save it as an Excel workbook (.xlsx) and add that one.'],
      ['old memo.doc', 'x', 'Save it as a Word document (.docx) and add that one.'],
      ['memo.docm', 'x', 'A file that ends in .docm is not kept.'],
      ['no ending', '%PDF-1.7', 'Add a PDF'],
      ['.pdf/', '%PDF-1.7', 'Add a PDF'],
      ['report.pdf', 'not a pdf', 'its content is something else'],
      ['report.pdf', workbookFile(), 'its content is something else'],
      ['notes.docx', deckFile([{ title: 'A deck' }]), 'its content is something else'],
      ['notes.docx', Buffer.from('PK\x03\x04 and no more'), 'is damaged'],
      [
        'notes.docx',
        wordFile(['A letter'], { type: MACRO_WORD_MAIN }),
        'a file with macros is not kept',
      ],
      ['book.xlsx', page('a pdf'), 'its content is something else'],
      [
        'book.xlsx',
        Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1]),
        'locked with a password or saved in an older format',
      ],
      ['flows.csv', Buffer.from([0x61, 0x00, 0x01]), 'its content is something else'],
    ];
    for (const [fileName, content, words] of cases) {
      const refused = await post('operations', { fileName, contentBase64: base64(content) }).expect(
        400,
      );
      expect(problemDetails.parse(refused.body).detail, fileName).toContain(words);
    }
    const shapes: [object, string, string][] = [
      [{ fileName: 'a.pdf', contentBase64: '' }, 'contentBase64', 'This file is empty'],
      [{ fileName: 'a.pdf', contentBase64: 'JVBE*' }, 'contentBase64', 'did not arrive whole'],
      [
        { fileName: 'a.pdf', contentBase64: 'A'.repeat(28 * 1024 * 1024) },
        'contentBase64',
        'This file is too large: up to 20 MB can be added',
      ],
      [{ fileName: ' ', contentBase64: 'AAAA' }, 'fileName', ''],
      [{ fileName: 'a\u0000.pdf', contentBase64: 'AAAA' }, 'fileName', 'Control characters'],
      [{ fileName: 'a.pdf', contentBase64: 'AAAA', docType: QF }, '(root)', 'docType'],
    ];
    for (const [body, path, words] of shapes) {
      const refused = problemDetails.parse((await post('operations', body).expect(400)).body);
      const error = refused.errors!.find((e) => e.path === path);
      expect(error?.message, JSON.stringify(body).slice(0, 80)).toContain(words);
    }
    expect([await documents(), kept().length]).toEqual(before);
  });

  it('takes a body as large as a file may be, on this route only', async () => {
    const large = Buffer.concat([Buffer.from('%PDF-1.7 not really'), Buffer.alloc(9_000_000)]);
    const document = await added('operations', {
      fileName: 'large.pdf',
      contentBase64: base64(large),
    });
    expect(document.sizeBytes).toBe(large.length);
    const over = 'A'.repeat(FILE_BODY_LIMIT_BYTES);
    await post('operations', { fileName: 'a.pdf', contentBase64: over }).expect(413);
    await h
      .http()
      .post(`/api/v1/documents/${document.id}/commands`)
      .set('authorization', h.as('operations'))
      .send({ command: 'classify', docType: QF, reason: 'x'.repeat(9_000_000) })
      .expect(413);
  });

  it('keeps a PDF that cannot be read, and asks for a look only when nobody says what it is', async () => {
    const unread = await added('operations', {
      fileName: 'scan one.pdf',
      contentBase64: base64('%PDF-1.7 one'),
    });
    expect(unread).toMatchObject({ reviewStatus: 'NeedsReview', pageCount: null });
    const exceptions = (id: string) =>
      query('select 1 from ops.data_exception where rule_id = $1 and entity_id = $2', [
        UNREADABLE_RULE,
        id,
      ]);
    expect(await exceptions(unread.id)).toHaveLength(1);
    const said = await added('operations', {
      fileName: 'scan two.pdf',
      contentBase64: base64('%PDF-1.7 two'),
      filedAs: { docType: 'doc_type.lpa' },
    });
    expect(said).toMatchObject({ reviewStatus: 'Classified', docType: 'doc_type.lpa' });
    expect(await exceptions(said.id)).toHaveLength(0);
  });

  it('keeps a paper whose words hold a character that no text of the database takes', async () => {
    const document = await added('operations', {
      fileName: 'Trial Cedar memo.pdf',
      contentBase64: base64(pageWithNul('Sample Cedarwood~memorandum')),
      filedAs: { docType: LETTER },
    });
    expect(document).toMatchObject({ title: 'Trial Cedar memo', reviewStatus: 'Classified' });
    // Its words are found, and its page is read, as those of any other paper.
    const found = documentPage.parse(
      (await get('operations', '/api/v1/documents?q=cedarwood').expect(200)).body,
    );
    expect(found.items.map(({ id }) => id)).toEqual([document.id]);
    const pages = await get('operations', `/api/v1/documents/${document.id}/pages`).expect(200);
    expect(JSON.stringify(pages.body)).toContain('Sample Cedarwood');
  });

  it('keeps a file that names a walled position inside the wall, whoever adds it', async () => {
    const report = walledReport();
    const bytes = sentAgain(report, 'walled');
    const body = { fileName: report.fileName, contentBase64: base64(bytes) };
    expect(await add('deal.one', body)).toEqual({ document: null, alreadyHere: false });
    // Again, by someone who may not open it: it is here, and nothing about it is said.
    for (const filedAs of [undefined, { docType: LETTER }])
      expect(await add('deal.one', { ...body, ...(filedAs && { filedAs }) })).toEqual({
        document: null,
        alreadyHere: true,
      });
    const [row] = await query<{ id: string; review_status: string }>(
      'select id, review_status from doc.document where content_hash = $1',
      [sha256(bytes)],
    );
    expect(row!.review_status).toBe('Classified');
    for (const who of ['deal.one', 'viewer', 'operations']) {
      await get(who, `/api/v1/documents/${row!.id}`).expect(404);
      await file(who, row!.id).expect(404);
    }
    const seen = documentDetail.parse(
      (await get('deal.three', `/api/v1/documents/${row!.id}`).expect(200)).body,
    );
    expect(seen.investmentId).toBe(walledId());
    const answer = await file('deal.three', row!.id).expect(200);
    expect(Buffer.compare(answer.body as Buffer, bytes)).toBe(0);
    // The person who may see the position is told that the file is already here.
    expect(await add('deal.three', body)).toEqual({ document: seen, alreadyHere: true });
    // What someone outside the wall says a new file is does not take it out of the wall.
    const moved = await add('deal.one', {
      fileName: report.fileName,
      contentBase64: base64(sentAgain(report, 'said to be something else')),
      filedAs: { docType: LETTER, investmentId: openReport().truth.investmentId! },
    });
    expect(moved).toEqual({ document: null, alreadyHere: false });
  });

  it('gives a file back as it was kept, under its own name, and records who opened it', async () => {
    const bytes = page('Ångström');
    const names: [string, string][] = [
      ['Plain name (2).pdf', 'attachment; filename="Plain name (2).pdf"'],
      [
        'Ångström "Q3" 50%.pdf',
        `attachment; filename="_ngstr_m _Q3_ 50_.pdf"; filename*=UTF-8''%C3%85ngstr%C3%B6m%20%22Q3%22%2050%25.pdf`,
      ],
    ];
    for (const [at, [fileName, disposition]] of names.entries()) {
      const mine = Buffer.concat([bytes, Buffer.from(`\n% ${at}\n`)]);
      const document = await added('deal.one', { fileName, contentBase64: base64(mine) });
      const answer = await file('viewer', document.id).expect(200);
      expect(answer.headers).toMatchObject({
        'content-type': 'application/pdf',
        'content-disposition': disposition,
        'content-length': String(mine.length),
        'cache-control': 'no-store',
        'x-content-type-options': 'nosniff',
      });
      expect(Buffer.compare(answer.body as Buffer, mine)).toBe(0);
      const opened = await query<{ entity_id: string }>(
        "select entity_id from audit.event where action = 'document.file.read' and entity_id = $1",
        [document.id],
      );
      expect(opened).toHaveLength(1);
    }
    await file('viewer', NO_SUCH_ID).expect(404);
    await file('viewer', 'not-an-id').expect(404);
  });

  it('gives back a file of a kind it does not take as one to save, not to open', async () => {
    const [row] = await query<{ id: string }>(
      "select id from doc.document where file_name = 'Notes.PPTX'",
    );
    await h.runtime.db.exec(
      `update doc.document set file_name = 'page.html' where id = '${row!.id}'`,
    );
    const answer = await file('viewer', row!.id).expect(200);
    expect(answer.headers['content-type']).toBe(UNKNOWN_MEDIA_TYPE);
  });

  it('tells a store that cannot be reached from a file that is gone', async () => {
    const document = await added('operations', {
      fileName: 'soon gone.pdf',
      contentBase64: base64(page('Soon gone')),
    });
    const words = 'The files cannot be reached. Check the connection and try again.';
    const unreachable = new AdapterError(words, 'unreachable', 'documents.kept_files');
    vi.spyOn(h.runtime.adapters.documents, 'read').mockRejectedValueOnce(unreachable);
    const away = await get('viewer', `/api/v1/documents/${document.id}/file`).expect(503);
    expect(problemDetails.parse(away.body)).toMatchObject({
      type: `${PROBLEM}upstream`,
      detail: words,
    });

    const before = await documents();
    vi.spyOn(h.runtime.adapters.documents, 'put').mockRejectedValueOnce(unreachable);
    const body = { fileName: 'not kept.pdf', contentBase64: base64(page('Not kept')) };
    const unkept = await post('operations', body).expect(503);
    expect(problemDetails.parse(unkept.body).detail).toBe(words);
    // Nothing is on record for a file that is not kept, and it can be added again.
    expect(await documents()).toBe(before);
    await added('operations', body);

    rmSync(join(h.runtime.config.PB_DOCUMENT_ROOT, 'uploads', `${sha256(page('Soon gone'))}.pdf`));
    const gone = await get('viewer', `/api/v1/documents/${document.id}/file`).expect(404);
    expect(problemDetails.parse(gone.body).type).toBe(`${PROBLEM}not-found`);
  });

  it('leaves a file for a person when the classifier is off or does not answer', async () => {
    const asked = vi.spyOn(h.runtime.adapters.ai, 'complete');
    asked.mockRejectedValueOnce(new Error('away'));
    const report = openReport(2);
    const unanswered = await added('deal.one', {
      fileName: report.fileName,
      contentBase64: base64(sentAgain(report, 'unanswered')),
    });
    // The file name alone still says which position it belongs to.
    expect(unanswered).toMatchObject({
      reviewStatus: 'NeedsReview',
      docType: null,
      investmentId: report.truth.investmentId,
    });
    await h
      .http()
      .patch('/api/v1/flags/ai.classifier')
      .set('authorization', h.as('platform_admin'))
      .send({ enabled: false, reason: 'test' })
      .expect(200);
    const off = await added('deal.one', {
      fileName: report.fileName,
      contentBase64: base64(sentAgain(report, 'switched off')),
    });
    expect(off).toMatchObject({
      reviewStatus: 'NeedsReview',
      investmentId: report.truth.investmentId,
    });
    expect(asked).toHaveBeenCalledTimes(1);
  });
});
