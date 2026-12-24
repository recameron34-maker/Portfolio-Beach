import type { ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Button } from '@fluentui/react-components';
import type { CompanyList, CompanyRow } from '@pb/contracts';
import { PORTFOLIO_TABS } from '../../app/nav.js';
import { companiesQuery } from '../../app/queries.js';
import { FilterField, FoldedFilters } from '../../components/FilterFields.js';
import { ListBar } from '../../components/ListBar.js';
import { ListSearch } from '../../components/ListSearch.js';
import { TableWrap } from '../../components/TableWrap.js';
import { UnavailableState } from '../../components/UnavailableState.js';
import {
  Badge,
  Card,
  EmptyState,
  PageHeader,
  PageSkeleton,
  ReasonCell,
  SectionHeader,
  StatTile,
  TabNav,
} from '../../components/ui.js';
import { byLabel, distinct } from '../../lib/filter-options.js';
import type { FilterOption } from '../../lib/filter-options.js';
import {
  formatDate,
  formatMoneyM,
  formatMultiple,
  formatPct,
  formatQuarter,
  labelOf,
  MISSING,
  plural,
} from '../../lib/format.js';
import { noFilters, useListAddress } from '../../lib/list-address.js';
import type { NarrowBy } from '../../lib/list-address.js';
import { useNarrowScreen } from '../../lib/media.js';
import { isBehind } from '../../lib/pages.js';
import { tableFile } from '../../lib/table-file.js';
import { balanceTiles } from '../../lib/tiles.js';
import { useActionLog } from '../../lib/workflow.js';
import { AddFilesLine } from '../book/AddFilesLine.js';
import { RecordButton, RecordResult } from '../book/RecordButton.js';
import {
  companiesShown,
  companiesUnder,
  flagWords,
  heldBy,
  HELD_NOW,
  isDirect,
  isNarrowed,
  isThroughFunds,
  openDirectWords,
  SHOWS,
  throughWords,
  tieWords,
  yoyText,
} from './companies.js';
import type { CompaniesAddress } from './companies.js';
import { COMPANIES } from './company-files.js';
import './companies.css';

/* ---- What it is narrowed by ---- */

const WAYS: readonly FilterOption[] = Object.entries(SHOWS).map(([value, label]) => ({
  value,
  label,
}));

/** The vehicles and the sectors the companies have, each once. */
const vehiclesOf = (items: readonly CompanyRow[]): FilterOption[] =>
  distinct(
    items.flatMap((c) => c.direct.vehicles.map(({ id, name }) => ({ value: id, label: name }))),
  ).sort(byLabel);
const sectorsOf = (items: readonly CompanyRow[]): FilterOption[] =>
  distinct(
    items.flatMap((c) =>
      c.sector === null ? [] : [{ value: c.sector, label: labelOf(c.sector) }],
    ),
  ).sort(byLabel);

/** The search and the filters; a phone keeps all but the search behind one button. */
function Filters({
  items,
  address,
  narrowBy,
  vehicles,
}: {
  items: readonly CompanyRow[];
  address: CompaniesAddress;
  narrowBy: NarrowBy<'companies'>;
  vehicles: readonly FilterOption[];
}): ReactNode {
  const narrow = useNarrowScreen();
  const { q, ...filters } = address;
  const fields = (
    <>
      <FilterField
        label="Show"
        all={HELD_NOW}
        options={WAYS}
        value={address.show ?? ''}
        onPick={(show) => narrowBy({ show })}
      />
      <FilterField
        label="Vehicle"
        all="All vehicles"
        options={vehicles}
        value={address.vehicle ?? ''}
        onPick={(vehicle) => narrowBy({ vehicle })}
      />
      <FilterField
        label="Sector"
        all="All sectors"
        options={sectorsOf(items)}
        value={address.sector ?? ''}
        onPick={(sector) => narrowBy({ sector })}
      />
    </>
  );
  return (
    <>
      <ListSearch words={q} narrowBy={narrowBy} placeholder="Company, sponsor, vehicle or fund" />
      {narrow ? <FoldedFilters set={Object.keys(filters).length}>{fields}</FoldedFilters> : fields}
    </>
  );
}

/* ---- What they come to ---- */

