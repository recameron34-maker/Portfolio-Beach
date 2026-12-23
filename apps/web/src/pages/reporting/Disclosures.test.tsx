import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { rowVersionEtag } from '@pb/contracts';
import type { DisclosureLibrary, DisclosureVersion, Principal } from '@pb/contracts';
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
import { PROPOSED, registerFixture, SID, statistic } from '../../test/fixtures-statistics.js';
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

/** The fixtures' library with version 1 of Stale valuation changed: retired, so its Draft can be approved. */
const libraryWith = (staleRef: Partial<DisclosureVersion>): DisclosureLibrary => ({
  codes: libraryFixture().codes.map((c) => ({
    ...c,
    versions: c.versions.map((v) => (v.id === VID.staleRef ? { ...v, ...staleRef } : v)),
  })),
});
/** Version 1 retired the day before the Draft of its code starts: nothing is in the Draft's way. */
const CLEARED: Partial<DisclosureVersion> = {
  state: 'Retired',
  effectiveTo: '2025-12-31',
  rowVersion: 4,
};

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
    expect(screen.getByText('The wording reports print by code, with its versions')).toBeVisible();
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
    // Nothing is promised as still to come: the approved statistics are the tab's second section
    // (for their readers alone), the distribution log is a card of a Released package, and the
    // consent workflow is held out of the prototype (decision 0013).
    expect(screen.queryByTestId('disclosures-to-come')).toBeNull();
    expect(screen.queryByText('Still to come')).toBeNull();
    expect(screen.queryByText('Not built yet')).toBeNull();
    expect(screen.getByRole('navigation', { name: 'Reporting' })).toBeVisible();
    // A reader who is neither investor relations nor an approver is offered nothing to do.
    expect(screen.queryByRole('button', { name: 'Write a new version' })).toBeNull();
    expect(actionNames()).toEqual([]);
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
    expect(
      within(form).getByText('Keep the field {markDate} exactly once: a report fills it in.'),
    ).toBeVisible();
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

  it('checks the wording for its field before anything is sent, and says the sentence the API would refuse it with', async () => {
    open(as(['investor_relations']), {
      [LIBRARY]: (_url, method) =>
        method === 'POST' ? refused(422, 'never asked') : ok(libraryFixture()),
    });
    await userEvent.click(
      await screen.findByRole('button', { name: 'Write a new version' }, TIMEOUT),
    );
    const form = screen.getByTestId('disclosure-write-form');
    await pick(form, 'Code', 'Stale valuation');
    // The hint names the field the wording keeps, in the words of the refusal.
    expect(
      within(form).getByText('Keep the field {markDate} exactly once: a report fills it in.'),
    ).toBeVisible();
    const wording = within(form).getByRole('textbox', { name: /^Wording/ });
    await userEvent.clear(wording);
    await userEvent.click(wording);
    await userEvent.paste('Carried at an earlier mark, rolled forward for cash flows since.');
    fireEvent.change(within(form).getByLabelText(/^In effect from/), {
      target: { value: '2026-04-01' },
    });
    await userEvent.click(within(form).getByRole('button', { name: 'Save as a draft' }));
    expect(
      within(form).getByText(
        'The wording of Stale valuation must hold the field {markDate} exactly once and no other field, as its earlier versions do. A report fills the field in.',
      ),
    ).toBeVisible();
    // The field twice is refused the same way; nothing was sent either time.
    await userEvent.clear(wording);
    await userEvent.click(wording);
    await userEvent.paste('Carried at the mark of {markDate}, as of {markDate}.');
    await userEvent.click(within(form).getByRole('button', { name: 'Save as a draft' }));
    expect(
      within(form).getByText(/^The wording of Stale valuation must hold the field \{markDate\}/),
    ).toBeVisible();
    expect(sentCommands()).toEqual([]);
    expect(status()).not.toHaveTextContent('Write a new version');
  });

  it('shows a refused write in words and keeps what was typed', async () => {
    // What the form cannot tell beforehand: somebody wrote a version of the code meanwhile.
    const detail =
      'Another version of this code was written or moved at the same time: read the library again.';
    open(as(['investor_relations']), {
      [LIBRARY]: (_url, method) =>
        method === 'POST' ? refused(409, detail) : ok(libraryFixture()),
    });
    await userEvent.click(
      await screen.findByRole('button', { name: 'Write a new version' }, TIMEOUT),
    );
    const form = screen.getByTestId('disclosure-write-form');
    await pick(form, 'Code', 'Stale valuation');
    const wording = within(form).getByRole('textbox', { name: /^Wording/ });
    await userEvent.clear(wording);
    await userEvent.click(wording);
    await userEvent.paste('Carried at the earlier mark of {markDate}, rolled forward since.');
    fireEvent.change(within(form).getByLabelText(/^In effect from/), {
      target: { value: '2026-04-01' },
    });
    await userEvent.click(within(form).getByRole('button', { name: 'Save as a draft' }));
    await waitFor(() =>
      expect(status()).toHaveTextContent(
        `Write a new version: Not allowed from the current state. ${detail}`,
      ),
    );
    // The form stays open with what was typed, to be put right.
    expect(within(form).getByRole('textbox', { name: /^Wording/ })).toHaveValue(
      'Carried at the earlier mark of {markDate}, rolled forward since.',
    );
  });

  it('does not offer an approval the library on the page decides against: Approve is disabled and says why under it', async () => {
    // Version 1 has no last day, so the Draft that starts on Jan 1, 2026 would share its days.
    open(as(['approver'], USER_ID.approver));
    const approve = await screen.findByRole(
      'button',
      { name: 'Approve version 2 of Stale valuation' },
      TIMEOUT,
    );
    const sentence =
      'Version 1 of this code has no last day, so it is in effect on Jan 1, 2026, the first day of this version, and a code has one version in effect on any day. An approver can retire version 1 with a last day before Jan 1, 2026. This version can be approved after that.';
    expect(approve).toBeDisabled();
    expect(approve).toHaveAttribute('title', sentence);
    expect(approve).toHaveAccessibleDescription(sentence);
    const held = screen.getByTestId('disclosure-stale_valuation-v2-held');
    expect(held).toHaveTextContent(sentence);
    expect(held).toBeVisible();
    await userEvent.click(approve);
    expect(sentCommands()).toEqual([]);
    // What the sentence says to do next is offered: the version in the way can be retired.
    expect(
      screen.getByRole('button', { name: 'Retire version 1 of Stale valuation' }),
    ).toBeEnabled();
    cleanup();
    vi.restoreAllMocks();
    // A retired version still in effect on the Draft's first day: its last day never changes.
    mockApi({
      [ME]: ok(as(['approver'], USER_ID.approver)),
      [LIBRARY]: ok(libraryWith({ state: 'Retired', effectiveTo: '2026-01-01', rowVersion: 4 })),
    });
    renderWithQuery(<DisclosuresPage />);
    const stuck = await screen.findByRole(
      'button',
      { name: 'Approve version 2 of Stale valuation' },
      TIMEOUT,
    );
    expect(stuck).toBeDisabled();
    expect(stuck).toHaveAccessibleDescription(
      'Version 1 of this code is in effect to Jan 1, 2026, on or after the first day of this version (Jan 1, 2026), and a code has one version in effect on any day. The last day of a retired version never changes, so this version cannot be approved. Investor relations can write a new version that starts after Jan 1, 2026.',
    );
    // Whoever may not approve reads no reason: nothing is offered to them.
    cleanup();
    vi.restoreAllMocks();
    open(as(['investor_relations']));
    await screen.findByTestId('disclosure-stale_valuation', {}, TIMEOUT);
    expect(screen.queryByTestId('disclosure-stale_valuation-v2-held')).toBeNull();
  });

  it('approves a Draft with the row version it was shown once no version is in its way, and shows a refusal in words', async () => {
    // What the page cannot tell: a version approved since the library was read.
    const detail =
      'Version 3 of this code is in effect from Feb 1, 2026, on or after the first day of this version (Jan 1, 2026), and a code has one version in effect on any day. No last day of version 3 makes room for this version, so it cannot be approved. Investor relations can write a new version that starts after Feb 1, 2026.';
    mockApi({
      [ME]: ok(as(['approver'], USER_ID.approver)),
      [LIBRARY]: ok(libraryWith(CLEARED)),
      [commandsOf(VID.staleDraft)]: refused(422, `disclosure: ${detail}`),
    });
    renderWithQuery(<DisclosuresPage />);
    const approve = await screen.findByRole(
      'button',
      { name: 'Approve version 2 of Stale valuation' },
      TIMEOUT,
    );
    expect(approve).toBeEnabled();
    expect(approve).not.toHaveAttribute('title');
    expect(screen.queryByTestId('disclosure-stale_valuation-v2-held')).toBeNull();
    await userEvent.click(approve);
    await waitFor(() =>
      expect(status()).toHaveTextContent(`Approve: Blocked by a rule. ${detail}`),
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
    // It begins with a date, so it opens on its title (title-focus.ts).
    expect(
      within(dialog).getByRole('heading', { name: 'Retire version 1 of Stale valuation' }),
    ).toHaveFocus();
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
    mockApi({
      [ME]: ok(as(['approver'], USER_ID.approver)),
      [LIBRARY]: ok(libraryWith(CLEARED)),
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
    renderWithQuery(<DisclosuresPage />);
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
  });
});

/* ---- The approved statistics (docs/04 M19, docs/18 section 21, decision 0031 S29) ---- */

const STATISTICS = '/api/v1/approved-statistics';
const statisticCommandsOf = (id: string): string => `${STATISTICS}/${id}/commands`;
const MAR = 'Co-investments completed as of Mar 31, 2025';
const JUN = 'Co-investments completed as of Jun 30, 2025';

const registerReads = (): number =>
  sentRequests().filter(([url, method]) => url === STATISTICS && method === 'GET').length;

/** The buttons of the statistics section, by what a screen reader names them. */
const statisticButtons = (): (string | null)[] =>
  within(screen.getByTestId('statistics'))
    .queryAllByRole('button')
    .map((b) => b.getAttribute('aria-label') ?? b.textContent);

const stale: MockResponse = {
  status: 412,
  body: {
    type: 'https://portfolio-beach.example/problems/precondition-failed',
    title: 'Precondition failed',
    status: 412,
    detail: 'The record changed since it was read',
    request_id: 'test',
  },
};

// A flow through the forms and dialogs takes the 30 seconds the other form flows have: on a busy
// runner the 5 second default ran out mid-flow.
describe('the approved statistics on the Disclosures tab', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('lists each statistic: name, value, as-of date, state, who proposed and approved it and when, its expiry, and Expired once the clock passed it', async () => {
    open(as(['auditor']), { [STATISTICS]: ok(registerFixture()) });
    await screen.findByTestId(`statistic-${SID.proposed}`, {}, TIMEOUT);
    const section = screen.getByTestId('statistics');
    expect(within(section).getByRole('heading', { name: 'Approved statistics' })).toBeVisible();
    const row = (id: string): HTMLElement => within(section).getByTestId(`statistic-${id}`);
    const proposed = row(SID.proposed);
    expect(within(proposed).getByText('Co-investments completed')).toBeVisible();
    expect(within(proposed).getByText('4')).toHaveClass('pb-statistic-value');
    expect(within(proposed).getByText('Proposed')).toHaveClass('pb-badge', 'pb-badge-watch');
    for (const words of [
      'As of Jun 30, 2025',
      'Expires Jun 30, 2026',
      'Proposed by Avery Mbeki on Jul 14, 2025',
      'Waiting for an approver who did not propose it',
    ])
      expect(proposed).toHaveTextContent(words);
    const approved = row(SID.approved);
    expect(within(approved).getByText('Approved')).toHaveClass('pb-badge-good');
    expect(approved).toHaveTextContent('Approved by Morgan Lindqvist on Apr 3, 2025');
    expect(approved).toHaveTextContent('Expires Jun 30, 2030');
    expect(approved).toHaveTextContent(
      'Counted by rule co_investments_completed_v1 from the positions on record',
    );
    expect(within(approved).queryByText('Expired')).toBeNull();
    // Its expiry passed before the API clock's day: Expired in words, beside its state.
    const expired = row(SID.expired);
    expect(within(expired).getByText('Expired')).toHaveClass('pb-badge-bad');
    expect(expired).toHaveTextContent('Its last day was Jun 30, 2025');
    const withdrawn = row(SID.withdrawn);
    expect(within(withdrawn).getByText('Withdrawn')).toHaveClass('pb-badge-neutral');
    expect(withdrawn).toHaveTextContent(
      'Withdrawn by Morgan Lindqvist on Nov 12, 2024: Counted before a closing was recorded.',
    );
    // The auditor reads the register and is offered nothing to do.
    expect(statisticButtons()).toEqual([]);
  });

  it('shows nothing of the statistics to a role that may not read them, and never asks for them', async () => {
    open(as(['viewer']), { [STATISTICS]: ok(registerFixture()) });
    await screen.findByTestId('disclosure-classification', {}, TIMEOUT);
    expect(screen.queryByTestId('statistics')).toBeNull();
    expect(screen.queryByText('Approved statistics')).toBeNull();
    expect(registerReads()).toBe(0);
  });

  it('offers each action only to who may take it', async () => {
    open(as(['investor_relations']), { [STATISTICS]: ok(registerFixture()) });
    await screen.findByTestId(`statistic-${SID.proposed}`, {}, TIMEOUT);
    expect(statisticButtons()).toEqual(['Propose a statistic']);
    cleanup();
    vi.restoreAllMocks();
    // An approver who did not propose it approves the Proposed one; an approver withdraws any
    // statistic not yet withdrawn.
    open(as(['approver'], USER_ID.approver), { [STATISTICS]: ok(registerFixture()) });
    await screen.findByTestId(`statistic-${SID.proposed}`, {}, TIMEOUT);
    expect(statisticButtons()).toEqual([
      `Approve ${JUN}`,
      `Withdraw ${JUN}`,
      `Withdraw ${MAR}`,
      'Withdraw Co-investments completed as of Dec 31, 2024',
    ]);
    cleanup();
    vi.restoreAllMocks();
    // Holding both roles, whoever proposed it withdraws it but never approves it.
    open(as(['investor_relations', 'approver']), { [STATISTICS]: ok(registerFixture()) });
    await screen.findByTestId(`statistic-${SID.proposed}`, {}, TIMEOUT);
    expect(statisticButtons()).toEqual([
      'Propose a statistic',
      `Withdraw ${JUN}`,
      `Withdraw ${MAR}`,
      'Withdraw Co-investments completed as of Dec 31, 2024',
    ]);
  });

  it('proposes a statistic as of a quarter end with the configured expiry, and shows the value the API counted', async () => {
    const before = registerFixture().statistics.filter((s) => s.id !== SID.proposed);
    const counted = { ...PROPOSED, expiresAt: '2026-07-15' };
    let posted = false;
    open(as(['investor_relations']), {
      [STATISTICS]: (_url, method) => {
        if (method !== 'POST') return ok(registerFixture(posted ? [counted, ...before] : before));
        posted = true;
        return { status: 201, body: counted };
      },
    });
    await userEvent.click(
      await screen.findByRole('button', { name: 'Propose a statistic' }, TIMEOUT),
    );
    const form = screen.getByTestId('statistic-propose-form');
    // The register's statistic, the latest quarter end on or before the API clock's day, and an
    // expiry the configured number of days after that day; no field takes a value.
    expect(within(form).getByRole('combobox', { name: 'Statistic' })).toHaveTextContent(
      'Co-investments completed',
    );
    expect(within(form).getByRole('combobox', { name: 'As of' })).toHaveTextContent('Jun 30, 2025');
    expect(within(form).getByLabelText(/^Expires/)).toHaveValue('2026-07-15');
    expect(within(form).queryAllByRole('textbox')).toEqual([]);
    expect(within(form).queryAllByRole('spinbutton')).toEqual([]);
    expect(screen.queryByRole('button', { name: 'Propose a statistic' })).toBeNull();
    await userEvent.click(within(form).getByRole('button', { name: 'Propose' }));
    await waitFor(() =>
      expect(status()).toHaveTextContent(
        `${JUN} was proposed with the value 4. An approver who did not propose it approves it.`,
      ),
    );
    expect(sentCommands()).toEqual([
      {
        url: STATISTICS,
        body: { name: 'co_investments_completed', asOf: '2025-06-30', expiresAt: '2026-07-15' },
        ifMatch: null,
      },
    ]);
    expect(screen.queryByTestId('statistic-propose-form')).toBeNull();
    expect(
      within(await screen.findByTestId(`statistic-${SID.proposed}`)).getByText('Proposed'),
    ).toBeVisible();
    expect(registerReads()).toBe(2);
  }, 30_000);

  it('words a proposal the API would refuse before sending it, and the refusal of one it sends', async () => {
    open(as(['investor_relations']), {
      [STATISTICS]: (_url, method) =>
        method === 'POST'
          ? refused(
              409,
              `${JUN} is already proposed or approved: an approver withdraws it before it is proposed again.`,
            )
          : ok(registerFixture()),
    });
    await userEvent.click(
      await screen.findByRole('button', { name: 'Propose a statistic' }, TIMEOUT),
    );
    const form = screen.getByTestId('statistic-propose-form');
    const expires = within(form).getByLabelText(/^Expires/);
    fireEvent.change(expires, { target: { value: '2025-06-30' } });
    await userEvent.click(within(form).getByRole('button', { name: 'Propose' }));
    expect(within(form).getByText('The expiry is after the as-of date.')).toBeVisible();
    await pick(form, 'As of', 'Mar 31, 2025');
    fireEvent.change(expires, { target: { value: '2025-07-14' } });
    expect(within(form).getByText('The expiry is today or later.')).toBeVisible();
    expect(sentCommands()).toEqual([]);
    await pick(form, 'As of', 'Jun 30, 2025');
    fireEvent.change(expires, { target: { value: '2026-06-30' } });
    await userEvent.click(within(form).getByRole('button', { name: 'Propose' }));
    await waitFor(() =>
      expect(status()).toHaveTextContent(
        `Propose a statistic: Not allowed from the current state. ${JUN} is already proposed or approved: an approver withdraws it before it is proposed again.`,
      ),
    );
    // The form stays open with what was chosen, to be changed or cancelled.
    expect(within(form).getByLabelText(/^Expires/)).toHaveValue('2026-06-30');
  }, 30_000);

  it('approves a Proposed statistic with the row version it was shown, and shows a refusal in words', async () => {
    let answer: MockResponse = refused(
      422,
      'approved_statistic: a statistic is not approved once its expiry date has passed: withdraw it and propose it again with a later expiry',
    );
    open(as(['approver'], USER_ID.approver), {
      [STATISTICS]: ok(registerFixture()),
      [statisticCommandsOf(SID.proposed)]: () => answer,
    });
    await userEvent.click(await screen.findByRole('button', { name: `Approve ${JUN}` }, TIMEOUT));
    await waitFor(() =>
      expect(status()).toHaveTextContent(
        'Approve: Blocked by a rule. A statistic is not approved once its expiry date has passed: withdraw it and propose it again with a later expiry',
      ),
    );
    answer = ok({
      ...PROPOSED,
      state: 'Approved',
      approvedBy: PERSON.approver,
      approvedAt: '2025-07-15T10:00:00.000Z',
      rowVersion: 2,
    });
    await userEvent.click(await screen.findByRole('button', { name: `Approve ${JUN}` }));
    await waitFor(() =>
      expect(status()).toHaveTextContent(
        `${JUN} was approved. Reports cite it from that quarter end, through Jun 30, 2026.`,
      ),
    );
    const sent = { url: statisticCommandsOf(SID.proposed), body: { command: 'approve' } };
    expect(sentCommands()).toEqual([
      { ...sent, ifMatch: rowVersionEtag(1) },
      { ...sent, ifMatch: rowVersionEtag(1) },
    ]);
  }, 30_000);

  it('withdraws a statistic with the reason the dialog asks for, and says when somebody moved it first', async () => {
    let answer: MockResponse = stale;
    open(as(['approver'], USER_ID.approver), {
      [STATISTICS]: ok(registerFixture()),
      [statisticCommandsOf(SID.approved)]: () => answer,
    });
    const withdraw = async (reason: string): Promise<void> => {
      await userEvent.click(
        await screen.findByRole('button', { name: `Withdraw ${MAR}` }, TIMEOUT),
      );
      const dialog = await screen.findByRole('dialog', { name: 'Withdraw the statistic' });
      expect(dialog).toHaveTextContent(
        `${MAR}, with the value 3. No report cites a withdrawn statistic, and a withdrawal cannot be undone.`,
      );
      await userEvent.type(within(dialog).getByRole('textbox', { name: /Reason/ }), reason);
      await userEvent.click(within(dialog).getByRole('button', { name: 'Withdraw the statistic' }));
    };
    await withdraw('Counted before a closing was recorded.');
    await waitFor(() =>
      expect(status()).toHaveTextContent(
        'Withdraw: Someone changed this statistic first, so nothing was done. The page now shows it as it stands.',
      ),
    );
    await waitFor(() => expect(registerReads()).toBe(2));
    answer = ok(
      statistic({
        id: SID.approved,
        asOf: '2025-03-31',
        value: '3',
        state: 'Withdrawn',
        withdrawnBy: PERSON.approver,
        withdrawnAt: '2025-07-15T11:00:00.000Z',
        withdrawReason: 'The count is checked again.',
        rowVersion: 3,
      }),
    );
    await withdraw('The count is checked again.');
    await waitFor(() =>
      expect(status()).toHaveTextContent(
        `${MAR} was withdrawn. No report cites it from now on, and a package that already cites it is refused at approval and at release until it is sent back and generated again.`,
      ),
    );
    const url = statisticCommandsOf(SID.approved);
    expect(sentCommands()).toEqual([
      {
        url,
        body: { command: 'withdraw', reason: 'Counted before a closing was recorded.' },
        ifMatch: rowVersionEtag(2),
      },
      {
        url,
        body: { command: 'withdraw', reason: 'The count is checked again.' },
        ifMatch: rowVersionEtag(2),
      },
    ]);
  }, 30_000);
});
