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

  it('says what a note is about and never what it says, and leads to the page that shows it', () => {
    const withThem = { sponsorId: OTHER, sponsorName: 'Trial Partners' };
    const notes = one({
      kind: 'note',
      total: 23,
      items: [
        {
          id: ID,
          type: 'call',
          occurredOn: '2026-05-12',
          writtenBy: 'Alex Example',
          ...withThem,
          about: { kind: 'position', id: OTHER, name: 'Trial Cedar Holdings (INV-0007)' },
        },
        {
          id: OTHER,
          type: 'note',
          occurredOn: '2026-05-11',
          writtenBy: 'Alex Example',
          ...withThem,
          about: null,
        },
      ],
    });
    expect(notes.heading).toBe('calls, meetings and notes');
    expect(notes.hits).toEqual([
      {
        id: ID,
        name: 'Trial Cedar Holdings (INV-0007)',
        detail: 'Call of May 12, 2026, Alex Example',
        place: { to: '/portfolio/$id/activity', params: { id: OTHER } },
      },
      {
        id: OTHER,
        name: 'Trial Partners',
        detail: 'Note of May 11, 2026, Alex Example',
        place: { to: '/sponsors/$id', params: { id: OTHER } },
      },
    ]);
    // There is no list of every note, so how many there are is said and leads nowhere.
    expect(notes).toMatchObject({ total: 23, all: null });
  });

  it('names a next step with whose it is, and by when or how it ended', () => {
    const step = (state: 'open' | 'cancelled'): SearchGroup => ({
      kind: 'step',
      total: 1,
      items: [
        {
          id: ID,
          title: 'Ask for the letter',
          state,
          dueDate: '2026-05-20',
          owner: 'Alex Example',
          sponsorId: OTHER,
          sponsorName: 'Trial Partners',
          about: { kind: 'deal', id: OTHER, name: 'Project Trial' },
        },
      ],
    });
    expect(one(step('open')).hits).toEqual([
      {
        id: ID,
        name: 'Ask for the letter',
        detail: 'Project Trial, Alex Example, due May 20, 2026',
        place: { to: '/pipeline/$id', params: { id: OTHER } },
      },
    ]);
    expect(one(step('cancelled')).hits[0]?.detail).toBe('Project Trial, Alex Example, Cancelled');
  });

  it('names a task with what it is about, whose it is and its day, and leads to where it stands', () => {
    type Task = Extract<SearchGroup, { kind: 'task' }>['items'][number];
    const task = (over: Partial<Task>): SearchGroup => ({
      kind: 'task',
      total: 9,
      items: [
        {
          id: ID,
          title: 'Ask for the letter',
          state: 'open',
          dueDate: null,
          owner: null,
          about: null,
          ...over,
        },
      ],
    });
    const said = (over: Partial<Task>) => {
      const [hit] = one(task(over)).hits;
      return [hit?.detail, hit?.place];
    };
    const inMyWork = { to: '/work', search: { who: 'everyone', kind: 'task' } };
    expect(said({})).toEqual(['', inMyWork]);
    const about = {
      entity: 'core.investment',
      id: OTHER,
      name: 'Trial Cedar Holdings, Sample Beach Co-Invest I',
      under: null,
    } as const;
    const due = { owner: 'Alex Example', dueDate: '2026-05-20' };
    expect(said({ ...due, about })).toEqual([
      'Trial Cedar Holdings, Sample Beach Co-Invest I, Alex Example, due May 20, 2026',
      { to: `/portfolio/${OTHER}/tasks` },
    ]);
    // A task that is done has no day to keep any more.
    expect(said({ ...due, state: 'done' })[0]).toBe('Alex Example, Done');
    const client = { ...about, entity: 'core.client', name: 'Trial Client' } as const;
    expect(said({ about: client })).toEqual([
      'Trial Client',
      { to: `/reporting/clients/${OTHER}` },
    ]);
    // The page of a document shows no task about it.
    const document = { ...about, entity: 'doc.document', name: 'Q2 letter' } as const;
    expect(said({ about: document })).toEqual(['Q2 letter', inMyWork]);
    expect(one(task({}))).toMatchObject({ heading: 'tasks', total: 9, all: null });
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
