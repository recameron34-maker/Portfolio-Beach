import { randomUUID } from 'node:crypto';
import type { Test } from 'supertest';
import { expect } from 'vitest';
import {
  bookFile,
  bookReading,
  documentAddResult,
  documentDetail,
  documentPage,
} from '@pb/contracts';
import type {
  BookChoices,
  BookFile,
  BookReading,
  DocumentCommandBody,
  DocumentDetail,
  DocumentFacts,
  DocumentSummary,
  OtherPaper,
} from '@pb/contracts';
import { writePdf } from '@pb/pdf';
import { bookFileReader } from '../book/file-reader.js';
import type { BookFileReader } from '../book/reader.js';
import { looksLikePdf } from '../documents/receive.js';
import { bookAs, problemsOf, rowsReader } from './book-kit.js';
import type { Harness } from './harness.js';

/* Made-up papers as a sponsor sends them, and what the pages of a file and of a document ask. */

/** Papers go through the reader the API runs with, and rows as they are given. */
export const papersAndRows: BookFileReader = {
  read: (file) => (looksLikePdf(file.bytes) ? bookFileReader : rowsReader).read(file),
};

/** A label with what stands to the right of it. */
type Line = readonly [string, ...string[]];

export const paper = (...pages: (readonly Line[])[]): Uint8Array =>
  writePdf({
    pages: pages.map((lines) => ({
      items: lines.flatMap((columns, line) =>
        columns.map((text, column) => ({
          kind: 'text' as const,
          text,
          x: 72 + column * 300,
          y: 720 - line * 18,
          size: 10,
          font: 'Helvetica' as const,
        })),
      ),
    })),
  });

const dollars = (amount: number): string => `$ ${amount.toLocaleString('en-US')}`;
/** The lines of the figures there are. */
const lines = (figures: readonly (readonly [string, number | undefined])[]): Line[] =>
  figures.flatMap(([label, amount]) => (amount === undefined ? [] : [[label, dollars(amount)]]));

export interface StatementSays {
  fund: string;
  investor: string;
  asOf: string;
  value: number;
  paidIn?: number;
  distributed?: number;
  /** Words under the figures, which make another file of the same statement. */
  words?: string;
}
export const statementOf = (says: StatementSays): Uint8Array =>
  paper([
    [says.fund],
    ['Capital Account Statement'],
    [`As of ${says.asOf}`],
    [`Investor: ${says.investor}`],
    ...lines([
      ['Ending balance', says.value],
      ['Contributions since inception', says.paidIn],
      ['Distributions since inception', says.distributed],
    ]),
    ...(says.words === undefined ? [] : [[says.words] as const]),
  ]);

export const reportOf = (company: string, quarterEnd: string, revenue: string): Uint8Array =>
  paper([
    [company],
    ['Quarterly Report'],
    [`Quarter ended ${quarterEnd}`],
    ['($ in millions)'],
    ['LTM revenue', revenue],
    ['LTM EBITDA', '24.1'],
    ['Net debt', '60.0'],
  ]);

export interface NoticeSays {
  fund: string;
  investor: string;
  noticeDate: string;
  dueDate: string;
  amount: number;
  words?: string;
}
export const callOf = (says: NoticeSays): Uint8Array =>
  paper([
    [says.fund],
    ['Capital Call Notice'],
    ['Notice Date:', says.noticeDate],
    ['Due Date:', says.dueDate],
    ['Investor:', says.investor],
    ...lines([['Total capital call', says.amount]]),
    ...(says.words === undefined ? [] : [[says.words] as const]),
  ]);

/** The calls the pages make about papers, each answer read with its contract. */
export interface PapersAs {
  read: (fileName: string, bytes: Uint8Array, choices?: BookChoices) => Promise<BookReading>;
  take: (fileName: string, bytes: Uint8Array, choices?: BookChoices) => Promise<BookFile>;
  /** Takes a paper in and approves what it says, with a reason where a value is locked. */
  add: (fileName: string, bytes: Uint8Array, choices?: BookChoices) => Promise<BookFile>;
  /** Puts a file among the documents without reading it. */
  keep: (fileName: string, bytes: Uint8Array, filedAs?: DocumentFacts) => Promise<DocumentSummary>;
  open: (id: string | undefined) => Promise<DocumentDetail>;
  /** The other papers its page names, by their titles. */
  others: (id: string | undefined) => Promise<Record<string, OtherPaper>>;
  list: (query?: string) => Promise<DocumentSummary[]>;
  send: (id: string | undefined, body: DocumentCommandBody) => Test;
}

export function papersAs(h: Harness, who: string): PapersAs {
  const post = (path: string, body: object): Test =>
    h
      .http()
      .post(`/api/v1/${path}`)
      .set('authorization', h.as(who))
      .set('idempotency-key', randomUUID())
      .send(body);
  const get = async (path: string): Promise<unknown> =>
    (await h.http().get(`/api/v1/${path}`).set('authorization', h.as(who)).expect(200)).body;
  const base64 = (bytes: Uint8Array): string => Buffer.from(bytes).toString('base64');
  const upload = (fileName: string, bytes: Uint8Array, choices?: BookChoices): object => ({
    fileName,
    contentBase64: base64(bytes),
    ...(choices === undefined ? {} : { choices }),
  });
  const take: PapersAs['take'] = async (...paperOf) =>
    bookFile.parse((await post('book/files', upload(...paperOf)).expect(201)).body);
  const open: PapersAs['open'] = async (id) => documentDetail.parse(await get(`documents/${id}`));
  return {
    read: async (...paperOf) =>
      bookReading.parse((await post('book/readings', upload(...paperOf)).expect(200)).body),
    take,
    add: async (fileName, bytes, choices) => {
      const file = await take(fileName, bytes, choices);
      expect(problemsOf(file.rows)).toEqual([]);
      return bookAs(h, who).command(file.id, { command: 'approve', reason: 'As the paper has it' });
    },
    keep: async (fileName, bytes, filedAs) => {
      const { document } = documentAddResult.parse(
        (
          await post('documents', {
            fileName,
            contentBase64: base64(bytes),
            ...(filedAs === undefined ? {} : { filedAs }),
          }).expect(201)
        ).body,
      );
      if (document === null) throw new Error(`${fileName} was not kept`);
      return document;
    },
    open,
    others: async (id) =>
      Object.fromEntries(((await open(id)).otherPapers ?? []).map((one) => [one.title, one])),
    list: async (query = '') => documentPage.parse(await get(`documents?limit=200${query}`)).items,
    send: (id, body) => post(`documents/${id}/commands`, body),
  };
}
