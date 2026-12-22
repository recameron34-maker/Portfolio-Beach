import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import { Button } from '@fluentui/react-components';
import userEvent from '@testing-library/user-event';
import { IDEMPOTENCY_KEY_HEADER } from '@pb/contracts';
import type { Principal, ProblemDetails, ReportPackageDetail } from '@pb/contracts';
import { PACKAGE_POSITIONS_PROBLEM, PACKAGE_POSITIONS_UNREAD } from '@pb/workflows';
import type { MockResponse } from '../../../test/api-mock.js';
import { mockApi, ok } from '../../../test/api-mock.js';
import {
  generatedDetailFixture,
  overriddenDetailFixture,
  packageContentFixture,
  packageDetailFixture,
  packageFileFixture,
  PKG_ID,
  PKG_PERSON,
} from '../../../test/fixtures-packages.js';
import { refusalFixture, rolePrincipal } from '../../../test/fixtures-valuations.js';
import { renderWithQuery } from '../../../test/render.js';
import { PackageDetailPage } from './PackageDetail.js';
import { EXPLANATION_PROBLEM } from './packages.js';

const params = vi.hoisted(() => ({ id: '' }));

vi.mock('@tanstack/react-router', async () => ({
  ...(await import('../../../test/router-mock.js')).routerMock(),
  useParams: () => ({ id: params.id }),
}));

const ME = '/api/v1/auth/me';
const detailPath = (id: string): string => `/api/v1/report-packages/${id}`;
const commandPath = (id: string): string => `${detailPath(id)}/commands`;

type Roles = Principal['roles'];

/** What the page reads: `detail` is answered to every read, so a test can move the package behind the page. */
interface World {
  detail: ReportPackageDetail;
}

/**
 * Opens the package page as `roles`. A read answers the package as the world holds it at that
 * moment, and a command answers `command`.
 */
function open(roles: Roles, detail: ReportPackageDetail, command?: MockResponse): World {
  const world: World = { detail };
  params.id = detail.id;
  mockApi({
    [ME]: ok(rolePrincipal(roles)),
    [detailPath(detail.id)]: () => ok(world.detail),
    ...(command === undefined ? {} : { [commandPath(detail.id)]: command }),
  });
  renderWithQuery(<PackageDetailPage />);
  return world;
}

/** The address of a request the page sent through the fetch spy. */
const urlOf = (input: RequestInfo | URL): string =>
  typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;

interface SentCommand {
  body: unknown;
  ifMatch: string | null;
  keyed: boolean;
}

/** Every command the page sent: its body, the row version it named and whether it carried a key. */
function sentCommands(): SentCommand[] {
  return vi
    .mocked(globalThis.fetch)
    .mock.calls.filter(
      ([input, init]) => urlOf(input).endsWith('/commands') && init?.method === 'POST',
    )
    .map(([, init]) => {
      const headers = new Headers(init?.headers);
      return {
        body: typeof init?.body === 'string' ? (JSON.parse(init.body) as unknown) : undefined,
        ifMatch: headers.get('if-match'),
        keyed: (headers.get(IDEMPOTENCY_KEY_HEADER) ?? '').length >= 8,
      };
    });
}

/** How many times the page read the package. */
const reads = (id: string): number =>
  vi
    .mocked(globalThis.fetch)
    .mock.calls.filter(
      ([input, init]) => urlOf(input) === detailPath(id) && (init?.method ?? 'GET') === 'GET',
    ).length;

/** The buttons of the gate as [name, why it is disabled or null when it is live]. */
function buttons(): [string, string | null][] {
  const actions = screen.queryByTestId('package-actions');
  if (actions === null) return [];
  return within(actions)
    .getAllByRole('button', { hidden: true })
    .map((b) => [
      b.textContent ?? '',
      (b as HTMLButtonElement).disabled ? (b.getAttribute('title') ?? 'disabled') : null,
    ]);
}

/**
 * A button of the gate. Hidden ones are looked at too: after a dialog closes, jsdom may keep the
 * page behind it out of the accessibility tree (a browser lifts that on the focus event).
 */
const button = (name: string): HTMLElement =>
  within(screen.getByTestId('package-actions')).getByRole('button', { name, hidden: true });

/** The one status region of the page, by test id: after a dialog closes jsdom may keep it out of the accessibility tree. */
const status = (): HTMLElement => screen.getByTestId('package-action-status');

const refusal = (status: 403 | 409 | 422, detail: string): MockResponse => ({
  status,
  body: refusalFixture(status, detail),
});

