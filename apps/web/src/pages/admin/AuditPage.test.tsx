import { createHash } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { auditPage, evidenceLines, evidenceText } from '@pb/contracts';
import type {
  AuditChoices,
  AuditEventRow,
  AuditEvidence,
  AuditPage as Trail,
  Principal,
} from '@pb/contracts';
import { failing, mockApi, ok } from '../../test/api-mock.js';
import type { MockResponse } from '../../test/api-mock.js';
import { downloadOf, EXPORT_MADE } from '../../test/downloads.js';
import { sentPosts, sentRequests } from '../../test/fixtures-valuations.js';
import { renderWithQuery } from '../../test/render.js';
import { navigate, searchNow, setSearch } from '../../test/router-mock.js';
import { auditPageFixture, principalFixture } from '../assistants/test-support.js';
import { AuditPage } from './AuditPage.js';

vi.mock('@tanstack/react-router', async () =>
  (await import('../../test/router-mock.js')).routerMock(),
);

const EVENTS = '/api/v1/audit/events';
const CHOICES = '/api/v1/audit/choices';
const EVIDENCE = '/api/v1/audit/evidence';
const PERSON = '10000000-0000-4000-8000-000000000a01';
const RECORD = '10000000-0000-4000-8000-000000000032';
const choices: AuditChoices = {
  people: [
    { id: PERSON, name: 'Avery Example' },
    { id: '10000000-0000-4000-8000-000000000a02', name: 'Blair Example' },
  ],
  actions: ['cash_flow.update', 'cash_flow.edit', 'investment.read', 'valuation.lock'],
};
const [SWITCHED] = auditPageFixture().items as [AuditEventRow, AuditEventRow];
const CHANGED: AuditEventRow = {
  ...SWITCHED,
  id: '44',
  action: 'cash_flow.update',
  entity: 'mon.cash_flow',
  entityId: RECORD,
  record: { name: 'Trial Cedar Holdings in Example Vehicle', date: '2024-03-15' },
  changes: [
    { field: 'amount', before: '-10000000.00', after: '-12500000.00' },
    { field: 'note', before: null, after: '=1+1' },
  ],
};

const open = async (
  events: MockResponse | ((url: URL) => MockResponse),
  more: Record<string, MockResponse> = {},
): Promise<void> => {
  mockApi({ [EVENTS]: events, [CHOICES]: ok(choices), ...more });
  renderWithQuery(<AuditPage />);
  await waitFor(() => expect(sentRequests().length).toBeGreaterThan(1));
};
const table = (): Promise<HTMLElement> => screen.findByRole('table', { name: 'Audit events' });
/** What the trail was asked, in turn. */
const asked = (): string[] =>
  sentRequests()
    .map(([url]) => url)
    .filter((url) => url.startsWith(EVENTS))
    .map((url) => decodeURIComponent(url.slice(EVENTS.length)));
const pick = async (label: string, option: string): Promise<void> => {
  await userEvent.click(screen.getByRole('combobox', { name: label }));
  await userEvent.click(await screen.findByRole('option', { name: option }));
};

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  navigate.mockClear();
});

