import { describe, expect, it, vi } from 'vitest';
import type { SearchGroup } from '@pb/contracts';
import { hitGroups } from './search.js';

vi.mock('../app/env.js', () => ({ previewMode: false, privateMode: false }));

const ID = '0a5bd4a6-6f0a-4b2e-9a55-0c4c5a4a3d11';
const OTHER = '1b5bd4a6-6f0a-4b2e-9a55-0c4c5a4a3d12';
const OPS = ['operations'];
const one = (group: SearchGroup, roles: readonly string[] = OPS) => {
  const [shown] = hitGroups([group], 'trial', roles);
  if (shown === undefined) throw new Error('nothing shown');
  return shown;
};

describe('what the search says of a record it found', () => {
  it('names it, with what tells it from another, and leads to its page', () => {
    const investment = one({
      kind: 'investment',
      total: 1,
      items: [
        {
          id: ID,
          investmentNumber: 'INV-0007',
          companyName: 'Trial Cedar Holdings',
          vehicleName: 'Sample Beach Co-Invest I',
          isActive: false,
        },
      ],
    });
    expect(investment.heading).toBe('investment');
    expect(investment.hits).toEqual([
      {
        id: ID,
        name: 'Trial Cedar Holdings',
        detail: 'INV-0007, Sample Beach Co-Invest I, realized',
        place: { to: '/portfolio/$id', params: { id: ID } },
      },
    ]);
    expect(investment.all).toBeNull();
  });

  it('says where a document was found, never what it says', () => {
    const { hits } = one({
      kind: 'document',
      total: 3,
      items: [
        { id: ID, title: 'Q2 letter', fileName: 'letter.pdf', foundIn: 'text', page: 2 },
        { id: OTHER, title: 'trial.pdf', fileName: 'trial.pdf', foundIn: 'name', page: null },
        { id: ID, title: 'Old notice', fileName: 'old.pdf', foundIn: 'text', page: null },
      ],
    });
    expect(hits.map(({ detail }) => detail)).toEqual([
      'letter.pdf, In its text, page 2',
      '',
      'old.pdf, In its text',
    ]);
  });

  it('leads to the page that shows a record without one of its own', () => {
    const company = (positions: number, investmentId: string | null): SearchGroup => ({
      kind: 'company',
      total: 1,
      items: [{ id: ID, name: 'Trial Cedar Holdings', positions, investmentId }],
    });
    expect(one(company(1, OTHER)).hits[0]?.place).toEqual({
      to: '/portfolio/$id',
      params: { id: OTHER },
    });
    expect(one(company(2, null)).hits[0]?.place).toEqual({
      to: '/portfolio',
      search: { q: 'Trial Cedar Holdings', status: 'all' },
    });
    const record = {
      to: '/data/records/$kind',
      params: { kind: 'company' },
      search: { q: 'Trial Cedar Holdings' },
    };
    expect(one(company(0, null)).hits[0]?.place).toEqual(record);
    // A role that reads no records is told of the company, and led nowhere.
    expect(one(company(0, null), ['viewer']).hits[0]?.place).toBeNull();
    const fund = one({
      kind: 'fund',
      total: 1,
      items: [{ id: ID, name: 'Trial Fund II', sponsorId: OTHER, sponsorName: 'Trial Partners' }],
    });
    expect(fund.hits[0]?.place).toEqual({ to: '/sponsors/$id', params: { id: OTHER } });
  });

  it('leads to the list of all of them when there are more than it shows', () => {
    const contacts: SearchGroup = {
      kind: 'contact',
      total: 23,
      items: [
        {
          id: ID,
          fullName: 'Alex Example',
          title: null,
          sponsorId: OTHER,
          sponsorName: 'Trial LP',
        },
      ],
    };
    expect(one(contacts).all).toEqual({
      words: 'All 23 contacts',
      place: { to: '/data/records/$kind', params: { kind: 'contact' }, search: { q: 'trial' } },
    });
    // Who reads no records has no such list, and the count is still said over the results.
    expect(one(contacts, ['viewer'])).toMatchObject({ total: 23, all: null });
    expect(
      one({
        kind: 'investment',
        total: 9,
        items: [
          {
            id: ID,
            investmentNumber: 'INV-0007',
            companyName: 'Trial Cedar Holdings',
            vehicleName: 'Sample Beach Co-Invest I',
            isActive: true,
          },
        ],
      }).all?.place,
    ).toEqual({ to: '/portfolio', search: { q: 'trial', status: 'all' } });
  });

  it('leaves out a kind with nothing found', () => {
    expect(hitGroups([{ kind: 'vehicle', total: 0, items: [] }], 'trial', OPS)).toEqual([]);
  });
});