const STALE: ProblemDetails = {
  type: 'https://portfolio-beach.example/problems/precondition-failed',
  title: 'Precondition failed',
  status: 412,
  detail: 'The record changed since it was read',
  request_id: 'test',
};

/* The package at each step of the gate. */
const draft = (): ReportPackageDetail =>
  packageDetailFixture({ id: PKG_ID.failed, basis: 'gross', label: 'final' });
const failed = (): ReportPackageDetail => generatedDetailFixture();
const passed = (): ReportPackageDetail => overriddenDetailFixture();
const inReview = (): ReportPackageDetail =>
  overriddenDetailFixture({ state: 'InReview', rowVersion: 5 });
const approved = (): ReportPackageDetail =>
  overriddenDetailFixture({
    state: 'Approved',
    reviewer: PKG_PERSON.approver,
    approvedAt: '2025-08-18T14:05:00.000Z',
    contentHash: 'a1b2c3d4'.repeat(8),
    rowVersion: 6,
  });
const released = (): ReportPackageDetail => ({
  ...approved(),
  state: 'Released',
  releasedBy: PKG_PERSON.operations,
  releasedAt: '2025-08-19T08:30:00.000Z',
  rowVersion: 7,
});

/** The prior quarter was released and two begin NAVs differ from it: both tie-outs fail unexplained. */
function tieOutBreak(explanations: Record<string, string> = {}): ReportPackageDetail {
  const content = packageContentFixture({
    status: 'preliminary',
    priorRelease: { endNav: { 'INV-0001': '11500000', 'INV-0002': '4300000' }, explanations },
  });
  return generatedDetailFixture(
    { label: 'preliminary', tieOutExplanations: explanations },
    content,
  );
}

const IR = 'Needs investor relations';
const APPROVER = 'Needs approver';

describe('the commands of the release gate, by role and state', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  const cases: [string, () => ReportPackageDetail, Roles, [string, string | null][]][] = [
    ['a draft to investor relations', draft, ['investor_relations'], [['Generate', null]]],
    ['a draft to an approver', draft, ['approver'], [['Generate', IR]]],
    [
      'a failed QA to investor relations',
      failed,
      ['investor_relations'],
      [
        ['Regenerate', null],
        ['Override QA', APPROVER],
      ],
    ],
    [
      'a failed QA to an approver',
      failed,
      ['approver'],
      [
        ['Regenerate', IR],
        ['Override QA', null],
      ],
    ],
    // The way back (D18) is shown only to whoever may take it, after the step that moves on.
    [
      'a passed QA to investor relations',
      passed,
      ['investor_relations'],
      [
        ['Submit', null],
        ['Send back', null],
      ],
    ],
    [
      'a passed QA to an approver',
      passed,
      ['approver'],
      [
        ['Submit', IR],
        ['Send back', null],
      ],
    ],
    [
      'a package in review to an approver',
      inReview,
      ['approver'],
      [
        ['Approve', null],
        ['Send back', null],
      ],
    ],
    [
      'a package in review to investor relations',
      inReview,
      ['investor_relations'],
      [['Approve', APPROVER]],
    ],
    ['an approved package to operations', approved, ['operations'], [['Release', null]]],
    [
      'an approved package to investor relations',
      approved,
      ['investor_relations'],
      [['Release', null]],
    ],
    [
      'an approved package to an approver',
      approved,
      ['approver'],
      [
        ['Release', 'Needs investor relations or operations'],
        ['Send back', null],
      ],
    ],
    // The deal team and the auditor read a package and move nothing.
    [
      'a failed QA to the deal team',
      failed,
      ['deal_team'],
      [
        ['Regenerate', IR],
        ['Override QA', APPROVER],
      ],
    ],
    ['a package in review to an auditor', inReview, ['auditor'], [['Approve', APPROVER]]],
    [
      'an approved package to an auditor',
      approved,
      ['auditor'],
      [['Release', 'Needs investor relations or operations']],
    ],
  ];

  it.each(cases)(
    'offers %s its next step, or names the role it needs',
    async (_n, at, roles, expected) => {
      open(roles, at());
      await screen.findByTestId('package-gate');
      // The roles arrive with the signed-in person: until then every button names the role it needs.
      await waitFor(() => expect(buttons()).toEqual(expected));
    },
  );

  it('says in words under a blocked command which role it needs, and the button points to it', async () => {
    open(['investor_relations'], failed());
    await waitFor(() =>
      expect(buttons()).toEqual([
        ['Regenerate', null],
        ['Override QA', APPROVER],
      ]),
    );
    const actions = screen.getByTestId('package-actions');
    expect(within(actions).getByText(APPROVER)).toHaveClass('pb-command-reason');
    expect(button('Override QA')).toHaveAccessibleDescription(APPROVER);
    expect(button('Regenerate')).not.toHaveAttribute('aria-describedby');
  });

  it('draws Send back as the other commands are, a bordered button, never as bare words', async () => {
    open(['approver'], inReview());
    await waitFor(() =>
      expect(buttons()).toEqual([
        ['Approve', null],
        ['Send back', null],
      ]),
    );
    render(
      <Button size="small" appearance="secondary">
        Reference
      </Button>,
    );
    expect(button('Send back').className).toBe(
      screen.getByRole('button', { name: 'Reference' }).className,
    );
  });

  it('offers nothing on a released package: it is read only for every role', async () => {
    for (const roles of [['investor_relations'], ['approver'], ['operations']] as Roles[]) {
      open(roles, released());
      const gate = await screen.findByTestId('package-gate');
      expect(screen.getByTestId('package-next')).toHaveTextContent(
        'Released packages are read only',
      );
      expect(screen.queryByTestId('package-actions')).not.toBeInTheDocument();
      expect(within(gate).queryByRole('button')).not.toBeInTheDocument();
      cleanup();
      vi.restoreAllMocks();
    }
  });

  it('offers nothing while the checks have not answered: their outcome is for the system to state', async () => {
    open(['investor_relations', 'approver', 'operations'], {
      ...failed(),
      state: 'Generated',
      findings: [],
      qa: { runNo: null, findings: 0, failed: 0, overridden: 0 },
    });
    await screen.findByTestId('package-gate');
    expect(screen.queryByTestId('package-actions')).not.toBeInTheDocument();
  });
});

