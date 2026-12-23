import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { sponsorContactList, sponsorInteractionPage } from '@pb/contracts';
import type { SponsorContactList, SponsorInteractionPage } from '@pb/contracts';
import { failing, mockApi, ok } from '../../test/api-mock.js';
import { ID, principalFixture } from '../../test/fixtures.js';
import { noteFixture, pageOfNotes, standInNotes, theirNote } from '../../test/notes-api.js';
import { renderWithQuery } from '../../test/render.js';
import { RELATIONSHIPS_LATER, SponsorRelationships } from './Relationships.js';

vi.mock('@tanstack/react-router', async () => ({
  ...(await import('../../test/router-mock.js')).routerMock(),
}));

const SPONSOR = ID.sponsor1;
const CONTACTS = `/api/v1/sponsors/${SPONSOR}/contacts`;
const INTERACTIONS = `/api/v1/sponsors/${SPONSOR}/interactions?limit=200`;
const EM_DASH = String.fromCharCode(0x2014);
const uuid = (n: number): string => `7e1a0000-0000-4000-8000-${String(n).padStart(12, '0')}`;

/** Three made-up people at one sponsor; the third has never been on an interaction. */
function contactsFixture(): SponsorContactList {
  return {
    items: [
      {
        id: uuid(1),
        fullName: 'Ines Halloran',
        title: 'Managing Partner',
        email: 'ines.halloran@kelpwood.example',
        interactions: 4,
        lastInteractionAt: '2025-06-12T14:00:00.000Z',
        lastInteractionOn: '2025-06-12',
      },
      {
        id: uuid(2),
        fullName: 'Tomas Verhoeven',
        title: 'Principal, Investor Relations',
        email: 'tomas.verhoeven@kelpwood.example',
        interactions: 1,
        lastInteractionAt: '2025-03-03T09:00:00.000Z',
        lastInteractionOn: '2025-03-03',
      },
      {
        id: uuid(3),
        fullName: 'Wren Adeyemi',
        title: null,
        email: 'wren.adeyemi@kelpwood.example',
        interactions: 0,
        lastInteractionAt: null,
        lastInteractionOn: null,
      },
    ],
  };
}

/** Four interactions, newest first, as the API pages them. */
function interactionsFixture(): SponsorInteractionPage {
  const one = (n: number, occurredAt: string, aiSummary: string | null) => ({
    id: uuid(10 + n),
    type: 'email' as const,
    occurredAt,
    occurredOn: occurredAt.slice(0, 10),
    aiSummary,
    contacts: [
      { id: uuid(1), fullName: 'Ines Halloran' },
      ...(n === 1 ? [{ id: uuid(2), fullName: 'Tomas Verhoeven' }] : []),
    ],
    colleagues: n === 1 ? ['Dana Whitlock', 'Sam Okafor'] : ['Dana Whitlock'],
    capturedBy: 'Dana Whitlock',
    // What a captured message never has: it is nobody's note (decision 0041, D24).
    note: null,
    about: null,
    isYours: false,
    correctedAt: null,
    nextStep: null,
  });
  return pageOfNotes([
    one(1, '2025-06-12T14:00:00.000Z', 'The sponsor confirmed the timing of the fund close.'),
    one(2, '2025-05-20T10:00:00.000Z', 'The sponsor sent the agenda for the annual meeting.'),
    one(3, '2025-04-02T16:00:00.000Z', null),
    one(4, '2025-03-03T09:00:00.000Z', 'The sponsor asked for the co-investment allocation.'),
  ]);
}

