import { describe, expect, it } from 'vitest';
import { documentCommandBody, expectedDocumentGenerateBody, ROUTES } from '@pb/contracts';
import { STATEMENT_HOLD_REASONS } from '@pb/validation';
import { clearTaxonomyLabels, registerTaxonomyLabels } from '../../lib/format.js';
import { POSITION_ID } from '../../test/fixtures-valuations.js';
import {
  ageTitle,
  candidatesText,
  CLASSIFY_ROLES,
  classifiedText,
  classifyBody,
  classifyOffered,
  classifyProblem,
  confidenceText,
  dateFilter,
  dayOf,
  docTypeLabel,
  docTypeOptions,
  ADD_ROLES,
  EXPECTED_STATUSES,
  expectedWord,
  folderText,
  GENERATE_ROLES,
  followedText,
  generateResultText,
  hashShort,
  INDEX_ROLES,
  indexResultText,
  isExpectedStatus,
  isPdf,
  isReviewStatus,
  keywordsText,
  mailLink,
  mayAdd,
  mayClassify,
  mayGenerate,
  mayIndex,
  mayRemind,
  noTextLine,
  olderQuarter,
  parseDocumentSearch,
  parseExpectedSearch,
  quarterEndProblem,
  REMIND_ROLES,
  REVIEW_STATUSES,
  reviewWord,
  sizeText,
  statementHoldLine,
  subjectOf,
  whyAskedLine,
} from './documents.js';
import {
  CONTENT_HASH,
  DEAL,
  docTypeTaxonomyFixture,
  documentFixture,
  expectedDocumentFixture,
  memoFixture,
  scanFixture,
  statementFixture,
} from './fixtures.js';

