// The table of positions: the saved book at one reporting date and in one currency, in the look of
// the full portal's table. All of it is in memory, so the search and the filters cover every row.
import { useMemo, useRef, useState } from 'react';
import { useNavigate } from '@tanstack/react-router';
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
  Search16Regular,
  TextDensity16Regular,
} from '@fluentui/react-icons';
import { AgGridReact } from 'ag-grid-react';
import { derived, tokens } from '../../../apps/web/src/app/theme.ts';
import { Badge, PageHeader, TabNav } from '../../../apps/web/src/components/ui.tsx';
import { gridThemes } from '../../../apps/web/src/lib/grid.ts';
import { POSITION_DEAL_TYPES } from '../../../apps/web/src/lib/labels.ts';
import { useNarrowScreen } from '../../../apps/web/src/lib/media.ts';
import {
  formatDate,
  formatMoic,
  irrDisplay,
  MISSING,
  plural,
} from '../../../apps/web/src/lib/format.ts';
import { data, dealTypeWords, exportCell, portfolioMoney } from './data.mjs';
import { portfolioTabs } from './menu.mjs';

const dealTypes = [{ value: '', label: 'All deal types' }, ...POSITION_DEAL_TYPES];
const quiet = {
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
};
const themes = {
  comfortable: gridThemes.comfortable.withParams(quiet),
  compact: gridThemes.compact.withParams(quiet),
};

/** Decimal text compared as numbers. A figure that is missing sorts last either way. */
function compareDecimals(a, b, _rowA, _rowB, descending) {
  if (a === null || b === null) {
    if (a === b) return 0;
    // The grid turns the result around when it sorts down, so the sign does too.
    return (a === null ? 1 : -1) * (descending ? -1 : 1);
  }
  return Number(a) - Number(b);
}
const decimal = {
  type: 'rightAligned',
  cellClass: ['ag-right-aligned-cell', 'pb-num'],
  comparator: compareDecimals,
  filter: 'agNumberColumnFilter',
  filterValueGetter: ({ colDef, data: row }) => {
    const value = row?.[colDef.field];
    return value === null || value === undefined ? null : Number(value);
  },
};
const amount = { ...decimal, valueFormatter: (p) => portfolioMoney(p.value) };
const text = { flex: 1, minWidth: 170 };
const Status = ({ value }) =>
  value ? <Badge tone="brand">Active</Badge> : <Badge tone="neutral">Realized</Badge>;
/** On a phone only the number stays in place, and a company's name takes a second line. */
const columnsFor = (narrow) => [
  { field: 'investmentNumber', headerName: 'Inv #', width: 88, pinned: 'left' },
  {
    field: 'companyName',
    headerName: 'Company',
    pinned: narrow ? null : 'left',
    width: narrow ? 150 : 220,
    minWidth: narrow ? 140 : 200,
    tooltipField: 'companyName',
    wrapText: narrow,
    autoHeight: narrow,
  },
  { field: 'invested', headerName: 'Invested', width: 104, ...amount },
  { field: 'distributions', headerName: 'Distributed', width: 108, ...amount },
  { field: 'nav', headerName: 'NAV', width: 100, ...amount },
  {
    field: 'grossMoic',
    headerName: 'Gross MOIC',
    width: 108,
    ...decimal,
    valueFormatter: (p) => formatMoic(p.value),
  },
  {
    field: 'grossIrr',
    headerName: 'Gross IRR',
    width: 100,
    ...decimal,
    cellClassRules: {
      'pb-cell-nm': (p) => ['short_period', 'multiple_irr'].includes(p.data?.irrFlag),
    },
    valueFormatter: (p) => (p.data ? irrDisplay(p.data) : MISSING),
  },
  { field: 'isActive', headerName: 'Status', width: 96, cellRenderer: Status },
  { field: 'vehicleName', headerName: 'Vehicle', ...text, tooltipField: 'vehicleName' },
  { field: 'sponsorName', headerName: 'Sponsor', ...text, tooltipField: 'sponsorName' },
  {
    field: 'dealType',
    headerName: 'Deal type',
    width: 164,
    valueFormatter: (p) => dealTypeWords(p.value) ?? MISSING,
    tooltipValueGetter: (p) => dealTypeWords(p.value),
  },
  {
    field: 'entryDate',
    headerName: 'Entry',
    width: 116,
    valueFormatter: (p) => formatDate(p.value),
  },
];
const exported = [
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
];