describe('moving a package through the gate', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('generates a draft under the row version it shows, and then shows what the checks found', async () => {
    const world = open(['investor_relations'], draft(), ok(failed()));
    await waitFor(() => expect(button('Generate')).toBeEnabled());
    // Every read after the command answers the package as the command left it.
    world.detail = failed();
    await userEvent.click(button('Generate'));
    expect(
      await within(status()).findByText(
        'Client Alpha Pension, Q2 2025, gross, version 1 is now QA failed: 1 of 27 checks failed in run 1 (audited)',
      ),
    ).toHaveClass('pb-notice-good');
    expect(sentCommands()).toEqual([
      { body: { command: 'generate' }, ifMatch: '"1"', keyed: true },
    ]);
    // The page is the answer: the state, the failed check and the next steps.
    expect(within(screen.getByTestId('package-banner')).getByText('QA failed')).toBeInTheDocument();
    expect(screen.getByRole('table', { name: 'Checks' })).toHaveTextContent('Expected');
    expect(buttons()).toEqual([
      ['Regenerate', null],
      ['Override QA', APPROVER],
    ]);
    const log = screen.getByRole('list', { name: 'Actions this session' });
    expect(within(log).getByRole('listitem')).toHaveTextContent(/^Done.*is now QA failed/);
  });

  it('carries the row version of the answer on the next command: a generation moves it by two', async () => {
    const regenerated: ReportPackageDetail = { ...failed(), rowVersion: 5 };
    const world = open(['investor_relations'], draft(), ok(failed()));
    await waitFor(() => expect(button('Generate')).toBeEnabled());
    // Every read after the command answers the package as the command left it.
    world.detail = failed();
    await userEvent.click(button('Generate'));
    await within(status()).findByText(/is now QA failed/);
    world.detail = regenerated;
    // The label check failed, not a tie-out: a regeneration has nothing to ask.
    await userEvent.click(button('Regenerate'));
    await waitFor(() => expect(sentCommands()).toHaveLength(2));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(sentCommands()[1]).toEqual({
      body: { command: 'regenerate' },
      ifMatch: '"3"',
      keyed: true,
    });
  });

  it('submits, approves and releases, each under the row version the page shows', async () => {
    const steps: [Roles, ReportPackageDetail, string, ReportPackageDetail, string][] = [
      [['investor_relations'], passed(), 'Submit', inReview(), 'is now In review (audited)'],
      [['approver'], inReview(), 'Approve', approved(), 'is now Approved (audited)'],
      [['operations'], approved(), 'Release', released(), 'is now Released (audited)'],
    ];
    for (const [roles, before, name, after, words] of steps) {
      const world = open(roles, before, ok(after));
      await waitFor(() => expect(button(name)).toBeEnabled());
      world.detail = after;
      await userEvent.click(button(name));
      expect(
        await within(status()).findByText(
          `Client Alpha Pension, Q2 2025, gross, version 1 ${words}`,
        ),
      ).toHaveClass('pb-notice-good');
      expect(sentCommands()).toEqual([
        {
          body: { command: name.toLowerCase() },
          ifMatch: `"${before.rowVersion}"`,
          keyed: true,
        },
      ]);
      cleanup();
      vi.restoreAllMocks();
    }
  });

  it('shows the hash once the approval answers, and leaves a released package with nothing to press', async () => {
    const world = open(['investor_relations'], approved(), ok(released()));
    await waitFor(() => expect(button('Release')).toBeEnabled());
    expect(screen.getByTestId('package-hash')).toHaveTextContent('a1b2c3d4'.repeat(8));
    world.detail = released();
    await userEvent.click(button('Release'));
    await within(status()).findByText(/is now Released/);
    expect(screen.queryByTestId('package-actions')).not.toBeInTheDocument();
    expect(screen.getByRole('table', { name: 'Who moved the package' })).toHaveTextContent(
      'Avery Mbeki, Aug 19, 2025 08:30:00 UTC',
    );
  });
});

