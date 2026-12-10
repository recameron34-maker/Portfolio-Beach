import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { rowVersionEtag } from '@pb/contracts';
import type { Principal } from '@pb/contracts';
import type { MockResponse, MockRoutes } from '../../test/api-mock.js';
import { mockApi, ok } from '../../test/api-mock.js';
import {
  CLASS_NOW,
  CLASS_OLD,
  libraryFixture,
  STALE_REF,
  version,
  VID,
} from '../../test/fixtures-disclosures.js';
import {
  refusalFixture,
  rolePrincipal,
  sentRequests,
  USER_ID,
} from '../../test/fixtures-valuations.js';
import { renderWithQuery } from '../../test/render.js';
import { DisclosuresPage } from './Disclosures.js';

vi.mock('@tanstack/react-router', async () =>
  (await import('../../test/router-mock.js')).routerMock(),
);

const ME = '/api/v1/auth/me';
const LIBRARY = '/api/v1/disclosures';
const commandsOf = (id: string): string => `${LIBRARY}/${id}/commands`;
const TIMEOUT = { timeout: 20_000 };

/** A principal with these roles; the fixtures' principal is Avery Mbeki, who wrote the Draft. */
const as = (roles: Principal['roles'], userId: string = USER_ID.ops): Principal => ({
  ...rolePrincipal(roles),
  userId,
});

function open(me: Principal, extra: MockRoutes = {}): void {
  mockApi({ [ME]: ok(me), [LIBRARY]: ok(libraryFixture()), ...extra });
  renderWithQuery(<DisclosuresPage />);
}

const refused = (status: 403 | 409 | 422, detail: string): MockResponse => ({
  status,
  body: refusalFixture(status, detail),
});

/** The address of a request the page sent through the fetch spy. */
const urlOf = (input: RequestInfo | URL): string =>
  typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;

/** Each write the page sent, with the row version it named. */
const sentCommands = (): { url: string; body: unknown; ifMatch: string | null }[] =>
  vi
    .mocked(globalThis.fetch)
    .mock.calls.filter(([, init]) => init?.method === 'POST')
    .map(([input, init]) => ({
      url: new URL(urlOf(input), 'http://test.local').pathname,
      body: typeof init?.body === 'string' ? (JSON.parse(init.body) as unknown) : undefined,
      ifMatch: new Headers(init?.headers).get('if-match'),
    }));

const libraryReads = (): number =>
  sentRequests().filter(([url, method]) => url === LIBRARY && method === 'GET').length;

/** The page's one status region (jsdom may keep it out of the accessibility tree after a dialog). */
const status = (): HTMLElement => screen.getByTestId('disclosure-action-status');

const actionNames = (): (string | null)[] =>
  screen
    .queryAllByRole('button', { name: /^(Approve|Retire) version/ })
    .map((b) => b.getAttribute('aria-label'));

