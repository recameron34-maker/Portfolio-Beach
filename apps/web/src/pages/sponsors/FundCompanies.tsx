import type { ReactNode } from 'react';
import type { FundCompany, SponsorDetail } from '@pb/contracts';
import { countryNameOf } from '@pb/validation';
import { TableWrap } from '../../components/TableWrap.js';
import { Card, NumCell, SectionHeader } from '../../components/ui.js';
import {
  formatDate,
  formatMoic,
  formatMoneyMIn,
  formatMonthYearShort,
  formatPct,
  labelOf,
  MISSING,
  upperFirst,
} from '../../lib/format.js';
import { tableFile } from '../../lib/table-file.js';
import type { FileColumn } from '../../lib/table-file.js';
import './sponsors.css';

/*
 * What a sponsor's funds hold, as their reports state it (docs/04 M6; decision 0041, D22). Every
 * figure is the whole fund's: our part of it is not worked out here. Its value over its cost goes
 * by those words: a multiple would count what the company has paid back, which nobody has given.
 */

type Fund = SponsorDetail['funds'][number];

const amount = (value: string | null, currency: string | null): string =>
  formatMoneyMIn(value, currency ?? 'USD');

/** A company in the file of the table, with the fund that its heading names on the page. */
type HeldCompany = FundCompany & { fund: string };
const COMPANIES: readonly FileColumn<HeldCompany>[] = [
  ['Fund', 'text', (company) => company.fund],
  ['Company', 'text', (company) => company.companyName],
  ['Sector', 'text', (company) => labelOf(company.sector)],
  ['Country', 'text', ({ country }) => country && countryNameOf(country)],
  ['First invested', 'day', (company) => company.firstInvested],
];
const THEIR_FIGURES: readonly FileColumn<HeldCompany>[] = [
  ['As of', 'day', (company) => company.asOf],
  ['Currency', 'text', (company) => company.currency],
  ["Fund's cost", 'money', (company) => company.cost],
  ["Fund's value", 'money', (company) => company.value],
  ['Value / cost', 'multiple', (company) => company.multiple],
  ["Fund's ownership", 'percent', (company) => company.ownership],
];

/** The date a figure is for, and that the fund has given newer ones of others since. */
function AsOfCell({ of, latest }: { of: string | null; latest: string | null }): ReactNode {
  if (of === null) return <td className="is-missing">{MISSING}</td>;
  return (
    <td className="pb-nowrap">
      {formatDate(of)}
      {of === latest ? null : <span className="pb-sponsors-sub">older</span>}
    </td>
  );
}

/** A fund's companies under its own row, which has the sum of those stated at its latest date. */
function FundRows({ fund, withFigures }: { fund: Fund; withFigures: boolean }): ReactNode {
  const { asOf, companies, total } = fund.held;
  const all = `${companies.length} ${companies.length === 1 ? 'company' : 'companies'}`;
  const isPart = total !== null && total.companies < companies.length;
  // Only figures of one currency are added up, so any of that date says which it is.
  const currency = companies.find((company) => company.asOf === asOf)?.currency ?? null;
  return (
    <tbody>
      <tr className="pb-group-row">
        <th scope="rowgroup">
          {fund.name}
          <span className="pb-sponsors-sub">{isPart ? `${total.companies} of ${all}` : all}</span>
        </th>
        {withFigures ? (
          <>
            <AsOfCell of={asOf} latest={asOf} />
            <NumCell>{amount(total?.cost ?? null, currency)}</NumCell>
            <NumCell>{amount(total?.value ?? null, currency)}</NumCell>
            <NumCell>{formatMoic(total?.multiple)}</NumCell>
          </>
        ) : null}
        <td />
      </tr>
      {companies.map((company) => (
        <CompanyRow key={company.id} company={company} latest={asOf} withFigures={withFigures} />
      ))}
    </tbody>
  );
}

/**
 * What a report says of a company beside its figures. The month of the first investment is all that
 * many of them give, so no day is shown.
 */
