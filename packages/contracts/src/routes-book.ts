import * as b from './book.js';
import type { RouteDefinition } from './route.js';
import { API_PREFIX } from './route.js';
import * as d from './doubles.js';
import * as t from './take-back.js';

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
 *
 * What a file or a form wrote is taken back in two steps by two people (D39): 409 once what it would
 * do is no longer what the person was shown, or while later work rests on it and only the rest may
 * go; 422 for one who decides on what they asked for themselves, and for a reason that is missing.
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
    method: 'GET',
    path: `${API_PREFIX}/book/files/{id}/take-back`,
    summary:
      'What taking back a file or a form would do: what leaves the book, what goes back to what it said before, and what stays because later work rests on it. Nothing is written (operations, deal team, approvers and the auditor)',
    tags: ['book'],
    roles: ['operations', 'deal_team', 'approver', 'auditor'],
    auth: true,
    response: t.takeBack,
  },
  {
    method: 'POST',
    path: `${API_PREFIX}/book/files/{id}/take-back/commands`,
    summary:
      'Ask to take back what a file or a form wrote, with a reason; approve or refuse it as an approver who did not ask; or withdraw what one asked for. An approval carries it out in one transaction, and only as it was shown (operations, deal team, approvers)',
    tags: ['book'],
    roles: ['operations', 'deal_team', 'approver'],
    auth: true,
    body: t.takeBackCommandBody,
    response: t.takeBack,
  },
  {
    method: 'GET',
    path: `${API_PREFIX}/book/take-backs`,
    summary:
      'The files and forms somebody asked to take back that wait for a decision, the oldest first (operations, deal team, approvers and the auditor)',
    tags: ['book'],
    roles: ['operations', 'deal_team', 'approver', 'auditor'],
    auth: true,
    response: t.takeBacksWaiting,
  },
  {
    method: 'GET',
    path: `${API_PREFIX}/book/doubles`,
    summary:
      'The records on file that are likely one, by their names; what was asked to be joined or parted and waits for a decision; and what was joined, the newest first (operations, deal team, approvers and the auditor)',
    tags: ['book'],
    roles: ['operations', 'deal_team', 'approver', 'auditor'],
    auth: true,
    response: d.doubles,
  },
  {
    method: 'GET',
    path: `${API_PREFIX}/book/doubles/{kind}/{stays}/{leaves}`,
    summary:
      'Two records side by side, with everything that joining them would move, or, once they are joined, what undoing it would do. Nothing is written (operations, deal team, approvers and the auditor)',
    tags: ['book'],
    roles: ['operations', 'deal_team', 'approver', 'auditor'],
    auth: true,
    response: d.doublePair,
  },
  {
    method: 'POST',
    path: `${API_PREFIX}/book/doubles/{kind}/{stays}/{leaves}/commands`,
    summary:
      'Ask to join two records, or to undo it, with a reason; approve or refuse it as an approver who did not ask; withdraw what one asked for; or say that they are two. An approval carries it out in one transaction, and only as it was shown (operations, deal team, approvers)',
    tags: ['book'],
    roles: ['operations', 'deal_team', 'approver'],
    auth: true,
    body: d.doubleCommandBody,
    response: d.doublePair,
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
  {
    method: 'GET',
    path: `${API_PREFIX}/book/records/{kind}/{id}/origins`,
    summary:
      'The files and forms a record came from or was changed by, the newest first: where it is taken back (operations, deal team, approvers and the auditor)',
    tags: ['book'],
    roles: ['operations', 'deal_team', 'approver', 'auditor'],
    auth: true,
    response: t.bookOrigins,
  },
];
