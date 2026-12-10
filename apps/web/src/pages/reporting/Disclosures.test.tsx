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
  STALE_DRAFT,
  STALE_REF,
  version,
  VID,
} from '../../test/fixtures-disclosures.js';
import {
  PERSON,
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

async function pick(scope: HTMLElement, combobox: string, option: string): Promise<void> {
  await userEvent.click(within(scope).getByRole('combobox', { name: combobox }));
  await userEvent.click(await screen.findByRole('option', { name: option }));
}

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
    // The page claims what the library holds: the wording reports print by code. The weekly
    // report's footnotes are still worded by config and code (decision 0031, Group E).
    expect(screen.getByText('The wording each report prints, by code and version')).toBeVisible();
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
    expect(old).toHaveTextContent('Reference wording that came with the library');
    expect(old).not.toHaveTextContent('Approved by');
    const draft = screen.getByTestId('disclosure-stale_valuation-v2');
    expect(within(draft).getByText('Draft')).toHaveClass('pb-badge-watch');
    expect(draft).toHaveTextContent('To be in effect from Jan 1, 2026 once approved');
    expect(draft).toHaveTextContent('Written by Avery Mbeki');
    expect(draft).toHaveTextContent('Waiting for an approver who did not write it');
    // A code whose last version ended names the first day a report that cites it is refused.
    expect(screen.getByTestId('disclosure-no_mark')).toHaveTextContent(
      'No version is in effect from Jul 1, 2025: a report for a day from then is refused until an approver approves one.',
    );
    expect(screen.getByTestId('disclosure-classification')).not.toHaveTextContent(
      'No version is in effect',
    );
    // What the page will hold besides the library, in a plain sentence, and no badge: the
    // approved statistics alone. The distribution log is a card of a Released package, and the
    // consent workflow is held out of the prototype (decision 0013), so neither is promised here.
    expect(
      within(screen.getByTestId('disclosures-to-come'))
        .getAllByRole('listitem')
        .map((li) => li.textContent),
    ).toEqual([
      'The register of approved statistics: each value with its as-of date, source, approver and expiry.',
    ]);
    expect(screen.queryByText('Not built yet')).toBeNull();
    expect(screen.getByRole('navigation', { name: 'Reporting' })).toBeVisible();
    // A reader who is neither investor relations nor an approver is offered nothing to do.
    expect(screen.queryByRole('button', { name: 'Write a new version' })).toBeNull();
    expect(actionNames()).toEqual([]);
  });

  it('names a code in words alone and draws a fill-in field as its words, not as it is typed', async () => {
    open(as(['viewer']));
    const card = await screen.findByTestId('disclosure-stale_valuation', {}, TIMEOUT);
    expect(within(card).getByRole('heading', { name: 'Stale valuation' })).toBeVisible();
    expect(card).not.toHaveTextContent('stale_valuation');
    expect(card).not.toHaveTextContent('{markDate}');
    const ref = within(card).getByTestId('disclosure-stale_valuation-v1');
    expect(within(ref).getByText('mark date')).toHaveClass('pb-disclosure-field');
    expect(ref).toHaveTextContent(
      'Carried at the mark of mark date, rolled forward for cash flows since.',
    );
    expect(ref).toHaveTextContent('A report fills in the mark date when it prints this wording.');
    // A wording with no field says nothing about one.
    expect(screen.getByTestId('disclosure-classification-v2')).not.toHaveTextContent(
      'A report fills in',
    );
  });

  it('offers each action only to who may take it', async () => {
    // Investor relations write a version and neither approve nor retire one.
    open(as(['investor_relations']));
    expect(
      await screen.findByRole('button', { name: 'Write a new version' }, TIMEOUT),
    ).toBeVisible();
    await screen.findByTestId('disclosure-classification');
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
    // Holding both roles, the author of the Draft writes and retires but never approves it.
    open(as(['investor_relations', 'approver']));
    expect(
      await screen.findByRole('button', { name: 'Write a new version' }, TIMEOUT),
    ).toBeVisible();
    expect(actionNames()).toEqual([
      'Retire version 2 of Classification',
      'Retire version 1 of Stale valuation',
    ]);
  });

  it('writes a new version as a Draft, starting from the wording and the scope of the code latest version', async () => {
    const written = version({
      id: VID.written,
      code: 'stale_valuation',
      version: 3,
      text: 'Carried at the mark of {markDate}, rolled forward for the cash flows since then.',
      effectiveFrom: '2026-04-01',
      appliesTo: { reports: ['package'], bases: ['gross'], formats: ['xlsx', 'docx', 'pptx'] },
      state: 'Draft',
      origin: 'written',
      writtenBy: PERSON.ops,
    });
    open(as(['investor_relations']), {
      [LIBRARY]: (_url, method) =>
        method === 'POST' ? { status: 201, body: written } : ok(libraryFixture()),
    });
    await userEvent.click(
      await screen.findByRole('button', { name: 'Write a new version' }, TIMEOUT),
    );
    const form = screen.getByTestId('disclosure-write-form');
    // Nothing is sent until every field says what it needs.
    await userEvent.click(within(form).getByRole('button', { name: 'Save as a draft' }));
    for (const words of [
      'Choose a code.',
      'Give the first day as a date.',
      'Write the wording, at least 3 characters.',
    ])
      expect(within(form).getByText(words)).toBeVisible();
    await pick(form, 'Code', 'Stale valuation');
    const wording = within(form).getByRole('textbox', { name: /^Wording/ });
    expect(wording).toHaveValue(STALE_DRAFT);
    expect(within(form).getByText(/Keep \{markDate\} once/)).toBeVisible();
    expect(within(form).getByRole('checkbox', { name: 'Client packages' })).toBeChecked();
    expect(within(form).getByRole('checkbox', { name: 'Weekly report' })).not.toBeChecked();
    await userEvent.clear(wording);
    await userEvent.click(wording);
    await userEvent.paste(written.text);
    fireEvent.change(within(form).getByLabelText(/^In effect from/), {
      target: { value: '2026-04-01' },
    });
    await userEvent.click(within(form).getByRole('checkbox', { name: 'Net' }));
    for (const format of ['Excel', 'Word', 'PowerPoint'])
      await userEvent.click(within(form).getByRole('checkbox', { name: format }));
    await userEvent.click(within(form).getByRole('button', { name: 'Save as a draft' }));
    expect(within(form).getByText('Choose at least one format.')).toBeVisible();
    expect(sentCommands()).toEqual([]);
    for (const format of ['Excel', 'Word', 'PowerPoint'])
      await userEvent.click(within(form).getByRole('checkbox', { name: format }));
    await userEvent.click(within(form).getByRole('button', { name: 'Save as a draft' }));
    await waitFor(() =>
      expect(status()).toHaveTextContent(
        'Version 3 of Stale valuation was saved as a draft. An approver who did not write it approves it.',
      ),
    );
    expect(sentCommands()).toEqual([
      {
        url: LIBRARY,
        ifMatch: null,
        body: {
          code: 'stale_valuation',
          text: written.text,
          effectiveFrom: '2026-04-01',
          appliesTo: written.appliesTo,
        },
      },
    ]);
    expect(screen.queryByTestId('disclosure-write-form')).toBeNull();
  });

  it('shows a refused write in words, placeholders as they are typed', async () => {
    const detail =
      'The text of stale_valuation must hold {markDate} once each and no other placeholder, as its earlier versions do.';
    open(as(['investor_relations']), {
      [LIBRARY]: (_url, method) =>
        method === 'POST' ? refused(422, detail) : ok(libraryFixture()),
    });
    await userEvent.click(
      await screen.findByRole('button', { name: 'Write a new version' }, TIMEOUT),
    );
    const form = screen.getByTestId('disclosure-write-form');
    await pick(form, 'Code', 'Stale valuation');
    const wording = within(form).getByRole('textbox', { name: /^Wording/ });
    await userEvent.clear(wording);
    await userEvent.click(wording);
    await userEvent.paste('Carried at an earlier mark, rolled forward for cash flows since.');
    fireEvent.change(within(form).getByLabelText(/^In effect from/), {
      target: { value: '2026-04-01' },
    });
    await userEvent.click(within(form).getByRole('button', { name: 'Save as a draft' }));
    await waitFor(() =>
      expect(status()).toHaveTextContent(`Write a new version: Blocked by a rule. ${detail}`),
    );
    // The form stays open with what was typed, to be put right.
    expect(within(form).getByRole('textbox', { name: /^Wording/ })).toHaveValue(
      'Carried at an earlier mark, rolled forward for cash flows since.',
    );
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
    expect(dialog).toHaveTextContent(
      'A retirement cannot be undone, and its last day never changes.',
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
