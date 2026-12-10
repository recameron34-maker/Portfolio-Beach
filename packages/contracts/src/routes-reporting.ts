import * as r from './reporting.js';
import type { RouteDefinition } from './route.js';
import {
  API_PREFIX,
  DECK_MEDIA_TYPE,
  DOCUMENT_MEDIA_TYPE,
  PDF_MEDIA_TYPE,
  WORKBOOK_MEDIA_TYPE,
} from './route.js';

/**
 * The reporting package routes (docs/04 M14, docs/18 section 5). A package is client data: the
 * role lists here admit the roles that may ever read one, and row-level security then shows each
 * caller only the clients it reads (SEC-5.2). Anything the caller cannot see is 404. Refusals
 * map as on the control routes: 403 role, 409 transition, 422 precondition, 412 a stale If-Match.
 */

const PACKAGE_READ_ROLES = [
  'deal_team',
  'operations',
  'approver',
  'investor_relations',
  'auditor',
] as const;

export const REPORTING_ROUTES: readonly RouteDefinition[] = [
  {
    method: 'GET',
    path: `${API_PREFIX}/report-packages`,
    summary: 'Reporting packages of the clients the caller reads, newest period first',
    tags: ['reporting'],
    roles: PACKAGE_READ_ROLES,
    auth: true,
    response: r.reportPackageList,
  },
  {
    method: 'GET',
    path: `${API_PREFIX}/report-packages/{id}`,
    summary: 'One package with the snapshot it shows and the findings of its latest QA run',
    tags: ['reporting'],
    roles: PACKAGE_READ_ROLES,
    auth: true,
    response: r.reportPackageDetail,
  },
  {
    method: 'GET',
    path: `${API_PREFIX}/report-packages/{id}/files/{code}`,
    summary:
      "The kept file of an approved package, by its template code, and by its vehicle for a file made for one (the workbook, the summary deck, or the Word document of a vehicle): the bytes made at the package's current approval, as an attachment that is never cached. 404 when the package, the file or any position in the package is not the caller's, and for a file of an approval that was sent back (kept as a record, never served). Each download is audited",
    tags: ['reporting'],
    roles: PACKAGE_READ_ROLES,
    auth: true,
    query: r.reportPackageFileQuery,
    response: r.reportFileBytes,
    responseContentType: [WORKBOOK_MEDIA_TYPE, DOCUMENT_MEDIA_TYPE, DECK_MEDIA_TYPE],
  },
  {
    method: 'GET',
    path: `${API_PREFIX}/report-packages/{id}/files/{code}/review`,
    summary:
      'A review copy of a file a package will have at approval, by its template code, and by its vehicle for a file made for one: rendered on request from the stored content by the renderer of the kept file, saying "Review copy, not approved" where a kept file carries the content hash, with no hash and no approval date, never kept, as an attachment that is never cached. 422 workflow-precondition outside QA passed and In review. 404 when the package, the file or any position in the package is not the caller\'s, and for a package that can have no file. Each review copy is audited',
    tags: ['reporting'],
    roles: PACKAGE_READ_ROLES,
    auth: true,
    query: r.reportPackageFileQuery,
    response: r.reportFileBytes,
    responseContentType: [WORKBOOK_MEDIA_TYPE, DOCUMENT_MEDIA_TYPE, DECK_MEDIA_TYPE],
  },
  {
    method: 'GET',
    path: `${API_PREFIX}/reports/weekly/issues/{id}/files/{format}`,
    summary:
      "The kept file of an issued weekly report, by its format (xlsx or pdf): the bytes made at the issue, as an attachment that is never cached. 404 when the issue, the file or any position in the issue is not the caller's. Each download is audited",
    tags: ['reporting'],
    roles: [],
    auth: true,
    response: r.reportFileBytes,
    responseContentType: [WORKBOOK_MEDIA_TYPE, PDF_MEDIA_TYPE],
  },
  {
    method: 'POST',
    path: `${API_PREFIX}/report-packages`,
    summary:
      'Start a package for a client, a quarter and a basis; a new version when one was Released, with a reason',
    tags: ['reporting'],
    roles: ['investor_relations'],
    auth: true,
    body: r.reportPackageCreateBody,
    response: r.reportPackageDetail,
    responseStatus: 201,
    idempotent: true,
  },
  {
    method: 'POST',
    path: `${API_PREFIX}/report-packages/{id}/commands`,
    summary:
      'Move a package through docs/18 section 5: generate and run QA, regenerate after a fix, override a failed QA with a reason (approver), submit, approve (never the preparer), release, or send back to Draft with a reason',
    tags: ['reporting'],
    roles: ['investor_relations', 'approver', 'operations'],
    auth: true,
    body: r.reportPackageCommandBody,
    response: r.reportPackageDetail,
    idempotent: true,
    ifMatch: 'reporting_package',
  },
  {
    method: 'PUT',
    path: `${API_PREFIX}/report-packages/{id}/overrides/{elementId}`,
    summary:
      'Set an override of one element of a package (docs/18 section 19), such as the realization of a position, with a value of its closed list and a reason, while the package is Draft or QA failed: investor relations entitled to the client. 422 for a position the latest content does not hold, an element no template of the package marks or a value outside its list; 409 while the element has a live override; 404 for a package the caller may not read. It shows in the files from the next generation on',
    tags: ['reporting'],
    roles: ['investor_relations'],
    auth: true,
    body: r.reportOverrideSetBody,
    response: r.reportPackageDetail,
    idempotent: true,
    ifMatch: 'reporting_package',
  },
  {
    method: 'DELETE',
    path: `${API_PREFIX}/report-packages/{id}/overrides/{elementId}`,
    summary:
      'Withdraw the live override of an element of a package, with a reason, while the package is Draft or QA failed: investor relations entitled to the client. The override stays on record, withdrawn; a new one is a new override. 409 when the element has no live override; 404 for a package the caller may not read',
    tags: ['reporting'],
    roles: ['investor_relations'],
    auth: true,
    body: r.reportOverrideWithdrawBody,
    response: r.reportPackageDetail,
    idempotent: true,
    ifMatch: 'reporting_package',
  },
];
