import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { BookSheetChoice, BookUploadBody } from '@pb/contracts';
import { setCredential } from '../../app/session.js';
import { fileNamed, mockBookApi } from '../../test/book-api.js';
import type { BookApi } from '../../test/book-api.js';
import { sentPosts } from '../../test/fixtures-valuations.js';
import { renderWithQuery } from '../../test/render.js';
import { forgetHeldFiles, holdFiles } from './held-files.js';
import { ReadingPage } from './Reading.js';
import { STAND_IN_FILES } from './test-api.js';

vi.mock('@tanstack/react-router', async () => {
  const { routerMock } = await import('../../test/router-mock.js');
  const { useHeldFiles } = await import('./held-files.js');
  return { ...routerMock(), useParams: () => ({ key: useHeldFiles()[0]?.key ?? 'gone' }) };
});

let api: BookApi;
const card = (id: string): HTMLElement => screen.getByTestId(id);

async function open(name: string): Promise<void> {
  act(() => holdFiles([fileNamed(name)]));
  renderWithQuery(<ReadingPage />);
  await screen.findAllByTestId(/^(?:add-bar|keep-as-document)$/);
}
/** What was said of the first paper of the file when it was last read. */
const lastSaid = (): BookSheetChoice | undefined =>
  (
    sentPosts()
      .filter(([path]) => path.endsWith('/book/readings'))
      .at(-1)?.[1] as BookUploadBody | undefined
  )?.choices?.sheets?.[0];
const isRead = (said: unknown): Promise<void> =>
  waitFor(() => expect(lastSaid()?.pointed).toEqual(said), { timeout: 3000 });
/** Opens the page to point at from the head of the paper. */
async function point(): Promise<HTMLElement> {
  await userEvent.click(within(card('paper')).getByRole('button', { name: 'Point at figures' }));
  const dialog = await screen.findByRole('dialog', { name: 'Point at figures on the paper' });
  await within(dialog).findByTestId('page-to-point');
  return dialog;
}
const piece = (dialog: HTMLElement, name: string | RegExp): HTMLElement =>
  within(within(dialog).getByTestId('page-to-point')).getByRole('button', { name });
async function goesTo(dialog: HTMLElement, field: string): Promise<void> {
  await userEvent.click(within(dialog).getByRole('combobox', { name: 'Goes to' }));
  await userEvent.click(await screen.findByRole('option', { name: new RegExp(`^${field}`) }));
}

beforeEach(() => {
  setCredential('ops.one');
  api = mockBookApi();
});
afterEach(() => {
  cleanup();
  forgetHeldFiles();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  window.sessionStorage.clear();
});

