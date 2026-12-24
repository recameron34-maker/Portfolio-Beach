import { Fragment, useCallback, useEffect, useId, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Link, useParams, useSearch } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { Button, Dropdown, Input, Label, Option } from '@fluentui/react-components';
import type { DocumentDetail, DocumentPages } from '@pb/contracts';
import { ApiError } from '../../api/client.js';
import { previewMode, privateMode } from '../../app/env.js';
import { describeActionError, useClassifyDocument } from '../../app/mutations.js';
import {
  documentPagesQuery,
  documentQuery,
  everyInvestmentQuery,
  fetchDocumentPaper,
  LIST_LIMIT,
  meQuery,
  sponsorQuery,
  sponsorsQuery,
  taxonomyQuery,
} from '../../app/queries.js';
import { codeWords } from '../../components/plain-words.js';
import { UnavailableState } from '../../components/UnavailableState.js';
import { useReducedMotion } from '../../components/motion.js';
import {
  Badge,
  Breadcrumbs,
  Card,
  ErrorState,
  KeyValueTable,
  PageHeader,
  PageSkeleton,
  RowsSkeleton,
  SectionHeader,
  SimulatedBadge,
} from '../../components/ui.js';
import { ActionStatus } from '../../components/WorkflowActions.js';
import { formatDate, MISSING, plural } from '../../lib/format.js';
import { reviewStatusTone, runStateTone, runStateWord } from '../../lib/states.js';
import { resultSuffix, useActionLog } from '../../lib/workflow.js';
import type { ActionLog } from '../../lib/workflow.js';
import { PaperBeside } from '../book/Paper.js';
import { everyOpportunityQuery } from '../pipeline/api.js';
import {
  candidatesText,
  CLASSIFY_READ_ONLY,
  classifiedText,
  classifyBody,
  classifyOffered,
  classifyProblem,
  confidenceText,
  dayOf,
  docTypeLabel,
  docTypeOptions,
  folderText,
  hashShort,
  isPdf,
  keywordsText,
  mayClassify,
  noTextLine,
  unreadLine,
  reviewWord,
  sizeText,
  statementHoldLine,
  subjectOf,
  whyAskedLine,
} from './documents.js';
import type { ClassifyForm } from './documents.js';
import { FileActions } from './FileActions.js';
import { OtherPapers } from './OtherPapers.js';
import { REPLACED } from './other-papers.js';
import { ReadFromIt } from './ReadFromIt.js';
import { RecordComments } from '../work/Comments.js';
import './documents.css';

/** The candidate the API writes for the classifier's own suggestion: "classifier suggestion: <code>". */
const SUGGESTION = /^classifier suggestion: (\S+)$/;

/**
 * The classifier's candidates as a reader says them: its suggestion as "Suggested type: Other",
 * and a code inside any other reason by its label.
 */
function readableEvidence(
  evidence: DocumentDetail['classifierEvidence'],
): DocumentDetail['classifierEvidence'] {
  return {
    ...evidence,
    candidates: evidence.candidates.map((c) => {
      const suggested = SUGGESTION.exec(c.reason);
      return {
        ...c,
        reason:
          suggested === null
            ? codeWords(c.reason)
            : `Suggested type: ${docTypeLabel(suggested[1] ?? null)}`,
      };
    }),
  };
}

/** Where a document's page sits: under the hub. */
const CRUMBS = [{ label: 'Documents', to: '/documents' }];

/** The deal, the position or the fund the document is linked to, as links where the reader may follow them. */
function Links({ doc }: { doc: DocumentDetail }): ReactNode {
  const subject = subjectOf(doc);
  const fund =
    doc.investmentId !== null && doc.sponsorFundName !== null ? doc.sponsorFundName : null;
  return (
    <span className="pb-documents-links">
      {subject.link === null ? (
        <span>{subject.text}</span>
      ) : (
        <Link to={subject.link.to} params={subject.link.params}>
          {subject.text}
        </Link>
      )}
      {doc.investmentNumber === null ? null : (
        <span className="pb-key">{doc.investmentNumber}</span>
      )}
      {fund === null ? null : doc.sponsorId === null ? (
        <span>{fund}</span>
      ) : (
        <Link to="/sponsors/$id" params={{ id: doc.sponsorId }}>
          {fund}
        </Link>
      )}
    </span>
  );
}

