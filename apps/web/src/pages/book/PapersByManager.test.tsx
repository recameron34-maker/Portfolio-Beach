import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Principal } from '@pb/contracts';
import { setCredential } from '../../app/session.js';
import { mockBookApi } from '../../test/book-api.js';
import type { BookApi } from '../../test/book-api.js';
import { downloadOf, shownTable } from '../../test/downloads.js';
import {
  CLOSING,
  inUseLabel,
  LABELLED,
  labelOf,
  offLabel,
  papersByManagerFixture,
  trialOf,
} from '../../test/fixtures-labels.js';
import { renderWithQuery } from '../../test/render.js';
import { differences } from '../../test/same-table.js';
import { PapersByManagerPage } from './PapersByManager.js';

/* Papers by manager (docs/18 section 29, decision 0041 D41): what needed a hand, what is remembered. */

vi.mock('@tanstack/react-router', async () =>
  (await import('../../test/router-mock.js')).routerMockWithSearch(),
);

const AT = '/api/v1/data/labels';
const APPROVER: Principal['roles'] = ['approver'];

async function show(
  roles: Principal['roles'] = APPROVER,
  others: Record<string, unknown> = { [AT]: papersByManagerFixture() },
): Promise<{ api: BookApi; others: Record<string, unknown> }> {
  const api = mockBookApi({ roles, others });
  renderWithQuery(<PapersByManagerPage />);
  await screen.findByRole('heading', { level: 1 });
  return { api, others };
}
const line = (id: string): HTMLElement => screen.getByTestId(`label-${id}`);
const buttonsOf = (at: HTMLElement): (string | null)[] =>
  within(at)
    .queryAllByRole('button')
    .map((button) => button.textContent);
const linksOf = (at: HTMLElement): [string | null, string | null][] =>
  within(at)
    .getAllByRole('link')
    .map((link) => [link.textContent, link.getAttribute('href')]);
const status = (): HTMLElement => screen.getByTestId('labels-status');
/** The last step that was sent, with the state it was taken from. */
function sent(): { path: string; body: unknown; ifMatch: string | null } {
  const [input, init] = vi
    .mocked(globalThis.fetch)
    .mock.calls.filter(([, one]) => one?.method === 'POST')
    .at(-1)!;
  return {
    path: input as string,
    body: JSON.parse(init?.body as string) as unknown,
    ifMatch: new Headers(init?.headers).get('if-match'),
  };
}
const refusal = (code: number, detail: string): { status: number; body: unknown } => ({
  status: code,
  body: { type: 'about:blank', title: 'Refused', status: code, detail, request_id: 'test' },
});

beforeEach(() => setCredential('head.one'));
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  window.sessionStorage.clear();
});

