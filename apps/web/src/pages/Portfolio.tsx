import { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { ToggleButton } from '@fluentui/react-components';
import { TextDensity16Regular } from '@fluentui/react-icons';
import { AgGridReact } from 'ag-grid-react';
import type {
  ColDef,
  GridApi,
  ICellRendererParams,
  IRowNode,
  ValueGetterParams,
} from 'ag-grid-community';
import { KEPT_IN_COLUMN } from '@pb/contracts';
import type { InvestmentPage, InvestmentSummary } from '@pb/contracts';
import { PORTFOLIO_TABS } from '../app/nav.js';
import { investmentsPage, investmentsQuery, LIST_LIMIT } from '../app/queries.js';
import { derived, tokens } from '../app/theme.js';
import { useDrawnScale } from '../components/charts/useWidth.js';
import { FilterField, FoldedFilters } from '../components/FilterFields.js';
import { ListBar } from '../components/ListBar.js';
import { ListSearch } from '../components/ListSearch.js';
import { LogoContext } from '../components/record-logos.js';
import { InvestmentLogo } from '../components/RecordLogo.js';
import { Badge, Card, EmptyState, ErrorState, PageHeader, TabNav } from '../components/ui.js';
import { gridThemes } from '../lib/grid.js';
import { anyConverted, BOOK_CURRENCY, currencyName } from '../lib/currency-words.js';
import { useListAddress } from '../lib/list-address.js';
import { useNarrowScreen } from '../lib/media.js';
import { everyPage } from '../lib/pages.js';
import { keptInCurrency, tableFile } from '../lib/table-file.js';
import {
  entryDay,
  irrBasis,
  navBasis,
  NO_INVESTMENT_DATE,
  noIrrReason,
  openReasons,
  paidInBasis,
  paymentsBasis,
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
import {
  grouped,
  HEADINGS,
  inOrder,
  isGroup,
  ofStatus,
  optionsOf,
  orderOf,
  PLACES,
  positionList,
  positionsUnder,
  STATUSES,
  underPlaces,
} from './portfolio/positions.js';
import type { PositionOrder, PositionsAddress, PositionsLine } from './portfolio/positions.js';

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

const decimalColumn: Pick<ColDef<InvestmentSummary>, 'type' | 'cellClass'> = {
  type: 'rightAligned',
  // The type's own class names a right-aligned cell; a cellClass given here replaces it, so both.
  cellClass: ['ag-right-aligned-cell', 'pb-num'],
};

const inWords = (code: string | null | undefined): string =>
  code === null || code === undefined ? MISSING : labelOf(code);
/** A code of the taxonomy, in words. */
const codeColumn: Pick<ColDef<InvestmentSummary>, 'valueFormatter' | 'tooltipValueGetter'> = {
  valueFormatter: (p) => inWords(p.value as string | null),
  tooltipValueGetter: (p) => inWords(p.value as string | null),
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

/** The columns' widths are the design's: they grow with the words that stand in them. */
const asWideAs = (
  scale: number,
  columns: ColDef<InvestmentSummary>[],
): ColDef<InvestmentSummary>[] =>
  columns.map((column) => ({
    ...column,
    ...(column.width === undefined ? {} : { width: Math.round(column.width * scale) }),
    ...(column.minWidth === undefined ? {} : { minWidth: Math.round(column.minWidth * scale) }),
  }));

/** A column under the heading and the name the list is put in order by it with. */
const column = (
  order: PositionOrder,
  definition: ColDef<InvestmentSummary>,
): ColDef<InvestmentSummary> => ({
  colId: order,
  headerName: HEADINGS[order],
  ...definition,
});

/**
 * Identity first and pinned, then the figures, then the state, then the details, in the order a
 * row is read. Long names clip with their whole text in a tooltip. On a phone only the number
 * stays pinned and the company is narrower, so the first figure column fits whole beside it.
 * Where a position is kept in another currency than the book's, a column after the figures says
 * which one each has: every amount is in the book's all the same (docs/08 rule 19.2).
 */
// eslint-disable-next-line react-refresh/only-export-components -- its own test reads the columns
export const columnsFor = (
  narrow: boolean,
  mixed = false,
  logos = false,
): ColDef<InvestmentSummary>[] => [
  column('number', { field: 'investmentNumber', width: 88, pinned: 'left' }),
  // A pinned column keeps its width (the grid flexes only the unpinned ones).
  column('company', {
    field: 'companyName',
    pinned: narrow ? null : 'left',
    width: narrow ? 150 : logos ? 284 : 220,
    minWidth: narrow ? 140 : 200,
    tooltipField: 'companyName',
    // On a phone the name wraps to a second line rather than end in an ellipsis: it is the column
    // that says which position a row is.
    wrapText: narrow,
    autoHeight: narrow,
    ...(logos && !narrow ? { cellRenderer: CompanyCell } : {}),
  }),
  column('invested', {
    field: 'invested',
    width: 104,
    ...decimalColumn,
    valueFormatter: (p) => formatMoneyM(p.value as string | null),
    tooltipValueGetter: (p) => said(p.data, amountBasis('invested', paidInBasis)),
  }),
  column('distributed', {
    field: 'distributions',
    width: 108,
    ...decimalColumn,
    valueFormatter: (p) => formatMoneyM(p.value as string | null),
    tooltipValueGetter: (p) => said(p.data, amountBasis('distributions', paymentsBasis)),
  }),
  column('nav', {
    field: 'nav',
    width: 100,
    ...decimalColumn,
    valueFormatter: (p) => formatMoneyM(p.value as string | null),
    // Which Locked valuation the figure rests on, and the cash since (docs/08 section 2).
    tooltipValueGetter: (p) => said(p.data, navBasis),
  }),
  column('moic', {
    field: 'grossMoic',
    width: 108,
    ...decimalColumn,
    valueFormatter: (p) => formatMoic(p.value as string | null),
    tooltipValueGetter: (p) => said(p.data, (row) => openReasons(row).grossMoic ?? null),
  }),
  column('irr', {
    field: 'grossIrr',
    width: 100,
    ...decimalColumn,
    cellClassRules: {
      'pb-cell-nm': (p) => p.data?.irrFlag === 'short_period' || p.data?.irrFlag === 'multiple_irr',
    },
    valueFormatter: (p) => (p.data === undefined ? MISSING : irrDisplay(p.data)),
    tooltipValueGetter: (p) => said(p.data, (row) => noIrrReason(row) ?? irrBasis(row.reported)),
  }),
  ...(mixed
    ? [
        {
          colId: 'keptIn',
          headerName: KEPT_IN_COLUMN,
          width: 92,
          // The address of the list knows no order by it.
          sortable: false,
          valueGetter: (p: ValueGetterParams<InvestmentSummary>) =>
            p.data === undefined ? null : keptInCurrency(p.data),
        },
      ]
    : []),
  column('status', { field: 'isActive', width: 96, cellRenderer: StatusCell }),
  column('vehicle', { field: 'vehicleName', flex: 1, minWidth: 170, tooltipField: 'vehicleName' }),
  column('sponsor', { field: 'sponsorName', flex: 1, minWidth: 170, tooltipField: 'sponsorName' }),
  column('dealType', { field: 'dealType', width: 164, ...codeColumn }),
  column('sector', { field: 'sector', width: 150, ...codeColumn }),
  column('geography', { field: 'geography', width: 140, ...codeColumn }),
  column('entry', {
    field: 'entryDate',
    width: 116,
    valueGetter: (p) => (p.data === undefined ? null : entryDay(p.data)),
    valueFormatter: (p) => formatDate(p.value as string | null),
    tooltipValueGetter: (p) =>
      said(p.data, (row) => (entryDay(row) === null ? NO_INVESTMENT_DATE : null)),
  }),
];

/** "12 positions shown", or "3 of 12 positions shown" while a filter or a search leaves some out. */
const shownLabel = (left: number, all: number): string =>
  left === all ? `${plural(all, 'position')} shown` : `${left} of ${plural(all, 'position')} shown`;

/**
 * Marks the grid's frame while columns lie beyond its right edge, so the stylesheet shades that
 * edge as a table's frame does: the scrolled range against the width of the unpinned columns.
 */
function markMoreAfter(frame: HTMLElement | null, api: GridApi<PositionsLine>): void {
  if (frame === null) return;
  const { right } = api.getHorizontalPixelRange();
  const width = api.getDisplayedCenterColumns().reduce((sum, c) => sum + c.getActualWidth(), 0);
  frame.toggleAttribute('data-more-after', right < width - 1);
}

/** How many of the filters stand in sight on a wide screen: the vehicle and the deal type. */
const IN_SIGHT = 2;

/** The company with its logo; a commitment to a fund has the logo of the fund's manager. */
function CompanyCell({ data, value }: ICellRendererParams<InvestmentSummary, string>): ReactNode {
  return (
    <span className="pb-logo-cell">
      {data === undefined ? null : <InvestmentLogo investment={data} />}
      <span>{value}</span>
    </span>
  );
}

function StatusCell(p: ICellRendererParams<InvestmentSummary, boolean>): ReactNode {
  return p.value === true ? (
    <Badge tone="brand">Active</Badge>
  ) : (
    <Badge tone="neutral">Realized</Badge>
  );
}

/** The name a group of positions stands under, across the whole width of the list. */
function GroupRow({ data }: ICellRendererParams<PositionsLine>): ReactNode {
  return isGroup(data) ? (
    <div className="pb-grid-group">
      <span>{data.group}</span> <span className="pb-meta">{plural(data.count, 'position')}</span>
    </div>
  ) : null;
}

interface Positions {
  /** What is read so far: the first page at once, and all of them once the rest is here. */
  items: readonly InvestmentSummary[];
  first: InvestmentPage | undefined;
  /** More of them are still on their way. */
  isReading: boolean;
  /** Every one of them is here, and none is of the search before. */
  isWhole: boolean;
  error: Error | null;
}

/** Every position a search leaves, or every one the reader may see where there is none. */
function usePositions(q: string | undefined): Positions {
  const asked = { q, limit: LIST_LIMIT };
  const first = useQuery({ ...investmentsQuery(asked), placeholderData: keepPreviousData });
  const next = first.isPlaceholderData ? null : (first.data?.nextCursor ?? null);
  const rest = useQuery({
    queryKey: ['investments', asked, 'after', next],
    queryFn: () =>
      everyPage((cursor) => investmentsPage({ ...asked, cursor: cursor ?? next ?? undefined })),
    enabled: next !== null,
  });
  const items = useMemo(
    () => [...(first.data?.items ?? []), ...(next === null ? [] : (rest.data ?? []))],
    [first.data, next, rest.data],
  );
  const isReading = next !== null && !rest.isSuccess;
  return {
    items,
    first: first.data,
    isReading,
    isWhole: first.isSuccess && !first.isPlaceholderData && !isReading,
    error: first.error ?? rest.error,
  };
}

const lineId = (line: PositionsLine): string => (isGroup(line) ? `group:${line.group}` : line.id);

/** Shows over its column what the list is in the order of, as the address has it. */
function showOrder(api: GridApi<PositionsLine> | undefined, sort: PositionsAddress['sort']): void {
  const order = orderOf(sort);
  api?.applyColumnState({
    state: order === null ? [] : [{ colId: order.by, sort: order.down ? 'desc' : 'asc' }],
    defaultState: { sort: null },
  });
}

export function PortfolioPage(): ReactNode {
  const [address, narrowBy] = useListAddress('positions');
  const [compact, setCompact] = useState(false);
  const gridRef = useRef<AgGridReact<PositionsLine>>(null);
  const gridFrame = useRef<HTMLDivElement>(null);
  const edges = (e: { api: GridApi<PositionsLine> }): void =>
    markMoreAfter(gridFrame.current, e.api);
  const navigate = useNavigate();
  const all = usePositions(undefined);
  const found = usePositions(address.q);
  const log = useActionLog();
  const narrow = useNarrowScreen();
  const mixed = anyConverted(all.items);
  const logos = useContext(LogoContext)?.hasAny === true;
  const scale = useDrawnScale();
  const columns = useMemo(
    () => asWideAs(scale, columnsFor(narrow, mixed, logos)),
    [narrow, mixed, logos, scale],
  );
  const isEmpty = all.first?.items.length === 0;
  const start = useNoneOnRecord(POSITIONS, isEmpty);
  const { sort, group } = address;
  const ofThem = useMemo(() => ofStatus(all.items, address.status), [all.items, address.status]);
  const left = useMemo(
    () => inOrder(underPlaces(ofStatus(found.items, address.status), address), sort),
    [found.items, address, sort],
  );
  const lines = useMemo(() => grouped(left, group), [left, group]);
  useEffect(() => showOrder(gridRef.current?.api, sort), [sort]);
  const isFullWidthRow = useCallback(
    ({ rowNode }: { rowNode: IRowNode<PositionsLine> }) => isGroup(rowNode.data),
    [],
  );
  const failed = all.error ?? found.error;
  if (failed !== null) return <ErrorState title="Portfolio unavailable" detail={failed.message} />;
  const open = (line: PositionsLine | undefined): void => {
    if (line !== undefined && !isGroup(line))
      void navigate({ to: '/portfolio/$id', params: { id: line.id } });
  };
  const header = (
    <>
      <PageHeader
        title="Portfolio"
        meta={
          all.first !== undefined
            ? `As of ${formatDate(all.first.asOf)}.${mixed ? ` Every amount is in ${currencyName(BOOK_CURRENCY)}.` : ''}${isEmpty ? '' : ' Open a row for the one-pager.'}`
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
  const status = (
    <FilterField
      key="status"
      label="Status"
      all="Active"
      options={STATUSES}
      value={address.status ?? ''}
      onPick={(value) => narrowBy({ status: value })}
    />
  );
  const places = PLACES.map(({ key, label, all: words }) => (
    <FilterField
      key={key}
      label={label}
      all={words}
      options={optionsOf(all.items, key)}
      value={address[key] ?? ''}
      onPick={(value) => narrowBy({ [key]: value })}
    />
  ));
  const groups = (
    <FilterField
      key="group"
      label="Group by"
      all="No groups"
      options={PLACES.map(({ key, label }) => ({ value: key, label }))}
      value={group ?? ''}
      onPick={(value) => narrowBy({ group: value })}
    />
  );
  // What a reader narrows by first stays in sight; a phone keeps every filter behind the button.
  const inSight = narrow ? [] : [...places.slice(0, IN_SIGHT), status];
  const folded = narrow ? [...places, status, groups] : [...places.slice(IN_SIGHT), groups];
  const set = [
    ...PLACES.slice(narrow ? 0 : IN_SIGHT).map(({ key }) => address[key]),
    group,
    ...(narrow ? [address.status] : []),
  ].filter((value) => value !== undefined).length;
  return (
    <>
      {header}
      {/* The controls stand over the grid; the tab names the page, so no section title. */}
      <ListBar
        views="/portfolio"
        className="pb-grid-bar"
        file={
          left.length > 0 && all.first !== undefined
            ? tableFile('positions', positionList, left, {
                ...positionsUnder(address, all.items),
                asOf: all.first.asOf,
              })
            : null
        }
        busy={!all.isWhole || !found.isWhole}
        count={
          <span data-testid="portfolio-count">
            {found.first === undefined
              ? ''
              : all.isReading || found.isReading
                ? 'Reading every position'
                : shownLabel(left.length, ofThem.length)}
          </span>
        }
        view={
          <ToggleButton
            size="small"
            appearance="subtle"
            checked={compact}
            icon={<TextDensity16Regular />}
            onClick={() => setCompact((c) => !c)}
          >
            Compact rows
          </ToggleButton>
        }
      >
        <ListSearch words={address.q} narrowBy={narrowBy} placeholder="Company, sponsor, vehicle" />
        {inSight}
        <FoldedFilters label={narrow ? 'Filters' : 'More filters'} set={set}>
          {folded}
        </FoldedFilters>
      </ListBar>
      <div className="pb-grid" data-testid="portfolio-grid" ref={gridFrame}>
        <AgGridReact<PositionsLine>
          ref={gridRef}
          theme={compact ? themes.compact : themes.comfortable}
          rowData={lines}
          loading={found.first === undefined || start.isPending}
          // A group stands across the list, so no column is ever asked about one.
          columnDefs={columns as ColDef<PositionsLine>[]}
          // The list comes in the order of the address, over every row and within each group; the
          // grid only says which column was pressed.
          defaultColDef={{ sortable: true, resizable: true, comparator: () => 0 }}
          suppressMultiSort
          onSortChanged={(e) => {
            if (e.source !== 'uiColumnSorted') return;
            const by = e.api.getColumnState().find((c) => typeof c.sort === 'string');
            narrowBy({
              sort: by === undefined ? '' : `${by.sort === 'desc' ? '-' : ''}${by.colId}`,
            });
          }}
          onGridReady={(e) => showOrder(e.api, sort)}
          isFullWidthRow={isFullWidthRow}
          fullWidthCellRenderer={GroupRow}
          localeText={{
            noRowsToShow: 'No position matches. Clear the search, or pick another filter.',
          }}
          getRowId={(p) => lineId(p.data)}
          onRowClicked={(e) => open(e.data)}
          onCellKeyDown={(e) => {
            if (e.event instanceof KeyboardEvent && e.event.key === 'Enter') open(e.data);
          }}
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
    </>
  );
}
