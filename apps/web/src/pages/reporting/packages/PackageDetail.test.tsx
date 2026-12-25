import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { DECK_MEDIA_TYPE, DOCUMENT_MEDIA_TYPE, WORKBOOK_MEDIA_TYPE } from '@pb/contracts';
import type { ReportPackageDetail, ReportPackageLine } from '@pb/contracts';
import type { MockRoutes } from '../../../test/api-mock.js';
import { failing, mockApi, ok, okBytes } from '../../../test/api-mock.js';
import { downloadOf, everyFile, exportRoute, tablesTaken } from '../../../test/downloads.js';
import { investmentPageFixture } from '../../../test/fixtures.js';
import {
  CLIENT_ID,
  currencyContentFixture,
  generatedDetailFixture,
  OVERRIDE_REASON,
  overriddenDetailFixture,
  packageContentFixture,
  packageDetailFixture,
  packageFileFixture,
  PKG_ID,
  PKG_PERIOD,
  PKG_PERSON,
  realizedDetailFixture,
} from '../../../test/fixtures-packages.js';
import { activePositions, rolePrincipal } from '../../../test/fixtures-valuations.js';
import { renderWithQuery } from '../../../test/render.js';
import { writeStyledWorkbook } from '@pb/xlsx';
import { PackageDetailPage } from './PackageDetail.js';
import {
  NET_NOTICE,
  NEXT_STEP_WORDS,
  NO_END_MARK,
  NO_PAYMENTS,
  NO_START_MARK,
  REVIEW_COPIES_NOTE,
  REVIEW_COPY_WORDS,
} from './packages.js';

const params = vi.hoisted(() => ({ id: '' }));

vi.mock('@tanstack/react-router', async () => ({
  ...(await import('../../../test/router-mock.js')).routerMockWithSearch(),
  useParams: () => ({ id: params.id }),
}));

const detailPath = (id: string): string => `/api/v1/report-packages/${id}`;

/** An identifier a page must never show: a rule code, or a uuid. */
const IDENTIFIER = /QA-[A-Z]+-\d+|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

const POSITIONS = '/api/v1/investments';
const ME = '/api/v1/auth/me';

/** Whether the page has asked for an address: the roles of the reader arrive with the sign-in read. */
const sentTo = (path: string): boolean =>
  vi.mocked(globalThis.fetch).mock.calls.some(([input]) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    return url.endsWith(path);
  });

function open(detail: ReportPackageDetail, extra: MockRoutes = {}): void {
  params.id = detail.id;
  mockApi({ [detailPath(detail.id)]: ok(detail), ...extra });
  renderWithQuery(<PackageDetailPage />);
}

/** The body rows of a table, each as the text of its cells. */
function cellsOf(table: string): string[][] {
  return within(screen.getByRole('table', { name: table }))
    .getAllByRole('row')
    .slice(1)
    .map((row) => [...row.querySelectorAll('th, td')].map((cell) => cell.textContent ?? ''));
}

/** The one row of the Checks table for a check and what it is about. */
function checkRow(check: string, about: string): string[] {
  const rows = cellsOf('Checks').filter((cells) => cells[1] === check && cells[2] === about);
  expect(rows, `${check} about ${about}`).toHaveLength(1);
  return rows[0]!;
}

async function showPassed(count: number): Promise<void> {
  await userEvent.click(
    screen.getByRole('button', { name: `Show the ${count} checks that passed` }),
  );
}

/** The cards that hold what a generation writes. */
const GENERATED_CARDS = [
  'package-checks',
  'package-positions',
  'package-overrides',
  'package-footnotes',
  'package-client-share',
  'package-explanations',
  'package-change-log',
];

/** The steps of the gate as "name: where it stands". */
function gate(): string[] {
  const strip = screen.getByRole('list', { name: 'Release gate' });
  return within(strip)
    .getAllByRole('listitem')
    .map((li) => `${li.firstElementChild?.textContent ?? ''}: ${li.getAttribute('data-status')}`);
}