/** Who, or what, named the type: a person, or the words of the document itself. */
function namedBy(doc: DocumentDetail): string {
  if (doc.classifiedAt === null) return MISSING;
  const day = dayOf(doc.classifiedAt);
  if (doc.classifiedBy !== null) return `${doc.classifiedBy}, ${day}`;
  const { keywords } = doc.classifierEvidence;
  return keywords.length === 0 ? `Its name. ${day}` : `Its text: ${keywords.join(', ')}. ${day}`;
}

/** The private portal: where the file came from and what named its type, in a person's words. */
function FileFactsCard({ doc }: { doc: DocumentDetail }): ReactNode {
  return (
    <Card testId="document-detail">
      <SectionHeader>About this file</SectionHeader>
      <KeyValueTable
        label="About this file"
        rows={[
          { label: 'File name', value: doc.fileName },
          { label: 'How it came in', value: folderText(doc.folder) },
          { label: 'Size', value: sizeText(doc.sizeBytes) },
          { label: 'Pages', value: doc.pageCount === null ? MISSING : String(doc.pageCount) },
          { label: 'Added', value: dayOf(doc.indexedAt) },
          { label: 'Type named by', value: namedBy(doc) },
        ]}
      />
    </Card>
  );
}

/** The store's metadata and what the classifier found; never the document's own content. */
function MetadataCard({ doc }: { doc: DocumentDetail }): ReactNode {
  return (
    <Card testId="document-detail">
      <SectionHeader>Metadata</SectionHeader>
      <KeyValueTable
        label="Document metadata"
        rows={[
          { label: 'File name', value: doc.fileName },
          { label: 'Folder', value: folderText(doc.folder) },
          {
            label: 'Content hash',
            value: (
              <span className="pb-key" title={doc.contentHash}>
                {hashShort(doc.contentHash)}
              </span>
            ),
          },
          { label: 'Size', value: sizeText(doc.sizeBytes) },
          { label: 'Pages', value: doc.pageCount === null ? MISSING : String(doc.pageCount) },
          { label: 'Received', value: dayOf(doc.receivedAt) },
          { label: 'Indexed', value: dayOf(doc.indexedAt) },
          { label: 'Confidence', value: confidenceText(doc.classificationConfidence) },
          { label: 'Evidence keywords', value: keywordsText(doc.classifierEvidence) },
          { label: 'Candidates', value: candidatesText(readableEvidence(doc.classifierEvidence)) },
          {
            label: 'Classified by',
            value:
              doc.classifiedAt === null
                ? MISSING
                : `${doc.classifiedBy ?? 'the classifier'}, ${dayOf(doc.classifiedAt)}`,
          },
          { label: 'Confidentiality', value: doc.confidentiality },
          {
            label: 'Latest run',
            value:
              doc.latestRun === null ? (
                MISSING
              ) : (
                <Link to="/documents/extraction/$id" params={{ id: doc.latestRun.id }}>
                  <Badge tone={runStateTone(doc.latestRun.state)}>
                    {runStateWord(doc.latestRun.state)}
                  </Badge>
                </Link>
              ),
          },
        ]}
      />
    </Card>
  );
}

