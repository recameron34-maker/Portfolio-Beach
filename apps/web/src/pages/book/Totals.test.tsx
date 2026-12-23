import { useState } from 'react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { bookReading } from '@pb/contracts';
import type { BookReading } from '@pb/contracts';
import { STAND_IN_FILES, standInBook } from './test-api.js';
import { withTotals } from './totals.js';
import type { TotalGiven, TotalsSaid } from './totals.js';
import { TotalsSection } from './Totals.js';
import { useTotals } from './use-totals.js';

const readingOf = (fileName: string): BookReading =>
  bookReading.parse(
    standInBook().answer('POST', '/api/v1/book/readings', { fileName, contentBase64: 'AAAA' })
      ?.body,
  );

let said: TotalsSaid[] = [];

/** The card on a page that keeps what is typed. */
function Totals({
  reading,
  partial = false,
  given: first = [],
  mayGive = true,
  made = 0,
}: {
  reading: BookReading;
  partial?: boolean;
  given?: TotalGiven[];
  mayGive?: boolean;
  made?: number;
}): ReactNode {
  const [given, setGiven] = useState<readonly TotalGiven[]>(first);
  const now = useTotals(reading, given);
  if (now === null) return 'no totals';
  return (
    <TotalsSection
      now={now}
      sheets={reading.sheets}
      where="reading"
      partial={partial}
      made={made}
      onGive={
        mayGive
          ? (totals) => {
              said.push(totals);
              setGiven((all) => withTotals(all, totals));
            }
          : null
      }
    />
  );
}
const show = (name: string, more: Omit<Parameters<typeof Totals>[0], 'reading'> = {}): void => {
  render(<Totals reading={readingOf(name)} {...more} />);
};
const card = () => within(screen.getByTestId('control-totals'));
const cells = (name: string | RegExp): (string | null)[] =>
  within(card().getByRole('row', { name }))
    .getAllByRole('cell')
    .map((cell) => cell.textContent);
const field = (name: string): HTMLElement => card().getByRole('textbox', { name });

