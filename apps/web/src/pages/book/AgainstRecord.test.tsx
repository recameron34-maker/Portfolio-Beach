import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Principal, StatementsAgainstRecord } from '@pb/contracts';
import { setCredential } from '../../app/session.js';
import { mockBookApi } from '../../test/book-api.js';
import type { BookApi } from '../../test/book-api.js';
import { downloadOf } from '../../test/downloads.js';
import type { CaughtFile } from '../../test/downloads.js';
import {
  oneAccountFixture,
  STATED,
  STATEMENTS_AS_OF,
  statementsFixture,
} from '../../test/fixtures-statements.js';
import { renderWithQuery } from '../../test/render.js';
import { setSearch } from '../../test/router-mock.js';
import { AgainstRecordPage } from './AgainstRecord.js';

/* Statement against record (docs/08 section 28, decision 0041 D41): each line beside ours. */

vi.mock('@tanstack/react-router', async () =>
  (await import('../../test/router-mock.js')).routerMockWithSearch(),
);

const AT = '/api/v1/data/statements';

async function show(
  data: StatementsAgainstRecord,
  { roles = ['operations'], account }: { roles?: Principal['roles']; account?: string } = {},
): Promise<BookApi> {
  const path = account === undefined ? AT : `${AT}?account=${account}`;
  const api = mockBookApi({ roles, others: { [path]: data } });
  setSearch(account === undefined ? {} : { account });
  renderWithQuery(<AgainstRecordPage />);
  await screen.findByRole('heading', { level: 1 });
  return api;
}

const card = (group: 'differs' | 'open' | 'agrees'): HTMLElement =>
  screen.getByTestId(`statements-${group}`);
const checked = (statementId: string): HTMLElement => screen.getByTestId(`checked-${statementId}`);
/** Each row of a table with its cells apart; the sentence under a line is a row of its own. */
const rowsOf = (table: HTMLElement): string[] =>
  within(table)
    .getAllByRole('row')
    .map((row) => [...row.children].map((cell) => cell.textContent).join(' | '));
const linksOf = (within_: HTMLElement): [string | null, string | null][] =>
  within(within_)
    .getAllByRole('link')
    .map((link) => [link.textContent, link.getAttribute('href')]);

beforeEach(() => setCredential('ops.one'));
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  window.sessionStorage.clear();
});

