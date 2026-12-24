import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { onlineManager } from '@tanstack/react-query';
import type { BookRecord, BookValues, InvestmentDetail } from '@pb/contracts';
import { setCredential } from '../../app/session.js';
import { mockBookApi } from '../../test/book-api.js';
import type { BookApi } from '../../test/book-api.js';
import { dealDetailFixture, fundDetailFixture } from '../../test/fixtures-deal.js';
import { sentPosts, sentRequests } from '../../test/fixtures-valuations.js';
import { renderWithQuery } from '../../test/render.js';
import { InvestmentActions } from './InvestmentActions.js';

vi.mock('@tanstack/react-router', async () =>
  (await import('../../test/router-mock.js')).routerMock(),
);

const COMPANY = 'Trial Lagoon Holdings';
const VEHICLE = 'Sample Beach Co-Invest I';
const NUMBER = 'INV-0101';

let api: BookApi;
const onSaid = vi.fn<(tone: 'good' | 'bad', words: string) => void>();

const recordOf = (kind: 'holding' | 'commitment', title: RegExp): BookRecord => {
  const found = api.records(kind).find((one) => title.test(one.title));
  if (found === undefined) throw new Error(`no ${kind} named ${String(title)}`);
  return found;
};

/** The investment's page of a holding that is on record in the book beside it. */
const held = (overrides: Partial<InvestmentDetail> = {}): InvestmentDetail =>
  dealDetailFixture({
    id: recordOf('holding', /Lagoon/).id,
    investmentNumber: NUMBER,
    companyName: COMPANY,
    vehicleName: VEHICLE,
    ...overrides,
  });

/** The page of a commitment to a fund: its record is the commitment's. */
const fund = (): InvestmentDetail =>
  fundDetailFixture({
    commitmentId: recordOf('commitment', /Tidepool/).id,
    companyName: 'Trial Tidepool Fund I',
    sponsorFundName: 'Trial Tidepool Fund I',
    vehicleName: VEHICLE,
  });

const show = (detail: InvestmentDetail): void => {
  renderWithQuery(<InvestmentActions detail={detail} onSaid={onSaid} />);
};
const press = async (name: string): Promise<void> => {
  await userEvent.click(await screen.findByRole('button', { name }));
};
const panel = async (title: string | RegExp): Promise<HTMLElement> => {
  const dialog = await screen.findByRole('dialog');
  expect(within(dialog).getByRole('heading', { level: 2 })).toHaveTextContent(title);
  return dialog;
};
const input = (dialog: HTMLElement, label: string): HTMLElement =>
  within(dialog).getByLabelText(new RegExp(`^${label}\\*?$`), {
    selector: 'input, button, textarea',
  });
const type = (dialog: HTMLElement, label: string, value: string): void => {
  fireEvent.change(input(dialog, label), { target: { value } });
};
const send = (dialog: HTMLElement, name: string): Promise<void> =>
  userEvent.click(within(dialog).getByRole('button', { name }));
const entry = (): { kind: string; values: BookValues } | undefined =>
  sentPosts().find(([path]) => path === '/api/v1/book/entries')?.[1] as never;

beforeEach(() => {
  setCredential('ops.one');
  api = mockBookApi();
  api.add('holding', {
    investmentNumber: NUMBER,
    company: COMPANY,
    vehicle: VEHICLE,
    dealType: 'deal_type.co_invest_equity',
    asOf: '2026-09-30',
    cost: '4000000',
  });
  api.add('commitment', {
    fund: 'Trial Tidepool Fund I',
    vehicle: VEHICLE,
    committed: '10000000',
  });
  onSaid.mockReset();
});
afterEach(() => {
  cleanup();
  onlineManager.setOnline(true);
  vi.restoreAllMocks();
  window.sessionStorage.clear();
});

describe('what an investment page offers to those who keep its records', () => {
  it('is its record to change and three figures to add, in one row of buttons', async () => {
    show(held());
    await screen.findByRole('button', { name: 'Edit' });
    expect(screen.getAllByRole('button').map((button) => button.textContent)).toEqual([
      'Edit',
      'Add value',
      'Add cash flow',
      'Add quarter',
    ]);
  });

  it.each([['auditor' as const], ['viewer' as const]])(
    'is nothing for a role that enters no records: %s',
    async (role) => {
      api.signIn([role]);
      show(held());
      await waitFor(() => expect(sentRequests().length).toBeGreaterThan(0));
      await new Promise((done) => setTimeout(done, 20));
      expect(screen.queryByRole('button')).toBeNull();
    },
  );
});

