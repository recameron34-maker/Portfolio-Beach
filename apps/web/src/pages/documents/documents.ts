import type {
  ClassifierEvidence,
  DocumentAddResult,
  DocumentCommandBody,
  DocumentFileEnding,
  DocumentIndexResult,
  DocumentReviewStatus,
  DocumentSummary,
  ExpectedDocument,
  ExpectedDocumentGenerateResult,
  ExpectedDocumentStatus,
  Taxonomy,
} from '@pb/contracts';
import {
  documentFileEnding,
  documentReviewStatus,
  expectedDocumentStatus,
  ROUTES,
  UPLOADS_FOLDER,
  uuid,
} from '@pb/contracts';
import { isCalendarDate, isQuarterEnd, previousQuarterEnd } from '@pb/calc';
import { isStatementHoldReason, STATEMENT_HOLD_REASONS } from '@pb/validation';
import { ApiError } from '../../api/client.js';
import { dayOf as isoDayOf } from '../../lib/day.js';
import {
  formatDate,
  formatPct,
  formatQuarter,
  labelOf,
  MISSING,
  plural,
} from '../../lib/format.js';
import { humanizeState } from '../../lib/states.js';
import { previewMode, privateMode } from '../../app/env.js';
import { LARGEST_FILE_BYTES, sizeWords } from '../../lib/file-size.js';

/*
 * Pure helpers of the documents pages (docs/04 M3, docs/18 section 6, decision 0012): words,
 * the roles each write needs and the status phrases; the tones are the shared ones of
 * lib/states.ts. Nothing here reads the network or the DOM.
 */

/** The page headers' context lines. The private portal has no store to index (decision 0041). */
export const DOCUMENTS_META = privateMode
  ? 'Statements, notices, reports and other files, with what each one is about'
  : 'Indexed from the document store, tagged by the classifier, reviewed by a person';
export const REVIEW_QUEUE_META = privateMode
  ? 'Documents whose type is not certain: a person names the type and the links'
  : 'Documents the classifier was not sure about: a person names the type and the links';
export const EXPECTED_META =
  'What each quarter waits for from every company and fund, what of it came, and whom to ask for the rest';

/** What the hub says while it holds nothing, to a person who can change that and to one who cannot. */
export const NO_DOCUMENTS = privateMode
  ? {
      title: 'No documents yet',
      toFill:
        'Add capital account statements, notices and reports. Each file is kept here, next to the figures read from it.',
      toWait: 'Every file added to the portal appears here with its type and what it is about.',
    }
  : {
      title: 'No documents indexed yet',
      toFill: 'Index the document store; every item it holds appears here with its classification.',
      toWait:
        'Operations indexes the document store; every item it holds appears here with its classification.',
    };
export const REVIEW_QUEUE_EMPTY = privateMode
  ? 'A document whose type is not certain waits here until a person says what it is.'
  : 'Every indexed document was classified above the confidence threshold. A document the classifier is unsure about appears here until a person classifies it.';

/** The read-only sentences for the roles the write routes refuse. The demo adds none by hand. */
export const HUB_READ_ONLY = previewMode
  ? 'Operations indexes documents; your role reads the hub.'
  : privateMode
    ? 'An editor adds documents; you can read them.'
    : 'The deal team and operations add documents; your role reads them.';
export const CLASSIFY_READ_ONLY =
  'The deal team and operations classify documents; your role reads them.';
/** What stands on the tracker once there is a record to ask for, and how one gets there. */
export const NOTHING_EXPECTED = `What each company and fund owes for a quarter stands here from the day after the quarter ends, once an investment or a commitment is on record.${privateMode ? ' Add files brings them in.' : ''}`;

/** From which quarter on the tracker follows them without anybody starting one. */
export function followedText(from: string | null): string {
  return from === null
    ? 'A quarter is followed from the day after it ends, once an investment or a commitment is on record.'
    : `Every quarter is followed from the day after it ends, beginning with ${formatQuarter(from)}.`;
}

/** Beside what is late of a quarter from before the book: what came for it then is not here by itself. */
export const hadBeforeText = (from: string): string =>
  `This book was begun after the end of ${formatQuarter(from)}. A document you already have counts as late here until you add it.`;

/** docs/18 section 6, from the contract's enum: Received, Classified, NeedsReview, Duplicate. */
export const REVIEW_STATUSES: readonly DocumentReviewStatus[] = documentReviewStatus.options;

export function isReviewStatus(value: string): value is DocumentReviewStatus {
  return (REVIEW_STATUSES as readonly string[]).includes(value);
}

export const EXPECTED_STATUSES: readonly ExpectedDocumentStatus[] = expectedDocumentStatus.options;

export function isExpectedStatus(value: string): value is ExpectedDocumentStatus {
  return (EXPECTED_STATUSES as readonly string[]).includes(value);
}

