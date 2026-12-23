import { beforeAll, describe, expect, it } from 'vitest';
import type { CashFlowRow, CashFlowTotals } from '@pb/contracts';
import { registerTaxonomyLabels } from '../../lib/format.js';
import { bookTaxonomy } from '../../test/book-api.js';
import type { RecordChoice } from '../work/records.js';
import {
  cashFlowsPath,
  begunWith,
  chosenOf,
  isNarrowed,
  isOf,
  nameInBook,
  nameOfChosen,
  narrowedTo,
  noticeWords,
  paidOrReceived,
  parseCashFlowSearch,
  paymentWords,
  recordOf,
  subjectDetail,
  subjectOf,
  takenOutWords,
  tieOf,
} from './cash-flows.js';
import { contribution, distribution, fundCall, ID, totalsOf } from './cash-flow-fixtures.js';

const VEHICLE = ID.vehicle;
const INVESTMENT = ID.investment;
const FUND = ID.fund;
const SPONSOR = ID.sponsor;

beforeAll(() => {
  registerTaxonomyLabels(bookTaxonomy().domains.flatMap(({ terms }) => terms));
});

describe('the address of the ledger', () => {
  it('keeps what it can mean and drops the rest', () => {
    const search = {
      q: 'Trial Cedar',
      vehicle: VEHICLE,
      investment: INVESTMENT,
      fund: FUND,
      sponsor: SPONSOR,
      type: 'flow_type.fee',
      from: '2025-01-01',
      to: '2025-06-30',
    };
    expect(parseCashFlowSearch({ ...search, page: 3 })).toEqual(search);
    expect(
      parseCashFlowSearch({
        q: '',
        vehicle: 'Example Fund I',
        investment: 7,
        type: '',
        from: '30 June',
        to: '2025-13-01',
      }),
    ).toEqual({});
    expect(isNarrowed({})).toBe(false);
    expect(isNarrowed({ to: '2025-06-30' })).toBe(true);
  });

  it('asks for a page by what the request calls each filter', () => {
    expect(cashFlowsPath({}, 100, null)).toBe('/api/v1/cash-flows?limit=100');
    expect(
      cashFlowsPath(
        { q: 'a & b', vehicle: VEHICLE, fund: FUND, type: 'flow_type.fee', from: '2025-01-01' },
        200,
        'next',
      ),
    ).toBe(
      `/api/v1/cash-flows?limit=200&q=a+%26+b&vehicleId=${VEHICLE}&sponsorFundId=${FUND}&flowType=flow_type.fee&from=2025-01-01&cursor=next`,
    );
  });

  it('names one investment, one fund or one sponsor, and one goes for another', () => {
    const fund: RecordChoice = { entity: 'core.sponsor_fund', id: FUND, name: 'A', what: 'Fund' };
    const vehicle: RecordChoice = { entity: 'core.vehicle', id: VEHICLE, name: 'B', what: '' };
    expect([isOf(fund), isOf(vehicle)]).toEqual([true, false]);
    expect(narrowedTo({ entity: 'core.sponsor_fund', id: FUND })).toEqual({
      investment: '',
      fund: FUND,
      sponsor: '',
    });
    expect(narrowedTo(null)).toEqual({ investment: '', fund: '', sponsor: '' });
    expect(chosenOf({ sponsor: SPONSOR, vehicle: VEHICLE })).toEqual({
      entity: 'core.sponsor',
      id: SPONSOR,
    });
    expect(chosenOf({ vehicle: VEHICLE })).toBeNull();
  });

  it('takes the name of the one it names from the payments found, which are all of it', () => {
    const row = contribution();
    expect(nameOfChosen('core.investment', row)).toBe(
      'Trial Cedar Holdings, Sample Beach Co-Invest I',
    );
    expect(nameOfChosen('core.sponsor_fund', row)).toBe('Example Growth Partners III');
    expect(nameOfChosen('core.sponsor', row)).toBe('Example Growth Partners');
    // No payment is found, so nothing here knows the name.
    expect(nameOfChosen('core.investment', undefined)).toBe('One investment');
    expect(nameOfChosen('core.sponsor_fund', undefined)).toBe('One fund');
    expect(nameOfChosen('core.sponsor', undefined)).toBe('One sponsor');
  });
});

