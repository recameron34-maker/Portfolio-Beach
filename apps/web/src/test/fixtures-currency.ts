import type { InvestmentDetail, InvestmentSummary, RatesMissing } from '@pb/contracts';
import { dealDetailFixture } from './fixtures-deal.js';
import { investmentFixture, markBehind } from './fixtures.js';

/*
 * A position that is kept in euros in a book in US dollars (synthetic data only), after the worked
 * example of docs/08 section 19: 10.0 paid in on 2021-03-15 at 1.20, 2.0 received on 2022-06-30 at
 * 1.05, and 12.1 of value on 2023-12-31, a Sunday, at the 1.10 of the Friday before.
 */

export const EURO_DAYS = {
  paid: '2021-03-15',
  received: '2022-06-30',
  valued: '2023-12-31',
  friday: '2023-12-29',
} as const;

/** The rate of the day the money came back, which nobody has given. */
export const NO_RATE: RatesMissing[] = [{ currency: 'EUR', days: [EURO_DAYS.received] }];

const IN_DOLLARS = {
  invested: '12000000',
  distributions: '2100000',
  nav: '13310000',
  grossMoic: '1.2841666667',
  grossIrr: '0.1018413922',
} as const;

/** The row of a list, in the currency of the book. */
export const euroRow = (over: Partial<InvestmentSummary> = {}): InvestmentSummary =>
  investmentFixture({
    companyName: 'Trial Alder Works',
    investmentNumber: 'FX-001',
    entryDate: EURO_DAYS.paid,
    ...IN_DOLLARS,
    navDate: EURO_DAYS.valued,
    irrFlag: null,
    converted: { from: 'EUR' },
    ...over,
  });

/** The same with no rate for the day the money came back: that figure waits, and what needs it. */
export const waitingRow = (over: Partial<InvestmentSummary> = {}): InvestmentSummary =>
  euroRow({
    distributions: null,
    grossMoic: null,
    grossIrr: null,
    irrFlag: 'rate_missing',
    converted: { from: 'EUR', open: ['received', 'irr'], ratesMissing: NO_RATE },
    ...over,
  });

/** The position's own page: its figures in euros, and the ones the lists have beside them. */
export function euroDetail(over: Partial<InvestmentDetail> = {}): InvestmentDetail {
  const own = {
    companyName: 'Trial Alder Works',
    investmentNumber: 'FX-001',
    entryDate: EURO_DAYS.paid,
    invested: '10000000',
    distributions: '2000000',
    nav: '12100000',
    navDate: EURO_DAYS.valued,
    grossMoic: '1.41',
    grossIrr: '0.1433654416',
    irrFlag: null,
  } as const;
  return dealDetailFixture({
    ...own,
    reported: markBehind({ nav: own.nav, navDate: own.navDate }),
    cashFlows: [
      { date: EURO_DAYS.paid, flowType: 'flow_type.contribution', amount: '-10000000.00' },
      { date: EURO_DAYS.received, flowType: 'flow_type.distribution', amount: '2000000.00' },
    ],
    valuations: [
      {
        periodEnd: EURO_DAYS.valued,
        version: 1,
        state: 'Locked',
        fairValue: '12100000.00',
        method: 'valuation_method.sponsor_mark',
      },
    ],
    currency: 'EUR',
    inBookCurrency: {
      ...IN_DOLLARS,
      irrFlag: null,
      currency: 'USD',
      converted: { from: 'EUR' },
      valueAt: [
        { currency: 'EUR', day: EURO_DAYS.valued, date: EURO_DAYS.friday, dollars: '1.1000000000' },
      ],
    },
    ...over,
  });
}

/** The same with no rate for the day the money came back. */
export const waitingDetail = (over: Partial<InvestmentDetail> = {}): InvestmentDetail => {
  const { inBookCurrency } = euroDetail();
  if (inBookCurrency === undefined) throw new Error('the position is in another currency');
  return euroDetail({
    inBookCurrency: {
      ...inBookCurrency,
      distributions: null,
      grossMoic: null,
      grossIrr: null,
      irrFlag: 'rate_missing',
      converted: { from: 'EUR', open: ['received', 'irr'], ratesMissing: NO_RATE },
    },
    ...over,
  });
};
