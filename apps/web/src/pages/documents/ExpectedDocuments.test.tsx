import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { addDays } from '@pb/calc';
import { REMINDER_REFUSALS } from '@pb/workflows';
import { failing, mockApi, ok } from '../../test/api-mock.js';
import type { MockRoutes } from '../../test/api-mock.js';
import { today } from '../../lib/day.js';
import {
  POSITION_ID,
  rolePrincipal,
  sentPosts,
  sentRequests,
} from '../../test/fixtures-valuations.js';
import { renderWithQuery } from '../../test/render.js';
import { setSearch } from '../../test/router-mock.js';
import { ExpectedDocumentsPage } from './ExpectedDocuments.js';
import {
  CONTACT_ID,
  DOC_ID,
  EXPECTED_ID,
  expectedDocumentFixture,
  expectedPageFixture,
  generateResultFixture,
  lateFixture,
} from './fixtures.js';
import { VS_ID } from '../../test/fixtures-vehicles-sponsors.js';

vi.mock('@tanstack/react-router', async () =>
  (await import('../../test/router-mock.js')).routerMock(),
);

const ME = '/api/v1/auth/me';
const EXPECTED = '/api/v1/expected-documents';
const GENERATE = '/api/v1/expected-documents/generate';
const LATE = '/api/v1/expected-documents/late';
const REMIND = '/api/v1/expected-documents/reminders';
/** Dropdown journeys drive Fluent popovers; give them room on a loaded test runner. */
const TIMEOUT = { timeout: 15_000 };

function routes(
  roles: Parameters<typeof rolePrincipal>[0] = ['operations'],
  overrides: MockRoutes = {},
): MockRoutes {
  return {
    [ME]: ok(rolePrincipal(roles)),
    [EXPECTED]: ok(expectedPageFixture()),
    [LATE]: ok({ asOf: '2025-06-30', managers: [] }),
    ...overrides,
  };
}

/** The tracker requests sent so far, as their query strings. */
const listQueries = (): string[] =>
  sentRequests()
    .map(([url]) => url)
    .filter((url) => url.startsWith(`${EXPECTED}?`))
    .map((url) => url.slice(EXPECTED.length));

const table = (): HTMLElement => screen.getByRole('table', { name: 'Expected documents' });

const rowOf = (text: string): HTMLElement => {
  const row = within(table()).getByText(text).closest('tr');
  if (row === null) throw new Error(`no row holds ${text}`);
  return row;
};

async function pick(combobox: string, option: string): Promise<void> {
  await userEvent.click(screen.getByRole('combobox', { name: combobox }));
  await userEvent.click(await screen.findByRole('option', { name: option }));
}