describe('a payment', () => {
  it('stands in the column that says which way it went, without a sign', () => {
    expect(paidOrReceived(contribution())).toEqual({ paidOut: '$1,800,000.00', received: null });
    expect(paidOrReceived(distribution())).toEqual({ paidOut: null, received: '$250,000.50' });
    expect(paidOrReceived({ amount: '-12.3', currency: 'EUR' }).paidOut).toBe('EUR 12.30');
  });

  it('is of a company, or of a fund where the commitment names no company', () => {
    expect([subjectOf(contribution()), subjectDetail(contribution())]).toEqual([
      'Trial Cedar Holdings',
      ['INV-0001', 'Example Growth Partners III'],
    ]);
    expect([subjectOf(fundCall()), subjectDetail(fundCall())]).toEqual([
      'Trial Buyout Fund V',
      ['Trial Partners'],
    ]);
    // A deal of a sponsor with no fund on record.
    const noFund = { ...contribution(), investmentNumber: null, sponsorFundName: null };
    expect(subjectDetail(noFund)).toEqual([]);
  });

  it('is found among the records by words that its names hold', () => {
    expect(nameInBook(contribution())).toBe('INV-0001');
    expect(nameInBook(fundCall())).toBe('Trial Buyout Fund V Sample Beach Fund II');
  });

  it('begins with what every payment of the list is of, when another is added to it', () => {
    const [held, fund] = [contribution(), fundCall()];
    expect(begunWith({}, held)).toEqual({});
    expect(begunWith({ sponsor: ID.sponsor, q: 'cedar' }, held)).toEqual({});
    expect(begunWith({ vehicle: VEHICLE }, held)).toEqual({ vehicle: held.vehicleName });
    expect(begunWith({ investment: INVESTMENT, vehicle: VEHICLE }, held)).toEqual({
      investmentNumber: 'INV-0001',
      vehicle: held.vehicleName,
    });
    expect(begunWith({ fund: ID.fund }, fund)).toEqual({ fund: fund.sponsorFundName });
    // Nothing is found yet: the form asks for all of it.
    expect(begunWith({ investment: INVESTMENT }, undefined)).toEqual({});
  });

  it('is said in one line, with its notice', () => {
    expect(paymentWords(contribution())).toBe(
      'Contribution of $1,800,000 on May 15, 2025, Trial Cedar Holdings in Sample Beach Co-Invest I',
    );
    expect(takenOutWords(distribution())).toBe(
      'Taken out: distribution of $250,000.50 on Jun 20, 2025, Trial Cedar Holdings in Sample Beach Co-Invest I. It counts nowhere any more, and its history is kept.',
    );
    expect(noticeWords(contribution().notice!)).toBe('Capital call due May 14, 2025');
  });

  it('goes into a file as the sheet of cash flows has it: its type says which way it went', () => {
    expect(recordOf(contribution()).values).toEqual({
      date: '2025-05-15',
      investmentNumber: 'INV-0001',
      company: 'Trial Cedar Holdings',
      fund: 'Example Growth Partners III',
      vehicle: 'Sample Beach Co-Invest I',
      client: null,
      flowType: 'flow_type.contribution',
      amount: '1800000.00',
      currency: 'USD',
      note: null,
    });
    const own: CashFlowRow = { ...fundCall(), clientName: 'Sample Pension Plan', note: 'Late' };
    expect(recordOf(own).values).toMatchObject({
      company: null,
      client: 'Sample Pension Plan',
      note: 'Late',
    });
  });
});

describe('the payments against the other pages', () => {
  const shown = (over: Partial<NonNullable<CashFlowTotals['shown']>> = {}) => ({
    asOf: '2025-06-30',
    investments: 1,
    paidIn: '1800000',
    received: '250000.5',
    stated: null,
    missing: 0,
    ...over,
  });
  const apart = (why: CashFlowTotals['apart'][number]['why'], paidIn: string) => ({
    why,
    count: 1,
    paidIn,
    received: '0',
    feesAndExpenses: '0',
    paidOut: paidIn,
    net: `-${paidIn}`,
  });

  it('are not compared where no page has a figure of just these', () => {
    expect(tieOf(totalsOf({ shown: null }))).toBeNull();
  });

  it('are said to be the same where they are', () => {
    expect(tieOf(totalsOf({ shown: shown() }))).toEqual({
      words:
        'The pages show the same for 1 investment on Jun 30, 2025: $1,800,000 invested and $250,000.50 distributed.',
      lines: [],
    });
  });

  it('come to what the pages show, a line for each step between them', () => {
    const tie = tieOf(
      totalsOf({
        count: 6,
        paidIn: '9000000',
        apart: [
          apart('client_account', '3000000'),
          apart('no_investment', '2000000'),
          apart('after_the_day', '1000000'),
        ],
        shown: shown({
          investments: 4,
          paidIn: '20000000',
          received: '1250000.5',
          stated: { investments: 2, paidIn: '17000000', received: '1000000' },
        }),
      }),
    );
    expect(tie?.words).toBe(
      'The pages show $20,000,000 invested and $1,250,000.50 distributed for 4 investments on Jun 30, 2025.',
    );
    expect(tie?.lines).toEqual([
      {
        label: 'The payments listed',
        of: '6 payments',
        invested: '9000000',
        distributed: '250000.5',
      },
      {
        label: "Less those of clients' own commitments",
        of: '1 payment',
        invested: '-3000000',
        distributed: '0',
      },
      {
        label: 'Less those of commitments with no value on record yet',
        of: '1 payment',
        invested: '-2000000',
        distributed: '0',
      },
      {
        label: 'Less those after Jun 30, 2025 or of later investments',
        of: '1 payment',
        invested: '-1000000',
        distributed: '0',
      },
      {
        label: 'Plus totals stated without all of their payments',
        of: '2 investments',
        invested: '17000000',
        distributed: '1000000',
      },
      {
        label: 'What the pages show',
        of: '4 investments',
        invested: '20000000',
        distributed: '1250000.5',
      },
    ]);
  });

  it('have no total beside them while payments of an investment are missing', () => {
    expect(tieOf(totalsOf({ shown: shown({ paidIn: null, received: null, missing: 2 }) }))).toEqual(
      {
        words:
          'The pages show no total here: payments of 2 investments are missing from the record.',
        lines: [],
      },
    );
  });

  it('say that what was distributed is open where a statement leaves it out', () => {
    const tie = tieOf(
      totalsOf({
        shown: shown({
          investments: 2,
          paidIn: '6800000',
          received: null,
          stated: { investments: 1, paidIn: '5000000', received: null },
        }),
      }),
    );
    expect(tie?.words).toBe(
      'The pages show $6,800,000 invested for 2 investments on Jun 30, 2025. What was distributed is open: a statement does not say it.',
    );
    expect(tie?.lines.map(({ distributed }) => distributed)).toEqual(['250000.5', null, null]);
  });
});
