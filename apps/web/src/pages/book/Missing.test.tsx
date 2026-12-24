import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { BookKind, BookNeed, MissingData, MissingItem, Principal } from '@pb/contracts';
import { ABOUT_SHEET } from '@pb/report-engine';
import { readWorkbook } from '@pb/xlsx';
import { nodeInflateRaw } from '@pb/xlsx/node';
import { setCredential } from '../../app/session.js';
import type * as Download from '../../lib/download.js';
import { mockBookApi } from '../../test/book-api.js';
import type { BookApi } from '../../test/book-api.js';
import { LACKING, missingFixture, nothingHeldFixture } from '../../test/fixtures-missing.js';
import { rolePrincipal, sentPosts } from '../../test/fixtures-valuations.js';
import { renderWithQuery } from '../../test/render.js';
import { MissingPage } from './Missing.js';
import type { StandInAnswer } from './test-api.js';

/* What is missing (docs/04 M1, decision 0041 D17): one page for what the record still lacks. */

vi.mock('@tanstack/react-router', async () =>
  (await import('../../test/router-mock.js')).routerMock(),
);

/** What was handed to the browser as a file, in order. */
const downloads = vi.hoisted(() => [] as { name: string; bytes: Uint8Array }[]);
vi.mock('../../lib/download.js', async (original) => ({
  ...(await original<typeof Download>()),
  downloadBytes: (name: string, bytes: Uint8Array) => downloads.push({ name, bytes }),
}));

const AT = '/api/v1/data/missing';

async function show(
  data: MissingData,
  roles: Principal['roles'] = ['operations'],
): Promise<BookApi> {
  const api = mockBookApi({ roles, others: { [AT]: data } });
  renderWithQuery(<MissingPage />);
  expect(await screen.findByRole('heading', { level: 1 })).toHaveTextContent('What is missing');
  return api;
}

const group = (need: BookNeed): HTMLElement => screen.getByTestId(`gap-${need}`);
const isOpen = (need: BookNeed): boolean => (group(need) as HTMLDetailsElement).open;
/** Each line of a group, its parts apart. */
const linesOf = (need: BookNeed): string[] =>
  within(group(need))
    .getAllByRole('listitem', { hidden: true })
    .map((line) => [...line.children].map((part) => part.textContent).join(' | '));
const lineOf = (need: BookNeed, name: string): HTMLElement => {
  const line = within(group(need))
    .getAllByRole('listitem', { hidden: true })
    .find((one) => one.textContent.includes(name));
  if (line === undefined) throw new Error(`${name} has no line under ${need}`);
  return line;
};
const press = (need: BookNeed, name: string): Promise<void> =>
  userEvent.click(within(group(need)).getByRole('button', { name, hidden: true }));
const field = (dialog: HTMLElement, label: string): HTMLElement =>
  within(dialog).getByLabelText(new RegExp(`^${label}\\*?$`), { selector: 'input, button' });
const type = (dialog: HTMLElement, label: string, value: string): void => {
  fireEvent.change(field(dialog, label), { target: { value } });
};
const entries = (): unknown[] =>
  sentPosts()
    .filter(([path]) => path === '/api/v1/book/entries')
    .map(([, body]) => body);

/** The answer with the record of an item as the book beside the page has it. */
function overRecord(need: BookNeed, api: BookApi, kind: BookKind): MissingData {
  const [record] = api.records(kind);
  if (record === undefined) throw new Error(`no ${kind} on record`);
  const data = missingFixture([need]);
  return {
    ...data,
    gaps: data.gaps.map((gap) => ({
      ...gap,
      items: gap.items.map((item): MissingItem => ({
        ...item,
        record: item.record && { ...item.record, id: record.id, values: record.values },
      })),
    })),
  };
}

beforeEach(() => {
  setCredential('ops.one');
  downloads.length = 0;
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  window.sessionStorage.clear();
});