/** The original this item repeats, and the other items that repeat it (same content hash). */
function DuplicatesCard({ doc }: { doc: DocumentDetail }): ReactNode {
  if (doc.duplicateOfId === null && doc.duplicates.length === 0) return null;
  return (
    <Card testId="document-duplicates">
      <SectionHeader
        aside={doc.duplicates.length === 0 ? undefined : plural(doc.duplicates.length, 'copy')}
      >
        Duplicates
      </SectionHeader>
      {doc.duplicateOfId === null ? null : (
        <p className="pb-meta">
          The same {privateMode ? 'file was added' : 'bytes were indexed'} before:{' '}
          <Link to="/documents/$id" params={{ id: doc.duplicateOfId }}>
            open the original
          </Link>
          . This copy carries the original&apos;s links and is not classified on its own.
        </p>
      )}
      {doc.duplicates.length === 0 ? null : (
        <ul className="pb-documents-duplicates" aria-label="Duplicates">
          {doc.duplicates.map((d) => (
            <li key={d.id}>
              <Link to="/documents/$id" params={{ id: d.id }}>
                {d.fileName}
              </Link>
              <span className="pb-meta">{folderText(d.folder)}</span>
              <span className="pb-meta">
                {privateMode ? 'Added' : 'Indexed'} {dayOf(d.indexedAt)}
              </span>
              <Badge tone={reviewStatusTone(d.reviewStatus)}>{reviewWord(d.reviewStatus)}</Badge>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

/** The lines of one page as the reader returned them, with a selector for the page. */
function PagesView({ pages, start }: { pages: DocumentPages; start: number | null }): ReactNode {
  const selectId = useId();
  const reduced = useReducedMotion();
  // A page it does not have is the first one, as no page is.
  const [number, setNumber] = useState(start ?? pages.pages[0]?.number ?? 1);
  // Once the reader picks another page, the new page's text fades in where the old one was.
  const [swapped, setSwapped] = useState(false);
  const page = pages.pages.find((p) => p.number === number) ?? pages.pages[0];
  if (page === undefined) {
    return <p className="pb-meta">The reader found no page in this document.</p>;
  }
  return (
    <>
      <div className="pb-documents-page-select">
        <div className="pb-field">
          <Label htmlFor={selectId}>Page</Label>
          <Dropdown
            id={selectId}
            className="pb-documents-filter"
            value={`Page ${page.number} of ${pages.pageCount}`}
            selectedOptions={[String(page.number)]}
            onOptionSelect={(_e, d) => {
              const n = Number(d.optionValue);
              if (Number.isInteger(n) && n >= 1) {
                setSwapped(!reduced && n !== page.number);
                setNumber(n);
              }
            }}
          >
            {pages.pages.map((p) => (
              <Option key={p.number} value={String(p.number)} text={`Page ${p.number}`}>
                Page {p.number}
              </Option>
            ))}
          </Dropdown>
        </div>
        <span className="pb-meta">{plural(page.lines.length, 'line')}</span>
      </div>
      <pre
        key={page.number}
        className={swapped ? 'pb-documents-page pb-swap-in' : 'pb-documents-page'}
        tabIndex={0}
        aria-label={`Text of page ${page.number}`}
        data-testid="document-page-text"
      >
        {page.lines.join('\n')}
      </pre>
    </>
  );
}

/** The document's text page by page, read from the store on demand (audited); a file the reader refuses says so. */
function PagesCard({ doc, start }: { doc: DocumentDetail; start: number | null }): ReactNode {
  const other = noTextLine(doc);
  const q = useQuery({ ...documentPagesQuery(doc.id), enabled: other === null });
  const without = other ?? unreadLine(q.error);
  return (
    <Card testId="document-pages">
      <SectionHeader aside={doc.pageCount === null ? undefined : plural(doc.pageCount, 'page')}>
        Pages
      </SectionHeader>
      {without !== null ? (
        <p className="pb-meta" data-testid="document-no-text">
          {without}
        </p>
      ) : q.isPending ? (
        <RowsSkeleton rows={4} label="Loading the document's text" />
      ) : q.isError ? (
        <UnavailableState
          inline
          error={q.error}
          subject="The document's text"
          testId="document-pages-unavailable"
        />
      ) : (
        <PagesView pages={q.data} start={start} />
      )}
    </Card>
  );
}

/** A link left as it is: the one the classifier found, or, in the private portal, the one it has. */
const KEEP_LINK = privateMode ? 'Keep the one it has' : "Keep the classifier's";

/**
 * Deal team and operations: name the type and the links of a NeedsReview document (docs/18
 * section 6). A link left blank keeps what the classifier found; the sponsor fund is picked
 * through its sponsor. A document belongs to a deal or to a position or a fund, so naming one
 * clears the other. The reason goes to the audit trail.
 */
function ClassifyCard({ doc, log }: { doc: DocumentDetail; log: ActionLog }): ReactNode {
  const typeId = useId();
  const dealId = useId();
  const investmentId = useId();
  const sponsorId = useId();
  const fundId = useId();
  const periodId = useId();
  const reasonId = useId();
  const taxonomy = useQuery(taxonomyQuery);
  const deals = useQuery(everyOpportunityQuery);
  const investments = useQuery(everyInvestmentQuery({ limit: LIST_LIMIT }));
  const sponsors = useQuery(sponsorsQuery);
  const [sponsor, setSponsor] = useState(doc.sponsorId ?? '');
  const sponsorDetail = useQuery({ ...sponsorQuery(sponsor), enabled: sponsor !== '' });
  const [form, setForm] = useState<ClassifyForm>({
    docType: '',
    opportunityId: '',
    investmentId: '',
    sponsorFundId: '',
    periodEnd: '',
    reason: '',
  });
  const classify = useClassifyDocument();
  const hold = statementHoldLine(doc);
  const problem = classifyProblem(form);
  const busy = classify.isPending;
  const types = docTypeOptions(taxonomy.data);
  const positions = [...(investments.data?.items ?? [])].sort((a, b) =>
    a.investmentNumber.localeCompare(b.investmentNumber),
  );
  const funds = sponsorDetail.data?.funds ?? [];
  const openDeals = (deals.data?.items ?? [])
    .filter((o) => o.stage !== 'Passed')
    .sort((a, b) => a.name.localeCompare(b.name));
  const investmentLabel = (id: string): string => {
    const p = positions.find((i) => i.id === id);
    return p === undefined ? '' : `${p.investmentNumber} ${p.companyName}`;
  };

  const submit = (): void => {
    if (problem !== null) return;
    classify.mutate(
      { id: doc.id, body: classifyBody(form) },
      {
        onSuccess: (updated) =>
          log.record('good', `${classifiedText(docTypeLabel(updated.docType))} ${resultSuffix()}`),
        onError: (error) => log.record('bad', `Classify: ${describeActionError(error)}`),
      },
    );
  };

  return (
    <Card testId="document-classify">
      <SectionHeader>Classify</SectionHeader>
      {hold === null ? null : (
        <p className="pb-notice" data-testid="document-statement-hold">
          {hold}
        </p>
      )}
      <p className="pb-meta">
        {hold === null ? `${whyAskedLine(doc)} ` : null}
        Name the type, what the document is about (a deal, or a position or a sponsor fund) and its
        period; a link left blank keeps{' '}
        {privateMode ? 'the one it has now' : 'what the classifier found'}. The decision is audited
        with your reason.
      </p>
      <form
        className="pb-documents-form"
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <div className="pb-field">
          <Label htmlFor={typeId} required>
            Document type
          </Label>
          <Dropdown
            id={typeId}
            className="pb-documents-filter"
            placeholder="Pick a type"
            value={form.docType === '' ? '' : docTypeLabel(form.docType)}
            selectedOptions={[form.docType]}
            disabled={busy}
            onOptionSelect={(_e, d) => setForm({ ...form, docType: d.optionValue ?? '' })}
          >
            {types.map((t) => (
              <Option key={t.code} value={t.code}>
                {t.label}
              </Option>
            ))}
          </Dropdown>
        </div>
        <div className="pb-field">
          <Label htmlFor={dealId}>Deal</Label>
          <Dropdown
            id={dealId}
            className="pb-documents-search"
            placeholder={KEEP_LINK}
            value={openDeals.find((o) => o.id === form.opportunityId)?.name ?? ''}
            selectedOptions={[form.opportunityId]}
            disabled={busy}
            onOptionSelect={(_e, d) =>
              setForm({
                ...form,
                opportunityId: d.optionValue ?? '',
                investmentId: '',
                sponsorFundId: '',
              })
            }
          >
            <Option value="">{KEEP_LINK}</Option>
            {openDeals.map((o) => (
              <Option key={o.id} value={o.id}>
                {o.name}
              </Option>
            ))}
          </Dropdown>
        </div>
        <div className="pb-field">
          <Label htmlFor={investmentId}>Investment</Label>
          <Dropdown
            id={investmentId}
            className="pb-documents-search"
            placeholder={KEEP_LINK}
            value={investmentLabel(form.investmentId)}
            selectedOptions={[form.investmentId]}
            disabled={busy}
            onOptionSelect={(_e, d) =>
              setForm({ ...form, investmentId: d.optionValue ?? '', opportunityId: '' })
            }
          >
            <Option value="">{KEEP_LINK}</Option>
            {positions.map((p) => (
              <Option key={p.id} value={p.id} text={`${p.investmentNumber} ${p.companyName}`}>
                {p.investmentNumber} {p.companyName}
              </Option>
            ))}
          </Dropdown>
        </div>
        <div className="pb-field">
          <Label htmlFor={sponsorId}>Sponsor</Label>
          <Dropdown
            id={sponsorId}
            className="pb-documents-filter"
            placeholder="Pick a sponsor"
            value={sponsors.data?.items.find((s) => s.id === sponsor)?.name ?? ''}
            selectedOptions={[sponsor]}
            disabled={busy}
            onOptionSelect={(_e, d) => {
              setSponsor(d.optionValue ?? '');
              setForm({ ...form, sponsorFundId: '' });
            }}
          >
            <Option value="">Pick a sponsor</Option>
            {(sponsors.data?.items ?? []).map((s) => (
              <Option key={s.id} value={s.id}>
                {s.name}
              </Option>
            ))}
          </Dropdown>
        </div>
        <div className="pb-field">
          <Label htmlFor={fundId}>Sponsor fund</Label>
          <Dropdown
            id={fundId}
            className="pb-documents-filter"
            placeholder={sponsor === '' ? 'Pick a sponsor first' : KEEP_LINK}
            value={funds.find((f) => f.id === form.sponsorFundId)?.name ?? ''}
            selectedOptions={[form.sponsorFundId]}
            disabled={busy || sponsor === ''}
            onOptionSelect={(_e, d) =>
              setForm({ ...form, sponsorFundId: d.optionValue ?? '', opportunityId: '' })
            }
          >
            <Option value="">{KEEP_LINK}</Option>
            {funds.map((f) => (
              <Option key={f.id} value={f.id}>
                {f.name}
              </Option>
            ))}
          </Dropdown>
        </div>
        <div className="pb-field">
          <Label htmlFor={periodId}>Period end</Label>
          <Input
            id={periodId}
            type="date"
            className="pb-documents-filter"
            value={form.periodEnd}
            disabled={busy}
            onChange={(_e, d) => setForm({ ...form, periodEnd: d.value })}
          />
        </div>
        <div className="pb-field">
          <Label htmlFor={reasonId}>Reason</Label>
          <Input
            id={reasonId}
            className="pb-documents-search"
            placeholder="Why this type and these links"
            value={form.reason}
            maxLength={500}
            disabled={busy}
            onChange={(_e, d) => setForm({ ...form, reason: d.value })}
          />
        </div>
        <span className="pb-actions">
          <Button
            type="submit"
            size="small"
            appearance="primary"
            disabledFocusable={problem !== null || busy}
            {...(problem === null ? {} : { title: problem })}
          >
            Classify
          </Button>
          <SimulatedBadge />
        </span>
      </form>
    </Card>
  );
}

function DocumentBody({
  doc,
  roles,
  page,
}: {
  doc: DocumentDetail;
  roles: readonly string[];
  /** The page the person came for, from a figure that stands on it. */
  page: number | null;
}): ReactNode {
  const log = useActionLog();
  const offered = classifyOffered(roles, doc);
  // The classify form leaves the page the moment the document reads as classified, taking the
  // button that sent the command with it, so focus would fall to the body and a keyboard or
  // screen-reader user would lose their place (docs/17 section 9). Once the form has gone, focus
  // moves to the document's title; focus the reader had already moved elsewhere is left alone.
  const title = useRef<HTMLSpanElement | null>(null);
  const formShown = useRef(offered);
  useEffect(() => {
    const wasShown = formShown.current;
    formShown.current = offered;
    if (!wasShown || offered) return;
    const active = document.activeElement;
    if (active === null || active === document.body) title.current?.focus();
  }, [offered]);
  const paper = useCallback(() => fetchDocumentPaper(doc.id), [doc.id]);
  const isRead = (doc.takenInAs ?? []).length > 0;
  const about = (
    <>
      <OtherPapers doc={doc} roles={roles} log={log} />
      <ReadFromIt doc={doc} roles={roles} />
      {privateMode ? <FileFactsCard doc={doc} /> : <MetadataCard doc={doc} />}
      <DuplicatesCard doc={doc} />
      <PagesCard key={page} doc={doc} start={page} />
    </>
  );
  return (
    <>
      <PageHeader
        crumbs={CRUMBS}
        title={
          <span ref={title} tabIndex={-1}>
            {doc.title}
          </span>
        }
        meta={
          <span className="pb-meta-list">
            <span>
              <Badge tone={reviewStatusTone(doc.reviewStatus)}>
                {reviewWord(doc.reviewStatus)}
              </Badge>
            </span>
            {doc.replacedById === undefined ? null : (
              <Link to="/documents/$id" params={{ id: doc.replacedById }}>
                {REPLACED}
              </Link>
            )}
            {doc.docType === null ? null : <span>{docTypeLabel(doc.docType)}</span>}
            <span>{doc.periodEnd === null ? 'No period' : formatDate(doc.periodEnd)}</span>
            <Links doc={doc} />
          </span>
        }
        actions={<FileActions id={doc.id} fileName={doc.fileName} pdf={isPdf(doc)} log={log} />}
        testId="document-banner"
      />
      <ActionStatus latest={log.latest} testId="document-action-status" />
      {offered ? <ClassifyCard doc={doc} log={log} /> : null}
      {doc.reviewStatus === 'NeedsReview' && !mayClassify(roles) ? (
        <p className="pb-meta" data-testid="document-read-only">
          {CLASSIFY_READ_ONLY}
        </p>
      ) : null}
      {/* The paper stands beside what was read from it, and is there for whoever came for a page. */}
      {!previewMode && isPdf(doc) && (isRead || page !== null) ? (
        <PaperBeside key={page} name={doc.fileName} read={paper} hasOwnButton start={page}>
          {about}
        </PaperBeside>
      ) : (
        about
      )}
    </>
  );
}

/**
 * One document (docs/04 M3, docs/18 section 6): its banner and links, what was read from it beside
 * the paper itself, the store's metadata and the classifier's evidence, its duplicates, its text
 * page by page, and for a NeedsReview document the classify form for the deal team and operations.
 * A document past the reader's wall is not found (SEC-8.5).
 */
export function DocumentDetailPage(): ReactNode {
  const { id } = useParams({ from: '/app/documents/$id' });
  const { page = null } = useSearch({ from: '/app/documents/$id' });
  const me = useQuery(meQuery);
  const q = useQuery(documentQuery(id));
  // The roles decide whether the classify form or the read-only sentence shows, so nothing is
  // said until they are known.
  if (q.isPending || me.isPending) return <PageSkeleton rows={8} />;
  if (q.isError) {
    const missing = q.error instanceof ApiError && q.error.status === 404;
    return (
      <>
        <Breadcrumbs items={CRUMBS} />
        {missing ? (
          <ErrorState
            title="Document not found or not visible to you"
            detail="There is no document with this id in your view."
          />
        ) : (
          <UnavailableState
            card
            error={q.error}
            subject="This document"
            errorTitle="Document unavailable"
            testId="document-unavailable"
          />
        )}
      </>
    );
  }
  // Afresh for each document: one that was read a moment ago comes at once, and would stand beside
  // the paper of the one before it, with what was typed about that.
  return (
    <Fragment key={q.data.id}>
      <DocumentBody doc={q.data} roles={me.data?.roles ?? []} page={page} />
      <RecordComments about={{ entity: 'doc.document', id }} />
    </Fragment>
  );
}