describe('the Disclosures tab', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('lists each code with its versions: state, dates and origin in words, who approved and when, each text in full', async () => {
    open(as(['viewer']));
    const card = await screen.findByTestId('disclosure-classification', {}, TIMEOUT);
    expect(within(card).getByRole('heading', { name: /^Classification/ })).toBeVisible();
    const now = within(card).getByTestId('disclosure-classification-v2');
    expect(within(now).getByText('Approved')).toHaveClass('pb-badge', 'pb-badge-good');
    expect(within(now).getByText(CLASS_NOW)).toBeVisible();
    for (const words of [
      'In effect from Jul 1, 2025, with no end date',
      'Written by Rowan Castellanos',
      'Approved by Morgan Lindqvist on Jul 2, 2025',
      'For client packages, gross and net, as Excel, Word and PowerPoint.',
    ])
      expect(now).toHaveTextContent(words);
    const old = within(card).getByTestId('disclosure-classification-v1');
    expect(within(old).getByText('Retired')).toHaveClass('pb-badge-neutral');
    expect(within(old).getByText(CLASS_OLD)).toBeVisible();
    expect(old).toHaveTextContent('In effect from Jan 1, 2000 to Jun 30, 2025');
    expect(old).toHaveTextContent('Reference wording');
    expect(old).not.toHaveTextContent('Approved by');
    const draft = screen.getByTestId('disclosure-stale_valuation-v2');
    expect(within(draft).getByText('Draft')).toHaveClass('pb-badge-watch');
    expect(draft).toHaveTextContent('To be in effect from Jan 1, 2026 once approved');
    expect(draft).toHaveTextContent('Written by Avery Mbeki');
    expect(draft).toHaveTextContent('Waiting for an approver who did not write it');
    // A code with no Approved version says what that means for a report that cites it.
    expect(screen.getByTestId('disclosure-no_mark')).toHaveTextContent(
      'No version of this code is approved, so a report that cites it is refused until an approver approves one.',
    );
    // What the page will hold besides the library, each in a plain sentence, and no badge.
    expect(
      within(screen.getByTestId('disclosures-to-come'))
        .getAllByRole('listitem')
        .map((li) => li.textContent),
    ).toEqual([
      'The register of approved statistics: each value with its as-of date, source, approver and expiry.',
      'A log of every report sent.',
      'Consents from affiliated parties, which block a closing until they are recorded.',
    ]);
    expect(screen.queryByText('Not built yet')).toBeNull();
    expect(screen.getByRole('navigation', { name: 'Reporting' })).toBeVisible();
    // A reader who is neither investor relations nor an approver is offered nothing to do.
    expect(screen.queryByRole('button', { name: 'Write a new version' })).toBeNull();
    expect(actionNames()).toEqual([]);
  });

  it('offers each action only to who may take it', async () => {
    // Investor relations neither approve nor retire a version.
    open(as(['investor_relations']));
    await screen.findByTestId('disclosure-classification', {}, TIMEOUT);
    expect(actionNames()).toEqual([]);
    cleanup();
    vi.restoreAllMocks();
    // An approver who did not write the Draft approves it and retires an Approved version.
    open(as(['approver'], USER_ID.approver));
    await screen.findByTestId('disclosure-classification', {}, TIMEOUT);
    await waitFor(() =>
      expect(actionNames()).toEqual([
        'Retire version 2 of Classification',
        'Approve version 2 of Stale valuation',
        'Retire version 1 of Stale valuation',
      ]),
    );
    expect(screen.queryByRole('button', { name: 'Write a new version' })).toBeNull();
    cleanup();
    vi.restoreAllMocks();
    // Holding both roles, the author of the Draft retires but never approves it.
    open(as(['investor_relations', 'approver']));
    await screen.findByTestId('disclosure-classification', {}, TIMEOUT);
    expect(actionNames()).toEqual([
      'Retire version 2 of Classification',
      'Retire version 1 of Stale valuation',
    ]);
  });

  it('approves a Draft with the row version it was shown, and shows a refusal in words', async () => {
    open(as(['approver'], USER_ID.approver), {
      [commandsOf(VID.staleDraft)]: refused(
        422,
        'disclosure: version 1 of this code is in effect on a day of this version, and two Approved versions of a code are never in effect on one day: retire it with an end before this version starts',
      ),
    });
    await userEvent.click(
      await screen.findByRole('button', { name: 'Approve version 2 of Stale valuation' }, TIMEOUT),
    );
    await waitFor(() =>
      expect(status()).toHaveTextContent(
        'Approve: Blocked by a rule. Version 1 of this code is in effect on a day of this version, and two Approved versions of a code are never in effect on one day: retire it with an end before this version starts',
      ),
    );
    expect(sentCommands()).toEqual([
      {
        url: commandsOf(VID.staleDraft),
        body: { command: 'approve' },
        ifMatch: rowVersionEtag(1),
      },
    ]);
  });

  it('retires a version with its last day, the day before a Draft of its code starts unless changed', async () => {
    const retired = version({
      id: VID.staleRef,
      code: 'stale_valuation',
      version: 1,
      text: STALE_REF,
      state: 'Retired',
      effectiveTo: '2025-12-31',
      rowVersion: 4,
    });
    open(as(['approver'], USER_ID.approver), {
      [commandsOf(VID.staleRef)]: ok(retired),
    });
    await userEvent.click(
      await screen.findByRole('button', { name: 'Retire version 1 of Stale valuation' }, TIMEOUT),
    );
    const dialog = await screen.findByRole('dialog', {
      name: 'Retire version 1 of Stale valuation',
    });
    const last = within(dialog).getByLabelText(/^Last day in effect/);
    expect(last).toHaveValue('2025-12-31');
    expect(dialog).toHaveTextContent(
      'Version 2 is written to start on Jan 1, 2026: this end lets it be approved.',
    );
    fireEvent.change(last, { target: { value: '1999-12-31' } });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Retire version' }));
    expect(
      within(dialog).getByText('Give a day on or after Jan 1, 2000, its first day.'),
    ).toBeVisible();
    expect(sentCommands()).toEqual([]);
    fireEvent.change(last, { target: { value: '2025-12-31' } });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Retire version' }));
    await waitFor(() =>
      expect(status()).toHaveTextContent(
        'Version 1 of Stale valuation was retired: its last day in effect is Dec 31, 2025.',
      ),
    );
    expect(sentCommands()).toEqual([
      {
        url: commandsOf(VID.staleRef),
        body: { command: 'retire', effectiveTo: '2025-12-31' },
        ifMatch: rowVersionEtag(3),
      },
    ]);
  });

  it('says when somebody moved a version first and reads the library again', async () => {
    open(as(['approver'], USER_ID.approver), {
      [commandsOf(VID.staleDraft)]: {
        status: 412,
        body: {
          type: 'https://portfolio-beach.example/problems/precondition-failed',
          title: 'Precondition failed',
          status: 412,
          detail: 'The record changed since it was read',
          request_id: 'test',
        },
      },
    });
    await userEvent.click(
      await screen.findByRole('button', { name: 'Approve version 2 of Stale valuation' }, TIMEOUT),
    );
    await waitFor(() =>
      expect(status()).toHaveTextContent(
        'Approve: Someone changed this version first, so nothing was done. The page now shows it as it stands.',
      ),
    );
    await waitFor(() => expect(libraryReads()).toBe(2));
  });

  it('says so when the library cannot load', async () => {
    open(as(['viewer']), {
      [LIBRARY]: {
        status: 500,
        body: {
          type: 'https://portfolio-beach.example/problems/internal',
          title: 'Internal error',
          status: 500,
          detail: 'The database is not reachable',
          request_id: 'test',
        },
      },
    });
    expect(
      await screen.findByText('The disclosure library could not load', {}, TIMEOUT),
    ).toBeVisible();
    expect(screen.getByTestId('disclosures-to-come')).toBeVisible();
  });
});
