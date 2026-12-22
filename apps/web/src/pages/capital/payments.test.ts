import { afterEach, describe, expect, it } from 'vitest';
import type { CapitalNoticeDetail, OfferedPayment, OtherAmount } from '@pb/contracts';
import { clearTaxonomyLabels, registerTaxonomyLabels } from '../../lib/format.js';
import { noticeDetailFixture, settledDetailFixture } from '../../test/fixtures-capital.js';
import { fieldsShown } from '../book/record-entry.js';
import {
  missingForm,
  noticeCommandLabel,
  offeredWords,
  otherAmountWords,
  paidBy,
  paymentForm,
  putRightWords,
} from './payments.js';

afterEach(clearTaxonomyLabels);

type Flow = CapitalNoticeDetail['cashFlows'][number];
const flow = (date: string, flowType: string, amount: string, status = 'approved'): Flow => ({
  id: '00000000-0000-4000-8000-000000000721',
  date,
  flowType: `flow_type.${flowType}`,
  amount,
  status: `record_status.${status}`,
});
const paid = (cashFlows: Flow[], currency = 'USD'): ReturnType<typeof paidBy> =>
  paidBy({ cashFlows, currency });

describe('what paid a notice, in words', () => {
  it('names the cash flow, its whole amount and its day, without the sign its type says', () => {
    expect(paid([flow('2026-12-15', 'contribution', '-1800000.00')])).toEqual({
      words: 'the contribution of $1,800,000 on Dec 15, 2026',
      several: false,
    });
    registerTaxonomyLabels([{ code: 'flow_type.recallable', label: 'Recallable distribution' }]);
    expect(paid([flow('2026-12-15', 'recallable', '1800000.50')], 'EUR')).toEqual({
      words: 'the recallable distribution of EUR 1,800,000.50 on Dec 15, 2026',
      several: false,
    });
  });

  it('names every part of a call paid with its fees, and the day once', () => {
    expect(
      paid([
        flow('2024-10-15', 'contribution', '-2000000.00'),
        flow('2024-10-15', 'fee', '-400000.00'),
      ]),
    ).toEqual({
      words: 'the contribution of $2,000,000 and the fee of $400,000 on Oct 15, 2024',
      several: true,
    });
  });

  it('gives each part its own day where they differ', () => {
    expect(
      paid([
        flow('2024-10-15', 'contribution', '-2000000.00'),
        flow('2024-10-18', 'fee', '-400000.00'),
      ])?.words,
    ).toBe(
      'the contribution of $2,000,000 on Oct 15, 2024 and the fee of $400,000 on Oct 18, 2024',
    );
  });

  it('says nothing where no approved cash flow names the notice', () => {
    expect(paid([])).toBeNull();
    expect(paid([flow('2024-10-15', 'contribution', '-2000000.00', 'draft')])).toBeNull();
  });
});

describe('the commands about a payment', () => {
  it('go by what a person says with them', () => {
    expect(noticeCommandLabel('settle')).toBe('This is the payment');
    expect(noticeCommandLabel('reopen')).toBe('Not its payment');
    expect(noticeCommandLabel('draftTicket')).toBe('Draft ticket');
  });
});

const onRecord = (
  amount: string,
  daysFromDue: number,
  flowType = 'contribution',
): Pick<OfferedPayment, 'date' | 'daysFromDue' | 'cashFlows'> => ({
  date: '2026-12-15',
  daysFromDue,
  cashFlows: [
    {
      id: '00000000-0000-4000-8000-000000000722',
      flowType: `flow_type.${flowType}`,
      amount,
    },
  ],
});

describe('a payment on record that a notice could be settled by', () => {
  const offered = (daysFromDue: number): string =>
    offeredWords({ ...onRecord('-1800000.00', daysFromDue), cameBackOn: null }, 'USD');

  it('says how far from the due date it was', () => {
    expect(offered(-3)).toBe(
      'Contribution of $1,800,000 on Dec 15, 2026, 3 days before the due date',
    );
    expect(offered(-1)).toBe(
      'Contribution of $1,800,000 on Dec 15, 2026, 1 day before the due date',
    );
    expect(offered(0)).toBe('Contribution of $1,800,000 on Dec 15, 2026, the due date');
    expect(offered(12)).toBe(
      'Contribution of $1,800,000 on Dec 15, 2026, 12 days after the due date',
    );
  });

  it('says when the same amount went back the other way', () => {
    const cameBackOn = '2026-12-17';
    expect(offeredWords({ ...onRecord('-1800000.00', 0), cameBackOn }, 'USD')).toBe(
      'Contribution of $1,800,000 on Dec 15, 2026, the due date; the same amount came back on Dec 17, 2026',
    );
    expect(offeredWords({ ...onRecord('500000.00', 0, 'distribution'), cameBackOn }, 'USD')).toBe(
      'Distribution of $500,000 on Dec 15, 2026, the due date; the same amount was paid back on Dec 17, 2026',
    );
  });
});