describe('every account', () => {
  it('puts what differs first, then what could not be compared, then what agrees', async () => {
    await show(statementsFixture());
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Statement against record');
    expect(screen.getByText('As of Sep 30, 2026')).toBeInTheDocument();
    expect(screen.getByTestId('statements-lead')).toHaveTextContent(
      '4 of 7 accounts on record have a statement to compare.',
    );
    expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual([
      'Differs from our record2 accounts',
      'Could not be compared in full1 account',
      'Agrees with our record1 account',
    ]);
    expect(within(card('differs')).getAllByRole('table')).toHaveLength(2);
    expect(card('differs')).toHaveTextContent('Nothing is corrected here.');
  });

  it('shows each line with both amounts, what they are apart by, and why', async () => {
    await show(statementsFixture());
    const table = within(checked(STATED.growth)).getByRole('table', {
      name: 'Example Growth Partners IV, Trial Primary Program 2021, Sep 30, 2026, capital account statement',
    });
    expect(rowsOf(table)).toEqual([
      'Line | Statement | Our record | Difference',
      'Opening balance | $7,350,000.50 | $7,350,000.50 | Agrees',
      'Contributions in the period | $750,000 | $500,000 | $250,000 more',
      'Ours are the payments on record from Jul 1, 2026 to Sep 30, 2026. The notices due in that time come to 750,000.',
      'Unfunded | $12,750,000 | $13,000,000 | $250,000 less',
      'This is the same difference as in the lines above.',
      'Closing balance | $8,200,000 | - | Not compared',
      'No value is on record for Sep 30, 2026.',
    ]);
    // Amber is for what a person has to look at: the same difference told again is not one of them.
    const marked = [...table.querySelectorAll('.pb-badge-watch')].map((one) => one.textContent);
    expect(marked).toEqual(['$250,000 more']);
    expect(within(checked(STATED.growth)).getByText('1 line differs')).toHaveClass(
      'pb-badge-watch',
    );
  });

  it('leads to the account, to the page of its paper and to its other statements', async () => {
    await show(statementsFixture());
    expect(linksOf(checked(STATED.growth))).toEqual([
      ['Example Growth Partners IV', `/portfolio/${STATED.growthPosition}`],
      ['Open its paper, page 2', `/documents/${STATED.paper}?page=2`],
      ['1 other statement', `/data/statements?account=${STATED.growthPosition}`],
    ]);
    // A client's own account has no page of its own: it is named with whose it is.
    const client = checked(STATED.client);
    expect(within(client).queryByRole('link')).toBeNull();
    expect(client).toHaveTextContent('Example Harbor Fund II');
    expect(client).toHaveTextContent('Client Gamma Insurance');
  });

  it('folds the lines of an account that is no matter for a person, and says what is open', async () => {
    await show(statementsFixture());
    const fern = checked(STATED.fern);
    expect(fern).toHaveTextContent('1 of 2 lines compared');
    expect(fern).toHaveTextContent('Not compared: contributions to date.');
    expect(within(fern).queryByRole('table')).toBeNull();
    const fold = within(fern)
      .getByText(/^Line by line/)
      .closest('details');
    if (fold === null) throw new Error('its lines are folded');
    fold.open = true;
    fireEvent(fold, new Event('toggle'));
    expect(rowsOf(within(fern).getByRole('table'))).toEqual([
      'Line | Schedule | Our record | Difference',
      'Contributions to date | $5,000,000 | $2,000,000 | Not compared',
      'The first payments may not be on record: those that are come to less.',
      'Distributions to date | $0 | $0 | Agrees',
    ]);
    expect(checked(STATED.cedar)).toHaveTextContent('Every line agrees');
    expect(within(checked(STATED.cedar)).getByText('Every line agrees')).toHaveClass(
      'pb-badge-good',
    );
  });

  it('keeps the lines on the page of a phone: a list, with nothing to scroll sideways', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query.includes('max-width'),
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }));
    await show(statementsFixture());
    const growth = checked(STATED.growth);
    expect(within(growth).queryByRole('table')).toBeNull();
    const list = within(growth).getByRole('list', { name: /^Example Growth Partners IV/ });
    expect(within(list).getAllByRole('listitem')[1]).toHaveTextContent(
      'Contributions in the period$250,000 moreStatement$750,000Our record$500,000Ours are the payments',
    );
  });
});

describe('what is done about a difference', () => {
  const buttonsOf = (statementId: string): (string | null)[] =>
    within(checked(statementId))
      .queryAllByRole('button')
      .map((button) => button.textContent);

  it('offers the payment that may be missing and the statement, and neither where they are no answer', async () => {
    await show(statementsFixture());
    expect(buttonsOf(STATED.growth)).toEqual(['Add cash flow', 'Edit statement']);
    // The record has more than was stated, so no payment is missing from it.
    expect(buttonsOf(STATED.client)).toEqual(['Edit statement']);
    expect(buttonsOf(STATED.fern)).toEqual([]);
    expect(buttonsOf(STATED.cedar)).toEqual([]);
  });

  it('opens the form of the payment for that account, with its type and no amount', async () => {
    await show(statementsFixture());
    await userEvent.click(
      within(checked(STATED.growth)).getByRole('button', { name: 'Add cash flow' }),
    );
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('Example Growth Partners IV in Trial Primary Program 2021');
    expect(within(dialog).getByLabelText(/^Type/, { selector: 'input, button' })).toHaveTextContent(
      'Contribution',
    );
    expect(within(dialog).getByLabelText(/^Amount/, { selector: 'input' })).toHaveValue('');
    // The account is settled: no name of it is asked for.
    expect(within(dialog).queryByLabelText(/^Fund/)).toBeNull();
  });

  it('offers nothing to somebody who only reads', async () => {
    await show(statementsFixture(), { roles: ['viewer'] });
    expect(screen.queryByRole('button', { name: /Add|Edit/ })).toBeNull();
    expect(within(card('differs')).getAllByRole('table')).toHaveLength(2);
  });
});