describe('Papers by manager', () => {
  it('says how much of the papers needed a hand, by manager and kind, and takes the list away', async () => {
    await show();
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Papers by manager');
    expect(screen.getByTestId('labels-lead')).toHaveTextContent(
      '1,205 papers of 2 managers filled 6,048 fields, 4 of them by hand.',
    );
    const table = screen.getByRole('table', { name: 'Papers by manager' });
    expect(
      within(table)
        .getAllByRole('row')
        .map((row) => [...row.children].map((cell) => cell.textContent).join(' | ')),
    ).toEqual([
      'Manager | Kind of paper | Papers | Fields filled | By hand | Which',
      'Example Growth Partners | Capital account statement | 5 | 48 | 4 | Closing balance (3), Unfunded',
      'Sample Harvest Capital | Capital call notice | 1,200 | 6,000 | 0 | ',
    ]);
    expect(linksOf(table)[0]).toEqual([
      'Example Growth Partners',
      `/sponsors/${LABELLED.growth.id}`,
    ]);
    const { file } = await downloadOf('Papers by manager');
    expect(differences(shownTable('Papers by manager'), file)).toEqual([]);
  });

  it('puts a label that waits before the table, with what came of trying it and where it was seen', async () => {
    await show();
    expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual([
      'Waits for an approver1 label',
      'What needed a hand',
      'Remembered1 label',
    ]);
    const waiting = line(LABELLED.waiting);
    expect(waiting).toHaveTextContent('"Your interest stands at" is read as Closing balance');
    expect(waiting).toHaveTextContent('Waits for an approver');
    expect(waiting).toHaveTextContent('Tried on 5 papers of this manager');
    expect(waiting).toHaveTextContent('Proposed by Robin Sample, Jul 14, 2026');
    expect(linksOf(waiting)).toEqual([
      ['Example Growth Partners', `/sponsors/${LABELLED.growth.id}`],
      ['Growth IV June, page 2', `/documents/${LABELLED.june}?page=2`],
    ]);
  });

  it('names the papers it would give a figure on that is not on record, to be looked at first', async () => {
    const more = [
      { documentId: LABELLED.march, title: 'Growth IV March', page: 1, field: CLOSING },
      { documentId: LABELLED.older, title: 'Growth IV 2024', page: null, field: CLOSING },
    ];
    await show(APPROVER, {
      [AT]: papersByManagerFixture({
        labels: [labelOf({ trial: trialOf({ more, moreHidden: 2 }) })],
      }),
    });
    const waiting = line(LABELLED.waiting);
    expect(waiting).toHaveTextContent(
      'It would also give a figure that is not on record. Look at each before you put it in use:',
    );
    expect(
      within(waiting)
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual(['Closing balance on Growth IV March, page 1', 'Closing balance on Growth IV 2024']);
    expect(waiting).toHaveTextContent('on 2 papers you may not open.');
  });

  it('is put in use by an approver, from the state they looked at', async () => {
    const { others } = await show();
    expect(buttonsOf(line(LABELLED.waiting))).toEqual(['Put it in use', 'Turn it down']);
    const approved = labelOf({ state: 'in_use', decidedBy: LABELLED.me, rowVersion: 2 });
    others[`/api/v1/remembered-labels/${LABELLED.waiting}/commands`] = approved;
    others[AT] = papersByManagerFixture({ labels: [approved, inUseLabel(), offLabel()] });
    await userEvent.click(
      screen.getByRole('button', {
        name: 'Put it in use, "Your interest stands at" for Example Growth Partners',
      }),
    );
    await waitFor(() =>
      expect(status()).toHaveTextContent(
        '"Your interest stands at" for Example Growth Partners is in use. The next paper is read by it.',
      ),
    );
    expect(sent()).toEqual({
      path: `/api/v1/remembered-labels/${LABELLED.waiting}/commands`,
      body: { command: 'approve' },
      ifMatch: '"1"',
    });
    await waitFor(() => expect(screen.queryByTestId('labels-waiting')).toBeNull());
    expect(within(screen.getByTestId('labels-remembered')).getByText('2 labels')).toBeVisible();
  });

  it('is turned down with a reason, which stays with it', async () => {
    const { others } = await show();
    others[`/api/v1/remembered-labels/${LABELLED.waiting}/commands`] = labelOf({ state: 'off' });
    await userEvent.click(screen.getByRole('button', { name: /^Turn it down/ }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('Your reason stays with it');
    await userEvent.type(within(dialog).getByRole('textbox'), 'It is for one year alone');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Turn it down' }));
    await waitFor(() => expect(status()).toHaveTextContent('was turned down.'));
    expect(sent().body).toEqual({
      command: 'turn_down',
      reason: 'It is for one year alone',
    });
  });

  it('says why a step was refused, and what to do when somebody was first', async () => {
    const { api } = await show();
    const command = /remembered-labels/;
    const why =
      '"Your interest stands at" cannot be put in use: a paper on record would be read otherwise than it was approved.';
    api.once(command, () => refusal(422, why));
    await userEvent.click(screen.getByRole('button', { name: /^Put it in use/ }));
    await waitFor(() => expect(status()).toHaveTextContent(why));
    api.once(command, () => refusal(412, 'stale'));
    await userEvent.click(screen.getByRole('button', { name: /^Put it in use/ }));
    await waitFor(() => expect(status()).toHaveTextContent('Someone changed this label first'));
  });

  it('offers operations what is theirs: to take one out of use, and to take back their own', async () => {
    await show(['operations'], {
      [AT]: papersByManagerFixture({
        labels: [
          labelOf({ proposedBy: LABELLED.me }),
          labelOf({ id: LABELLED.march, label: 'Our holding' }),
          inUseLabel(),
        ],
      }),
    });
    expect(buttonsOf(line(LABELLED.waiting))).toEqual(['Turn it down']);
    expect(buttonsOf(line(LABELLED.march))).toEqual([]);
    expect(buttonsOf(line(LABELLED.inUse))).toEqual(['Switch it off']);
  });

  it('keeps those that are out of use out of the way, with why they are', async () => {
    await show();
    expect(screen.queryByTestId(`label-${LABELLED.off}`)).toBeNull();
    await userEvent.click(screen.getByText('1 label not in use'));
    const off = await screen.findByTestId(`label-${LABELLED.off}`);
    expect(off).toHaveTextContent('Why: It stands over what was sent in the year since July');
    expect(buttonsOf(off)).toEqual(['Use it again']);
  });

  it('says what will stand here while no paper is on record, and where to start', async () => {
    await show(APPROVER, { [AT]: { papers: [], labels: [] } });
    expect(screen.getByTestId('labels-empty')).toHaveTextContent(
      'Nothing on record was read from a paper yet',
    );
    expect(screen.queryByRole('table')).toBeNull();
  });

  it('says that nothing is remembered yet, and where that begins', async () => {
    await show(APPROVER, { [AT]: papersByManagerFixture({ labels: [] }) });
    expect(screen.getByTestId('labels-remembered')).toHaveTextContent('No label is in use.');
    expect(screen.queryByTestId('labels-waiting')).toBeNull();
  });

  it('says so when it cannot be read', async () => {
    mockBookApi({ roles: APPROVER }).fail(/data\/labels/, 'The service is down');
    renderWithQuery(<PapersByManagerPage />);
    expect(await screen.findByTestId('error-state')).toHaveTextContent('The service is down');
  });
});
