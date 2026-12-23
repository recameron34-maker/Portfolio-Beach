import * as b from './book.js';
import type { RouteDefinition } from './route.js';
import { API_PREFIX } from './route.js';

/**
 * The routes of the book: the one way the team's own records are taken in, from the files they
 * keep and from forms (decision 0041, D6). Reading a file writes nothing. Taking it in stages its
 * rows, once per content and choices; approving writes them, in one transaction, each figure with
 * its value before and after in the audit trail. A form is a file of one row, staged and approved
 * in one step.
 *
 * Refusals map as on the other intakes: 400 a body, a choice or a row id that cannot be used, 403
 * a role the step does not have, 404 a file the caller does not read, 409 a row another person
 * changed first, 413 a file over the limit, 422 a file that cannot be read, a record that no
 * longer reads as the person was shown, or a figure that is locked or a total that differs and was
 * given no reason.
 */
export const BOOK_ROUTES: readonly RouteDefinition[] = [
  {
    method: 'POST',
    path: `${API_PREFIX}/book/readings`,
    summary:
      'Read a workbook or a CSV file of the team with what the person said about it: every row linked to what is on record and compared with it. Nothing is written (operations, deal team)',
    tags: ['book'],
    roles: ['operations', 'deal_team'],
    auth: true,
    body: b.bookUploadBody(),
    carriesFile: true,
    response: b.bookReading,
  },
  {
    method: 'POST',
    path: `${API_PREFIX}/book/files`,
    summary:
      'Take a file in: read as above and staged for approval, once for the same content, the same choices and the same reading of it; the same file again answers the one on record (operations)',
    tags: ['book'],
    roles: ['operations'],
    auth: true,
    body: b.bookUploadBody(),
    carriesFile: true,
    response: b.bookFile,
    responseStatus: 201,
  },
  {
    method: 'GET',
    path: `${API_PREFIX}/book/files/{id}`,
    summary:
      'A file taken in, with every row the caller may read, what it changes and what became of it (operations, deal team, approvers and the auditor)',
    tags: ['book'],
    roles: ['operations', 'deal_team', 'approver', 'auditor'],
    auth: true,
    response: b.bookFile,
  },
  {
    method: 'POST',
    path: `${API_PREFIX}/book/files/{id}/totals`,
    summary:
      'Say what totals of a file should be, from the source it was made from: each is held against the rows that go into the book, for everyone who opens the file (operations, deal team, approvers)',
    tags: ['book'],
    roles: ['operations', 'deal_team', 'approver'],
    auth: true,
    body: b.bookTotalsBody,
    response: b.bookFile,
  },
  {
    method: 'POST',
    path: `${API_PREFIX}/book/files/{id}/commands`,
    summary:
      'Approve or reject the rows named, or every row that can take the command. Approved rows are written in one transaction; a figure that is locked takes an approver and a reason, and so does a file with a total that differs from what it should be (operations, deal team, approvers)',
    tags: ['book'],
    roles: ['operations', 'deal_team', 'approver'],
    auth: true,
    body: b.bookCommandBody,
    response: b.bookFile,
  },
  {
    method: 'POST',
    path: `${API_PREFIX}/book/entries`,
    summary:
      'One record from a form, new or changed: a file of one row, staged and approved in one step (operations, deal team, approvers)',
    tags: ['book'],
    roles: ['operations', 'deal_team', 'approver'],
    auth: true,
    body: b.bookEntryBody,
    response: b.bookFile,
    responseStatus: 201,
    idempotent: true,
  },
  {
    method: 'GET',
    path: `${API_PREFIX}/book/sales/start`,
    summary:
      'What the form of a sale starts from on a day: what was held at cost, the last value, and the payments and notices on record that may be its money (operations, deal team, approvers)',
    tags: ['book'],
    roles: ['operations', 'deal_team', 'approver'],
    auth: true,
    query: b.bookSaleStartQuery,
    response: b.bookSaleStart,
  },
  {
    method: 'POST',
    path: `${API_PREFIX}/book/sales`,
    summary:
      'Record that a position was sold, all of it or a part, or written off to zero: the exit date or the part and its cost, the payment, the notice of what is still to come and the value, staged and approved together as the rows of a file would be (operations, deal team, approvers)',
    tags: ['book'],
    roles: ['operations', 'deal_team', 'approver'],
    auth: true,
    body: b.bookSaleBody,
    response: b.bookFile,
    responseStatus: 201,
    idempotent: true,
  },
  {
    method: 'GET',
    path: `${API_PREFIX}/book/records`,
    summary:
      'How many records of each kind are on record, of those the person may see (operations, deal team, approvers and the auditor)',
    tags: ['book'],
    roles: ['operations', 'deal_team', 'approver', 'auditor'],
    auth: true,
    response: b.bookRecordCounts,
  },
  {
    method: 'GET',
    path: `${API_PREFIX}/book/records/{kind}`,
    summary:
      'What is on record of one kind, as the forms show it, found by name, page by page (operations, deal team, approvers and the auditor)',
    tags: ['book'],
    roles: ['operations', 'deal_team', 'approver', 'auditor'],
    auth: true,
    query: b.bookRecordQuery,
    response: b.bookRecordList,
  },
];