describe('a reporting package page', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('opens a draft on its header and the first step of the gate', async () => {
    open(packageDetailFixture());
    const banner = await screen.findByTestId('package-banner');
    expect(
      within(banner).getByRole('heading', { level: 1, name: 'Client Alpha Pension: Q2 2025' }),
    ).toBeInTheDocument();
    expect(banner).toHaveTextContent('Net');
    expect(banner).toHaveTextContent('Preliminary');
    expect(banner).toHaveTextContent('Version 1');
    expect(banner).toHaveTextContent('As of Aug 15, 2025');
    expect(within(banner).getByText('Draft')).toHaveClass('pb-badge-neutral');
    // The state leads the meta line, and the commands that move the package sit in the header.
    expect(banner.querySelector('.pb-meta-list > span:first-child')).toHaveTextContent('Draft');
    expect(within(banner).getByTestId('package-actions')).toBeInTheDocument();
    expect(within(screen.getByTestId('package-gate')).queryByRole('button')).toBeNull();
    // The trail leads back to Reporting and to the list.
    const trail = screen.getByRole('navigation', { name: 'Breadcrumb' });
    expect(within(trail).getByRole('link', { name: 'Reporting' })).toHaveAttribute(
      'href',
      '/reporting',
    );
    expect(within(trail).getByRole('link', { name: 'Packages' })).toHaveAttribute(
      'href',
      '/reporting/packages',
    );
    expect(gate()).toEqual([
      'Draft: current',
      'Generated: upcoming',
      'QA: upcoming',
      'In review: upcoming',
      'Approved: upcoming',
      'Released: upcoming',
    ]);
    expect(screen.getByTestId('package-next')).toHaveTextContent(NEXT_STEP_WORDS.Draft);
    const who = screen.getByRole('table', { name: 'Who moved the package' });
    expect(within(who).getByRole('row', { name: /Prepared by/ })).toHaveTextContent(
      'Imogen Tavares',
    );
    expect(within(who).getByRole('row', { name: /Checks/ })).toHaveTextContent('Not run');
    // Nobody approved or released it yet: said in words, never a bare placeholder or a guess.
    expect(within(who).getByRole('row', { name: /Approved by/ })).toHaveTextContent(
      'Approved byNot approved yet',
    );
    expect(within(who).getByRole('row', { name: /Released by/ })).toHaveTextContent(
      'Released byNot released yet',
    );
    expect(within(who).queryByText('Reason for this version')).not.toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(IDENTIFIER);
  });

  it('says of a net package that its figures are gross until net is worked out', async () => {
    open(packageDetailFixture());
    expect(await screen.findByTestId('package-net-notice')).toHaveTextContent(NET_NOTICE);
    cleanup();
    vi.restoreAllMocks();
    open(generatedDetailFixture());
    await screen.findByTestId('package-banner');
    expect(screen.queryByTestId('package-net-notice')).not.toBeInTheDocument();
  });

  it('puts a failed QA on the QA step and says who can move it on', async () => {
    open(generatedDetailFixture());
    const banner = await screen.findByTestId('package-banner');
    expect(within(banner).getByText('QA failed')).toHaveClass('pb-badge-bad');
    expect(gate()).toEqual([
      'Draft: done',
      'Generated: done',
      'QA failed: current',
      'In review: upcoming',
      'Approved: upcoming',
      'Released: upcoming',
    ]);
    expect(screen.getByTestId('package-next')).toHaveTextContent(
      'Investor relations regenerates the package once the record is fixed, or an approver who did not start or generate it overrides the failed checks with a reason.',
    );
    expect(
      within(screen.getByRole('table', { name: 'Who moved the package' })).getByRole('row', {
        name: /Checks/,
      }),
    ).toHaveTextContent('1 of 27 failed');
    expect(document.body.textContent).not.toMatch(IDENTIFIER);
  });

  it('says who may send a package back once the checks have passed, by override or not', async () => {
    const overridden = generatedDetailFixture();
    const findings = overridden.findings.map((f) =>
      f.passed
        ? f
        : {
            ...f,
            override: {
              reason: 'The stale mark is disclosed in the cover letter.',
              approver: PKG_PERSON.approver,
              at: '2025-08-16T09:00:00.000Z',
            },
          },
    );
    open({
      ...overridden,
      state: 'QAPassed',
      findings,
      qa: { ...overridden.qa, overridden: overridden.qa.failed },
      rowVersion: 4,
    });
    await screen.findByTestId('package-banner');
    expect(gate()[2]).toBe('QA passed by override: current');
    expect(screen.getByTestId('package-next')).toHaveTextContent(
      'investor relations or an approver sends it back to Draft with a reason',
    );
    // Never sent back: the gate shows no list of send backs.
    expect(screen.queryByRole('table', { name: 'Sent back' })).not.toBeInTheDocument();
    expect(
      within(screen.getByRole('table', { name: 'Who moved the package' })).getByRole('row', {
        name: /Checks/,
      }),
    ).toHaveTextContent('1 failed, overridden');
  });

  it('names who approved and who released a package, with the time, and why a version was started', async () => {
    open(
      generatedDetailFixture({
        id: PKG_ID.released,
        version: 2,
        state: 'Released',
        label: 'preliminary',
        reviewer: PKG_PERSON.approver,
        approvedAt: '2025-08-18T14:05:00.000Z',
        releasedBy: PKG_PERSON.operations,
        releasedAt: '2025-08-19T08:30:00.000Z',
        correctionReason: 'The June mark of one position was restated.',
        contentHash: 'a'.repeat(64),
        rowVersion: 7,
      }),
    );
    const banner = await screen.findByTestId('package-banner');
    expect(within(banner).getByText('Released')).toHaveClass('pb-badge-good');
    expect(gate()[5]).toBe('Released: current');
    expect(
      gate()
        .slice(0, 5)
        .every((step) => step.endsWith(': done')),
    ).toBe(true);
    const who = screen.getByRole('table', { name: 'Who moved the package' });
    expect(within(who).getByRole('row', { name: /Approved by/ })).toHaveTextContent(
      'Morgan Lindqvist, Aug 18, 2025 14:05:00 UTC',
    );
    expect(within(who).getByRole('row', { name: /Released by/ })).toHaveTextContent(
      'Avery Mbeki, Aug 19, 2025 08:30:00 UTC',
    );
    expect(within(who).getByRole('row', { name: /Reason for this version/ })).toHaveTextContent(
      'The June mark of one position was restated.',
    );
    expect(screen.getByTestId('package-next')).toHaveTextContent('Released packages are read only');
    // The reader's roles are not known here: nobody is offered the corrected version.
    expect(screen.queryByTestId('package-correct')).not.toBeInTheDocument();
  });

  it('shows every send back of a package in its release gate, newest first, with who, when, from which step and why', async () => {
    open(
      overriddenDetailFixture({
        state: 'Draft',
        rowVersion: 9,
        sendBacks: [
          {
            at: '2025-08-16T10:00:00.000Z',
            by: PKG_PERSON.preparer,
            from: 'QAPassed',
            reason: 'A position is missing its sponsor note',
          },
          {
            at: '2025-08-18T15:00:00.000Z',
            by: PKG_PERSON.approver,
            from: 'Approved',
            reason: 'The fee line of one vehicle is wrong',
          },
        ],
      }),
    );
    await screen.findByTestId('package-banner');
    const gateCard = screen.getByTestId('package-gate');
    expect(within(gateCard).getByRole('table', { name: 'Sent back' })).toBeInTheDocument();
    expect(cellsOf('Sent back')).toEqual([
      [
        'Aug 18, 2025 15:00:00 UTC',
        PKG_PERSON.approver.name,
        'Approved',
        'The fee line of one vehicle is wrong',
      ],
      [
        'Aug 16, 2025 10:00:00 UTC',
        PKG_PERSON.preparer.name,
        'QA passed',
        'A position is missing its sponsor note',
      ],
    ]);
    expect(within(gateCard).getByTestId('package-send-backs')).toHaveTextContent(
      'Sent back to Draft. The files of an approval that was sent back are kept as records and can no longer be downloaded.',
    );
    // Back in Draft: no approval, no hash, no file.
    expect(screen.getByTestId('package-next')).toHaveTextContent(
      'Investor relations generates the package',
    );
    expect(screen.queryByTestId('package-hash')).not.toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(IDENTIFIER);
  });

  it('words its send backs as history once the package has moved on, and speaks of kept files only after an approval was sent back', async () => {
    const approved = {
      reviewer: PKG_PERSON.approver,
      approvedAt: '2025-08-18T14:05:00.000Z',
      contentHash: 'a1b2c3d4'.repeat(8),
      rowVersion: 12,
    };
    const back = {
      at: '2025-08-17T11:00:00.000Z',
      by: PKG_PERSON.approver,
      reason: 'The cover letter is to be redone first',
    };
    const block = async (): Promise<HTMLElement> => {
      await screen.findByTestId('package-banner');
      return within(screen.getByTestId('package-gate')).getByTestId('package-send-backs');
    };
    // Approved again after a send back from In review: no file was kept before it.
    open(
      overriddenDetailFixture({
        state: 'Approved',
        ...approved,
        sendBacks: [{ ...back, from: 'InReview' }],
      }),
    );
    expect(await block()).toHaveTextContent(
      /^Sent back to Draft earlier, and generated again since\.When/,
    );
    expect(cellsOf('Sent back')).toEqual([
      ['Aug 17, 2025 11:00:00 UTC', PKG_PERSON.approver.name, 'In review', back.reason],
    ]);
    cleanup();
    vi.restoreAllMocks();
    // Approved again after a send back from Approved: the earlier approval's files are records.
    open(
      overriddenDetailFixture({
        state: 'Approved',
        ...approved,
        sendBacks: [{ ...back, from: 'Approved' }],
      }),
    );
    expect(await block()).toHaveTextContent(
      'Sent back to Draft earlier, and generated again since. The files of an approval that was sent back are kept as records and can no longer be downloaded.',
    );
    cleanup();
    vi.restoreAllMocks();
    // Back in Draft from QA passed: in Draft, and no approval was sent back.
    open(
      overriddenDetailFixture({
        state: 'Draft',
        rowVersion: 7,
        sendBacks: [{ ...back, from: 'QAPassed' }],
      }),
    );
    expect(await block()).toHaveTextContent(/^Sent back to Draft\.When/);
  });

  it('does not offer the override of the failed checks while an override of a box is newer than the latest generation: the button is disabled and the page says why and who does what next', async () => {
    const detail = realizedDetailFixture();
    const at = '2025-08-15T11:00:00.000Z';
    const set = detail.overrides[0]!;
    // The override was withdrawn after the run: no file shows the box as it now stands.
    const waiting: ReportPackageDetail = {
      ...detail,
      overrides: [
        {
          ...set,
          withdrawn: { by: PKG_PERSON.preparer, at, reason: 'The sale agreement was terminated.' },
        },
      ],
      changeLog: [
        ...detail.changeLog,
        {
          at,
          by: PKG_PERSON.preparer,
          override: 'withdraw',
          elementId: set.elementId,
          value: 'full',
        },
      ],
    };
    const sentence =
      'The override of the realization box of INV-0002 Harbor Point Logistics was set or withdrawn after the package was last generated, so no file shows the change yet. Investor relations entitled to this client must generate the package again. An approver can override the checks that still fail after that.';
    const command = (name: string): HTMLElement =>
      within(screen.getByTestId('package-actions')).getByRole('button', { name });
    open(waiting, { [ME]: ok(rolePrincipal(['approver'])) });
    // The approver, who would otherwise be offered the override, reads the sentence of the refusal.
    const notice = await screen.findByTestId('package-held-notice');
    expect(notice).toHaveTextContent(sentence);
    expect(notice).toBeVisible();
    expect(command('Override QA')).toBeDisabled();
    expect(command('Override QA')).toHaveAttribute('title', sentence);
    expect(command('Override QA')).toHaveAccessibleDescription(sentence);
    // The sentence is said once: nothing repeats it under the button, and the other command
    // keeps the role it needs under its own.
    expect(screen.getAllByText(sentence)).toHaveLength(1);
    expect(command('Regenerate')).toHaveAccessibleDescription('Needs investor relations');
    await userEvent.click(command('Override QA'));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.body.textContent).not.toMatch(IDENTIFIER);
    expect(document.body.textContent).not.toMatch(/realization:/);

    // Investor relations, who generate it again, are offered that; the override names its role.
    cleanup();
    vi.restoreAllMocks();
    open(waiting, { [ME]: ok(rolePrincipal(['investor_relations'])) });
    await waitFor(() => expect(command('Regenerate')).toBeEnabled());
    expect(screen.queryByTestId('package-held-notice')).toBeNull();
    expect(command('Override QA')).toHaveAccessibleDescription('Needs approver');

    // With the override as the latest run wrote it, the approver is offered the override.
    cleanup();
    vi.restoreAllMocks();
    open(detail, { [ME]: ok(rolePrincipal(['approver'])) });
    await waitFor(() => expect(command('Override QA')).toBeEnabled());
    expect(command('Override QA')).not.toHaveAttribute('title');
    expect(screen.queryByTestId('package-held-notice')).toBeNull();
  });

  it('offers investor relations the corrected version of a released package, and nobody else', async () => {
    const released = generatedDetailFixture({
      id: PKG_ID.released,
      state: 'Released',
      label: 'preliminary',
      reviewer: PKG_PERSON.approver,
      approvedAt: '2025-08-18T14:05:00.000Z',
      releasedBy: PKG_PERSON.operations,
      releasedAt: '2025-08-19T08:30:00.000Z',
      contentHash: 'a'.repeat(64),
      rowVersion: 7,
    });
    open(released, { [ME]: ok(rolePrincipal(['investor_relations'])) });
    const correct = await screen.findByTestId('package-correct');
    // The list opens its start form for this package: its client, quarter and basis filled in.
    expect(
      within(correct).getByRole('link', { name: 'Start a corrected version' }),
    ).toHaveAttribute('href', `/reporting/packages?correct=${PKG_ID.released}`);
    // A link, not a command: nothing moves a released package.
    expect(within(screen.getByTestId('package-gate')).queryByRole('button')).toBeNull();
    expect(screen.queryByTestId('package-actions')).not.toBeInTheDocument();
    for (const role of ['approver', 'operations', 'deal_team', 'auditor'] as const) {
      cleanup();
      vi.restoreAllMocks();
      open(released, { [ME]: ok(rolePrincipal([role])) });
      await screen.findByTestId('package-gate');
      await waitFor(() => expect(sentTo(ME)).toBe(true));
      expect(screen.queryByTestId('package-correct'), role).not.toBeInTheDocument();
    }
    // And no package short of Released offers it, to anyone.
    cleanup();
    vi.restoreAllMocks();
    open(overriddenDetailFixture({ state: 'InReview', rowVersion: 5 }), {
      [ME]: ok(rolePrincipal(['investor_relations'])),
    });
    await screen.findByTestId('package-gate');
    await waitFor(() => expect(sentTo(ME)).toBe(true));
    expect(screen.queryByTestId('package-correct')).not.toBeInTheDocument();
  });

  it('reads a package of a client the reader does not read as not found', async () => {
    params.id = PKG_ID.draft;
    mockApi({ [detailPath(PKG_ID.draft)]: failing(404, detailPath(PKG_ID.draft)) });
    renderWithQuery(<PackageDetailPage />);
    expect(await screen.findByText('Package not found')).toBeInTheDocument();
    expect(screen.getByTestId('error-state')).toHaveTextContent(
      'There is no package at this address that you can open.',
    );
    // The page keeps its header and trail, so the reader can go back to the list.
    expect(screen.getByRole('heading', { level: 1, name: 'Client package' })).toBeInTheDocument();
    expect(
      within(screen.getByRole('navigation', { name: 'Breadcrumb' })).getByRole('link', {
        name: 'Packages',
      }),
    ).toHaveAttribute('href', '/reporting/packages');
    expect(document.body.textContent).not.toMatch(IDENTIFIER);
  });

  it('tells a role that reads no package that it is not visible to the role', async () => {
    params.id = PKG_ID.draft;
    mockApi({ [detailPath(PKG_ID.draft)]: failing(403, detailPath(PKG_ID.draft)) });
    renderWithQuery(<PackageDetailPage />);
    expect(await screen.findByText('This package: not visible to your role')).toBeInTheDocument();
    expect(screen.getByTestId('package-unavailable')).toHaveTextContent(
      'Investor relations read the packages of the clients they are entitled to',
    );
  });
});

