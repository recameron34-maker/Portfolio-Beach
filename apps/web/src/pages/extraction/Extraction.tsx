import { useId, useState } from 'react';
import type { ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import { keepPreviousData, useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { Button, Dropdown, Input, Label, Option } from '@fluentui/react-components';
import { D } from '@pb/calc';
import type { ExtractionBatch, ExtractionRun } from '@pb/contracts';
import { useStartExtractionBatch } from '../../app/mutations.js';
import { DOCUMENTS_TABS } from '../../app/nav.js';
import {
  extractionBatchesPage,
  extractionBatchesQuery,
  extractionRunsPage,
  extractionRunsQuery,
  LIST_LIMIT,
  meQuery,
  taxonomyQuery,
} from '../../app/queries.js';
import { ListBar } from '../../components/ListBar.js';
import { plainWords } from '../../components/plain-words.js';
import { UnavailableState } from '../../components/UnavailableState.js';
import { TableWrap } from '../../components/TableWrap.js';
import {
  Badge,
  Card,
  EmptyState,
  Field,
  NumCell,
  PageHeader,
  PageSkeleton,
  RowsSkeleton,
  SectionHeader,
  SimulatedBadge,
  TabNav,
} from '../../components/ui.js';
import { ActionStatus } from '../../components/WorkflowActions.js';
import { formatDate, formatDateTime, labelOf, MISSING, plural } from '../../lib/format.js';
import { useListAddress } from '../../lib/list-address.js';
import { runStateTone, runStateWord } from '../../lib/states.js';
import { everyRow, isBehind } from '../../lib/pages.js';
import { tableFile, underFilters } from '../../lib/table-file.js';
import type { FileColumn, TableFile } from '../../lib/table-file.js';
import { resultSuffix, useActionLog } from '../../lib/workflow.js';
import {
  approvalText,
  approvalTone,
  BATCH_READ_ONLY,
  batchDocTypeOptions,
  extractableTypesText,
  batchFormProblem,
  batchStartedPhrase,
  batchStateWord,
  batchTone,
  canStartBatch,
  costText,
  DEFAULT_DOC_TYPE,
  describeExtractionError,
  EXTRACTION_FORBIDDEN,
  EXTRACTION_META,
  flagsText,
  RUN_STATES,
  runsByState,
} from './extraction.js';
import type { BatchForm } from './extraction.js';
import './extraction.css';

/**
 * The batch form (operations): every Classified document of a type for a quarter end. The
 * API processes the batch before it answers, so the button stays busy until every run is
 * terminal; a refusal (the kill switch, no document for the period) reads as its own sentence.
 * Rendered for the roles that may start a batch only, so the taxonomy is read for them alone.
 */
function BatchForm(): ReactNode {
  const periodId = useId();
  const typeId = useId();
  const taxonomy = useQuery(taxonomyQuery);
  const log = useActionLog();
  const start = useStartExtractionBatch();
  const [form, setForm] = useState<BatchForm>({ periodEnd: '', docType: DEFAULT_DOC_TYPE });
  const [touched, setTouched] = useState(false);
  const problem = batchFormProblem(form);
  const types = batchDocTypeOptions(taxonomy.data);
  const typeLabel = types.find((t) => t.code === form.docType)?.label ?? labelOf(form.docType);
  return (
    <>
      <form
        className="pb-extraction-form"
        onSubmit={(e) => {
          e.preventDefault();
          setTouched(true);
          if (problem !== null) return;
          const body = { periodEnd: form.periodEnd.trim(), docType: form.docType };
          start.mutate(body, {
            onSuccess: (batch) =>
              log.record('good', `${batchStartedPhrase(batch)} ${resultSuffix()}`),
            onError: (error) =>
              log.record('bad', `Start extraction: ${plainWords(describeExtractionError(error))}`),
          });
        }}
      >
        <Field>
          <Label htmlFor={periodId}>Period end</Label>
          <Input
            id={periodId}
            type="date"
            className="pb-extraction-period"
            value={form.periodEnd}
            onChange={(_e, d) => setForm({ ...form, periodEnd: d.value })}
            onBlur={() => setTouched(true)}
          />
        </Field>
        <Field>
          <Label htmlFor={typeId}>Document type</Label>
          <Dropdown
            id={typeId}
            className="pb-extraction-filter"
            value={typeLabel}
            selectedOptions={[form.docType]}
            onOptionSelect={(_e, d) => setForm({ ...form, docType: d.optionValue ?? '' })}
          >
            {types.map((t) => (
              <Option key={t.code} value={t.code} text={t.label}>
                {t.label}
              </Option>
            ))}
          </Dropdown>
        </Field>
        <span className="pb-actions">
          <Button
            type="submit"
            size="small"
            appearance="primary"
            disabledFocusable={start.isPending}
          >
            Start extraction
          </Button>
          <SimulatedBadge />
        </span>
        {touched && problem !== null ? (
          <p className="pb-extraction-form-problem" role="alert">
            {problem}
          </p>
        ) : null}
      </form>
      <p className="pb-note pb-extraction-form-note">
        Reads every classified document of this type for the quarter, removes personal details and
        stages the values for review. Types that can be read today: {extractableTypesText()}.
      </p>
      <ActionStatus latest={log.latest} testId="extraction-action-status" />
    </>
  );
}

function BatchCard({ roles }: { roles: readonly string[] }): ReactNode {
  return (
    <Card testId="extraction-batch-form">
      <SectionHeader>Start a batch</SectionHeader>
      {canStartBatch(roles) ? (
        <BatchForm />
      ) : (
        <p className="pb-meta" data-testid="extraction-read-only">
          {BATCH_READ_ONLY}
        </p>
      )}
    </Card>
  );
}

/** A token count as the API records it, or the placeholder. */
function countText(n: number | null): string {
  return n === null ? MISSING : String(n);
}

const BATCHES: readonly FileColumn<ExtractionBatch>[] = [
  ['Started', 'moment', (b) => b.createdAt],
  ['State', 'text', (b) => batchStateWord(b.state)],
  ['Error', 'text', (b) => b.errorCode],
  ['Progress', 'percent', (b) => D(String(b.progress)).div(100).toFixed()],
  ['Runs', 'count', (b) => b.runs.total],
  ['Runs by state', 'text', runsByState],
  ['Tokens in', 'count', (b) => b.tokensIn],
  ['Tokens out', 'count', (b) => b.tokensOut],
  ['Cost', 'money', (b) => b.costUsd],
  ['Requested by', 'text', (b) => b.requestedBy],
];
const RUNS: readonly FileColumn<ExtractionRun>[] = [
  ['Document', 'text', (r) => r.documentTitle],
  ['File', 'text', (r) => r.fileName],
  ['Company', 'text', (r) => r.companyName],
  ['Inv #', 'text', (r) => r.investmentNumber],
  ['Period', 'day', (r) => r.periodEnd],
  ['State', 'text', (r) => runStateWord(r.state)],
  ['Error', 'text', (r) => r.errorCode],
  ['Flags', 'text', (r) => flagsText(r.counts)],
  ['Approval', 'text', approvalText],
];

function BatchesTable({
  batches,
  file,
}: {
  batches: readonly ExtractionBatch[];
  file: TableFile;
}): ReactNode {
  return (
    <TableWrap label="Extraction batches" file={file}>
      <table className="pb-table" aria-label="Extraction batches" data-testid="extraction-batches">
        <thead>
          <tr>
            <th>Started</th>
            <th>State</th>
            <th className="num">Progress</th>
            <th>Runs</th>
            <th className="num">Tokens in</th>
            <th className="num">Tokens out</th>
            <th className="num">Cost</th>
            <th>Requested by</th>
          </tr>
        </thead>
        <tbody>
          {batches.map((b) => (
            <tr key={b.id} data-testid={`extraction-batch-${b.id}`}>
              <td className="pb-nowrap">{formatDateTime(b.createdAt)}</td>
              <td>
                <Badge tone={batchTone(b.state)}>{batchStateWord(b.state)}</Badge>
                {b.errorCode === null ? null : (
                  <span className="pb-rule-id pb-findings-ids">{b.errorCode}</span>
                )}
              </td>
              <NumCell>{`${b.progress}%`}</NumCell>
              <td>
                <span>{plural(b.runs.total, 'run')}</span>
                <span className="pb-cell-sub">{runsByState(b)}</span>
              </td>
              <NumCell>{countText(b.tokensIn)}</NumCell>
              <NumCell>{countText(b.tokensOut)}</NumCell>
              <NumCell>{costText(b.costUsd)}</NumCell>
              <td>{b.requestedBy ?? MISSING}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </TableWrap>
  );
}

/** "1 batch", "3 batches": plural() adds an s, which this noun does not take. */
function batchesText(n: number): string {
  return n === 1 ? '1 batch' : `${n} batches`;
}

function BatchesCard(): ReactNode {
  const q = useQuery(extractionBatchesQuery);
  return (
    <Card testId="extraction-batches-card">
      <SectionHeader aside={q.data === undefined ? undefined : batchesText(q.data.items.length)}>
        Batches
      </SectionHeader>
      {q.isPending ? (
        <RowsSkeleton rows={3} label="Loading extraction batches" />
      ) : q.isError ? (
        <UnavailableState
          error={q.error}
          subject="Extraction batches"
          forbidden={EXTRACTION_FORBIDDEN}
          errorTitle="Extraction batches unavailable"
          testId="extraction-batches-unavailable"
        />
      ) : q.data.items.length === 0 ? (
        <EmptyState
          title="No batches yet"
          detail="A batch queues one run per document; it appears here with its progress, tokens and cost."
          testId="extraction-batches-empty"
        />
      ) : (
        <>
          <BatchesTable
            batches={q.data.items}
            file={tableFile('batches', BATCHES, () => everyRow([q.data], extractionBatchesPage))}
          />
          {q.data.nextCursor === null ? null : (
            <p className="pb-meta">Showing the latest {LIST_LIMIT} batches; more exist.</p>
          )}
        </>
      )}
    </Card>
  );
}

function RunsTable({ runs, busy }: { runs: readonly ExtractionRun[]; busy: boolean }): ReactNode {
  return (
    <TableWrap label="Extraction runs" busy={busy} file="above">
      <table className="pb-table" aria-label="Extraction runs" data-testid="extraction-runs">
        <thead>
          <tr>
            <th>Document</th>
            <th>Company</th>
            <th>Period</th>
            <th>State</th>
            <th>Flags</th>
            <th>Approval</th>
            <th>Review</th>
          </tr>
        </thead>
        <tbody>
          {runs.map((r) => (
            <tr key={r.id} data-testid={`extraction-run-${r.id}`}>
              <td className="pb-extraction-document">
                <span className="pb-extraction-clip" title={r.documentTitle}>
                  {r.documentTitle}
                </span>
                <span className="pb-cell-sub">
                  <span className="pb-extraction-clip" title={r.fileName}>
                    {r.fileName}
                  </span>
                </span>
              </td>
              <td className="pb-extraction-company">
                {r.investmentId === null ? (
                  <span>{r.companyName ?? MISSING}</span>
                ) : (
                  <Link to="/portfolio/$id" params={{ id: r.investmentId }}>
                    {r.companyName ?? r.investmentNumber ?? r.investmentId}
                  </Link>
                )}
                {r.investmentNumber === null ? null : (
                  <>
                    {' '}
                    <span className="pb-key">{r.investmentNumber}</span>
                  </>
                )}
              </td>
              <td className="pb-nowrap">{formatDate(r.periodEnd)}</td>
              <td className="pb-nowrap">
                <Badge tone={runStateTone(r.state)}>{runStateWord(r.state)}</Badge>
                {r.errorCode === null ? null : (
                  <span className="pb-rule-id pb-findings-ids">{r.errorCode}</span>
                )}
              </td>
              <td>{flagsText(r.counts)}</td>
              <td>
                <Badge tone={approvalTone(r)}>{approvalText(r)}</Badge>
              </td>
              <td>
                <Link
                  to="/documents/extraction/$id"
                  params={{ id: r.id }}
                  aria-label={`Review ${r.fileName}`}
                >
                  Review
                </Link>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </TableWrap>
  );
}

function RunsCard(): ReactNode {
  const stateId = useId();
  const [address, narrowBy] = useListAddress('runs');
  const { state = '' } = address;
  const filters = state === '' ? {} : { state };
  const runs = useInfiniteQuery({
    ...extractionRunsQuery(filters),
    placeholderData: keepPreviousData,
  });
  const items = runs.data?.pages.flatMap((p) => p.items) ?? [];
  return (
    <Card testId="extraction-runs-card">
      <SectionHeader aside={runs.data === undefined ? undefined : plural(items.length, 'run')}>
        Runs
      </SectionHeader>
      <ListBar
        views="/documents/extraction"
        file={
          items.length === 0
            ? null
            : tableFile(
                'runs',
                RUNS,
                () =>
                  everyRow(runs.data?.pages ?? [], (cursor) => extractionRunsPage(filters, cursor)),
                underFilters('runs', address, {
                  state: () => (state === '' ? undefined : runStateWord(state)),
                }),
              )
        }
        busy={isBehind(runs)}
      >
        <Field>
          <Label htmlFor={stateId}>State</Label>
          <Dropdown
            id={stateId}
            className="pb-extraction-filter"
            value={state === '' ? 'All states' : runStateWord(state)}
            selectedOptions={[state]}
            onOptionSelect={(_e, d) => narrowBy({ state: d.optionValue ?? '' })}
          >
            <Option value="">All states</Option>
            {RUN_STATES.map((s) => (
              <Option key={s} value={s}>
                {runStateWord(s)}
              </Option>
            ))}
          </Dropdown>
        </Field>
      </ListBar>
      {runs.isPending ? (
        <RowsSkeleton rows={4} label="Loading extraction runs" />
      ) : runs.isError ? (
        <UnavailableState
          error={runs.error}
          subject="Extraction runs"
          forbidden={EXTRACTION_FORBIDDEN}
          errorTitle="Extraction runs unavailable"
          testId="extraction-runs-unavailable"
        />
      ) : items.length === 0 ? (
        <EmptyState
          title={state === '' ? 'No extraction runs yet' : 'No runs in this state'}
          detail={
            state === ''
              ? 'Start a batch above, or wait for one; each run appears here with its state, flags and approval.'
              : 'Pick another state, or all states.'
          }
          testId="extraction-runs-empty"
        />
      ) : (
        <RunsTable runs={items} busy={runs.isPlaceholderData} />
      )}
      {runs.hasNextPage ? (
        <p className="pb-extraction-more">
          <Button
            size="small"
            appearance="secondary"
            disabled={runs.isFetchingNextPage}
            onClick={() => void runs.fetchNextPage()}
          >
            Load more runs
          </Button>
        </p>
      ) : null}
    </Card>
  );
}

/**
 * Extraction (docs/04 M4, docs/18 section 7, decision 0012): the batches that queued runs over
 * the hub's documents, the runs with their state, flags and approval, and for operations the
 * form that starts a batch. Each run is reviewed on its own page before anything is promoted.
 */
export function ExtractionPage(): ReactNode {
  const me = useQuery(meQuery);
  // The roles decide what the batch card says, so nothing is said until they are known.
  if (me.isPending) return <PageSkeleton rows={6} />;
  return (
    <>
      <PageHeader title="Extraction" meta={EXTRACTION_META} />
      <TabNav label="Documents" items={DOCUMENTS_TABS} />
      <BatchCard roles={me.data?.roles ?? []} />
      <BatchesCard />
      <RunsCard />
    </>
  );
}
