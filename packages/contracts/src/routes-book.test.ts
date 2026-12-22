import { describe, expect, it } from 'vitest';
import { BOOK_KINDS, bookCommandBody, bookEntryBody, bookUploadBody } from './book.js';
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
      'POST /book/files: operations',
      'GET /book/files/{id}: operations, deal_team, approver, auditor',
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

  it('take a form of every kind, and refuse a field nobody knows and an empty reason', () => {
    for (const kind of BOOK_KINDS)
      expect(bookEntryBody.safeParse({ kind, values: { note: null } }).success, kind).toBe(true);
    expect(bookEntryBody.safeParse({ kind: 'loan', values: {} }).success).toBe(false);
    expect(bookEntryBody.safeParse({ kind: 'mark', values: {}, nope: 1 }).success).toBe(false);
    expect(bookCommandBody.safeParse({ command: 'reject', reason: '  ' }).success).toBe(false);
    expect(bookCommandBody.safeParse({ command: 'approve', rowIds: [] }).success).toBe(false);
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
