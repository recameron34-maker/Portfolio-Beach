import type { BookValues } from '@pb/contracts';
import type { GivenRow } from './book-kit.js';
import type { Harness } from './harness.js';

/*
 * A small book in three currencies, the test bed of docs/08 section 19: two vehicles of
 * co-investments, one kept in euros and one in US dollars that holds a position in pounds, and a
 * program in US dollars with a commitment to a fund in euros. Its three investments are those of
 * worked example 4 (fixture 56), so what each page says can be held against figures by hand. The
 * tests' clock stands on 2025-06-30.
 */

export const EUROS = 'Sample Elbow Co-Invest';
export const DOLLARS = 'Trial Shore Co-Invest';
export const FUNDS = 'Example Shore Fund Program';
export const DUNE_FUND = 'Example Dune Partners II';
export const PENSION = 'Example Pension Plan';
export const TEACHERS = 'Sample Teachers Plan';

/** In euros, in the vehicle kept in euros. */
export const ALDER = 'Trial Alder Works';
/** In US dollars. */
export const OAK = 'Sample Oak Tools';
/** In pounds, in the vehicle kept in US dollars. */
export const HEATH = 'Placeholder Heath Foods';

export const PAID = '2021-03-15';
export const BACK = '2022-06-30';
/** A Sunday: the rate is the one of the Friday before. */
export const VALUED = '2023-12-31';
export const FRIDAY = '2023-12-29';

const row = (kind: GivenRow['kind'], sheet: string, values: BookValues): GivenRow => ({
  kind,
  sheet,
  values,
});

export const rate = (currency: string, date: string, dollars: string): GivenRow =>
  row('exchange_rate', 'Exchange rates', { date, currency, dollars });

/** The rates of fixture 56, and those of the last quarter end before the clock. */
export const rates: readonly GivenRow[] = [
  rate('EUR', PAID, '1.2'),
  rate('EUR', BACK, '1.05'),
  rate('EUR', FRIDAY, '1.1'),
  rate('EUR', '2024-03-28', '1.08'),
  rate('EUR', '2024-12-31', '1.04'),
  rate('EUR', '2025-03-31', '1.09'),
  rate('GBP', PAID, '1.4'),
  rate('GBP', FRIDAY, '1.27'),
  rate('GBP', '2024-12-31', '1.25'),
  rate('GBP', '2025-03-31', '1.3'),
];
/** The rates but for some, named as "EUR 2022-06-30". */
export const ratesBut = (...without: string[]): GivenRow[] =>
  rates.filter(({ values }) => !without.includes(`${values.currency} ${values.date}`));

export const flowOf = (
  company: string,
  vehicle: string,
  [date, type, amount]: readonly [string, 'contribution' | 'distribution' | 'fee', string],
  values: BookValues = {},
): GivenRow =>
  row('cash_flow', 'Cash flows', {
    date,
    company,
    vehicle,
    flowType: `flow_type.${type}`,
    amount,
    ...values,
  });
export const markOf = (
  company: string,
  vehicle: string,
  asOf: string,
  value: string,
  values: BookValues = {},
): GivenRow => row('mark', 'Valuations', { company, vehicle, asOf, value, ...values });

const holding = (number: string, company: string, vehicle: string, values: BookValues): GivenRow =>
  row('holding', 'Investments', {
    investmentNumber: number,
    company,
    vehicle,
    sponsor: 'Example Tide Partners',
    dealType: 'deal_type.co_invest_equity',
    entryDate: PAID,
    ...values,
  });

export const vehicles: readonly GivenRow[] = [
  row('vehicle', 'Vehicles', {
    vehicle: EUROS,
    vehicleType: 'vehicle_type.co_invest',
    currency: 'EUR',
  }),
  row('vehicle', 'Vehicles', { vehicle: DOLLARS, vehicleType: 'vehicle_type.co_invest' }),
  row('vehicle', 'Vehicles', { vehicle: FUNDS, vehicleType: 'vehicle_type.primary_program' }),
];