describe('overriding the failed checks', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('asks an approver for the reason, says what it is recorded against, and sends it', async () => {
    const world = open(['approver'], failed(), ok(passed()));
    await waitFor(() => expect(button('Override QA')).toBeEnabled());
    await userEvent.click(button('Override QA'));
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent(
      'The reason is recorded against the 1 failed check of this run, with your name.',
    );
    const send = within(dialog).getByRole('button', { name: 'Override QA' });
    // A reason of two characters is no reason: nothing leaves the page.
    await userEvent.type(within(dialog).getByRole('textbox', { name: /Reason/ }), 'ok');
    expect(send).toBeDisabled();
    expect(sentCommands()).toEqual([]);
    await userEvent.type(
      within(dialog).getByRole('textbox', { name: /Reason/ }),
      ', the stale mark is disclosed in the cover letter',
    );
    world.detail = passed();
    await userEvent.click(send);
    await within(status()).findByText(
      'Client Alpha Pension, Q2 2025, gross, version 1 is now QA passed: 1 failed check overridden (audited)',
    );
    expect(sentCommands()).toEqual([
      {
        body: {
          command: 'overrideQa',
          reason: 'ok, the stale mark is disclosed in the cover letter',
        },
        ifMatch: '"3"',
        keyed: true,
      },
    ]);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByTestId('package-override')).toHaveTextContent(
      '1 failed check overridden by Morgan Lindqvist',
    );
  });

  it('says how many checks a reason covers when more than one failed, and sends nothing on cancel', async () => {
    open(['approver'], tieOutBreak(), ok(passed()));
    await waitFor(() => expect(button('Override QA')).toBeEnabled());
    await userEvent.click(button('Override QA'));
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent(
      'The reason is recorded against all 2 failed checks of this run, with your name.',
    );
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(sentCommands()).toEqual([]);
  });
});