function Tiles({ list }: { list: CompanyList }): ReactNode {
  const { direct, through } = list.totals;
  const more = list.items.filter((c) => isThroughFunds(c) && !isDirect(c)).length;
  return (
    <>
      <div ref={balanceTiles} className="pb-tiles" data-testid="company-tiles">
        <StatTile
          label="Companies held"
          value={String(direct.companies)}
          hint={more === 0 ? 'By our vehicles' : `${String(more)} more only through funds`}
        />
        <StatTile
          label="Held directly"
          value={formatMoneyM(direct.value)}
          hint={direct.share === null ? undefined : `${formatPct(direct.share)} of the NAV`}
        />
        <StatTile
          label="Remaining cost"
          value={formatMoneyM(direct.cost)}
          hint={
            direct.withoutCost === 0
              ? 'Still invested in them'
              : `${plural(direct.withoutCost, 'position')} without a cost on record`
          }
        />
        <StatTile
          label="Through funds, estimated"
          value={formatMoneyM(through.value)}
          hint={
            through.holdings === 0
              ? 'No commitment you can see is to a fund that holds one'
              : `${String(through.estimated)} of ${plural(through.holdings, 'holding')}, in no NAV`
          }
        />
      </div>
      <p className="pb-meta pb-tiles-note" data-testid="companies-tie">
        {tieWords(list)}
      </p>
    </>
  );
}

/* ---- The companies ---- */

function FlagsCell({ of }: { of: CompanyRow }): ReactNode {
  return (
    <td>
      <span className="pb-companies-flags">
        {flagWords(of).map(({ tone, words }) => (
          <Badge key={tone} tone={tone}>
            {words}
          </Badge>
        ))}
      </span>
    </td>
  );
}

function CompanyLine({ company }: { company: CompanyRow }): ReactNode {
  const { direct, through, figures } = company;
  const { main, sub } = heldBy(company);
  const open = openDirectWords(company);
  const unquoted = direct.withoutValue;
  return (
    <tr>
      <td>
        <Link to="/portfolio/companies/$id" params={{ id: company.id }}>
          {company.name}
        </Link>
        <span className="pb-cell-sub">
          {[company.sector, company.geography]
            .filter((code) => code !== null)
            .map((code) => (
              <span key={code}>{labelOf(code)}</span>
            ))}
        </span>
      </td>
      <td className="pb-companies-holders">
        {main}
        {sub === undefined ? null : <span className="pb-cell-sub">{sub}</span>}
      </td>
      <ReasonCell
        text={formatMoneyM(direct.value)}
        why={open.value}
        sub={
          unquoted === 0
            ? undefined
            : `${String(unquoted)} of ${String(direct.held)} without a value`
        }
      />
      <ReasonCell text={formatPct(direct.share)} why={open.value} />
      <ReasonCell text={formatMoneyM(direct.cost)} why={open.cost} />
      <ReasonCell text={formatMoneyM(through.value)} {...throughWords(company)} />
      <ReasonCell
        text={formatMoneyM(figures?.revenueLtm)}
        why={open.figures}
        sub={yoyText(figures?.revenueYoy)}
      />
      <ReasonCell
        text={formatMoneyM(figures?.ebitdaLtm)}
        why={open.figures}
        sub={yoyText(figures?.ebitdaYoy)}
      />
      <ReasonCell text={formatMultiple(figures?.netDebtToEbitda)} why={open.figures} />
      <td className={figures === null ? 'is-missing' : 'pb-nowrap'}>
        {figures === null ? MISSING : formatQuarter(figures.periodEnd)}
      </td>
      <FlagsCell of={company} />
    </tr>
  );
}

function CompaniesTable({ companies }: { companies: readonly CompanyRow[] }): ReactNode {
  return (
    <TableWrap label="Companies" file="above">
      <table className="pb-table pb-companies" aria-label="Companies">
        <thead>
          <tr>
            <th>Company</th>
            <th>Held by</th>
            <th className="num">Value</th>
            <th className="num">Share of NAV</th>
            <th className="num">Remaining cost</th>
            <th className="num">Through funds, estimated</th>
            <th className="num">Revenue</th>
            <th className="num">EBITDA</th>
            <th className="num">Net debt / EBITDA</th>
            <th>Quarter</th>
            <th>Flags</th>
          </tr>
        </thead>
        <tbody>
          {companies.map((company) => (
            <CompanyLine key={company.id} company={company} />
          ))}
        </tbody>
      </table>
    </TableWrap>
  );
}

