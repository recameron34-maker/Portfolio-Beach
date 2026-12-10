import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { DOCUMENT_MEDIA_TYPE } from '@pb/contracts';
import type { Principal, ReportPackageDetail, ReportPackageDistribution } from '@pb/contracts';
import type { MockResponse } from '../../../test/api-mock.js';
import { mockApi, ok } from '../../../test/api-mock.js';
import {
  CLIENT_ID,
  overriddenDetailFixture,
  packageContentFixture,
  packageDetailFixture,
  packageFileFixture,
  PKG_ID,
  PKG_PERSON,
} from '../../../test/fixtures-packages.js';
import { rolePrincipal } from '../../../test/fixtures-valuations.js';
import { renderWithQuery } from '../../../test/render.js';
import { PackageDetailPage } from './PackageDetail.js';

/*
 * The Distribution card of a package's page (docs/18 section 18, decision 0031 D27 and "As
 * built: Group E, S29 and S30", decisions 5 and 6): who was sent which kept file of a Released
 * package and when, as a person recorded it, and the form that records one.
 */

const params = vi.hoisted(() => ({ id: '' }));

vi.mock('@tanstack/react-router', async () => ({
  ...(await import('../../../test/router-mock.js')).routerMockWithSearch(),
  useParams: () => ({ id: params.id }),
}));

const ME = '/api/v1/auth/me';
const detailPath = (id: string): string => `/api/v1/report-packages/${id}`;
const recordPath = (id: string): string => `${detailPath(id)}/distributions`;

/** An identifier a page must never show: a uuid. */
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

const WORKBOOK = packageFileFixture();
const DOCUMENT = packageFileFixture({
  code: 'vehicle_quarterly_document',
  format: 'docx',
  vehicleRef: '1',
  fileName: '2025-q2-gross-v1-vehicle-1.docx',
  mediaType: DOCUMENT_MEDIA_TYPE,
  sha256: 'fedcba9876543210'.repeat(4),
});

/** The content as generation writes it since files exist: the vehicle of each position. */
function namedContent(): ReportPackageDetail['content'] {
  const content = packageContentFixture();
  const vehicles = ['Beach Co-Invest Fund I', 'Beach CV Fund II', 'Beach Co-Invest Fund I'];
  return {
    ...content,
    names: {
      client: 'Client Alpha Pension',
      lines: Object.fromEntries(
        content.lines.map((line, i) => [
          line.ref,
          { company: `Company ${i + 1}`, vehicle: vehicles[i] ?? '', sponsor: 'Sponsor One' },
        ]),
      ),
    },
  };
}

/** A Released package of Client Alpha with its workbook and a vehicle's Word document, and what was recorded as sent. */
function released(distributions: ReportPackageDistribution[] = []): ReportPackageDetail {
  return overriddenDetailFixture({
    id: PKG_ID.released,
    state: 'Released',
    reviewer: PKG_PERSON.approver,
    approvedAt: '2025-08-18T14:05:00.000Z',
    releasedBy: PKG_PERSON.operations,
    releasedAt: '2025-08-19T08:30:00.000Z',
    contentHash: 'a1b2c3d4'.repeat(8),
    rowVersion: 7,
    content: namedContent(),
    files: [WORKBOOK, DOCUMENT],
    distributions,
  });
}

/** A record of the vehicle's Word document sent (synthetic names only). */
function sent(overrides: Partial<ReportPackageDistribution> = {}): ReportPackageDistribution {
  return {
    id: '00000000-0000-4000-8000-000000000931',
    code: DOCUMENT.code,
    vehicleRef: '1',
    format: 'docx',
    fileName: DOCUMENT.fileName,
    version: 1,
    sha256: DOCUMENT.sha256,
    recipient: 'Avery Lindqvist',
    sentOn: '2025-08-20',
    note: 'Sent with the cover letter.',
    recordedBy: PKG_PERSON.operations,
    recordedAt: '2025-08-20T10:15:00.000Z',
    ...overrides,
  };
}