describe('what the book holds', () => {
  it('is a line for each thing with how many have it, and what is not worked out without it', async () => {
    await show(missingFixture());
    expect(screen.getByText('As of Sep 30, 2026')).toBeInTheDocument();
    const table = screen.getByRole('table', { name: 'What the book holds' });
    const [, ...rows] = within(table).getAllByRole('row');
    expect(
      rows.map((row) => [...row.children].map((cell) => cell.textContent).join(' | ')),
    ).toEqual([
      'Value | 11 of 14 | No value, multiple or IRR',
      'Every payment with its date | 11 of 14 | No total paid in, total received, multiple, IRR or holding period',
      'What was received | 11 of 12 | No total received or multiple',
      'Date of the investment | 10 of 12 | No holding period, vintage not known, not counted before the first date on record',
      'Company figures, latest quarter | 9 of 11 | No complete company figures, not in value creation',
      'Company figures at entry | 10 of 11 | No complete entry metrics, not in value creation',
      'Sector and geography of the company | 10 of 12 | Shown as "Not recorded" by sector and by geography',
      'Commitment amount | All 2 | ',
      'Commitment date | 1 of 2 | Not counted before the first date on record',
      "Each client's share of the vehicle | 2 of 3 | No look-through figures for the client",
      'Base case | 10 of 12 | Useful, not needed: no comparison with the base case',
      'Terms of the fund | 1 of 2 | Useful, not needed: fees and end dates not known',
      'Classes of shares or notes | 9 of 11 | Useful, not needed: no answer to what we would receive in a sale',
    ]);
    const tones = rows.map(
      (row) => row.querySelector<HTMLElement>('.pb-check-result')?.dataset.tone,
    );
    // Amber is for what a figure of ours waits for, and for nothing else.
    expect(tones).toEqual([
      ...Array<string>(7).fill('watch'),
      'good',
      'watch',
      'watch',
      ...Array<string>(3).fill('neutral'),
    ]);
  });

  it('says what is complete in one line, once there is something to add', async () => {
    const data = missingFixture(['value']);
    await show(data);
    const table = screen.getByRole('table', { name: 'What the book holds' });
    const [, ...rows] = within(table).getAllByRole('row');
    expect(rows.map((row) => row.firstElementChild?.textContent)).toEqual(['Value']);
    expect(screen.getByTestId('book-complete')).toHaveTextContent(
      'Complete for all of them: every payment with its date, what was received, date of the investment,',
    );
  });

  it('says so in one sentence when nothing is missing', async () => {
    await show(missingFixture([]));
    expect(screen.getByTestId('nothing-missing')).toHaveTextContent(
      // What somebody behind a wall has is in no count, so this is never said of the whole book.
      'Nothing is missing. Every position, commitment and client share you can see has all it needs of the above, as of Sep 30, 2026.',
    );
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.queryByRole('group')).toBeNull();
    const results = [...document.querySelectorAll('.pb-check-value')].map((v) => v.textContent);
    expect(results.every((words) => words.startsWith('All '))).toBe(true);
  });

  it('says so too when what is left is useful and not needed, and keeps that below', async () => {
    await show(missingFixture(['securities']));
    expect(screen.getByTestId('nothing-missing')).toHaveTextContent(
      'Nothing is missing. Every position, commitment and client share you can see has all it needs of the above, as of Sep 30, 2026. What stands below is useful and not needed.',
    );
    expect(isOpen('securities')).toBe(false);
    expect(group('securities').querySelector('summary')).toHaveTextContent(
      'Classes of shares or notes 2 positions. Useful, not needed',
    );
    expect(screen.queryByTestId('how-to-add')).toBeNull();
    expect(screen.queryByRole('button', { name: /Download/ })).toBeNull();
  });

  it('is empty before there is anything to check, and leads to the files that fill it', async () => {
    await show(nothingHeldFixture());
    expect(screen.getByTestId('missing-empty')).toHaveTextContent(
      'No positions, commitments or client shares',
    );
    expect(await screen.findByRole('link', { name: 'Add files' })).toHaveAttribute(
      'href',
      '/data/add',
    );
    expect(screen.queryByRole('table')).toBeNull();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('says why when it cannot be read', async () => {
    const api = mockBookApi();
    api.fail(/data\/missing/, 'The service is down.');
    renderWithQuery(<MissingPage />);
    expect(await screen.findByText(/What is missing could not load/)).toBeInTheDocument();
  });
});

describe('what to add', () => {
  it('is a group for each gap, as the answer orders them, the first of them open', async () => {
    const data = missingFixture();
    await show(data);
    const groups = screen.getAllByRole('group', { hidden: true });
    expect(groups.map((one) => one.dataset.testid)).toEqual(
      data.gaps.map(({ need }) => `gap-${need}`),
    );
    expect(groups.map((one) => (one as HTMLDetailsElement).open)).toEqual(
      data.gaps.map((_gap, at) => at === 0),
    );
    expect(group('payments').querySelector('summary')).toHaveTextContent(
      'Every payment with its date 3 positions',
    );
    expect(group('value').querySelector('summary')).toHaveTextContent(
      'Value 2 positions and 1 commitment',
    );
  });

  it('names each position with its vehicle and since when, why it is missing, and one action', async () => {
    await show(missingFixture());
    await screen.findByRole('button', {
      name: 'Add cash flow for Trial Alder Systems, MI-001',
      hidden: true,
    });
    expect(linesOf('payments')).toEqual([
      'Trial Alder SystemsMI-001Sample Beach Co-Invest ISince Apr 28, 2023 | No payment is on record. | Add',
      'Trial Birch ClinicsMI-004Sample Beach Co-Invest I | The statement of Jun 30, 2026 says that more was paid in than is on record. | Add',
      // What it holds back of its own, where that is not what the others do.
      'Trial Maple FoodsMI-002Sample Beach Co-Invest I | What was paid in is known as a total only, from the schedule of Jun 30, 2026.No IRR or holding period | Add',
    ]);
    expect(linesOf('value')[0]).toBe(
      'Example Growth Partners IVSample Harvest AccountExample Pension PlanSince Jan 31, 2025 |  | Add',
    );
    expect(
      within(lineOf('payments', 'Trial Alder Systems')).getByRole('link', { hidden: true }),
    ).toHaveAttribute('href', `/portfolio/${LACKING.alder}`);
    // A commitment of a client's own has no page of a position.
    expect(within(lineOf('value', 'Partners IV')).queryByRole('link', { hidden: true })).toBeNull();
  });

  it('leads to the page where it is settled when no form closes it', async () => {
    await show(missingFixture());
    const valuation = within(lineOf('value', 'Trial Ridge')).getByRole('link', {
      name: 'Open Trial Ridge Components, MI-009: Value',
      hidden: true,
    });
    expect(valuation).toHaveAttribute('href', `/portfolio/${LACKING.ridge}/valuations`);
    // A case that waits is read, and confirmed, on the page of its position.
    expect(
      within(lineOf('base_case', 'Trial Alder')).getByRole('link', { name: /^Open/, hidden: true }),
    ).toHaveAttribute('href', `/portfolio/${LACKING.alder}/performance`);
    expect(
      within(lineOf('base_case', 'Trial Alder')).queryByRole('button', { hidden: true }),
    ).toBeNull();
  });

  it('offers the form of a base case to the deal team, and the page of the position to everyone else', async () => {
    await show(missingFixture(['base_case']), ['deal_team']);
    const line = lineOf('base_case', 'Trial Cedar');
    expect(
      await within(line).findByRole('button', {
        name: 'Add base case for Trial Cedar Holdings, MI-005',
      }),
    ).toBeInTheDocument();
    expect(within(line).queryByRole('link', { name: /^Open/ })).toBeNull();
    cleanup();
    vi.restoreAllMocks();
    await show(missingFixture(['base_case']), ['operations']);
    const other = lineOf('base_case', 'Trial Cedar');
    expect(within(other).getByRole('link', { name: /^Open/ })).toHaveAttribute(
      'href',
      `/portfolio/${LACKING.cedar}/performance`,
    );
    expect(within(other).queryByRole('button')).toBeNull();
    expect(group('base_case')).toHaveTextContent('The deal team adds it');
  });

  it('asks for the terms of a fund on the form of that fund', async () => {
    await show(missingFixture(['fund_terms']));
    expect(group('fund_terms').querySelector('summary')).toHaveTextContent(
      'Terms of the fund 1 fund',
    );
    expect(linesOf('fund_terms')).toEqual([
      'Example Growth Partners IIITrial Primary Program 2021 |  | Edit',
    ]);
    expect(
      await screen.findByRole('button', {
        name: 'Edit sponsor fund for Example Growth Partners III, Trial Primary Program 2021',
      }),
    ).toBeInTheDocument();
  });

  it('lists each exchange rate a figure waits for by its currency and its day, and says what for', async () => {
    await show(missingFixture(['value', 'exchange_rate']));
    await screen.findByRole('button', {
      name: 'Add exchange rate for EUR on Jun 30, 2026',
      hidden: true,
    });
    expect(group('exchange_rate').querySelector('summary')).toHaveTextContent(
      'Exchange rate of each day 3 rates',
    );
    expect(linesOf('exchange_rate')).toEqual([
      'EUR on Jun 30, 2026Sample Beach Co-Invest I | For the value of MI-001 and the NAV by quarter of MI-001.No value, multiple, IRR or NAV by quarter in another currency than its own | Add',
      'EUR on Apr 28, 2023Sample Beach Co-Invest I | For a payment of MI-001.No total paid in, multiple or IRR in another currency than its own | Add',
      'EUR, the latest rateTrial Primary Program 2021 and Sample Beach Co-Invest I | For what was committed to or by Example Growth Partners III and Example Pension Plan: the last rate on record counts, at most 100 days old.No commitment or unfunded amount in another currency than its own | Add',
    ]);
    // A rate is of no position, so its line leads to none.
    expect(within(group('exchange_rate')).queryByRole('link', { hidden: true })).toBeNull();
    // The figures at the top say how many of the rates that count are on record.
    expect(document.body).toHaveTextContent('2 of 5');
  });

  it('takes a rate on a form begun with its currency and its day', async () => {
    await show(missingFixture(['exchange_rate']));
    await screen.findAllByRole('button', { name: /^Add exchange rate/, hidden: true });
    await press('exchange_rate', 'Add exchange rate for EUR on Apr 28, 2023');
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('heading', { level: 2 })).toHaveTextContent(
      'Add exchange rate',
    );
    expect(dialog).toHaveTextContent(
      'EUR on Apr 28, 2023. For a payment of MI-001. Fill in US dollars for one unit.',
    );
    expect(field(dialog, 'Date')).toHaveValue('2023-04-28');
    expect(field(dialog, 'Currency')).toHaveValue('EUR');
    type(dialog, 'US dollars for one unit', '1.0981');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add exchange rate' }));
    await waitFor(() => expect(entries()).toHaveLength(1));
    expect(entries()[0]).toEqual({
      kind: 'exchange_rate',
      values: { currency: 'EUR', date: '2023-04-28', dollars: '1.0981' },
    });
  });

  it('shows the first ten of a long gap, and the others when asked', async () => {
    const data = missingFixture(['company']);
    const [first] = data.gaps[0]?.items ?? [];
    if (first === undefined) throw new Error('nothing lacks a sector');
    const items = Array.from({ length: 40 }, (_one, at) => ({
      ...first,
      investmentId: `00000000-0000-4000-8000-${String(at).padStart(12, '0')}`,
      name: `Trial Parcel ${String(at + 1)}`,
    }));
    await show({ ...data, gaps: data.gaps.map((gap) => ({ ...gap, items })) });
    // A long one stays folded, so the whole of what is missing is seen at once.
    expect(isOpen('company')).toBe(false);
    const title = group('company').querySelector('summary');
    if (title === null) throw new Error('a gap has a title');
    fireEvent.click(title);
    expect(linesOf('company')).toHaveLength(10);
    await userEvent.click(screen.getByRole('button', { name: 'Show 30 more', hidden: true }));
    expect(linesOf('company')).toHaveLength(40);
  });
});

