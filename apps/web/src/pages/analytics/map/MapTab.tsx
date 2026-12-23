import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { Button, Dropdown, Label, Option } from '@fluentui/react-components';
import { Filter16Regular, MyLocation16Regular } from '@fluentui/react-icons';
import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { InvestmentSummary } from '@pb/contracts';
import { investmentsQuery } from '../../../app/queries.js';
import { KeepView, KeptViews } from '../../../components/KeptViews.js';
import { MOTION, useReducedMotion } from '../../../components/motion.js';
import { UnavailableState } from '../../../components/UnavailableState.js';
import { TableWrap } from '../../../components/TableWrap.js';
import {
  Badge,
  Card,
  CountTile,
  EmptyState,
  Field,
  PageContext,
  PageSkeleton,
  ReasonCell,
  SectionHeader,
  Toolbar,
} from '../../../components/ui.js';
import { formatDate, formatMoic, formatMoneyM, labelOf, plural } from '../../../lib/format.js';
import { headOfficeText, whyUnplaced } from '../../../lib/head-office.js';
import { useListAddress } from '../../../lib/list-address.js';
import type { NarrowBy } from '../../../lib/list-address.js';
import { useNarrowScreen } from '../../../lib/media.js';
import { tableFile, underFilters } from '../../../lib/table-file.js';
import { openReasons } from '../../../lib/value-words.js';
import { AddFilesLine } from '../../book/AddFilesLine.js';
import { WorldMap } from './WorldMap.js';
import {
  DEFAULT_FILTERS,
  MAP_DEAL_TYPES,
  REGIONS,
  WORLD_VIEW,
  citiesText,
  dealTypeOf,
  filterPositions,
  fitPoints,
  mapFilters,
  placePositions,
  regionView,
  siteLabel,
  tourOrder,
} from './map-model.js';
import type { MapFilters, MapStatus, Site } from './map-model.js';
import { MAP_HEIGHT, MAP_WIDTH } from './projection.js';
import { useMapView } from './use-map-view.js';
import { NOT_ON_THE_MAP, ON_THE_MAP } from '../analytics-files.js';
import './map.css';

/** One page of every position the reader may see; the map picks its own out of it. */
const POSITIONS = { limit: 200 };

/** Marker colours by deal type, from the chart series (config/brand.json). */
const COLOURS: Readonly<Record<string, string>> = {
  'deal_type.co_invest_equity': 'var(--pb-chart-1)',
  'deal_type.cv_single_asset': 'var(--pb-chart-2)',
};

const STATUSES: readonly { key: MapStatus; label: string }[] = [
  { key: 'held', label: 'Held' },
  { key: 'realized', label: 'Realized' },
  { key: 'all', label: 'All' },
];
const statusLabel = (status: MapStatus): string =>
  STATUSES.find(({ key }) => key === status)?.label ?? status;

/**
 * The least zoom at which the frame fills a 4:3 canvas from top to foot. A fitted view wider than
 * that (cities from one ocean to another) would leave the squarer box mostly water, so the phone
 * keeps the frame's own wide shape for it.
 */
const SQUARER_FROM = (3 / 4) * (MAP_WIDTH / MAP_HEIGHT);

/** How many of the four filters are off their defaults: the count the folded row shows. */
function filtersSet(filters: MapFilters): number {
  return [
    filters.dealTypes.length !== DEFAULT_FILTERS.dealTypes.length,
    filters.status !== DEFAULT_FILTERS.status,
    filters.vehicle !== DEFAULT_FILTERS.vehicle,
    filters.sector !== DEFAULT_FILTERS.sector,
  ].filter(Boolean).length;
}

/** How long the tour rests on each city; the flight there takes the drawing time of a line. */
const TOUR_REST = 3000;
const FLIGHT = MOTION.draw;
/** The parts of the world to jump to; the whole world is the zoom group's own button. */
const JUMPS = REGIONS.filter((region) => region.bounds !== null);
/** How close the tour and "Show on map" come to one city. */
const CITY_ZOOM = 5;

const distinct = (values: readonly (string | null)[]): string[] =>
  [...new Set(values.filter((v): v is string => v !== null))].sort((a, b) => a.localeCompare(b));
/** The vehicles of the positions, by name. */
const vehiclesOf = (positions: readonly InvestmentSummary[]): (readonly [string, string])[] =>
  [...new Map(positions.map((p) => [p.vehicleId, p.vehicleName]))].sort(([, a], [, b]) =>
    a.localeCompare(b),
  );

