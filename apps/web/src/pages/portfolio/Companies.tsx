import { useCallback, useId } from 'react';
import type { ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Button, Dropdown, Label, Option } from '@fluentui/react-components';
import type { CompanyList, CompanyRow } from '@pb/contracts';
import { PORTFOLIO_TABS } from '../../app/nav.js';
import { companiesQuery } from '../../app/queries.js';
import { SearchField } from '../../components/SearchField.js';
import { UnavailableState } from '../../components/UnavailableState.js';
import {
  Badge,
  Card,
  EmptyState,
  Field,
  PageHeader,
  PageSkeleton,
  ReasonCell,
  SectionHeader,
  StatTile,
  TableWrap,
  TabNav,
  Toolbar,
} from '../../components/ui.js';
import { useAddress } from '../../lib/address.js';
import type { NarrowBy } from '../../lib/address.js';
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
import { balanceTiles } from '../../lib/tiles.js';
import { useActionLog } from '../../lib/workflow.js';
import { AddFilesLine } from '../book/AddFilesLine.js';
import { RecordButton, RecordResult } from '../book/RecordButton.js';
import {
  companiesShown,
  heldBy,
  isDirect,
  isNarrowed,
  isShow,
  isThroughFunds,
  openDirectWords,
  parseCompanySearch,
  SHOWS,
  throughWords,
  tieWords,
  yoyText,
} from './companies.js';
import type { CompanySearch, Show } from './companies.js';
import './companies.css';

/* ---- What it is narrowed by ---- */

/** One of a few, or none of them: a list that says so first. */
function Choice({
  label,
  none,
  options,
  value,
  onChoose,
}: {
  label: string;
  none: string;
  options: readonly { value: string; label: string }[];
  value: string;
  onChoose: (value: string) => void;
}): ReactNode {
  const id = useId();
  return (
    <Field>
      <Label htmlFor={id}>{label}</Label>
      <Dropdown
        id={id}
        className="pb-companies-filter"
        value={options.find((one) => one.value === value)?.label ?? none}
        selectedOptions={[value]}
        onOptionSelect={(_e, d) => onChoose(d.optionValue ?? '')}
      >
        <Option value="">{none}</Option>
        {options.map((one) => (
          <Option key={one.value} value={one.value}>
            {one.label}
          </Option>
        ))}
      </Dropdown>
    </Field>
  );
}

/** What stands behind a filter, each once and by its label. */
const offered = (all: readonly (readonly [string, string])[]): { value: string; label: string }[] =>
  [...new Map(all)]
    .map(([value, label]) => ({ value, label }))
    .sort((a, b) => a.label.localeCompare(b.label, 'en'));

function Filters({
  items,
  address,
  narrowBy,
}: {
  items: readonly CompanyRow[];
  address: CompanySearch;
  narrowBy: NarrowBy<CompanySearch>;
}): ReactNode {
  const showId = useId();
  const searchFor = useCallback((q: string) => narrowBy({ q }), [narrowBy]);
  const { q = '', show = 'held', vehicle = '', sector = '' } = address;
  const vehicles = offered(items.flatMap((c) => c.direct.vehicles.map((v) => [v.id, v.name])));
  const sectors = offered(
    items.flatMap((c) => (c.sector === null ? [] : [[c.sector, labelOf(c.sector)] as const])),
  );
  return (
    <Toolbar
      end={
        isNarrowed(address) ? (
          <Button
            appearance="subtle"
            onClick={() => narrowBy({ q: '', show: '', vehicle: '', sector: '' })}
          >
            Clear filters
          </Button>
        ) : undefined
      }
    >
      <SearchField words={q} placeholder="Company, sponsor, vehicle or fund" onWords={searchFor} />
      <Field>
        <Label htmlFor={showId}>Show</Label>
        <Dropdown
          id={showId}
          className="pb-companies-filter"
          value={SHOWS[show]}
          selectedOptions={[show]}
          onOptionSelect={(_e, d) => {
            if (isShow(d.optionValue)) narrowBy({ show: d.optionValue });
          }}
        >
          {(Object.keys(SHOWS) as Show[]).map((one) => (
            <Option key={one} value={one}>
              {SHOWS[one]}
            </Option>
          ))}
        </Dropdown>
      </Field>
      <Choice
        label="Vehicle"
        none="All vehicles"
        options={vehicles}
        value={vehicle}
        onChoose={(one) => narrowBy({ vehicle: one })}
      />
      <Choice
        label="Sector"
        none="All sectors"
        options={sectors}
        value={sector}
        onChoose={(one) => narrowBy({ sector: one })}
      />
    </Toolbar>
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
              ? 'No fund we are in has a company on record'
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

function FlagsCell({ flags: { bad, watch } }: Pick<CompanyRow, 'flags'>): ReactNode {
  return (
    <td>
      <span className="pb-companies-flags">
        {bad === 0 ? null : (
          <Badge tone="bad">
            {bad} {bad === 1 ? 'needs' : 'need'} action
          </Badge>
        )}
        {watch === 0 ? null : <Badge tone="watch">{watch} to watch</Badge>}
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
      <FlagsCell flags={company.flags} />
    </tr>
  );
}

function CompaniesTable({ companies }: { companies: readonly CompanyRow[] }): ReactNode {
  return (
    <TableWrap label="Companies">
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

function CompaniesBody({ list }: { list: CompanyList }): ReactNode {
  const [address, narrowBy] = useAddress(parseCompanySearch);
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
  return (
    <>
      <Tiles list={list} />
      <Filters items={items} address={address} narrowBy={narrowBy} />
      <Card testId="companies">
        <SectionHeader
          aside={
            <span aria-live="polite">
              {shown.length === items.length
                ? count(items.length)
                : `${String(shown.length)} of ${count(items.length)}`}
            </span>
          }
        >
          Companies, the largest value first
        </SectionHeader>
        {shown.length === 0 ? (
          isNarrowed(address) ? (
            <EmptyState
              title="No company like that"
              detail="Take a filter away, or choose Every company."
            />
          ) : (
            <EmptyState
              title="No company is held now"
              detail="Choose Sold or Every company to see those on record."
            />
          )
        ) : (
          <CompaniesTable companies={shown} />
        )}
        {address.vehicle === undefined || shown.length === 0 ? null : (
          <p className="pb-meta pb-companies-note">
            Each row is the whole company, in every vehicle that holds it. The vehicle&apos;s own
            part stands on{' '}
            <Link to="/portfolio/vehicles/$id" params={{ id: address.vehicle }}>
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
      </Card>
    </>
  );
}

const count = (n: number): string => (n === 1 ? '1 company' : `${String(n)} companies`);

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
        <CompaniesBody list={q.data} />
      )}
    </>
  );
}