describe('Edit on an investment page', () => {
  it('opens the record of the holding, found by its number, and saves the change to it', async () => {
    // Another whose number begins with the same digits is found by the same search.
    api.add('holding', {
      investmentNumber: `${NUMBER}1`,
      company: 'Trial Another Holdings',
      vehicle: VEHICLE,
      dealType: 'deal_type.co_invest_equity',
      asOf: '2026-09-30',
      cost: '1000000',
    });
    show(held());
    await press('Edit');
    const dialog = await panel(`${COMPANY} in ${VEHICLE}`);
    expect(input(dialog, 'Company')).toHaveValue(COMPANY);
    expect(input(dialog, 'Cost')).toHaveValue('4,000,000');
    type(dialog, 'Cost', '4,250,000');
    await send(dialog, 'Save changes');
    await waitFor(() => expect(onSaid).toHaveBeenCalled());
    expect(entry()).toEqual({
      kind: 'holding',
      recordId: recordOf('holding', /Lagoon/).id,
      values: { cost: '4250000' },
      shown: { cost: '4000000' },
    });
    expect(onSaid).toHaveBeenCalledWith('good', expect.stringMatching(/^Holding changed: Trial/));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Edit' })).toHaveFocus());
  });

  it('opens the commitment for the position of a commitment to a fund', async () => {
    show(fund());
    await press('Edit');
    const dialog = await panel(/Trial Tidepool Fund I/);
    expect(input(dialog, 'Sponsor fund')).toHaveValue('Trial Tidepool Fund I');
    expect(input(dialog, 'Commitment')).toHaveValue('10,000,000');
  });

  it('says why when the record cannot be read, and opens on the next try', async () => {
    api.fail(/\/book\/records\/holding/, 'The records are not answering.');
    show(held());
    await press('Edit');
    // A failed read is tried once more by itself first.
    await waitFor(() => expect(onSaid).toHaveBeenCalled(), { timeout: 4_000 });
    expect(onSaid.mock.calls).toEqual([
      ['bad', 'This record could not be opened. The records are not answering.'],
    ]);
    expect(screen.queryByRole('dialog')).toBeNull();
    await press('Edit');
    await panel(`${COMPANY} in ${VEHICLE}`);
  });

  it('says that the portal did not answer when there is no connection', async () => {
    show(held());
    const edit = await screen.findByRole('button', { name: 'Edit' });
    api.connect(false);
    onlineManager.setOnline(false);
    await userEvent.click(edit);
    await waitFor(
      () =>
        expect(onSaid).toHaveBeenCalledWith(
          'bad',
          'This record could not be opened. The portal did not answer. Check your connection, then try again.',
        ),
      { timeout: 4_000 },
    );
    expect(edit).toHaveTextContent('Edit');
  });

  it('says so when the record is not among those on record', async () => {
    show(held({ id: '00000000-0000-4000-8000-00000000ffff' }));
    await press('Edit');
    await waitFor(() =>
      expect(onSaid).toHaveBeenCalledWith(
        'bad',
        'This record was not found. Look for it on the Records page.',
      ),
    );
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('a figure added on an investment page', () => {
  it('is a value of this investment: the form does not ask which one', async () => {
    show(held());
    await press('Add value');
    const dialog = await panel('Add value');
    expect(dialog).toHaveTextContent(`${COMPANY} in ${VEHICLE}`);
    for (const label of ['Investment number', 'Company', 'Sponsor fund', 'Vehicle'])
      expect(within(dialog).queryByLabelText(label)).toBeNull();
    expect(dialog).not.toHaveTextContent('Give at least one of');
    type(dialog, 'As of', '2026-12-31');
    type(dialog, 'Value', '6,400,000');
    await send(dialog, 'Add value');
    await waitFor(() => expect(onSaid).toHaveBeenCalled());
    expect(entry()).toEqual({
      kind: 'mark',
      values: { investmentNumber: NUMBER, asOf: '2026-12-31', value: '6400000' },
    });
    expect(onSaid).toHaveBeenCalledWith(
      'good',
      `Value added: ${COMPANY} in ${VEHICLE}, Dec 31, 2026.`,
    );
  });

  it('is a cash flow of this investment, also of a commitment to a fund', async () => {
    show(fund());
    await press('Add cash flow');
    const dialog = await panel('Add cash flow');
    for (const label of ['Investment number', 'Company', 'Sponsor fund', 'Vehicle', 'Client'])
      expect(within(dialog).queryByLabelText(label)).toBeNull();
    type(dialog, 'Date', '2026-11-15');
    type(dialog, 'Amount', '-250,000');
    await send(dialog, 'Add cash flow');
    await waitFor(() => expect(onSaid).toHaveBeenCalled());
    expect(entry()).toEqual({
      kind: 'cash_flow',
      values: { investmentNumber: 'INV-0021', date: '2026-11-15', amount: '-250000' },
    });
  });

  it.each([
    ['Add value', 'As of', 'Value', 'value'],
    ['Add cash flow', 'Date', 'Amount', 'amount'],
  ])('begins with the currency of a position in another one: %s', async (name, day, box, key) => {
    show(held({ currency: 'EUR' }));
    await press(name);
    const dialog = await panel(name);
    // Said before the amount is typed, so nobody types dollars there.
    expect(input(dialog, 'Currency')).toHaveValue('EUR');
    type(dialog, day, '2026-11-15');
    type(dialog, box, '6,400,000');
    await send(dialog, name);
    await waitFor(() => expect(onSaid).toHaveBeenCalled());
    expect(entry()?.values).toMatchObject({ [key]: '6400000', currency: 'EUR' });
  });

  it('is a quarter of the company, for every vehicle that holds it, and the form says so', async () => {
    show(held());
    await press('Add quarter');
    const dialog = await panel('Add company quarter');
    expect(dialog).toHaveTextContent(`${COMPANY}, for every vehicle that holds it`);
    for (const label of ['Investment number', 'Company', 'Vehicle'])
      expect(within(dialog).queryByLabelText(label)).toBeNull();
    type(dialog, 'Quarter end', '2026-09-30');
    type(dialog, 'Net debt', '12,000,000');
    await send(dialog, 'Add company quarter');
    await waitFor(() => expect(onSaid).toHaveBeenCalled());
    expect(entry()).toEqual({
      kind: 'quarter',
      values: { company: COMPANY, periodEnd: '2026-09-30', netDebt: '12000000' },
    });
  });

  it('is no quarter for a commitment to a fund, which has none', async () => {
    show(fund());
    await screen.findByRole('button', { name: 'Edit' });
    expect(screen.getAllByRole('button').map((button) => button.textContent)).toEqual([
      'Edit',
      'Add value',
      'Add cash flow',
    ]);
  });
});