describe('what is on record beside a notice in another amount', () => {
  const other = (difference: string, flowType?: string, amount = '-1799975.00'): OtherAmount => ({
    ...onRecord(amount, 1, flowType),
    difference,
  });
  const notice = noticeDetailFixture({ amount: '1800000.00' });

  it('says how much less or more than the notice it is', () => {
    expect(otherAmountWords(other('-25.00'), 'USD')).toBe(
      'Contribution of $1,799,975 on Dec 15, 2026, 1 day after the due date: $25 less than the notice',
    );
    expect(otherAmountWords(other('0.01', 'contribution', '-1800000.01'), 'USD')).toBe(
      'Contribution of $1,800,000.01 on Dec 15, 2026, 1 day after the due date: $0.01 more than the notice',
    );
  });

  it('opens the form of what is missing on the day of the payment, and leaves what it was to a person', () => {
    expect(missingForm(notice, other('-25.00'))).toEqual({
      label: 'Record the missing $25',
      fixed: paymentForm(notice)?.fixed,
      begin: { amount: '25', date: '2026-12-15', currency: 'USD' },
      about:
        'Capital call for Silverline Staffing Holdings: $25 of $1,800,000 is not on record. It was an expense if a bank kept it, and a fee if the fund charged it.',
    });
  });

  it('says how it is put right: money in never by recording what did not come', () => {
    const [short, over] = [other('-25.00'), other('0.01')];
    const distribution = { ...notice, noticeType: 'notice_type.distribution' };
    const words = (of: CapitalNoticeDetail, ...otherAmounts: OtherAmount[]): string =>
      putRightWords({ ...of, otherAmounts }).replace(/: once the whole .*$/, '');
    expect(putRightWords({ ...notice, otherAmounts: [short] })).toBe(
      'If it is the payment of this notice, put its amount right or record what is missing: once the whole amount is on record, this notice counts as paid.',
    );
    expect(words(notice, over)).toBe('If it is the payment of this notice, put its amount right');
    expect(words(notice, over, short)).toBe(
      'If one of them is the payment of this notice, put its amount right or record what is missing',
    );
    expect(words(distribution, short)).toBe(
      'If it is the payment of this notice, put its amount right and record what a bank kept as an expense',
    );
    expect(words(distribution, over)).toBe(
      'If it is the payment of this notice, put its amount right',
    );
  });

  it('has nothing to record of a payment that is too much, or of money that never came in', () => {
    expect(missingForm(notice, other('0.01'))).toBeNull();
    const distribution = { ...notice, noticeType: 'notice_type.distribution' };
    expect(missingForm(distribution, other('-25.00', 'distribution', '1799975.00'))).toBeNull();
    const unknown = { ...notice, noticeType: 'notice_type.something_new' };
    expect(missingForm(unknown, other('-25.00'))).toBeNull();
  });
});

describe('the form of the payment of a notice', () => {
  it('knows the investment by its number, and starts with the type, the amount and the due date', () => {
    const notice = noticeDetailFixture({ dueDate: '2025-07-12', amount: '2500000.00' });
    expect(paymentForm(notice)).toEqual({
      fixed: {
        investmentNumber: notice.investmentNumber,
        company: null,
        fund: null,
        vehicle: null,
        client: null,
      },
      begin: {
        flowType: 'flow_type.contribution',
        amount: '2,500,000',
        date: '2025-07-12',
        currency: 'USD',
      },
      about:
        'Capital call for Silverline Staffing Holdings: $2,500,000, due Jul 12, 2025. If part of it was fees, record them as a cash flow of their own on the same day.',
    });
  });

  it('names a commitment by its fund, its vehicle and the client whose own it is', () => {
    const form = paymentForm({
      ...settledDetailFixture(),
      noticeType: 'notice_type.distribution',
      clientName: 'Client Gamma Insurance',
    });
    expect(form?.fixed).toEqual({
      investmentNumber: null,
      company: null,
      fund: 'Kelpwood Fund I',
      vehicle: 'Beach Co-Invest Fund III',
      client: 'Client Gamma Insurance',
    });
    expect(form?.begin.flowType).toBe('flow_type.distribution');
    // Only a call is paid together with its fees.
    expect(form?.about).toBe('Distribution for Kelpwood Fund I: $1,000,000, due Jan 15, 2025.');
  });

  it('asks for none of the names that say whose the payment is', () => {
    for (const notice of [noticeDetailFixture(), settledDetailFixture()]) {
      const asked = fieldsShown('cash_flow', paymentForm(notice)?.fixed ?? {}, null);
      expect(asked.map(({ key }) => key)).toContain('amount');
      expect(
        asked.filter(({ key, party }) => party !== undefined || key === 'investmentNumber'),
      ).toEqual([]);
    }
  });

  it('is not there for a notice of a kind that no cash flow answers', () => {
    expect(
      paymentForm(noticeDetailFixture({ noticeType: 'notice_type.something_new' })),
    ).toBeNull();
  });
});