function PositionLine({ position }: { position: InvestmentSummary }): ReactNode {
  const { nav, grossMoic } = openReasons(position);
  const open = [...new Set([nav, grossMoic])].filter((why) => why !== undefined);
  return (
    <li className="pb-map-position">
      <Link to="/portfolio/$id" params={{ id: position.id }} className="pb-map-position-name">
        {position.companyName}
      </Link>
      <span className="pb-map-position-meta">
        {position.sponsorName}, {position.vehicleName}
      </span>
      <span className="pb-map-position-figures">
        <Badge tone="neutral" plain>
          {labelOf(position.dealType)}
        </Badge>
        <span>
          NAV <strong>{formatMoneyM(position.nav)}</strong>
        </span>
        <span>
          MOIC <strong>{formatMoic(position.grossMoic)}</strong>
        </span>
      </span>
      {open.length === 0 ? null : <span className="pb-map-position-meta">{open.join('. ')}</span>}
    </li>
  );
}

function SelectionPanel({ sites }: { sites: readonly Site[] }): ReactNode {
  if (sites.length === 0)
    return (
      <p className="pb-map-panel-empty" data-testid="map-panel-empty">
        Choose a marker, or a row of the table, to see the positions headquartered there.
      </p>
    );
  return (
    <div data-testid="map-panel" aria-live="polite">
      {sites.map((site) => (
        <section key={site.key} className="pb-map-panel-site">
          <h3>
            {siteLabel(site)}
            <span className="pb-map-panel-count">{plural(site.positions.length, 'position')}</span>
          </h3>
          <ul>
            {site.positions.map((p) => (
              <PositionLine key={p.id} position={p} />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

export function MapTab(): ReactNode {
  const page = useQuery(investmentsQuery(POSITIONS));
  // Less motion asked for, or a display too slow for it: the map then moves at once.
  const reduced = useReducedMotion();
  const narrow = useNarrowScreen();
  const map = useMapView(reduced);
  const { flyTo, jumpTo } = map;
  const [address, narrowBy] = useListAddress('map');
  const filters = useMemo(() => mapFilters(address), [address]);
  const [selected, setSelected] = useState<readonly string[]>([]);
  const [highlighted, setHighlighted] = useState<string | null>(null);
  /** The tour's place in its list of cities, or null when it is not playing. */
  const [tourAt, setTourAt] = useState<number | null>(null);

  const items = page.data?.items;
  const { sites, unplaced, shown, vehicles, sectors } = useMemo(() => {
    const all = (items ?? []).filter((p) => MAP_DEAL_TYPES.includes(p.dealType));
    const passing = filterPositions(items ?? [], filters);
    return {
      ...placePositions(passing),
      shown: passing,
      vehicles: vehiclesOf(all),
      sectors: distinct(all.map((p) => p.sector)),
    };
  }, [items, filters]);
  const stops = useMemo(() => tourOrder(sites), [sites]);
  /*
   * The shape of a phone's canvas, from the view that fits the positions the page opens on: 4:3
   * when they sit in one part of the world, the frame's own wide shape when they span it. It is
   * decided from the positions, not the reader's filters, so the box never changes shape under a
   * filter or a zoom.
   */
  const squarer = useMemo(
    () =>
      narrow &&
      fitPoints(placePositions(filterPositions(items ?? [], DEFAULT_FILTERS)).sites).k >=
        SQUARER_FROM,
    [narrow, items],
  );
  const [filtersOpen, setFiltersOpen] = useState(false);
  const filtersId = useId();

  /*
   * The tour: fly to each city in turn, west to east, then back out to the world. A visit is made
   * by the reader's click or by the timer below, never by an effect setting state as it runs.
   */
  const visit = useCallback(
    (index: number): void => {
      const stop = stops[index];
      if (stop === undefined) {
        setTourAt(null);
        setSelected([]);
        flyTo(WORLD_VIEW, FLIGHT);
        return;
      }
      setTourAt(index);
      setSelected([stop.key]);
      flyTo({ k: CITY_ZOOM, x: stop.x, y: stop.y }, FLIGHT);
    },
    [stops, flyTo],
  );
  const stopTour = useCallback((): void => setTourAt(null), []);
  /*
   * On a phone the map opens on the cities, not the whole world, which would leave them a few
   * pixels apart. Once, when the positions first arrive; after that the reader moves it.
   */
  const fitted = useRef(false);
  useEffect(() => {
    if (!narrow || fitted.current || sites.length === 0) return;
    fitted.current = true;
    jumpTo(fitPoints(sites));
  }, [narrow, sites, jumpTo]);
  useEffect(() => {
    if (tourAt === null) return;
    const timer = window.setTimeout(() => visit(tourAt + 1), TOUR_REST);
    return () => window.clearTimeout(timer);
  }, [tourAt, visit]);

  if (page.isPending) return <PageSkeleton tiles={4} rows={6} />;
  if (page.isError)
    return <UnavailableState card error={page.error} subject="The co-investment map" />;

  const partial = page.data.nextCursor !== null;
  const change: NarrowBy<'map'> = (patch) => {
    stopTour();
    setSelected([]);
    narrowBy(patch);
  };
  const toggleType = (type: string): void =>
    change({
      dealType: dealTypeOf(
        MAP_DEAL_TYPES.filter((t) => (t === type) !== filters.dealTypes.includes(t)),
      ),
    });

  const choose = (chosen: readonly Site[]): void => {
    setSelected(chosen.map((s) => s.key));
    if (chosen.length === 0) return;
    // One city: come closer to it. Several under one marker: open them out.
    const [only] = chosen;
    if (chosen.length === 1 && only !== undefined)
      flyTo({ k: Math.max(map.target().k, CITY_ZOOM - 1), x: only.x, y: only.y }, FLIGHT);
    else flyTo(fitPoints(chosen), FLIGHT);
  };
  const showOnMap = (site: Site): void => {
    stopTour();
    setSelected([site.key]);
    flyTo({ k: CITY_ZOOM, x: site.x, y: site.y }, FLIGHT);
  };

  const siteOf = new Map(sites.flatMap((s) => s.positions.map((p) => [p.id, s] as const)));
  const selectedSites = sites.filter((s) => selected.includes(s.key));
  const countries = new Set(sites.map((s) => s.country)).size;
  const placed = shown.length - unplaced.length;
  const vehicleName = vehicles.find(([id]) => id === filters.vehicle)?.[1];
  const under = underFilters('map', address, {
    dealType: (type) => (type === 'none' ? 'None' : labelOf(type)),
    status: statusLabel,
    vehicle: () => vehicleName,
  });
  const narrowed = {
    ...under,
    asOf: page.data.asOf,
    // The map opens on what is held, which the address leaves out and a file has to say.
    ...(address.status === undefined
      ? { narrowed: [['Status', statusLabel(filters.status)] as const, ...under.narrowed] }
      : {}),
  };

  const keep = <KeepView page="/analytics/map" />;
  const filterFields = (
    <>
      <Field>
        <span className="pb-map-field-label" id="map-deal-types">
          Deal type
        </span>
        <div className="pb-map-toggles" role="group" aria-labelledby="map-deal-types">
          {MAP_DEAL_TYPES.map((type) => (
            <button
              key={type}
              type="button"
              className="pb-map-check"
              aria-pressed={filters.dealTypes.includes(type)}
              onClick={() => toggleType(type)}
            >
              {/* A square in the type's marker colour, filled while the type is shown. */}
              <span
                className="pb-map-check-box"
                style={{ '--pb-map-type': COLOURS[type] } as CSSProperties}
                aria-hidden="true"
              />
              {labelOf(type)}
            </button>
          ))}
        </div>
      </Field>
      <Field>
        <span className="pb-map-field-label" id="map-status">
          Status
        </span>
        <div className="pb-segmented" role="group" aria-labelledby="map-status">
          {STATUSES.map((status) => (
            <button
              key={status.key}
              type="button"
              aria-pressed={filters.status === status.key}
              onClick={() =>
                change({ status: status.key === DEFAULT_FILTERS.status ? '' : status.key })
              }
            >
              {status.label}
            </button>
          ))}
        </div>
      </Field>
      <Field>
        <Label htmlFor="map-vehicle">Vehicle</Label>
        <Dropdown
          id="map-vehicle"
          value={filters.vehicle === '' ? 'All vehicles' : (vehicleName ?? 'Not in this view')}
          selectedOptions={[filters.vehicle]}
          onOptionSelect={(_e, d) => change({ vehicle: d.optionValue ?? '' })}
        >
          <Option value="">All vehicles</Option>
          {vehicles.map(([id, name]) => (
            <Option key={id} value={id}>
              {name}
            </Option>
          ))}
        </Dropdown>
      </Field>
      <Field>
        <Label htmlFor="map-sector">Sector</Label>
        <Dropdown
          id="map-sector"
          value={filters.sector === '' ? 'All sectors' : labelOf(filters.sector)}
          selectedOptions={[filters.sector]}
          onOptionSelect={(_e, d) => change({ sector: d.optionValue ?? '' })}
        >
          <Option value="">All sectors</Option>
          {sectors.map((s) => (
            <Option key={s} value={s} text={labelOf(s)}>
              {labelOf(s)}
            </Option>
          ))}
        </Dropdown>
      </Field>
    </>
  );

  return (
    <>
      <PageContext
        heading="Co-investment map"
        items={[
          `As of ${formatDate(page.data.asOf)}`,
          'Co-investments and single-asset CVs visible to you',
        ]}
      />
      <div className="pb-tiles" data-testid="map-tiles">
        <CountTile
          label="Positions on the map"
          count={placed}
          hint="Co-investments and single-asset CVs whose head office is known"
          partial={partial}
        />
        <CountTile label="Cities" count={sites.length} hint="Head offices" partial={partial} />
        <CountTile label="Countries" count={countries} hint="Where they sit" partial={partial} />
        <CountTile
          label="Not on the map"
          count={unplaced.length}
          hint="Listed under the table"
          tone={unplaced.length > 0 ? 'watch' : undefined}
          partial={partial}
        />
      </div>

      <Card testId="map-card">
        <KeptViews page="/analytics/map" />
        {narrow ? (
          // On a phone the four filters fold under one button that says how many are set, so
          // the map is on the first screen; the regions and the tour stay with the map.
          <div className="pb-map-filters-fold">
            <Button
              icon={<Filter16Regular />}
              aria-expanded={filtersOpen}
              aria-controls={filtersId}
              onClick={() => setFiltersOpen((was) => !was)}
            >
              {filtersSet(filters) === 0 ? 'Filters' : `Filters, ${filtersSet(filters)} set`}
            </Button>
            {filtersOpen ? (
              <div id={filtersId}>
                <Toolbar className="pb-map-filters" end={keep}>
                  {filterFields}
                </Toolbar>
              </div>
            ) : null}
          </div>
        ) : (
          <Toolbar className="pb-map-filters" end={keep}>
            {filterFields}
          </Toolbar>
        )}

        <div className="pb-map-layout">
          <div className="pb-map-stage">
            {/* Over the map's top left corner: the parts of the world to jump to, and the tour. */}
            <div className="pb-map-regions">
              <div className="pb-segmented" role="group" aria-label="Jump to a region">
                {JUMPS.map((region) => (
                  <button
                    key={region.key}
                    type="button"
                    onClick={() => {
                      stopTour();
                      flyTo(regionView(region.key), FLIGHT);
                    }}
                  >
                    {region.label}
                  </button>
                ))}
              </div>
              <button
                type="button"
                className="pb-btn-quiet pb-map-tour"
                aria-pressed={tourAt !== null}
                disabled={stops.length === 0}
                onClick={() => (tourAt === null ? visit(0) : stopTour())}
              >
                {tourAt === null ? 'Play tour' : 'Stop tour'}
              </button>
            </div>
            <WorldMap
              sites={sites}
              selected={selected}
              onSelect={choose}
              highlighted={highlighted}
              map={map}
              reduced={reduced}
              colours={COLOURS}
              onInteract={stopTour}
              squarer={squarer}
            />
          </div>
          <aside className="pb-map-panel" aria-label="Positions at the chosen marker">
            <SelectionPanel sites={selectedSites} />
          </aside>
        </div>
        {partial ? (
          <p className="pb-meta" data-testid="map-truncated">
            Showing the first {POSITIONS.limit} positions; more exist.
          </p>
        ) : null}
        {/* The outline's source in words; its package and file names stay in world.ts. */}
        <p className="pb-map-credit">Map outline: Natural Earth, public domain.</p>
      </Card>

      <Card testId="map-positions">
        <SectionHeader aside={`${plural(placed, 'position')} in ${citiesText(sites.length)}`}>
          Positions on the map
        </SectionHeader>
        {placed === 0 ? (
          <>
            <EmptyState
              title="No positions to place"
              detail={
                shown.length === 0
                  ? 'No co-investment or single-asset CV matches these filters.'
                  : 'None of the positions shown has a head office the map can place.'
              }
              testId="map-empty"
            />
            <AddFilesLine without={['holding']} />
          </>
        ) : (
          <TableWrap
            label="Positions on the map"
            file={tableFile(
              'map',
              ON_THE_MAP,
              shown.filter((p) => siteOf.has(p.id)),
              narrowed,
            )}
          >
            <table className="pb-table" aria-label="Positions on the map">
              <thead>
                <tr>
                  <th>Company</th>
                  <th>Head office</th>
                  <th>Sponsor</th>
                  <th>Vehicle</th>
                  <th>Deal type</th>
                  <th className="num">NAV</th>
                  <th className="num">Gross MOIC</th>
                  <th>
                    <span className="pb-visually-hidden">On the map</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {shown
                  .filter((p) => siteOf.has(p.id))
                  .map((p) => {
                    const site = siteOf.get(p.id);
                    const why = openReasons(p);
                    return (
                      <tr
                        key={p.id}
                        className={
                          site !== undefined && selected.includes(site.key) ? 'is-selected' : ''
                        }
                        onPointerEnter={() => setHighlighted(site?.key ?? null)}
                        onPointerLeave={() => setHighlighted(null)}
                      >
                        <td className="pb-col-text">
                          <Link to="/portfolio/$id" params={{ id: p.id }}>
                            {p.companyName}
                          </Link>
                          <span className="pb-cell-sub">{p.investmentNumber}</span>
                        </td>
                        <td className="pb-col-text">
                          {site === undefined ? null : siteLabel(site)}
                        </td>
                        <td className="pb-col-text">{p.sponsorName}</td>
                        <td className="pb-col-text">{p.vehicleName}</td>
                        <td className="pb-col-text">{labelOf(p.dealType)}</td>
                        <ReasonCell text={formatMoneyM(p.nav)} why={why.nav} />
                        <ReasonCell text={formatMoic(p.grossMoic)} why={why.grossMoic} />
                        <td className="pb-map-locate-cell">
                          {site === undefined ? null : (
                            <button
                              type="button"
                              className="pb-map-locate"
                              aria-label={`Show ${p.companyName} on the map`}
                              title="Show on the map"
                              onClick={() => showOnMap(site)}
                            >
                              <MyLocation16Regular aria-hidden="true" />
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
              </tbody>
            </table>
          </TableWrap>
        )}
      </Card>

      {unplaced.length > 0 ? (
        <Card testId="map-unplaced">
          <SectionHeader aside={plural(unplaced.length, 'position')}>Not on the map</SectionHeader>
          <p className="pb-meta">
            The map shows a company where its head office is recorded, and a place is never guessed.
            Give its city and country in the company&apos;s record to put it there.
          </p>
          <TableWrap
            label="Positions not on the map"
            file={tableFile('map.unplaced', NOT_ON_THE_MAP, unplaced, narrowed)}
          >
            <table className="pb-table" aria-label="Positions not on the map">
              <thead>
                <tr>
                  <th>Company</th>
                  <th>Head office</th>
                  <th>Sponsor</th>
                  <th>Vehicle</th>
                  <th>Deal type</th>
                  <th className="num">NAV</th>
                </tr>
              </thead>
              <tbody>
                {unplaced.map((p) => (
                  <tr key={p.id}>
                    <td className="pb-col-text">
                      <Link to="/portfolio/$id" params={{ id: p.id }}>
                        {p.companyName}
                      </Link>
                      <span className="pb-cell-sub">{p.investmentNumber}</span>
                    </td>
                    <td className="pb-col-text">
                      {headOfficeText(p.hq)}
                      {whyUnplaced(p.hq) === null ? null : (
                        <span className="pb-cell-sub">{whyUnplaced(p.hq)}</span>
                      )}
                    </td>
                    <td className="pb-col-text">{p.sponsorName}</td>
                    <td className="pb-col-text">{p.vehicleName}</td>
                    <td className="pb-col-text">{labelOf(p.dealType)}</td>
                    <ReasonCell text={formatMoneyM(p.nav)} why={openReasons(p).nav} />
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
        </Card>
      ) : null}
    </>
  );
}