describe('one account', () => {
  it('shows every statement of it, the newest first, and the way back', async () => {
    await show(oneAccountFixture(), { account: STATED.growthPosition });
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(
      'Example Growth Partners IV',
    );
    expect(
      within(screen.getByRole('navigation', { name: 'Breadcrumb' })).getByRole('link'),
    ).toHaveAttribute('href', '/data/statements');
    expect(screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual([
      'Sep 30, 2026, capital account statement',
      'Jun 30, 2026, capital account statement',
    ]);
    // All of them stand here, so none leads to the others.
    expect(screen.queryByRole('link', { name: /other statement/ })).toBeNull();
    expect(within(checked(STATED.growthEarlier)).getAllByRole('table')).toHaveLength(1);
  });

  it('says so when nothing of it can be compared', async () => {
    await show(
      { asOf: STATEMENTS_AS_OF, accounts: 7, items: [] },
      { account: STATED.cedarPosition },
    );
    expect(screen.getByTestId('statements-empty')).toHaveTextContent('No statement to compare');
    expect(screen.getByRole('navigation', { name: 'Breadcrumb' })).toBeInTheDocument();
  });
});

it('says what fills it while no statement is on record, with the one action that does', async () => {
  await show({ asOf: STATEMENTS_AS_OF, accounts: 0, items: [] });
  expect(screen.getByTestId('statements-empty')).toHaveTextContent('No statement to compare yet');
  expect(await screen.findByRole('link', { name: 'Add files' })).toHaveAttribute(
    'href',
    '/data/add',
  );
  expect(screen.queryByTestId('statements-lead')).toBeNull();
});

describe('every line as a file', () => {
  const textOf = ({ file }: CaughtFile): string[] =>
    file.rows.map((row) => row.map(({ text }) => text).join(' | '));

  it('has a row for each line, in the order of the page and with each amount in full', async () => {
    await show(statementsFixture());
    const caught = await downloadOf('Statement against record');
    expect(caught.file.headings).toEqual([
      'Company or fund',
      'Investment',
      'Vehicle',
      'Client',
      'As of',
      'Source',
      'Currency',
      'Line',
      'Stated',
      'Our record',
      'Difference',
      'Result',
      'What ours is',
    ]);
    const growth =
      'Example Growth Partners IV | SB-001 | Trial Primary Program 2021 |  | 2026-09-30 | capital account statement | USD';
    const fern =
      'Trial Fern Logistics | SB-003 | Sample Beach Co-Invest I |  | 2026-09-30 | holdings schedule | USD';
    const rows = textOf(caught);
    expect(rows).toHaveLength(10);
    expect(rows.slice(0, 4)).toEqual([
      `${growth} | Opening balance | 7350000.5 | 7350000.5 | 0 | Agrees | `,
      `${growth} | Contributions in the period | 750000 | 500000 | 250000 | Differs | Ours are the payments on record from Jul 1, 2026 to Sep 30, 2026. The notices due in that time come to 750,000.`,
      `${growth} | Unfunded | 12750000 | 13000000 | -250000 | Differs | This is the same difference as in the lines above.`,
      `${growth} | Closing balance | 8200000 |  |  | Not compared | No value is on record for Sep 30, 2026.`,
    ]);
    expect(rows[6]).toBe(
      `${fern} | Contributions to date | 5000000 | 2000000 | 3000000 | Not compared | The first payments may not be on record: those that are come to less.`,
    );
    expect(caught.file.about.get('As of')).toBe(STATEMENTS_AS_OF);
  });

  it('is of the one account where the page is, with every statement of it', async () => {
    await show(oneAccountFixture(), { account: STATED.growthPosition });
    const caught = await downloadOf('Statement against record');
    expect(textOf(caught)).toHaveLength(6);
    expect(caught.file.about.get('Filter: Account')).toBe('Example Growth Partners IV');
  });
});