describe('sending a package back (decision 0031, D18)', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  const REASON = 'The fee line of one vehicle is wrong';
  const FILE = packageFileFixture();
  /** The approved package with its workbook, and the same package once an approver sent it back. */
  const withFile = (): ReportPackageDetail => ({ ...approved(), files: [FILE] });
  const sentBack = (): ReportPackageDetail => ({
    ...approved(),
    state: 'Draft',
    reviewer: null,
    approvedAt: null,
    contentHash: null,
    files: [],
    rowVersion: 7,
    sendBacks: [
      { at: '2025-08-18T15:00:00.000Z', by: PKG_PERSON.approver, from: 'Approved', reason: REASON },
    ],
  });

  it('asks an approver for the reason in the dialog an override uses, sends it, and shows the package back in Draft with the reason and no file', async () => {
    const world = open(['approver'], withFile(), ok(sentBack()));
    await waitFor(() => expect(button('Send back')).toBeEnabled());
    const files = screen.getByTestId('package-files');
    expect(files).toHaveTextContent(FILE.fileName);
    await userEvent.click(button('Send back'));
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent(
      'The package goes back to Draft, to be generated and checked again. The files of this approval are kept as records and can no longer be downloaded. The reason is kept on the package with your name.',
    );
    const send = within(dialog).getByRole('button', { name: 'Send back' });
    // A reason of two characters is no reason: nothing leaves the page.
    await userEvent.type(within(dialog).getByRole('textbox', { name: /Reason/ }), 'ok');
    expect(send).toBeDisabled();
    await userEvent.clear(within(dialog).getByRole('textbox', { name: /Reason/ }));
    await userEvent.type(within(dialog).getByRole('textbox', { name: /Reason/ }), ` ${REASON} `);
    world.detail = sentBack();
    await userEvent.click(send);
    await within(status()).findByText(
      'Client Alpha Pension, Q2 2025, gross, version 1 is now Draft (audited)',
    );
    expect(sentCommands()).toEqual([
      { body: { command: 'sendBack', reason: REASON }, ifMatch: '"6"', keyed: true },
    ]);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    // The reason is on the page, the files of that approval are gone from its card, and the
    // approver has no step of their own in Draft: focus waits on the result. The table is looked
    // at hidden or not, as `button` does: after the dialog closes jsdom may keep the page behind
    // it out of the accessibility tree, for longer on a loaded machine.
    expect(screen.getByRole('table', { name: 'Sent back', hidden: true })).toHaveTextContent(
      REASON,
    );
    expect(screen.getByTestId('package-files')).not.toHaveTextContent(FILE.fileName);
    expect(buttons()).toEqual([['Generate', IR]]);
    await waitFor(() => expect(status()).toHaveFocus());
  });

  it('offers investor relations the send back at QA passed only: sends nothing on cancel, and gives focus back to it', async () => {
    open(['investor_relations'], passed(), ok(passed()));
    await waitFor(() => expect(button('Send back')).toBeEnabled());
    button('Send back').focus();
    await userEvent.keyboard('{Enter}');
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent(
      'The package goes back to Draft, to be generated and checked again. The reason is kept on the package with your name.',
    );
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await waitFor(() => expect(button('Send back')).toHaveFocus());
    expect(sentCommands()).toEqual([]);
  });

  it('shows the refusal of a send back in plain words and keeps the package where it was', async () => {
    open(
      ['approver'],
      inReview(),
      refusal(403, 'reporting_package: sendBack from InReview requires one of: approver'),
    );
    await waitFor(() => expect(button('Send back')).toBeEnabled());
    await userEvent.click(button('Send back'));
    const dialog = await screen.findByRole('dialog');
    await userEvent.type(within(dialog).getByRole('textbox', { name: /Reason/ }), REASON);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Send back' }));
    expect(await within(status()).findByText(/^Send back: Your role cannot do this\./)).toHaveClass(
      'pb-notice-bad',
    );
    expect(buttons()).toEqual([
      ['Approve', null],
      ['Send back', null],
    ]);
  });
});

