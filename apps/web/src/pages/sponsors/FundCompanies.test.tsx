import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, screen, within } from '@testing-library/react';
import { NO_FUND_HOLDINGS } from '@pb/contracts';
import type { FundCompany, FundHoldings } from '@pb/contracts';
import { TablesOf } from '../../components/DownloadTable.js';
import { mockApi } from '../../test/api-mock.js';
import { downloadOf, exportRoute } from '../../test/downloads.js';
import { sponsorDetailFixture } from '../../test/fixtures-vehicles-sponsors.js';
import { renderWithQuery } from '../../test/render.js';
import { FundCompaniesCard } from './FundCompanies.js';

/* What a sponsor's funds hold, on its page (docs/04 M6): the whole fund's figures, by fund. */

const MARCH = '2025-03-31';
const JUNE = '2025-06-30';

let count = 0;
const company = (companyName: string, stated: Partial<FundCompany> = {}): FundCompany => ({
  id: `00000000-0000-4000-8000-${String((count += 1)).padStart(12, '0')}`,
  companyName,
  sector: 'sector.software',
  country: null,
  firstInvested: null,
  asOf: null,
  currency: null,
  cost: null,
  value: null,
  multiple: null,
  ownership: null,
  ...stated,
});

const show = (...held: Partial<FundHoldings>[]): void => {
  const sponsor = sponsorDetailFixture();
  const funds = sponsor.funds.slice(0, held.length);
  renderWithQuery(
    <TablesOf id={sponsor.id} name={sponsor.name}>
      <FundCompaniesCard
        sponsor={{
          ...sponsor,
          funds: funds.map((fund, i) => ({
            ...fund,
            held: { ...NO_FUND_HOLDINGS, ...held[i] },
          })),
        }}
      />
    </TablesOf>,
  );
};

/** Each row as its cells read, from left to right. */
const lines = (): (string | null)[][] =>
  within(screen.getByRole('table', { name: 'What its funds hold' }))
    .getAllByRole('row')
    .map((row) => [...row.children].map((cell) => cell.textContent));

