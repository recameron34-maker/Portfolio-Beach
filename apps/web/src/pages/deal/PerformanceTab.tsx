import { useId, useState } from 'react';
import type { ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { Button, Dropdown, Input, Label, Option, Spinner } from '@fluentui/react-components';
import type {
  InvestmentPerformance,
  QuarterRow,
  RealizationOutlookCode,
  RealizationOutlookDetail,
} from '@pb/contracts';
import { describeActionError, useSetRealizationOutlook } from '../../app/mutations.js';
import { investmentPerformanceQuery, meQuery, realizationOutlookQuery } from '../../app/queries.js';
import { LineChart } from '../../components/charts/index.js';
import { UnavailableState } from '../../components/UnavailableState.js';
import { TableWrap } from '../../components/TableWrap.js';
import {
  Badge,
  Card,
  EmptyState,
  Field,
  KeyValueTable,
  NumCell,
  PageSkeleton,
  SectionHeader,
  SimulatedBadge,
  StatTile,
} from '../../components/ui.js';
import { ActionStatus } from '../../components/WorkflowActions.js';
import { AmountsCurrency, amountsIn, useAmounts } from '../../lib/amounts.js';
import { BOOK_CURRENCY, currencyName } from '../../lib/currency-words.js';
import {
  formatDate,
  formatDateTime,
  formatMoneyMIn,
  formatMonthYear,
  formatMonthYearShort,
  formatMultiple,
  formatPct,
  labelOf,
  MISSING,
  plural,
} from '../../lib/format.js';
import { creditStatusTone, isFundPosition } from '../../lib/labels.js';
import { AMORTIZATION } from '../../lib/position-file.js';
import { eachInItsOwn, tableFile } from '../../lib/table-file.js';
import type { FileColumn } from '../../lib/table-file.js';
import { isReason, resultSuffix, useActionLog } from '../../lib/workflow.js';
import type { ActionLog } from '../../lib/workflow.js';
import { AddFilesLine } from '../book/AddFilesLine.js';
import {
  approvedQuarters,
  canSetOutlook,
  documentHref,
  HIGHLIGHT_QUARTERS,
  HORIZON_MONTHS,
  isApproved,
  isHorizon,
  isOutlookCode,
  newestFirst,
  oldestFirst,
  OUTLOOK_CODES,
  outlookLabel,
  quarterRowsNewestFirst,
  runHref,
  sinceEntryGap,
  sourceLabel,
  toNumber,
  useDealDetail,
  useDealId,
} from './data.js';
import { HubLink, JumpLinks, PeriodCell, RecordStatusBadge } from './parts.js';
import { UnderwritingCard } from './UnderwritingCard.js';
import { ValueCreationBlock } from './ValueCreationCard.js';
import './deal.css';
import { balanceTiles } from '../../lib/tiles.js';

type CreditBlock = NonNullable<InvestmentPerformance['credit']>;

const QUARTERS = eachInItsOwn<QuarterRow>(
  [
    ['Period', 'day', (q) => q.periodEnd],
    ['Status', 'text', (q) => labelOf(q.status)],
    ['Revenue LTM', 'money', (q) => q.revenueLtm],
    ['EBITDA LTM', 'money', (q) => q.ebitdaLtm],
    ['Margin', 'percent', (q) => q.ebitdaMargin],
    ['EV', 'money', (q) => q.ev],
    ['Net debt', 'money', (q) => q.netDebt],
    ['Cash', 'money', (q) => q.cash],
    ['Equity', 'money', (q) => q.totalEquity],
    ['EV / EBITDA', 'multiple', (q) => q.evToEbitda],
    ['Net debt / EBITDA', 'multiple', (q) => q.netDebtToEbitda],
    ['Revenue YoY', 'percent', (q) => q.revenueYoy],
    ['EBITDA YoY', 'percent', (q) => q.ebitdaYoy],
    ['Source', 'text', (q) => sourceLabel(q.source)],
  ],
  (q) => q.currency,
);
const CREDIT_QUARTERS: readonly FileColumn<CreditBlock['quarters'][number]>[] = [
  ['Period', 'day', (q) => q.periodEnd],
  ['Par', 'money', (q) => q.parValue],
  ['Cost', 'money', (q) => q.costBasis],
  ['Fair value', 'money', (q) => q.fairValue],
  ['Accrued', 'money', (q) => q.accruedInterest],
  ['Funded', 'money', (q) => q.fundedAmount],
  ['Cash interest LTM', 'money', (q) => q.cashInterestLtm],
  ['PIK LTM', 'money', (q) => q.pikCapitalizedLtm],
  ['Principal repaid LTM', 'money', (q) => q.principalRepaidLtm],
  ['Current yield', 'percent', (q) => q.currentYield],
  ['Coverage', 'multiple', (q) => q.interestCoverage],
  ['Leverage', 'multiple', (q) => q.leverageThroughTranche],
  ['LTV', 'percent', (q) => q.loanToValue],
  ['Covenant', 'text', (q) => labelOf(q.covenantStatus)],
  ['Payment', 'text', (q) => labelOf(q.paymentStatus)],
];
const COVENANTS: readonly FileColumn<CreditBlock['terms']['covenants'][number]>[] = [
  ['Covenant', 'text', (c) => c.name],
  ['Level', 'multiple', (c) => c.level],
  ['Test', 'text', (c) => labelOf(c.test)],
];

/* ---- Equity and CV positions ---- */

/**
 * Since entry: the company's growth and multiples against the entry snapshot, then its value
 * creation (the bridge, our gain in a sentence, the indexed lines and entry against current), in
 * one section whose title carries the range of the snapshots compared.
 */
function SinceEntrySection({
  perf,
  company,
}: {
  perf: InvestmentPerformance;
  company: string;
}): ReactNode {
  const s = perf.sinceEntry;
  const gap = sinceEntryGap(perf);
  const entryDate = perf.entry?.periodEnd ?? null;
  const span =
    s === null
      ? undefined
      : entryDate === null
        ? `To ${formatDate(s.periodEnd)}`
        : `Entry snapshot ${formatDate(entryDate)} to ${formatDate(s.periodEnd)}`;
  const latest =
    s === null ? null : (perf.quarters.find((q) => q.periodEnd === s.periodEnd) ?? null);
  return (
    <Card testId="deal-since-entry" id="since-entry">
      <SectionHeader aside={span}>Since entry</SectionHeader>
      {s !== null ? (
        <div ref={balanceTiles} className="pb-tiles pb-deal-tiles pb-deal-aligned">
          <StatTile
            label="Revenue growth"
            value={formatPct(s.revenueGrowth)}
            hint="LTM revenue against entry"
          />
          <StatTile
            label="EBITDA growth"
            value={formatPct(s.ebitdaGrowth)}
            hint="LTM EBITDA against entry"
          />
          <StatTile
            label="Multiple change"
            value={formatMultiple(s.multipleDelta)}
            hint={`EV / EBITDA ${formatMultiple(s.evToEbitdaAtEntry)} at entry`}
          />
          <StatTile
            label="EV / EBITDA at entry"
            value={formatMultiple(s.evToEbitdaAtEntry)}
            hint={`Latest ${formatMultiple(latest?.evToEbitda ?? null)}`}
          />
          <StatTile
            label="Net debt / EBITDA at entry"
            value={formatMultiple(s.netDebtToEbitdaAtEntry)}
            hint={`Latest ${formatMultiple(latest?.netDebtToEbitda ?? null)}`}
          />
        </div>
      ) : gap === 'forward_entry' && entryDate !== null ? (
        <EmptyState
          title="The entry snapshot is dated after the as-of date"
          detail={`The snapshot is dated ${formatDate(entryDate)}, after ${formatDate(perf.asOf)}, so nothing is compared against it yet.`}
        />
      ) : gap === 'no_quarter' ? (
        <EmptyState
          title="No approved quarter to compare with the entry snapshot"
          detail={`Growth since entry needs an approved quarter on or before ${formatDate(perf.asOf)}.`}
        />
      ) : (
        <EmptyState
          title="No entry snapshot recorded"
          detail="Growth since entry is measured against the financials pinned at the investment date; none are on record for this position."
        />
      )}
      <ValueCreationBlock id={perf.investmentId} company={company} shownSpan={span} />
    </Card>
  );
}

function LtmChart({ perf, company }: { perf: InvestmentPerformance; company: string }): ReactNode {
  const all = approvedQuarters(perf);
  // One line needs one currency: the one of the latest quarter, where the company changed it.
  const reportedIn = (q: QuarterRow | undefined): string => q?.currency ?? BOOK_CURRENCY;
  const currency = reportedIn(all[all.length - 1]);
  const quarters = all.filter((q) => reportedIn(q) === currency);
  const { money, label, named } = amountsIn(currency);
  const first = quarters[0];
  const last = quarters[quarters.length - 1];
  if (first === undefined || last === undefined) {
    return (
      <EmptyState
        title="No approved quarters to chart"
        detail="Revenue and EBITDA are charted from approved quarters only."
      />
    );
  }
  const subtitle =
    quarters.length < all.length
      ? `Approved quarters reported in ${currencyName(currency)}`
      : `Approved quarters${named}`;
  return (
    <AmountsCurrency value={currency}>
      <LineChart
        title="Revenue and EBITDA, LTM"
        subtitle={subtitle}
        x={quarters.map((q) => formatMonthYearShort(q.periodEnd))}
        series={[
          { name: 'Revenue', values: quarters.map((q) => toNumber(q.revenueLtm)) },
          { name: 'EBITDA', values: quarters.map((q) => toNumber(q.ebitdaLtm)) },
        ]}
        kind="money"
        format={label}
        summary={`LTM revenue and EBITDA for ${company} over ${plural(quarters.length, 'approved quarter')}: revenue from ${money(first.revenueLtm)} to ${money(last.revenueLtm)} and EBITDA from ${money(first.ebitdaLtm)} to ${money(last.ebitdaLtm)}, ${formatMonthYear(first.periodEnd)} to ${formatMonthYear(last.periodEnd)}.`}
        testId="deal-ltm-chart"
      />
    </AmountsCurrency>
  );
}

/**
 * Click-to-source (docs/11 I1): the quarter's figures link to the page of the document they were
 * read from, and to the extraction run that read them when one did. A quarter with no source
 * document shows the missing placeholder, never a guessed page.
 */
function SourceCell({ q }: { q: QuarterRow }): ReactNode {
  const testId = `performance-source-${q.periodEnd}`;
  if (q.source === null)
    return (
      <td className="is-missing pb-deal-source-col">
        <span data-testid={testId}>{MISSING}</span>
      </td>
    );
  return (
    <td className="pb-deal-source-col">
      <span className="pb-deal-source">
        <HubLink href={documentHref(q.source.documentId, q.source.page)} testId={testId}>
          {sourceLabel(q.source)}
          <span className="pb-visually-hidden">{`, source of ${formatDate(q.periodEnd)}`}</span>
        </HubLink>
        {q.source.runId === null ? null : (
          <HubLink href={runHref(q.source.runId)} className="pb-meta">
            {/* The space sits outside the hidden span: a leading space inside it is dropped from the name. */}
            run <span className="pb-visually-hidden">{`that read ${formatDate(q.periodEnd)}`}</span>
          </HubLink>
        )}
      </span>
    </td>
  );
}

/** An amount of a quarter in the currency the company reported it in. */
const moneyOf = (q: QuarterRow, value: string | null): string =>
  formatMoneyMIn(value, q.currency ?? BOOK_CURRENCY);

function QuarterlyCard({
  perf,
  company,
}: {
  perf: InvestmentPerformance;
  company: string;
}): ReactNode {
  const rows = quarterRowsNewestFirst(perf);
  return (
    <Card testId="deal-quarterly" id="quarterly">
      <SectionHeader aside={`LTM figures, newest first, as of ${formatDate(perf.asOf)}`}>
        Quarterly financials
      </SectionHeader>
      {rows.length === 0 ? (
        <>
          <EmptyState
            title="No quarterly financials"
            detail="Quarterly financials appear here once they are extracted and approved."
          />
          <AddFilesLine />
        </>
      ) : (
        <>
          <LtmChart perf={perf} company={company} />
          <TableWrap
            label="Quarterly financials"
            file={tableFile('deal.quarters', QUARTERS, rows, { asOf: perf.asOf })}
          >
            <table
              className="pb-table pb-deal-dense"
              aria-label="Quarterly financials"
              data-testid="performance-sources"
            >
              {/* Two header rows: the groups over their columns, and each column once (the single
                  columns span both rows), so every column keeps exactly one header cell. */}
              <thead>
                <tr>
                  <th rowSpan={2}>Period</th>
                  <th rowSpan={2}>Status</th>
                  <th scope="colgroup" colSpan={3} className="pb-deal-group-start">
                    LTM
                  </th>
                  <th scope="colgroup" colSpan={4} className="pb-deal-group-start">
                    Balance sheet
                  </th>
                  <th scope="colgroup" colSpan={2} className="pb-deal-group-start">
                    Multiples
                  </th>
                  <th scope="colgroup" colSpan={2} className="pb-deal-group-start">
                    Year on year
                  </th>
                  <th rowSpan={2} className="pb-deal-source-col">
                    Source
                  </th>
                </tr>
                <tr>
                  {/* A group names its columns on screen; a column keeps its whole name. */}
                  <th className="num pb-deal-group-start">
                    Revenue <span className="pb-visually-hidden">LTM</span>
                  </th>
                  <th className="num">
                    EBITDA <span className="pb-visually-hidden">LTM</span>
                  </th>
                  <th className="num">Margin</th>
                  <th className="num pb-deal-group-start">EV</th>
                  <th className="num">Net debt</th>
                  <th className="num">Cash</th>
                  <th className="num">Equity</th>
                  <th className="num pb-deal-group-start">EV / EBITDA</th>
                  <th className="num">Net debt / EBITDA</th>
                  <th className="num pb-deal-group-start">
                    Revenue <span className="pb-visually-hidden">YoY</span>
                  </th>
                  <th className="num">
                    EBITDA <span className="pb-visually-hidden">YoY</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((q) => (
                  <tr key={`${q.periodEnd}-${q.isEntrySnapshot ? 'entry' : 'quarter'}`}>
                    <td>
                      <PeriodCell periodEnd={q.periodEnd} entry={q.isEntrySnapshot} />
                    </td>
                    <td>
                      <RecordStatusBadge status={q.status} />
                    </td>
                    <NumCell className="pb-deal-group-start">{moneyOf(q, q.revenueLtm)}</NumCell>
                    <NumCell>{moneyOf(q, q.ebitdaLtm)}</NumCell>
                    <NumCell>{formatPct(q.ebitdaMargin)}</NumCell>
                    <NumCell className="pb-deal-group-start">{moneyOf(q, q.ev)}</NumCell>
                    <NumCell>{moneyOf(q, q.netDebt)}</NumCell>
                    <NumCell>{moneyOf(q, q.cash)}</NumCell>
                    <NumCell>{moneyOf(q, q.totalEquity)}</NumCell>
                    <NumCell className="pb-deal-group-start">
                      {formatMultiple(q.evToEbitda)}
                    </NumCell>
                    <NumCell>{formatMultiple(q.netDebtToEbitda)}</NumCell>
                    <NumCell className="pb-deal-group-start">{formatPct(q.revenueYoy)}</NumCell>
                    <NumCell>{formatPct(q.ebitdaYoy)}</NumCell>
                    <SourceCell q={q} />
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
          <p className="pb-meta pb-deal-note">
            Year on year compares the same fiscal quarter a year earlier; without it the change
            shows {MISSING}. Source opens the page the figures were read from; a quarter with no
            source document shows {MISSING}.
          </p>
        </>
      )}
    </Card>
  );
}

function HighlightsCard({ perf }: { perf: InvestmentPerformance }): ReactNode {
  const latest = newestFirst(perf.quarters).slice(0, HIGHLIGHT_QUARTERS);
  const recorded = latest.some((q) => q.highlights.length > 0);
  return (
    <Card testId="deal-highlights" id="highlights">
      <SectionHeader
        aside={latest.length > 0 ? `Latest ${plural(latest.length, 'quarter')}` : undefined}
      >
        Highlights
      </SectionHeader>
      {!recorded ? (
        <EmptyState
          title="No highlights recorded"
          detail="Business highlights from the quarterly reports appear here with each quarter."
        />
      ) : (
        <div className="pb-deal-highlights">
          {latest.map((q) => (
            <div key={q.periodEnd}>
              <h3>
                {formatDate(q.periodEnd)}
                {isApproved(q.status) ? null : <RecordStatusBadge status={q.status} />}
              </h3>
              {q.highlights.length === 0 ? (
                <p className="pb-meta">None recorded for this quarter.</p>
              ) : (
                <ul className="pb-list">
                  {q.highlights.map((h, i) => (
                    <li key={`${i}-${h}`}>{h}</li>
                  ))}
                </ul>
              )}
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}

/* ---- Realization outlook (docs/04 M9): read by everyone, set by the deal team ---- */

const OUTLOOK_READ_ONLY = 'The deal team sets the outlook; your role reads it.';

/**
 * The edit form: outlook, horizon in months, an optional note and the reason the audit event
 * keeps. Every write goes through PUT /monitoring/outlook, which the API refuses unless the config
 * guard allows a hand edit; nothing automated ever sets the outlook. The form shows the recorded
 * outlook and keeps what the user typed; the table above always shows what is on record.
 */
function OutlookForm({
  detail,
  investmentId,
  log,
}: {
  detail: RealizationOutlookDetail;
  investmentId: string;
  log: ActionLog;
}): ReactNode {
  const ids = {
    outlook: useId(),
    horizon: useId(),
    note: useId(),
    reason: useId(),
    blocked: useId(),
  };
  const set = useSetRealizationOutlook();
  // Only what the user changed: all three are sent, and a field nobody touched would put back what
  // somebody else has changed since the page was opened.
  const [typed, setTyped] = useState<{
    outlook?: RealizationOutlookCode;
    horizon?: string;
    note?: string;
  }>({});
  const {
    outlook = detail.outlook,
    horizon = String(detail.horizonMonths),
    note = detail.note ?? '',
  } = typed;
  const [reason, setReason] = useState('');
  const valid = isHorizon(horizon) && isReason(reason);
  const busy = set.isPending;
  return (
    <>
      <form
        className="pb-deal-outlook-form"
        data-testid="outlook-form"
        aria-label="Set the realization outlook"
        onSubmit={(event) => {
          event.preventDefault();
          if (!valid || busy) return;
          const trimmedNote = note.trim();
          set.mutate(
            {
              investmentId,
              body: {
                outlook,
                horizonMonths: Number(horizon.trim()),
                note: trimmedNote === '' ? null : trimmedNote,
                reason: reason.trim(),
              },
            },
            {
              onSuccess: (after) => {
                setTyped({});
                setReason('');
                log.record(
                  'good',
                  `Outlook set to ${outlookLabel(after.outlook)} ${resultSuffix()}`,
                );
              },
              onError: (error) => log.record('bad', `Set outlook: ${describeActionError(error)}`),
            },
          );
        }}
      >
        <Field>
          <Label htmlFor={ids.outlook}>Outlook</Label>
          <Dropdown
            id={ids.outlook}
            className="pb-deal-outlook-control"
            value={outlookLabel(outlook)}
            selectedOptions={[outlook]}
            onOptionSelect={(_e, d) => {
              const v = d.optionValue ?? '';
              if (isOutlookCode(v)) setTyped({ ...typed, outlook: v });
            }}
          >
            {OUTLOOK_CODES.map((code) => (
              <Option key={code} value={code}>
                {outlookLabel(code)}
              </Option>
            ))}
          </Dropdown>
        </Field>
        <Field>
          <Label htmlFor={ids.horizon}>Horizon (months)</Label>
          <Input
            id={ids.horizon}
            className="pb-deal-outlook-control is-short"
            type="number"
            min={HORIZON_MONTHS.min}
            max={HORIZON_MONTHS.max}
            value={horizon}
            onChange={(_e, d) => setTyped({ ...typed, horizon: d.value })}
          />
        </Field>
        <Field>
          <Label htmlFor={ids.note}>Note</Label>
          <Input
            id={ids.note}
            className="pb-deal-outlook-control is-wide"
            value={note}
            maxLength={500}
            placeholder="Optional"
            onChange={(_e, d) => setTyped({ ...typed, note: d.value })}
          />
        </Field>
        <Field>
          <Label htmlFor={ids.reason}>Reason</Label>
          <Input
            id={ids.reason}
            className="pb-deal-outlook-control is-wide"
            value={reason}
            maxLength={500}
            placeholder="Required, kept on the audit trail"
            onChange={(_e, d) => setReason(d.value)}
          />
        </Field>
        <span className="pb-deal-outlook-submit">
          {/* Stays focusable while it cannot act, so keyboard focus is not lost mid-edit. */}
          <Button
            type="submit"
            disabledFocusable={!valid || busy}
            {...(valid
              ? {}
              : {
                  title: `Needs a horizon of ${HORIZON_MONTHS.min} to ${HORIZON_MONTHS.max} months and a reason of at least three characters`,
                  'aria-describedby': ids.blocked,
                })}
          >
            Set outlook
          </Button>
          {valid ? null : (
            <span className="pb-deal-outlook-blocked" id={ids.blocked}>
              {!isReason(reason)
                ? 'Add a reason to save.'
                : `Set a horizon of ${HORIZON_MONTHS.min} to ${HORIZON_MONTHS.max} months to save.`}
            </span>
          )}
        </span>
      </form>
    </>
  );
}

/**
 * The realization outlook of the position: what the deal team expects (none, a partial or a full
 * realization) and within how many months, read from the monitoring API, with the edit form for
 * the deal team. Everyone else reads it. Changes only by explicit edit, audited (SEC-11.1).
 */
function OutlookCard({ id }: { id: string }): ReactNode {
  const me = useQuery(meQuery);
  const q = useQuery(realizationOutlookQuery(id));
  // The page's one status region lives with the card, so an edit's result outlives the form.
  const log = useActionLog();
  const roles = me.data?.roles ?? [];
  let body: ReactNode;
  // Nothing is said about the role until it is known: a deal team member must never read "your
  // role reads it" for the moment the identity is in flight.
  if (q.isPending || me.isPending) {
    body = <Spinner size="tiny" label="Loading the realization outlook" />;
  } else if (q.isLoadingError) {
    body = (
      <UnavailableState
        inline
        error={q.error}
        subject="The realization outlook"
        notReady={{ title: 'The realization outlook is not available in this build' }}
        testId="outlook-unavailable"
      />
    );
  } else {
    const o = q.data;
    body = (
      <>
        <KeyValueTable
          label="Realization outlook"
          columns={1}
          rows={[
            {
              label: 'Outlook',
              value: (
                <Badge tone={o.outlook === 'none' ? 'neutral' : 'brand'}>
                  {outlookLabel(o.outlook)}
                </Badge>
              ),
            },
            // With no realization expected, a horizon means nothing; an empty field says why.
            {
              label: 'Horizon',
              value:
                o.outlook === 'none'
                  ? 'Not applicable'
                  : `Within ${plural(o.horizonMonths, 'month')}`,
            },
            { label: 'Note', value: o.note ?? 'No note' },
            // Nobody has set it only when it carries no time either; a set outlook whose setter
            // is not recorded shows the placeholder with that reason.
            {
              label: 'Set by',
              value:
                o.setBy ??
                (o.setAt === null ? (
                  'Not set by anyone yet'
                ) : (
                  <>
                    <span aria-hidden="true">{MISSING}</span>
                    <span className="pb-cell-sub">Not recorded</span>
                  </>
                )),
            },
            { label: 'Set', value: o.setAt === null ? 'Not set yet' : formatDateTime(o.setAt) },
          ]}
        />
        {canSetOutlook(roles) ? (
          <>
            <OutlookForm detail={o} investmentId={id} log={log} />
            <ActionStatus latest={log.latest} testId="outlook-action-status" />
          </>
        ) : (
          <p className="pb-meta pb-deal-note" data-testid="outlook-read-only">
            {OUTLOOK_READ_ONLY}
          </p>
        )}
      </>
    );
  }
  return (
    <Card testId="outlook-card" id="outlook">
      <SectionHeader aside={<SimulatedBadge />}>Realization outlook</SectionHeader>
      {body}
      <p className="pb-meta pb-deal-note">Set by hand. The reason is kept on the audit trail.</p>
    </Card>
  );
}

function EquityPerformance({
  perf,
  company,
}: {
  perf: InvestmentPerformance;
  company: string;
}): ReactNode {
  return (
    <>
      <JumpLinks
        items={[
          { id: 'since-entry', label: 'Since entry' },
          { id: 'base-case', label: 'Base case' },
          { id: 'quarterly', label: 'Quarterly' },
          { id: 'highlights', label: 'Highlights' },
          { id: 'outlook', label: 'Outlook' },
        ]}
      />
      <SinceEntrySection perf={perf} company={company} />
      <UnderwritingCard id={perf.investmentId} company={company} />
      <QuarterlyCard perf={perf} company={company} />
      <div className="pb-two-col">
        <HighlightsCard perf={perf} />
        <OutlookCard id={perf.investmentId} />
      </div>
    </>
  );
}

/* ---- Private credit positions (docs/04 M9, docs/08 section 10) ---- */

/** The facility terms in two single-column tables: side by side on a laptop, stacked on a phone. */
function CreditTermsCard({ credit }: { credit: CreditBlock }): ReactNode {
  const { money } = useAmounts();
  const t = credit.terms;
  return (
    <Card testId="deal-credit-terms">
      <SectionHeader aside={`Effective ${formatDate(t.effectiveDate)}`}>Credit terms</SectionHeader>
      {/* Each table in its own cell: adjacent table wrappers would pick up the stacked-table margin. */}
      <div className="pb-deal-split">
        <div>
          <KeyValueTable
            label="Facility and pricing"
            columns={1}
            rows={[
              { label: 'Facility', value: labelOf(t.facilityType) },
              { label: 'Seniority', value: `Rank ${t.seniorityRank}` },
              { label: 'Commitment', value: money(t.commitmentAmount) },
              { label: 'Base rate', value: labelOf(t.baseRate) },
              { label: 'Floor', value: formatPct(t.floor, 2) },
              { label: 'Spread', value: formatPct(t.spread, 2) },
              {
                label: 'Cash / PIK coupon',
                value: `${formatPct(t.cashCoupon, 2)} / ${formatPct(t.pikCoupon, 2)}`,
              },
            ]}
          />
        </div>
        <div>
          <KeyValueTable
            label="Fees, yield and maturity"
            columns={1}
            rows={[
              { label: 'OID', value: formatPct(t.oid, 2) },
              { label: 'Upfront fee', value: formatPct(t.upfrontFee, 2) },
              { label: 'All-in coupon', value: formatPct(t.allInCoupon, 2) },
              { label: 'Yield to maturity', value: formatPct(t.yieldToMaturity, 2) },
              {
                label: 'Maturity',
                value: (
                  <span className="pb-deal-period">
                    <span className="pb-nowrap">{formatDate(t.maturityDate)}</span>
                    {t.pastMaturity ? <Badge tone="bad">Past maturity</Badge> : null}
                  </span>
                ),
              },
              { label: 'Payment frequency', value: labelOf(t.paymentFrequency) },
              { label: 'Effective date', value: formatDate(t.effectiveDate) },
            ]}
          />
        </div>
      </div>
    </Card>
  );
}

function CreditChart({ credit, company }: { credit: CreditBlock; company: string }): ReactNode {
  const { money, label, named } = useAmounts();
  const quarters = oldestFirst(credit.quarters);
  const last = quarters[quarters.length - 1];
  if (last === undefined) return null;
  return (
    <LineChart
      title="Par and fair value"
      subtitle={`By quarter${named}`}
      x={quarters.map((q) => formatMonthYearShort(q.periodEnd))}
      series={[
        { name: 'Par', values: quarters.map((q) => toNumber(q.parValue)) },
        { name: 'Fair value', values: quarters.map((q) => toNumber(q.fairValue)) },
      ]}
      kind="money"
      format={label}
      baselineZero={false}
      summary={`Par and fair value for ${company} over ${plural(quarters.length, 'quarter')}; at ${formatMonthYear(last.periodEnd)} fair value is ${money(last.fairValue)} against par of ${money(last.parValue)}.`}
      testId="deal-credit-chart"
    />
  );
}

function CreditQuartersCard({
  credit,
  company,
}: {
  credit: CreditBlock;
  company: string;
}): ReactNode {
  const { money } = useAmounts();
  const rows = newestFirst(credit.quarters);
  return (
    <Card testId="deal-credit-quarters">
      <SectionHeader aside="LTM flows, newest first">Quarterly credit metrics</SectionHeader>
      {rows.length === 0 ? (
        <EmptyState
          title="No quarterly credit metrics"
          detail="Par, fair value, yield, coverage and leverage appear once a quarter is recorded."
        />
      ) : (
        <>
          <CreditChart credit={credit} company={company} />
          <TableWrap
            label="Quarterly credit metrics"
            file={tableFile('deal.credit_quarters', CREDIT_QUARTERS, rows)}
          >
            <table
              className="pb-table pb-deal-dense pb-deal-credit"
              aria-label="Quarterly credit metrics"
            >
              <thead>
                <tr>
                  <th rowSpan={2}>Period</th>
                  <th scope="colgroup" colSpan={5} className="pb-deal-group-start">
                    Position
                  </th>
                  <th scope="colgroup" colSpan={3} className="pb-deal-group-start">
                    LTM flows
                  </th>
                  <th scope="colgroup" colSpan={4} className="pb-deal-group-start">
                    Ratios
                  </th>
                  <th rowSpan={2} className="pb-deal-group-start">
                    Covenant
                  </th>
                  <th rowSpan={2}>Payment</th>
                </tr>
                <tr>
                  <th className="num pb-deal-group-start">Par</th>
                  <th className="num">Cost</th>
                  <th className="num">Fair value</th>
                  <th className="num">Accrued</th>
                  <th className="num">Funded</th>
                  {/* The group names the period on screen; each column keeps its whole name. */}
                  <th className="num pb-deal-group-start">
                    Cash interest <span className="pb-visually-hidden">LTM</span>
                  </th>
                  <th className="num">
                    PIK <span className="pb-visually-hidden">LTM</span>
                  </th>
                  <th className="num">
                    Principal repaid <span className="pb-visually-hidden">LTM</span>
                  </th>
                  <th className="num pb-deal-group-start">Current yield</th>
                  <th className="num">Coverage</th>
                  <th className="num">Leverage</th>
                  <th className="num">LTV</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((q) => (
                  <tr key={q.periodEnd}>
                    <td className="pb-nowrap">{formatDate(q.periodEnd)}</td>
                    <NumCell className="pb-deal-group-start">{money(q.parValue)}</NumCell>
                    <NumCell>{money(q.costBasis)}</NumCell>
                    <NumCell>{money(q.fairValue)}</NumCell>
                    <NumCell>{money(q.accruedInterest)}</NumCell>
                    <NumCell>{money(q.fundedAmount)}</NumCell>
                    <NumCell className="pb-deal-group-start">{money(q.cashInterestLtm)}</NumCell>
                    <NumCell>{money(q.pikCapitalizedLtm)}</NumCell>
                    <NumCell>{money(q.principalRepaidLtm)}</NumCell>
                    <NumCell className="pb-deal-group-start">
                      {formatPct(q.currentYield, 2)}
                    </NumCell>
                    <NumCell>{formatMultiple(q.interestCoverage)}</NumCell>
                    <NumCell>{formatMultiple(q.leverageThroughTranche)}</NumCell>
                    <NumCell>{formatPct(q.loanToValue)}</NumCell>
                    <td className="pb-deal-group-start pb-nowrap">
                      <Badge tone={creditStatusTone(q.covenantStatus)}>
                        <span className="pb-visually-hidden">Covenant</span>{' '}
                        {labelOf(q.covenantStatus)}
                      </Badge>
                    </td>
                    <td className="pb-nowrap">
                      <Badge tone={creditStatusTone(q.paymentStatus)}>
                        <span className="pb-visually-hidden">Payment</span>{' '}
                        {labelOf(q.paymentStatus)}
                      </Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
          <p className="pb-meta pb-deal-note">
            Coverage is EBITDA over cash interest, leverage is net debt through the tranche over
            EBITDA, and LTV is net debt through the tranche over enterprise value. PIK counts as
            income only once capitalized into par.
          </p>
        </>
      )}
    </Card>
  );
}

function AmortizationCard({ credit }: { credit: CreditBlock }): ReactNode {
  const { money } = useAmounts();
  const schedule = credit.terms.amortization;
  return (
    <Card testId="deal-amortization">
      <SectionHeader>Amortization schedule</SectionHeader>
      {schedule.length === 0 ? (
        <EmptyState
          title="No scheduled amortization"
          detail="No principal repayments are scheduled before maturity."
        />
      ) : (
        <TableWrap
          label="Amortization schedule"
          file={tableFile('deal.amortization', AMORTIZATION, schedule)}
        >
          <table className="pb-table" aria-label="Amortization schedule">
            <thead>
              <tr>
                <th>Date</th>
                <th className="num">Amount</th>
              </tr>
            </thead>
            <tbody>
              {schedule.map((a, i) => (
                <tr key={`${a.date}-${i}`}>
                  <td>{formatDate(a.date)}</td>
                  <NumCell>{money(a.amount)}</NumCell>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      )}
    </Card>
  );
}

function CallProtectionCard({ credit, asOf }: { credit: CreditBlock; asOf: string }): ReactNode {
  const steps = credit.terms.callProtection;
  const isExpired = (step: { until: string }): boolean => step.until < asOf;
  const columns: readonly FileColumn<(typeof steps)[number]>[] = [
    ['Until', 'day', (c) => c.until],
    ['Premium', 'percent', (c) => c.premium],
    ['Status', 'text', (c) => (isExpired(c) ? 'Expired' : 'In force')],
  ];
  return (
    <Card testId="deal-call-protection">
      <SectionHeader>Call protection</SectionHeader>
      {steps.length === 0 ? (
        <EmptyState
          title="No call protection on record"
          detail="The borrower may repay early without a premium."
        />
      ) : (
        <TableWrap
          label="Call protection"
          file={tableFile('deal.call_protection', columns, steps, { asOf })}
        >
          <table className="pb-table" aria-label="Call protection">
            <thead>
              <tr>
                <th>Until</th>
                <th className="num">Premium</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {steps.map((c, i) => (
                <tr key={`${c.until}-${i}`}>
                  <td>{formatDate(c.until)}</td>
                  <NumCell>{formatPct(c.premium, 2)}</NumCell>
                  <td>
                    {c.until < asOf ? (
                      <Badge tone="neutral">Expired</Badge>
                    ) : (
                      <Badge tone="brand">In force</Badge>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      )}
    </Card>
  );
}

function CovenantsCard({ credit }: { credit: CreditBlock }): ReactNode {
  const covenants = credit.terms.covenants;
  return (
    <Card testId="deal-covenants">
      <SectionHeader>Covenants</SectionHeader>
      {covenants.length === 0 ? (
        <EmptyState
          title="No covenants on record"
          detail="Financial covenants and how often they are tested appear here."
        />
      ) : (
        <TableWrap label="Covenants" file={tableFile('deal.covenants', COVENANTS, covenants)}>
          <table className="pb-table" aria-label="Covenants">
            <thead>
              <tr>
                <th>Covenant</th>
                <th className="num">Level</th>
                <th>Test</th>
              </tr>
            </thead>
            <tbody>
              {covenants.map((c) => (
                <tr key={c.name}>
                  <td>{c.name}</td>
                  <NumCell>{formatMultiple(c.level)}</NumCell>
                  <td>{labelOf(c.test)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      )}
    </Card>
  );
}

function CreditPerformance({
  perf,
  credit,
  company,
}: {
  perf: InvestmentPerformance;
  credit: CreditBlock;
  company: string;
}): ReactNode {
  return (
    <>
      <CreditTermsCard credit={credit} />
      <UnderwritingCard id={perf.investmentId} company={company} />
      <CreditQuartersCard credit={credit} company={company} />
      <div className="pb-two-col">
        <AmortizationCard credit={credit} />
        <CallProtectionCard credit={credit} asOf={perf.asOf} />
      </div>
      <div className="pb-two-col">
        <CovenantsCard credit={credit} />
        <OutlookCard id={perf.investmentId} />
      </div>
    </>
  );
}

/* ---- Fund commitment positions (decision 0027) ---- */

/**
 * A fund commitment's position holds no company: no entry snapshot, no quarterly series and no
 * base case. The tab says so once, points to where its account is kept, and keeps the outlook,
 * which every position has.
 */
function FundPerformance({ id }: { id: string }): ReactNode {
  return (
    <>
      <Card testId="deal-fund-performance">
        <SectionHeader>Performance</SectionHeader>
        <p>
          A fund commitment holds no company figures: no growth since entry, no quarterly series and
          no sponsor base case. What was called, distributed and is still unfunded is kept on its
          commitment, and its value is on the Valuations tab.
        </p>
        <p className="pb-meta pb-deal-note">
          <Link to="/capital-activity/commitments">Open commitments</Link>
        </p>
      </Card>
      <OutlookCard id={id} />
    </>
  );
}

/**
 * Performance tab (docs/04 M9, docs/08 section 4): growth since entry, value creation (the
 * company's bridge, the indexed lines and entry against current metrics), the position against
 * the sponsor's underwritten base case, the approved quarterly series with the source of each
 * quarter, and highlights for equity and CV positions; terms, the loan against the base case it
 * was underwritten on, quarterly credit metrics and schedules for private credit; the realization
 * outlook, with its edit for the deal team, for every position. A fund commitment's position has
 * none of the company sections, and its company figures are not asked for.
 */
export function PerformanceTab(): ReactNode {
  const id = useDealId();
  const detail = useDealDetail();
  const isFund = detail.data !== undefined && isFundPosition(detail.data);
  // Which view applies is a fact of the position, so its figures wait until the position has
  // answered (with data or with an error, which the workspace above reports).
  const q = useQuery({
    ...investmentPerformanceQuery(id),
    enabled: !detail.isPending && !isFund,
  });
  if (isFund) return <FundPerformance id={id} />;
  if (detail.isPending || q.isPending) return <PageSkeleton tiles={5} rows={6} />;
  if (q.isLoadingError) {
    return (
      <UnavailableState
        card
        error={q.error}
        subject="Performance history"
        notReady={{
          title: 'Performance history is not available for this position in this build',
          detail: 'The Overview tab still shows the latest approved quarter from the one-pager.',
        }}
        errorTitle="Performance history could not load"
        testId="deal-performance-unavailable"
      />
    );
  }
  const perf = q.data;
  const company = detail.data?.companyName ?? 'this position';
  return perf.credit !== null ? (
    <CreditPerformance perf={perf} credit={perf.credit} company={company} />
  ) : (
    <EquityPerformance perf={perf} company={company} />
  );
}