function Beside({ company, sector }: { company: FundCompany; sector: string | null }): ReactNode {
  const { country, firstInvested } = company;
  const said = [
    sector === null ? null : labelOf(sector),
    country === null ? null : countryNameOf(country),
    firstInvested === null ? null : `since ${formatMonthYearShort(firstInvested)}`,
  ].filter((words) => words !== null);
  if (said.length === 0) return null;
  return <span className="pb-sponsors-sub">{upperFirst(said.join(', '))}</span>;
}

function CompanyRow({
  company,
  latest,
  withFigures,
}: {
  company: FundCompany;
  latest: string | null;
  withFigures: boolean;
}): ReactNode {
  const { companyName, sector } = company;
  if (!withFigures)
    return (
      <tr>
        <td>
          {companyName}
          <Beside company={company} sector={null} />
        </td>
        <td className={sector === null ? 'is-missing' : undefined}>{labelOf(sector)}</td>
      </tr>
    );
  return (
    <tr>
      <td>
        {companyName}
        <Beside company={company} sector={sector} />
      </td>
      <AsOfCell of={company.asOf} latest={latest} />
      <NumCell>{amount(company.cost, company.currency)}</NumCell>
      <NumCell>{amount(company.value, company.currency)}</NumCell>
      <NumCell>{formatMoic(company.multiple)}</NumCell>
      <NumCell>{formatPct(company.ownership)}</NumCell>
    </tr>
  );
}

export function FundCompaniesCard({ sponsor }: { sponsor: SponsorDetail }): ReactNode {
  if (sponsor.funds.length === 0) return null;
  const funds = sponsor.funds.filter((fund) => fund.held.companies.length > 0);
  const withFigures = funds.some((fund) => fund.held.asOf !== null);
  const isOlder = funds.some(({ held: { asOf, companies } }) =>
    companies.some((company) => company.asOf !== null && company.asOf !== asOf),
  );
  return (
    <Card testId="fund-companies">
      <SectionHeader
        aside={withFigures ? "The whole fund's figures, as its reports state them" : undefined}
      >
        What its funds hold
      </SectionHeader>
      {funds.length === 0 ? (
        <p className="pb-meta" data-testid="fund-companies-empty">
          No company of its funds is on record. They appear here once a fund&apos;s report, or a
          list of what it holds, is loaded.
        </p>
      ) : (
        <>
          <TableWrap
            label="What its funds hold"
            file={tableFile(
              'sponsor.fund_companies',
              withFigures ? [...COMPANIES, ...THEIR_FIGURES] : COMPANIES,
              funds.flatMap(({ name, held }) =>
                held.companies.map((company) => ({ ...company, fund: name })),
              ),
              { asOf: sponsor.asOf },
            )}
          >
            <table className="pb-table pb-sponsors-held" aria-label="What its funds hold">
              <thead>
                <tr>
                  <th>Company</th>
                  {withFigures ? (
                    <>
                      <th>As of</th>
                      <th className="num">Fund&apos;s cost</th>
                      <th className="num">Fund&apos;s value</th>
                      <th className="num">Value / cost</th>
                      <th className="num">Fund&apos;s ownership</th>
                    </>
                  ) : (
                    <th>Sector</th>
                  )}
                </tr>
              </thead>
              {funds.map((fund) => (
                <FundRows key={fund.id} fund={fund} withFigures={withFigures} />
              ))}
            </table>
          </TableWrap>
          {withFigures ? null : (
            <p className="pb-note">
              What a fund paid for a company and what it is worth show here once its report, or the
              sheet Fund holdings, gives them.
            </p>
          )}
          {isOlder ? (
            <p className="pb-note">
              An older figure stands as it was last stated and is not in its fund&apos;s sum.
            </p>
          ) : null}
          {funds.map(({ id, name, held: { laterAsOf } }) =>
            laterAsOf === null ? null : (
              <p key={id} className="pb-note">
                {name} also has figures for {formatDate(laterAsOf)}, which is after the date of this
                page.
              </p>
            ),
          )}
        </>
      )}
    </Card>
  );
}
