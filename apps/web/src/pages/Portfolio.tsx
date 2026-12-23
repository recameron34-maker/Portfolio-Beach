import { useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import {
  Button,
  Dropdown,
  Input,
  Label,
  Option,
  Switch,
  ToggleButton,
} from '@fluentui/react-components';
import {
  ArrowDownload16Regular,
  ChevronLeft16Regular,
  ChevronRight16Regular,
  Search16Regular,
  TextDensity16Regular,
} from '@fluentui/react-icons';
import { AgGridReact } from 'ag-grid-react';
import type { ColDef, GridApi, ICellRendererParams, ValueGetterParams } from 'ag-grid-community';
import type { InvestmentSummary } from '@pb/contracts';
import { privateMode } from '../app/env.js';
import { PORTFOLIO_TABS } from '../app/nav.js';
import { investmentsQuery } from '../app/queries.js';
import { derived, tokens } from '../app/theme.js';
import { Badge, Card, EmptyState, ErrorState, PageHeader, TabNav } from '../components/ui.js';
import { gridThemes } from '../lib/grid.js';
import { BOOK_CURRENCY, currencyName } from '../lib/currency-words.js';
import { POSITION_DEAL_TYPES } from '../lib/labels.js';
import { useNarrowScreen } from '../lib/media.js';
import {
  entryDay,
  irrBasis,
  navBasis,
  NO_INVESTMENT_DATE,
  noIrrReason,
  openReasons,
  paidInBasis,
  paymentsBasis,
  rowNotes,
} from '../lib/value-words.js';
import {
  formatDate,
  formatMoic,
  formatMoneyM,
  irrDisplay,
  labelOf,
  MISSING,
  plural,
} from '../lib/format.js';
import { useActionLog } from '../lib/workflow.js';
import { AddFilesLine } from './book/AddFilesLine.js';
import { POSITIONS, useNoneOnRecord } from './book/nothing-on-record.js';
import { RecordButton, RecordResult } from './book/RecordButton.js';

const DEAL_TYPES = [{ value: '', label: 'All deal types' }, ...POSITION_DEAL_TYPES];

type DecimalField = 'invested' | 'distributions' | 'nav' | 'grossMoic' | 'grossIrr';

/** Orders the values of a column that are there; one that is open sorts last either way. */
const openLast =
  (compare: (a: string, b: string) => number) =>
  (
    a: string | null,
    b: string | null,
    _nodeA: unknown,
    _nodeB: unknown,
    isDescending: boolean,
  ): number => {
    if (a !== null && b !== null) return compare(a, b);
    if (a === b) return 0;
    // The grid negates the result for a descending sort, so the sign flips to keep nulls last.
    return (a === null ? 1 : -1) * (isDescending ? -1 : 1);
  };

/** Decimal strings compared as numbers. */
const compareDecimals = openLast((a, b) => Number(a) - Number(b));
/** Days as the API writes them ("2021-06-30"), which sort as text. */
const compareDays = openLast((a, b) => (a < b ? -1 : a > b ? 1 : 0));

/** The number filter reads the decimal string as a number; a null stays out of every range. */
function decimalFilterValue(p: ValueGetterParams<InvestmentSummary>): number | null {
  const field = p.colDef.field as DecimalField | undefined;
  const value = field === undefined ? undefined : p.data?.[field];
  return value === null || value === undefined ? null : Number(value);
}

/**
 * The grid in the app's quiet table look (docs/06 section 2): an unfilled header in muted ink over
 * a stronger rule, no rules between columns and no frame, and a table's 8px at the sides of each
 * cell (the grid reaches 8px past its section, as a table does). The shared themes of lib/grid.ts
 * stay as they are; this page sets its look on top of them.
 */
const quietGrid = {
  headerBackgroundColor: tokens.ui.bg,
  headerTextColor: derived.mutedStrong,
  headerFontWeight: 600,
  headerColumnBorder: false,
  headerColumnResizeHandleColor: tokens.ui.border,
  headerRowBorder: { color: derived.borderStrong },
  pinnedColumnBorder: { color: derived.hairline },
  wrapperBorder: false,
  wrapperBorderRadius: 0,
  cellHorizontalPadding: 8,
  accentColor: tokens.brand.accent,
} as const;
const themes = {
  comfortable: gridThemes.comfortable.withParams(quietGrid),
  compact: gridThemes.compact.withParams(quietGrid),
};

const decimalColumn: Pick<
  ColDef<InvestmentSummary>,
  'type' | 'cellClass' | 'comparator' | 'filter' | 'filterValueGetter'
> = {
  type: 'rightAligned',
  // The type's own class names a right-aligned cell; a cellClass given here replaces it, so both.
  cellClass: ['ag-right-aligned-cell', 'pb-num'],
  comparator: compareDecimals,
  filter: 'agNumberColumnFilter',
  filterValueGetter: decimalFilterValue,
};

/** What the pointer is told over a figure: what it rests on, or why it is missing. */
const said = (
  row: InvestmentSummary | undefined,
  words: (row: InvestmentSummary) => string | null,
): string | null => (row === undefined ? null : words(row));

/** Over an amount: why it is open, or whether it is the payments or the totals of a statement. */
const amountBasis =
  (of: 'invested' | 'distributions', basis: typeof paymentsBasis) =>
  (row: InvestmentSummary): string | null =>
    openReasons(row)[of] ?? basis(row, [row.invested, row.distributions]);

/** The column of the file that has the words for a row's figures. */
const NOTES = 'notes';

/**
 * The currency a position is kept in, where the list has one in another than the book's: every
 * amount beside it is in the book's all the same (docs/08 rule 19.2).
 */
const KEPT_IN = 'keptIn';

/**
 * Identity first and pinned, then the figures, then the state, then the details: every column the
 * grid has always had, in the order a row is read. Long names clip with their whole text in a
 * tooltip. On a phone only the number stays pinned and the company is narrower, so the first
 * figure column fits whole beside it. A list with positions in more than one currency has one
 * column more, after the figures.
 */
// eslint-disable-next-line react-refresh/only-export-components -- its own test reads the columns
export const columnsFor = (narrow: boolean, mixed = false): ColDef<InvestmentSummary>[] => [
  { field: 'investmentNumber', headerName: 'Inv #', width: 88, pinned: 'left' },
  // A pinned column keeps its width (the grid flexes only the unpinned ones).
  {
    field: 'companyName',
    headerName: 'Company',
    pinned: narrow ? null : 'left',
    width: narrow ? 150 : 220,
    minWidth: narrow ? 140 : 200,
    tooltipField: 'companyName',
    // On a phone the name wraps to a second line rather than end in an ellipsis: it is the column
    // that says which position a row is.
    wrapText: narrow,
    autoHeight: narrow,
  },
  {
    field: 'invested',
    headerName: 'Invested',
    width: 104,
    ...decimalColumn,
    valueFormatter: (p) => formatMoneyM(p.value as string | null),
    tooltipValueGetter: (p) => said(p.data, amountBasis('invested', paidInBasis)),
  },
  {
    field: 'distributions',
    headerName: 'Distributed',
    width: 108,
    ...decimalColumn,
    valueFormatter: (p) => formatMoneyM(p.value as string | null),
    tooltipValueGetter: (p) => said(p.data, amountBasis('distributions', paymentsBasis)),
  },
  {
    field: 'nav',
    headerName: 'NAV',
    width: 100,
    ...decimalColumn,
    valueFormatter: (p) => formatMoneyM(p.value as string | null),
    // Which Locked valuation the figure rests on, and the cash since (docs/08 section 2).
    tooltipValueGetter: (p) => said(p.data, navBasis),
  },
  {
    field: 'grossMoic',
    headerName: 'Gross MOIC',
    width: 108,
    ...decimalColumn,
    valueFormatter: (p) => formatMoic(p.value as string | null),
    tooltipValueGetter: (p) => said(p.data, (row) => openReasons(row).grossMoic ?? null),
  },
  {
    field: 'grossIrr',
    headerName: 'Gross IRR',
    width: 100,
    ...decimalColumn,
    cellClassRules: {
      'pb-cell-nm': (p) => p.data?.irrFlag === 'short_period' || p.data?.irrFlag === 'multiple_irr',
    },
    valueFormatter: (p) => (p.data === undefined ? MISSING : irrDisplay(p.data)),
    tooltipValueGetter: (p) => said(p.data, (row) => noIrrReason(row) ?? irrBasis(row.reported)),
  },
  ...(mixed
    ? [
        {
          colId: KEPT_IN,
          headerName: 'Kept in',
          width: 92,
          valueGetter: (p: ValueGetterParams<InvestmentSummary>) =>
            p.data === undefined ? null : (p.data.converted?.from ?? BOOK_CURRENCY),
        },
      ]
    : []),
  {
    field: 'isActive',
    headerName: 'Status',
    width: 96,
    cellRenderer: StatusCell,
  },
  {
    field: 'vehicleName',
    headerName: 'Vehicle',
    flex: 1,
    minWidth: 170,
    tooltipField: 'vehicleName',
  },
  {
    field: 'sponsorName',
    headerName: 'Sponsor',
    flex: 1,
    minWidth: 170,
    tooltipField: 'sponsorName',
  },
  {
    field: 'dealType',
    headerName: 'Deal type',
    width: 164,
    valueFormatter: (p) => labelOf(p.value as string),
    tooltipValueGetter: (p) => labelOf(p.value as string),
  },
  {
    field: 'entryDate',
    headerName: 'Entry',
    width: 116,
    valueGetter: (p) => (p.data === undefined ? null : entryDay(p.data)),
    comparator: compareDays,
    valueFormatter: (p) => formatDate(p.value as string | null),
    tooltipValueGetter: (p) =>
      said(p.data, (row) => (entryDay(row) === null ? NO_INVESTMENT_DATE : null)),
  },
  {
    // In the file alone: the grid says this over each figure.
    colId: NOTES,
    headerName: 'Notes',
    hide: true,
    valueGetter: (p) => (p.data === undefined ? '' : rowNotes(p.data)),
  },
];

/**
 * The export keeps the columns in the order the file has always had, whatever the grid shows, and
 * ends with what the figures of a row rest on.
 */
// eslint-disable-next-line react-refresh/only-export-components -- its own test reads the file
export const EXPORT_COLUMNS: (keyof InvestmentSummary | typeof NOTES | typeof KEPT_IN)[] = [
  'investmentNumber',
  'companyName',
  'sponsorName',
  'vehicleName',
  'dealType',
  'entryDate',
  'invested',
  'distributions',
  'nav',
  'grossMoic',
  'grossIrr',
  'isActive',
  NOTES,
];

/** The same for a list with positions in more than one currency: it says which each is kept in. */
// eslint-disable-next-line react-refresh/only-export-components -- its own test reads the columns
export const MIXED_EXPORT_COLUMNS: typeof EXPORT_COLUMNS = EXPORT_COLUMNS.flatMap((column) =>
  column === NOTES ? [KEPT_IN, NOTES] : [column],
);

/** "12 positions shown", or "3 of 12 positions shown" while a filter hides some of the page. */
function shownLabel(displayed: number | null, loaded: number): string {
  const shown = displayed ?? loaded;
  return shown === loaded
    ? `${plural(loaded, 'position')} shown`
    : `${shown} of ${plural(loaded, 'position')} shown`;
}

/**
 * Marks the grid's frame while columns lie beyond its right edge, so the stylesheet shades that
 * edge as a table's frame does: the scrolled range against the width of the unpinned columns.
 */
function markMoreAfter(frame: HTMLElement | null, api: GridApi<InvestmentSummary>): void {
  if (frame === null) return;
  const { right } = api.getHorizontalPixelRange();
  const width = api.getDisplayedCenterColumns().reduce((sum, c) => sum + c.getActualWidth(), 0);
  frame.toggleAttribute('data-more-after', right < width - 1);
}

function StatusCell(p: ICellRendererParams<InvestmentSummary, boolean>): ReactNode {
  return p.value === true ? (
    <Badge tone="brand">Active</Badge>
  ) : (
    <Badge tone="neutral">Realized</Badge>
  );
}

export function PortfolioPage(): ReactNode {
  const [dealType, setDealType] = useState('');
  const [activeOnly, setActiveOnly] = useState(true);
  const [cursors, setCursors] = useState<string[]>([]);
  const [quick, setQuick] = useState('');
  const [compact, setCompact] = useState(false);
  // Rows the grid shows after its own quick filter and column filters, from the grid itself.
  const [displayed, setDisplayed] = useState<number | null>(null);
  const gridRef = useRef<AgGridReact<InvestmentSummary>>(null);
  const gridFrame = useRef<HTMLDivElement>(null);
  const edges = (e: { api: GridApi<InvestmentSummary> }): void =>
    markMoreAfter(gridFrame.current, e.api);
  const navigate = useNavigate();
  const filters = useMemo(
    () => ({
      dealType: dealType === '' ? undefined : dealType,
      active: activeOnly ? ('true' as const) : undefined,
      cursor: cursors[cursors.length - 1],
      limit: 100,
    }),
    [dealType, activeOnly, cursors],
  );
  const page = useQuery(investmentsQuery(filters));
  const log = useActionLog();
  const narrow = useNarrowScreen();
  const mixed = page.data?.items.some((p) => p.converted !== undefined) === true;
  const columns = useMemo(() => columnsFor(narrow, mixed), [narrow, mixed]);
  const isEmpty = page.data?.items.length === 0 && dealType === '' && cursors.length === 0;
  const start = useNoneOnRecord(POSITIONS, isEmpty);
  if (page.isError) return <ErrorState title="Portfolio unavailable" detail={page.error.message} />;
  const open = (id: string) => void navigate({ to: '/portfolio/$id', params: { id } });
  const morePages = cursors.length > 0 || (page.data?.nextCursor ?? null) !== null;
  const header = (
    <>
      <PageHeader
        title="Portfolio"
        meta={
          page.data !== undefined
            ? `As of ${formatDate(page.data.asOf)}.${mixed ? ` Every amount is in ${currencyName(BOOK_CURRENCY)}.` : ''}${isEmpty ? '' : ' Open a row for the one-pager.'}`
            : undefined
        }
        actions={<RecordButton kind="holding" primary onSaid={log.record} />}
      />
      <TabNav label="Portfolio" items={PORTFOLIO_TABS} />
      <RecordResult log={log} />
    </>
  );
  if (start.isNone)
    return (
      <>
        {header}
        <Card>
          <EmptyState
            title="No positions on record yet"
            detail="A position appears here with its vehicle, cost, value and returns."
            testId="portfolio-empty"
          />
          <AddFilesLine />
        </Card>
      </>
    );
  return (
    <>
      {header}
      {/* One row of controls over the grid; the tab names the page, so no section title. */}
      <div className="pb-grid-toolbar">
        <div className="pb-grid-search">
          <Label htmlFor="quick-filter" className="pb-visually-hidden">
            Search
          </Label>
          <Input
            id="quick-filter"
            contentBefore={<Search16Regular />}
            placeholder="Company, sponsor, vehicle"
            value={quick}
            onChange={(_e, d) => setQuick(d.value)}
          />
        </div>
        <div className="pb-grid-field">
          <Label htmlFor="deal-type">Deal type</Label>
          <Dropdown
            id="deal-type"
            className="pb-grid-deal-type"
            value={DEAL_TYPES.find((d) => d.value === dealType)?.label ?? 'All deal types'}
            selectedOptions={[dealType]}
            onOptionSelect={(_e, d) => {
              setDealType(d.optionValue ?? '');
              setCursors([]);
            }}
          >
            {DEAL_TYPES.map((d) => (
              <Option key={d.value} value={d.value}>
                {d.label}
              </Option>
            ))}
          </Dropdown>
        </div>
        <Switch
          label="Active only"
          checked={activeOnly}
          onChange={(_e, d) => {
            setActiveOnly(d.checked);
            setCursors([]);
          }}
        />
        <div className="pb-grid-toolbar-end">
          <p className="pb-meta" data-testid="portfolio-count">
            {page.data === undefined ? '' : shownLabel(displayed, page.data.items.length)}
          </p>
          <ToggleButton
            size="small"
            appearance="subtle"
            checked={compact}
            icon={<TextDensity16Regular />}
            onClick={() => setCompact((c) => !c)}
          >
            Compact rows
          </ToggleButton>
          <Button
            size="small"
            appearance="subtle"
            icon={<ArrowDownload16Regular />}
            onClick={() =>
              gridRef.current?.api.exportDataAsCsv({
                fileName: privateMode ? 'portfolio.csv' : 'portfolio-synthetic.csv',
                columnKeys: mixed ? MIXED_EXPORT_COLUMNS : EXPORT_COLUMNS,
              })
            }
          >
            Export CSV
          </Button>
        </div>
      </div>
      <div className="pb-grid" data-testid="portfolio-grid" ref={gridFrame}>
        <AgGridReact<InvestmentSummary>
          ref={gridRef}
          theme={compact ? themes.compact : themes.comfortable}
          rowData={page.data?.items ?? []}
          loading={page.isPending || start.isPending}
          quickFilterText={quick}
          columnDefs={columns}
          defaultColDef={{ sortable: true, resizable: true, filter: true }}
          getRowId={(p) => p.data.id}
          onRowClicked={(e) => {
            if (e.data !== undefined) open(e.data.id);
          }}
          onCellKeyDown={(e) => {
            if (e.event instanceof KeyboardEvent && e.event.key === 'Enter' && e.data !== undefined)
              open(e.data.id);
          }}
          onModelUpdated={(e) => setDisplayed(e.api.getDisplayedRowCount())}
          onFirstDataRendered={edges}
          onBodyScroll={edges}
          onGridSizeChanged={edges}
          onColumnResized={edges}
          onDisplayedColumnsChanged={edges}
          domLayout="normal"
          animateRows={false}
          suppressCellFocus={false}
        />
      </div>
      {morePages ? (
        <div className="pb-grid-pager">
          <Button
            size="small"
            appearance="subtle"
            icon={<ChevronLeft16Regular />}
            disabled={cursors.length === 0}
            onClick={() => setCursors((c) => c.slice(0, -1))}
          >
            Previous
          </Button>
          <Button
            size="small"
            appearance="subtle"
            icon={<ChevronRight16Regular />}
            iconPosition="after"
            disabled={page.data?.nextCursor === null || page.data === undefined}
            onClick={() => setCursors((c) => [...c, page.data?.nextCursor ?? ''])}
          >
            Next
          </Button>
        </div>
      ) : null}
    </>
  );
}
