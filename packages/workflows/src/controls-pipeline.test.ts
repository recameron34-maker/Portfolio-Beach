import { describe, expect, it } from 'vitest';
import { FUND_COMMITMENT_DEAL_TYPE } from './controls-suggestion.js';
import { fitFlagApplies, fundFitFlags } from './controls-pipeline.js';

const CO_INVEST = 'deal_type.co_invest_equity';
const FLOORS = { fund_relationship: '0', size_fit: '0', sector_room: '10' } as const;

const measure = (key: string, score: string | null) => ({ key, score });

describe('the fund-fit flag (docs/08 section 8, decision 0033)', () => {
  it('flags a measure whose score is at or below its configured floor, in the order answered', () => {
    expect(
      fundFitFlags(
        [
          measure('fund_relationship', '0.0000000000'),
          measure('sector_room', '10'),
          measure('size_fit', '0'),
        ],
        FLOORS,
        CO_INVEST,
      ),
    ).toEqual(['fund_relationship', 'sector_room', 'size_fit']);
  });

  it('raises nothing for a score above its floor', () => {
    expect(
      fundFitFlags(
        [
          measure('fund_relationship', '60'),
          measure('sector_room', '10.0000000001'),
          measure('size_fit', '0.0000000001'),
        ],
        FLOORS,
        CO_INVEST,
      ),
    ).toEqual([]);
  });

  it('never flags a measure with no score: a missing input is not a finding', () => {
    expect(
      fundFitFlags([measure('size_fit', null), measure('sector_room', null)], FLOORS, CO_INVEST),
    ).toEqual([]);
  });

  it('never flags a measure configuration gives no floor', () => {
    expect(fundFitFlags([measure('sponsor_room', '0')], FLOORS, CO_INVEST)).toEqual([]);
    expect(fundFitFlags([measure('fund_relationship', '0')], {}, CO_INVEST)).toEqual([]);
  });

  it('does not read the fund relationship of a fund commitment deal: the deal is the commitment', () => {
    expect(
      fundFitFlags(
        [measure('fund_relationship', '0'), measure('size_fit', '0')],
        FLOORS,
        FUND_COMMITMENT_DEAL_TYPE,
      ),
    ).toEqual(['size_fit']);
  });

  it('applies to a deal in flight and to no settled one', () => {
    for (const stage of ['Sourced', 'Screening', 'Prescreen', 'Diligence', 'IC', 'Approved'])
      expect(fitFlagApplies(stage), stage).toBe(true);
    expect(fitFlagApplies('Closing')).toBe(true);
    expect(fitFlagApplies('Closed')).toBe(false);
    expect(fitFlagApplies('Passed')).toBe(false);
  });
});
