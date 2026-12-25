import { describe, expect, it } from 'vitest';
import { addDays } from '@pb/calc';
import { generateDataset } from './generate.js';
import { verifyDataset } from './verify.js';

const LIVE = ['Sourced', 'Screening', 'Prescreen', 'Diligence', 'IC', 'Approved', 'Closing'];

describe.each(['small', 'default'] as const)('what comes next, %s profile', (profile) => {
  const d = generateDataset({ profile, seed: 42 });
  const said = new Map(d.nextOfDeals.map((row) => [row.opportunityId, row]));
  const live = d.opportunities.filter((o) => LIVE.includes(o.stage));

  it('stands on every live deal but one, and on no deal that is over', () => {
    expect(live.filter((o) => !said.has(o.id)).map((o) => o.stage)).toEqual(['Screening']);
    expect(d.nextOfDeals).toHaveLength(live.length - 1);
    for (const { nextStep } of d.nextOfDeals) expect(nextStep).not.toMatch(/\d{6,}/);
  });

  it('has one deal late, one set aside and one the committee decides within days', () => {
    const at = (stage: string) => said.get(live.find((o) => o.stage === stage)!.id)!;
    expect(at('Screening').answerBy).toBe(addDays(d.asOf, -4));
    expect(at('IC').answerBy).toBe(addDays(d.asOf, 3));
    const parked = d.nextOfDeals.filter((row) => row.parkedUntil !== null);
    expect(parked.map((row) => row.parkedUntil)).toEqual([addDays(d.asOf, 30)]);
  });

  it('expects the deal in closing on the day of its closing', () => {
    const [closing] = d.closings.filter((c) => c.state === 'Open');
    expect(said.get(closing!.opportunityId)?.expectedClose).toBe(closing!.closeDate);
  });

  it('says when a manager comes back for three funds we are in, each the last of its sponsor', () => {
    expect(d.nextOfFunds).toHaveLength(3);
    for (const { sponsorFundId } of d.nextOfFunds) {
      const fund = d.sponsorFunds.find((f) => f.id === sponsorFundId)!;
      expect(d.commitments.some((c) => c.sponsorFundId === fund.id)).toBe(true);
      const later = d.sponsorFunds.filter(
        (f) => f.sponsorId === fund.sponsorId && f.vintage! > fund.vintage!,
      );
      expect(later).toEqual([]);
    }
    const passed = d.nextOfFunds.filter((row) => row.nextRaiseOn! < d.asOf);
    expect(passed).toHaveLength(1);
  });

  it('passes the dataset check, which finds a row about nothing on record', () => {
    expect(verifyDataset(d).problems).toEqual([]);
    const closed = d.opportunities.find((o) => o.stage === 'Closed')!;
    const wrong = {
      ...d,
      nextOfDeals: [{ ...d.nextOfDeals[0]!, opportunityId: closed.id }],
      nextOfFunds: [{ ...d.nextOfFunds[0]!, sponsorFundId: closed.id }],
    };
    expect(verifyDataset(wrong).problems).toEqual([
      `what comes next on a deal that is not live: ${closed.id}`,
      `when a manager comes back for an unknown fund: ${closed.id}`,
    ]);
  });
});