beforeEach(() => {
  said = [];
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('Control totals', () => {
  it('adds up each sheet, and splits the sum by what becomes of its rows', () => {
    show(STAND_IN_FILES.holdings, { mayGive: false });
    expect(
      card()
        .getAllByRole('columnheader')
        .map((head) => head.textContent),
    ).toEqual(['Sheet', 'In the file', 'New', 'Changed', 'To settle', 'Into the book']);
    expect(cells(/^Holdings/)).toEqual(['42', '38', '3', '1', '41']);
    expect(card().getByRole('rowheader', { name: /^Holdings/ })).toHaveTextContent(
      'Holdings rows as of Sep 30, 2026',
    );
    // Never without the row that is not added: its amount is in the first sum and not in the last.
    expect(cells(/^Cost/)).toEqual([
      '$855,750,000',
      '$811,000,000',
      '$17,250,000',
      '$27,500,000',
      '$828,250,000',
    ]);
  });

  it('says once what becomes of the rows where all fare the same', () => {
    const reading = readingOf(STAND_IN_FILES.holdings);
    const rows = reading.rows.filter(({ effect }) => effect === 'new');
    render(<Totals reading={{ ...reading, rows }} mayGive={false} />);
    expect(
      card()
        .getAllByRole('columnheader')
        .map((head) => head.textContent),
    ).toEqual(['Sheet', 'In the file']);
    expect(screen.getByTestId('control-totals')).toHaveTextContent('Every row is new.');
  });

  it('says that payments an answer made are in none of the sums', () => {
    const wordsWith = (made: number): string | null => {
      cleanup();
      show(STAND_IN_FILES.holdings, { mayGive: false, made });
      return screen.getByTestId('control-totals').textContent;
    };
    expect(wordsWith(0)).not.toContain('answer');
    expect(wordsWith(1)).toContain(
      '1 payment made from an answer is not in these sums: the file does not hold it.',
    );
    expect(wordsWith(7)).toContain(
      '7 payments made from an answer are not in these sums: the file does not hold them.',
    );
  });

  it('holds what is typed against its line, and names the row that is the difference', async () => {
    show(STAND_IN_FILES.holdings);
    await userEvent.type(field('Holdings, Cost, USD should be'), '828.25m{Enter}');
    expect(cells(/^Cost/).at(-1)).toBe('Agrees');
    // The next field has the keyboard: a list is typed from top to bottom.
    const next = field('Holdings, Distributions to date, USD should be');
    expect(next).toHaveFocus();
    expect(screen.getByTestId('totals-held')).toHaveTextContent('The total you gave agrees.');
    await userEvent.type(next, '70,090,000');
    await userEvent.tab();
    expect(cells(/^Distributions/).at(-1)).toBe('$3,100,000 less here');
    expect(card().getByText(/has a problem and is not added/)).toHaveTextContent(
      /: \$3,100,000\.$/,
    );
    expect(card().getByText('That is the difference.')).toBeInTheDocument();
    expect(screen.getByTestId('totals-held')).toHaveTextContent('1 of 2 totals agree.');
    expect(said).toEqual([
      [{ sheet: 'Holdings', measure: 'cost', currency: 'USD', given: '828.25m' }],
      [{ sheet: 'Holdings', measure: 'distributions', currency: 'USD', given: '70,090,000' }],
    ]);
  });

  it('keeps nothing that is no number, and takes a total away with its field', async () => {
    show(STAND_IN_FILES.holdings);
    const cost = field('Holdings, Cost, USD should be');
    await userEvent.type(cost, 'not sure{Enter}');
    expect(card().getByRole('alert')).toHaveTextContent('Write a number: 412,000,000 or 412m.');
    expect(cost).toHaveFocus();
    await userEvent.keyboard('{Escape}');
    expect(cost).toHaveValue('');
    expect(card().queryByRole('alert')).toBeNull();
    await userEvent.type(cost, '1{Enter}');
    await userEvent.clear(cost);
    await userEvent.tab();
    expect(said.map((one) => one[0]?.given)).toEqual(['1', null]);
    expect(screen.getByTestId('totals-held')).toBeEmptyDOMElement();
  });

  it('leads to a total that differs', async () => {
    const scroll = vi.fn();
    Object.defineProperty(Element.prototype, 'scrollIntoView', {
      configurable: true,
      value: scroll,
    });
    show(STAND_IN_FILES.holdings, {
      given: [{ sheet: 'Holdings', measure: 'cost', currency: 'USD', given: '1' }],
    });
    await userEvent.click(
      within(screen.getByTestId('totals-held')).getByRole('button', {
        name: 'Holdings, Cost, USD',
      }),
    );
    expect(scroll).toHaveBeenCalled();
    expect(field('Holdings, Cost, USD should be')).toHaveFocus();
    Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
  });

  it('adds up by vehicle when asked, and by date by itself where there are several', async () => {
    show(STAND_IN_FILES.holdings, { mayGive: false });
    const cuts = within(card().getByRole('group', { name: 'How they are added up' }));
    expect(cuts.getAllByRole('button').map((button) => button.textContent)).toEqual([
      'Whole sheets',
      'By vehicle',
    ]);
    await userEvent.click(cuts.getByRole('button', { name: 'By vehicle' }));
    expect(cells(/^Sample Beach Co-Invest I/)[0]).toBe('17');
    cleanup();

    show(STAND_IN_FILES.flows, { mayGive: false });
    expect(card().getByRole('button', { name: 'By date' })).toHaveAttribute('aria-pressed', 'true');
    expect(cells(/^2026/)[0]).toBe('20');
    expect(card().queryByRole('row', { name: /^2025/ })).toBeNull();
    await userEvent.click(card().getByRole('button', { name: /^Show \d more years$/ }));
    expect(cells(/^2025/)[0]).toBe('60');
  });

  it('says which rows a sum is without', () => {
    show(STAND_IN_FILES.flows, { mayGive: false });
    expect(card().getByRole('row', { name: /^Contribution Without row/ })).toHaveTextContent(
      'Without row 142: its amount could not be read.',
    );
  });

  it('reads a list that is pasted, and says which of its lines have no place', async () => {
    show(STAND_IN_FILES.holdings);
    await userEvent.click(card().getByRole('button', { name: 'Paste a list' }));
    const list = card().getByRole('textbox', { name: 'The list of totals' });
    expect(list).toHaveFocus();
    await userEvent.click(list);
    await userEvent.paste(
      [
        'Sheet\tColumn\tCurrency\tWorkbook\tSource',
        'Holdings\tRows\t\t42\t42',
        'Holdings\tCost\tUSD\t828,250,000\t828,250,000',
        'Holdings\tGoodwill\tUSD\t5\t5',
        'Loans\tCost\tUSD\t5\t5',
      ].join('\n'),
    );
    await userEvent.click(card().getByRole('button', { name: 'Compare' }));
    expect(screen.getByTestId('totals-read')).toHaveTextContent(
      '2 totals were read from the list. 1 line has no place here, for the reason beside it: type a total beside the line it is of. This file has no sheet called "Loans", so what the list says of it was left.',
    );
    expect(
      within(screen.getByRole('list', { name: 'Lines with no place' }))
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual([
      'Holdings, Goodwill, USD, 5, 5 The sheet "Holdings" has no amounts called "Goodwill".',
    ]);
    expect(screen.getByTestId('totals-read')).toHaveFocus();
    expect(screen.getByTestId('totals-held')).toHaveTextContent('1 of 2 totals agree.');
    expect(card().queryByRole('textbox', { name: 'The list of totals' })).toBeNull();
    expect(field('Holdings, Cost, USD should be')).toHaveValue('828,250,000');
    await userEvent.click(card().getByRole('button', { name: 'Close' }));
    expect(screen.queryByTestId('totals-read')).toBeNull();
  });

  it('leaves a list with nothing in it where it was typed', async () => {
    show(STAND_IN_FILES.holdings);
    await userEvent.click(card().getByRole('button', { name: 'Paste a list' }));
    await userEvent.type(card().getByRole('textbox', { name: 'The list of totals' }), 'hello');
    await userEvent.click(card().getByRole('button', { name: 'Compare' }));
    expect(screen.getByTestId('totals-read')).toHaveTextContent('No total was found in the list.');
    expect(card().getByRole('textbox', { name: 'The list of totals' })).toHaveValue('hello');
    expect(said).toEqual([]);
    await userEvent.click(card().getByRole('button', { name: 'Cancel' }));
    expect(card().getByRole('button', { name: 'Paste a list' })).toHaveFocus();
  });

  it('takes no total from someone who is not shown every row', () => {
    show(STAND_IN_FILES.holdings, { partial: true });
    expect(card().queryByRole('textbox')).toBeNull();
    expect(card().queryByRole('button', { name: 'Paste a list' })).toBeNull();
    expect(screen.getByTestId('control-totals')).toHaveTextContent(
      'These are the sums of the rows you see: some rows of the file are not shown to you.',
    );
  });

  it('opens sheet by sheet on a phone, and says on a closed one what differs in it', async () => {
    vi.stubGlobal('matchMedia', () => ({
      matches: true,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }));
    show(STAND_IN_FILES.tracker, {
      given: [{ sheet: 'Cash flows 2026', measure: 'rows', given: '12' }],
    });
    expect(card().queryByRole('table')).toBeNull();
    const sheet = card().getByText('Cash flows 2026').closest('details');
    expect(sheet).not.toHaveAttribute('open');
    expect(within(sheet as HTMLElement).getByText('1 differs')).toBeInTheDocument();
    await userEvent.click(card().getByText('Cash flows 2026'));
    const lines = within(card().getByRole('list', { name: 'Cash flows 2026' }));
    const [rows] = lines.getAllByRole('listitem');
    expect(rows).toHaveTextContent('Rows 12New10To settle2Into the book10');
    expect(rows).toHaveTextContent('2 rows less here');
    cleanup();

    show(STAND_IN_FILES.holdings);
    // A file of one sheet has nothing to choose.
    expect(card().getByText('Holdings').closest('details')).toHaveAttribute('open');
  });
});