describe('expected documents', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('lists every expected row with its status, due date, age and document', async () => {
    mockApi(routes(['viewer']));
    renderWithQuery(<ExpectedDocumentsPage />);
    await screen.findByRole('table', { name: 'Expected documents' });
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Expected documents');
    expect(screen.getByRole('navigation', { name: 'Documents' })).toHaveTextContent('Extraction');
    expect(screen.getByTestId('expected-table')).toBe(table());
    expect(listQueries()).toEqual(['?limit=200']);
    expect(screen.getByText('4 rows')).toBeInTheDocument();
    expect(
      within(table())
        .getAllByRole('columnheader')
        .map((h) => h.textContent),
    ).toEqual(['Company or fund', 'Type', 'Period', 'Due', 'Status', 'Timing', 'Document']);

    const received = rowOf('Meridian Data Partners');
    expect(within(received).getByRole('link', { name: 'Meridian Data Partners' })).toHaveAttribute(
      'href',
      `/portfolio/${POSITION_ID.meridian}`,
    );
    expect(within(received).getByText('INV-0001')).toHaveClass('pb-key');
    // The vehicle of ours it is for: two of them may hold the same company.
    expect(within(received).getByText('Beach Co-Invest Fund I')).toBeInTheDocument();
    expect(within(received).getByText('Quarterly financials')).toBeInTheDocument();
    expect(within(received).getByText('Jun 30, 2025')).toBeInTheDocument();
    expect(within(received).getByText('Aug 14, 2025')).toBeInTheDocument();
    expect(within(received).getByText('Received')).toHaveClass('pb-badge-good');
    // The timing in words, right-aligned; the signed days in its title.
    expect(within(received).getByText('Received 45 days before due')).toHaveAttribute(
      'title',
      '-45 days from the due date',
    );
    expect(within(received).getByText('Received 45 days before due')).toHaveClass('num');
    expect(within(received).getByRole('link', { name: 'Open document' })).toHaveAttribute(
      'href',
      `/documents/${DOC_ID.report}`,
    );

    const late = rowOf('Silverline Staffing Holdings');
    expect(within(late).getByText('Late')).toHaveClass('pb-badge-watch');
    expect(within(late).getByText('16 days past due')).toHaveAttribute(
      'title',
      '+16 days from the due date',
    );
    expect(within(late).getByText('asked Aug 29, 2025')).toHaveAttribute(
      'title',
      'Deal Team One asked for it',
    );
    // No document yet: the placeholder, aligned with the links in its column.
    expect(within(late).getByText('-')).toHaveClass('is-missing');
    expect(within(late).getByText('-')).not.toHaveClass('num');

    const missing = rowOf('Cobalt Ridge Logistics');
    expect(within(missing).getByText('Missing')).toHaveClass('pb-badge-bad');
    expect(within(missing).getByText('usually Aug 4, 2025')).toBeInTheDocument();
    expect(within(missing).getByText('76 days past due')).toHaveAttribute(
      'title',
      '+76 days from the due date',
    );

    // A fund we hold no position in opens on its manager's page.
    const fund = rowOf('Kelpwood Fund IV');
    expect(within(fund).getByRole('link', { name: 'Kelpwood Fund IV' })).toHaveAttribute(
      'href',
      `/sponsors/${VS_ID.sponsorKelpwood}`,
    );
    expect(within(fund).getByText('Beach Primary Program')).toBeInTheDocument();
    expect(within(fund).getByText('Capital account statement')).toBeInTheDocument();
    expect(within(fund).getByText('Expected')).toHaveClass('pb-badge-neutral');

    // A viewer reads the tracker and which quarters it follows; opening one and chasing are not theirs.
    expect(await screen.findByTestId('expected-quarters')).toHaveTextContent(
      'Every quarter is followed from the day after it ends, beginning with Q2 2025.',
    );
    expect(screen.queryByRole('button', { name: 'Open this quarter' })).not.toBeInTheDocument();
    expect(screen.queryByTestId('late-card')).not.toBeInTheDocument();
    expect(sentRequests().map(([url]) => url)).not.toContain(LATE);
    expect(screen.queryByTestId('expected-truncated')).not.toBeInTheDocument();
  });

  it('says how a line was answered: figures on record without a paper, and a paper that names only the fund', async () => {
    mockApi(
      routes(['viewer'], {
        [EXPECTED]: ok(
          expectedPageFixture([
            expectedDocumentFixture({ receivedDocumentId: null, receivedOn: '2025-08-01' }),
            expectedDocumentFixture({
              id: EXPECTED_ID.fund,
              companyName: 'Cobalt Ridge Logistics',
              fundOnly: true,
            }),
          ]),
        ),
      }),
    );
    renderWithQuery(<ExpectedDocumentsPage />);
    await screen.findByRole('table', { name: 'Expected documents' });
    const figures = rowOf('Meridian Data Partners');
    expect(within(figures).getByText('Figures on record since Aug 1, 2025')).toBeInTheDocument();
    expect(within(figures).queryByRole('link', { name: 'Open document' })).not.toBeInTheDocument();
    const fundOnly = rowOf('Cobalt Ridge Logistics');
    expect(within(fundOnly).getByRole('link', { name: 'Open document' })).toBeInTheDocument();
    expect(
      within(fundOnly).getByText('Names the fund, not whose account it is'),
    ).toBeInTheDocument();
  });

  it(
    'offers operations the quarter before the first one followed, and reports what it opened',
    TIMEOUT,
    async () => {
      mockApi(routes(['operations'], { [GENERATE]: ok(generateResultFixture()) }));
      renderWithQuery(<ExpectedDocumentsPage />);
      const card = await screen.findByTestId('expected-quarters');
      const quarter = within(card).getByLabelText('An older quarter, by its last day');
      expect(quarter).toHaveValue('2025-03-31');
      await userEvent.click(within(card).getByRole('button', { name: 'Open this quarter' }));
      expect(await screen.findByText('Q1 2025 opened: 18 documents (audited)')).toBeInTheDocument();
      expect(screen.getByTestId('expected-action-status')).toHaveTextContent('Q1 2025 opened');
      expect(sentPosts()).toEqual([[GENERATE, { periodEnd: '2025-03-31' }]]);
      // The tracker is read again, and shows it.
      await waitFor(() => expect(listQueries().length).toBeGreaterThan(1));
    },
  );

  it(
    'opens a quarter end from before that only, and says why another is refused',
    TIMEOUT,
    async () => {
      mockApi(routes(['operations'], { [GENERATE]: failing(403, GENERATE) }));
      renderWithQuery(<ExpectedDocumentsPage />);
      const card = await screen.findByTestId('expected-quarters');
      const quarter = within(card).getByLabelText('An older quarter, by its last day');
      const button = within(card).getByRole('button', { name: 'Open this quarter' });
      for (const [day, why] of [
        ['', 'Pick a quarter end.'],
        [
          '2025-02-15',
          'The date must be a quarter end (March 31, June 30, September 30 or December 31).',
        ],
        ['2025-09-30', 'This quarter is followed by itself, from the day after it ends.'],
      ] as const) {
        await userEvent.clear(quarter);
        if (day !== '') await userEvent.type(quarter, day);
        expect(button).toHaveAttribute('aria-disabled', 'true');
        expect(button).toHaveAttribute('title', why);
      }
      await userEvent.clear(quarter);
      await userEvent.type(quarter, '2024-12-31');
      await userEvent.click(button);
      expect(
        await screen.findByText(
          'Open the quarter: Your role cannot do this. Your role may not read this',
        ),
      ).toBeInTheDocument();
    },
  );

  it('sends the period, status and as-of filters to the API', TIMEOUT, async () => {
    mockApi(routes(['viewer']));
    renderWithQuery(<ExpectedDocumentsPage />);
    await screen.findByRole('table', { name: 'Expected documents' });
    await userEvent.type(screen.getByLabelText('Period end'), '2025-06-30');
    await waitFor(() => expect(listQueries()).toContain('?limit=200&periodEnd=2025-06-30'));
    await pick('Status', 'Missing');
    await waitFor(() =>
      expect(listQueries()).toContain('?limit=200&periodEnd=2025-06-30&status=missing'),
    );
    await userEvent.type(screen.getByLabelText('Judged as of'), '2025-10-29');
    await waitFor(() =>
      expect(listQueries()).toContain(
        '?limit=200&periodEnd=2025-06-30&status=missing&asOf=2025-10-29',
      ),
    );
  });

  it('says when nothing matches, and when more rows exist than one page holds', async () => {
    mockApi(
      routes(['viewer'], {
        [EXPECTED]: (url) =>
          ok(
            url.searchParams.get('status') === 'late'
              ? expectedPageFixture([])
              : expectedPageFixture([expectedDocumentFixture()], 'next'),
          ),
      }),
    );
    renderWithQuery(<ExpectedDocumentsPage />);
    await screen.findByRole('table', { name: 'Expected documents' });
    expect(screen.getByTestId('expected-truncated')).toHaveTextContent(
      'Showing the first 200 rows; more exist.',
    );
    await pick('Status', 'Late');
    expect(await screen.findByText('No expected documents match')).toBeInTheDocument();
  });

  it(
    'shows a skeleton while loading and the error when the tracker cannot load',
    TIMEOUT,
    async () => {
      mockApi(routes(['viewer'], { [EXPECTED]: { status: 500, body: {} } }));
      renderWithQuery(<ExpectedDocumentsPage />);
      expect(screen.getByText('Loading')).toBeInTheDocument();
      expect(
        await screen.findByText('Expected documents unavailable', {}, TIMEOUT),
      ).toBeInTheDocument();
    },
  );
});

