import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from '@tanstack/react-router';
import type { AnyRouter } from '@tanstack/react-router';
import type { BookRecord } from '@pb/contracts';
import { setCredential } from '../../app/session.js';
import { mockBookApi } from '../../test/book-api.js';
import { renderWithQuery } from '../../test/render.js';
import { RecordPanel } from './RecordPanel.js';

/* Where a record came from leads to the document it was read from, at its page, and nothing typed
   in the panel is lost on the way there (decision 0041, D24). */

const DOCUMENT = 'd0000000-0000-4000-8000-000000000001';
const SPONSOR: BookRecord = {
  id: 'd0000000-0000-4000-8000-000000000002',
  title: 'Sample Harbor Partners',
  values: { sponsor: 'Sample Harbor Partners' },
  source: 'Harbor VI.pdf, page 2',
  updatedAt: '2025-08-19T12:00:00.000Z',
};
const onClosed = vi.fn();

/** The panel on a page of its own, beside the page of a document. */
async function open(document: BookRecord['document']): Promise<AnyRouter> {
  const root = createRootRoute();
  const router = createRouter({
    routeTree: root.addChildren([
      createRoute({
        getParentRoute: () => root,
        path: '/',
        component: () => (
          <RecordPanel
            kind="sponsor"
            record={{ ...SPONSOR, ...(document === undefined ? {} : { document }) }}
            onSaid={() => undefined}
            onClosed={onClosed}
          />
        ),
      }),
      createRoute({
        getParentRoute: () => root,
        path: '/documents/$id',
        component: () => <h1>The document</h1>,
      }),
    ]),
    history: createMemoryHistory({ initialEntries: ['/'] }),
  });
  renderWithQuery(<RouterProvider router={router as never} />);
  await screen.findByRole('dialog');
  return router;
}
const source = (): HTMLElement => screen.getByRole('link', { name: 'Harbor VI.pdf, page 2' });

beforeEach(() => {
  setCredential('ops.one');
  mockBookApi();
  onClosed.mockReset();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('where a record came from', () => {
  it('leads to the document it was read from, at its page', async () => {
    const router = await open({ id: DOCUMENT, page: 2 });
    expect(source()).toHaveAttribute('href', `/documents/${DOCUMENT}?page=2`);
    await userEvent.click(source());
    expect(await screen.findByRole('heading', { name: 'The document' })).toBeInTheDocument();
    expect(router.state.location.href).toBe(`/documents/${DOCUMENT}?page=2`);
  });

  it('leads to the document alone when it was a sheet of it', async () => {
    await open({ id: DOCUMENT, page: null });
    expect(source()).toHaveAttribute('href', `/documents/${DOCUMENT}`);
  });

  it('is words alone where no document is kept, or not for this person', async () => {
    await open(undefined);
    expect(screen.getByText('Harbor VI.pdf, page 2')).toBeInTheDocument();
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('asks before it leaves something typed behind, but not for a tab of its own', async () => {
    const router = await open({ id: DOCUMENT, page: 2 });
    const panel = screen.getByRole('dialog');
    const name = within(panel).getByRole('combobox', { name: /^Name/ });
    await userEvent.type(name, ' II');
    await userEvent.click(source());
    expect(screen.getByTestId('panel-refusal')).toHaveTextContent('What you typed is not saved.');
    expect(router.state.location.pathname).toBe('/');
    await userEvent.click(within(panel).getByRole('button', { name: 'Keep typing' }));
    await waitFor(() => expect(screen.getByTestId('panel-refusal')).toBeEmptyDOMElement());
    const user = userEvent.setup();
    await user.keyboard('{Control>}');
    await user.click(source());
    await user.keyboard('{/Control}');
    expect(screen.getByTestId('panel-refusal')).toBeEmptyDOMElement();
    expect(name).toHaveValue('Sample Harbor Partners II');
  });
});
