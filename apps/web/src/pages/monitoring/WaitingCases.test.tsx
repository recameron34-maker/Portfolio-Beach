import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Principal, UnderwritingBatchBody, UnderwritingWaitingCase } from '@pb/contracts';
import { failing, mockApi, ok } from '../../test/api-mock.js';
import type { MockResponse } from '../../test/api-mock.js';
import { ID } from '../../test/fixtures.js';
import { refusalFixture, rolePrincipal, sentPosts } from '../../test/fixtures-valuations.js';
import { renderWithQuery } from '../../test/render.js';
import { UW_ID } from '../deal/underwriting.fixtures.js';
import { BOARD_ID, waitingFixture } from './fixtures.js';
import { WaitingCases } from './WaitingCases.js';

vi.mock('@tanstack/react-router', async () =>
  (await import('../../test/router-mock.js')).routerMock(),
);

/*
 * The base cases that wait for a second person, on Monitoring (docs/04 M9, docs/18 section 13):
 * listed with their figures, confirmed one by one or all at once.
 */

const WAITING = '/api/v1/underwriting-cases/waiting';
const BATCH = '/api/v1/underwriting-cases/batch-commands';

const meridian = waitingFixture();
const summit = waitingFixture({
  investmentNumber: 'INV-0002',
  companyName: 'Summit Care Group',
  case: {
    id: UW_ID.second,
    investmentId: ID.inv2,
    kind: 'correction',
    version: 2,
    exitMultiple: '10.500000',
    revisionReason: 'The multiple was misread',
    points: [],
    rowVersion: 3,
  },
});
const ashby = waitingFixture({
  investmentNumber: 'INV-0004',
  companyName: 'Ashby Field Services',
  held: 'no_source',
  case: { id: UW_ID.third, investmentId: BOARD_ID.inv4, source: noSource() },
});
function noSource(): UnderwritingWaitingCase['case']['source'] {
  return { document: null, page: null, locator: null, note: null };
}