/** "Needs review", "Classified". */
export function reviewWord(status: DocumentReviewStatus): string {
  return humanizeState(status);
}

/** "Expected", "Received", "Late", "Missing". */
export function expectedWord(status: ExpectedDocumentStatus): string {
  return humanizeState(status);
}

/** "Quarterly financials": the taxonomy's own label once loaded; the missing placeholder when untyped. */
export function docTypeLabel(code: string | null): string {
  return code === null ? MISSING : labelOf(code);
}

export interface DocTypeOption {
  code: string;
  label: string;
}

/** The active doc_type terms of the taxonomy in its order, for the filters, the classify form and the batch form. */
export function docTypeOptions(taxonomy: Taxonomy | undefined): DocTypeOption[] {
  const domain = taxonomy?.domains.find((d) => d.domain === 'doc_type');
  if (domain === undefined) return [];
  return [...domain.terms]
    .filter((t) => t.active)
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map((t) => ({ code: t.code, label: t.label }));
}

export interface Subject {
  /** The deal, the company or the sponsor fund, else the missing placeholder. */
  text: string;
  link: {
    to: '/pipeline/$id' | '/portfolio/$id' | '/sponsors/$id';
    params: { id: string };
  } | null;
}

/**
 * What a document is about: the deal it is kept with, the position it is linked to (a link to the
 * deal workspace) or the sponsor fund (a link to the sponsor, who lists the fund), else nothing yet.
 */
export function subjectOf(
  doc: Pick<
    DocumentSummary,
    | 'opportunityId'
    | 'opportunityName'
    | 'investmentId'
    | 'companyName'
    | 'sponsorId'
    | 'sponsorFundName'
  >,
): Subject {
  if (doc.opportunityId !== null && doc.opportunityName !== null) {
    return {
      text: doc.opportunityName,
      link: { to: '/pipeline/$id', params: { id: doc.opportunityId } },
    };
  }
  if (doc.investmentId !== null && doc.companyName !== null) {
    return {
      text: doc.companyName,
      link: { to: '/portfolio/$id', params: { id: doc.investmentId } },
    };
  }
  if (doc.sponsorFundName !== null) {
    return {
      text: doc.sponsorFundName,
      link: doc.sponsorId === null ? null : { to: '/sponsors/$id', params: { id: doc.sponsorId } },
    };
  }
  return { text: MISSING, link: null };
}

/** The first twelve hex characters of the content hash, enough to tell duplicates apart by eye. */
export function hashShort(hash: string): string {
  return hash.slice(0, 12);
}

/** "9.8 KB", "1.2 MB": the file size in plain units. */
export function sizeText(bytes: number): string {
  if (bytes < 1000) return `${bytes} B`;
  if (bytes < 1_000_000) return `${(bytes / 1000).toFixed(1)} KB`;
  return `${(bytes / 1_000_000).toFixed(1)} MB`;
}

/** How a document arrived: the folder of the store it was found in, or by hand. */
export function folderText(folder: string): string {
  return folder === UPLOADS_FOLDER ? 'Added by hand' : folder;
}

const FILE_KINDS: Record<DocumentFileEnding, string> = {
  pdf: 'a PDF',
  xlsx: 'an Excel workbook',
  docx: 'a Word document',
  pptx: 'a PowerPoint deck',
  csv: 'a CSV file',
};

type FileFacts = Pick<DocumentSummary, 'fileName' | 'pageCount'>;

/** The files a person may add as a document, and how large each may be, said before one is sent. */
export const FILES_TAKEN = `A PDF, an Excel, Word or PowerPoint file, or a CSV file, up to ${sizeWords(LARGEST_FILE_BYTES)}.`;

/** The browser's own reader shows it. */
export const isPdf = (doc: Pick<DocumentSummary, 'fileName'>): boolean =>
  documentFileEnding(doc.fileName) === 'pdf';

/** Why a document has no text to show, or null for one whose text can be asked for. */
export function noTextLine(doc: FileFacts): string | null {
  if (doc.pageCount !== null || isPdf(doc)) return null;
  const ending = documentFileEnding(doc.fileName);
  return `This is ${ending === null ? 'not a PDF' : FILE_KINDS[ending]}, and only the text of a PDF is shown here. Download it to read it.`;
}

/** Why the text of a PDF that was asked for is not one that can be shown, or null for any other failure. */
export const unreadLine = (error: unknown): string | null =>
  error instanceof ApiError && error.code === 'unreadable-document'
    ? `${error.message} Download it to read it.`
    : null;

/** How many documents a list shows: said as their number only when no more of them exist. */
export const countLine = (shown: number, more: boolean): string =>
  `${more ? 'The first ' : ''}${plural(shown, 'document')}`;

