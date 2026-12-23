import { describe, expect, it } from 'vitest';
import { matching, recordChoices } from './records.js';

const held = (vehicleName: string, id: string) => ({
  id,
  companyId: 'company',
  companyName: 'Trial Cedar Holdings',
  vehicleName,
  sponsorFundId: 'fund',
  sponsorFundName: 'Example Growth Partners III',
  sponsorName: 'Example Growth',
});

const choices = recordChoices({
  vehicles: [{ id: 'vehicle', name: 'Sample Beach Co-Invest I' }],
  sponsors: [{ id: 'sponsor', name: 'Example Growth' }],
  clients: [{ id: 'client', name: 'Client Alder' }],
  deals: [{ id: 'deal', name: 'Trial Cedar Holdings' }],
  commitments: [
    {
      sponsorFundId: 'fund',
      sponsorFundName: 'Example Growth Partners III',
      sponsorName: 'Example Growth',
    },
  ],
  investments: [held('Sample Beach Co-Invest I', 'one'), held('Sample Beach Fund II', 'two')],
});

describe('the records a task can be about', () => {
  it('are each there once, by name, with what tells two of one name apart', () => {
    expect(choices.map(({ name, what }) => `${name}: ${what}`)).toEqual([
      'Client Alder: Client',
      'Example Growth: Sponsor',
      'Example Growth Partners III: Fund of Example Growth',
      'Sample Beach Co-Invest I: Vehicle',
      'Trial Cedar Holdings: Company',
      'Trial Cedar Holdings: Deal',
      'Trial Cedar Holdings, Sample Beach Co-Invest I: Investment',
      'Trial Cedar Holdings, Sample Beach Fund II: Investment',
    ]);
  });

  it('are found by words in their name, however they are written', () => {
    expect(matching(choices, 'growth partners').map(({ entity }) => entity)).toEqual([
      'core.sponsor_fund',
    ]);
    expect(matching(choices, 'CO INVEST')).toHaveLength(2);
    expect(matching(choices, '')).toHaveLength(choices.length);
    expect(matching(choices, 'nothing of the kind')).toEqual([]);
  });

  it('leave out what a list does not carry an id of', () => {
    const position = held('Sample Beach Co-Invest I', 'one');
    expect(
      recordChoices({
        investments: [{ ...position, companyId: null, sponsorFundId: null }],
      }).map(({ what }) => what),
    ).toEqual(['Investment']);
  });
});
