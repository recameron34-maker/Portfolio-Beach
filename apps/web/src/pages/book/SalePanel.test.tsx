import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { BookFile, BookRow, BookSaleBody, BookSaleStart } from '@pb/contracts';
import { setCredential } from '../../app/session.js';
import { mockBookApi } from '../../test/book-api.js';
import type { BookApi } from '../../test/book-api.js';
import { dealDetailFixture } from '../../test/fixtures-deal.js';
import { sentPosts, sentRequests } from '../../test/fixtures-valuations.js';
import { renderWithQuery } from '../../test/render.js';
import { SaleButton } from './SalePanel.js';

const START = '/api/v1/book/sales/start';
const SALES = '/api/v1/book/sales';
const PAYMENT = '10000000-0000-4000-8000-000000000001';
const NOTICE = '20000000-0000-4000-8000-000000000001';

const detail = dealDetailFixture({
  companyName: 'Trial Lagoon Holdings',
  vehicleName: 'Sample Beach Co-Invest I',
  exitDate: null,
});

const start = (more: Partial<BookSaleStart> = {}): BookSaleStart => ({
  investmentId: detail.id,
  investmentNumber: detail.investmentNumber,
  companyName: detail.companyName,
  vehicleName: detail.vehicleName,
  currency: 'USD',
  soldOn: '2026-11-16',
  entryDate: '2022-05-31',
  exitDate: null,
  costHeld: '10000000',
  costStatedOn: null,
  valueBefore: { asOf: '2026-09-30', amount: '14000000' },
  valueOnDay: null,
  valueAfter: null,
  payments: [],
  notices: [],
  partsSold: [],
  hasClasses: false,
  ...more,
});

const row = (more: Partial<BookRow> = {}): BookRow => ({
  id: PAYMENT,
  sheet: 'Sale form',
  row: 1,
  kind: 'holding',
  title: 'Trial Lagoon Holdings',
  values: {},
  links: [],
  effect: 'changed',
  changes: [],
  findings: [],
  status: 'promoted',
  ...more,
});
const taken = (rows: BookRow[] = [row()]): BookFile => ({
  id: NOTICE,
  source: 'entry',
  fileName: 'Sale form',
  receivedAt: '2026-11-20T10:00:00.000Z',
  receivedBy: null,
  status: 'promoted',
  rows,
  sheets: [],
  counts: { new: 0, changed: rows.length, unchanged: 0, problem: 0 },
  findings: [],
  duplicate: false,
});

let api: BookApi;
const onSaid = vi.fn<(tone: 'good' | 'bad', words: string) => void>();

/** Opens the panel over what the record says of the day, and waits until that has been read. */
async function open(more: Partial<BookSaleStart> = {}): Promise<HTMLElement> {
  api = mockBookApi({ others: { [START]: start(more), [SALES]: taken() } });
  renderWithQuery(<SaleButton detail={detail} onSaid={onSaid} />);
  await userEvent.click(await screen.findByRole('button', { name: 'Record a sale' }));
  const dialog = await screen.findByRole('dialog');
  await waitFor(() => expect(sentRequests().some(([path]) => path.startsWith(START))).toBe(true));
  return dialog;
}
const input = (label: string): HTMLElement =>
  screen.getByLabelText(new RegExp(`^${label}\\*?$`), { selector: 'input, button' });
const type = (label: string, value: string): void => {
  fireEvent.change(input(label), { target: { value } });
};
const press = (name: string): Promise<void> =>
  userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name }));
const under = (label: string): string => input(label).closest('.fui-Field')?.textContent ?? '';
const labels = (): string[] =>
  [...screen.getByRole('form').querySelectorAll('.fui-Field label')].map(
    (label) => label.textContent?.replace(/\*$/, '') ?? '',
  );
const sent = (): BookSaleBody[] =>
  sentPosts()
    .filter(([path]) => path === SALES)
    .map(([, body]) => body as BookSaleBody);

beforeEach(() => {
  setCredential('ops.one');
  onSaid.mockReset();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  window.sessionStorage.clear();
});