describe('Pointing at a page', () => {
  it('gives a figure of the page to a field, and keeps its page and its place', async () => {
    await open(STAND_IN_FILES.statement);
    const dialog = await point();
    // What was read already is marked with the field it went to.
    expect(piece(dialog, '$20,050,000, read as Closing balance')).toBeVisible();
    await goesTo(dialog, 'Opening balance');
    await userEvent.click(piece(dialog, /^\$20,050,000/));
    await isRead([
      {
        field: 'opening',
        page: 1,
        pieces: [{ left: 485, up: 612, words: '$20,050,000' }],
      },
    ]);
    const fields = within(dialog).getByRole('region', { name: 'The figures of the paper' });
    await waitFor(() =>
      expect(within(fields).getByRole('textbox', { name: 'Opening balance' })).toHaveValue(
        '20,050,000',
      ),
    );
    expect(fields).toHaveTextContent('You pointed at "$20,050,000" on page 1.');
    // The page behind says it too, once the dialog has gone.
    await userEvent.click(within(dialog).getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    const line = within(card('rows')).getByRole('row', { name: /^Opening balance/ });
    expect(line).toHaveTextContent('$20,050,000');
    expect(line).toHaveTextContent('Pointed at on the page');
  });

  it('takes back what was given, and what was read stands again', async () => {
    await open(STAND_IN_FILES.statement);
    const dialog = await point();
    await goesTo(dialog, 'Closing balance');
    await userEvent.click(piece(dialog, /^\$18,250,000/));
    await waitFor(() => expect(lastSaid()?.pointed).toHaveLength(1), { timeout: 3000 });
    const fields = within(dialog).getByRole('region', { name: 'The figures of the paper' });
    await userEvent.click(within(fields).getByRole('button', { name: 'Take back' }));
    await waitFor(() => expect(lastSaid()).toEqual({ sheet: 'statement-q2', use: true }), {
      timeout: 3000,
    });
    await waitFor(() =>
      expect(within(fields).getByRole('textbox', { name: 'Closing balance' })).toHaveValue(
        '20,050,000',
      ),
    );
  });

  it('leaves out what was read for a field that is emptied, and puts it back', async () => {
    await open(STAND_IN_FILES.statement);
    const dialog = await point();
    const fields = within(dialog).getByRole('region', { name: 'The figures of the paper' });
    const opening = within(fields).getByRole('textbox', { name: 'Opening balance' });
    expect(opening).toHaveValue('18,250,000');
    await userEvent.clear(opening);
    fireEvent.blur(opening);
    await waitFor(() => expect(fields).toHaveTextContent('You left out'), { timeout: 3000 });
    const [left] = Object.entries(lastSaid()?.columns ?? {});
    expect(left?.[1]).toBeNull();
    await waitFor(() => expect(opening).toHaveValue(''));
    await userEvent.click(within(fields).getByRole('button', { name: 'Put it back' }));
    await waitFor(() => expect(opening).toHaveValue('18,250,000'), { timeout: 3000 });
    expect(fields).not.toHaveTextContent('You left out');
  });

  it('says what a field takes when something else is pressed, and gives it nothing', async () => {
    await open(STAND_IN_FILES.statement);
    const dialog = await point();
    await goesTo(dialog, 'Closing balance');
    await userEvent.click(piece(dialog, /^June 30, 2026/));
    expect(within(dialog).getByText(/^Closing balance takes an amount/)).toHaveTextContent(
      'Closing balance takes an amount, and "June 30, 2026" is not. Press another, or choose where it goes.',
    );
    expect(lastSaid()?.pointed).toBeUndefined();
  });

  it('answers what the paper was asked for, from the question to the page and back', async () => {
    await open(STAND_IN_FILES.letter);
    const asked = card('to-settle');
    expect(asked).toHaveTextContent('Once you have said what it is, point at its figures');
    await userEvent.click(within(asked).getByRole('combobox', { name: 'This paper is' }));
    await userEvent.click(await screen.findByRole('option', { name: 'Capital account statement' }));
    await waitFor(() => expect(asked).toHaveTextContent('Closing balance'), { timeout: 3000 });
    const question = (): HTMLElement => {
      const found = within(asked)
        .getByText('Closing balance', { selector: 'strong' })
        .closest('li');
      if (found === null) throw new Error('the closing balance is asked for');
      return found;
    };
    const toPage = within(question()).getByRole('button', { name: 'Point at it on the page' });
    await userEvent.click(toPage);
    const dialog = await screen.findByRole('dialog');
    // The field the question is about is in hand.
    expect(within(dialog).getByRole('combobox', { name: 'Goes to' })).toHaveTextContent(
      'Closing balance',
    );
    await within(dialog).findByTestId('page-to-point');
    await goesTo(dialog, 'Closing balance');
    await userEvent.click(piece(dialog, '$12,500,000'));
    await isRead([
      { field: 'value', page: 1, pieces: [expect.objectContaining({ words: '$12,500,000' })] },
    ]);
    // Then what else the paper has to give and does not.
    await userEvent.click(within(dialog).getByRole('button', { name: 'Next: Sponsor fund' }));
    expect(within(dialog).getByRole('combobox', { name: 'Goes to' })).toHaveTextContent(
      'Sponsor fund',
    );
    await userEvent.click(within(dialog).getByRole('button', { name: 'Done' }));
    expect(question()).toHaveTextContent('Settled');
    expect(question()).toHaveTextContent('You pointed at "$12,500,000" on page 1. Take back');
    // The focus is back at the question, which has the way to take it back.
    const again = await within(question()).findByRole('button', { name: 'Show it on the page' });
    await waitFor(() => expect(again).toHaveFocus());
    await userEvent.click(within(question()).getByRole('button', { name: 'Take back' }));
    expect(question()).not.toHaveTextContent('Settled');
  });

  it('keeps the page with a figure that is typed where the page is a picture', async () => {
    await open(STAND_IN_FILES.scan);
    const asked = card('to-settle');
    expect(asked).toHaveTextContent('No page of this paper has text on it that can be read');
    await userEvent.click(within(asked).getByRole('combobox', { name: 'This paper is' }));
    await userEvent.click(await screen.findByRole('option', { name: 'Capital account statement' }));
    const [toPage] = await within(asked).findAllByRole(
      'button',
      { name: 'Type it with the page beside it' },
      { timeout: 3000 },
    );
    if (toPage === undefined) throw new Error('the paper is asked for its figures');
    await userEvent.click(toPage);
    const dialog = await screen.findByRole('dialog', { name: 'Type the figures of the paper' });
    await within(dialog).findByText(/^This page is a picture/);
    expect(within(dialog).queryByTestId('page-to-point')).toBeNull();
    const balance = within(dialog).getByRole('textbox', { name: 'Closing balance' });
    await userEvent.type(balance, '12500000');
    fireEvent.blur(balance);
    await isRead([{ field: 'value', page: 1, typed: '12500000' }]);
    await waitFor(() => expect(balance).toHaveValue('12,500,000'));
    expect(dialog).toHaveTextContent('You typed it from page 1.');
    // What cannot be read is said where it is typed, and nothing is sent.
    await userEvent.clear(balance);
    await userEvent.type(balance, '12,50');
    fireEvent.blur(balance);
    expect(dialog).toHaveTextContent('Type the whole amount in digits, such as 12,500,000.');
    await isRead([{ field: 'value', page: 1, typed: '12500000' }]);
  });

  it('can be gone through with the keyboard alone', async () => {
    await open(STAND_IN_FILES.statement);
    const dialog = await point();
    await goesTo(dialog, 'Closing balance');
    const drawing = within(dialog).getByTestId('page-to-point');
    // One stop for the Tab key, at the figure the field was read from.
    const stops = within(drawing)
      .getAllByRole('button')
      .filter((one) => one.getAttribute('tabindex') === '0');
    expect(stops.map((one) => one.getAttribute('aria-label'))).toEqual([
      '$20,050,000, read as Closing balance',
    ]);
    act(() => stops[0]?.focus());
    await userEvent.keyboard('{ArrowUp}');
    const reached = document.activeElement?.getAttribute('aria-label') ?? '';
    expect(reached).not.toBe('$20,050,000, read as Closing balance');
    await userEvent.keyboard('{Enter}');
    await waitFor(() => expect(lastSaid()?.pointed).toHaveLength(1), { timeout: 3000 });
    expect(reached).toContain(lastSaid()?.pointed?.[0]?.pieces?.[0]?.words ?? 'nothing');
  });

  it('opens the original in a tab where it has no room beside the page', async () => {
    vi.stubGlobal('matchMedia', () => ({
      matches: false,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }));
    Object.defineProperty(navigator, 'pdfViewerEnabled', { value: true, configurable: true });
    try {
      await open(STAND_IN_FILES.statement);
      const dialog = await point();
      expect(within(dialog).queryByRole('button', { name: /the original/ })).toBeNull();
      expect(within(dialog).getByRole('button', { name: 'Open page 1 in a tab' })).toBeVisible();
    } finally {
      Reflect.deleteProperty(navigator, 'pdfViewerEnabled');
    }
  });

  it('says a day of the paper of each account that has the same, and an amount of one alone', async () => {
    await open(STAND_IN_FILES.list);
    const said = (): (readonly [string, string[]])[] =>
      (
        sentPosts()
          .filter(([path]) => path.endsWith('/book/readings'))
          .at(-1)?.[1] as BookUploadBody
      ).choices?.sheets?.map(({ sheet, pointed = [] }) => [
        sheet,
        pointed.map(({ field }) => field),
      ]) ?? [];
    const [one, two] = [
      'capital-call-list, Sample Beach Co-Invest I, L.P.',
      'capital-call-list, Trial Primary Program 2021',
    ];
    const dialog = await point();
    await goesTo(dialog, 'Amount');
    await userEvent.click(piece(dialog, /^500,000/));
    await waitFor(() => expect(said()).toEqual([[one, ['amount']]]), { timeout: 3000 });
    expect(dialog).not.toHaveTextContent('It holds for');
    // The day was read wrongly for both: put right for one, it is right for the other.
    await goesTo(dialog, 'Due date');
    const [day] = within(within(dialog).getByTestId('page-to-point')).getAllByRole('button', {
      name: /^September 1, 2026/,
    });
    await userEvent.click(day ?? dialog);
    const both = [
      [one, ['amount', 'dueDate']],
      [two, ['dueDate']],
    ];
    await waitFor(() => expect(said()).toEqual(both), { timeout: 3000 });
    const due = within(within(dialog).getByRole('region', { name: 'The figures of the paper' }))
      .getAllByRole('listitem')
      .find((item) => item.textContent.startsWith('Due date'));
    if (due === undefined) throw new Error('the day has a line of its own');
    expect(due).toHaveTextContent('It holds for Trial Primary Program 2021 too.');
    await userEvent.click(within(due).getByRole('button', { name: 'Take back' }));
    await waitFor(
      () =>
        expect(said()).toEqual([
          [one, ['amount']],
          [two, []],
        ]),
      { timeout: 3000 },
    );
  });

  it('says why the page could not be drawn, and draws it at the next try', async () => {
    api.once(/\/book\/pages$/, () => ({
      status: 500,
      body: { type: 'about:blank', title: 'It did not answer', status: 500, request_id: 'test' },
    }));
    await open(STAND_IN_FILES.statement);
    await userEvent.click(within(card('paper')).getByRole('button', { name: 'Point at figures' }));
    const dialog = await screen.findByRole('dialog');
    expect(await within(dialog).findByText(/^The page could not be drawn/)).toBeVisible();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Try again' }));
    expect(await within(dialog).findByTestId('page-to-point')).toBeVisible();
  });

  it('is not offered to somebody who may only look, or for a workbook', async () => {
    api.signIn(['deal_team']);
    await open(STAND_IN_FILES.statement);
    expect(screen.queryByRole('button', { name: 'Point at figures' })).toBeNull();
    cleanup();
    forgetHeldFiles();
    api.signIn(['operations']);
    await open(STAND_IN_FILES.holdings);
    expect(screen.queryByRole('button', { name: 'Point at figures' })).toBeNull();
  });
});