/** What came of a file a person added. Nothing here names what they may not open (SEC-5.3). */
export function addedLine({ document, alreadyHere }: DocumentAddResult): string {
  if (document === null) return 'This file is kept already, among documents you cannot open.';
  if (alreadyHere)
    return `This file was here already, as ${document.title}, and stays filed as it was.`;
  const added = `${document.title} is added to the documents.`;
  return document.reviewStatus === 'NeedsReview'
    ? `${added} Say on its page what kind of document it is.`
    : added;
}

/** Why a person is asked what a document is. */
export function whyAskedLine(doc: FileFacts): string {
  if (doc.pageCount === null && isPdf(doc))
    return 'This PDF could not be read, so nothing has said what it is.';
  // No model reads a document in the private portal: what it is, a person says.
  if (privateMode) return 'Nobody has said yet what it is.';
  // Of a file without pages its name was looked at, and the words a Word file or a deck opens with.
  return doc.pageCount === null
    ? 'Nothing in this file has said for certain what it is.'
    : 'The classifier was not sure.';
}

/** "97%" from a classifier's or an extractor's decimal confidence; the missing placeholder when there is none. */
export function confidenceText(value: string | null): string {
  return formatPct(value, 0);
}

/** "Jul 1, 2025" from an API timestamp: the day alone. */
export function dayOf(iso: string | null): string {
  return iso === null ? MISSING : formatDate(isoDayOf(iso));
}

/** What the address of a document may say: the page it is opened for. Anything else is dropped. */
export function parseDocumentSearch(search: Record<string, unknown>): { page?: number } {
  const page = typeof search.page === 'string' ? Number(search.page) : search.page;
  return typeof page === 'number' && Number.isInteger(page) && page >= 1 ? { page } : {};
}

/** What the address of Expected documents may say: the manager whose reminder it opens with. */
export function parseExpectedSearch(search: Record<string, unknown>): { manager?: string } {
  const manager = uuid.safeParse(search.manager);
  return manager.success ? { manager: manager.data } : {};
}

/** "quarterly report, period end": the keywords the classifier matched, or the placeholder. */
export function keywordsText(evidence: ClassifierEvidence): string {
  return evidence.keywords.length === 0 ? MISSING : evidence.keywords.join(', ');
}

/** The other candidates the classifier saw, by reason only (never a value), or the placeholder. */
export function candidatesText(evidence: ClassifierEvidence): string {
  return evidence.candidates.length === 0
    ? MISSING
    : evidence.candidates.map((c) => c.reason).join('; ');
}

/**
 * What a reviewer is asked to do with a capital account statement held for a person because the
 * position it names did not link, or its reference and its company name disagree (decision
 * 0023); null for any other document, and once the document is classified. Classified is final,
 * so the line says what leaving the position empty will do: a statement linked to no position is
 * read as a fund statement, and one the reference already linked keeps that position.
 */
export function statementHoldLine(
  doc: Pick<DocumentSummary, 'reviewStatus' | 'investmentId' | 'classifierEvidence'>,
): string | null {
  if (doc.reviewStatus !== 'NeedsReview') return null;
  const reason = doc.classifierEvidence.candidates
    .map((candidate) => candidate.reason)
    .find(isStatementHoldReason);
  if (reason === undefined) return null;
  const what =
    reason === STATEMENT_HOLD_REASONS.disagree
      ? 'The reference and the company named on this statement disagree.'
      : 'This statement names a position that did not link.';
  return doc.investmentId === null
    ? `${what} Choose the position, or leave it empty for a fund statement.`
    : `${what} Choose the position it is for; left empty, it keeps the one linked now.`;
}

/** The exact status phrases the probe and the journeys look for. */
export function indexResultText(result: DocumentIndexResult): string {
  return `Indexed ${result.indexed} documents, ${result.duplicates} duplicates, ${result.unchanged} unchanged`;
}

export function classifiedText(label: string): string {
  return `Classified as ${label}`;
}

export function generateResultText(result: ExpectedDocumentGenerateResult): string {
  const quarter = formatQuarter(result.periodEnd);
  if (result.created + result.existing === 0) return `${quarter}: nothing was held then`;
  return result.created === 0
    ? `${quarter} is followed already: ${plural(result.existing, 'document')}`
    : `${quarter} opened: ${plural(result.created, 'document')}`;
}

/** The longest link every common mail program takes whole. */
const MAIL_LINK_MAX = 1900;

/** A link that opens a new message in the person's own mail program; null when the text is too long for one. */
export function mailLink({
  to,
  subject,
  body,
}: {
  to: string | null;
  subject: string;
  body: string;
}): string | null {
  const address = (to ?? '').split('@').map(encodeURIComponent).join('@');
  const text = encodeURIComponent(body.replaceAll('\n', '\r\n'));
  const link = `mailto:${address}?subject=${encodeURIComponent(subject)}&body=${text}`;
  return link.length > MAIL_LINK_MAX ? null : link;
}

