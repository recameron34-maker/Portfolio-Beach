import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { BookValues, DoubleKind, DoublePair, DoubleRequest } from '@pb/contracts';
import { setCredential } from '../../app/session.js';
import { mockBookApi } from '../../test/book-api.js';
import type { BookApi } from '../../test/book-api.js';
import { sentPosts } from '../../test/fixtures-valuations.js';
import { renderWithQuery } from '../../test/render.js';
import { MISSING } from '../../lib/format.js';
import { DoublePairPage } from './DoublePair.js';

/* Two records side by side: what joining them would do, who decides, and how it is undone (decision 0041 D39). */

const at = vi.hoisted((): { params: Record<string, string> } => ({ params: {} }));
vi.mock('@tanstack/react-router', async () => ({
  ...(await import('../../test/router-mock.js')).routerMock(),
  useParams: () => at.params,
}));

let api: BookApi;
type Roles = Parameters<BookApi['signIn']>[0];
beforeEach(() => {
  setCredential('ops.one');
  api = mockBookApi();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  window.sessionStorage.clear();
});

const SPONSOR = 'Example Growth Partners';
const AGAIN = 'Example Growth Partners LLC';
const idOf = (kind: DoubleKind, field: string, name: string): string => {
  const found = api.records(kind).find(({ values }) => values[field] === name);
  if (found === undefined) throw new Error(`no ${kind} named ${name}`);
  return found.id;
};
const add = (kind: DoubleKind, values: BookValues): void => {
  api.signIn(['operations']);
  api.add(kind, values);
};
const pathOf = (kind: DoubleKind, stays: string, leaves: string): string =>
  `/api/v1/book/doubles/${kind}/${stays}/${leaves}`;
function done(method: string, path: string, body?: object): DoublePair {
  const answer = api.answer(method, path, body);
  if (answer === null || answer.status >= 300)
    throw new Error(`${method} ${path}: ${JSON.stringify(answer)}`);
  return answer.body as DoublePair;
}
/** The two sponsors there are of one name, the one with more on record first. */
const twoSponsors = (values: BookValues = {}): [string, string] => {
  add('sponsor', { sponsor: AGAIN, ...values });
  return [idOf('sponsor', 'sponsor', SPONSOR), idOf('sponsor', 'sponsor', AGAIN)];
};
const ask = (kind: DoubleKind, [stays, leaves]: readonly [string, string]): void => {
  api.signIn(['operations']);
  const path = pathOf(kind, stays, leaves);
  done('POST', `${path}/commands`, {
    command: 'ask',
    reason: 'Typed twice',
    digest: done('GET', path).digest,
  });
};
async function open(
  kind: string,
  [stays, leaves]: readonly [string, string],
  as: Roles = ['operations'],
): Promise<void> {
  api.signIn(as);
  at.params = { kind, stays, leaves };
  renderWithQuery(<DoublePairPage />);
  await screen.findByRole('heading', { level: 1 });
}
const press = (name: string): Promise<void> =>
  userEvent.click(screen.getByRole('button', { name }));
async function pressFor(name: string, reason: string): Promise<void> {
  await press(name);
  const dialog = await screen.findByRole('dialog');
  await userEvent.type(within(dialog).getByRole('textbox'), reason);
  await userEvent.click(within(dialog).getByRole('button', { name }));
}
/** The lines of the table, the cells of each beside each other. */
const table = (): string[] =>
  within(screen.getByRole('table'))
    .getAllByRole('row')
    .map((row) =>
      [...row.querySelectorAll('th, td')].map((cell) => cell.textContent ?? '').join(' | '),
    );
const listed = (name: string): string[] =>
  within(screen.getByRole('list', { name }))
    .getAllByRole('listitem')
    .map((item) => item.textContent ?? '');
const sent = (): unknown[] =>
  sentPosts()
    .filter(([path]) => path.endsWith('/commands'))
    .map(([, body]) => body);
/** What the API says of the two the next time it is asked, with something else in it. */
const saysNext = (path: string, more: Partial<DoublePair>): void => {
  const body = { ...done('GET', path), ...more };
  api.once(new RegExp(`${path}$`), () => ({ status: 200, body }));
};