describe('explaining a tie-out before a regeneration', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  const TIMEOUT = { timeout: 20_000 };

  it(
    'asks about each position whose tie-out failed unexplained, beside the two figures compared',
    TIMEOUT,
    async () => {
      open(['investor_relations'], tieOutBreak(), ok(tieOutBreak()));
      await waitFor(() => expect(button('Regenerate')).toBeEnabled());
      await userEvent.click(button('Regenerate'));
      const dialog = await screen.findByRole('dialog');
      expect(sentCommands()).toEqual([]);
      expect(dialog).toHaveTextContent(
        'The begin NAVs of 2 positions do not tie to the last released package.',
      );
      expect(dialog).toHaveTextContent(
        'An explanation stays on the package and cannot be removed.',
      );
      // One box per position, named by the position.
      expect(within(dialog).getAllByRole('textbox')).toHaveLength(2);
      expect(within(dialog).getByRole('textbox', { name: 'INV-0001' })).toHaveValue('');
      expect(within(dialog).getByRole('textbox', { name: 'INV-0002' })).toHaveValue('');
      expect(dialog).toHaveTextContent(
        'Last released $11,500,000.00, begin NAV $11,900,000.00. Optional, 3 to 500 characters.',
      );
      expect(dialog).toHaveTextContent(
        'Last released $4,300,000.00, begin NAV $4,200,000.00. Optional, 3 to 500 characters.',
      );
    },
  );

  it(
    'sends the explanations given, by position, and leaves an empty box out',
    TIMEOUT,
    async () => {
      const explained = tieOutBreak({
        'INV-0002': 'A late distribution was booked to the prior quarter.',
      });
      const world = open(['investor_relations'], tieOutBreak(), ok(explained));
      await waitFor(() => expect(button('Regenerate')).toBeEnabled());
      await userEvent.click(button('Regenerate'));
      const dialog = await screen.findByRole('dialog');
      const send = within(dialog).getByRole('button', { name: 'Regenerate' });
      // An explanation of two characters cannot be sent, and the box says what it needs.
      await userEvent.type(within(dialog).getByRole('textbox', { name: 'INV-0002' }), 'ok');
      await userEvent.click(send);
      expect(await within(dialog).findByText(EXPLANATION_PROBLEM)).toBeInTheDocument();
      expect(send).toBeDisabled();
      expect(sentCommands()).toEqual([]);
      await userEvent.clear(within(dialog).getByRole('textbox', { name: 'INV-0002' }));
      await userEvent.type(
        within(dialog).getByRole('textbox', { name: 'INV-0002' }),
        '  A late distribution was booked to the prior quarter.  ',
      );
      await waitFor(() => expect(send).toBeEnabled());
      world.detail = explained;
      await userEvent.click(send);
      await within(status()).findByText(/is now QA failed: 1 of 29 checks failed in run 1/);
      expect(sentCommands()).toEqual([
        {
          body: {
            command: 'regenerate',
            explanations: { 'INV-0002': 'A late distribution was booked to the prior quarter.' },
          },
          ifMatch: '"3"',
          keyed: true,
        },
      ]);
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      // The position that is explained now is not asked about again; the other still is.
      await userEvent.click(button('Regenerate'));
      const again = await screen.findByRole('dialog');
      expect(within(again).getAllByRole('textbox')).toHaveLength(1);
      expect(within(again).getByRole('textbox', { name: 'INV-0001' })).toBeInTheDocument();
      expect(again).toHaveTextContent(
        'The begin NAV of 1 position does not tie to the last released package.',
      );
    },
  );

  it(
    'regenerates with no explanation when every box is left empty: the record is to be fixed instead',
    TIMEOUT,
    async () => {
      open(['investor_relations'], tieOutBreak(), ok(tieOutBreak()));
      await waitFor(() => expect(button('Regenerate')).toBeEnabled());
      await userEvent.click(button('Regenerate'));
      const dialog = await screen.findByRole('dialog');
      await userEvent.click(within(dialog).getByRole('button', { name: 'Regenerate' }));
      await waitFor(() => expect(sentCommands()).toHaveLength(1));
      expect(sentCommands()[0]).toEqual({
        body: { command: 'regenerate' },
        ifMatch: '"3"',
        keyed: true,
      });
    },
  );
});