/** Roles that may issue a write, read from its route in the contract so no page keeps its own list. */
function routeRoles(method: 'POST', path: string): readonly string[] {
  return ROUTES.find((r) => r.method === method && r.path.endsWith(path))?.roles ?? [];
}

export const ADD_ROLES: readonly string[] = routeRoles('POST', '/v1/documents');
export const INDEX_ROLES: readonly string[] = routeRoles('POST', '/documents/index');
export const CLASSIFY_ROLES: readonly string[] = routeRoles('POST', '/documents/{id}/commands');
export const GENERATE_ROLES: readonly string[] = routeRoles('POST', '/expected-documents/generate');
export const REMIND_ROLES: readonly string[] = routeRoles('POST', '/expected-documents/reminders');

const holdsAny = (roles: readonly string[], allowed: readonly string[]): boolean =>
  roles.some((r) => allowed.includes(r));

export const mayAdd = (roles: readonly string[]): boolean => holdsAny(roles, ADD_ROLES);
export const mayIndex = (roles: readonly string[]): boolean => holdsAny(roles, INDEX_ROLES);
export const mayClassify = (roles: readonly string[]): boolean => holdsAny(roles, CLASSIFY_ROLES);
export const mayGenerate = (roles: readonly string[]): boolean => holdsAny(roles, GENERATE_ROLES);
export const mayRemind = (roles: readonly string[]): boolean => holdsAny(roles, REMIND_ROLES);

/** The classify form is offered on a NeedsReview document only (docs/18 section 6), to the roles the route allows. */
export function classifyOffered(
  roles: readonly string[],
  doc: Pick<DocumentSummary, 'reviewStatus'>,
): boolean {
  return mayClassify(roles) && doc.reviewStatus === 'NeedsReview';
}

export interface ClassifyForm {
  docType: string;
  opportunityId: string;
  investmentId: string;
  sponsorFundId: string;
  periodEnd: string;
  reason: string;
}

/** Why the form cannot be sent yet, or null: a type is required; a period end must be a calendar date. */
export function classifyProblem(form: ClassifyForm): string | null {
  if (form.docType === '') return 'Pick a document type.';
  const period = form.periodEnd.trim();
  if (period !== '' && !isCalendarDate(period)) return 'The period end must be a calendar date.';
  return null;
}

/** The strict command body: a link or a period left blank is left out, which keeps the classifier's. */
export function classifyBody(form: ClassifyForm): DocumentCommandBody {
  const reason = form.reason.trim();
  const period = form.periodEnd.trim();
  return {
    command: 'classify',
    docType: form.docType,
    ...(form.opportunityId === '' ? {} : { opportunityId: form.opportunityId }),
    ...(form.investmentId === '' ? {} : { investmentId: form.investmentId }),
    ...(form.sponsorFundId === '' ? {} : { sponsorFundId: form.sponsorFundId }),
    ...(period === '' ? {} : { periodEnd: period }),
    ...(reason === '' ? {} : { reason }),
  };
}

/** The older quarter to open, by default: the one before the first that is followed by itself. */
export function olderQuarter(followedFrom: string | null | undefined): string {
  return followedFrom === null || followedFrom === undefined
    ? ''
    : previousQuarterEnd(followedFrom);
}

/** Why a quarter cannot be opened, or null: the date must be a quarter end, before those followed. */
export function quarterEndProblem(text: string, followedFrom: string | null): string | null {
  const date = text.trim();
  if (date === '') return 'Pick a quarter end.';
  if (!isQuarterEnd(date))
    return 'The date must be a quarter end (March 31, June 30, September 30 or December 31).';
  if (followedFrom !== null && date >= followedFrom)
    return 'This quarter is followed by itself, from the day after it ends.';
  return null;
}

/** A date filter is applied once it is a whole calendar date; anything else leaves the filter off. */
export function dateFilter(text: string): string | undefined {
  const date = text.trim();
  return isCalendarDate(date) ? date : undefined;
}

/** "45 days before due", "16 days past due", "received 3 days after due": the age in words for the cell's title. */
export function ageTitle(row: Pick<ExpectedDocument, 'ageDays' | 'status'>): string {
  const n = Math.abs(row.ageDays);
  const days = n === 1 ? '1 day' : `${n} days`;
  if (row.status === 'received')
    return row.ageDays <= 0 ? `Received ${days} before due` : `Received ${days} after due`;
  return row.ageDays < 0
    ? `${days} before due`
    : row.ageDays === 0
      ? 'Due today'
      : `${days} past due`;
}
