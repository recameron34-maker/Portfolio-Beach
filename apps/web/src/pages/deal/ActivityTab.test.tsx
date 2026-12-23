import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { capitalNoticePageFixture, principalFixture } from '../../test/fixtures.js';
import { failing, mockApi as mockRoutes, ok } from '../../test/api-mock.js';
import type { MockRoutes } from '../../test/api-mock.js';
import {
  auditPageFixture,
  DEAL_PATHS,
  dealDetailFixture,
  dealNoticePageFixture,
  operationsPrincipalFixture,
} from '../../test/fixtures-deal.js';
import {
  ON_DEAL,
  contactsOfNotes,
  noteFixture,
  standInNotes,
  theirNote,
} from '../../test/notes-api.js';
import type { NotesApi } from '../../test/notes-api.js';
import { renderWithQuery } from '../../test/render.js';
import { ActivityTab } from './ActivityTab.js';

vi.mock('@tanstack/react-router', async () => {
  const { routerMock } = await import('../../test/router-mock.js');
  const { DEAL_ID: id } = await import('../../test/fixtures-deal.js');
  return { ...routerMock(), useParams: () => ({ id }) };
});

/** The page's routes, and nothing written down unless a test says so. */
function mockApi(routes: MockRoutes, notes: NotesApi = standInNotes()): NotesApi {
  mockRoutes(routes, notes.answer);
  return notes;
}

const EM_DASH = String.fromCharCode(0x2014);

/** Every path the page asked fetch for, so a test can prove a read was never made. */
function requestedPaths(): string[] {
  return vi.mocked(globalThis.fetch).mock.calls.map(([input]) => {
    const raw = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const url = new URL(raw, 'http://test.local');
    return url.pathname + url.search;
  });
}

const timelineTexts = (): string[] =>
  within(screen.getByRole('list', { name: 'Activity timeline' }))
    .getAllByRole('listitem')
    .map((li) => li.textContent ?? '');

