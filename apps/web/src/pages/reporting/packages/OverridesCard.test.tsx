import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import { Button } from '@fluentui/react-components';
import userEvent from '@testing-library/user-event';
import type { Principal, ReportPackageDetail } from '@pb/contracts';
import type { MockResponse } from '../../../test/api-mock.js';
import { mockApi, ok } from '../../../test/api-mock.js';
import {
  CLIENT_ID,
  OVERRIDE_REASON,
  packageDetailFixture,
  packageOverrideFixture,
  PKG_PERSON,
  realizedDetailFixture,
} from '../../../test/fixtures-packages.js';
import { refusalFixture, rolePrincipal } from '../../../test/fixtures-valuations.js';
import { renderWithQuery } from '../../../test/render.js';
import { MISSING } from '../../../lib/format.js';
import { otherButtons } from '../../../test/downloads.js';
import { PackageDetailPage } from './PackageDetail.js';
import {
  OVERRIDES_FIRST,
  OVERRIDES_IN_FORCE,
  OVERRIDES_NEXT,
  OVERRIDES_NONE,
  OVERRIDES_WAITING,
} from './packages.js';

const params = vi.hoisted(() => ({ id: '' }));

vi.mock('@tanstack/react-router', async () => ({
  ...(await import('../../../test/router-mock.js')).routerMock(),
  useParams: () => ({ id: params.id }),
}));

const ME = '/api/v1/auth/me';
const detailPath = (id: string): string => `/api/v1/report-packages/${id}`;
/** The address of a box's override: the element is one path segment, its colon encoded. */
const boxPath = (id: string, ref: string): string =>
  `${detailPath(id)}/overrides/realization%3A${ref}`;

/** Investor relations entitled to the package's client. */
const IR: Principal = { ...rolePrincipal(['investor_relations']), clientIds: [CLIENT_ID.alpha] };

const WITHDRAWN = 'The sale agreement was terminated before signing.';
const SET_AT = '2025-08-15T11:00:00.000Z';

/**
 * Opens the package page as `me`. A read answers the package as the world holds it; a write to
 * the box of `ref` answers `write` and, when that is a package, the world holds it from then on.
 */
function open(
  me: Principal,
  detail: ReportPackageDetail,
  ref = 'INV-0001',
  write?: () => MockResponse,
): { detail: ReportPackageDetail } {
  const world = { detail };
  params.id = detail.id;
  mockApi({
    [ME]: ok(me),
    [detailPath(detail.id)]: () => ok(world.detail),
    [boxPath(detail.id, ref)]: () => {
      const answer = write?.() ?? { status: 500, body: null };
      if (answer.status === 200) world.detail = answer.body as ReportPackageDetail;
      return answer;
    },
  });
  renderWithQuery(<PackageDetailPage />);
  return world;
}

/**
 * The body rows of a table, each as the text of its cells. Hidden ones are read too: after a
 * dialog closes, jsdom may keep the page behind it out of the accessibility tree.
 */
function cellsOf(table: string): string[][] {
  return within(screen.getByRole('table', { name: table, hidden: true }))
    .getAllByRole('row', { hidden: true })
    .slice(1)
    .map((row) => [...row.querySelectorAll('th, td')].map((cell) => cell.textContent ?? ''));
}

const headersOf = (table: string): string[] =>
  within(screen.getByRole('table', { name: table }))
    .getAllByRole('columnheader')
    .map((th) => th.textContent ?? '');

/** Every override write the page sent: its method, body and the row version it named. */
const sent = (): { method: string | undefined; body: unknown; ifMatch: string | null }[] =>
  vi
    .mocked(globalThis.fetch)
    .mock.calls.filter(([input]) =>
      (typeof input === 'string' ? input : input instanceof URL ? input.href : input.url).includes(
        '/overrides/',
      ),
    )
    .map(([, init]) => ({
      method: init?.method,
      body: typeof init?.body === 'string' ? (JSON.parse(init.body) as unknown) : undefined,
      ifMatch: new Headers(init?.headers).get('if-match'),
    }));

const row = (name: string): HTMLElement =>
  within(screen.getByTestId('package-overrides')).getByRole('button', { name, hidden: true });

