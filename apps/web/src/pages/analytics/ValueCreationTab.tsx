import { useId, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import { keepPreviousData, useMutation, useQuery } from '@tanstack/react-query';
import { Button, Dropdown, Label, Option, Switch } from '@fluentui/react-components';
import { ArrowDownload16Regular } from '@fluentui/react-icons';
import type { ValueCreation, ValueCreationFilters, ValueCreationPosition } from '@pb/contracts';
import { describeActionError } from '../../app/mutations.js';
import { BridgeChart, ScatterChart } from '../../components/charts/index.js';
import { UnavailableState } from '../../components/UnavailableState.js';
import {
  Card,
  EmptyState,
  Field,
  NumCell,
  PageContext,
  PageSkeleton,
  ReasonCell,
  SectionHeader,
  StatTile,
  TableWrap,
  Toolbar,
} from '../../components/ui.js';
import { ActionStatus } from '../../components/WorkflowActions.js';
import {
  formatDate,
  formatMoic,
  formatMoneyM,
  formatMultiple,
  formatPct,
  irrDisplay,
  MISSING,
  plural,
} from '../../lib/format.js';
import { anyConverted, inBookCurrency, keptIn } from '../../lib/currency-words.js';
import { useNarrowScreen } from '../../lib/media.js';
import { balanceTiles } from '../../lib/tiles.js';
import { openReasons } from '../../lib/value-words.js';
import { useActionLog } from '../../lib/workflow.js';
import { csvRowCount, downloadText, exportResult } from '../monitoring/monitoring.js';
import { fetchValueCreationExport, valueCreationQuery } from './value-creation-queries.js';
import { hasFilters } from './value-creation-filters.js';
import { shownView } from './value-creation-view.js';
import type { ShownView } from './value-creation-view.js';
import { AddFilesLine } from '../book/AddFilesLine.js';
import { useValueCreationFilters } from './useValueCreationFilters.js';
import { ValueCreationFilterBar } from './ValueCreationFilterBar.js';
import {
  canOpenEbitda,
  DEFAULT_SORT,
  EXCHANGE_RATE,
  exportFileName,
  formatSignedMoneyM,
  gainReason,
  GROWTH_MEASURES,
  growthMeasure,
  growthPoints,
  leftOutText,
  MARK_AND_TIMING,
  nextSort,
  portfolioBridgeSteps,
  positionsText,
  sortPositions,
} from './value-creation.js';
import type { GrowthMeasure, SortKey, SortState } from './value-creation.js';
import './analytics.css';

type Portfolio = ValueCreation['portfolio'];

/** The headline: our gain over the positions it is split for, the three drivers and mark and timing. */
function HeadlineTiles({ portfolio }: { portfolio: Portfolio }): ReactNode {
  const g = portfolio.gainByDriver;
  return (
    <div ref={balanceTiles} className="pb-tiles" data-testid="value-creation-tiles">
      <StatTile
        wide
        label="Our gain"
        value={formatMoneyM(portfolio.gain)}
        hint={
          portfolio.positions === 0
            ? 'Not calculable: no position can be split by driver'
            : `NAV plus distributions less invested, ${positionsText(portfolio.positions)}`
        }
      />
      <StatTile
        label="EBITDA growth"
        value={formatSignedMoneyM(g?.ebitdaGrowth ?? null)}
        hint="Earnings growth at the entry multiple, at our stake"
      />
      <StatTile
        label="Multiple expansion"
        value={formatSignedMoneyM(g?.multipleExpansion ?? null)}
        hint="Change in EV / EBITDA on current earnings, at our stake"
      />
      <StatTile
        label="Debt paydown"
        value={formatSignedMoneyM(g?.debtPaydown ?? null)}
        hint="Fall in net debt since entry, at our stake"
      />
      <StatTile
        label={MARK_AND_TIMING}
        value={formatSignedMoneyM(g?.other ?? null)}
        hint="The rest of our gain"
      />
      {g?.exchangeRate === undefined ? null : (
        <StatTile
          label={EXCHANGE_RATE}
          value={formatSignedMoneyM(g.exchangeRate)}
          hint="What its change did to positions kept in another currency"
        />
      )}
    </div>
  );
}

/** The positions the split leaves out: a quiet count, the positions and their reasons on demand. */
function NotCalculableNote({
  positions,
}: {
  positions: readonly ValueCreationPosition[];
}): ReactNode {
  const left = positions.filter((p) => p.gainNotCalculable !== null);
  if (left.length === 0) return null;
  return (
    <details
      className="pb-details pb-analytics-details"
      data-testid="value-creation-not-calculable"
    >
      <summary>
        {left.length === 1
          ? '1 position is not in this split'
          : `${left.length} positions are not in this split`}
      </summary>
      <ul className="pb-list">
        {left.map((p) => (
          <li key={p.id}>
            {p.companyName} ({p.investmentNumber}): {gainReason(p)}
          </li>
        ))}
      </ul>
    </details>
  );
}

/** Under a bridge that has the part of the exchange rate (docs/08 rule 19.7). */
const WHAT_THE_RATE_DID =
  'The other parts of a position kept in another currency count at the exchange rate of the day of its value; the exchange rate is the rest of its gain in US dollars.';

function BridgeCard({ view }: { view: ShownView }): ReactNode {
  const [open, setOpen] = useState(false);
  const { portfolio } = view;
  const steps = portfolioBridgeSteps(portfolio, open);
  const g = portfolio.gainByDriver;
  return (
    <Card testId="value-creation-bridge-card">
      {/* The bridge is the section's chart, so its title is the section's. */}
      <SectionHeader
        aside={portfolio.positions === 0 ? undefined : `Over ${positionsText(portfolio.positions)}`}
        actions={
          steps === null || g === null ? undefined : (
            <Switch
              checked={open}
              disabled={!canOpenEbitda(g)}
              onChange={(_e, data) => setOpen(data.checked)}
              label="Split EBITDA growth into revenue and margin"
            />
          )
        }
      >
        Our gain by driver
      </SectionHeader>
      {steps === null || g === null ? (
        <EmptyState
          title="No position can be split by driver as of this date"
          detail="The split needs an approved entry snapshot with a positive equity value, an approved quarter with positive EBITDA and a Locked valuation. The reasons are listed below, position by position."
        />
      ) : (
        <>
          <BridgeChart
            title="Our gain by driver"
            hideCaption
            subtitle="Invested capital to value now (NAV plus distributions)"
            steps={steps}
            kind="money"
            summary={`Our gain of ${formatMoneyM(portfolio.gain)} over ${positionsText(portfolio.positions)}: EBITDA growth ${formatSignedMoneyM(g.ebitdaGrowth)}, multiple expansion ${formatSignedMoneyM(g.multipleExpansion)}, debt paydown ${formatSignedMoneyM(g.debtPaydown)}${g.exchangeRate === undefined ? '' : `, exchange rate ${formatSignedMoneyM(g.exchangeRate)}`} and mark and timing ${formatSignedMoneyM(g.other)}, from ${formatMoneyM(portfolio.invested)} invested to ${formatMoneyM(portfolio.totalValue)} of value now.`}
            testId="value-creation-bridge"
          />
          {/* One line under the chart; how the split is made, on demand. */}
          <div className="pb-analytics-note" data-testid="value-creation-bridge-note">
            <p className="pb-meta">
              Each driver is the company&apos;s own, taken at our entry stake; mark and timing is
              what is left.
              {g.exchangeRate === undefined ? null : ` ${WHAT_THE_RATE_DID}`}
            </p>
            <details className="pb-details pb-analytics-details">
              <summary>How the split works</summary>
              <p>
                Each position&apos;s gain is set against its company&apos;s bridge at our entry
                stake (our invested capital over the company&apos;s equity value at entry): EBITDA
                growth at the entry multiple, then the change in the multiple, then the fall in net
                debt. Mark and timing is the rest of our gain: our mark against the company&apos;s
                value, fees, the timing of cash flows, follow-on investments and realizations.
              </p>
            </details>
          </div>
        </>
      )}
      <NotCalculableNote positions={view.positions} />
    </Card>
  );
}

function GrowthCard({ positions }: { positions: readonly ValueCreationPosition[] }): ReactNode {
  const [measure, setMeasure] = useState<GrowthMeasure>('mark');
  const id = useId();
  const words = growthMeasure(measure);
  const { points, leftOut, seriesNames, ahead } = growthPoints(positions, measure);
  return (
    <Card testId="value-creation-growth-card">
      {/* The scatter is the section's chart, so its title is the section's. */}
      <SectionHeader aside="Since entry, one mark per company">
        Valuation growth against EBITDA growth
      </SectionHeader>
      <Toolbar>
        <Field>
          <Label htmlFor={id}>Valuation measure</Label>
          <Dropdown
            id={id}
            className="pb-analytics-filter"
            data-testid="value-creation-measure"
            value={words.label}
            selectedOptions={[measure]}
            onOptionSelect={(_e, d) =>
              setMeasure(GROWTH_MEASURES.find((m) => m.key === d.optionValue)?.key ?? 'mark')
            }
          >
            {GROWTH_MEASURES.map((m) => (
              <Option key={m.key} value={m.key}>
                {m.label}
              </Option>
            ))}
          </Dropdown>
        </Field>
        <span className="pb-meta" data-testid="value-creation-measure-note">
          Levered equity usually grows faster than EBITDA; enterprise value is the like-for-like
          view.
        </span>
      </Toolbar>
      {points.length === 0 ? (
        <EmptyState
          title="No position has both figures"
          detail={`The chart needs EBITDA growth since entry and ${words.missing} for a position.`}
        />
      ) : (
        <>
          <ScatterChart
            title="Valuation growth against EBITDA growth"
            hideCaption
            subtitle="The dashed line is where the two are equal"
            points={points}
            xLabel="EBITDA growth since entry"
            yLabel={words.axis}
            xKind="pct"
            yKind="pct"
            seriesNames={seriesNames}
            seriesLabel="Side of the line"
            equalLine
            clampOutliers
            summary={`${words.summary} against the company's EBITDA growth since entry for ${plural(points.length, 'position')}; ${ahead} sit above the line where the two are equal.`}
            testId="value-creation-scatter"
          />
          <p className="pb-meta pb-analytics-note">
            {`${ahead} of ${plural(points.length, 'mark')} ${ahead === 1 ? 'sits' : 'sit'} above the line: ${words.subject} grew faster than the company EBITDA.`}
            {leftOut > 0
              ? ` ${plural(leftOut, 'position')} ${leftOut === 1 ? 'has' : 'have'} no EBITDA growth or no ${words.missing} and ${leftOut === 1 ? 'is' : 'are'} not plotted.`
              : ''}
          </p>
        </>
      )}
    </Card>
  );
}

interface Column {
  key: SortKey;
  /** The words on screen. */
  label: string;
  /** Words the group over the column shows, kept in the column's own name for a screen reader. */
  before?: string;
  after?: string;
  numeric: boolean;
  /** The group the column sits under; a column with none spans both header rows. */
  group?: string;
}

const RATE_COLUMN: Column = {
  key: 'gainExchangeRate',
  label: EXCHANGE_RATE,
  before: 'Gain:',
  numeric: true,
  group: 'Gain by driver',
};

const COLUMNS: readonly Column[] = [
  { key: 'investmentNumber', label: 'Inv #', numeric: false },
  { key: 'companyName', label: 'Company', numeric: false },
  {
    key: 'entryMultiple',
    label: 'Entry',
    after: 'EV / EBITDA',
    numeric: true,
    group: 'EV / EBITDA',
  },
  {
    key: 'currentMultiple',
    label: 'Current',
    after: 'EV / EBITDA',
    numeric: true,
    group: 'EV / EBITDA',
  },
  {
    key: 'entryLeverage',
    label: 'Entry',
    after: 'net debt / EBITDA',
    numeric: true,
    group: 'Net debt / EBITDA',
  },
  {
    key: 'currentLeverage',
    label: 'Current',
    after: 'net debt / EBITDA',
    numeric: true,
    group: 'Net debt / EBITDA',
  },
  {
    key: 'ebitdaGrowth',
    label: 'EBITDA',
    after: 'growth',
    numeric: true,
    group: 'Growth since entry',
  },
  {
    key: 'valuationGrowth',
    label: 'Mark',
    after: 'growth',
    numeric: true,
    group: 'Growth since entry',
  },
  { key: 'stake', label: 'Entry stake', numeric: true },
  { key: 'gain', label: 'Our gain', numeric: true },
  {
    key: 'gainEbitdaGrowth',
    label: 'EBITDA growth',
    before: 'Gain:',
    numeric: true,
    group: 'Gain by driver',
  },
  {
    key: 'gainMultipleExpansion',
    label: 'Multiple',
    before: 'Gain:',
    after: 'expansion',
    numeric: true,
    group: 'Gain by driver',
  },
  {
    key: 'gainDebtPaydown',
    label: 'Debt paydown',
    before: 'Gain:',
    numeric: true,
    group: 'Gain by driver',
  },
  {
    key: 'gainOther',
    label: 'Mark and timing',
    before: 'Gain:',
    numeric: true,
    group: 'Gain by driver',
  },
  { key: 'grossMoic', label: 'Gross MOIC', numeric: true },
  { key: 'grossIrr', label: 'Gross IRR', numeric: true },
];

/** The columns with the part of the exchange rate after the other parts, where one gain has it. */
const COLUMNS_WITH_RATE: readonly Column[] = COLUMNS.flatMap((c) =>
  c.key === 'gainOther' ? [c, RATE_COLUMN] : [c],
);

/** The first column of each group, which a hairline sets off from the column before it. */
const GROUP_STARTS: ReadonlySet<SortKey> = new Set(
  COLUMNS.filter((c, i) => c.group !== undefined && COLUMNS[i - 1]?.group !== c.group).map(
    (c) => c.key,
  ),
);

/** The class of a column's cells: its alignment, and the hairline at the start of a group. */
function cellClass(c: Column): string | undefined {
  const names = [
    c.numeric ? 'num' : '',
    GROUP_STARTS.has(c.key) ? 'is-group-start' : '',
    c.key === 'investmentNumber' ? 'pb-vc-key' : '',
    c.key === 'companyName' ? 'pb-vc-company' : '',
  ].filter(Boolean);
  return names.length === 0 ? undefined : names.join(' ');
}

/** A column's sort: the short words on screen, the whole name for a screen reader. */
function SortButton({
  c,
  sort,
  onSort,
  sub = false,
}: {
  c: Column;
  sort: SortState;
  onSort: (key: SortKey) => void;
  /** The second sort of a header that holds two (the number under the company, on a phone). */
  sub?: boolean;
}): ReactNode {
  const active = sort.key === c.key;
  return (
    <button
      type="button"
      className={sub ? 'pb-sort pb-sort-sub' : 'pb-sort'}
      onClick={() => onSort(c.key)}
    >
      <span>
        {c.before === undefined ? null : (
          <>
            <span className="pb-visually-hidden">{c.before}</span>{' '}
          </>
        )}
        {c.label}
        {c.after === undefined ? null : (
          <>
            {' '}
            <span className="pb-visually-hidden">{c.after}</span>
          </>
        )}
      </span>
      {active ? (
        // One mark that turns when the order flips.
        <span
          className={
            sort.direction === 'descending' ? 'pb-sort-mark is-descending' : 'pb-sort-mark'
          }
          aria-hidden="true"
        >
          ▲
        </span>
      ) : null}
    </button>
  );
}

/** A column's sortable header. */
function SortHeader({
  c,
  sort,
  onSort,
  rowSpan,
}: {
  c: Column;
  sort: SortState;
  onSort: (key: SortKey) => void;
  rowSpan?: number;
}): ReactNode {
  return (
    <th
      scope="col"
      rowSpan={rowSpan}
      className={cellClass(c)}
      aria-sort={sort.key === c.key ? sort.direction : 'none'}
    >
      <SortButton c={c} sort={sort} onSort={onSort} />
    </th>
  );
}

const IDENTITY_KEYS: readonly SortKey[] = ['companyName', 'investmentNumber'];

/**
 * On a phone, the header of the one cell that names a row: the company with its investment number
 * under it. It keeps the sort of each, so nothing a wider screen sorts by is lost.
 */
function IdentityHeader({
  sort,
  onSort,
}: {
  sort: SortState;
  onSort: (key: SortKey) => void;
}): ReactNode {
  return (
    <th
      scope="col"
      rowSpan={2}
      className="pb-vc-company"
      aria-sort={IDENTITY_KEYS.includes(sort.key) ? sort.direction : 'none'}
    >
      {IDENTITY_KEYS.map((key, i) => {
        const c = COLUMNS.find((column) => column.key === key);
        return c === undefined ? null : (
          <SortButton key={key} c={c} sort={sort} onSort={onSort} sub={i > 0} />
        );
      })}
    </th>
  );
}

function PositionRow({
  p,
  narrow,
  withRate,
}: {
  p: ValueCreationPosition;
  narrow: boolean;
  /** Whether the table has the column of the exchange rate. */
  withRate: boolean;
}): ReactNode {
  const g = p.gainByDriver;
  const why = openReasons(p);
  const under = [narrow ? p.investmentNumber : null, keptIn(p.converted)].filter(
    (part) => part !== null,
  );
  return (
    <tr>
      {narrow ? null : (
        <td className="pb-vc-key">
          <span className="pb-key">{p.investmentNumber}</span>
        </td>
      )}
      <td className="pb-vc-company">
        <Link to="/portfolio/$id/performance" params={{ id: p.id }}>
          {p.companyName}
        </Link>
        {/* The gain of a sold position is what was distributed and is still owed, less what was invested. */}
        {p.isActive ? null : <span className="pb-analytics-realized">Realized</span>}
        {/* On a phone the number is the company's sub-line: the one held cell names the row. */}
        {under.length === 0 ? null : <span className="pb-cell-sub">{under.join('. ')}</span>}
      </td>
      <NumCell className="is-group-start">{formatMultiple(p.entry?.evToEbitda ?? null)}</NumCell>
      <NumCell>{formatMultiple(p.current?.evToEbitda ?? null)}</NumCell>
      <NumCell className="is-group-start">
        {formatMultiple(p.entry?.netDebtToEbitda ?? null)}
      </NumCell>
      <NumCell>{formatMultiple(p.current?.netDebtToEbitda ?? null)}</NumCell>
      <NumCell className="is-group-start">{formatPct(p.growth.ebitdaGrowth)}</NumCell>
      <ReasonCell text={formatPct(p.valuationGrowth)} why={why.grossMoic} />
      <NumCell>{formatPct(p.stake)}</NumCell>
      <ReasonCell text={formatMoneyM(p.gain)} why={why.grossMoic} />
      {g === null ? (
        // The four parts share one cell: the placeholder, and beside it the reason in words.
        <td colSpan={withRate ? 5 : 4} className="is-missing pb-analytics-reason is-group-start">
          {MISSING}
          {p.gainNotCalculable === null ? null : ` ${gainReason(p) ?? ''}`}
        </td>
      ) : (
        <>
          <NumCell className="is-group-start">{formatSignedMoneyM(g.ebitdaGrowth)}</NumCell>
          <NumCell>{formatSignedMoneyM(g.multipleExpansion)}</NumCell>
          <NumCell>{formatSignedMoneyM(g.debtPaydown)}</NumCell>
          <NumCell>{formatSignedMoneyM(g.other)}</NumCell>
          {/* A position kept in the currency of the page has no such part. */}
          {withRate ? <NumCell>{formatSignedMoneyM(g.exchangeRate ?? '0')}</NumCell> : null}
        </>
      )}
      <ReasonCell text={formatMoic(p.grossMoic)} why={why.grossMoic} />
      <ReasonCell text={irrDisplay(p)} why={why.grossIrr} />
    </tr>
  );
}

function PositionsCard({ view }: { view: ShownView }): ReactNode {
  const [sort, setSort] = useState<SortState>(DEFAULT_SORT);
  // A phone holds one identity cell (the company, its number under it): a held number alone
  // would not say which company a row of figures belongs to once it is scrolled.
  const narrow = useNarrowScreen();
  const withRate = view.positions.some((p) => p.gainByDriver?.exchangeRate !== undefined);
  const all = withRate ? COLUMNS_WITH_RATE : COLUMNS;
  const columns = narrow ? all.filter((c) => c.key !== 'investmentNumber') : all;
  const rows = sortPositions(view.positions, sort);
  const onSort = (key: SortKey): void => setSort((current) => nextSort(current, key));
  return (
    <Card testId="value-creation-positions">
      <SectionHeader aside={`${positionsText(view.positions.length)}; a company opens its deal`}>
        Positions
      </SectionHeader>
      <TableWrap label="Value creation by position" tall>
        <table
          className="pb-table pb-analytics-dense pb-vc-table"
          aria-label="Value creation by position"
        >
          {/* Two header rows: the groups over their columns, and each column once (a column on
              its own spans both rows), so every column keeps exactly one header with a sort. */}
          <thead>
            <tr>
              {columns.map((c, i) => {
                if (narrow && c.key === 'companyName')
                  return <IdentityHeader key={c.key} sort={sort} onSort={onSort} />;
                if (c.group === undefined)
                  return <SortHeader key={c.key} c={c} sort={sort} onSort={onSort} rowSpan={2} />;
                if (columns[i - 1]?.group === c.group) return null;
                const span = columns.filter((x) => x.group === c.group).length;
                return (
                  <th
                    key={c.group}
                    scope="colgroup"
                    colSpan={span}
                    className="pb-vc-group is-group-start"
                  >
                    {c.group}
                  </th>
                );
              })}
            </tr>
            <tr>
              {columns
                .filter((c) => c.group !== undefined)
                .map((c) => (
                  <SortHeader key={c.key} c={c} sort={sort} onSort={onSort} />
                ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((p) => (
              <PositionRow key={p.id} p={p} narrow={narrow} withRate={withRate} />
            ))}
          </tbody>
        </table>
      </TableWrap>
    </Card>
  );
}

/**
 * Export CSV and the line that reports how it went, in the tab's context row. The export is the
 * API's (audited, SEC-11.1), asked with the filters of this view, which it applies by the rule the
 * page filtered its rows with.
 */
function ExportCsv({ asOf, filters }: { asOf: string; filters: ValueCreationFilters }): ReactNode {
  const log = useActionLog();
  const exporter = useMutation({ mutationFn: fetchValueCreationExport });
  const exportCsv = (): void => {
    const fileName = exportFileName(asOf);
    exporter.mutate(filters, {
      onSuccess: (csv) => {
        downloadText(fileName, csv, 'text/csv');
        log.record('good', exportResult(csvRowCount(csv), fileName));
      },
      onError: (error) => log.record('bad', `Export CSV: ${describeActionError(error)}`),
    });
  };
  return (
    <>
      <ActionStatus latest={log.latest} testId="value-creation-action-status" />
      <Button
        size="small"
        appearance="outline"
        icon={<ArrowDownload16Regular />}
        data-testid="value-creation-export"
        disabled={exporter.isPending}
        onClick={exportCsv}
      >
        Export CSV
      </Button>
    </>
  );
}

/**
 * Analytics, Value creation (docs/04 M13 and M20, docs/08 section 8): our gain and how it splits
 * into EBITDA growth, multiple expansion, debt paydown and mark and timing; valuation growth
 * against EBITDA growth per company, on our mark, the company equity value or the enterprise
 * value; and the positions with their entry and current multiples, our entry stake, the parts of
 * the gain, MOIC and IRR. The filters narrow the positions, and every figure is the roll-up of the
 * rows that pass (value-creation-view.ts), the rule the API rolls the whole book up by.
 */
export function ValueCreationTab(): ReactNode {
  const q = useQuery({ ...valueCreationQuery, placeholderData: keepPreviousData });
  const [filters, setFilters] = useValueCreationFilters();
  const view = q.data;
  const shown = useMemo(
    () => (view === undefined ? null : shownView(view, filters)),
    [view, filters],
  );
  if (q.isPending) return <PageSkeleton tiles={5} rows={6} />;
  if (q.isError) return <UnavailableState card error={q.error} subject="Value creation" />;
  if (view === undefined || shown === null) return null;
  const left = leftOutText(view.leftOut);
  const asOf = `As of ${formatDate(view.asOf)}`;
  if (view.positions.length === 0) {
    return (
      <Card>
        <EmptyState
          title="No equity or continuation vehicle positions"
          detail={`Value creation is measured for equity co-investments and continuation vehicles visible to you, as of ${formatDate(view.asOf)}.${left === null ? '' : ` ${left}`}`}
        />
        <AddFilesLine without={['holding']} />
      </Card>
    );
  }
  const scope = [
    asOf,
    'Equity and continuation vehicle positions visible to you',
    hasFilters(filters)
      ? 'Active and realized, narrowed by the filters below'
      : 'Active and realized',
    ...inBookCurrency(anyConverted(view.positions)),
  ];
  const bar = (
    <ValueCreationFilterBar
      positions={view.positions}
      shown={shown.positions.length}
      filters={filters}
      onChange={setFilters}
    />
  );
  if (shown.positions.length === 0) {
    return (
      <>
        <PageContext items={scope} note={left ?? undefined} />
        {bar}
        <Card testId="value-creation-no-match">
          <EmptyState
            title="No position matches these filters"
            detail="Pick another vehicle, sponsor, sector, deal type, entry year or status, or clear the filters."
          />
        </Card>
      </>
    );
  }
  return (
    <>
      <PageContext
        items={scope}
        note={left ?? undefined}
        controls={<ExportCsv asOf={view.asOf} filters={filters} />}
      />
      <HeadlineTiles portfolio={shown.portfolio} />
      {bar}
      <BridgeCard view={shown} />
      <GrowthCard positions={shown.positions} />
      <PositionsCard view={shown} />
    </>
  );
}
