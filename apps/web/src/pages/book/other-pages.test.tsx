import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { BookKind, BookValues, Principal } from '@pb/contracts';
import { setCredential } from '../../app/session.js';
import { mockBookApi } from '../../test/book-api.js';
import type { BookApi } from '../../test/book-api.js';
import { investmentFixture, investmentPageFixture } from '../../test/fixtures.js';
import { commitmentListFixture, noticePageFixture } from '../../test/fixtures-capital.js';
import { sentPosts, sentRequests } from '../../test/fixtures-valuations.js';
import { sponsorPageFixture, vehicleListFixture } from '../../test/fixtures-vehicles-sponsors.js';
import { renderWithQuery } from '../../test/render.js';
import { CapitalActivityPage, CommitmentsPage } from '../capital/CapitalActivity.js';
import { PortfolioPage } from '../Portfolio.js';
import { VehiclesPage } from '../portfolio/Vehicles.js';
import { SponsorsPage } from '../sponsors/Sponsors.js';

/* The form of the book on the pages that show what it holds, and their way to Add files. */

vi.mock('@tanstack/react-router', async () =>
  (await import('../../test/router-mock.js')).routerMock(),
);

interface ListPage {
  name: string;
  Page: () => ReactNode;
  path: string;
  /** What the page lists when something is on record. */
  listed: unknown;
  add: string;
  kind: BookKind;
  /** What the form cannot do without, by its labels; a list is chosen from by the words of its entry. */
  given: Record<string, string>;
  sent: BookValues;
  said: RegExp;
}

const commitments = commitmentListFixture();
const LISTS: ListPage[] = [
  {
    name: 'Portfolio',
    Page: PortfolioPage,
    path: '/api/v1/investments',
    listed: investmentPageFixture([investmentFixture()]),
    add: 'Add holding',
    kind: 'holding',
    given: {
      Company: 'Trial Lagoon Holdings',
      Vehicle: 'Sample Beach Co-Invest I',
      'As of': '2026-09-30',
      Cost: '4,000,000',
    },
    sent: {
      company: 'Trial Lagoon Holdings',
      vehicle: 'Sample Beach Co-Invest I',
      asOf: '2026-09-30',
      cost: '4000000',
    },
    said: /^Holding added: Trial Lagoon Holdings in Sample Beach Co-Invest I\./,
  },
  {
    name: 'Vehicles',
    Page: VehiclesPage,
    path: '/api/v1/vehicles',
    listed: vehicleListFixture(),
    add: 'Add vehicle',
    kind: 'vehicle',
    given: { Name: 'Trial Lagoon Fund I' },
    sent: { vehicle: 'Trial Lagoon Fund I' },
    said: /^Vehicle added: Trial Lagoon Fund I\./,
  },
  {
    name: 'Sponsors',
    Page: SponsorsPage,
    path: '/api/v1/sponsors',
    listed: sponsorPageFixture(),
    add: 'Add sponsor',
    kind: 'sponsor',
    given: { Name: 'Trial Lagoon Capital' },
    sent: { sponsor: 'Trial Lagoon Capital' },
    said: /^Sponsor added: Trial Lagoon Capital\./,
  },
  {
    name: 'Commitments',
    Page: CommitmentsPage,
    path: '/api/v1/commitments',
    listed: commitments,
    add: 'Add commitment',
    kind: 'commitment',
    given: {
      'Sponsor fund': 'Example Growth Partners III',
      Vehicle: 'Sample Beach Co-Invest I',
      Commitment: '10,000,000',
      'Commitment date': '2025-02-03',
    },
    sent: {
      fund: 'Example Growth Partners III',
      vehicle: 'Sample Beach Co-Invest I',
      committed: '10000000',
      commitmentDate: '2025-02-03',
    },
    said: /^Fund commitment added: Example Growth Partners III for Sample Beach Co-Invest I\./,
  },
  {
    name: 'Capital activity',
    Page: CapitalActivityPage,
    path: '/api/v1/capital-notices',
    listed: noticePageFixture(),
    add: 'Add notice',
    kind: 'notice',
    given: {
      Type: 'Capital call',
      'Sponsor fund': 'Example Growth Partners III',
      Vehicle: 'Sample Beach Co-Invest I',
      'Notice date': '2026-12-01',
      'Due date': '2026-12-15',
      Amount: '250,000',
    },
    sent: {
      noticeType: 'notice_type.capital_call',
      fund: 'Example Growth Partners III',
      vehicle: 'Sample Beach Co-Invest I',
      issueDate: '2026-12-01',
      dueDate: '2026-12-15',
      amount: '250000',
    },
    said: /^Capital notice added: Example Growth Partners III in Sample Beach Co-Invest I/,
  },
];