describe('Two records that may be one', () => {
  it('shows both side by side, with what names each, and asks for them to be joined', async () => {
    const ids = twoSponsors({ tier: 'sponsor_tier.watch', geography: 'geography.europe' });
    await open('sponsor', ids);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Are these one sponsor?');
    const lines = table();
    expect(lines[0]).toBe(
      ` | ${SPONSOR}Stays | ${AGAIN}Closes, and its name stays as another name`,
    );
    // What only the one that closes says goes over to the other one.
    expect(lines).toContain(`Tier | ${MISSING} | WatchGoes over to the one that stays`);
    expect(lines.at(-1)).toMatch(/^On record with it \| .*1 sponsor fund: .* \| Nothing$/);
    expect(listed('If they are joined')).toEqual([
      `What names ${AGAIN} names ${SPONSOR} from then on.`,
      `${AGAIN} stays as another name of ${SPONSOR}: a file or a paper with it finds the one that stays.`,
    ]);
    await pressFor('Ask to join them', 'The same sponsor, typed twice');
    expect(
      await screen.findByText(
        'You asked to join them. The book stays as it is until somebody else decides.',
      ),
    ).toBeInTheDocument();
    // Not on the button that would withdraw it, which stands where the one that asked did.
    await waitFor(() => expect(screen.getByTestId('pair-status')).toHaveFocus());
    expect(sent()).toEqual([
      {
        command: 'ask',
        reason: 'The same sponsor, typed twice',
        takes: [],
        digest: expect.any(String) as string,
      },
    ]);
    expect(screen.getByTestId('pair-asked')).toHaveTextContent(
      'You asked on Dec 21, 2026 to join the two: "The same sponsor, typed twice"',
    );
    expect(screen.getByTestId('pair-own')).toHaveTextContent(
      'Somebody else decides on what you asked for. It waits here for them.',
    );
    expect(screen.queryByRole('button', { name: /^Approve/ })).toBeNull();
    // The way it was asked is the way it is decided: the two cannot change places now.
    expect(screen.queryByRole('link', { name: /^Keep/ })).toBeNull();
    expect(api.records('sponsor').map(({ values }) => values.sponsor)).toContain(AGAIN);
  });

  it('asks which of the two is right where they differ, and sends what was chosen', async () => {
    add('company', {
      company: 'Trial Cedar Holdings, Inc.',
      sector: 'sector.industrials',
      headOfficeCity: 'Oslo',
    });
    add('company', {
      company: 'Trial Cedar Hldgs',
      sector: 'sector.software',
      headOfficeCity: 'Oslo',
      description:
        'A made-up maker of cedar goods, of which the longer text says more than fits a button.',
    });
    const ids: [string, string] = [
      idOf('company', 'company', 'Trial Cedar Holdings, Inc.'),
      idOf('company', 'company', 'Trial Cedar Hldgs'),
    ];
    await open('company', ids);
    const sector = screen.getByRole('group', { name: 'Sector' });
    const [own, other] = within(sector).getAllByRole('button');
    expect(own).toHaveAttribute('aria-pressed', 'true');
    expect(screen.queryByRole('group', { name: 'Head office city' })).toBeNull();
    await userEvent.click(other ?? sector);
    expect(other).toHaveAttribute('aria-pressed', 'true');
    await pressFor('Ask to join them', 'One company');
    await waitFor(() => expect(sent()).toHaveLength(1));
    expect(sent()[0]).toMatchObject({ command: 'ask', takes: ['sector'] });
    // Whoever decides reads what was chosen, and does not choose again.
    cleanup();
    await open('company', ids, ['approver']);
    expect(listed('What it says where the two differ')).toEqual(['Sector: Software']);
    expect(screen.queryByRole('group')).toBeNull();
    await press('Approve: join them');
    expect(
      await screen.findByText(
        'Trial Cedar Hldgs is Trial Cedar Holdings, Inc. now: a file or a paper with either name finds it.',
      ),
    ).toBeVisible();
    const joined = api.records('company').find(({ id }) => id === ids[0]);
    expect(joined?.values).toMatchObject({ sector: 'sector.software' });
  });

  it('is approved by somebody else, moves what named the other one, and can be undone', async () => {
    const [stays, leaves] = twoSponsors();
    add('fund', { fund: 'Sample Growth Fund IX', sponsor: AGAIN });
    ask('sponsor', [stays, leaves]);
    await open('sponsor', [stays, leaves], ['approver']);
    expect(screen.getByTestId('pair-asked')).toHaveTextContent(
      'Operations One asked on Dec 21, 2026 to join the two: "Typed twice"',
    );
    await press('Approve: join them');
    expect(await screen.findByRole('heading', { level: 1 })).toHaveTextContent(
      'Two sponsors that were joined',
    );
    // Its button went with it, so what it did has the focus.
    await waitFor(() => expect(screen.getByTestId('pair-status')).toHaveFocus());
    expect(sent()).toEqual([{ command: 'approve', digest: expect.any(String) as string }]);
    const fundOf = (): string | null | undefined =>
      api.records('fund').find(({ values }) => values.fund === 'Sample Growth Fund IX')?.values
        .sponsor;
    expect(fundOf()).toBe(SPONSOR);
    expect(table()[0]).toBe(` | ${SPONSOR}Stands for both | ${AGAIN}Closed`);
    expect(listed('What was decided before')).toEqual([
      'Operations One asked on Dec 21, 2026 to join the two: "Typed twice"Joined on Dec 21, 2026, approved by Head One.',
    ]);
    // Two that were joined are not said to be two: that is asked for, and somebody decides.
    expect(screen.queryByRole('button', { name: 'They are two' })).toBeNull();
    await pressFor('Ask to make them two again', 'They are two after all');
    await screen.findByText(
      'You asked to make them two again. The book stays as it is until somebody else decides.',
    );
    cleanup();
    api.signIn(['operations', 'approver']);
    await open('sponsor', [stays, leaves], ['operations', 'approver']);
    await press('Approve: make them two again');
    expect(await screen.findByText(`${SPONSOR} and ${AGAIN} are two again.`)).toBeVisible();
    expect(fundOf()).toBe(AGAIN);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Are these one sponsor?');
  });

  it('keeps that they are two, and who said so', async () => {
    const ids = twoSponsors();
    await open('sponsor', ids);
    await press('They are two');
    expect(
      await screen.findByText(
        `${SPONSOR} and ${AGAIN} are two: that is kept, and they are not shown as a likely pair again.`,
      ),
    ).toBeVisible();
    expect(sent()).toEqual([{ command: 'apart' }]);
    expect(listed('What was decided before')).toEqual([
      'Said to be two on Dec 21, 2026 by Operations One: "They are two."',
    ]);
    // It is no lock: whoever finds that they are one after all asks for it.
    expect(screen.getByRole('button', { name: 'Ask to join them' })).toBeEnabled();
  });

  it('is done once, however quickly its button is pressed', async () => {
    await open('sponsor', twoSponsors());
    const two = screen.getByRole('button', { name: 'They are two' });
    act(() => {
      two.click();
      two.click();
    });
    expect(await screen.findByRole('list', { name: 'What was decided before' })).toBeVisible();
    expect(sent()).toEqual([{ command: 'apart' }]);
  });

  it('says that somebody was quicker, and not that nothing was done', async () => {
    const ids = twoSponsors();
    ask('sponsor', ids);
    await open('sponsor', ids, ['approver']);
    const path = pathOf('sponsor', ...ids);
    done('POST', `${path}/commands`, { command: 'approve', digest: done('GET', path).digest });
    await press('Approve: join them');
    expect(
      await screen.findByText('Somebody was a moment quicker. How it stands now is shown here.'),
    ).toBeVisible();
    expect(await screen.findByText('Two sponsors that were joined')).toBeVisible();
  });

  it('leads to the two the other way round', async () => {
    const [stays, leaves] = twoSponsors();
    await open('sponsor', [stays, leaves]);
    expect(screen.getByRole('link', { name: `Keep ${AGAIN} instead` })).toHaveAttribute(
      'href',
      `/data/doubles/sponsor/${leaves}/${stays}`,
    );
  });

  it('says why they cannot be joined, and offers no more than that they are two', async () => {
    const [stays, leaves] = twoSponsors();
    const stops = ['They do not stand behind the same wall.', 'Something else is in the way.'];
    saysNext(pathOf('sponsor', stays, leaves), { stops });
    await open('sponsor', [stays, leaves]);
    expect(screen.getByTestId('pair-stops')).toHaveTextContent(stops.join(' '));
    expect(screen.queryByRole('button', { name: /^Ask/ })).toBeNull();
    expect(screen.getByRole('button', { name: 'They are two' })).toBeEnabled();
  });

  it('names what both have, what is good to know, and that there is more than it may show', async () => {
    const [stays, leaves] = twoSponsors();
    const path = pathOf('sponsor', stays, leaves);
    const shown = done('GET', path);
    saysNext(path, {
      leaves: { ...shown.leaves, holdsUnseen: true },
      doubled: [{ called: 'expected document', count: 1, titles: ['Report for Sep 30, 2026'] }],
      notes: ['Some calls list both of them. Each of those keeps the one that stays.'],
    });
    await open('sponsor', [stays, leaves]);
    expect(table().at(-1)).toMatch(/Records you have no access to$/);
    expect(listed('Both have it, so it is kept once')).toEqual([
      '1 expected documentReport for Sep 30, 2026',
    ]);
    expect(listed('If they are joined').at(-1)).toBe(
      'Some calls list both of them. Each of those keeps the one that stays.',
    );
  });

  const asked = (path: string, more: Partial<DoubleRequest & { changed: boolean }>): void => {
    const { open: request } = done('GET', path);
    if (request === null) throw new Error('nothing was asked for');
    saysNext(path, { open: { ...request, ...more } });
  };

  it('is not approved for something else than what was asked for', async () => {
    const [stays, leaves] = twoSponsors();
    ask('sponsor', [stays, leaves]);
    api.signIn(['approver']);
    asked(pathOf('sponsor', stays, leaves), { changed: true });
    await open('sponsor', [stays, leaves], ['approver']);
    expect(screen.getByTestId('pair-changed')).toHaveTextContent(
      'What it would do has changed since it was asked for. Refuse it, and have it asked for again.',
    );
    expect(screen.queryByRole('button', { name: /^Approve/ })).toBeNull();
    await pressFor('Refuse', 'Ask again please');
    expect(
      await screen.findByText('The request was refused. The book stays as it is.'),
    ).toBeVisible();
    expect(sent()).toEqual([{ command: 'refuse', reason: 'Ask again please' }]);
  });

  it('is withdrawn by whoever asked, and waits for an approver before anybody else', async () => {
    const ids = twoSponsors();
    ask('sponsor', ids);
    await open('sponsor', ids, ['deal_team']);
    expect(screen.getByText('An approver decides on it. It waits here for them.')).toBeVisible();
    expect(screen.queryByRole('button', { name: /Approve|Refuse|They are two/ })).toBeNull();
    cleanup();
    await open('sponsor', ids);
    await press('Withdraw the request');
    expect(
      await screen.findByText('The request was withdrawn. The book stays as it is.'),
    ).toBeVisible();
  });

  it('is read by an auditor, who changes nothing', async () => {
    const ids = twoSponsors();
    await open('sponsor', ids, ['auditor']);
    expect(screen.getByRole('table')).toBeVisible();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('asks what stands when the answer was lost, and does not say that nothing was done', async () => {
    const ids = twoSponsors();
    ask('sponsor', ids);
    await open('sponsor', ids, ['approver']);
    api.lose(/\/commands$/);
    await press('Approve: join them');
    expect(
      await screen.findByText(/^Example Growth Partners LLC is Example Growth Partners now/),
    ).toBeVisible();
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('that were joined');
  });

  it('says what the portal said when it was not done', async () => {
    const ids = twoSponsors();
    ask('sponsor', ids);
    await open('sponsor', ids, ['approver']);
    api.once(/\/commands$/, () => ({
      status: 422,
      body: {
        type: 'about:blank',
        title: 'Not accepted',
        status: 422,
        detail: 'What it would do has changed since it was asked for.',
        request_id: 'test',
      },
    }));
    await press('Approve: join them');
    await waitFor(() =>
      expect(screen.getByTestId('pair-status')).toHaveTextContent(
        /Nothing was done\..*What it would do has changed since it was asked for\.|What it would do has changed since it was asked for\..*Nothing was done\./,
      ),
    );
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Are these one sponsor?');
  });

  it('tells two people of one name apart by their addresses', async () => {
    const person = (email: string, title: string): BookValues => ({
      fullName: 'Avery Sample',
      sponsor: SPONSOR,
      email,
      title,
    });
    add('contact', person('avery@growth.example', 'Partner'));
    add('contact', person('a.sample@growth.example', 'Managing partner'));
    const ids: [string, string] = [
      idOf('contact', 'email', 'avery@growth.example'),
      idOf('contact', 'email', 'a.sample@growth.example'),
    ];
    await open('contact', ids);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Are these one person?');
    expect(table()).toContain('Email | avery@growth.example | a.sample@growth.example');
    expect(listed('If they are joined')).toEqual([
      'What names the one that closes names the one that stays from then on.',
    ]);
    expect(screen.getByRole('link', { name: 'Keep the other one instead' })).toBeVisible();
  });

  it('says so when one of the two is not on record, or its kind is never joined', async () => {
    const [stays] = twoSponsors();
    api.signIn(['operations']);
    at.params = { kind: 'sponsor', stays, leaves: '00000000-0000-4000-8000-00000000dead' };
    renderWithQuery(<DoublePairPage />);
    expect(await screen.findByText(/Record not found|not on record|not found/i)).toBeVisible();
    cleanup();
    await open('vehicle', [stays, stays]);
    expect(screen.getByText('Records of this kind are never joined')).toBeVisible();
    expect(screen.getByRole('link', { name: 'See what may be entered twice' })).toHaveAttribute(
      'href',
      '/data/doubles',
    );
  });

  it('is not shown to who does not keep records', async () => {
    const ids = twoSponsors();
    await open('sponsor', ids, ['viewer']);
    expect(
      screen.getByText('Records are kept by operations, the deal team and approvers'),
    ).toBeVisible();
    expect(screen.queryByRole('table')).toBeNull();
  });
});