describe('what is late, by the manager to ask', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  const chasing = (overrides: MockRoutes = {}): MockRoutes =>
    routes(['deal_team'], { [LATE]: ok(lateFixture()), ...overrides });
  const manager = (name: string): HTMLElement => {
    const row = within(screen.getByTestId('late-card'))
      .getByRole('heading', { level: 3, name })
      .closest('li');
    if (row === null) throw new Error(`no manager ${name}`);
    return row;
  };
  const text = (): string => {
    const box = screen.getByRole<HTMLTextAreaElement>('textbox', { name: /^Text/ });
    return box.value;
  };

  it('lists each manager with every paper it owes, by the names it knows them by', async () => {
    mockApi(chasing());
    renderWithQuery(<ExpectedDocumentsPage />);
    const card = await screen.findByTestId('late-card');
    expect(await within(card).findByText('3 documents')).toBeInTheDocument();
    const kelpwood = manager('Kelpwood Capital Partners');
    const lines = within(kelpwood)
      .getAllByRole('listitem')
      .map((li) => li.textContent);
    expect(lines).toHaveLength(2);
    expect(lines[0]).toContain('Cobalt Ridge Logistics');
    expect(lines[0]).toContain('Missing');
    expect(lines[1]).toContain('Kelpwood Fund IV');
    expect(lines[1]).toContain('Beach Primary Program');
    expect(manager('Marram Equity Partners')).toHaveTextContent(
      '1 document, last asked Aug 29, 2025 by Deal Team One',
    );
  });

  it('says what counts as late of a quarter that was over before the book was begun', async () => {
    const HAD =
      'This book was begun after the end of Q2 2025. A document you already have counts as late here until you add it.';
    mockApi(chasing());
    renderWithQuery(<ExpectedDocumentsPage />);
    const card = await screen.findByTestId('late-card');
    expect(await within(card).findByText(HAD)).toBeInTheDocument();
    // The tracker below asks the same, so nothing more is asked for it.
    expect(listQueries()).toEqual(['?limit=200']);
    cleanup();

    // Once only later quarters are late, everything that came for them came into this book.
    const page = expectedPageFixture();
    mockApi(chasing({ [EXPECTED]: ok({ ...page, followedFrom: '2024-12-31' }) }));
    renderWithQuery(<ExpectedDocumentsPage />);
    await within(await screen.findByTestId('late-card')).findByText('3 documents');
    await screen.findByTestId('expected-quarters');
    expect(screen.queryByText(/This book was begun/)).not.toBeInTheDocument();
  });

  it('opens on the reminder to the manager its address names, where My work leads', async () => {
    const scroll = vi.fn();
    Object.defineProperty(Element.prototype, 'scrollIntoView', {
      configurable: true,
      value: scroll,
    });
    setSearch({ manager: VS_ID.sponsorMarram });
    mockApi(chasing());
    renderWithQuery(<ExpectedDocumentsPage />);
    const card = await screen.findByTestId('late-reminder');
    expect(manager('Marram Equity Partners')).toContainElement(card);
    expect(manager('Marram Equity Partners')).toHaveFocus();
    expect(scroll).toHaveBeenCalledTimes(1);
    // It can be closed like any other, and the manager then stands there with what it owes.
    await userEvent.click(within(card).getByRole('button', { name: 'Close' }));
    expect(screen.queryByTestId('late-reminder')).not.toBeInTheDocument();
    expect(manager('Marram Equity Partners')).toHaveTextContent('1 document');
    Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
  });

  it('says that nothing is late, and what will stand there', async () => {
    mockApi(routes(['operations']));
    renderWithQuery(<ExpectedDocumentsPage />);
    expect(await screen.findByTestId('late-empty')).toHaveTextContent(
      'Nothing is lateA document stands here once it is late, under the manager to ask for it.',
    );
  });

  it(
    'writes a reminder of what is on record, to copy or to open as a mail, and records that it was sent',
    TIMEOUT,
    async () => {
      const sending = '00000000-0000-4000-8000-000000000941';
      mockApi(
        chasing({
          [LATE]: ok(lateFixture(today())),
          [REMIND]: ok({ sendingId: sending, sentOn: today(), recorded: 1 }),
        }),
      );
      const user = userEvent.setup();
      const copy = vi.fn(() => Promise.resolve());
      vi.spyOn(navigator.clipboard, 'writeText').mockImplementation(copy);
      renderWithQuery(<ExpectedDocumentsPage />);
      await screen.findByText('Late, by manager');
      await user.click(
        await screen.findByRole('button', {
          name: 'Write a reminder to Kelpwood Capital Partners',
        }),
      );
      const card = screen.getByTestId('late-reminder');
      // The first contact on record is offered, and the text names what is late and nothing else.
      expect(within(card).getByRole('combobox', { name: 'Contact' })).toHaveTextContent(
        'Wren Alder',
      );
      expect(text()).toContain('Wren Alder');
      expect(text()).toContain('Cobalt Ridge Logistics');
      expect(text()).toContain('Kelpwood Fund IV');
      expect(text()).not.toContain('INV-0007');
      expect(text()).not.toContain('Silverline');
      const mail = within(card).getByRole('link', { name: 'Open in your mail program' });
      expect(mail.getAttribute('href')).toMatch(/^mailto:wren\.alder@kelpwood\.example\?subject=/);

      // One of the two is left out: the text follows.
      const [first] = within(card).getAllByRole('checkbox');
      await user.click(first!);
      expect(text()).not.toContain('Cobalt Ridge Logistics');
      await user.click(within(card).getByRole('button', { name: 'Copy the text' }));
      expect(copy).toHaveBeenCalledWith(text());
      expect(await within(card).findByRole('button', { name: 'Copied' })).toBeInTheDocument();

      expect(sentPosts()).toEqual([]);
      await user.click(within(card).getByRole('button', { name: 'Record that you sent it' }));
      expect(
        await screen.findByText(
          'Recorded: Kelpwood Capital Partners was asked for 1 document (audited)',
        ),
      ).toBeInTheDocument();
      expect(sentPosts()).toEqual([
        [
          REMIND,
          {
            sponsorId: VS_ID.sponsorKelpwood,
            contactId: CONTACT_ID.reporting,
            lines: [EXPECTED_ID.fund],
            sentOn: today(),
          },
        ],
      ]);
      expect(screen.queryByTestId('late-reminder')).not.toBeInTheDocument();
    },
  );

  it.each([
    // The API keeps UTC days: near midnight the reader's calendar is a day ahead of it, or behind.
    ['the reader\u2019s own day', addDays(today(), -1), today()],
    ['the portal\u2019s day where the two are further apart', '2025-10-29', '2025-10-29'],
  ])('dates the reminder by %s', TIMEOUT, async (_which, asOf, sentOn) => {
    mockApi(
      chasing({
        [LATE]: ok(lateFixture(asOf)),
        [REMIND]: ok({
          sendingId: '00000000-0000-4000-8000-000000000942',
          sentOn,
          recorded: 1,
        }),
      }),
    );
    renderWithQuery(<ExpectedDocumentsPage />);
    await userEvent.click(
      await screen.findByRole('button', { name: 'Write a reminder to Marram Equity Partners' }),
    );
    await userEvent.click(screen.getByRole('button', { name: 'Record that you sent it' }));
    await screen.findByText(/^Recorded: Marram Equity Partners was asked/);
    expect(sentPosts().map(([, body]) => body)).toEqual([expect.objectContaining({ sentOn })]);
  });

  it(
    'asks for at least one paper, and works for a manager with no contact on record',
    TIMEOUT,
    async () => {
      const detail = REMINDER_REFUSALS.notLate;
      mockApi(
        chasing({
          [REMIND]: {
            status: 409,
            body: {
              type: 'about:blank',
              title: 'Conflict',
              status: 409,
              detail,
              request_id: 'test',
            },
          },
        }),
      );
      renderWithQuery(<ExpectedDocumentsPage />);
      await userEvent.click(
        await screen.findByRole('button', { name: 'Write a reminder to Marram Equity Partners' }),
      );
      const card = screen.getByTestId('late-reminder');
      expect(card).toHaveTextContent('No contact of this manager is on record yet.');
      expect(text()).toContain('Silverline Staffing Holdings');
      expect(
        within(card).getByRole('link', { name: 'Open in your mail program' }).getAttribute('href'),
      ).toMatch(/^mailto:\?subject=/);
      const record = within(card).getByRole('button', { name: 'Record that you sent it' });
      await userEvent.click(within(card).getByRole('checkbox'));
      expect(text()).toBe('Choose at least one document.');
      expect(record).toHaveAttribute('aria-disabled', 'true');
      expect(
        within(card).queryByRole('link', { name: 'Open in your mail program' }),
      ).not.toBeInTheDocument();
      await userEvent.click(within(card).getByRole('checkbox'));
      await userEvent.click(record);
      expect((await screen.findByTestId('late-action-status')).textContent).toContain(
        `Record the reminder: ${detail}`,
      );
      // What was not recorded stays open, to be tried again.
      expect(screen.getByTestId('late-reminder')).toBeInTheDocument();
    },
  );
});