describe('contacts and interactions of a sponsor', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('uses fixtures the contract accepts', () => {
    expect(() => sponsorContactList.parse(contactsFixture())).not.toThrow();
    expect(() => sponsorInteractionPage.parse(interactionsFixture())).not.toThrow();
  });

  it('lists the contacts with their counters and the timeline newest first, each summary marked a draft', async () => {
    mockApi({ [CONTACTS]: ok(contactsFixture()), [INTERACTIONS]: ok(interactionsFixture()) });
    renderWithQuery(<SponsorRelationships sponsor={{ id: SPONSOR, name: 'Trial Sponsor' }} />);

    const table = await screen.findByRole('table', { name: 'Contacts' });
    expect(
      within(table)
        .getAllByRole('columnheader')
        .map((h) => h.textContent),
    ).toEqual(['Name', 'Title', 'Email', 'Interactions', 'Last contact']);
    const rows = within(table).getAllByRole('row').slice(1);
    expect(rows.map((r) => r.textContent)).toEqual([
      'Ines HalloranManaging Partnerines.halloran@kelpwood.example4Jun 12, 2025',
      'Tomas VerhoevenPrincipal, Investor Relationstomas.verhoeven@kelpwood.example1Mar 3, 2025',
      // No title and no interaction on record: the missing-value placeholder, never a guess.
      'Wren Adeyemi-wren.adeyemi@kelpwood.example0-',
    ]);
    expect(within(rows[2]!).getAllByText('-')[1]).toHaveClass('is-missing');
    expect(screen.getByTestId('sponsor-contacts')).toHaveTextContent('3 contacts');

    const timeline = await screen.findByRole('list', { name: 'Interactions' });
    const entries = within(timeline).getAllByRole('listitem');
    expect(entries).toHaveLength(4);
    expect(entries[0]).toHaveTextContent('Jun 12, 2025');
    expect(entries[0]).toHaveTextContent('Email');
    expect(entries[0]).toHaveTextContent(
      'Ines Halloran and Tomas Verhoeven, with Dana Whitlock and Sam Okafor',
    );
    expect(entries[0]).toHaveTextContent('The sponsor confirmed the timing of the fund close.');
    expect(entries[0]).toHaveTextContent("From Dana Whitlock's mailbox");
    // Every summary is a draft nobody approved (docs/06 section 2).
    expect(within(timeline).getAllByText('AI draft')).toHaveLength(3);
    // An interaction whose record holds no summary says so; nothing is made up for it.
    expect(entries[2]).toHaveTextContent('No summary on record');
    expect(within(entries[2]!).queryByText('AI draft')).not.toBeInTheDocument();
    expect(entries.map((e) => within(e).getByRole('time').getAttribute('datetime'))).toEqual([
      '2025-06-12',
      '2025-05-20',
      '2025-04-02',
      '2025-03-03',
    ]);

    const section = screen.getByTestId('sponsor-interactions');
    expect(section).toHaveTextContent(
      'Summaries are drafts an assistant wrote; no message text is kept',
    );
    // What is still to come is said once, in the section that used to say it all.
    expect(screen.getAllByText(RELATIONSHIPS_LATER)).toHaveLength(1);
    expect(RELATIONSHIPS_LATER).toBe(
      'The relationship score, warm paths, cooling alerts and coverage are not built in this version.',
    );
    expect(document.body.textContent).not.toContain('Not built yet');
    expect(document.body.textContent).not.toContain(EM_DASH);
    expect(
      screen.getAllByRole('heading', { level: 2 }).map((h) => h.firstChild?.textContent),
    ).toEqual(['Contacts', 'Interactions']);
  });

  it('says so plainly when a sponsor has no contact and no interaction on record', async () => {
    mockApi({
      [CONTACTS]: ok({ items: [] }),
      [INTERACTIONS]: ok(pageOfNotes([])),
    });
    renderWithQuery(<SponsorRelationships sponsor={{ id: SPONSOR, name: 'Trial Sponsor' }} />);
    expect(await screen.findByTestId('sponsor-contacts-empty')).toHaveTextContent(
      'No contacts on record',
    );
    expect(await screen.findByTestId('sponsor-interactions-empty')).toHaveTextContent(
      'No interactions on record. A call, a meeting or a note appears here once somebody writes it down, and a message with one of the contacts once a colleague who opted in captures it.',
    );
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(screen.getByText(RELATIONSHIPS_LATER)).toBeInTheDocument();
  });

  it('lists what people wrote down beside what was captured, and takes a note about one contact', async () => {
    const notes = standInNotes([
      noteFixture(1, { note: 'They raised the first half.' }),
      ...interactionsFixture().items,
      theirNote(2, { type: 'meeting', occurredAt: '2025-01-15T12:00:00.000Z' }),
    ]);
    mockApi(
      { '/api/v1/auth/me': ok(principalFixture()), [CONTACTS]: ok(contactsFixture()) },
      notes.answer,
    );
    renderWithQuery(<SponsorRelationships sponsor={{ id: SPONSOR, name: 'Trial Sponsor' }} />);
    const timeline = await screen.findByRole('list', { name: 'Interactions' });
    const entries = within(timeline).getAllByRole('listitem');
    expect(entries).toHaveLength(6);
    expect(entries[0]).toHaveTextContent('They raised the first half.');
    expect(entries[0]).toHaveTextContent('Written by you');
    expect(entries[1]).toHaveTextContent("From Dana Whitlock's mailbox");
    expect(entries[5]).toHaveTextContent('Written by Dana Whitlock');
    // From the row of the person it was with: they are ticked already.
    await userEvent.click(screen.getByRole('button', { name: 'Add a note, Ines Halloran' }));
    const form = await screen.findByRole('dialog');
    expect(await within(form).findByLabelText('Ines Halloran, Managing Partner')).toBeChecked();
    expect(within(form).getByLabelText('Wren Adeyemi')).not.toBeChecked();
    await userEvent.type(within(form).getByLabelText(/^What was said/), 'She moves to New York.');
    await userEvent.click(within(form).getByRole('button', { name: 'Add a note' }));
    await waitFor(() => expect(within(timeline).getAllByRole('listitem')).toHaveLength(7));
    expect(notes.sent[0]?.[1]).toMatchObject({ contactIds: [uuid(1)] });
    // Said where it was pressed, in the card of the contacts.
    expect(within(screen.getByTestId('sponsor-contacts')).getByRole('status')).toHaveTextContent(
      /^Note of .+ added\.$/,
    );
  });

  it('tells a role that reads no personal data who does, once, with no list', async () => {
    mockApi({ [CONTACTS]: failing(403, CONTACTS), [INTERACTIONS]: failing(403, INTERACTIONS) });
    renderWithQuery(<SponsorRelationships sponsor={{ id: SPONSOR, name: 'Trial Sponsor' }} />);
    const section = await screen.findByTestId('sponsor-relationship');
    expect(section).toHaveTextContent('Contacts and interactions: not visible to your role');
    expect(section).toHaveTextContent(
      'They hold personal data, so the deal team, approvers, operations and the auditor read them.',
    );
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(screen.queryByRole('list', { name: 'Interactions' })).not.toBeInTheDocument();
    expect(
      screen.getAllByRole('heading', { level: 2 }).map((h) => h.firstChild?.textContent),
    ).toEqual(['Contacts and interactions']);
  });

  it('says that only the newest page is listed when the sponsor has more', async () => {
    mockApi({
      [CONTACTS]: ok(contactsFixture()),
      [INTERACTIONS]: ok({ ...interactionsFixture(), nextCursor: 'bmV4dA' }),
    });
    renderWithQuery(<SponsorRelationships sponsor={{ id: SPONSOR, name: 'Trial Sponsor' }} />);
    expect(await screen.findByTestId('sponsor-interactions-more')).toHaveTextContent(
      'The latest 4 interactions are listed; older ones are not shown on this page.',
    );
  });

  it('in brief, on a deal: the contacts, the latest three interactions and a link to the rest', async () => {
    mockApi({ [CONTACTS]: ok(contactsFixture()), [INTERACTIONS]: ok(interactionsFixture()) });
    renderWithQuery(
      <SponsorRelationships sponsor={{ id: SPONSOR, name: 'Trial Sponsor' }} brief />,
    );
    const section = await screen.findByTestId('sponsor-relationship');
    const table = await within(section).findByRole('table', { name: 'Contacts' });
    expect(
      within(table)
        .getAllByRole('columnheader')
        .map((h) => h.textContent),
    ).toEqual(['Name', 'Title', 'Last contact']);
    expect(section.textContent).not.toContain('@');
    const timeline = await within(section).findByRole('list', { name: 'Latest interactions' });
    expect(within(timeline).getAllByRole('listitem')).toHaveLength(3);
    expect(within(timeline).getAllByText('AI draft')).toHaveLength(2);
    const more = within(section).getByTestId('sponsor-interactions-more');
    expect(more).toHaveTextContent('The latest 3 of 4 interactions.');
    expect(
      within(more).getByRole('link', { name: 'All of them on the sponsor page' }),
    ).toHaveAttribute('href', `/sponsors/${SPONSOR}`);
    expect(
      screen.getAllByRole('heading', { level: 2 }).map((h) => h.firstChild?.textContent),
    ).toEqual(['Contacts and interactions']);
    expect(screen.getAllByText(RELATIONSHIPS_LATER)).toHaveLength(1);
  });

  it('keeps the contacts when the interactions cannot load, and says which list failed', async () => {
    mockApi({ [CONTACTS]: ok(contactsFixture()) });
    renderWithQuery(<SponsorRelationships sponsor={{ id: SPONSOR, name: 'Trial Sponsor' }} />);
    expect(await screen.findByRole('table', { name: 'Contacts' })).toBeInTheDocument();
    expect(await screen.findByTestId('sponsor-interactions-unavailable')).toHaveTextContent(
      'The interactions could not load',
    );
  });
});