export function Positions() {
  const [dealType, setDealType] = useState('');
  const [activeOnly, setActive] = useState(false);
  const [search, setSearch] = useState('');
  const [compact, setCompact] = useState(false);
  const [shown, setShown] = useState(null);
  const grid = useRef(null),
    frame = useRef(null);
  const navigate = useNavigate();
  const narrow = useNarrowScreen();
  const columns = useMemo(() => columnsFor(narrow), [narrow]);
  const rows = useMemo(
    () =>
      data.items.filter(
        (p) => (!activeOnly || p.isActive) && (!dealType || p.dealType === dealType),
      ),
    [activeOnly, dealType],
  );
  const few = rows.length <= 12;
  const open = (row) => row && void navigate({ to: '/portfolio/' + row.id });
  /** The edge is shaded while columns lie beyond it, as a table's frame does. */
  const edges = ({ api }) => {
    const width = api.getDisplayedCenterColumns().reduce((sum, c) => sum + c.getActualWidth(), 0);
    frame.current?.toggleAttribute(
      'data-more-after',
      api.getHorizontalPixelRange().right < width - 1,
    );
  };
  const count = shown ?? rows.length;
  return (
    <>
      <PageHeader
        title="Portfolio"
        meta={'As of ' + formatDate(data.day) + '. Open a row for its amounts and records.'}
      />
      <TabNav label="Portfolio" items={portfolioTabs} />
      <div className="pb-grid-toolbar">
        <div className="pb-grid-search">
          <Label htmlFor="quick-filter" className="pb-visually-hidden">
            Search
          </Label>
          <Input
            id="quick-filter"
            contentBefore={<Search16Regular />}
            placeholder="Company, sponsor, vehicle"
            value={search}
            onChange={(_e, d) => setSearch(d.value)}
          />
        </div>
        <div className="pb-grid-field">
          <Label htmlFor="deal-type">Deal type</Label>
          <Dropdown
            id="deal-type"
            className="pb-grid-deal-type"
            value={dealTypes.find((d) => d.value === dealType).label}
            selectedOptions={[dealType]}
            onOptionSelect={(_e, d) => setDealType(d.optionValue ?? '')}
          >
            {dealTypes.map((d) => (
              <Option key={d.value} value={d.value}>
                {d.label}
              </Option>
            ))}
          </Dropdown>
        </div>
        <Switch
          label="Active only"
          checked={activeOnly}
          onChange={(_e, d) => setActive(d.checked)}
        />
        <div className="pb-grid-toolbar-end">
          <p className="pb-meta" data-testid="portfolio-count">
            {(count === rows.length ? '' : count + ' of ') + plural(rows.length, 'position')} shown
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
              grid.current?.api.exportDataAsCsv({
                fileName: 'PE-positions.csv',
                columnKeys: exported,
                processCellCallback: exportCell,
              })
            }
          >
            Export CSV
          </Button>
        </div>
      </div>
      <div className={few ? 'pb-grid pe-few' : 'pb-grid'} data-testid="portfolio-grid" ref={frame}>
        <AgGridReact
          ref={grid}
          theme={compact ? themes.compact : themes.comfortable}
          rowData={rows}
          domLayout={few ? 'autoHeight' : 'normal'}
          quickFilterText={search}
          columnDefs={columns}
          defaultColDef={{ sortable: true, resizable: true, filter: true }}
          getRowId={(p) => p.data.id}
          onRowClicked={(e) => open(e.data)}
          onCellKeyDown={(e) => e.event?.key === 'Enter' && open(e.data)}
          onModelUpdated={(e) => setShown(e.api.getDisplayedRowCount())}
          onFirstDataRendered={edges}
          onBodyScroll={edges}
          onGridSizeChanged={edges}
          onColumnResized={edges}
          onDisplayedColumnsChanged={edges}
          animateRows={false}
        />
      </div>
    </>
  );
}