const entitledIr = (clientIds: string[]): Principal => ({
  ...rolePrincipal(['investor_relations']),
  clientIds,
});

/** Whether the page has asked for an address. */
const sentTo = (path: string): boolean =>
  vi.mocked(globalThis.fetch).mock.calls.some(([input]) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    return url.endsWith(path);
  });

function open(detail: ReportPackageDetail, me: Principal): void {
  params.id = detail.id;
  mockApi({ [detailPath(detail.id)]: ok(detail), [ME]: ok(me) });
  renderWithQuery(<PackageDetailPage />);
}

// A flow through the form takes the 30 seconds the other form flows have: on a busy runner the
// 5 second default can run out mid-flow.
describe('the distribution log on a package page', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('the card lists who was sent which version and when', async () => {
    open(
      released([
        sent(),
        sent({
          id: '00000000-0000-4000-8000-000000000932',
          code: WORKBOOK.code,
          vehicleRef: null,
          format: 'xlsx',
          fileName: WORKBOOK.fileName,
          sha256: WORKBOOK.sha256,
          recipient: 'Rowan Castellanos',
          sentOn: '2025-08-21',
          note: null,
          recordedBy: PKG_PERSON.preparer,
          recordedAt: '2025-08-21T16:40:00.000Z',
        }),
      ]),
      rolePrincipal(['auditor']),
    );
    const card = await screen.findByTestId('package-distributions');
    expect(within(card).getByRole('heading', { name: 'Distribution' })).toBeInTheDocument();
    // Below the Files card.
    expect(
      screen.getByTestId('package-files').compareDocumentPosition(card) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    const items = within(card).getAllByTestId('package-distribution');
    expect(items.map((item) => item.querySelector('.pb-pkg-file-title')?.textContent)).toEqual([
      'Avery Lindqvist',
      'Rowan Castellanos',
    ]);
    const [document, workbook] = items as [HTMLElement, HTMLElement];
    // The file in the words of the Files card, its format and version, and the ends of its hash.
    expect(document).toHaveTextContent('Quarterly report: Beach Co-Invest Fund I');
    expect(document).toHaveTextContent('Word document');
    expect(document).toHaveTextContent('Version 1');
    expect(document).toHaveTextContent('fedcba98…76543210');
    expect(document).not.toHaveTextContent(DOCUMENT.sha256);
    // The day it was sent, and who recorded it and when.
    expect(document).toHaveTextContent('Sent on Aug 20, 2025');
    expect(document).toHaveTextContent(
      `Recorded by ${PKG_PERSON.operations.name}, Aug 20, 2025 10:15`,
    );
    expect(document).toHaveTextContent('Sent with the cover letter.');
    expect(workbook).toHaveTextContent('Excel workbook');
    expect(workbook).toHaveTextContent('Sent on Aug 21, 2025');
    expect(workbook).toHaveTextContent(
      `Recorded by ${PKG_PERSON.preparer.name}, Aug 21, 2025 16:40`,
    );
    expect(card).not.toHaveTextContent(UUID);
    // An auditor reads the log and records nothing.
    await waitFor(() => expect(sentTo(ME)).toBe(true));
    expect(within(card).queryByRole('button')).toBeNull();
  });

  it('is absent short of Released, and offers recording to operations and to investor relations of the client only', async () => {
    const approved = overriddenDetailFixture({
      state: 'Approved',
      reviewer: PKG_PERSON.approver,
      approvedAt: '2025-08-18T14:05:00.000Z',
      contentHash: 'a1b2c3d4'.repeat(8),
      rowVersion: 6,
      files: [WORKBOOK],
    });
    for (const detail of [packageDetailFixture(), approved]) {
      open(detail, rolePrincipal(['operations']));
      await screen.findByTestId('package-files');
      await waitFor(() => expect(sentTo(ME)).toBe(true));
      expect(screen.queryByTestId('package-distributions')).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Record a distribution' })).toBeNull();
      cleanup();
      vi.restoreAllMocks();
    }
    const readers: [string, Principal, boolean][] = [
      ['operations', rolePrincipal(['operations']), true],
      ['investor relations of the client', entitledIr([CLIENT_ID.alpha]), true],
      ['investor relations of another client', entitledIr([CLIENT_ID.beta]), false],
      ['an approver', rolePrincipal(['approver']), false],
      ['the deal team', rolePrincipal(['deal_team']), false],
    ];
    for (const [who, me, may] of readers) {
      open(released(), me);
      const card = await screen.findByTestId('package-distributions');
      expect(card, who).toHaveTextContent('No file recorded as sent yet');
      if (may) {
        expect(
          await within(card).findByRole('button', { name: 'Record a distribution' }),
          who,
        ).toBeEnabled();
      } else {
        await waitFor(() => expect(sentTo(ME)).toBe(true));
        expect(within(card).queryByRole('button'), who).toBeNull();
      }
      cleanup();
      vi.restoreAllMocks();
    }
  });

  it('a Released package with no file keeps its card, says it has no file to record, and offers no recording', async () => {
    const net: ReportPackageDetail = {
      ...released(),
      basis: 'net',
      files: [],
      fileRefusal: 'net_basis',
    };
    for (const [who, me] of [
      ['operations', rolePrincipal(['operations'])],
      ['investor relations of the client', entitledIr([CLIENT_ID.alpha])],
    ] as const) {
      open(net, me);
      const card = await screen.findByTestId('package-distributions');
      expect(within(card).getByRole('heading', { name: 'Distribution' }), who).toBeInTheDocument();
      expect(card, who).toHaveTextContent(
        'This package has no file, so there is nothing to record as sent',
      );
      expect(card, who).not.toHaveTextContent('No file recorded as sent yet');
      await waitFor(() => expect(sentTo(ME)).toBe(true));
      expect(within(card).queryByRole('button'), who).toBeNull();
      expect(screen.queryByRole('button', { name: 'Record a distribution' }), who).toBeNull();
      cleanup();
      vi.restoreAllMocks();
    }
  });

  it('records the file sent, to whom, on which day and with a note, and lists it', async () => {
    const entry = sent({
      id: '00000000-0000-4000-8000-000000000933',
      recipient: 'Quinn Okafor',
      sentOn: '2025-08-19',
      note: 'By secure link.',
      recordedAt: '2025-08-22T09:00:00.000Z',
    });
    let current = released();
    params.id = current.id;
    mockApi({
      [detailPath(current.id)]: () => ok(current),
      [recordPath(current.id)]: (): MockResponse => {
        current = released([entry]);
        return { status: 201, body: entry };
      },
      [ME]: ok(entitledIr([CLIENT_ID.alpha])),
    });
    renderWithQuery(<PackageDetailPage />);
    await userEvent.click(await screen.findByRole('button', { name: 'Record a distribution' }));
    const form = await screen.findByTestId('package-distribution-form');
    // The form replaces the button that opened it, and its first field takes focus.
    await waitFor(() => expect(within(form).getByRole('combobox', { name: 'File' })).toHaveFocus());
    expect(screen.queryByRole('button', { name: 'Record a distribution' })).toBeNull();
    // The day sent opens on the release day.
    const day = within(form).getByLabelText(/^Sent on/);
    expect(day).toHaveValue('2025-08-19');
    // Nothing is sent while a field needs something, and a day before the release is refused.
    fireEvent.change(day, { target: { value: '2025-08-18' } });
    await userEvent.click(within(form).getByRole('button', { name: 'Record' }));
    expect(form).toHaveTextContent('Choose the file that was sent.');
    expect(form).toHaveTextContent('Say who the file was sent to.');
    expect(form).toHaveTextContent(
      'The package was released on Aug 19, 2025: a file is not sent before that.',
    );
    expect(sentTo(recordPath(current.id))).toBe(false);
    await userEvent.click(within(form).getByRole('combobox', { name: 'File' }));
    await userEvent.click(
      screen.getByRole('option', {
        name: 'Quarterly report: Beach Co-Invest Fund I (Word document)',
      }),
    );
    await userEvent.type(within(form).getByRole('textbox', { name: 'Sent to' }), 'Quinn Okafor');
    fireEvent.change(day, { target: { value: '2025-08-19' } });
    await userEvent.type(within(form).getByRole('textbox', { name: 'Note' }), 'By secure link.');
    await userEvent.click(within(form).getByRole('button', { name: 'Record' }));
    // The file by its code and vehicle, never its version or hash: the server takes those.
    await waitFor(() => expect(sentTo(recordPath(current.id))).toBe(true));
    const call = vi
      .mocked(globalThis.fetch)
      .mock.calls.find(
        ([input]) => typeof input === 'string' && input.endsWith(recordPath(current.id)),
      );
    expect(call?.[1]?.method).toBe('POST');
    const body = call?.[1]?.body;
    expect(JSON.parse(typeof body === 'string' ? body : '{}')).toEqual({
      code: 'vehicle_quarterly_document',
      vehicle: '1',
      recipient: 'Quinn Okafor',
      sentOn: '2025-08-19',
      note: 'By secure link.',
    });
    expect(new Headers(call?.[1]?.headers).get('idempotency-key')).toBeTruthy();
    // The package is read again and lists the record.
    const card = screen.getByTestId('package-distributions');
    expect(await within(card).findByTestId('package-distribution')).toHaveTextContent(
      'Quinn Okafor',
    );
    // The result names the file and the day, never the person it went to.
    const status = screen.getByTestId('package-action-status');
    expect(status).toHaveTextContent(
      'Quarterly report: Beach Co-Invest Fund I (Word document, version 1) was recorded as sent on Aug 19, 2025.',
    );
    expect(status).not.toHaveTextContent('Quinn Okafor');
    // The form closed, and focus is back on the button that opened it.
    expect(screen.queryByTestId('package-distribution-form')).not.toBeInTheDocument();
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Record a distribution' })).toHaveFocus(),
    );
  }, 30_000);

  it('reads a refused record in the sentence the API gives, and keeps the form open', async () => {
    const detail = released();
    const refusal =
      'Aug 30, 2025 is after today, Aug 22, 2025: record a distribution once the file has been sent.';
    params.id = detail.id;
    mockApi({
      [detailPath(detail.id)]: ok(detail),
      [recordPath(detail.id)]: {
        status: 422,
        body: {
          type: 'https://portfolio-beach.example/problems/workflow-precondition',
          title: 'Workflow precondition failed',
          status: 422,
          detail: refusal,
          instance: recordPath(detail.id),
          request_id: 'test',
        },
      },
      [ME]: ok(rolePrincipal(['operations'])),
    });
    renderWithQuery(<PackageDetailPage />);
    await userEvent.click(await screen.findByRole('button', { name: 'Record a distribution' }));
    const form = await screen.findByTestId('package-distribution-form');
    await userEvent.click(within(form).getByRole('combobox', { name: 'File' }));
    await userEvent.click(
      screen.getByRole('option', { name: 'Quarterly report (Excel workbook)' }),
    );
    await userEvent.type(
      within(form).getByRole('textbox', { name: 'Sent to' }),
      'Rowan Castellanos',
    );
    fireEvent.change(within(form).getByLabelText(/^Sent on/), {
      target: { value: '2025-08-30' },
    });
    await userEvent.click(within(form).getByRole('button', { name: 'Record' }));
    await waitFor(() =>
      expect(screen.getByTestId('package-action-status')).toHaveTextContent(
        `Record a distribution: Blocked by a rule. ${refusal}`,
      ),
    );
    expect(screen.getByTestId('package-distribution-form')).toBeInTheDocument();
    expect(screen.getByTestId('package-distributions')).toHaveTextContent(
      'No file recorded as sent yet',
    );
  }, 30_000);
});
