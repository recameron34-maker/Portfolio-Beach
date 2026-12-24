import { describe, expect, it } from 'vitest';
import {
  BOOK_KINDS,
  bookChoices,
  bookCommandBody,
  bookEntryBody,
  bookPagesBody,
  bookTotalsBody,
  bookUploadBody,
} from './book.js';
import { API_PREFIX } from './route.js';
import { BOOK_ROUTES } from './routes-book.js';
import { ROUTES } from './routes.js';

describe('the routes of the book (decision 0041, D6)', () => {
  it('are in the route table, each once', () => {
    for (const route of BOOK_ROUTES)
      expect(
        ROUTES.filter((r) => r.method === route.method && r.path === route.path),
        `${route.method} ${route.path}`,
      ).toEqual([route]);
  });

  it('say who may read a file, take it in, approve it and look at what is on record', () => {
    expect(
      BOOK_ROUTES.map(
        (r) => `${r.method} ${r.path.slice(API_PREFIX.length)}: ${r.roles.join(', ')}`,
      ),
    ).toEqual([
      'POST /book/readings: operations, deal_team',
      'POST /book/pages: operations, deal_team',
      'POST /book/files: operations',
      'GET /book/files/{id}: operations, deal_team, approver, auditor',
      'POST /book/files/{id}/totals: operations, deal_team, approver',
      'POST /book/files/{id}/commands: operations, deal_team, approver',
      'POST /book/entries: operations, deal_team, approver',
      'GET /book/records: operations, deal_team, approver, auditor',
      'GET /book/records/{kind}: operations, deal_team, approver, auditor',
    ]);
    // Nobody else reads or writes the book: no route of it is open to any signed-in person.
    for (const route of BOOK_ROUTES) {
      expect(route.auth).toBe(true);
      for (const role of ['viewer', 'investor_relations', 'platform_admin', 'service'])
        expect(route.roles).not.toContain(role);
    }
  });

  it('take what a column holds by its letter, and what a label on a page gives by its cell', () => {
    const isTaken = (place: string): boolean =>
      bookChoices.safeParse({
        sheets: [{ sheet: 'Cedar', use: true, columns: { [place]: 'committed' } }],
      }).success;
    expect(['A', 'XFD', 'A7', 'AB120', 'A1048576'].filter((place) => !isTaken(place))).toEqual([]);
    expect(['', 'a', 'A0', '7', '7A', 'ABCD', 'A7B', 'A10000000'].filter(isTaken)).toEqual([]);
  });

  it('take a form of every kind, and refuse a field nobody knows and an empty reason', () => {
    for (const kind of BOOK_KINDS)
      expect(bookEntryBody.safeParse({ kind, values: { note: null } }).success, kind).toBe(true);
    expect(bookEntryBody.safeParse({ kind: 'loan', values: {} }).success).toBe(false);
    expect(bookEntryBody.safeParse({ kind: 'mark', values: {}, nope: 1 }).success).toBe(false);
    expect(bookCommandBody.safeParse({ command: 'reject', reason: '  ' }).success).toBe(false);
    expect(bookCommandBody.safeParse({ command: 'approve', rowIds: [] }).success).toBe(false);
  });

  it('take what a person pointed at by its page, its place and its words', () => {
    const piece = { left: 484.4, up: 544, words: '20,050,000' };
    const taken = (pointed: object): boolean =>
      bookUploadBody().safeParse({
        fileName: 'Statement.pdf',
        contentBase64: 'AAAA',
        choices: { sheets: [{ sheet: 'Statement', use: true, pointed: [pointed] }] },
      }).success;
    expect(taken({ field: 'value', page: 1, pieces: [piece] })).toBe(true);
    expect(taken({ field: 'value', page: 0, pieces: [piece] })).toBe(false);
    expect(taken({ field: 'value', page: 1, pieces: [] })).toBe(false);
    expect(taken({ field: 'value', page: 1, pieces: [{ ...piece, words: ' ' }] })).toBe(false);
    expect(taken({ field: 'value', page: 1, pieces: [piece], value: '1' })).toBe(false);
    // Typed from the page in sight, where nothing on it can be pointed at: the one or the other.
    expect(taken({ field: 'value', page: 1, typed: '20,050,000' })).toBe(true);
    expect(taken({ field: 'value', page: 1, typed: ' ' })).toBe(false);
    expect(taken({ field: 'value', page: 1 })).toBe(false);
    expect(taken({ field: 'value', page: 1, typed: '1', pieces: [piece] })).toBe(false);
  });

  it('draw the pages of a paper from one on', () => {
    const body = { fileName: 'Statement.pdf', contentBase64: 'AAAA', from: 1 };
    expect(bookPagesBody().safeParse(body).success).toBe(true);
    expect(bookPagesBody().safeParse({ ...body, from: 0 }).success).toBe(false);
    expect(bookPagesBody(3).safeParse(body).success).toBe(false);
  });

  it('take what a line of a file should be, or take it away, and no other line than it can have', () => {
    const line = { sheet: 'Holdings', measure: 'paidIn', currency: 'USD', given: '412m' };
    const isTaken = (totals: object[]): boolean => bookTotalsBody.safeParse({ totals }).success;
    expect(isTaken([line, { ...line, date: '2026-09-30' }, { ...line, date: '2024' }])).toBe(true);
    expect(
      isTaken([
        { ...line, given: null },
        { ...line, vehicle: '' },
      ]),
    ).toBe(true);
    for (const wrong of [{ given: ' ' }, { date: '30 Sep 2026' }, { sheet: '' }, { nope: 1 }])
      expect(isTaken([{ ...line, ...wrong }]), JSON.stringify(wrong)).toBe(false);
    expect(isTaken([])).toBe(false);
    const { given: _given, ...place } = line;
    const upload = { fileName: 'Example schedule.xlsx', contentBase64: 'QUJDRA==' };
    expect(bookUploadBody().safeParse({ ...upload, expected: [line] }).success).toBe(true);
    expect(bookUploadBody().safeParse({ ...upload, expected: [place] }).success).toBe(false);
  });

  it('bound a file by the limit the body is built with', () => {
    const body = { fileName: 'Example schedule.xlsx', contentBase64: 'QUJDRA==' };
    expect(bookUploadBody().safeParse(body).success).toBe(true);
    expect(bookUploadBody(8).safeParse(body).success).toBe(true);
    expect(bookUploadBody(7).safeParse(body).success).toBe(false);
    expect(bookUploadBody().safeParse({ ...body, contentBase64: 'not base 64' }).success).toBe(
      false,
    );
  });
});