describe('a command the API refuses', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('offers Approve to every approver and shows the refusal the preparer gets, without the control it cites', async () => {
    open(
      ['approver'],
      inReview(),
      refusal(422, 'reporting_package: the package preparer cannot approve it (SEC-5.6)'),
    );
    await waitFor(() => expect(button('Approve')).toBeEnabled());
    expect(button('Approve')).not.toHaveAttribute('title');
    await userEvent.click(button('Approve'));
    const said = await within(status()).findByText(
      'Approve: Blocked by a rule. The package preparer cannot approve it',
    );
    expect(said).toHaveClass('pb-notice-bad');
    expect(document.body.textContent).not.toMatch(/SEC-|reporting_package/);
    // Nothing moved: the package is still in review and its steps are still offered.
    expect(within(screen.getByTestId('package-banner')).getByText('In review')).toBeInTheDocument();
    expect(buttons()).toEqual([
      ['Approve', null],
      ['Send back', null],
    ]);
    const log = screen.getByRole('list', { name: 'Actions this session' });
    expect(within(log).getByRole('listitem')).toHaveTextContent(
      /^Refused.*preparer cannot approve/,
    );
  });

  it('shows a generation refused because the preparer does not read every position of the client, in its own words, and the package stays a Draft (decision 0031 S11)', async () => {
    open(['investor_relations'], draft(), {
      status: 422,
      body: {
        ...refusalFixture(422, PACKAGE_POSITIONS_UNREAD),
        type: `https://portfolio-beach.example/problems/${PACKAGE_POSITIONS_PROBLEM}`,
      },
    });
    await waitFor(() => expect(button('Generate')).toBeEnabled());
    await userEvent.click(button('Generate'));
    const said = await within(status()).findByText(
      `Generate: Blocked by a rule. ${PACKAGE_POSITIONS_UNREAD}`,
    );
    expect(said).toHaveClass('pb-notice-bad');
    // Who must prepare the package is said whole, the words in parentheses included.
    expect(said).toHaveTextContent('(a member of each wall on them).');
    // Nothing moved: the package is still a Draft and Generate is still offered.
    expect(within(screen.getByTestId('package-banner')).getByText('Draft')).toBeInTheDocument();
    expect(buttons()).toEqual([['Generate', null]]);
    const log = screen.getByRole('list', { name: 'Actions this session' });
    expect(within(log).getByRole('listitem')).toHaveTextContent(
      /^Refused.*deal wall you are not on/,
    );
  });

  it('leads a generation refused for a missing statistic to the page where it is settled', async () => {
    const answers: MockResponse[] = [
      refusal(
        422,
        'Co-investments completed: no Approved statistic is as of Jun 30, 2025 or an earlier day, so the package cannot cite it. Investor relations propose one and another person approves it first.',
      ),
      refusal(422, 'This package is not in Draft'),
    ];
    const detail = draft();
    params.id = detail.id;
    mockApi({
      [ME]: ok(rolePrincipal(['investor_relations'])),
      [detailPath(detail.id)]: ok(detail),
      [commandPath(detail.id)]: () => answers.shift() ?? refusal(409, 'no answer left'),
    });
    renderWithQuery(<PackageDetailPage />);
    await waitFor(() => expect(button('Generate')).toBeEnabled());
    expect(screen.queryByTestId('way-to-cite')).toBeNull();
    await userEvent.click(button('Generate'));
    const way = await screen.findByTestId('way-to-cite');
    expect(way).toHaveTextContent(
      'Settle it under Disclosures and statistics, then generate the package again.',
    );
    expect(within(way).getByRole('link', { name: 'Disclosures and statistics' })).toHaveAttribute(
      'href',
      '/reporting/disclosures',
    );
    // Another refusal is settled elsewhere: the way there is gone with the sentence it was for.
    await userEvent.click(button('Generate'));
    await within(status()).findByText(/not in Draft/);
    expect(screen.queryByTestId('way-to-cite')).toBeNull();
  });

  it('says that somebody moved the package first, reads it again and offers what stands now', async () => {
    const world = open(['investor_relations'], passed(), { status: 412, body: STALE });
    await waitFor(() => expect(button('Submit')).toBeEnabled());
    const before = reads(PKG_ID.failed);
    // Another investor relations user submitted it meanwhile: the row version has moved on.
    world.detail = inReview();
    await userEvent.click(button('Submit'));
    expect(
      await within(status()).findByText(
        'Submit: Someone changed this package first, so nothing was done. The page now shows it as it stands.',
      ),
    ).toHaveClass('pb-notice-bad');
    expect(sentCommands()).toEqual([{ body: { command: 'submit' }, ifMatch: '"4"', keyed: true }]);
    // The refusal reads the package again; the page then shows where it stands and what is next.
    await waitFor(() => expect(reads(PKG_ID.failed)).toBeGreaterThan(before));
    expect(
      await within(screen.getByTestId('package-banner')).findByText('In review'),
    ).toBeInTheDocument();
    await waitFor(() => expect(buttons()).toEqual([['Approve', APPROVER]]));
    // The command was sent once: a stale try is never repeated for the person.
    expect(sentCommands()).toHaveLength(1);
  });

  it('shows a refusal by role in plain words', async () => {
    open(
      ['operations'],
      approved(),
      refusal(403, 'reporting_package: release from Approved requires one of: investor_relations'),
    );
    await waitFor(() => expect(button('Release')).toBeEnabled());
    await userEvent.click(button('Release'));
    expect(await within(status()).findByText(/^Release: Your role cannot do this\./)).toHaveClass(
      'pb-notice-bad',
    );
    expect(within(screen.getByTestId('package-banner')).getByText('Approved')).toBeInTheDocument();
  });
});

/*
 * Keyboard focus. A command replaces the button that sent it, and a dialog opened from the page
 * has no trigger to give focus back to: left alone, focus falls to the document and a keyboard or
 * screen reader user is put back at the top of the page. It goes to the next step instead.
 */