describe('the audit trail in words', () => {
  it('parses its fixture with the contract', () => {
    expect(() => auditPage.parse(auditPageFixture())).not.toThrow();
  });

  it('says who did what, when and why, and keeps the codes out of sight', async () => {
    await open(ok(auditPageFixture()));
    const rows = within(await table()).getAllByRole('row');
    expect(rows).toHaveLength(3);
    expect(rows[1]).toHaveTextContent('Jun 30, 2025 12:00:00 UTC');
    expect(rows[1]).toHaveTextContent('Admin One');
    expect(rows[1]).toHaveTextContent('Switch changed');
    expect(rows[1]).toHaveTextContent('Enable the assistant for the demo');
    // The code and the request, for whoever looks an event up in the logs.
    expect(within(rows[1]!).getByText('Switch changed')).toHaveAttribute(
      'title',
      'feature_flag.set, request req-0042',
    );
    expect(await table()).not.toHaveTextContent(/feature_flag|req-0042/);
    expect(rows[2]).toHaveTextContent('system');
    const id = within(rows[2]!).getByTitle('10000000-0000-4000-8000-000000000031');
    expect(id).toHaveTextContent('10000000');
    expect(id.textContent).not.toContain('000000000031');
    expect(screen.getByTestId('audit-note')).toHaveTextContent(
      'only to a reader who may open that record',
    );
    // The page cites no control number: that is for the build guide, not the reader.
    expect(screen.getByTestId('audit-note').textContent).not.toMatch(/SEC-\d/);
    expect(screen.getByRole('navigation', { name: 'Admin' })).toHaveTextContent('Audit trail');
  });

  it('names the record, leads to it, and says what a figure was before', async () => {
    await open(
      ok(
        auditPageFixture({
          items: [
            CHANGED,
            {
              ...SWITCHED,
              id: '43',
              action: 'investment.create',
              entity: 'core.investment',
              entityId: '10000000-0000-4000-8000-000000000033',
              record: { name: 'PB-0001 Trial Cedar Holdings', date: null },
            },
          ],
        }),
      ),
    );
    const [, flow, position] = within(await table()).getAllByRole('row');
    expect(flow).toHaveTextContent('Cash flow changedAmount: $12,500,000, was $10,000,000');
    expect(flow).toHaveTextContent('Trial Cedar Holdings in Example VehicleMar 15, 2024');
    expect(
      within(position!).getByRole('link', { name: 'PB-0001 Trial Cedar Holdings' }),
    ).toHaveAttribute('href', '/portfolio/10000000-0000-4000-8000-000000000033');
  });

  it('never says that no reason was given for a record it may not name', async () => {
    const unsaid = {
      ...SWITCHED,
      action: 'document.classify',
      entity: 'doc.document',
      entityId: '10000000-0000-4000-8000-000000000034',
      reason: null,
    };
    await open(
      ok(
        auditPageFixture({
          items: [
            { ...unsaid, id: '46', record: null },
            { ...unsaid, id: '45', record: { name: 'Trial notice.pdf', date: null } },
          ],
        }),
      ),
    );
    const reasons = within(await table())
      .getAllByRole('row')
      .slice(1)
      .map((row) => within(row).getAllByRole('cell').at(-1)?.textContent);
    expect(reasons).toEqual(['-', 'none given']);
  });

  it('says which list was taken away, how much of it, and the hash of a file that is evidence', async () => {
    const taken = { ...SWITCHED, action: 'list.export', entity: 'list', reason: null };
    const sha256 = 'ab'.repeat(32);
    await open(
      ok(
        auditPageFixture({
          items: [
            { ...taken, id: '46', taken: { list: 'positions', rows: 1204, sha256: null } },
            { ...taken, id: '45', taken: { list: 'audit', rows: 1, sha256 } },
          ],
        }),
      ),
    );
    const [, positions, evidence] = within(await table()).getAllByRole('row');
    expect(positions).toHaveTextContent('List downloadedPositions, 1204 rows');
    expect(evidence).toHaveTextContent(`List downloadedAudit trail, 1 rowSHA-256 ${sha256}`);
  });

  it('leads from two records that were joined to the page where that is undone', async () => {
    const pair = {
      kind: 'sponsor' as const,
      stays: '10000000-0000-4000-8000-000000000035',
      leaves: '10000000-0000-4000-8000-000000000036',
    };
    const joined: AuditEventRow = {
      ...SWITCHED,
      id: '47',
      action: 'record.join',
      entity: 'core.sponsor',
      entityId: pair.stays,
      record: { name: 'Example Growth Partners', date: null },
      pair,
    };
    const readAs = (role: Principal['roles'][number]): Promise<void> =>
      open(ok(auditPageFixture({ items: [joined] })), {
        '/api/v1/auth/me': ok(principalFixture({ roles: [role] })),
      });
    await readAs('auditor');
    const link = await within(await table()).findByRole('link', { name: 'Open the two' });
    expect(link).toHaveAttribute('href', `/data/doubles/sponsor/${pair.stays}/${pair.leaves}`);
    cleanup();
    // Somebody who runs the platform reads the trail and not the records of the book.
    await readAs('platform_admin');
    const again = await table();
    await act(() => new Promise((answered) => setTimeout(answered, 0)));
    expect(within(again).queryByRole('link', { name: 'Open the two' })).toBeNull();
  });

  it('says that nothing has happened yet, or nothing under the filters, and shows everything again', async () => {
    await open(ok(auditPageFixture({ items: [] })));
    expect(await screen.findByTestId('audit-empty')).toHaveTextContent('No events yet');
    setSearch({ q: 'cedar', older: 'MjAyNS0wNg' });
    expect(await screen.findByText('No event under these filters')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Show every event' }));
    expect(searchNow()).toEqual({});
    expect(await screen.findByText('No events yet')).toBeInTheDocument();
  });

  it('says who can see the trail on 403', async () => {
    mockApi({ [EVENTS]: failing(403, EVENTS), [CHOICES]: failing(403, CHOICES) });
    renderWithQuery(<AuditPage />);
    expect(await screen.findByTestId('audit-unavailable')).toHaveTextContent(
      'The audit trail is available to operations, approvers, auditors and platform admins',
    );
    expect(screen.queryByRole('button', { name: /Download/ })).toBeNull();
  });
});

describe('what the trail is narrowed by', () => {
  it('is asked of the API and kept in the address', async () => {
    await open(ok(auditPageFixture()));
    await table();
    await pick('Person', 'Avery Example');
    expect(searchNow()).toEqual({ person: PERSON });
    // Two actions with the same words keep their codes; the others need none.
    await userEvent.click(screen.getByRole('combobox', { name: 'What was done' }));
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual([
      'Everything',
      'Cash flow changed (cash_flow.edit)',
      'Cash flow changed (cash_flow.update)',
      'Investment opened',
      'Valuation locked',
    ]);
    await userEvent.click(screen.getByRole('option', { name: 'Investment opened' }));
    // What is asked for by its name is shown, opened or not, so the switch has gone.
    expect(screen.queryByRole('switch')).toBeNull();
    await userEvent.type(screen.getByRole('searchbox', { name: 'Record' }), 'cedar');
    await waitFor(() => expect(searchNow()).toMatchObject({ q: 'cedar' }));
    await waitFor(() =>
      expect(asked()).toEqual([
        '?limit=100&show=changes',
        `?limit=100&actorId=${PERSON}&show=changes`,
        `?limit=100&actorId=${PERSON}&action=investment.read`,
        `?limit=100&actorId=${PERSON}&action=investment.read&q=cedar`,
      ]),
    );
  });

  it('opens on what changed, and what was only opened is one click away', async () => {
    await open(ok(auditPageFixture()));
    await table();
    await userEvent.click(screen.getByRole('switch', { name: 'Also show what was only opened' }));
    expect(searchNow()).toEqual({ opened: 'yes' });
    await waitFor(() => expect(asked()).toEqual(['?limit=100&show=changes', '?limit=100']));
  });

  it('is one record when a page of it leads here, and every record again after a click', async () => {
    setSearch({ record: RECORD, from: '2025-06-01', to: '2025-06-30' });
    await open(ok(auditPageFixture({ items: [CHANGED] })));
    await table();
    expect(
      screen.getByText(/^Only what was done to Trial Cedar Holdings in Example Vehicle\./),
    ).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Show every record' }));
    await waitFor(() =>
      expect(asked()).toEqual([
        `?limit=100&entityId=${RECORD}&from=2025-06-01&to=2025-06-30&show=changes`,
        '?limit=100&from=2025-06-01&to=2025-06-30&show=changes',
      ]),
    );
  });
});

describe('the pages of the trail', () => {
  const at = (id: string, day: string): AuditEventRow => ({
    ...SWITCHED,
    id,
    at: `${day}T12:00:00.000Z`,
    reason: `Event ${id}`,
  });
  const LATEST: Trail = {
    items: [at('6', '2025-06-06'), at('5', '2025-06-05')],
    nextCursor: 'key-5',
    previousCursor: null,
  };
  const OLDER: Trail = {
    items: [at('4', '2025-06-04'), at('3', '2025-06-03')],
    nextCursor: null,
    previousCursor: 'key-4',
  };
  const pages = (url: URL): MockResponse =>
    ok(url.searchParams.get('cursor') === 'key-5' ? OLDER : LATEST);
  const button = (name: string): HTMLElement => screen.getByRole('button', { name });

  it('are turned by the key of an event in the address, each a step of the back button', async () => {
    setSearch({ action: 'feature_flag.set' });
    await open(pages);
    expect(await screen.findByText('Event 6')).toBeInTheDocument();
    expect(screen.getByText('latest 2 events; older events exist')).toBeInTheDocument();
    expect(button('Newer events')).toHaveAttribute('aria-disabled', 'true');
    await userEvent.click(button('Older events'));
    expect(await screen.findByText('Event 4')).toBeInTheDocument();
    expect(screen.queryByText('Event 6')).toBeNull();
    expect(screen.getByText('2 events, Jun 3, 2025 to Jun 4, 2025')).toBeInTheDocument();
    expect(searchNow()).toEqual({ action: 'feature_flag.set', older: 'key-5' });
    expect(button('Older events')).toHaveAttribute('aria-disabled', 'true');
    await userEvent.click(button('Newer events'));
    expect(await screen.findByText('Event 6')).toBeInTheDocument();
    expect(searchNow()).toEqual({ action: 'feature_flag.set', newer: 'key-4' });
    expect(navigate.mock.calls.map(([to]) => (to as { replace?: boolean }).replace)).toEqual([
      undefined,
      undefined,
    ]);
    expect(asked()).toEqual([
      '?limit=100&action=feature_flag.set',
      '?limit=100&action=feature_flag.set&cursor=key-5',
      '?limit=100&action=feature_flag.set&newer=key-4',
    ]);
  });

  it('start again from the latest when a filter changes, and a place the address cannot mean is none', async () => {
    setSearch({ older: 'key-5' });
    await open(pages);
    expect(await screen.findByText('Event 4')).toBeInTheDocument();
    await pick('Person', 'Avery Example');
    expect(searchNow()).toEqual({ person: PERSON });
    expect(await screen.findByText('Event 6')).toBeInTheDocument();
    setSearch({ older: ['not', 'a key'] });
    await waitFor(() => expect(asked().at(-1)).toBe('?limit=100&show=changes'));
  });

  it('are not there when the trail fits one', async () => {
    await open(ok(auditPageFixture()));
    await table();
    expect(screen.queryByRole('button', { name: 'Older events' })).toBeNull();
    expect(screen.getByText('2 events')).toBeInTheDocument();
  });
});

describe('the trail as evidence', () => {
  const events = [CHANGED, SWITCHED];
  const sha256 = createHash('sha256')
    .update(evidenceText(events.flatMap(evidenceLines)))
    .digest('hex');
  const evidence: AuditEvidence = { made: EXPORT_MADE, events, sha256 };

  it('is every event under the filters, and the file says how its hash is worked out', async () => {
    setSearch({ person: PERSON, from: '2025-06-01', older: 'key-5' });
    await open(ok(auditPageFixture({ items: [CHANGED] })), {
      [EVIDENCE]: { status: 201, body: evidence },
    });
    await table();
    const { name, file } = await downloadOf('Audit trail');
    expect(name).toBe('audit-trail-2025-08-15.xlsx');
    expect(sentPosts()).toEqual([[EVIDENCE, { filters: { person: PERSON, from: '2025-06-01' } }]]);
    expect(file.sheet).toBe('Audit trail');
    expect(file.headings).toEqual([
      'Event',
      'Time (UTC)',
      'Who',
      'Action',
      'Kind of record',
      'Record',
      'Record date',
      'Record id',
      'Fact',
      'Before',
      'After',
      'Reason',
      'Request',
      'What was done',
    ]);
    expect(file.rows.map((row) => row.map(({ text }) => text).slice(8, 11))).toEqual([
      ['amount', '-10000000.00', '-12500000.00'],
      // A text that begins like a formula is text, and every figure is as the trail has it.
      ['note', '', '=1+1'],
      ['', '', ''],
    ]);
    expect(new Set(file.rows.flatMap((row) => row.map(({ format }) => format)))).toEqual(
      new Set(['text']),
    );
    expect(file.rows.map((row) => row.at(-1)?.text)).toEqual([
      'Cash flow changed',
      'Cash flow changed',
      'Switch changed',
    ]);
    // Worked out from the file itself, as its first sheet says.
    const text = file.rows
      .map(
        (row) =>
          `${row
            .slice(0, 13)
            .map((cell) => cell.text)
            .join('\t')}\n`,
      )
      .join('');
    expect(createHash('sha256').update(text).digest('hex')).toBe(sha256);
    expect(file.about.get('SHA-256 of the rows')).toBe(sha256);
    expect(file.about.get('Currency')).toBe('USD unless a column says otherwise, amounts in full');
    expect(file.about.get('To check it')).toMatch(
      /^Take columns A to M of the sheet "Audit trail"/,
    );
    expect(file.about.get('What it is')).toContain('2 events, newest first');
    expect(file.about.get('Rows')).toBe('3');
    expect([...file.about].filter(([label]) => label.startsWith('Filter'))).toEqual([
      ['Filter: Person', 'Avery Example'],
      ['Filter: From', 'Jun 1, 2025'],
      ['Filter: What was only opened', 'Left out'],
    ]);
  });

  it('names the currency of each amount once one is in another, after the rows its hash is of', async () => {
    const mixed: AuditEventRow[] = [
      CHANGED,
      {
        ...CHANGED,
        id: '43',
        record: {
          name: 'Trial Alder Works in Example Vehicle',
          date: '2024-03-15',
          currency: 'EUR',
        },
      },
      {
        ...CHANGED,
        id: '42',
        action: 'fund.update',
        entity: 'core.sponsor_fund',
        record: { name: 'Trial Fund', date: null, currency: 'GBP' },
        changes: [
          { field: 'sizeFinal', before: '500000000.00', after: '600000000.00' },
          { field: 'currency', before: 'EUR', after: 'GBP' },
        ],
      },
      SWITCHED,
    ];
    const hash = createHash('sha256')
      .update(evidenceText(mixed.flatMap(evidenceLines)))
      .digest('hex');
    await open(ok(auditPageFixture({ items: [CHANGED] })), {
      [EVIDENCE]: { status: 201, body: { ...evidence, events: mixed, sha256: hash } },
    });
    await table();
    const { file } = await downloadOf('Audit trail');
    expect(file.headings.slice(12)).toEqual(['Request', 'What was done', 'Currency']);
    expect(file.rows.map((row) => [row[8]?.text, row[14]?.text])).toEqual([
      ['amount', 'USD'],
      ['note', ''],
      ['amount', 'EUR'],
      ['note', ''],
      ['sizeFinal', 'EUR, then GBP'],
      ['currency', ''],
      ['', ''],
    ]);
    expect(file.about.get('Currency')).toBe('The one beside each amount, amounts in full');
    expect(file.about.get('To check it')).toMatch(/^Take columns A to M of the sheet/);
    expect(file.about.get('SHA-256 of the rows')).toBe(hash);
  });
});