describe('Record a sale on an investment page', () => {
  it('is there for those who enter records, and for nobody else', async () => {
    api = mockBookApi({ roles: ['viewer'] });
    renderWithQuery(<SaleButton detail={detail} onSaid={onSaid} />);
    await waitFor(() => expect(sentRequests().length).toBeGreaterThan(0));
    await new Promise((done) => setTimeout(done, 20));
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('asks of each sort of sale only what it needs, and keeps what was typed', async () => {
    const dialog = await open();
    expect(within(dialog).getByRole('heading', { level: 2 })).toHaveTextContent('Record a sale');
    expect(dialog).toHaveTextContent('Trial Lagoon Holdings in Sample Beach Co-Invest I');
    const money = ['Received', 'Received on', 'Still to come', 'Expected on'];
    expect(labels()).toEqual(['Sold on', ...money]);
    type('Sold on', '2026-11-16');
    type('Received', '7,000,000');
    await press('A part of it');
    expect(labels()).toEqual([
      'Sold on',
      'Part sold',
      'Cost of the part sold',
      ...money,
      'Value of what is left',
    ]);
    expect(input('Sold on')).toHaveValue('2026-11-16');
    expect(input('Received')).toHaveValue('7,000,000');
    await press('Written off to zero');
    expect(labels()).toEqual(['Written off on', 'Why it is worth nothing']);
    await press('All of it');
    expect(input('Received')).toHaveValue('7,000,000');
  });

  it('records a sale of all of it, and says that it did', async () => {
    await open();
    type('Sold on', '2026-11-16');
    type('Received', '14,600,000');
    type('Still to come', '1,400,000');
    type('Expected on', '2027-03-31');
    await press('Record a sale');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(sent()).toEqual([
      {
        investmentId: detail.id,
        sort: 'whole',
        values: {
          soldOn: '2026-11-16',
          received: '14600000',
          toCome: '1400000',
          expectedOn: '2027-03-31',
        },
      },
    ]);
    expect(onSaid).toHaveBeenCalledWith(
      'good',
      'Sale recorded: Trial Lagoon Holdings in Sample Beach Co-Invest I.',
    );
  });

  it('offers the cost of a part in proportion, says what the part made, and sends what it saw', async () => {
    await open();
    await press('A part of it');
    type('Sold on', '2026-11-16');
    type('Part sold', '50');
    await waitFor(() => expect(input('Cost of the part sold')).toHaveValue('5,000,000'));
    expect(under('Cost of the part sold')).toContain('Offered in proportion: 50%');
    type('Received', '7,000,000');
    type('Still to come', '1,000,000');
    expect(await screen.findByTestId('part-made')).toHaveTextContent(
      'The part brings $8,000,000 for what had cost $5,000,000: a gain of $3,000,000, 1.60x its cost.',
    );
    type('Expected on', '2026-12-15');
    await press('Record a sale');
    await waitFor(() => expect(sent()).toHaveLength(1));
    expect(sent()[0]).toMatchObject({
      sort: 'part',
      values: { shareSold: '0.5', costSold: '5000000', received: '7000000', toCome: '1000000' },
      costShown: '10000000',
    });
  });

  it('asks again how it stands on the day that is typed', async () => {
    await open();
    type('Sold on', '2026-11-16');
    await waitFor(() =>
      expect(sentRequests().map(([path]) => path)).toContain(
        `${START}?investmentId=${detail.id}&soldOn=2026-11-16`,
      ),
    );
  });

  it('takes money that is on record in the place of what would be typed', async () => {
    await open({
      payments: [
        {
          id: PAYMENT,
          date: '2026-11-18',
          flowType: 'flow_type.distribution',
          amount: '14600000',
        },
      ],
      notices: [{ id: NOTICE, issueDate: '2026-11-19', dueDate: '2026-12-15', amount: '1400000' }],
    });
    type('Sold on', '2026-11-16');
    await press('$14,600,000 on Nov 18, 2026, distribution');
    await press('$1,400,000 due Dec 15, 2026');
    expect(labels()).toEqual(['Sold on']);
    await press('Record a sale');
    await waitFor(() => expect(sent()).toHaveLength(1));
    expect(sent()[0]).toEqual({
      investmentId: detail.id,
      sort: 'whole',
      values: { soldOn: '2026-11-16' },
      paymentId: PAYMENT,
      noticeId: NOTICE,
    });
  });

  it('writes nothing off without a reason', async () => {
    await open();
    await press('Written off to zero');
    type('Written off on', '2026-11-16');
    await press('Record a sale');
    expect(under('Why it is worth nothing')).toMatch(/The reason is kept with the value/);
    expect(sent()).toEqual([]);
    type('Why it is worth nothing', 'It was wound up in November');
    await press('Record a sale');
    await waitFor(() => expect(sent()).toHaveLength(1));
    expect(sent()[0]).toEqual({
      investmentId: detail.id,
      sort: 'write_off',
      values: { soldOn: '2026-11-16' },
      reason: 'It was wound up in November',
    });
  });

  it('says beside each field what is missing, and sends nothing', async () => {
    await open();
    await press('Record a sale');
    expect(under('Sold on')).toContain('This is needed.');
    expect(under('Received')).toContain('This is needed.');
    expect(screen.getByRole('dialog')).toHaveTextContent(
      'Nothing was saved: 2 fields need another look.',
    );
    await waitFor(() => expect(input('Sold on')).toHaveFocus());
    expect(sent()).toEqual([]);
  });

  it('keeps what was typed when it is refused, with the words of the refusal by its field', async () => {
    await open();
    type('Sold on', '2026-11-16');
    type('Received', '0');
    const message = 'Nothing came, and nothing is said to be on its way.';
    api.once(/\/book\/sales$/, () => ({
      status: 400,
      body: {
        type: 'about:blank',
        title: 'Validation failed',
        status: 400,
        request_id: 'test',
        errors: [{ path: 'values.toCome', message }],
      },
    }));
    await press('Record a sale');
    await waitFor(() => expect(under('Still to come')).toContain(message));
    expect(input('Received')).toHaveValue('0');
    // It stands only as long as the field holds what was refused.
    type('Still to come', '0');
    expect(under('Still to come')).not.toContain(message);
    expect(onSaid).not.toHaveBeenCalled();
  });

  it('asks for a reason where a value that is locked would change', async () => {
    await open({ valueOnDay: '14500000' });
    await press('A part of it');
    type('Sold on', '2026-11-16');
    type('Part sold', '50');
    type('Received', '7,000,000');
    await press('Record a sale');
    expect(under('Value of what is left')).toContain('This is needed.');
    type('Value of what is left', '7,250,000');
    const why = 'A value is locked for this day. Say why it changes.';
    api.once(/\/book\/sales$/, () => ({
      status: 422,
      body: {
        type: 'about:blank',
        title: why,
        status: 422,
        request_id: 'test',
        errors: [{ path: 'reason', message: why }],
      },
    }));
    await press('Record a sale');
    await waitFor(() => expect(under('Reason')).toContain(why));
    type('Reason', 'Half of it was sold on that day');
    await press('Record a sale');
    await waitFor(() => expect(sent()).toHaveLength(2));
    expect(sent()[1]).toMatchObject({
      values: { valueLeft: '7250000' },
      reason: 'Half of it was sold on that day',
    });
  });

  it('asks before what was typed is lost', async () => {
    await open();
    type('Received', '7,000,000');
    await press('Cancel');
    expect(screen.getByRole('dialog')).toHaveTextContent('What you typed is not saved.');
  });

  it('can be filled in while the record of the day cannot be read', async () => {
    await open();
    api.fail(/\/book\/sales\/start/, 'It is down');
    type('Sold on', '2026-11-17');
    await screen.findByText(/What is on record for this day could not be read/);
    type('Received', '7,000,000');
    await press('Record a sale');
    await waitFor(() => expect(sent()).toHaveLength(1));
  });
});