describe('documents helpers', () => {
  it('reads the statuses from the contract and recognizes them', () => {
    expect(REVIEW_STATUSES).toEqual(['Received', 'Classified', 'NeedsReview', 'Duplicate']);
    expect(EXPECTED_STATUSES).toEqual(['expected', 'received', 'late', 'missing']);
    expect(isReviewStatus('NeedsReview')).toBe(true);
    expect(isReviewStatus('needs_review')).toBe(false);
    expect(isExpectedStatus('late')).toBe(true);
    expect(isExpectedStatus('Late')).toBe(false);
  });

  it('words each status beside the shared tone of lib/states, never colour alone', () => {
    expect(reviewWord('NeedsReview')).toBe('Needs review');
    expect(expectedWord('missing')).toBe('Missing');
  });

  it('labels a document type from the taxonomy, with the placeholder when untyped', () => {
    clearTaxonomyLabels();
    expect(docTypeLabel('doc_type.quarterly_financials')).toBe('Quarterly financials');
    expect(docTypeLabel(null)).toBe('-');
    registerTaxonomyLabels([{ code: 'doc_type.k1', label: 'K-1' }]);
    expect(docTypeLabel('doc_type.k1')).toBe('K-1');
    clearTaxonomyLabels();
  });

  it('lists the active doc_type terms in the taxonomy order, or nothing before it loads', () => {
    expect(docTypeOptions(undefined)).toEqual([]);
    expect(docTypeOptions(docTypeTaxonomyFixture()).map((t) => t.label)).toEqual([
      'Quarterly financials',
      'Capital call',
      'Capital account statement',
      'Other',
    ]);
  });

  it('names what a document is about: the deal, the position, else the fund, else nothing', () => {
    expect(subjectOf(memoFixture())).toEqual({
      text: DEAL.name,
      link: { to: '/pipeline/$id', params: { id: DEAL.id } },
    });
    expect(subjectOf(documentFixture())).toEqual({
      text: 'Meridian Data Partners',
      link: { to: '/portfolio/$id', params: { id: documentFixture().investmentId } },
    });
    expect(subjectOf(statementFixture())).toEqual({
      text: 'Kelpwood Fund IV',
      link: { to: '/sponsors/$id', params: { id: statementFixture().sponsorId } },
    });
    expect(subjectOf(statementFixture({ sponsorId: null }))).toEqual({
      text: 'Kelpwood Fund IV',
      link: null,
    });
    expect(subjectOf(scanFixture())).toEqual({ text: '-', link: null });
  });

  it('says how a document arrived, and what a file is whose text is not shown', () => {
    expect(folderText('inbox')).toBe('inbox');
    expect(folderText('uploads')).toBe('Added by hand');
    // The index reads whatever it finds, so a page count says more than the name does.
    expect(noTextLine({ fileName: 'scan', pageCount: 3 })).toBeNull();
    // A PDF the reader refused is asked for all the same: the answer says why it was refused.
    expect(noTextLine({ fileName: 'Statement.PDF', pageCount: null })).toBeNull();
    expect(isPdf({ fileName: 'Statement.PDF' })).toBe(true);
    const line = (fileName: string): string => noTextLine({ fileName, pageCount: null }) ?? '';
    expect(line('Marks.xlsx')).toContain('This is an Excel workbook, and only the text of a PDF');
    expect(line('Deck.pptx')).toContain('a PowerPoint deck');
    expect(line('Flows.csv')).toContain('a CSV file');
    expect(line('notes')).toContain('This is not a PDF, and');
  });

  it('says why a person is asked what a document is', () => {
    expect(whyAskedLine({ fileName: 'scan.pdf', pageCount: 2 })).toBe(
      'The classifier was not sure.',
    );
    expect(whyAskedLine({ fileName: 'locked.pdf', pageCount: null })).toContain(
      'could not be read',
    );
    expect(whyAskedLine({ fileName: 'letter.docx', pageCount: null })).toBe(
      'Nothing in this file has said for certain what it is.',
    );
  });

  it('shortens the hash, sizes the file and shows the confidence as a percentage', () => {
    expect(hashShort(CONTENT_HASH)).toBe('a3f1c9d2e4b5');
    expect(sizeText(512)).toBe('512 B');
    expect(sizeText(9_814)).toBe('9.8 KB');
    expect(sizeText(1_250_000)).toBe('1.3 MB');
    expect(confidenceText('0.9700')).toBe('97%');
    expect(confidenceText('0.3')).toBe('30%');
    expect(confidenceText(null)).toBe('-');
    expect(dayOf('2025-07-01T09:15:00.000Z')).toBe('Jul 1, 2025');
    expect(dayOf(null)).toBe('-');
  });

  it('writes the evidence by keyword and the candidates by reason only', () => {
    expect(keywordsText({ keywords: ['quarterly report', 'period end'], candidates: [] })).toBe(
      'quarterly report, period end',
    );
    expect(keywordsText({ keywords: [], candidates: [] })).toBe('-');
    expect(candidatesText({ keywords: [], candidates: [{ reason: 'near miss' }] })).toBe(
      'near miss',
    );
    expect(candidatesText({ keywords: [], candidates: [] })).toBe('-');
  });

  it('says what to choose for a statement held because its position did not link', () => {
    const held = (reason: string, investmentId: string | null, reviewStatus = 'NeedsReview') =>
      statementHoldLine({
        reviewStatus: reviewStatus as 'NeedsReview' | 'Classified',
        investmentId,
        classifierEvidence: {
          keywords: [],
          candidates: [{ reason }, { reason: 'classifier suggestion: doc_type.other' }],
        },
      });
    const { notLinked, disagree } = STATEMENT_HOLD_REASONS;
    // Linked to no position: empty means a fund statement.
    expect(held(notLinked, null)).toBe(
      'This statement names a position that did not link. Choose the position, or leave it empty for a fund statement.',
    );
    // The reference already linked a position, which a blank keeps: Classified is final.
    expect(held(disagree, POSITION_ID.meridian)).toBe(
      'The reference and the company named on this statement disagree. Choose the position it is for; left empty, it keeps the one linked now.',
    );
    expect(held(notLinked, POSITION_ID.meridian)).toBe(
      'This statement names a position that did not link. Choose the position it is for; left empty, it keeps the one linked now.',
    );
    // Any other reason, and a document a person has classified, carry no line.
    expect(held('suggested doc_type.other below the threshold', null)).toBeNull();
    expect(held(notLinked, null, 'Classified')).toBeNull();
    expect(statementHoldLine(scanFixture())).toBeNull();
  });

  it('writes the exact status phrases', () => {
    expect(indexResultText({ indexed: 77, duplicates: 1, unchanged: 0 })).toBe(
      'Indexed 77 documents, 1 duplicates, 0 unchanged',
    );
    expect(classifiedText('Quarterly financials')).toBe('Classified as Quarterly financials');
    const opened = (created: number, existing: number): string =>
      generateResultText({ periodEnd: '2024-12-31', created, existing });
    expect(opened(18, 0)).toBe('Q4 2024 opened: 18 documents');
    expect(opened(1, 0)).toBe('Q4 2024 opened: 1 document');
    expect(opened(0, 18)).toBe('Q4 2024 is followed already: 18 documents');
    expect(opened(0, 0)).toBe('Q4 2024: nothing was held then');
  });

  it('reads the roles of each write from the contract routes', () => {
    const roles = (path: string): readonly string[] =>
      ROUTES.find((r) => r.method === 'POST' && r.path.endsWith(path))?.roles ?? [];
    expect(INDEX_ROLES).toEqual(roles('/documents/index'));
    expect(INDEX_ROLES).toEqual(['operations']);
    expect(CLASSIFY_ROLES).toEqual(roles('/documents/{id}/commands'));
    expect(CLASSIFY_ROLES).toEqual(['deal_team', 'operations']);
    expect(GENERATE_ROLES).toEqual(['operations']);
    expect(REMIND_ROLES).toEqual(roles('/expected-documents/reminders'));
    expect(REMIND_ROLES).toEqual(['operations', 'deal_team']);
    expect(mayRemind(['deal_team'])).toBe(true);
    expect(mayRemind(['viewer', 'auditor'])).toBe(false);
    expect(mayIndex(['operations', 'viewer'])).toBe(true);
    expect(mayIndex(['deal_team'])).toBe(false);
    expect(ADD_ROLES).toEqual(['deal_team', 'operations']);
    expect(mayAdd(['deal_team', 'approver'])).toBe(true);
    expect(mayAdd(['viewer'])).toBe(false);
    expect(mayClassify(['deal_team'])).toBe(true);
    expect(mayClassify(['viewer'])).toBe(false);
    expect(mayGenerate(['operations'])).toBe(true);
    expect(mayGenerate(['approver'])).toBe(false);
  });

  it('offers the classify form on a NeedsReview document only, to the roles the route allows', () => {
    expect(classifyOffered(['operations'], scanFixture())).toBe(true);
    expect(classifyOffered(['deal_team'], scanFixture())).toBe(true);
    expect(classifyOffered(['viewer'], scanFixture())).toBe(false);
    expect(classifyOffered(['operations'], documentFixture())).toBe(false);
    expect(classifyOffered(['operations'], documentFixture({ reviewStatus: 'Received' }))).toBe(
      false,
    );
  });

  it('refuses a classify form without a type or with a period that is not a date', () => {
    const form = {
      docType: '',
      opportunityId: '',
      investmentId: '',
      sponsorFundId: '',
      periodEnd: '',
      reason: '',
    };
    expect(classifyProblem(form)).toBe('Pick a document type.');
    expect(classifyProblem({ ...form, docType: 'doc_type.other' })).toBeNull();
    expect(classifyProblem({ ...form, docType: 'doc_type.other', periodEnd: '2025-06' })).toBe(
      'The period end must be a calendar date.',
    );
    expect(
      classifyProblem({ ...form, docType: 'doc_type.other', periodEnd: '2025-06-30' }),
    ).toBeNull();
  });

  it('builds the strict command body, leaving out what was left blank', () => {
    const minimal = classifyBody({
      docType: 'doc_type.other',
      opportunityId: '',
      investmentId: '',
      sponsorFundId: '',
      periodEnd: '',
      reason: '  ',
    });
    expect(minimal).toEqual({ command: 'classify', docType: 'doc_type.other' });
    expect(() => documentCommandBody.parse(minimal)).not.toThrow();
    const full = classifyBody({
      docType: 'doc_type.quarterly_financials',
      opportunityId: '',
      investmentId: documentFixture().investmentId ?? '',
      sponsorFundId: documentFixture().sponsorFundId ?? '',
      periodEnd: ' 2025-06-30 ',
      reason: 'The letterhead names the company',
    });
    expect(full).toEqual({
      command: 'classify',
      docType: 'doc_type.quarterly_financials',
      investmentId: documentFixture().investmentId,
      sponsorFundId: documentFixture().sponsorFundId,
      periodEnd: '2025-06-30',
      reason: 'The letterhead names the company',
    });
    expect(() => documentCommandBody.parse(full)).not.toThrow();
    const ofDeal = classifyBody({
      docType: 'doc_type.other',
      opportunityId: DEAL.id,
      investmentId: '',
      sponsorFundId: '',
      periodEnd: '',
      reason: '',
    });
    expect(ofDeal).toEqual({
      command: 'classify',
      docType: 'doc_type.other',
      opportunityId: DEAL.id,
    });
    expect(() => documentCommandBody.parse(ofDeal)).not.toThrow();
  });

  it('takes the page a document is opened for from its address, and nothing else', () => {
    expect(parseDocumentSearch({ page: 3 })).toEqual({ page: 3 });
    expect(parseDocumentSearch({ page: '3', view: 'all' })).toEqual({ page: 3 });
    for (const page of [undefined, null, '', 'three', 0, -1, 1.5, '1.5', true, [2], Infinity])
      expect(parseDocumentSearch({ page }), String(page)).toEqual({});
  });

  it('opens Expected documents on the reminder to one manager, and on none for anything else', () => {
    const manager = '0197a000-0000-7000-8000-0000000000c1';
    expect(parseExpectedSearch({ manager, view: 'all' })).toEqual({ manager });
    for (const other of [undefined, null, '', 'Kelpwood', 3, [manager], `${manager}x`])
      expect(parseExpectedSearch({ manager: other }), String(other)).toEqual({});
  });

  it('offers the quarter before the first one followed, and opens a quarter end from before that only', () => {
    expect(olderQuarter('2025-03-31')).toBe('2024-12-31');
    expect(olderQuarter(null)).toBe('');
    expect(olderQuarter(undefined)).toBe('');
    expect(quarterEndProblem('', '2025-03-31')).toBe('Pick a quarter end.');
    expect(quarterEndProblem('2024-12-15', '2025-03-31')).toBe(
      'The date must be a quarter end (March 31, June 30, September 30 or December 31).',
    );
    expect(quarterEndProblem(' 2024-12-31 ', '2025-03-31')).toBeNull();
    for (const followed of ['2025-03-31', '2025-06-30'])
      expect(quarterEndProblem(followed, '2025-03-31')).toBe(
        'This quarter is followed by itself, from the day after it ends.',
      );
    // Nothing on record yet: no quarter is followed, and none is refused for being so.
    expect(quarterEndProblem('2024-12-31', null)).toBeNull();
    expect(() => expectedDocumentGenerateBody.parse({ periodEnd: '2024-12-31' })).not.toThrow();
  });

  it('says from which quarter on they are followed, or what starts them', () => {
    expect(followedText('2025-03-31')).toBe(
      'Every quarter is followed from the day after it ends, beginning with Q1 2025.',
    );
    expect(followedText(null)).toBe(
      'A quarter is followed from the day after it ends, once an investment or a commitment is on record.',
    );
  });

  it('writes a link that opens the text in the mail program, with nothing in it that ends the link early', () => {
    const link = mailLink({
      to: 'wren.alder+reports@kelpwood.example',
      subject: 'Outstanding: 2 documents & a form',
      body: 'Dear Wren,\n\nMeridian, Q2 2025?\n100% of it.',
    });
    expect(link).not.toBeNull();
    const url = new URL(link ?? '');
    expect(url.protocol).toBe('mailto:');
    expect(decodeURIComponent(url.pathname)).toBe('wren.alder+reports@kelpwood.example');
    expect([...new URLSearchParams(url.search.replaceAll('+', '%2B'))]).toEqual([
      ['subject', 'Outstanding: 2 documents & a form'],
      ['body', 'Dear Wren,\r\n\r\nMeridian, Q2 2025?\r\n100% of it.'],
    ]);
    // Without a contact the person fills the address in themselves.
    expect(mailLink({ to: null, subject: 'S', body: 'B' })).toBe('mailto:?subject=S&body=B');
    // A text too long for a link is copied: half of it in a mail would be worse than none.
    expect(mailLink({ to: null, subject: 'S', body: 'x'.repeat(2_000) })).toBeNull();
  });

  it('applies a date filter once it is a whole calendar date', () => {
    expect(dateFilter('')).toBeUndefined();
    expect(dateFilter('2025-06')).toBeUndefined();
    expect(dateFilter('2025-06-30')).toBe('2025-06-30');
  });

  it('says the age in words for the cell title', () => {
    expect(ageTitle(expectedDocumentFixture({ status: 'expected', ageDays: -45 }))).toBe(
      '45 days before due',
    );
    expect(ageTitle(expectedDocumentFixture({ status: 'late', ageDays: 16 }))).toBe(
      '16 days past due',
    );
    expect(ageTitle(expectedDocumentFixture({ status: 'late', ageDays: 1 }))).toBe(
      '1 day past due',
    );
    expect(ageTitle(expectedDocumentFixture({ status: 'missing', ageDays: 0 }))).toBe('Due today');
    expect(ageTitle(expectedDocumentFixture({ status: 'received', ageDays: -3 }))).toBe(
      'Received 3 days before due',
    );
    expect(ageTitle(expectedDocumentFixture({ status: 'received', ageDays: 2 }))).toBe(
      'Received 2 days after due',
    );
  });
});