const count = (n: number): string => (n === 1 ? '1 company' : `${String(n)} companies`);

/** Whose figures the rows are, where that can be taken wrongly. */
function Notes({ vehicle }: { vehicle: string | undefined }): ReactNode {
  return (
    <>
      {vehicle === undefined ? null : (
        <p className="pb-meta pb-companies-note">
          Each row is the whole company, in every vehicle that holds it. The vehicle&apos;s own part
          stands on{' '}
          <Link to="/portfolio/vehicles/$id" params={{ id: vehicle }}>
            its page
          </Link>
          .
        </p>
      )}
      <p className="pb-meta pb-companies-note">
        Through funds is an estimate: what our vehicles committed over the fund&apos;s final size,
        times what the fund states of the company. Our position in the fund is in the NAV already,
        so it is added to nothing.
      </p>
    </>
  );
}

function CompaniesBody({ list, busy }: { list: CompanyList; busy: boolean }): ReactNode {
  const [address, narrowBy] = useListAddress('companies');
  const { items } = list;
  if (items.length === 0)
    return (
      <Card testId="companies">
        <EmptyState
          title="No companies on record"
          detail="Each company our vehicles or the funds they are in hold stands here once it is on record, whoever holds it."
        />
        <AddFilesLine />
      </Card>
    );
  const shown = companiesShown(items, address);
  const vehicles = vehiclesOf(items);
  const narrowed = isNarrowed(address);
  return (
    <>
      <Tiles list={list} />
      <Card testId="companies">
        <SectionHeader>Companies, the largest value first</SectionHeader>
        <ListBar
          views="/portfolio/companies"
          file={
            shown.length === 0
              ? null
              : tableFile('companies', COMPANIES, shown, {
                  ...companiesUnder(address, vehicles),
                  asOf: list.asOf,
                })
          }
          busy={busy}
          count={
            <span aria-live="polite">
              {shown.length === items.length
                ? count(items.length)
                : `${String(shown.length)} of ${count(items.length)}`}
            </span>
          }
          action={
            narrowed ? (
              <Button appearance="subtle" onClick={() => narrowBy(noFilters('companies'))}>
                Clear filters
              </Button>
            ) : undefined
          }
        >
          <Filters items={items} address={address} narrowBy={narrowBy} vehicles={vehicles} />
        </ListBar>
        {shown.length > 0 ? (
          <>
            <CompaniesTable companies={shown} />
            <Notes vehicle={address.vehicle} />
          </>
        ) : narrowed ? (
          <EmptyState
            title="No company like that"
            detail="Take a filter away, or choose Every company."
          />
        ) : (
          <EmptyState
            title="No company is held now"
            detail="Choose Sold or Every company to see those on record."
          />
        )}
      </Card>
    </>
  );
}

/**
 * Every company once, whoever holds it (docs/04 M9; decision 0041, D27): what our vehicles hold
 * of it themselves, our estimated part of what funds hold, its newest quarter and what the
 * watchlist says of it.
 */
export function CompaniesPage(): ReactNode {
  const q = useQuery({ ...companiesQuery, placeholderData: keepPreviousData });
  const log = useActionLog();
  if (q.isPending) return <PageSkeleton tiles={4} rows={8} />;
  return (
    <>
      <PageHeader
        title="Companies"
        meta={
          q.data === undefined
            ? 'Every company once, whoever holds it.'
            : `As of ${formatDate(q.data.asOf)}. Every company once, whoever holds it.`
        }
        actions={<RecordButton kind="company" label="Add company" primary onSaid={log.record} />}
      />
      <TabNav label="Portfolio" items={PORTFOLIO_TABS} />
      <RecordResult log={log} />
      {q.isError ? (
        <UnavailableState card error={q.error} subject="Companies" testId="companies-unavailable" />
      ) : (
        <CompaniesBody list={q.data} busy={isBehind(q)} />
      )}
    </>
  );
}