describe('what the funds of a sponsor hold', () => {
  afterEach(cleanup);

  it('shows each company with what the whole fund has in it, under the sum of its latest date', () => {
    show({
      asOf: JUNE,
      companies: [
        company('Trial Oak Group', {
          asOf: JUNE,
          currency: 'USD',
          cost: '120000000.00',
          value: '200000000.00',
          multiple: '1.6666666667',
          ownership: '0.62',
        }),
        company('Trial Elm Foods', {
          asOf: MARCH,
          currency: 'USD',
          cost: '80000000.00',
          value: '60000000.00',
          multiple: '0.75',
        }),
        company('Trial Fern Clinics', { sector: null }),
      ],
      total: { companies: 1, cost: '120000000', value: '200000000', multiple: '1.6666666667' },
    });
    expect(lines()).toEqual([
      ['Company', 'As of', "Fund's cost", "Fund's value", 'Value / cost', "Fund's ownership"],
      // Only what is of one date adds up, so the row says of how many companies it is the sum.
      ['Kelpwood Fund I1 of 3 companies', 'Jun 30, 2025', '$120.0M', '$200.0M', '1.67x', ''],
      ['Trial Oak GroupSoftware', 'Jun 30, 2025', '$120.0M', '$200.0M', '1.67x', '62.0%'],
      ['Trial Elm FoodsSoftware', 'Mar 31, 2025older', '$80.0M', '$60.0M', '0.75x', '-'],
      ['Trial Fern Clinics', '-', '-', '-', '-', '-'],
    ]);
    const card = screen.getByTestId('fund-companies');
    expect(card).toHaveTextContent("The whole fund's figures, as its reports state them");
    expect(card).toHaveTextContent(
      "An older figure stands as it was last stated and is not in its fund's sum.",
    );
  });

  it('says nothing of older figures where there are none, and shows an amount in its own currency', () => {
    show({
      asOf: JUNE,
      companies: [
        company('Trial Oak Group', { asOf: JUNE, currency: 'EUR', cost: '5000000', value: null }),
      ],
      total: null,
    });
    expect(lines().slice(1)).toEqual([
      ['Kelpwood Fund I1 company', 'Jun 30, 2025', '-', '-', '-', ''],
      ['Trial Oak GroupSoftware', 'Jun 30, 2025', 'EUR 5.0M', '-', '-', '-'],
    ]);
    expect(screen.getByTestId('fund-companies')).not.toHaveTextContent('older');
  });

  it('shows names alone in two columns, and says what brings their figures', () => {
    show({ companies: [company('Trial Oak Group'), company('Trial Fern Clinics')] });
    expect(lines()).toEqual([
      ['Company', 'Sector'],
      ['Kelpwood Fund I2 companies', ''],
      ['Trial Oak Group', 'Software'],
      ['Trial Fern Clinics', 'Software'],
    ]);
    expect(screen.getByTestId('fund-companies')).toHaveTextContent(
      'What a fund paid for a company and what it is worth show here once its report, or the sheet Fund holdings, gives them.',
    );
  });

  it('says where a company is and since when the fund holds it, as far as its report gives them', () => {
    show({
      asOf: JUNE,
      companies: [
        company('Trial Oak Group', {
          country: 'DE',
          firstInvested: '2022-03-31',
          asOf: JUNE,
          currency: 'USD',
          value: '2000000',
        }),
        company('Trial Elm Foods', { sector: null, firstInvested: '2021-06-08' }),
      ],
    });
    expect(
      lines()
        .slice(2)
        .map(([name]) => name),
    ).toEqual([
      'Trial Oak GroupSoftware, Germany, since Mar 2022',
      'Trial Elm FoodsSince Jun 2021',
    ]);
    cleanup();
    show({ companies: [company('Trial Oak Group', { country: 'CA' })] });
    expect(lines().at(-1)).toEqual(['Trial Oak GroupCanada', 'Software']);
  });

  it('leaves out a fund with no company on record, and says so when no fund has one', () => {
    show({}, { companies: [company('Trial Oak Group')] });
    expect(lines().map(([name]) => name)).toEqual([
      'Company',
      'Kelpwood Fund III1 company',
      'Trial Oak Group',
    ]);
    cleanup();
    show({}, {});
    expect(screen.queryByRole('table')).toBeNull();
    expect(screen.getByTestId('fund-companies-empty')).toHaveTextContent(
      "No company of its funds is on record. They appear here once a fund's report, or a list of what it holds, is loaded.",
    );
  });

  it('says that later figures are on record and not shown', () => {
    show({
      asOf: MARCH,
      laterAsOf: JUNE,
      companies: [company('Trial Oak Group', { asOf: MARCH, currency: 'USD', value: '1000000' })],
    });
    expect(screen.getByTestId('fund-companies')).toHaveTextContent(
      'Kelpwood Fund I also has figures for Jun 30, 2025, which is after the date of this page.',
    );
  });

  it('is taken away with the fund beside each company, and each figure in full', async () => {
    mockApi({ '/api/v1/exports': exportRoute });
    const stated = { asOf: JUNE, currency: 'USD', cost: '120000000.00', value: '200000000.50' };
    show(
      {
        asOf: JUNE,
        companies: [
          company('Trial Oak Group', {
            ...stated,
            multiple: '1.66667',
            country: 'DE',
            firstInvested: '2021-03-31',
          }),
        ],
      },
      { companies: [company('=1+1', { sector: null })] },
    );
    const { file } = await downloadOf('What its funds hold');
    expect(file.headings).toEqual([
      'Fund',
      'Company',
      'Sector',
      'Country',
      'First invested',
      'As of',
      'Currency',
      "Fund's cost",
      "Fund's value",
      'Value / cost',
      "Fund's ownership",
    ]);
    // The row of a fund is a heading with a sum, so the file has its companies alone.
    expect(file.rows.map((row) => row.map(({ text }) => text))).toEqual([
      [
        'Kelpwood Fund I',
        'Trial Oak Group',
        'Software',
        'Germany',
        '2021-03-31',
        JUNE,
        'USD',
        '120000000.00',
        '200000000.50',
        '1.66667',
        '',
      ],
      ['Kelpwood Fund III', '=1+1', '', '', '', '', '', '', '', '', ''],
    ]);
    expect(file.rows[1]?.[1]?.format).toBe('text');
  });

  it('is not there for a sponsor without a fund', () => {
    show();
    expect(screen.queryByTestId('fund-companies')).toBeNull();
  });
});