/** The API over a list of cases: what a request confirms leaves the list, unless it is refused. */
function serve(
  cases: readonly UnderwritingWaitingCase[],
  { roles = ['approver'], refused }: { roles?: Principal['roles']; refused?: MockResponse } = {},
): void {
  let left = [...cases];
  mockApi({
    '/api/v1/auth/me': ok(rolePrincipal(roles)),
    [WAITING]: () => ok({ items: left }),
    [BATCH]: () => {
      if (refused !== undefined) return refused;
      const body = sentPosts().at(-1)?.[1] as UnderwritingBatchBody;
      const ids = body.cases.map(({ id }) => id);
      left = left.filter((one) => !ids.includes(one.case.id));
      return ok({ confirmed: body.cases.map((c) => ({ ...c, rowVersion: c.rowVersion + 1 })) });
    },
  });
}
const show = async (): Promise<HTMLElement> => {
  renderWithQuery(<WaitingCases />);
  return screen.findByTestId('waiting-cases');
};
const table = (): HTMLElement => screen.getByRole('table', { name: 'Base cases to confirm' });
const rowOf = (company: string): HTMLElement => {
  const row = within(table()).getByRole('link', { name: company }).closest('tr');
  if (row === null) throw new Error(`no row for ${company}`);
  return row;
};
const button = (name: string): HTMLElement => screen.getByRole('button', { name });
const said = (): HTMLElement => screen.getByTestId('waiting-cases-status');

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('the base cases that wait, on Monitoring', () => {
  it('takes no room when none waits', async () => {
    serve([]);
    const { container } = renderWithQuery(<WaitingCases />);
    await waitFor(() => expect(vi.mocked(globalThis.fetch)).toHaveBeenCalledTimes(2));
    expect(container).toBeEmptyDOMElement();
  });

  it('lists each with its figures, and opens its plan and its source under it', async () => {
    serve([meridian, summit]);
    const card = await show();
    expect(card).toHaveTextContent('Base cases to confirm2 waiting');
    expect(rowOf('Meridian Data Partners')).toHaveTextContent(
      'Meridian Data Partners INV-0001Beach Co-Invest Fund IJun 30, 2021Jun 30, 202611.0x2.50x20.0%4 plan datesBlake Okafor, Jul 6, 2021Confirm',
    );
    expect(screen.getByRole('link', { name: 'Summit Care Group' })).toHaveAttribute(
      'href',
      `/portfolio/${ID.inv2}/performance`,
    );
    expect(rowOf('Summit Care Group')).toHaveTextContent('Corrects the case of Jun 30, 2021');
    const plan = button('4 plan dates, Meridian Data Partners');
    expect(plan).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('table', { name: /^Plan of/ })).not.toBeInTheDocument();
    await userEvent.click(plan);
    expect(plan).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('table', { name: 'Plan of Meridian Data Partners' })).toHaveTextContent(
      'Dec 31, 2022$281.9M$66.4M$121.6M',
    );
    expect(
      screen.getByRole('table', { name: 'Source of the case of Meridian Data Partners' }),
    ).toHaveTextContent('SourceSponsor base case model at entry, held in the deal folder');
    await userEvent.click(button('Show every plan'));
    expect(
      screen.getByRole('table', { name: 'Source of the case of Summit Care Group' }),
    ).toHaveTextContent('Why it was made againThe multiple was misread');
    await userEvent.click(button('Hide every plan'));
    expect(screen.queryByRole('table', { name: /^Plan of/ })).not.toBeInTheDocument();
  });

  it('speaks of one plan when one case waits', async () => {
    serve([meridian]);
    await show();
    await userEvent.click(button('Show its plan'));
    expect(screen.getByRole('table', { name: 'Plan of Meridian Data Partners' })).toBeVisible();
    await userEvent.click(button('Hide its plan'));
    expect(screen.queryByRole('table', { name: /^Plan of/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /every plan/ })).not.toBeInTheDocument();
  });

  it('confirms beside the name on a phone, where the end of a row is out of sight', async () => {
    const original = globalThis.matchMedia;
    globalThis.matchMedia = ((query: string) => ({
      matches: query === '(max-width: 760px)',
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    })) as unknown as typeof globalThis.matchMedia;
    try {
      serve([meridian, ashby]);
      await show();
      expect(within(table()).getAllByRole('columnheader').at(-1)).toHaveTextContent('Entered by');
      const [first] = rowOf('Meridian Data Partners').querySelectorAll('td');
      expect(first).toContainElement(button('Confirm, Meridian Data Partners'));
      expect(rowOf('Ashby Field Services').querySelector('td')).toHaveTextContent(
        'Names no source',
      );
      await userEvent.click(button('Confirm, Meridian Data Partners'));
      await waitFor(() => expect(said()).toHaveTextContent('Meridian Data Partners is confirmed'));
    } finally {
      globalThis.matchMedia = original;
    }
  });

  it('confirms one as the version it showed, and leaves the others', async () => {
    serve([meridian, summit]);
    await show();
    await userEvent.click(button('Confirm, Summit Care Group'));
    await waitFor(() =>
      expect(said()).toHaveTextContent('The base case of Summit Care Group is confirmed (audited)'),
    );
    expect(sentPosts()).toEqual([
      [BATCH, { command: 'confirm', cases: [{ id: UW_ID.second, rowVersion: 3 }] }],
    ]);
    expect(said()).toHaveFocus();
    expect(screen.queryByRole('link', { name: 'Summit Care Group' })).not.toBeInTheDocument();
    expect(rowOf('Meridian Data Partners')).toBeInTheDocument();
    // One left to confirm has its own button, and needs no other.
    expect(screen.queryByRole('button', { name: /^Confirm all/ })).not.toBeInTheDocument();
  });

  it('asks once before it confirms all, and says when that is all there was', async () => {
    serve([meridian, summit]);
    await show();
    await userEvent.click(button('Confirm all 2'));
    const asked = await screen.findByRole('dialog', { name: 'Confirm all 2' });
    expect(asked).toHaveTextContent('Every one is recorded under your name');
    expect(asked).not.toHaveTextContent('left out');
    await userEvent.click(within(asked).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(button('Confirm all 2')).toHaveFocus());
    expect(sentPosts()).toEqual([]);
    await userEvent.click(button('Confirm all 2'));
    await userEvent.click(
      within(await screen.findByRole('dialog')).getByRole('button', { name: 'Confirm all 2' }),
    );
    await waitFor(() => expect(said()).toHaveTextContent('2 base cases confirmed (audited)'));
    expect(sentPosts()).toEqual([
      [
        BATCH,
        {
          command: 'confirm',
          cases: [
            { id: UW_ID.entry, rowVersion: 1 },
            { id: UW_ID.second, rowVersion: 3 },
          ],
        },
      ],
    ]);
    expect(screen.getByTestId('waiting-cases')).toHaveTextContent('No base case waits.');
    await waitFor(() => expect(said()).toHaveFocus());
  });

  it('leaves out what cannot be confirmed, and says what moves it on', async () => {
    serve([ashby, meridian, summit]);
    const card = await show();
    expect(rowOf('Ashby Field Services')).toHaveTextContent('Names no source');
    expect(
      screen.queryByRole('button', { name: 'Confirm, Ashby Field Services' }),
    ).not.toBeInTheDocument();
    expect(card).toHaveTextContent('1 names no source. Open the investment and edit the draft');
    await userEvent.click(button('Confirm 2 of 3'));
    const asked = await screen.findByRole('dialog');
    expect(asked).toHaveTextContent('1 of the list is left out. The list says why.');
    await userEvent.click(within(asked).getByRole('button', { name: 'Confirm 2 of 3' }));
    await waitFor(() => expect(said()).toHaveTextContent('2 base cases confirmed'));
    // What is left stays in sight, though the reader can confirm none of it.
    expect(rowOf('Ashby Field Services')).toHaveTextContent('Names no source');
  });

  it('says why nothing was confirmed, and keeps the list', async () => {
    serve([meridian, summit], {
      refused: {
        status: 412,
        body: {
          ...refusalFixture(422, 'underwriting_case: the record changed since it was read'),
          status: 412,
        },
      },
    });
    await show();
    await userEvent.click(button('Confirm, Meridian Data Partners'));
    await waitFor(() =>
      expect(said()).toHaveTextContent(
        'Nothing was confirmed: a base case changed since you opened this list.',
      ),
    );
    expect(rowOf('Meridian Data Partners')).toBeInTheDocument();
    expect(rowOf('Summit Care Group')).toBeInTheDocument();
  });

  it('is one line for a reader who confirms none, who may open it and has no buttons there', async () => {
    serve([waitingFixture({ held: 'role' }), { ...summit, held: 'role' }], { roles: ['viewer'] });
    const card = await show();
    expect(card).toHaveTextContent('2 waiting');
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    await userEvent.click(button('Show the list'));
    expect(rowOf('Meridian Data Partners')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Confirm/ })).not.toBeInTheDocument();
    await userEvent.click(button('Hide the list'));
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it('tells the person who entered them that somebody else confirms', async () => {
    serve([waitingFixture({ held: 'own_figures' }), { ...summit, held: 'own_figures' }], {
      roles: ['operations', 'deal_team'],
    });
    const card = await show();
    expect(card).toHaveTextContent('You entered the figures of all 2. A second person confirms');
    expect(card).not.toHaveTextContent('Take a second look');
    await userEvent.click(button('Show the list'));
    expect(rowOf('Meridian Data Partners')).toHaveTextContent('Entered by you');
  });

  it('says so when the list cannot be read', async () => {
    mockApi({ [WAITING]: failing(501, WAITING) });
    expect(await show()).toHaveTextContent('The base cases that wait');
  });
});
