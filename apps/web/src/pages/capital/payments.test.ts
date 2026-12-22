import { afterEach, describe, expect, it } from 'vitest';
import type { CapitalNoticeDetail } from '@pb/contracts';
import { clearTaxonomyLabels, registerTaxonomyLabels } from '../../lib/format.js';
import { noticeDetailFixture, settledDetailFixture } from '../../test/fixtures-capital.js';
import { fieldsShown } from '../book/record-entry.js';
import { noticeCommandLabel, offeredWords, paidBy, paymentForm } from './payments.js';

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

describe('a payment on record that a notice could be settled by', () => {
  const offered = (daysFromDue: number): string =>
    offeredWords(
      {
        date: '2026-12-15',
        daysFromDue,
        cashFlows: [
          {
            id: '00000000-0000-4000-8000-000000000722',
            flowType: 'flow_type.contribution',
            amount: '-1800000.00',
          },
        ],
      },
      'USD',
    );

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