describe('the overrides of a reporting package (decision 0031, S24)', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('lists each position with its box as the latest generation wrote it and the override in force, with who, when and why', async () => {
    open(IR, realizedDetailFixture());
    const card = await screen.findByTestId('package-overrides');
    await waitFor(() => expect(row('Override, INV-0001 Meridian Data Partners')).toBeEnabled());
    expect(headersOf('Realization boxes')).toEqual([
      'Position',
      'In the files',
      'Override in force',
      'Set by',
      'Reason',
      'Actions',
    ]);
    expect(cellsOf('Realization boxes')).toEqual([
      ['INV-0001 Meridian Data Partners', 'Partial, outlook on record', 'None', '', '', 'Override'],
      [
        'INV-0002 Harbor Point Logistics',
        'Full, override',
        'Full',
        'Imogen Tavares, Aug 15, 2025 09:30:00 UTC',
        OVERRIDE_REASON,
        'Withdraw',
      ],
      [
        'INV-0003 Tidewater Analytics',
        `${MISSING} No outlook on record when the package was generated`,
        'None',
        '',
        '',
        'Override',
      ],
    ]);
    expect(card).toHaveTextContent('1 override in force');
    expect(card).toHaveTextContent(OVERRIDES_NEXT);
    // Nothing waits for the next generation, so nothing is said to be held back by it.
    expect(card).not.toHaveTextContent(OVERRIDES_WAITING);
    // A box with no outlook gives its reason under the placeholder, in sight.
    expect(within(card).getByText(/No outlook on record when the package/)).toHaveClass(
      'pb-cell-sub',
    );
    // Override and Withdraw are bordered buttons, the small secondary kind, not grey words.
    render(
      <Button size="small" appearance="secondary">
        Reference
      </Button>,
    );
    expect(row('Override, INV-0001 Meridian Data Partners').className).toBe(
      screen.getByRole('button', { name: 'Reference' }).className,
    );
    // The element is said in words: no identifier and no rule code reaches the page.
    expect(card.textContent).not.toMatch(/realization:|QA-[A-Z]+-\d+/);
  });

  it('says in one plain sentence that a box with no outlook on record is empty, before a value is chosen for it', async () => {
    open(IR, realizedDetailFixture());
    await waitFor(() => expect(row('Override, INV-0003 Tidewater Analytics')).toBeEnabled());
    await userEvent.click(row('Override, INV-0003 Tidewater Analytics'));
    expect(await screen.findByRole('dialog')).toHaveTextContent(
      'INV-0003 Tidewater Analytics: the box is empty (no outlook on record when the package was generated). The value you choose shows in the files from the next generation.',
    );
  });

  it('shows an approver, and investor relations of another client, the same boxes and reasons with nothing to press', async () => {
    const other: Principal = { ...IR, clientIds: [CLIENT_ID.beta] };
    for (const me of [rolePrincipal(['approver']), other]) {
      open(me, realizedDetailFixture());
      const card = await screen.findByTestId('package-overrides');
      // The header's commands answer the sign-in read: once they show, so would the card's.
      await waitFor(() => expect(screen.getByTestId('package-actions')).toBeInTheDocument());
      expect(headersOf('Realization boxes')).not.toContain('Actions');
      expect(otherButtons(card)).toEqual([]);
      expect(card).toHaveTextContent(OVERRIDE_REASON);
      cleanup();
      vi.restoreAllMocks();
    }
  });

  it('overrides a box with a value from the closed list and a reason, under the row version shown, and says it shows at the next generation', async () => {
    const before = realizedDetailFixture();
    const set = packageOverrideFixture({
      elementId: 'realization:INV-0001',
      reason: 'Sale agreed after the quarter end',
      setAt: SET_AT,
    });
    const after: ReportPackageDetail = {
      ...before,
      rowVersion: 5,
      overrides: [...before.overrides, set],
      changeLog: [
        ...before.changeLog,
        {
          at: SET_AT,
          by: PKG_PERSON.preparer,
          override: 'set',
          elementId: set.elementId,
          value: 'full',
        },
      ],
    };
    open(IR, before, 'INV-0001', () => ok(after));
    await waitFor(() => expect(row('Override, INV-0001 Meridian Data Partners')).toBeEnabled());
    await userEvent.click(row('Override, INV-0001 Meridian Data Partners'));
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent(
      'INV-0001 Meridian Data Partners: the box shows Partial, the outlook on record when the package was generated.',
    );
    expect(dialog).toHaveTextContent('no file shows it');
    await userEvent.click(within(dialog).getByRole('combobox', { name: /Realization/ }));
    expect((await screen.findAllByRole('option')).map((option) => option.textContent)).toEqual([
      'None expected',
      'Partial',
      'Full',
    ]);
    await userEvent.click(screen.getByRole('option', { name: 'Full' }));
    await userEvent.type(
      within(dialog).getByRole('textbox', { name: /Reason/ }),
      'Sale agreed after the quarter end',
    );
    await userEvent.click(within(dialog).getByRole('button', { name: 'Override' }));
    await waitFor(() =>
      expect(sent()).toEqual([
        {
          method: 'PUT',
          body: { value: 'full', reason: 'Sale agreed after the quarter end' },
          ifMatch: '"4"',
        },
      ]),
    );
    expect(
      await within(screen.getByTestId('package-action-status')).findByText(
        /^INV-0001 Meridian Data Partners: the realization box shows Full from the next generation/,
      ),
    ).toHaveClass('pb-notice-good');
    expect(cellsOf('Realization boxes')[0]).toEqual([
      'INV-0001 Meridian Data Partners',
      'Partial, outlook on record',
      'Full, from the next generation',
      'Imogen Tavares, Aug 15, 2025 11:00:00 UTC',
      'Sale agreed after the quarter end',
      'Withdraw',
    ]);
    // Now a change waits for the next generation, and the card says what it holds back.
    expect(screen.getByTestId('package-overrides-next')).toHaveTextContent(
      `${OVERRIDES_NEXT} ${OVERRIDES_WAITING}`,
    );
  });

  it('withdraws an override with a reason, and the box shows the outlook on record from the next generation', async () => {
    const before = realizedDetailFixture();
    const withdrawn = {
      ...before.overrides[0]!,
      withdrawn: { by: PKG_PERSON.preparer, at: SET_AT, reason: WITHDRAWN },
    };
    const after: ReportPackageDetail = {
      ...before,
      rowVersion: 5,
      overrides: [withdrawn],
      changeLog: [
        ...before.changeLog,
        {
          at: SET_AT,
          by: PKG_PERSON.preparer,
          override: 'withdraw',
          elementId: withdrawn.elementId,
          value: 'full',
        },
      ],
    };
    open(IR, before, 'INV-0002', () => ok(after));
    await waitFor(() => expect(row('Withdraw, INV-0002 Harbor Point Logistics')).toBeEnabled());
    await userEvent.click(row('Withdraw, INV-0002 Harbor Point Logistics'));
    const dialog = await screen.findByRole('dialog');
    // A withdrawal takes a reason alone: the box goes back to the outlook on record.
    expect(within(dialog).queryByRole('combobox')).toBeNull();
    expect(dialog).toHaveTextContent(
      'the box shows the outlook on record from the next generation',
    );
    await userEvent.type(within(dialog).getByRole('textbox', { name: /Reason/ }), WITHDRAWN);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Withdraw' }));
    await waitFor(() =>
      expect(sent()).toEqual([{ method: 'DELETE', body: { reason: WITHDRAWN }, ifMatch: '"4"' }]),
    );
    await waitFor(() =>
      expect(cellsOf('Realization boxes')[1]?.slice(1, 3)).toEqual([
        'Full, override',
        'None, from the next generation',
      ]),
    );
  });

  it('says in plain words why an override was refused, and reads the package again', async () => {
    open(IR, realizedDetailFixture(), 'INV-0001', () => ({
      status: 409,
      body: refusalFixture(409, 'report_override: set is not allowed from Set'),
    }));
    await waitFor(() => expect(row('Override, INV-0001 Meridian Data Partners')).toBeEnabled());
    await userEvent.click(row('Override, INV-0001 Meridian Data Partners'));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('combobox', { name: /Realization/ }));
    await userEvent.click(await screen.findByRole('option', { name: 'Full' }));
    await userEvent.type(within(dialog).getByRole('textbox', { name: /Reason/ }), OVERRIDE_REASON);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Override' }));
    expect(
      await within(screen.getByTestId('package-action-status')).findByText(
        'Override, INV-0001 Meridian Data Partners: This box already has an override in force, so nothing was done. Withdraw it first to set another.',
      ),
    ).toHaveClass('pb-notice-bad');
  });

  it('says before the first generation that the boxes are those of the positions it finds', async () => {
    open(IR, packageDetailFixture());
    const card = await screen.findByTestId('package-overrides');
    expect(card).toHaveTextContent('Not generated yet');
    expect(card).toHaveTextContent(OVERRIDES_FIRST);
    expect(within(card).queryByRole('table')).toBeNull();
  });

  it('lists read only the overrides in force once the package has left QA, or says there were none', async () => {
    open(IR, { ...realizedDetailFixture(), state: 'InReview' });
    const card = await screen.findByTestId('package-overrides');
    await waitFor(() => expect(screen.getByTestId('package-actions')).toBeInTheDocument());
    expect(headersOf('Overrides in force')).toEqual([
      'Position',
      'In the files',
      'Override in force',
      'Set by',
      'Reason',
    ]);
    expect(cellsOf('Overrides in force')).toEqual([
      [
        'INV-0002 Harbor Point Logistics',
        'Full, override',
        'Full',
        'Imogen Tavares, Aug 15, 2025 09:30:00 UTC',
        OVERRIDE_REASON,
      ],
    ]);
    expect(otherButtons(card)).toEqual([]);
    cleanup();
    vi.restoreAllMocks();
    open(IR, { ...realizedDetailFixture(), state: 'Approved', overrides: [] });
    const none = await screen.findByTestId('package-overrides');
    expect(none).toHaveTextContent('No overrides');
    // Where the deck's outlooks came from, and when an override could have been set.
    expect(none).toHaveTextContent(OVERRIDES_NONE);
  });

  it('says the package must be generated again after an override on a dropped position is withdrawn, which leaves no row', async () => {
    // The latest generation no longer held INV-0009; its override was withdrawn after it. No box
    // is marked for the next generation, but the rules still refuse the override of failed
    // checks and the submission until the package is generated again.
    const before = realizedDetailFixture();
    const dropped = packageOverrideFixture({
      elementId: 'realization:INV-0009',
      value: 'partial',
      setAt: SET_AT,
      withdrawn: { by: PKG_PERSON.preparer, at: SET_AT, reason: WITHDRAWN },
    });
    open(IR, {
      ...before,
      overrides: [...before.overrides, dropped],
      changeLog: [
        ...before.changeLog,
        {
          at: SET_AT,
          by: PKG_PERSON.preparer,
          override: 'withdraw',
          elementId: dropped.elementId,
          value: 'partial',
        },
      ],
    });
    const next = await screen.findByTestId('package-overrides-next');
    expect(cellsOf('Realization boxes').map((cells) => cells[0])).not.toContain('INV-0009');
    expect(next).toHaveTextContent(`${OVERRIDES_NEXT} ${OVERRIDES_WAITING}`);
  });

  it('marks an override in force that no file shows, and never says that the files carry it', async () => {
    // QA-OVR-01 failed on an override whose position the latest generation no longer held, and an
    // approver overrode the failed checks: the override is still in force, and in no file.
    const dropped = packageOverrideFixture({
      elementId: 'realization:INV-0009',
      value: 'partial',
      setAt: SET_AT,
    });
    open(IR, {
      ...realizedDetailFixture(),
      state: 'Approved',
      overrides: [packageOverrideFixture(), dropped],
    });
    const card = await screen.findByTestId('package-overrides');
    await waitFor(() => expect(screen.getByTestId('package-actions')).toBeInTheDocument());
    expect(card).toHaveTextContent(OVERRIDES_IN_FORCE);
    expect(card).not.toHaveTextContent('carried into its files');
    expect(cellsOf('Overrides in force')).toEqual([
      [
        'INV-0002 Harbor Point Logistics',
        'Full, override',
        'Full',
        'Imogen Tavares, Aug 15, 2025 09:30:00 UTC',
        OVERRIDE_REASON,
      ],
      [
        'INV-0009',
        `${MISSING} Not among the positions of the latest generation`,
        'Partial, not in the files',
        'Imogen Tavares, Aug 15, 2025 11:00:00 UTC',
        OVERRIDE_REASON,
      ],
    ]);
    expect(card).toHaveTextContent('2 overrides in force');
  });
});