describe('activity tab', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('builds the timeline from cash flows, valuation versions and notices, newest first', async () => {
    mockApi({
      [DEAL_PATHS.me]: ok(principalFixture()),
      [DEAL_PATHS.detail]: ok(dealDetailFixture()),
      [DEAL_PATHS.notices]: ok(dealNoticePageFixture()),
    });
    renderWithQuery(<ActivityTab />);
    await screen.findByRole('list', { name: 'Activity timeline' });
    await waitFor(() => expect(timelineTexts()).toHaveLength(9));
    expect(timelineTexts()).toEqual([
      'Jun 30, 2025ValuationVersion 1: Ops prepared',
      'Jun 24, 2025NoticeCapital call issued, due Jul 2, 2025',
      'Jun 20, 2025NoticeCapital call issued, due Jun 28, 2025',
      'Mar 31, 2025ValuationVersion 2: Locked',
      'Mar 31, 2025ValuationVersion 1: Reopened',
      'Dec 31, 2024ValuationVersion 1: Locked',
      'Jul 30, 2024Cash flowDistribution, $2.2M',
      'Jul 20, 2024NoticeDistribution issued, due Jul 30, 2024',
      'Nov 15, 2018Cash flowContribution, -$6.9M',
    ]);
    const first = within(screen.getByRole('list', { name: 'Activity timeline' })).getAllByRole(
      'listitem',
    )[0]!;
    expect(first.querySelector('time')).toHaveAttribute('datetime', '2025-06-30');
    // The kind is a category: small plain words, no dot.
    expect(within(first).getByText('Valuation')).toHaveClass('pb-deal-timeline-kind');
    expect(first.querySelector('.pb-badge')).toBeNull();
    expect(screen.queryByText(/Showing the latest/)).not.toBeInTheDocument();
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
    expect(document.body.textContent).not.toContain(EM_DASH);
  });

  it('caps the timeline at 40 entries and says so', async () => {
    const flows = Array.from({ length: 45 }, (_, i) => ({
      date: `2020-01-${String((i % 28) + 1).padStart(2, '0')}`,
      flowType: 'flow_type.fee',
      amount: '-10000.00',
    }));
    mockApi({
      [DEAL_PATHS.me]: ok(principalFixture()),
      [DEAL_PATHS.detail]: ok(dealDetailFixture({ cashFlows: flows })),
      [DEAL_PATHS.notices]: ok(capitalNoticePageFixture([])),
    });
    renderWithQuery(<ActivityTab />);
    expect(await screen.findByText('Showing the latest 40 of 49 entries.')).toBeInTheDocument();
    expect(timelineTexts()).toHaveLength(40);
    expect(timelineTexts()[0]).toBe('Jun 30, 2025ValuationVersion 1: Ops prepared');
  });

  it('takes in what was written down about the position and about the deal it came from', async () => {
    const notes = mockApi(
      {
        [DEAL_PATHS.me]: ok(principalFixture()),
        [DEAL_PATHS.detail]: ok(dealDetailFixture()),
        [DEAL_PATHS.notices]: ok(capitalNoticePageFixture([])),
        [`/api/v1/sponsors/${dealDetailFixture().sponsorId}/contacts`]: contactsOfNotes(),
      },
      standInNotes([
        noteFixture(1, { note: 'The new CFO starts in May.' }),
        theirNote(2, {
          type: 'meeting',
          occurredAt: '2025-03-31T12:00:00.000Z',
          note: 'They want to close by the summer.',
          about: ON_DEAL,
        }),
      ]),
    );
    renderWithQuery(<ActivityTab />);
    await waitFor(() => expect(timelineTexts()).toHaveLength(8));
    const [latest, , meeting] = timelineTexts();
    expect(latest).toMatch(/^Aug 19, 2025CallThe new CFO starts in May\.Written by you/);
    // Of one day, what was said stands before what was booked.
    expect(meeting).toMatch(/^Mar 31, 2025MeetingThey want to close by the summer\./);
    expect(meeting).toContain(`About ${ON_DEAL.name}`);
    // One more, from the page itself.
    await userEvent.click(screen.getByRole('button', { name: 'Add a note' }));
    const form = await screen.findByRole('dialog');
    await userEvent.type(within(form).getByLabelText(/^What was said/), 'Price agreed.');
    await userEvent.click(within(form).getByRole('button', { name: 'Add a note' }));
    await waitFor(() => expect(timelineTexts()).toHaveLength(9));
    expect(notes.sent[0]?.[0]).toBe(`POST investments/${dealDetailFixture().id}/interactions`);
    expect(screen.getByTestId('deal-timeline-status')).toHaveTextContent(/^Note of .+ added\.$/);
    // And one of the reader's own put right.
    await userEvent.click(screen.getByRole('button', { name: 'Correct, Call of Aug 19, 2025' }));
    const words = within(await screen.findByRole('dialog')).getByLabelText(/^What was said/);
    await userEvent.type(words, ' From the outside.');
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(notes.sent[1]).toMatchObject([
      `PATCH interactions/${noteFixture(1).id}`,
      { note: 'The new CFO starts in May. From the outside.' },
    ]);
  });

  it('asks for no notes for a role that reads none', async () => {
    mockApi({
      [DEAL_PATHS.me]: ok({ ...principalFixture(), roles: ['investor_relations'] }),
      [DEAL_PATHS.detail]: ok(dealDetailFixture()),
      [DEAL_PATHS.notices]: ok(dealNoticePageFixture()),
    });
    renderWithQuery(<ActivityTab />);
    await waitFor(() => expect(timelineTexts()).toHaveLength(9));
    expect(requestedPaths().some((path) => path.includes('/interactions'))).toBe(false);
    expect(screen.queryByRole('button', { name: 'Add a note' })).toBeNull();
  });

  it('leaves notices out with a note while the notices list answers 501', async () => {
    mockApi({
      [DEAL_PATHS.me]: ok(principalFixture()),
      [DEAL_PATHS.detail]: ok(dealDetailFixture()),
      [DEAL_PATHS.notices]: failing(501, '/api/v1/capital-notices'),
    });
    renderWithQuery(<ActivityTab />);
    expect(
      await screen.findByText('Capital notices are not in this timeline yet'),
    ).toBeInTheDocument();
    // The notices list is built: the note says what the timeline shows, never that a list is not built.
    expect(
      screen.getByText('The timeline shows cash flows and valuation versions only.'),
    ).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/not built/);
    expect(timelineTexts()).toHaveLength(6);
    expect(timelineTexts().some((t) => t.includes('Notice'))).toBe(false);
    expect(screen.queryByTestId('error-state')).not.toBeInTheDocument();
  });

  it('tells other roles who can read the audit trail, and never asks for it', async () => {
    mockApi({
      [DEAL_PATHS.me]: ok(principalFixture()),
      [DEAL_PATHS.detail]: ok(dealDetailFixture()),
      [DEAL_PATHS.notices]: ok(dealNoticePageFixture()),
    });
    renderWithQuery(<ActivityTab />);
    // One muted line, not an empty section with a title.
    const audit = await screen.findByText(
      'The audit trail is available to operations, approvers, auditors and platform admins.',
    );
    expect(audit).toHaveAttribute('data-testid', 'deal-audit');
    expect(audit.tagName).toBe('P');
    expect(audit).toHaveClass('pb-meta');
    expect(
      screen.queryByRole('heading', { name: 'Audit trail for this record' }),
    ).not.toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(requestedPaths().some((p) => p.startsWith('/api/v1/audit'))).toBe(false);
  });

  it('shows the audit trail for this record to operations', async () => {
    mockApi({
      [DEAL_PATHS.me]: ok(operationsPrincipalFixture()),
      [DEAL_PATHS.detail]: ok(dealDetailFixture()),
      [DEAL_PATHS.notices]: ok(dealNoticePageFixture()),
      [DEAL_PATHS.audit]: ok(auditPageFixture()),
    });
    renderWithQuery(<ActivityTab />);
    const table = await screen.findByRole('table', { name: 'Audit trail for this record' });
    const rows = within(table).getAllByRole('row').slice(1);
    expect(rows[0]).toHaveTextContent(
      'Jul 1, 2025 09:15:00 UTCAvery MbekiPerformance of an investment openednone given',
    );
    expect(rows[1]).toHaveTextContent(
      'Jun 30, 2025 17:02:11 UTCserviceValuation lockedQuarter-end close',
    );
    expect(within(rows[1]!).getByText('service')).toHaveClass('pb-badge-plain');
    expect(screen.getByTestId('deal-audit')).toHaveTextContent('2 events');
    expect(screen.getByRole('link', { name: 'Open the audit trail' })).toHaveAttribute(
      'href',
      '/admin/audit',
    );
    expect(requestedPaths()).toContain(DEAL_PATHS.audit);
  });

  it('says so when the record has no audit events yet', async () => {
    mockApi({
      [DEAL_PATHS.me]: ok(operationsPrincipalFixture()),
      [DEAL_PATHS.detail]: ok(dealDetailFixture()),
      [DEAL_PATHS.notices]: ok(dealNoticePageFixture()),
      [DEAL_PATHS.audit]: ok(auditPageFixture({ items: [] })),
    });
    renderWithQuery(<ActivityTab />);
    expect(await screen.findByText('No changes yet')).toBeInTheDocument();
  });

  it('degrades an audit refusal to the role wording', async () => {
    mockApi({
      [DEAL_PATHS.me]: ok(operationsPrincipalFixture()),
      [DEAL_PATHS.detail]: ok(dealDetailFixture()),
      [DEAL_PATHS.notices]: ok(dealNoticePageFixture()),
      [DEAL_PATHS.audit]: failing(403, '/api/v1/audit/events'),
    });
    renderWithQuery(<ActivityTab />);
    const audit = await screen.findByTestId('deal-audit');
    expect(
      await within(audit).findByText(
        'The audit trail is available to operations, approvers, auditors and platform admins.',
      ),
    ).toHaveClass('pb-empty-title');
  });
});