describe('the cards of a reporting package', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('reads every card of a draft as not generated yet, with no figure and no table', async () => {
    open(packageDetailFixture());
    await screen.findByTestId('package-banner');
    for (const card of GENERATED_CARDS) {
      expect(screen.getByTestId(card), card).toHaveTextContent('Not generated yet');
      expect(within(screen.getByTestId(card)).queryByRole('table'), card).not.toBeInTheDocument();
    }
    expect(screen.queryByTestId('package-hash')).not.toBeInTheDocument();
    expect(screen.getByTestId('action-log')).toHaveTextContent('No actions yet');
    // Nothing on the page stands in for a figure that does not exist yet.
    expect(document.body.textContent).not.toMatch(/\$\d/);
  });

  it('shows the failed check with what it expected and found, and the passed ones behind a toggle', async () => {
    open(generatedDetailFixture());
    const checks = await screen.findByTestId('package-checks');
    expect(checks).toHaveTextContent('Run 1');
    expect(
      within(screen.getByRole('table', { name: 'Checks' }))
        .getAllByRole('columnheader')
        .map((th) => th.textContent),
    ).toEqual(['Result', 'Check', 'About', 'Expected', 'Found', 'Detail']);
    // Labelled final over a stale mark: expected preliminary, found final.
    expect(cellsOf('Checks')).toEqual([
      [
        'Failed',
        'Preliminary or final, gross or net',
        'Preliminary or final label',
        'Preliminary',
        'Final',
        'The package says final while a position carries a mark for an earlier period.',
      ],
    ]);
    expect(within(checks).getByText('Failed')).toHaveClass('pb-badge-bad');
    const toggle = screen.getByRole('button', { name: 'Show the 26 checks that passed' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    // A quiet toggle whose chevron turns when the rows are shown.
    expect(toggle.querySelector('.pb-pkg-toggle-chevron')).not.toBeNull();
    await userEvent.click(toggle);
    const rows = cellsOf('Checks');
    expect(rows).toHaveLength(27);
    // Only the rows the reader asked for carry the class that fades them in.
    const bodyRows = within(screen.getByRole('table', { name: 'Checks' }))
      .getAllByRole('row')
      .slice(1);
    expect(bodyRows.map((tr) => tr.classList.contains('pb-pkg-passed'))).toEqual([
      false,
      ...Array<boolean>(26).fill(true),
    ]);
    // The failed check stays first; every other row passed.
    expect(rows[0]![0]).toBe('Failed');
    expect(rows.slice(1).every((cells) => cells[0] === 'Passed')).toBe(true);
    const hide = screen.getByRole('button', { name: 'Hide the checks that passed' });
    expect(hide).toHaveAttribute('aria-expanded', 'true');
    await userEvent.click(hide);
    expect(cellsOf('Checks')).toHaveLength(1);
  });

  it('shows the three stored lines of a package, with no totals row', async () => {
    open(generatedDetailFixture());
    const positions = await screen.findByTestId('package-positions');
    expect(positions).toHaveTextContent('3 positions');
    // Every position or no package (decision 0031 S11): the note never says some may be missing.
    expect(screen.getByTestId('package-positions-note')).toHaveTextContent(
      "Every position the client held in the quarter, and every earlier sale that was still being paid, as the record stood when Imogen Tavares generated it. A package is only generated by someone who can read every one of the client's positions.",
    );
    expect(screen.getByTestId('package-positions-note')).not.toHaveTextContent(/not included/);
    expect(
      within(screen.getByRole('table', { name: 'Positions' }))
        .getAllByRole('columnheader')
        .map((th) => th.textContent),
    ).toEqual([
      'Position',
      'Begin NAV',
      'Contributions',
      'Distributions',
      'Gain or loss',
      'End NAV',
      'Mark',
    ]);
    expect(cellsOf('Positions')).toEqual([
      // Held and marked for the quarter.
      ['INV-0001', '$11.9M', '$0.3M', '$0.0M', '$0.3M', '$12.5M', 'Quarter end'],
      // No locked mark for the quarter: the prior mark less the quarter's distribution.
      ['INV-0002', '$4.2M', '$0.0M', '$0.1M', '$0.0M', '$4.1M', 'Rolled forward from Mar 31, 2025'],
      // Entered in the quarter: no begin NAV, and not a begin NAV of zero.
      ['INV-0003', 'New this quarter', '$8.0M', '$0.0M', '$0.3M', '$8.3M', 'Quarter end'],
    ]);
    // The quarter end's own mark reads quiet, so the roll-forward stands out; no figure is missing.
    expect(
      within(screen.getByRole('table', { name: 'Positions' }))
        .getAllByRole('cell')
        .filter((td) => td.classList.contains('pb-pkg-mark-default'))
        .map((td) => td.textContent),
    ).toEqual(['Quarter end', 'Quarter end']);
    expect(screen.queryByTestId('package-positions-notes')).not.toBeInTheDocument();
    expect(cellsOf('Footnotes')).toEqual([
      ['INV-0002', 'Carried at the mark of Mar 31, 2025, rolled forward for cash flows since.'],
    ]);
    // The client owns 20% of the vehicle: its share of each end NAV, as stored.
    expect(cellsOf('Client share')).toEqual([
      ['INV-0001', '20.0%', '$2.5M'],
      ['INV-0002', '20.0%', '$0.8M'],
      ['INV-0003', '20.0%', '$1.7M'],
    ]);
    expect(screen.queryByTestId('package-client-share-gaps')).not.toBeInTheDocument();
    expect(positions).not.toHaveTextContent(/total/i);
  });

  it('shows the figures of the three lines to the cent where a check compares them', async () => {
    open(generatedDetailFixture());
    await screen.findByTestId('package-checks');
    await showPassed(26);
    // Line 1: 12,450,950.25 - 11,900,000.00 - 300,000.00 + 0.00 = 250,950.25.
    expect(checkRow('NAV roll-forward', 'INV-0001').slice(3, 5)).toEqual([
      '$12,450,950.25',
      '$12,450,950.25',
    ]);
    expect(checkRow('Gain or loss sign', 'INV-0001').slice(3, 5)).toEqual([
      '$250,950.25',
      '$250,950.25',
    ]);
    expect(checkRow('Quarter starts from the prior locked mark', 'INV-0001').slice(3, 5)).toEqual([
      '$11,900,000.00',
      '$11,900,000.00',
    ]);
    // Line 2: 4,200,000.00 + 0.00 - 125,000.50 = 4,074,999.50, a gain of 0.00, 20% is 814,999.90.
    expect(checkRow('End NAV on record', 'INV-0002')[4]).toBe('$4,074,999.50');
    expect(checkRow('Gain or loss sign', 'INV-0002').slice(3, 5)).toEqual(['$0.00', '$0.00']);
    expect(checkRow('Client share of NAV', 'INV-0002').slice(3, 5)).toEqual([
      '$814,999.90',
      '$814,999.90',
    ]);
    expect(checkRow('Stale mark footnoted', 'INV-0002').slice(3, 5)).toEqual([
      'Jun 30, 2025',
      'Mar 31, 2025',
    ]);
    // Line 3: entered in the quarter, 8,310,000.00 - 8,000,000.00 = 310,000.00.
    expect(checkRow('Gain or loss sign', 'INV-0003').slice(3, 5)).toEqual([
      '$310,000.00',
      '$310,000.00',
    ]);
    expect(checkRow('End NAV on record', 'INV-0003')[4]).toBe('$8,310,000.00');
    // A check with nothing to expect shows the placeholder, never zero.
    expect(checkRow('End NAV on record', 'INV-0003')[3]).toBe('-');
    expect(checkRow('Nothing dated after the as-of date', 'Whole package').slice(3, 5)).toEqual([
      'Aug 15, 2025',
      'Jun 30, 2025',
    ]);
    expect(checkRow('Movers list', 'Whole package').slice(3, 5)).toEqual([
      'INV-0001, INV-0002',
      'INV-0001, INV-0002',
    ]);
    // No rule code and no id among all 26 rows: a client line reads as its position.
    expect(document.body.textContent).not.toMatch(IDENTIFIER);
    expect(document.body.textContent).not.toContain(CLIENT_ID.alpha);
  });

  it('shows the placeholder, with the reason, for a begin NAV or an end NAV the record does not hold', async () => {
    const base = packageContentFixture();
    const line = (overrides: Partial<ReportPackageLine>): ReportPackageLine => ({
      ...base.lines[0]!,
      ...overrides,
    });
    const content = packageContentFixture({
      status: 'preliminary',
      lines: [
        // Held, with no locked mark at the start of the quarter: no begin NAV and no gain.
        line({ ref: 'INV-0004', beginNav: null, gainLoss: null, recordedQuarterStartNav: null }),
        // No mark at all on or before the quarter end: no end NAV, and no client line.
        line({
          ref: 'INV-0005',
          beginNav: null,
          contributions: '0',
          gainLoss: null,
          endNav: null,
          endNavPeriodEnd: null,
          endNavMarkDate: null,
          recordedQuarterStartNav: null,
          latestFigureDate: null,
        }),
      ],
      movers: [],
      footnotes: [],
      clientLines: [
        { clientRef: CLIENT_ID.alpha, ref: 'INV-0004', ownershipPct: '0.2', nav: '2490190.05' },
      ],
    });
    open(generatedDetailFixture({ label: 'preliminary' }, content));
    await screen.findByTestId('package-positions');
    // Each placeholder carries the letter of its reason, said once under the table.
    const noStart = `-a ${NO_START_MARK}`;
    const noEnd = `-b ${NO_END_MARK}`;
    expect(cellsOf('Positions')).toEqual([
      ['INV-0004', noStart, '$0.3M', '$0.0M', noStart, '$12.5M', 'Quarter end'],
      ['INV-0005', noStart, '$0.0M', '$0.0M', noEnd, noEnd, noEnd],
    ]);
    expect(
      within(screen.getByTestId('package-positions-notes'))
        .getAllByRole('listitem')
        .map((li) => li.textContent),
    ).toEqual([`a. ${NO_START_MARK}`, `b. ${NO_END_MARK}`]);
    // The letter is drawn for the eye; a screen reader hears the reason in the cell instead.
    for (const letter of screen.getByRole('table', { name: 'Positions' }).querySelectorAll('sup'))
      expect(letter).toHaveAttribute('aria-hidden', 'true');
    // What a reader sees is the placeholder alone; the reason is its title.
    const table = screen.getByRole('table', { name: 'Positions' });
    const missing = [...table.querySelectorAll('td.is-missing')];
    expect(missing.map((td) => td.getAttribute('title'))).toEqual([
      NO_START_MARK,
      NO_START_MARK,
      NO_START_MARK,
      NO_END_MARK,
      NO_END_MARK,
      NO_END_MARK,
    ]);
    for (const td of missing) expect(td.firstChild?.textContent).toBe('-');
    // Never zero, and never another quarter's figure, in a cell with no figure.
    expect(cellsOf('Positions')[1]!.slice(4)).not.toContain('$0.0M');
    expect(cellsOf('Client share')).toEqual([['INV-0004', '20.0%', '$2.5M']]);
    expect(screen.getByTestId('package-client-share-gaps')).toHaveTextContent(
      '1 position of the package has no client line: no end NAV, or no ownership share on record.',
    );
    expect(screen.getByTestId('package-footnotes')).toHaveTextContent('No footnotes');
    // The checks say the same: failed, with the placeholder for what is not there.
    expect(checkRow('End NAV on record', 'INV-0005').slice(0, 1)).toEqual(['Failed']);
    expect(checkRow('End NAV on record', 'INV-0005').slice(3, 5)).toEqual(['-', '-']);
    expect(checkRow('Quarter starts from the prior locked mark', 'INV-0004').slice(3, 5)).toEqual([
      '-',
      '-',
    ]);
  });

  it('shows the placeholder for what was paid in and received when the package does not know it, never $0.0M', async () => {
    const [held, ...rest] = packageContentFixture().lines;
    const content = packageContentFixture({
      lines: [{ ...held!, contributions: null, distributions: null, gainLoss: null }, ...rest],
    });
    open(generatedDetailFixture({ label: 'preliminary' }, content));
    await screen.findByTestId('package-positions');
    // Both ends are on record, so only the payments between them are said to be missing, once.
    const unknown = `-a ${NO_PAYMENTS}`;
    expect(cellsOf('Positions')[0]).toEqual([
      'INV-0001',
      '$11.9M',
      unknown,
      unknown,
      unknown,
      '$12.5M',
      'Quarter end',
    ]);
    expect(
      within(screen.getByTestId('package-positions-notes'))
        .getAllByRole('listitem')
        .map((li) => li.textContent),
    ).toEqual([`a. ${NO_PAYMENTS}`]);
  });

  it('writes a package in euros in euros, and says which position is kept in another currency and at which rates', async () => {
    open(generatedDetailFixture({ label: 'preliminary' }, currencyContentFixture()), {
      '/api/v1/exports': exportRoute,
    });
    await screen.findByTestId('package-positions');
    expect(screen.getByTestId('package-banner')).toHaveTextContent('In EUR');
    expect(cellsOf('Positions')).toEqual([
      [
        'INV-0001 Meridian Data Partners Kept in GBP',
        'EUR 11.9M',
        'EUR 0.3M',
        'EUR 0.0M',
        'EUR 0.3M',
        'EUR 12.5M',
        'Quarter end',
      ],
      [
        'INV-0002 Harbor Point Logistics',
        'EUR 4.2M',
        'EUR 0.0M',
        'EUR 0.1M',
        'EUR 0.0M',
        'EUR 4.1M',
        'Rolled forward from Mar 31, 2025',
      ],
      [
        'INV-0003 Tidewater Analytics',
        'New this quarter',
        'EUR 8.0M',
        'EUR 0.0M',
        'EUR 0.3M',
        'EUR 8.3M',
        'Quarter end',
      ],
    ]);
    expect(cellsOf('Client share').map((cells) => cells[2])).toEqual([
      'EUR 2.5M',
      'EUR 0.8M',
      'EUR 1.7M',
    ]);
    expect(cellsOf('Footnotes')).toEqual([
      [
        'INV-0001 Meridian Data Partners',
        'Kept in GBP and shown in EUR at the exchange rates on record.',
      ],
      [
        'INV-0002 Harbor Point Logistics',
        'Carried at the mark of Mar 31, 2025, rolled forward for cash flows since.',
      ],
    ]);
    await userEvent.click(
      screen.getByRole('button', { name: /^Show the \d+ checks that passed$/ }),
    );
    expect(checkRow('NAV roll-forward', 'INV-0001 Meridian Data Partners').slice(3, 5)).toEqual([
      'EUR 12,450,950.25',
      'EUR 12,450,950.25',
    ]);
    // Nothing of the package is in dollars, so nothing on the page is.
    expect(screen.getByTestId('package-detail')).not.toHaveTextContent('$');
    // Its files say so too, and which position is kept in another currency.
    const taken = await tablesTaken();
    expect(taken.flatMap(({ wrong }) => wrong)).toEqual([]);
    const says = new Map(taken.map(({ title, file }) => [title, file.about.get('Currency')]));
    expect(says.get('Positions')).toBe(
      'EUR, amounts in full. What is kept in another currency is converted at the exchange rates on record',
    );
    says.delete('Positions');
    expect(new Set(says.values())).toEqual(
      new Set(['EUR unless a column says otherwise, amounts in full']),
    );
  });

  it('names the exchange rate a figure waits for, and never calls it a missing mark or payment', async () => {
    open(generatedDetailFixture({ label: 'preliminary' }, currencyContentFixture(true)), {
      '/api/v1/exports': exportRoute,
    });
    await screen.findByTestId('package-positions');
    const why = 'Not calculable: no exchange rate for GBP on May 14, 2025';
    expect(cellsOf('Positions')[0]).toEqual([
      'INV-0001 Meridian Data Partners Kept in GBP',
      'EUR 11.9M',
      `-a ${why}`,
      'EUR 0.0M',
      `-a ${why}`,
      'EUR 12.5M',
      'Quarter end',
    ]);
    expect(
      within(screen.getByTestId('package-positions-notes'))
        .getAllByRole('listitem')
        .map((li) => li.textContent),
    ).toEqual([`a. ${why}`]);
    const { file } = await downloadOf('Positions');
    const said = file.headings.indexOf('What is missing');
    expect(file.rows.map((row) => row[said]?.text)).toEqual([why, '', '']);
  });

  it('names a position by its company when the reader can list it, and by its number alone when not', async () => {
    open(generatedDetailFixture(), { [POSITIONS]: ok(investmentPageFixture(activePositions())) });
    await screen.findByTestId('package-positions');
    // The list answers after the package: the name joins the number once it has.
    await waitFor(() =>
      expect(cellsOf('Positions')[0]![0]).toBe('INV-0001 Meridian Data Partners'),
    );
    expect(cellsOf('Positions').map((cells) => cells[0])).toEqual([
      'INV-0001 Meridian Data Partners',
      'INV-0002',
      'INV-0003',
    ]);
    expect(cellsOf('Client share')[0]![0]).toBe('INV-0001 Meridian Data Partners');
    // The number is written as the app writes an identifier everywhere, on one line; the company
    // follows it in the cell's own weight.
    for (const table of ['Positions', 'Footnotes', 'Client share']) {
      const header = within(screen.getByRole('table', { name: table })).getAllByRole(
        'rowheader',
      )[0]!;
      const number = within(header).getByText(/^INV-000\d$/);
      expect(number, table).toHaveClass('pb-key', 'pb-nowrap');
      expect(header.querySelectorAll('.pb-key'), table).toHaveLength(1);
    }
    await showPassed(26);
    expect(checkRow('NAV roll-forward', 'INV-0001 Meridian Data Partners')[0]).toBe('Passed');
    expect(checkRow('Movers list', 'Whole package')[3]).toBe(
      'INV-0001 Meridian Data Partners, INV-0002',
    );
    expect(checkRow('Client share of NAV', 'INV-0001 Meridian Data Partners')[0]).toBe('Passed');
  });

  it('shows the company beside its number when the content names it, and the sentence the content carries for a footnote', async () => {
    const company = (name: string) => ({
      company: name,
      vehicle: 'Harbor Co-Invest Fund I',
      sponsor: 'Longshore Partners',
    });
    const content = packageContentFixture({
      contentVersion: 2,
      names: {
        client: 'Client Alpha Pension',
        lines: {
          'INV-0001': company('Meridian Data Holdings'),
          'INV-0003': company('Saltmarsh Foods'),
        },
      },
      notes: [
        { code: 'classification', text: 'Highly Confidential.' },
        { code: 'stale_valuation', text: 'Held at the mark of {markDate}, as approved.' },
      ],
    });
    // The reader's own list names INV-0001 another way, and names INV-0002, which this content
    // leaves unnamed.
    const listed = activePositions();
    open(generatedDetailFixture({}, content), {
      [POSITIONS]: ok(
        investmentPageFixture([
          ...listed,
          { ...listed[0]!, investmentNumber: 'INV-0002', companyName: 'Tidewater Analytics' },
        ]),
      ),
    });
    await screen.findByTestId('package-positions');
    // Before the list answers: the names the content carries.
    expect(cellsOf('Positions').map((cells) => cells[0])).toEqual([
      'INV-0001 Meridian Data Holdings',
      'INV-0002',
      'INV-0003 Saltmarsh Foods',
    ]);
    // Once it has: the list names only what the content does not, and the package keeps the
    // name it was generated with.
    await waitFor(() => expect(cellsOf('Positions')[1]![0]).toBe('INV-0002 Tidewater Analytics'));
    expect(cellsOf('Positions')[0]![0]).toBe('INV-0001 Meridian Data Holdings');
    expect(cellsOf('Client share')[0]![0]).toBe('INV-0001 Meridian Data Holdings');
    // The Footnotes card reads the content's sentence, filled with the date of the line's mark.
    expect(cellsOf('Footnotes')).toEqual([
      ['INV-0002 Tidewater Analytics', 'Held at the mark of Mar 31, 2025, as approved.'],
    ]);
  });

  it('says an override once, with who, when and why, and marks the check it covers', async () => {
    open(overriddenDetailFixture());
    const checks = await screen.findByTestId('package-checks');
    expect(screen.getByTestId('package-override')).toHaveTextContent(
      '1 failed check overridden by Morgan Lindqvist, Aug 16, 2025 09:00:00 UTC. Reason: The stale mark is disclosed in the cover letter.',
    );
    expect(cellsOf('Checks').map((cells) => cells[0])).toEqual(['Overridden']);
    expect(within(checks).getByText('Overridden')).toHaveClass('pb-badge-watch');
    expect(screen.queryByTestId('package-checks-passed')).not.toBeInTheDocument();
  });

  it('says that every check passed and keeps them behind the toggle', async () => {
    const content = packageContentFixture({ status: 'preliminary' });
    open(generatedDetailFixture({ label: 'preliminary' }, content));
    await screen.findByTestId('package-checks');
    expect(screen.getByTestId('package-checks-passed')).toHaveTextContent('All 27 checks passed.');
    expect(screen.queryByRole('table', { name: 'Checks' })).not.toBeInTheDocument();
    expect(screen.queryByTestId('package-override')).not.toBeInTheDocument();
    await showPassed(27);
    expect(cellsOf('Checks')).toHaveLength(27);
  });

  it('shows the hash of the content in full once the package is approved, and not before', async () => {
    const hash = 'a1b2c3d4'.repeat(8);
    open(
      overriddenDetailFixture({
        state: 'Approved',
        reviewer: PKG_PERSON.approver,
        approvedAt: '2025-08-18T14:05:00.000Z',
        contentHash: hash,
        rowVersion: 6,
      }),
    );
    const shown = await screen.findByTestId('package-hash');
    expect(shown).toHaveTextContent('Content hash (SHA-256)');
    expect(shown).toHaveTextContent(hash);
    expect(shown).toHaveTextContent('Taken over everything this package shows, as approved.');
    cleanup();
    vi.restoreAllMocks();
    open(overriddenDetailFixture({ state: 'InReview', rowVersion: 5 }));
    await screen.findByTestId('package-banner');
    expect(screen.queryByTestId('package-hash')).not.toBeInTheDocument();
  });

  it('draws the seal beside the content hash from Approved on, from that hash, and never before', async () => {
    const hash = 'a1b2c3d4'.repeat(8);
    const sealName = `Seal of the lock, drawn from its hash, which begins ${hash.slice(0, 8)}`;
    for (const state of ['Approved', 'Released'] as const) {
      open(
        overriddenDetailFixture({
          state,
          reviewer: PKG_PERSON.approver,
          approvedAt: '2025-08-18T14:05:00.000Z',
          contentHash: hash,
          rowVersion: 6,
        }),
      );
      const shown = await screen.findByTestId('package-hash');
      const seal = within(screen.getByTestId('package-gate')).getByRole('img', { name: sealName });
      // One row: the seal first, then the hash it is drawn from. It lands still on a load.
      expect(seal.parentElement?.firstElementChild).toBe(seal);
      expect(seal.parentElement).toContainElement(shown);
      expect(seal).toHaveClass('pb-mark', { exact: true });
      cleanup();
      vi.restoreAllMocks();
    }
    for (const fixture of [
      packageDetailFixture(),
      generatedDetailFixture(),
      overriddenDetailFixture(),
      overriddenDetailFixture({ state: 'InReview', rowVersion: 5 }),
    ]) {
      open(fixture);
      await screen.findByTestId('package-banner');
      expect(screen.queryByRole('img', { name: /Seal of the lock/ })).not.toBeInTheDocument();
      cleanup();
      vi.restoreAllMocks();
    }
  });

  it('lists the tie-out explanations by position and says what a begin NAV is tied to', async () => {
    open(generatedDetailFixture());
    const first = await screen.findByTestId('package-explanations');
    expect(first).toHaveTextContent(
      'No package of an earlier quarter was released to this client on this basis, so there is nothing to tie to.',
    );
    // With nothing to tie to, the sentence says why and no empty table or second line follows.
    expect(within(first).queryByRole('table')).not.toBeInTheDocument();
    expect(first).not.toHaveTextContent('No explanations recorded');
    cleanup();
    vi.restoreAllMocks();
    // With a release to tie to and nothing explained, the card says that none is recorded: the
    // sentence above it says only what a difference would need.
    open(
      generatedDetailFixture(
        {},
        packageContentFixture({
          priorRelease: {
            endNav: { 'INV-0001': '11900000', 'INV-0002': '4200000' },
            explanations: {},
          },
        }),
      ),
    );
    const none = await screen.findByTestId('package-explanations');
    expect(none).toHaveTextContent(
      'Each begin NAV is tied to the end NAV of the last package released to this client on this basis.',
    );
    expect(none).toHaveTextContent('No explanations recorded');
    expect(within(none).queryByRole('table')).not.toBeInTheDocument();
    cleanup();
    vi.restoreAllMocks();
    const explanations = {
      'INV-0002': 'A late distribution was booked to the prior quarter.',
      'INV-0001': 'The March mark was restated after the release.',
    };
    const content = packageContentFixture({
      priorRelease: {
        endNav: { 'INV-0001': '11500000', 'INV-0002': '4300000' },
        explanations,
      },
    });
    open(generatedDetailFixture({ tieOutExplanations: explanations }, content));
    const card = await screen.findByTestId('package-explanations');
    expect(card).toHaveTextContent(
      'Each begin NAV is tied to the end NAV of the last package released to this client on this basis.',
    );
    expect(cellsOf('Tie-out explanations')).toEqual([
      ['INV-0001', 'The March mark was restated after the release.'],
      ['INV-0002', 'A late distribution was booked to the prior quarter.'],
    ]);
    // An explained difference passes its tie-out: last released against this begin NAV, to the cent.
    // With a release to tie to, each line has its own tie-out, so the run has 29 checks.
    await showPassed(28);
    expect(checkRow('Ties to the last released package', 'INV-0001').slice(3, 5)).toEqual([
      '$11,500,000.00',
      '$11,900,000.00',
    ]);
  });

  it('gives every table of the package as a file that says the same (decision 0041, D31)', async () => {
    const detail = realizedDetailFixture();
    const explanations = { 'INV-0001': 'The March mark was restated after the release.' };
    open(
      {
        ...detail,
        content: {
          ...detail.content!,
          priorRelease: { endNav: { 'INV-0001': '11500000', 'INV-0002': '4200000' }, explanations },
        },
        tieOutExplanations: explanations,
        sendBacks: [
          {
            at: '2025-08-16T10:00:00.000Z',
            by: PKG_PERSON.approver,
            from: 'QAPassed',
            reason: 'A position is missing its sponsor note',
          },
        ],
      },
      { '/api/v1/exports': exportRoute },
    );
    await screen.findByTestId('package-banner');
    await showPassed(26);
    const { titles, wrong } = await everyFile();
    expect(wrong).toEqual([]);
    expect(titles).toEqual([
      'Sent back',
      'Checks',
      'Positions',
      'Overrides',
      'Footnotes',
      'Client share',
      'Tie-out explanations',
      'Change log',
      'Overrides set or withdrawn',
    ]);
  });

  it('lists the generation runs newest first and says where the other steps are', async () => {
    const detail = generatedDetailFixture();
    const first = detail.changeLog[0]!;
    open({
      ...detail,
      changeLog: [
        first,
        { ...first, at: '2025-08-16T08:00:00.000Z', by: PKG_PERSON.operations, runNo: 2 },
      ],
    });
    const log = await screen.findByTestId('package-change-log');
    expect(log).toHaveTextContent('Generation runs. Every other step is in the audit trail.');
    expect(log).toHaveTextContent('Newest first');
    expect(
      within(screen.getByRole('table', { name: 'Change log' }))
        .getAllByRole('columnheader')
        .map((th) => th.textContent),
    ).toEqual(['Run', 'When', 'By', 'Positions', 'Checks', 'Failed']);
    expect(cellsOf('Change log')).toEqual([
      ['Run 2', 'Aug 16, 2025 08:00:00 UTC', 'Avery Mbeki', '3', '27', '1'],
      ['Run 1', 'Aug 15, 2025 10:12:00 UTC', 'Imogen Tavares', '3', '27', '1'],
    ]);
    // The figures are the reading of whoever ran the latest generation.
    expect(screen.getByTestId('package-positions-note')).toHaveTextContent(
      'as the record stood when Avery Mbeki generated it',
    );
    expect(PKG_PERIOD).toBe(detail.periodEnd);
  });

  it('lists the overrides set or withdrawn beside the runs, newest first, each with its own reason (decision 0031, S24)', async () => {
    const detail = realizedDetailFixture();
    const at = '2025-08-15T11:00:00.000Z';
    const reason = 'The sale agreement was terminated before signing.';
    const withdrawn = {
      ...detail.overrides[0]!,
      withdrawn: { by: PKG_PERSON.preparer, at, reason },
    };
    open({
      ...detail,
      overrides: [withdrawn],
      changeLog: [
        ...detail.changeLog,
        {
          at,
          by: PKG_PERSON.preparer,
          override: 'withdraw',
          elementId: withdrawn.elementId,
          value: 'full',
        },
      ],
    });
    const log = await screen.findByTestId('package-change-log');
    expect(log).toHaveTextContent(
      'Generation runs and the overrides set or withdrawn. Every other step is in the audit trail.',
    );
    expect(cellsOf('Change log')).toHaveLength(1);
    // The second table says what it lists before it starts.
    expect(log).toHaveTextContent(
      'The overrides set or withdrawn, newest first, each with its reason.',
    );
    expect(cellsOf('Overrides set or withdrawn')).toEqual([
      [
        'Aug 15, 2025 11:00:00 UTC',
        'Imogen Tavares',
        'INV-0002 Harbor Point Logistics',
        'Withdrew Full',
        reason,
      ],
      [
        'Aug 15, 2025 09:30:00 UTC',
        'Imogen Tavares',
        'INV-0002 Harbor Point Logistics',
        'Set to Full',
        OVERRIDE_REASON,
      ],
    ]);
    // The element is said by its position: no identifier reaches the page.
    expect(log.textContent).not.toMatch(/realization:/);
  });
});

describe('the files of a reporting package', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  const FILE = packageFileFixture();
  const approved = (overrides: Partial<ReportPackageDetail> = {}): ReportPackageDetail =>
    overriddenDetailFixture({
      state: 'Approved',
      reviewer: PKG_PERSON.approver,
      approvedAt: '2025-08-18T14:05:00.000Z',
      contentHash: 'a1b2c3d4'.repeat(8),
      rowVersion: 6,
      files: [FILE],
      ...overrides,
    });
  const filePath = (id: string): string => `${detailPath(id)}/files/${FILE.code}`;

  it('lists the file with its format, size and hash from Approved on, and says when it is made before that', async () => {
    for (const detail of [approved(), approved({ state: 'Released' })]) {
      open(detail);
      const card = await screen.findByTestId('package-files');
      expect(within(card).getByRole('heading', { name: 'Files' })).toBeInTheDocument();
      const rows = within(card).getAllByTestId('package-file');
      expect(rows).toHaveLength(1);
      const row = rows[0]!;
      expect(row).toHaveTextContent('Quarterly report');
      expect(row).toHaveTextContent('Excel workbook');
      expect(row).toHaveTextContent('8,412 bytes');
      expect(row).toHaveTextContent('2025-q2-gross-v1.xlsx');
      // The first and last characters of the hash; the whole value when the reader asks.
      const hash = within(row).getByTestId('package-file-hash');
      expect(hash).toHaveTextContent('01234567…89abcdef');
      expect(hash).not.toHaveTextContent(FILE.sha256);
      const whole = within(row).getByRole('button', { name: 'Show the whole hash' });
      expect(whole).toHaveAttribute('aria-expanded', 'false');
      await userEvent.click(whole);
      expect(hash).toHaveTextContent(FILE.sha256);
      expect(within(row).getByRole('button', { name: 'Show less of the hash' })).toHaveAttribute(
        'aria-expanded',
        'true',
      );
      expect(within(row).getByRole('button', { name: 'Download' })).toBeEnabled();
      expect(card).not.toHaveTextContent(IDENTIFIER);
      cleanup();
      vi.restoreAllMocks();
    }
    for (const detail of [
      packageDetailFixture(),
      generatedDetailFixture(),
      overriddenDetailFixture({ state: 'InReview', rowVersion: 5 }),
    ]) {
      open(detail);
      const card = await screen.findByTestId('package-files');
      expect(card).toHaveTextContent(
        'No file yet. The files are made when the package is approved.',
      );
      expect(within(card).queryByTestId('package-file')).not.toBeInTheDocument();
      expect(within(card).queryByRole('button')).not.toBeInTheDocument();
      cleanup();
      vi.restoreAllMocks();
    }
  });

  it('at QA passed and In review lists a review copy of each file the package will have, marked not approved, and reads each from the review route', async () => {
    const { bytes: _bytes, sha256: _sha, ...kept } = FILE;
    const workbook = { ...kept, fileName: '2025-q2-gross-v1-review.xlsx' };
    const deck = {
      ...workbook,
      code: 'client_summary_deck',
      format: 'pptx' as const,
      title: 'Quarterly summary',
      fileName: '2025-q2-gross-v1-review.pptx',
      mediaType: DECK_MEDIA_TYPE,
    };
    const reviewPath = (id: string, code: string): string =>
      `${detailPath(id)}/files/${code}/review`;
    // The review copy of the workbook, as the product's own writer makes one: its cover says so.
    const sheet = writeStyledWorkbook({
      sheets: [
        {
          name: 'Cover',
          rows: [
            [
              { t: 'text', v: 'Content hash (SHA-256)', style: 'label' },
              { t: 'text', v: REVIEW_COPY_WORDS },
            ],
          ],
        },
      ],
    });
    Object.defineProperty(URL, 'createObjectURL', {
      value: () => 'blob:review-copy',
      configurable: true,
    });
    Object.defineProperty(URL, 'revokeObjectURL', { value: vi.fn(), configurable: true });
    for (const state of ['QAPassed', 'InReview'] as const) {
      const clicked: string[] = [];
      vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
        this: HTMLAnchorElement,
      ) {
        clicked.push(this.download);
      });
      const detail = overriddenDetailFixture({
        state,
        rowVersion: 5,
        reviewCopies: [workbook, deck],
      });
      open(detail, { [reviewPath(detail.id, workbook.code)]: okBytes(sheet, WORKBOOK_MEDIA_TYPE) });
      const card = await screen.findByTestId('package-files');
      expect(card, state).toHaveTextContent(REVIEW_COPIES_NOTE);
      expect(card).not.toHaveTextContent('No file yet');
      const rows = within(card).getAllByTestId('package-file');
      expect(rows.map((row) => row.querySelector('.pb-pkg-file-title')?.textContent)).toEqual([
        'Quarterly report',
        'Quarterly summary',
      ]);
      // A review copy is never kept: it has no size and no hash on record, and says it is not approved.
      for (const row of rows) {
        expect(within(row).getByTestId('package-file-review')).toHaveTextContent(
          'Review copy, not approved',
        );
        expect(within(row).queryByTestId('package-file-hash')).not.toBeInTheDocument();
        expect(row).not.toHaveTextContent('bytes');
        expect(within(row).getByRole('button', { name: 'Download' })).toBeEnabled();
        expect(within(row).getByRole('button', { name: 'Look inside' })).toBeEnabled();
      }
      expect(rows[0]).toHaveTextContent('Excel workbook');
      expect(rows[0]).toHaveTextContent('2025-q2-gross-v1-review.xlsx');
      expect(rows[1]).toHaveTextContent('PowerPoint deck');
      // Download hands the browser the review copy under its own name, read from the review route.
      await userEvent.click(within(rows[0]!).getByRole('button', { name: 'Download' }));
      await waitFor(() => expect(clicked).toEqual(['2025-q2-gross-v1-review.xlsx']));
      expect(await screen.findByTestId('package-action-status')).toHaveTextContent(
        'Download started: 2025-q2-gross-v1-review.xlsx',
      );
      const call = vi
        .mocked(globalThis.fetch)
        .mock.calls.find(
          ([input]) =>
            typeof input === 'string' && input.endsWith(reviewPath(detail.id, workbook.code)),
        );
      expect(new Headers(call?.[1]?.headers).get('accept')).toBe(WORKBOOK_MEDIA_TYPE);
      // Look inside reads the review copy's own bytes.
      await userEvent.click(within(rows[0]!).getByRole('button', { name: 'Look inside' }));
      expect(await within(rows[0]!).findByRole('table', { name: 'Cover' })).toHaveTextContent(
        REVIEW_COPY_WORDS,
      );
      // Nothing is read from the route of a kept file.
      expect(sentTo(filePath(detail.id))).toBe(false);
      cleanup();
      vi.restoreAllMocks();
    }
  });

  it('says why a package can have no file, before the approval and after it', async () => {
    const sentences = {
      net_basis: 'Net figures are not worked out yet, so a net package has no file.',
      content_before_files:
        'This package was generated before files existed. Start a new version to get a file.',
      too_large: 'One of the files would be over the size limit, so none was made.',
      template_missing: 'No file template is on record for this package, so it has no file.',
    } as const;
    for (const [fileRefusal, sentence] of Object.entries(sentences) as [
      keyof typeof sentences,
      string,
    ][]) {
      for (const detail of [
        generatedDetailFixture({ fileRefusal }),
        approved({ files: [], fileRefusal }),
      ]) {
        open(detail);
        const card = await screen.findByTestId('package-files');
        expect(card, fileRefusal).toHaveTextContent(`No file. ${sentence}`);
        expect(card).not.toHaveTextContent('is made when');
        expect(within(card).queryByRole('button')).not.toBeInTheDocument();
        cleanup();
        vi.restoreAllMocks();
      }
    }
  });

  it('names beside the release gate, before the approval, the files the package will become, in plain words, and leaves the files to the Files card once it is approved (S25 decision 8)', async () => {
    const content = packageContentFixture();
    const vehicles = ['Beach Co-Invest Fund I', 'Beach CV Fund II', 'Beach Co-Invest Fund I'];
    const names = {
      client: 'Client Alpha Pension',
      lines: Object.fromEntries(
        content.lines.map((line, i) => [
          line.ref,
          { company: `Company ${i + 1}`, vehicle: vehicles[i] ?? '', sponsor: 'Sponsor One' },
        ]),
      ),
    };
    const { bytes: _bytes, sha256: _sha, fileName: _name, mediaType: _type, ...workbook } = FILE;
    const deck = {
      ...workbook,
      code: 'client_summary_deck',
      templateVersion: 2,
      format: 'pptx' as const,
      title: 'Quarterly summary',
    };
    const document = (vehicleRef: string) => ({
      ...workbook,
      code: 'vehicle_quarterly_document',
      format: 'docx' as const,
      vehicleRef,
    });
    const plannedFiles = [workbook, deck, document('1'), document('2')];
    const before = [
      generatedDetailFixture({ state: 'Generated' }),
      generatedDetailFixture({ state: 'QAFailed' }),
      overriddenDetailFixture({ state: 'QAPassed', rowVersion: 5 }),
      overriddenDetailFixture({ state: 'InReview', rowVersion: 5 }),
    ];
    for (const at of before) {
      open({ ...at, content: { ...content, names }, plannedFiles });
      const gate = await screen.findByTestId('package-gate');
      const planned = within(gate).getByTestId('package-planned-files');
      expect(planned, at.state).toHaveTextContent('Once approved, this package becomes 4 files:');
      expect(
        within(planned)
          .getAllByRole('listitem')
          .map((item) => item.textContent),
      ).toEqual([
        'Quarterly report, an Excel workbook',
        'Quarterly summary, a PowerPoint deck',
        'Quarterly report for Beach Co-Invest Fund I, a Word document',
        'Quarterly report for Beach CV Fund II, a Word document',
      ]);
      // Plain words only: no template code, version or place.
      expect(planned).not.toHaveTextContent(/client_|vehicle_|_deck|version/i);
      expect(planned).not.toHaveTextContent(IDENTIFIER);
      cleanup();
      vi.restoreAllMocks();
    }
    // A smaller spec names fewer files, and one file is one.
    open({ ...before[3]!, content: { ...content, names }, plannedFiles: [workbook] });
    const one = within(await screen.findByTestId('package-gate')).getByTestId(
      'package-planned-files',
    );
    expect(one).toHaveTextContent('Once approved, this package becomes 1 file:');
    expect(
      within(one)
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual(['Quarterly report, an Excel workbook']);
    cleanup();
    vi.restoreAllMocks();
    // Nothing is named for a Draft, for a package that can have no file, or once it is approved:
    // from then on the Files card lists the files themselves.
    for (const detail of [
      packageDetailFixture(),
      generatedDetailFixture({ basis: 'net', fileRefusal: 'net_basis' }),
      approved(),
    ]) {
      open(detail);
      const gate = await screen.findByTestId('package-gate');
      expect(within(gate).queryByTestId('package-planned-files'), detail.state).toBeNull();
      cleanup();
      vi.restoreAllMocks();
    }
    open(approved());
    const files = await screen.findByTestId('package-files');
    expect(within(files).getAllByTestId('package-file')).toHaveLength(1);
  });

  it("hands the file's bytes to the browser under its name when the reader downloads it", async () => {
    const bytes = new Uint8Array([80, 75, 3, 4, 20, 0, 0, 0, 255, 128]);
    const created: Blob[] = [];
    Object.defineProperty(URL, 'createObjectURL', {
      value: (blob: Blob) => {
        created.push(blob);
        return 'blob:package-file';
      },
      configurable: true,
    });
    Object.defineProperty(URL, 'revokeObjectURL', { value: vi.fn(), configurable: true });
    const clicked: { href: string; download: string }[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      clicked.push({ href: this.href, download: this.download });
    });
    const detail = approved();
    open(detail, { [filePath(detail.id)]: okBytes(bytes, WORKBOOK_MEDIA_TYPE) });
    const row = await screen.findByTestId('package-file');
    await userEvent.click(within(row).getByRole('button', { name: 'Download' }));
    await waitFor(() => expect(clicked).toHaveLength(1));
    expect(clicked[0]).toEqual({ href: 'blob:package-file', download: FILE.fileName });
    expect(created[0]?.type).toBe(WORKBOOK_MEDIA_TYPE);
    expect(new Uint8Array((await created[0]?.arrayBuffer()) ?? new ArrayBuffer(0))).toEqual(bytes);
    // The read asks for the workbook, at the address the contract names.
    const call = vi
      .mocked(globalThis.fetch)
      .mock.calls.find(
        ([input]) => typeof input === 'string' && input.endsWith(filePath(detail.id)),
      );
    expect(new Headers(call?.[1]?.headers).get('accept')).toBe(WORKBOOK_MEDIA_TYPE);
    expect(await screen.findByTestId('package-action-status')).toHaveTextContent(
      `Download started: ${FILE.fileName}`,
    );
  });

  it('says so when the file cannot be read, and hands the browser nothing', async () => {
    const click = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => undefined);
    const detail = approved();
    // The mock answers 404 for the file route: the file is not the reader's.
    open(detail);
    const row = await screen.findByTestId('package-file');
    await userEvent.click(within(row).getByRole('button', { name: 'Download' }));
    await waitFor(() =>
      expect(screen.getByTestId('package-action-status')).toHaveTextContent(
        `Download of ${FILE.fileName}: Not found`,
      ),
    );
    expect(click).not.toHaveBeenCalled();
    expect(within(row).getByRole('button', { name: 'Download' })).toBeEnabled();
  });

  it('lists a Word document for each vehicle under the workbook, by the name the content gives the vehicle, and reads each by its place', async () => {
    const content = packageContentFixture();
    // The content as generation writes it since files exist: the vehicle of each position.
    const vehicles = ['Beach Co-Invest Fund I', 'Beach CV Fund II', 'Beach Co-Invest Fund I'];
    const names = {
      client: 'Client Alpha Pension',
      lines: Object.fromEntries(
        content.lines.map((line, i) => [
          line.ref,
          { company: `Company ${i + 1}`, vehicle: vehicles[i] ?? '', sponsor: 'Sponsor One' },
        ]),
      ),
    };
    const document = (vehicleRef: string) =>
      packageFileFixture({
        code: 'vehicle_quarterly_document',
        format: 'docx',
        vehicleRef,
        fileName: `2025-q2-gross-v1-vehicle-${vehicleRef}.docx`,
        mediaType: DOCUMENT_MEDIA_TYPE,
        sha256: `${vehicleRef}123456789abcdef`.repeat(4),
      });
    const detail = approved({
      state: 'Released',
      content: { ...content, names },
      files: [FILE, document('1'), document('2')],
    });
    const second = `${detailPath(detail.id)}/files/vehicle_quarterly_document?vehicle=2`;
    const bytes = new Uint8Array([80, 75, 3, 4, 9]);
    const created: Blob[] = [];
    Object.defineProperty(URL, 'createObjectURL', {
      value: (blob: Blob) => {
        created.push(blob);
        return 'blob:package-file';
      },
      configurable: true,
    });
    Object.defineProperty(URL, 'revokeObjectURL', { value: vi.fn(), configurable: true });
    const clicked: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      clicked.push(this.download);
    });
    open(detail, { [second]: okBytes(bytes, DOCUMENT_MEDIA_TYPE) });
    const rows = within(await screen.findByTestId('package-files')).getAllByTestId('package-file');
    expect(rows.map((row) => row.querySelector('.pb-pkg-file-title')?.textContent)).toEqual([
      'Quarterly report',
      'Quarterly report: Beach Co-Invest Fund I',
      'Quarterly report: Beach CV Fund II',
    ]);
    for (const row of rows) {
      expect(within(row).getByRole('button', { name: 'Download' })).toBeEnabled();
      expect(within(row).getByRole('button', { name: 'Look inside' })).toBeEnabled();
    }
    expect(rows[1]).toHaveTextContent('Word document');
    expect(rows[1]).toHaveTextContent('2025-q2-gross-v1-vehicle-1.docx');
    // The second vehicle's document is read at its own address, as a Word document.
    await userEvent.click(within(rows[2]!).getByRole('button', { name: 'Download' }));
    await waitFor(() => expect(clicked).toEqual(['2025-q2-gross-v1-vehicle-2.docx']));
    expect(created[0]?.type).toBe(DOCUMENT_MEDIA_TYPE);
    const call = vi
      .mocked(globalThis.fetch)
      .mock.calls.find(([input]) => typeof input === 'string' && input.endsWith(second));
    expect(new Headers(call?.[1]?.headers).get('accept')).toBe(DOCUMENT_MEDIA_TYPE);
    // Nothing of another file was read for it.
    expect(sentTo(filePath(detail.id))).toBe(false);
  });

  it('lists the summary deck of the package as a PowerPoint deck, with Download and Look inside, and reads it at its own address', async () => {
    const deck = packageFileFixture({
      code: 'client_summary_deck',
      format: 'pptx',
      title: 'Quarterly summary',
      fileName: '2025-q2-gross-v1.pptx',
      mediaType: DECK_MEDIA_TYPE,
      sha256: 'fedcba9876543210'.repeat(4),
    });
    const detail = approved({ state: 'Released', files: [FILE, deck] });
    const address = `${detailPath(detail.id)}/files/client_summary_deck`;
    const bytes = new Uint8Array([80, 75, 3, 4, 7]);
    const created: Blob[] = [];
    Object.defineProperty(URL, 'createObjectURL', {
      value: (blob: Blob) => {
        created.push(blob);
        return 'blob:package-file';
      },
      configurable: true,
    });
    Object.defineProperty(URL, 'revokeObjectURL', { value: vi.fn(), configurable: true });
    const clicked: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      clicked.push(this.download);
    });
    open(detail, { [address]: okBytes(bytes, DECK_MEDIA_TYPE) });
    const rows = within(await screen.findByTestId('package-files')).getAllByTestId('package-file');
    expect(rows.map((row) => row.querySelector('.pb-pkg-file-title')?.textContent)).toEqual([
      'Quarterly report',
      'Quarterly summary',
    ]);
    const row = rows[1]!;
    expect(row).toHaveTextContent('PowerPoint deck');
    expect(row).toHaveTextContent('2025-q2-gross-v1.pptx');
    expect(within(row).getByRole('button', { name: 'Look inside' })).toBeEnabled();
    await userEvent.click(within(row).getByRole('button', { name: 'Download' }));
    await waitFor(() => expect(clicked).toEqual(['2025-q2-gross-v1.pptx']));
    expect(created[0]?.type).toBe(DECK_MEDIA_TYPE);
    const call = vi
      .mocked(globalThis.fetch)
      .mock.calls.find(([input]) => typeof input === 'string' && input.endsWith(address));
    expect(new Headers(call?.[1]?.headers).get('accept')).toBe(DECK_MEDIA_TYPE);
    // Nothing of the workbook was read for it.
    expect(sentTo(filePath(detail.id))).toBe(false);
  });

  it('opens the inside of the file under its row when the reader asks, and closes it again', async () => {
    const detail = approved();
    // The bytes here are no workbook: the panel opens and says so, which is all this test asks.
    open(detail, {
      [filePath(detail.id)]: okBytes(new Uint8Array([1, 2, 3]), WORKBOOK_MEDIA_TYPE),
    });
    const row = await screen.findByTestId('package-file');
    const look = within(row).getByRole('button', { name: 'Look inside' });
    expect(look).toHaveAttribute('aria-expanded', 'false');
    // Nothing is read until the reader asks.
    expect(sentTo(filePath(detail.id))).toBe(false);
    expect(screen.getByTestId('package-files')).toHaveTextContent(
      'Look inside shows the same file on this page, for when a download is blocked.',
    );
    await userEvent.click(look);
    expect(look).toHaveAttribute('aria-expanded', 'true');
    const panel = document.getElementById(look.getAttribute('aria-controls') ?? '');
    expect(row).toContainElement(panel);
    expect(await within(row).findByTestId('file-inside-problem')).toBeInTheDocument();
    await userEvent.click(look);
    expect(look).toHaveAttribute('aria-expanded', 'false');
    expect(within(row).queryByTestId('file-inside-problem')).not.toBeInTheDocument();
  });
});
