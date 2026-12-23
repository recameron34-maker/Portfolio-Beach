import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import type { BookKind, BookValues, Principal } from '@pb/contracts';
import { setCredential } from '../../app/session.js';
import { mockBookApi } from '../../test/book-api.js';
import {
  sponsorDetailFixture,
  vehicleDetailFixture,
} from '../../test/fixtures-vehicles-sponsors.js';
import { sentPosts, sentRequests } from '../../test/fixtures-valuations.js';
import { renderWithQuery } from '../../test/render.js';
import { VehicleDetailPage } from '../portfolio/Vehicles.js';
import { SponsorDetailPage } from '../sponsors/Sponsors.js';

/* The page of one vehicle and of one sponsor offers the record it is about to change. */

const params = vi.hoisted(() => ({ id: '' }));
vi.mock('@tanstack/react-router', async () => ({
  ...(await import('../../test/router-mock.js')).routerMock(),
  useParams: () => ({ id: params.id }),
}));

interface OwnPage {
  name: string;
  Page: () => ReactNode;
  kind: BookKind;
  values: BookValues;
  path: (id: string) => string;
  detail: (id: string, name: string) => unknown;
  /** The field that is changed, by its label, with what is typed and what is sent. */
  change: { label: string; typed: string; key: string; before: string };
  said: RegExp;
}
const PAGES: OwnPage[] = [
  {
    name: 'a vehicle',
    Page: VehicleDetailPage,
    kind: 'vehicle',
    values: { vehicle: 'Trial Lagoon Fund I', vintage: '2021' },
    path: (id) => `/api/v1/vehicles/${id}`,
    detail: (id, name) => vehicleDetailFixture({ id, name }),
    change: { label: 'Vintage', typed: '2022', key: 'vintage', before: '2021' },
    said: /^Vehicle changed: Trial Lagoon Fund I\./,
  },
  {
    name: 'a sponsor',
    Page: SponsorDetailPage,
    kind: 'sponsor',
    values: { sponsor: 'Trial Lagoon Capital', description: 'Growth investments.' },
    path: (id) => `/api/v1/sponsors/${id}`,
    detail: (id, name) => sponsorDetailFixture({ id, name }),
    change: {
      label: 'Description',
      typed: 'Growth and buyout investments.',
      key: 'description',
      before: 'Growth investments.',
    },
    said: /^Sponsor changed: Trial Lagoon Capital\./,
  },
];

/** The page of a record that is in the book, for somebody of some roles. */
function open(page: OwnPage, roles: Principal['roles'] = ['operations']): { id: string } {
  const others: Record<string, unknown> = {};
  const api = mockBookApi({ others });
  api.add(page.kind, page.values);
  const name = page.values[page.kind] ?? '';
  const record = api.records(page.kind).find((one) => one.title === name);
  if (record === undefined) throw new Error(`no ${page.kind} named ${name}`);
  params.id = record.id;
  others[page.path(record.id)] = page.detail(record.id, name);
  api.signIn(roles);
  renderWithQuery(<page.Page />);
  return { id: record.id };
}

beforeEach(() => setCredential('ops.one'));
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  window.sessionStorage.clear();
});

describe('Edit on the page of a record', () => {
  it.each(PAGES.map((page) => [page.name, page] as const))(
    'of %s opens its record, saves what was changed and reads the page again',
    async (_name, page) => {
      const { id } = open(page);
      await userEvent.click(await screen.findByRole('button', { name: 'Edit' }));
      const dialog = await screen.findByRole('dialog');
      const { label, typed, key, before } = page.change;
      const control = within(dialog).getByLabelText(new RegExp(`^${label}\\*?$`), {
        selector: 'input, textarea',
      });
      expect(control).toHaveValue(before);
      fireEvent.change(control, { target: { value: typed } });
      const asked = (): number =>
        sentRequests().filter(([url]) => url.split('?')[0] === page.path(id)).length;
      const reads = asked();
      await userEvent.click(within(dialog).getByRole('button', { name: 'Save changes' }));
      // A sponsor's page says of its contacts in a place of their own.
      expect(await screen.findByText(page.said)).toBeInTheDocument();
      expect(sentPosts()).toContainEqual([
        '/api/v1/book/entries',
        { kind: page.kind, recordId: id, values: { [key]: typed }, shown: { [key]: before } },
      ]);
      await waitFor(() => expect(asked()).toBeGreaterThan(reads));
      await waitFor(() => expect(screen.getByRole('button', { name: 'Edit' })).toHaveFocus());
    },
  );

  it.each(PAGES.map((page) => [page.name, page] as const))(
    'of %s is not there for somebody who enters no records',
    async (_name, page) => {
      open(page, ['auditor']);
      await screen.findByRole('heading', { level: 1 });
      await waitFor(() => expect(sentRequests().map(([url]) => url)).toContain('/api/v1/auth/me'));
      await new Promise((done) => setTimeout(done, 20));
      expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull();
    },
  );
});