/** What clients committed to the two vehicles of co-investments, each in the vehicle's currency. */
export const clients: readonly GivenRow[] = [
  [PENSION, EUROS, '30000000.00', '0.75'],
  [TEACHERS, EUROS, '10000000.00', '0.25'],
  [TEACHERS, DOLLARS, '20000000.00', '1'],
].map(([client = '', vehicle = '', committed = '', ownership = '']) =>
  row('client_commitment', 'Client commitments', {
    client,
    vehicle,
    committed,
    commitmentDate: '2021-01-29',
    ownership,
  }),
);

/** The three investments of worked example 4, with their payments and their values. */
export const investments: readonly GivenRow[] = [
  holding('FX-001', ALDER, EUROS, {}),
  holding('FX-002', OAK, DOLLARS, {}),
  holding('FX-003', HEATH, DOLLARS, { currency: 'GBP' }),
  flowOf(ALDER, EUROS, [PAID, 'contribution', '10000000.00']),
  flowOf(ALDER, EUROS, [BACK, 'distribution', '2000000.00']),
  flowOf(OAK, DOLLARS, [PAID, 'contribution', '5000000.00']),
  flowOf(HEATH, DOLLARS, [PAID, 'contribution', '4000000.00']),
  markOf(ALDER, EUROS, VALUED, '12000000.00'),
  markOf(OAK, DOLLARS, VALUED, '6000000.00'),
  markOf(HEATH, DOLLARS, VALUED, '5000000.00'),
];

/** Twenty million euros committed to a fund, twelve of them called. */
export const fundCommitment: readonly GivenRow[] = [
  row('commitment', 'Commitments', {
    vehicle: FUNDS,
    fund: DUNE_FUND,
    sponsor: 'Example Dune Partners',
    committed: '20000000.00',
    commitmentDate: '2023-10-31',
    currency: 'EUR',
  }),
  row('cash_flow', 'Cash flows', {
    date: '2024-03-28',
    fund: DUNE_FUND,
    vehicle: FUNDS,
    flowType: 'flow_type.contribution',
    amount: '12000000.00',
  }),
  row('mark', 'Valuations', {
    fund: DUNE_FUND,
    vehicle: FUNDS,
    asOf: '2024-12-31',
    value: '12500000.00',
  }),
];

export const currencyBook: readonly GivenRow[] = [
  ...vehicles,
  ...clients,
  ...investments,
  ...fundCommitment,
];

/**
 * Every record of a book that is in another currency than the investment, commitment or vehicle it
 * belongs to. There is none, however a book was filled: a position has one currency, and its figures
 * are added up without a look at theirs.
 */
export const recordsInAnotherCurrency = (h: Harness): Promise<unknown[]> =>
  h.runtime.db.query(`
    with held as (
      select id, currency from core.investment
      union all select id, currency from core.commitment
    ), figure as (
      select 'cash flow' as what, id, currency, coalesce(investment_id, commitment_id) as of
        from mon.cash_flow
      union all select 'value', id, currency, investment_id from mon.valuation
      union all select 'statement', id, currency, coalesce(investment_id, commitment_id)
        from mon.position_statement
      union all select 'notice', id, currency, coalesce(investment_id, commitment_id)
        from mon.capital_notice
      union all select 'position of a commitment', position_id, currency, position_id
        from core.commitment where position_id is not null
      union all select 'class of securities', v.id, v.currency, c.investment_id
        from mon.security_class_version v join mon.security_class c on c.id = v.class_id
      union all select 'movement of a holding', m.id, m.currency, c.investment_id
        from mon.holding_movement m join mon.security_class c on c.id = m.security_class_id
    )
    select f.what, f.id, f.currency, h.currency as kept_in
      from figure f join held h on h.id = f.of
     where f.currency <> h.currency
    union all
    select 'order to pay', t.id, t.currency, n.currency
      from mon.trade_ticket t join mon.capital_notice n on n.id = t.capital_notice_id
     where t.currency <> n.currency
    union all
    select 'commitment of a client', l.id, l.currency, v.currency
      from core.lp_commitment l join core.vehicle v on v.id = l.vehicle_id
     where l.currency <> v.currency`);