const open = (
  page: Pick<ListPage, 'Page' | 'path'>,
  body: unknown,
  roles: Principal['roles'] = ['operations'],
): BookApi => {
  const api = mockBookApi({ roles, others: { [page.path]: body } });
  renderWithQuery(<page.Page />);
  return api;
};
/** Until who is signed in is known: before that no page offers anything. */
const settled = async (): Promise<void> => {
  await screen.findByRole('heading', { level: 1 });
  await waitFor(() => expect(sentRequests().map(([url]) => url)).toContain('/api/v1/auth/me'));
  await new Promise((done) => setTimeout(done, 20));
};
const input = (dialog: HTMLElement, label: string): HTMLElement =>
  within(dialog).getByLabelText(new RegExp(`^${label}\\*?$`), {
    selector: 'input, button, textarea',
  });

beforeEach(() => setCredential('ops.one'));
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  window.sessionStorage.clear();
});

describe('one more record from the page that lists them', () => {
  it.each(LISTS.map((page) => [page.name, page] as const))(
    '%s opens the form for it, says what came of it, and reads its list again',
    async (_name, page) => {
      open(page, page.listed);
      await userEvent.click(await screen.findByRole('button', { name: page.add }));
      const dialog = await screen.findByRole('dialog');
      for (const [label, value] of Object.entries(page.given)) {
        const control = input(dialog, label);
        if (control.getAttribute('role') === 'combobox' && control.tagName === 'BUTTON') {
          await userEvent.click(control);
          await userEvent.click(await screen.findByRole('option', { name: value }));
        } else fireEvent.change(control, { target: { value } });
      }
      const asked = (): number =>
        sentRequests().filter(([url]) => url.split('?')[0] === page.path).length;
      const before = asked();
      await userEvent.click(within(dialog).getByRole('button', { name: /^Add / }));
      await waitFor(() => expect(screen.getByTestId('record-status')).toHaveTextContent(page.said));
      expect(sentPosts()).toContainEqual([
        '/api/v1/book/entries',
        { kind: page.kind, values: page.sent },
      ]);
      await waitFor(() => expect(asked()).toBeGreaterThan(before));
      await waitFor(() => expect(screen.getByRole('button', { name: page.add })).toHaveFocus());
    },
  );

  it.each(LISTS.map((page) => [page.name, page] as const))(
    '%s keeps the form and what was typed in it when nothing answers any more',
    async (_name, page) => {
      const api = open(page, page.listed);
      await userEvent.click(await screen.findByRole('button', { name: page.add }));
      const dialog = await screen.findByRole('dialog');
      const typed = Object.entries(page.given).filter(
        ([label]) => input(dialog, label).tagName === 'INPUT',
      );
      for (const [label, value] of Object.entries(page.given)) {
        const control = input(dialog, label);
        if (control.getAttribute('role') === 'combobox' && control.tagName === 'BUTTON') {
          await userEvent.click(control);
          await userEvent.click(await screen.findByRole('option', { name: value }));
        } else fireEvent.change(control, { target: { value } });
      }
      api.connect(false);
      await userEvent.click(within(dialog).getByRole('button', { name: /^Add / }));
      await waitFor(() =>
        expect(screen.getByTestId('panel-refusal')).toHaveTextContent(
          'No answer came back, so it is not known whether that was done. Try again when the portal answers: nothing is added twice.',
        ),
      );
      // Whatever the page asks for again meanwhile fails as well, a second time after a second.
      await act(() => new Promise((done) => setTimeout(done, 1300)));
      for (const [label, value] of typed)
        expect(input(screen.getByRole('dialog'), label)).toHaveValue(value);
      api.connect(true);
      await userEvent.click(screen.getByRole('button', { name: /^Add .*/, hidden: false }));
      await waitFor(() => expect(screen.getByTestId('record-status')).toHaveTextContent(page.said));
    },
  );

  it.each(LISTS.map((page) => [page.name, page] as const))(
    '%s offers it to nobody who enters no records',
    async (_name, page) => {
      open(page, page.listed, ['viewer']);
      await settled();
      expect(screen.queryByRole('button', { name: page.add })).toBeNull();
    },
  );
});