describe('where keyboard focus goes on the release gate', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('moves to the first command of the new state once a command has changed it', async () => {
    const world = open(['investor_relations'], draft(), ok(failed()));
    await waitFor(() => expect(button('Generate')).toBeEnabled());
    world.detail = failed();
    button('Generate').focus();
    await userEvent.keyboard('{Enter}');
    await within(status()).findByText(/is now QA failed/);
    // Generate is gone; Regenerate is the step investor relations may take next.
    await waitFor(() => expect(button('Regenerate')).toHaveFocus());
  });

  it('moves to the result when the new state leaves the person no command', async () => {
    const steps: [Roles, ReportPackageDetail, string, ReportPackageDetail][] = [
      // In review, investor relations wait for an approver.
      [['investor_relations'], passed(), 'Submit', inReview()],
      // Released, nothing is left to press for anyone.
      [['operations'], approved(), 'Release', released()],
    ];
    for (const [roles, before, name, after] of steps) {
      const world = open(roles, before, ok(after));
      await waitFor(() => expect(button(name)).toBeEnabled());
      world.detail = after;
      button(name).focus();
      await userEvent.keyboard('{Enter}');
      await within(status()).findByText(/is now/);
      await waitFor(() => expect(status(), name).toHaveFocus());
      // Reachable by a script only: the status line is not a stop on the way through the page.
      expect(status()).toHaveAttribute('tabindex', '-1');
      cleanup();
      vi.restoreAllMocks();
    }
  });

  it('returns to the button that opened a dialog when the dialog is cancelled', async () => {
    open(['approver'], failed(), ok(passed()));
    await waitFor(() => expect(button('Override QA')).toBeEnabled());
    button('Override QA').focus();
    await userEvent.keyboard('{Enter}');
    const override = await screen.findByRole('dialog');
    await userEvent.click(within(override).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await waitFor(() => expect(button('Override QA')).toHaveFocus());
    expect(sentCommands()).toEqual([]);
    cleanup();
    vi.restoreAllMocks();

    open(['investor_relations'], tieOutBreak(), ok(tieOutBreak()));
    await waitFor(() => expect(button('Regenerate')).toBeEnabled());
    button('Regenerate').focus();
    await userEvent.keyboard('{Enter}');
    const explain = await screen.findByRole('dialog');
    await userEvent.click(within(explain).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await waitFor(() => expect(button('Regenerate')).toHaveFocus());
    expect(sentCommands()).toEqual([]);
  });

  it('moves on from a dialog that sent its command: to the result, or to the next command', async () => {
    // The override leaves an approver nothing to press: Submit is investor relations'.
    const world = open(['approver'], failed(), ok(passed()));
    await waitFor(() => expect(button('Override QA')).toBeEnabled());
    await userEvent.click(button('Override QA'));
    const override = await screen.findByRole('dialog');
    await userEvent.type(
      within(override).getByRole('textbox', { name: /Reason/ }),
      'The stale mark is disclosed in the cover letter',
    );
    world.detail = passed();
    await userEvent.click(within(override).getByRole('button', { name: 'Override QA' }));
    await within(status()).findByText(/is now QA passed/);
    await waitFor(() => expect(status()).toHaveFocus());
    cleanup();
    vi.restoreAllMocks();

    // A regeneration that fails again leaves Regenerate to press.
    const again: ReportPackageDetail = { ...tieOutBreak(), rowVersion: 5 };
    const second = open(['investor_relations'], tieOutBreak(), ok(again));
    await waitFor(() => expect(button('Regenerate')).toBeEnabled());
    await userEvent.click(button('Regenerate'));
    const explain = await screen.findByRole('dialog');
    second.detail = again;
    await userEvent.click(within(explain).getByRole('button', { name: 'Regenerate' }));
    await within(status()).findByText(/is now QA failed/);
    await waitFor(() => expect(button('Regenerate')).toHaveFocus());
  });

  it('stays on the button of a command that was refused and changed nothing', async () => {
    open(
      ['approver'],
      inReview(),
      refusal(422, 'reporting_package: the package preparer cannot approve it (SEC-5.6)'),
    );
    await waitFor(() => expect(button('Approve')).toBeEnabled());
    button('Approve').focus();
    await userEvent.keyboard('{Enter}');
    await within(status()).findByText(/Blocked by a rule/);
    await waitFor(() => expect(button('Approve')).toBeEnabled());
    expect(button('Approve')).toHaveFocus();
  });

  it('follows a package that somebody else moved: a stale command lands on the step that now stands', async () => {
    const world = open(['investor_relations'], passed(), { status: 412, body: STALE });
    await waitFor(() => expect(button('Submit')).toBeEnabled());
    // A colleague submitted it and an approver approved it while this page stood open.
    world.detail = approved();
    button('Submit').focus();
    await userEvent.keyboard('{Enter}');
    await within(status()).findByText(/Someone changed this package first/);
    // The page read the package again: it is Approved, and Release is the step that stands.
    await waitFor(() => expect(button('Release')).toHaveFocus());
  });
});