describe('the form that closes a gap', () => {
  it('opens with everything known of the record, and says whose it is and what to fill in', async () => {
    await show(missingFixture());
    await screen.findAllByRole('button', { name: /^Add cash flow/, hidden: true });
    await press('payments', 'Add cash flow for Trial Alder Systems, MI-001');
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('heading', { level: 2 })).toHaveTextContent('Add cash flow');
    expect(dialog).toHaveTextContent(
      'Trial Alder Systems in Sample Beach Co-Invest I. No payment is on record. Fill in Date and Amount.',
    );
    expect(within(dialog).queryByLabelText(/^Company/)).toBeNull();
    expect(field(dialog, 'Type')).toHaveTextContent('Contribution');
    expect(field(dialog, 'Currency')).toHaveValue('USD');
    type(dialog, 'Date', '2023-04-28');
    type(dialog, 'Amount', '6,000,000');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add cash flow' }));
    await waitFor(() => expect(entries()).toHaveLength(1));
    expect(entries()[0]).toEqual({
      kind: 'cash_flow',
      values: {
        investmentNumber: 'MI-001',
        company: 'Trial Alder Systems',
        vehicle: 'Sample Beach Co-Invest I',
        flowType: 'flow_type.contribution',
        currency: 'USD',
        date: '2023-04-28',
        amount: '6000000',
      },
    });
  });

  it('is named by what is missing where the record is an investment that is there already', async () => {
    await show(missingFixture(['received']));
    const name = 'Add what was received for Trial Maple Foods, MI-002';
    await screen.findByRole('button', { name });
    await press('received', name);
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('heading', { level: 2 })).toHaveTextContent(
      'Add what was received',
    );
    expect(field(dialog, 'Paid in to date')).toHaveValue('14,000,000');
    await waitFor(() => expect(field(dialog, 'Distributions to date')).toHaveFocus());
  });

  it('is the one of the record that is there, begun at what it lacks', async () => {
    const api = mockBookApi();
    const data = overRecord('company', api, 'company');
    const [record] = api.records('company');
    vi.restoreAllMocks();
    // The stand-in is the same book each time it starts.
    const again = mockBookApi({ others: { [AT]: data } });
    expect(again.records('company')[0]?.id).toBe(record?.id);
    renderWithQuery(<MissingPage />);
    const button = 'Edit company for Trial Willow Health, MI-007';
    await screen.findByRole('button', { name: button });
    await press('company', button);
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('heading', { level: 2 })).toHaveTextContent(
      record?.title ?? '',
    );
    expect(dialog).toHaveTextContent('Fill in Sector and Geography.');
    await waitFor(() => expect(field(dialog, 'Sector')).toHaveFocus());
  });

  it('is the one of a class where none of a company is on record', async () => {
    await show(missingFixture(['securities']));
    const name = 'Add class for Trial Alder Systems, MI-001';
    await screen.findByRole('button', { name, hidden: true });
    await press('securities', name);
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('heading', { level: 2 })).toHaveTextContent('Add class');
    expect(dialog).toHaveTextContent(
      'Trial Alder Systems in Sample Beach Co-Invest I. Fill in Class, Type, Shares held and Cost.',
    );
    await waitFor(() => expect(field(dialog, 'Class')).toHaveFocus());
  });

  it('says what came of it in its group, and gives the keyboard a place when the line has gone', async () => {
    const api = await show(missingFixture(['payments', 'value']));
    const name = 'Add cash flow for Trial Alder Systems, MI-001';
    await screen.findByRole('button', { name, hidden: true });
    const before = missingFixture(['payments', 'value']);
    const after = {
      ...before,
      gaps: before.gaps.map((gap) =>
        gap.need === 'payments' ? { ...gap, items: gap.items.slice(1) } : gap,
      ),
    };
    await press('payments', name);
    const dialog = await screen.findByRole('dialog');
    type(dialog, 'Date', '2023-04-28');
    type(dialog, 'Amount', '6,000,000');
    api.once(/data\/missing/, () => ({ status: 200, body: after }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add cash flow' }));
    await waitFor(() => expect(linesOf('payments')).toHaveLength(2));
    expect(within(group('payments')).getByRole('status')).toHaveTextContent(/^Cash flow added: /);
    await waitFor(() => expect(group('payments').querySelector('summary')).toHaveFocus());
    expect(isOpen('payments')).toBe(true);
  });

  it('says so above the groups when the last line of a group has gone', async () => {
    const api = await show(missingFixture(['received', 'base_case']));
    expect([isOpen('received'), isOpen('base_case')]).toEqual([true, false]);
    const name = 'Add what was received for Trial Maple Foods, MI-002';
    await screen.findByRole('button', { name, hidden: true });
    await press('received', name);
    const dialog = await screen.findByRole('dialog');
    type(dialog, 'Distributions to date', '0');
    api.once(/data\/missing/, () => ({ status: 200, body: missingFixture(['base_case']) }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add what was received' }));
    await waitFor(() => expect(screen.queryByTestId('gap-received')).toBeNull());
    const status = screen.getByTestId('missing-status');
    expect(status).toHaveTextContent(/^Holding (added|changed): /);
    await waitFor(() => expect(status).toHaveFocus());
    // No group is opened for the person: what they had folded stays so.
    expect(isOpen('base_case')).toBe(false);
  });
});

describe('the gaps as a workbook', () => {
  it('has a row for each record that closes one, with what is known filled in', async () => {
    await show(missingFixture());
    await userEvent.click(
      await screen.findByRole('button', { name: 'Download these as a workbook' }),
    );
    await waitFor(() => expect(downloads).toHaveLength(1));
    const [file] = downloads;
    expect(file?.name).toMatch(/^what-is-missing-\d{4}-\d{2}-\d{2}\.xlsx$/);
    await waitFor(() =>
      expect(screen.getByTestId('missing-status')).toHaveTextContent(
        `Download started: ${file?.name ?? ''}, 12 rows to fill in.`,
      ),
    );
    const { sheets } = await readWorkbook(file?.bytes ?? new Uint8Array(), {
      inflateRaw: nodeInflateRaw,
    });
    // What is useful and not needed has no row: one that nobody fills in would come back as a problem.
    expect(sheets.map((sheet) => sheet.name)).toEqual([
      ABOUT_SHEET,
      'Companies',
      'Client commitments',
      'Fund commitments',
      'Holdings',
      'Cash flows',
      'Capital account statements',
      'Company quarters',
    ]);
  });

  it('has the exchange rates as rows of their sheet: the currency and the day, and the rate to fill in', async () => {
    await show(missingFixture(['exchange_rate']));
    await userEvent.click(
      await screen.findByRole('button', { name: 'Download these as a workbook' }),
    );
    await waitFor(() => expect(downloads).toHaveLength(1));
    const { sheets } = await readWorkbook(downloads[0]?.bytes ?? new Uint8Array(), {
      inflateRaw: nodeInflateRaw,
    });
    expect(sheets.map(({ name }) => name)).toEqual([ABOUT_SHEET, 'Exchange rates']);
    const [, headings, ...rows] = sheets[1]?.rows ?? [];
    expect(headings?.slice(0, 3)).toEqual(['Date', 'Currency', 'US dollars for one unit']);
    // The rate itself is what is left to fill in, and the last one there is has no day to ask for.
    expect(rows.map((row) => row.slice(0, 3))).toEqual([
      ['Jun 30, 2026', 'EUR'],
      ['Apr 28, 2023', 'EUR'],
      ['', 'EUR'],
    ]);
  });

  it('is not offered when no record closes any of them', async () => {
    const book = missingFixture(['base_case']);
    const waits = book.gaps.map((gap) => ({
      ...gap,
      items: gap.items.filter(({ record }) => record === null),
    }));
    await show({ ...book, gaps: waits });
    expect(await screen.findAllByRole('link', { name: /^Open/ })).toHaveLength(1);
    expect(screen.queryByTestId('how-to-add')).toBeNull();
    expect(screen.queryByRole('button', { name: /Download/ })).toBeNull();
  });
});

describe('who adds what is missing', () => {
  const HOW = 'how-to-add';

  it('is not said before the page knows who reads it', async () => {
    const api = mockBookApi({ others: { [AT]: missingFixture() } });
    let arrive: (answer: StandInAnswer) => void = () => undefined;
    api.once(
      /\/auth\/me$/,
      () =>
        new Promise((resolve) => {
          arrive = resolve;
        }),
    );
    renderWithQuery(<MissingPage />);
    await new Promise((done) => setTimeout(done, 50));
    expect(screen.queryByTestId(HOW)).toBeNull();
    arrive({ status: 200, body: rolePrincipal(['operations']) });
    expect(await screen.findByTestId(HOW)).toHaveTextContent('Add them here one at a time');
  });

  it('is told how: operations add the filled workbook themselves', async () => {
    await show(missingFixture());
    await waitFor(() =>
      expect(screen.getByTestId(HOW)).toHaveTextContent(
        'Add them here one at a time, or download them as a workbook: fill in its empty cells, then add it under Add files.',
      ),
    );
    expect(within(screen.getByTestId(HOW)).getByRole('link')).toHaveAttribute('href', '/data/add');
  });

  it.each([['deal_team' as const], ['approver' as const]])(
    'is told whom to give the workbook to: %s',
    async (role) => {
      await show(missingFixture(), [role]);
      await waitFor(() =>
        expect(screen.getByTestId(HOW)).toHaveTextContent(
          'Add them here one at a time, or download them as a workbook: fill in its empty cells, then give it to operations to add.',
        ),
      );
      expect(within(screen.getByTestId(HOW)).queryByRole('link')).toBeNull();
      expect(
        screen.getByRole('button', { name: 'Download these as a workbook' }),
      ).toBeInTheDocument();
    },
  );

  it.each([['investor_relations' as const], ['auditor' as const], ['viewer' as const]])(
    'is somebody else, whom the page names, for a role that enters no records: %s',
    async (role) => {
      await show(missingFixture(), [role]);
      expect(screen.getByTestId(HOW)).toHaveTextContent(
        'Operations, the deal team and approvers add what is missing.',
      );
      await new Promise((done) => setTimeout(done, 20));
      expect(screen.queryByRole('button', { hidden: true })).toBeNull();
      // What is missing, and where, is there for everyone who may see the positions.
      expect(linesOf('payments')).toHaveLength(3);
    },
  );
});
