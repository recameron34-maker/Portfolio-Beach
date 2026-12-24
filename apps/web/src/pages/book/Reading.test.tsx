import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { bookReading } from '@pb/contracts';
import type {
  BookChoices,
  BookFile,
  BookFinding,
  BookReading,
  BookUploadBody,
} from '@pb/contracts';
import { setCredential } from '../../app/session.js';
import { fileNamed, mockBookApi } from '../../test/book-api.js';
import type { BookApi } from '../../test/book-api.js';
import { sentPosts } from '../../test/fixtures-valuations.js';
import { renderWithQuery } from '../../test/render.js';
import { navigate } from '../../test/router-mock.js';
import { isRowLeftOut } from './choices.js';
import { forgetHeldFiles, holdFiles } from './held-files.js';
import { ReadingPage } from './Reading.js';
import { STAND_IN_FILES } from './test-api.js';

vi.mock('@tanstack/react-router', async () => {
  const { routerMock } = await import('../../test/router-mock.js');
  const { useHeldFiles } = await import('./held-files.js');
  // The page of the one file these tests hold.
  return { ...routerMock(), useParams: () => ({ key: useHeldFiles()[0]?.key ?? 'gone' }) };
});

let api: BookApi;

/** Opens the page of a file that waits on Add files. */
async function open(name: string): Promise<void> {
  act(() => holdFiles([fileNamed(name)]));
  renderWithQuery(<ReadingPage />);
  // A paper without figures has nothing to add, and is offered to be kept instead; one with all of
  // its figures on record has both.
  await screen.findAllByTestId(/^(?:add-bar|keep-as-document)$/);
}
const bar = (): HTMLElement => screen.getByTestId('add-bar');
const card = (id: string): HTMLElement => screen.getByTestId(id);
const lastReading = (): BookUploadBody =>
  sentPosts()
    .filter(([path]) => path.endsWith('/book/readings'))
    .at(-1)?.[1] as BookUploadBody;
/** What was sent to an address that ends so, the first time. */
const sentTo = (end: string): unknown => sentPosts().find(([path]) => path.endsWith(end))?.[1];
/** Has a file read as the stand-in reads it, but for one change. */
function readAs(name: string, change: (reading: BookReading) => BookReading): void {
  const body = { fileName: name, contentBase64: 'AAAA' };
  const read = bookReading.parse(api.answer('POST', '/api/v1/book/readings', body)?.body);
  api.once(/\/book\/readings$/, () => ({ status: 200, body: change(read) }));
}
/** Has a file read so each time, with what was answered by then. */
function keepReadingAs(
  name: string,
  change: (reading: BookReading, choices: BookChoices) => BookReading,
): void {
  for (let time = 0; time < 12; time += 1)
    api.once(/\/book\/readings$/, () => {
      const { choices = {} } = lastReading();
      const body = { fileName: name, contentBase64: 'AAAA', choices };
      const read = bookReading.parse(api.answer('POST', '/api/v1/book/readings', body)?.body);
      return { status: 200, body: change(read, choices) };
    });
}
const lastChoices = (): BookChoices => lastReading().choices ?? {};
/** What a row says that cannot be added. */
const wrong = (code: string, message: string): BookFinding => ({
  code,
  severity: 'error',
  message,
  field: null,
  cell: null,
});
/** The reading that holds the last answer is on the page. */
const settled = (): Promise<void> =>
  waitFor(() => expect(bar()).not.toHaveTextContent('Reading the file again'), { timeout: 3000 });

beforeEach(() => {
  setCredential('ops.one');
  api = mockBookApi();
});
afterEach(() => {
  cleanup();
  forgetHeldFiles();
  vi.restoreAllMocks();
  navigate.mockReset();
  window.sessionStorage.clear();
  Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
  Reflect.deleteProperty(navigator, 'pdfViewerEnabled');
});

describe('What was read', () => {
  it('leads with one sentence and a button that says how many rows it adds', async () => {
    await open(STAND_IN_FILES.holdings);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('holdings-q3.xlsx');
    expect(
      screen.getByText('Holdings schedule, 42 rows: 38 new, 3 changed, 1 to settle.'),
    ).toBeInTheDocument();
    const add = within(bar()).getByRole('button', { name: 'Add 41 rows' });
    expect(add).toHaveAccessibleDescription('1 row to settle is left waiting.');
    expect(within(bar()).getByRole('button', { name: 'Send for review' })).toBeEnabled();
  });

  it('asks about a name that is close to one on record, and keeps the question where it was', async () => {
    await open(STAND_IN_FILES.holdings);
    const question = card('to-settle');
    expect(question).toHaveTextContent(
      'Is Example Growth Prtnrs III the same as Example Growth Partners III?',
    );
    expect(question).toHaveTextContent('1 left');
    const same = within(question).getByRole('button', { name: 'The same' });
    await userEvent.click(same);
    // While it is read again nothing can be added, and the button says why.
    expect(within(bar()).getByRole('button', { name: 'Add 41 rows' })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
    await within(bar()).findByRole('button', { name: 'Add to the book' }, { timeout: 3000 });
    expect(same).toHaveAttribute('aria-pressed', 'true');
    expect(same).toHaveFocus();
    expect(card('to-settle')).toHaveTextContent('All settled');
    expect(lastReading().choices?.names).toEqual([
      expect.objectContaining({ party: 'fund', name: 'Example Growth Prtnrs III' }),
    ]);
  });

  it('lists every record that will be opened, by sort, before anything is added', async () => {
    await open(STAND_IN_FILES.holdings);
    const opens = card('opens');
    expect(opens).toHaveTextContent('1 vehicleTrial Shore Continuation Vehicle');
    expect(opens).toHaveTextContent('38 companies');
    expect(within(opens).getAllByRole('button', { name: 'and 26 more' })).toHaveLength(2);
    const [more] = within(opens).getAllByRole('button', { name: 'and 26 more' });
    if (more === undefined) throw new Error('there are more names');
    await userEvent.click(more);
    expect(within(opens).getAllByRole('button', { name: 'and 26 more' })).toHaveLength(1);
    // The button is gone: the names it showed have the focus, and not the top of the page.
    expect(document.activeElement?.textContent.split(', ')).toHaveLength(38);
  });

  it('shows what a changed row was, and filters and finds rows', async () => {
    await open(STAND_IN_FILES.holdings);
    const rows = card('rows');
    const line = within(rows).getByRole('row', { name: /Example Cedar Holdings/ });
    expect(line).toHaveTextContent('$5,000,000 was $4,500,000');
    expect(line).toHaveTextContent('Changed');
    await userEvent.click(within(rows).getByRole('button', { name: 'Changed 3' }));
    // A heading row and the three.
    expect(within(rows).getAllByRole('row')).toHaveLength(4);
    await userEvent.type(within(rows).getByLabelText('Find a row'), 'harbor');
    await waitFor(() => expect(within(rows).getAllByRole('row')).toHaveLength(2));
    await userEvent.type(within(rows).getByLabelText('Find a row'), ' nothing');
    expect(await within(rows).findByText('No row holds "harbor nothing"')).toBeInTheDocument();
  });

  it('opens a row with every value, its cell and what it names, and leaves it out from there', async () => {
    await open(STAND_IN_FILES.holdings);
    await userEvent.click(
      screen.getByRole('button', { name: 'Example Cedar Holdings in Sample Beach Co-Invest I' }),
    );
    const panel = await screen.findByRole('dialog');
    expect(panel).toHaveAccessibleName('Example Cedar Holdings in Sample Beach Co-Invest I');
    const cost = within(panel).getByRole('row', { name: /^Cost/ });
    expect(cost).toHaveTextContent('$5,000,000 was $4,500,000');
    expect(cost).toHaveTextContent(/[A-Z]5$/);
    expect(within(panel).getByRole('row', { name: /^As of/ })).toHaveTextContent('The title in');
    expect(within(panel).getByRole('row', { name: /^Vehicle/ })).toHaveTextContent('On record');
    await userEvent.click(within(panel).getByRole('button', { name: 'Next row' }));
    expect(panel).toHaveAccessibleName('Sample Dune Logistics in Example Shore Income Fund');
    await userEvent.click(within(panel).getByRole('button', { name: 'Leave this row out' }));
    await screen.findByText(
      'Holdings schedule, 41 rows: 38 new, 2 changed, 1 to settle.',
      {},
      { timeout: 3000 },
    );
    const left = card('left-out');
    expect(left).toHaveTextContent('Row 6');
    await userEvent.click(within(left).getByRole('button', { name: 'Read row 6 again' }));
    await screen.findByText(
      'Holdings schedule, 42 rows: 38 new, 3 changed, 1 to settle.',
      {},
      { timeout: 3000 },
    );
  });

  it('moves on to the next row when the one that was left out is gone', async () => {
    await open(STAND_IN_FILES.holdings);
    const names = (): HTMLElement[] =>
      within(card('rows')).getAllByRole('button', { name: / in / });
    const leaveOut = async (row: HTMLElement | undefined): Promise<void> => {
      if (row === undefined) throw new Error('there are more rows than this');
      await userEvent.click(row);
      await userEvent.click(
        within(await screen.findByRole('dialog')).getByRole('button', {
          name: 'Leave this row out',
        }),
      );
      await waitFor(() => expect(row).toHaveFocus());
      await waitFor(() => expect(row).not.toBeInTheDocument(), { timeout: 3000 });
    };
    const [, second, third] = names();
    await leaveOut(second);
    expect(third).toHaveFocus();
    // After the last of them the one before it stands nearest, and not what follows the rows.
    const [beforeLast, last] = names().slice(-2);
    await leaveOut(last);
    expect(beforeLast).toHaveFocus();
  });

  it('asks once for what a sheet does not say, and the rows only name it', async () => {
    await open(STAND_IN_FILES.tracker);
    const asked = card('to-settle');
    expect(asked).toHaveTextContent('6 left');
    expect(asked).toHaveTextContent('This sheet names no currency.');
    expect(asked).toHaveTextContent('What are the rows of People?');
    // Six rows wait for the same two things: said over them, and not on each.
    expect(card('rows')).toHaveTextContent('6 rows wait for As of and Currency, asked above.');
    expect(
      within(card('rows')).getByRole('row', {
        name: /Example Growth Partners III for Trial Primary Program 2021/,
      }),
    ).not.toHaveTextContent('asked above');
    fireEvent.change(within(asked).getByLabelText('As of'), { target: { value: '2026-09-30' } });
    await settled();
    await waitFor(() => expect(asked).toHaveTextContent('5 left'), { timeout: 3000 });
    expect(card('rows')).toHaveTextContent('6 rows wait for Currency, asked above.');
    expect(lastReading().choices?.sheets).toEqual([
      { sheet: 'Commitments', use: true, fixed: { asOf: '2026-09-30' } },
    ]);
  });

  it('gives the rows that lack a fact the one the others have, in one press', async () => {
    readAs(STAND_IN_FILES.tracker, (reading) => ({
      ...reading,
      rows: reading.rows.map((row, at) =>
        row.sheet === 'Commitments' && at < 3
          ? { ...row, values: { ...row.values, asOf: '2026-09-30' } }
          : row,
      ),
    }));
    await open(STAND_IN_FILES.tracker);
    const asked = card('to-settle');
    const same = within(asked).getByRole('button', { name: 'The same: Sep 30, 2026' });
    // Of the currency no row says anything, so there is nothing to take over.
    expect(within(asked).getAllByRole('button', { name: /^The same: / })).toHaveLength(1);
    await userEvent.click(same);
    expect(same).toHaveAttribute('aria-pressed', 'true');
    expect(within(asked).getByLabelText('As of')).toHaveValue('2026-09-30');
    await waitFor(
      () =>
        expect(lastReading().choices?.sheets).toEqual([
          { sheet: 'Commitments', use: true, fixed: { asOf: '2026-09-30' } },
        ]),
      { timeout: 3000 },
    );
    // Another answer can still be typed, and the button stays where it was.
    fireEvent.change(within(asked).getByLabelText('As of'), { target: { value: '2026-06-30' } });
    expect(same).toHaveAttribute('aria-pressed', 'false');
  });

  it('goes from row to row with the arrow keys, and gives Tab one row to stop at', async () => {
    await open(STAND_IN_FILES.large);
    const names = within(card('rows')).getAllByRole('button', { name: /^Trial Parcel/ });
    // What stands under two thousand rows is one press away, and not two thousand.
    const stops = (): HTMLElement[] => names.filter((name) => name.tabIndex === 0);
    expect(stops()).toEqual([names[0]]);
    act(() => names[0]?.focus());
    await userEvent.keyboard('{ArrowUp}');
    expect(names[0]).toHaveFocus();
    await userEvent.keyboard('{ArrowDown}{ArrowDown}{ArrowUp}');
    expect(names[1]).toHaveFocus();
    await userEvent.keyboard('{End}{ArrowDown}');
    expect(names.at(-1)).toHaveFocus();
    // The row that was left is the one that is come back to.
    expect(stops()).toEqual([names.at(-1)]);
    await userEvent.keyboard('{Home}');
    expect(names[0]).toHaveFocus();
  });

  it('goes on from the last row that was shown when more are asked for', async () => {
    await open(STAND_IN_FILES.large);
    const rows = card('rows');
    await userEvent.click(within(rows).getByRole('button', { name: 'Show more' }));
    const names = within(rows).getAllByRole('button', { name: /^Trial Parcel/ });
    expect(names).toHaveLength(300);
    expect(names[100]).toHaveFocus();
  });

  it('counts thousands of rows as every other count is written', async () => {
    await open(STAND_IN_FILES.large);
    const views = within(card('rows')).getByRole('group', { name: 'Which rows' });
    expect(within(views).getByRole('button', { name: 'All 2,000' })).toBeInTheDocument();
  });

  it('offers the values of a list for a word the list does not have', async () => {
    await open(STAND_IN_FILES.words);
    const asked = card('to-settle');
    expect(asked).toHaveTextContent('3 left');
    // The list to choose from says what it has; the words do not list it a second time.
    expect(asked).toHaveTextContent(
      '2 rows say "Fintech" for the sector, and the list has no such value. Which is it? It is left empty until you choose.',
    );
    expect(asked).toHaveTextContent(
      '2 rows say "Wire" for the type, and the list has no such value. Which is it? The rows wait until you choose.',
    );
    expect(asked).not.toHaveTextContent('Say "none"');
    // The answer holds wherever the file has the word, so no one sheet is named.
    expect(asked).not.toHaveTextContent('Companies');
    // Asked above, so it is not said again of each row.
    expect(card('rows')).not.toHaveTextContent('is not on the list');
    expect(card('rows')).toHaveTextContent('Waits for Type, asked above.');
    // A short list stands side by side; a longer one is a list to choose from.
    const fintech = await within(asked).findByRole('group', { name: 'Sector "Fintech"' });
    expect(
      within(fintech)
        .getAllByRole('button')
        .map((one) => one.textContent),
    ).toEqual(['Software', 'Industrials', 'Leave it empty']);
    await userEvent.click(within(fintech).getByRole('button', { name: 'Software' }));
    await waitFor(() => expect(asked).toHaveTextContent('2 left'), { timeout: 3000 });
    await waitFor(
      () =>
        expect(lastReading().choices?.sheets).toEqual([
          { sheet: 'Companies', use: true, fixed: { 'sector:fintech': 'sector.software' } },
        ]),
      { timeout: 3000 },
    );
    const energy = within(asked).getByRole('group', { name: 'Sector "Energy"' });
    await userEvent.click(within(energy).getByRole('button', { name: 'Leave it empty' }));
    // What a payment is has to be said, so leaving it empty is not offered.
    await userEvent.click(within(asked).getByRole('combobox', { name: 'Type "Wire"' }));
    expect(screen.getAllByRole('option').map((one) => one.textContent)).not.toContain(
      'Leave it empty',
    );
    await userEvent.click(screen.getByRole('option', { name: 'Contribution' }));
    await waitFor(() => expect(asked).toHaveTextContent('All settled'), { timeout: 3000 });
    // Nothing waits for it any more, so that is no longer said.
    expect(asked).not.toHaveTextContent('until you choose');
    // It says what was chosen, and can be chosen again.
    expect(within(asked).getByRole('combobox', { name: 'Type "Wire"' })).toHaveTextContent(
      'Contribution',
    );
    expect(await screen.findByText('Companies and cash flows, 8 rows: 8 new.')).toBeInTheDocument();
  });

  it('says in the panel of a row what its word is', async () => {
    await open(STAND_IN_FILES.words);
    await userEvent.click(screen.getByRole('button', { name: 'Trial Quarry Power' }));
    expect(screen.getByRole('list', { name: 'What to look at' })).toHaveTextContent(
      'B5"Energy" is not on the list for this field',
    );
  });

  it('points at a total that its rows do not add up to, and says by how much', async () => {
    await open(STAND_IN_FILES.tracker);
    expect(card('totals-apart')).toHaveTextContent(
      'A total in the file is not what its rows add up to.',
    );
    expect(card('left-out')).toHaveTextContent('1,000,000 apart');
  });

  it('goes on from the first of what a long list shows when asked for the rest', async () => {
    const words = Array.from({ length: 15 }, (_, at) => `Trial word ${at + 1}`);
    readAs(STAND_IN_FILES.words, (reading) => ({
      ...reading,
      sheets: reading.sheets.slice(0, 1).map((sheet) => ({
        ...sheet,
        needs: words.map((word) => ({
          field: `sector:${word.toLowerCase()}`,
          label: `Sector "${word}"`,
          reason: 'It is not on the list.',
        })),
        skipped: words.map((text, at) => ({ row: 40 + at, reason: 'It is a note.', text })),
      })),
    }));
    await open(STAND_IN_FILES.words);
    for (const [section, more, first] of [
      ['to-settle', 'Show 3 more', 'Trial word 13'],
      ['left-out', 'Show 5 more', 'Trial word 11'],
    ] as const) {
      await userEvent.click(within(card(section)).getByRole('button', { name: more }));
      expect(document.activeElement, section).not.toBe(document.body);
      expect(document.activeElement, section).toHaveTextContent(first);
      expect(document.activeElement?.tagName, section).toBe('LI');
    }
  });

  it('leads to the totals that do not add up, before the ones that do', async () => {
    const scrolled = vi.fn();
    Element.prototype.scrollIntoView = scrolled;
    // More totals than the list shows at first, and the one to look at is the last of them.
    readAs(STAND_IN_FILES.tracker, (reading) => ({
      ...reading,
      sheets: reading.sheets.map((sheet) => ({
        ...sheet,
        totals: sheet.totals.flatMap((total) => [
          ...Array.from({ length: 12 }, (_, at) => ({
            ...total,
            row: total.row + 1 + at,
            added: total.stated,
            agrees: true,
          })),
          total,
        ]),
      })),
    }));
    await open(STAND_IN_FILES.tracker);
    await userEvent.click(
      within(card('totals-apart')).getByRole('button', { name: 'See it under Left out' }),
    );
    expect(scrolled).toHaveBeenCalledWith({ block: 'start' });
    const totals = screen.getByRole('list', { name: 'Totals in the file' });
    expect(within(totals).getAllByRole('listitem')[0]).toHaveTextContent('1,000,000 apart');
    // The keyboard goes on from there, and not from the button far above.
    expect(document.activeElement).not.toBe(document.body);
    expect(document.activeElement).toContainElement(totals);
    expect(document.activeElement).not.toContainElement(
      screen.getByRole('list', { name: 'Left out' }),
    );
  });

  it('shows the rows with a problem of their own when asked', async () => {
    const scrolled = vi.fn();
    Element.prototype.scrollIntoView = scrolled;
    await open(STAND_IN_FILES.tracker);
    await userEvent.click(within(card('to-settle')).getByRole('button', { name: 'Show it' }));
    await waitFor(() => expect(scrolled).toHaveBeenCalledWith({ block: 'start' }));
    expect(within(card('rows')).getByRole('button', { name: /^To settle/ })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(card('rows')).toHaveTextContent('A10"31 Feb 2026" is not a date.');
  });

  it('leaves all rows of one reason out with one press, and takes them back in', async () => {
    Element.prototype.scrollIntoView = vi.fn();
    keepReadingAs(STAND_IN_FILES.flows, (reading) => ({
      ...reading,
      rows: reading.rows.map((row) =>
        row.row < 32
          ? {
              ...row,
              effect: 'problem',
              findings: [wrong('no_investment', `Trial Works ${row.row} is not on record.`)],
            }
          : { ...row, effect: 'new', findings: [] },
      ),
    }));
    await open(STAND_IN_FILES.flows);
    const asked = card('to-settle');
    expect(asked).toHaveTextContent('30 rows are about an investment that is not on record.');
    // One of them says what is wrong; the other 29 are a press away.
    expect(asked).toHaveTextContent('For example row 2: Trial Works 2 is not on record.');
    expect(asked).not.toHaveTextContent('Trial Works 3 is');
    await userEvent.click(within(asked).getByRole('button', { name: 'Show them' }));
    expect(
      within(card('rows')).getByRole('button', { name: 'From the question 30' }),
    ).toHaveAttribute('aria-pressed', 'true');
    await userEvent.click(within(asked).getByRole('button', { name: 'Leave them out' }));
    await waitFor(() => expect(card('to-settle')).toHaveTextContent('All settled'));
    expect(card('left-out-by-you')).toHaveTextContent('You left 30 rows of this file out.');
    await userEvent.click(within(card('left-out-by-you')).getByRole('button'));
    await waitFor(() => expect(card('to-settle')).toHaveTextContent('1 left'));
    expect(screen.queryByTestId('left-out-by-you')).toBeNull();
  });

  it('keeps the last or the first of figures that are given twice', async () => {
    const twice = (row: number): BookFinding => ({
      ...wrong('rows_disagree', `Row ${row} gives another value.`),
      field: 'value',
      otherRow: { sheet: 'cash-flows.csv', row },
    });
    // Rows 6 to 9 say something else than rows 2 to 5, as long as both are read.
    keepReadingAs(STAND_IN_FILES.flows, (reading, choices) => ({
      ...reading,
      rows: reading.rows
        .filter(({ row }) => row < 10)
        .map((row) => {
          const isHeld = row.row > 5 && !isRowLeftOut(choices, row.sheet, row.row - 4);
          const findings = isHeld ? [twice(row.row - 4)] : [];
          return { ...row, kind: 'mark', effect: isHeld ? 'problem' : 'new', findings };
        }),
    }));
    await open(STAND_IN_FILES.flows);
    const press = (name: string) =>
      userEvent.click(within(card('to-settle')).getByRole('button', { name }));
    expect(card('to-settle')).toHaveTextContent(
      '4 rows give another value than a row before them.',
    );
    // A large file takes seconds to be read again, and what was pressed counts at once.
    const release = api.hold(/\/book\/readings$/);
    await press('Keep the last of each');
    expect(card('to-settle')).toHaveTextContent('All settled');
    expect(card('to-settle')).toHaveTextContent('Done. The file is read again without them.');
    await release();
    await waitFor(() => expect(card('to-settle')).not.toHaveTextContent('Done.'));
    expect(card('to-settle')).toHaveTextContent('All settled');
    expect(lastChoices().sheets).toMatchObject([{ leaveOut: [2, 3, 4, 5] }]);
    await press('Take them back in');
    await waitFor(() => expect(card('to-settle')).toHaveTextContent('1 left'));
    await press('Keep the first of each');
    await waitFor(() => expect(lastChoices().sheets).toMatchObject([{ leaveOut: [6, 7, 8, 9] }]));
  });

  it('asks about many names at once, with one press for all of them', async () => {
    const words = Array.from({ length: 28 }, (_, at) => `Trial Works ${at + 1}`);
    keepReadingAs(STAND_IN_FILES.flows, (reading) => ({
      ...reading,
      rows: reading.rows.map((row, at) => {
        const name = words[at];
        // Three payments of companies that nobody knows under these names.
        if (at >= 28 && at < 31)
          return {
            ...row,
            effect: 'problem',
            links: [
              {
                party: 'company',
                name: `The ${words[at - 28] ?? ''}`,
                state: 'new',
                recordId: null,
                recordName: null,
                candidates: [],
              },
            ],
            findings: [wrong('no_investment', 'It is not on record as an investment.')],
          };
        return name === undefined
          ? { ...row, effect: 'new', findings: [] }
          : {
              ...row,
              effect: 'new',
              values: { ...row.values, company: `The ${name}` },
              findings: [
                {
                  ...wrong('near_in_file', `"The ${name}" is close to "${name}" in row 2.`),
                  severity: 'warning',
                  field: 'company',
                  otherName: name,
                },
              ],
            };
      }),
    }));
    await open(STAND_IN_FILES.flows);
    const asked = card('to-settle');
    expect(asked).toHaveTextContent('1 left');
    expect(asked).toHaveTextContent('28 names are nearly the same as another one');
    // Whether these are investments on record is known once the names are.
    expect(asked).toHaveTextContent('3 rows wait for this answer.');
    expect(asked).not.toHaveTextContent('not on record');
    const names = within(asked).getByRole('list', { name: 'Names that are close' });
    expect(within(names).getAllByRole('listitem')).toHaveLength(5);
    await userEvent.click(within(asked).getByRole('button', { name: 'Show all 28' }));
    expect(within(names).getAllByRole('listitem')).toHaveLength(28);
    await userEvent.click(within(asked).getByRole('button', { name: 'Each pair is one' }));
    await waitFor(() => expect(lastChoices().names).toHaveLength(28));
    expect(lastChoices().names?.[0]).toEqual({
      party: 'company',
      name: 'The Trial Works 1',
      recordId: null,
      sameAs: 'Trial Works 1',
    });
    // One of them is another company after all.
    const [one] = within(names).getAllByRole('group');
    if (one === undefined) throw new Error('each name can be answered alone');
    await userEvent.click(within(one).getByRole('button', { name: 'They are two' }));
    await waitFor(() =>
      expect(lastChoices().names?.filter(({ sameAs }) => sameAs === undefined)).toEqual([
        { party: 'company', name: 'The Trial Works 1', recordId: null },
      ]),
    );
  });

  it('asks once what payments with the other sign are, and opens investments no list has', async () => {
    keepReadingAs(STAND_IN_FILES.flows, (reading, choices) => {
      const fixed = choices.sheets?.[0]?.fixed ?? {};
      const rows = reading.rows.slice(0, 40).map((row, at) => {
        const code = at < 6 ? 'sign_differs' : at < 9 ? 'no_investment' : null;
        const askedAs = at < 6 ? 'paidOtherWay' : 'openHeld';
        const note = { code: 'read_as_said', severity: 'note' as const, cell: null };
        const said = { ...note, message: 'Read as money that came back.', field: 'amount' };
        return code === null || fixed[askedAs] !== undefined
          ? { ...row, effect: 'new' as const, findings: at < 6 ? [said] : [] }
          : {
              ...row,
              effect: 'problem' as const,
              findings: [{ ...wrong(code, 'It waits.'), field: 'amount', askedAs }],
            };
      });
      const need = (field: string, about: number[], more = {}) =>
        fixed[field] === undefined
          ? [{ field, label: 'What are they?', reason: `${field} is asked.`, rows: about, ...more }]
          : [];
      const about = [
        { name: 'Trial Works in Example Co-Invest', sheet: 'cash-flows.csv', row: 8, count: 3 },
      ];
      return {
        ...reading,
        rows,
        sheets: reading.sheets.map((sheet) => ({
          ...sheet,
          needs: [
            ...need('paidOtherWay', [2, 3, 4, 5, 6, 7]),
            ...need('openHeld', [8, 9, 10], { about }),
          ],
        })),
      };
    });
    await open(STAND_IN_FILES.flows);
    const asked = card('to-settle');
    // Two questions for nine rows, and nothing said a second time under them.
    expect(asked).toHaveTextContent('2 left');
    expect(asked).not.toHaveTextContent('It waits.');
    expect(asked).toHaveTextContent(
      '1 investment has payments or values in this file, and no list of holdings has it. 3 rows are about it.',
    );
    await userEvent.click(
      within(asked).getByRole('button', { name: 'Money that came back for good' }),
    );
    await waitFor(() => expect(asked).toHaveTextContent('6 payments are read that way.'));
    // They are lines of the file as before, and no payments that an answer made.
    expect(document.body).not.toHaveTextContent('from your answer');
    expect(document.body).not.toHaveTextContent('from an answer');
    await userEvent.click(within(asked).getByRole('button', { name: 'Open them' }));
    await waitFor(() => expect(asked).toHaveTextContent('All settled'));
    await waitFor(() =>
      expect(lastChoices().sheets?.[0]?.fixed).toEqual({
        paidOtherWay: 'distribution',
        openHeld: 'yes',
      }),
    );
  });

  it('folds what is only for checking behind one line in a large file', async () => {
    keepReadingAs(STAND_IN_FILES.flows, (reading) => ({
      ...reading,
      rows: Array.from({ length: 301 }, (_, at) => {
        const row = reading.rows[at % reading.rows.length];
        if (row === undefined) throw new Error('the file has rows');
        return {
          ...row,
          row: at + 2,
          effect: at < 5 ? 'problem' : 'new',
          findings: at < 5 ? [wrong('not_date', 'No date.')] : [],
        };
      }),
    }));
    await open(STAND_IN_FILES.flows);
    const folded = card('folded');
    expect(folded).not.toHaveAttribute('open');
    expect(folded).toHaveTextContent('Check how it was read');
    expect(within(folded).getByTestId('how-read')).toBeInTheDocument();
    expect(folded).not.toContainElement(card('rows'));
    // The totals are held against another source, which is a thing of its own.
    const totals = card('folded-totals');
    expect(totals).not.toHaveAttribute('open');
    expect(totals).toContainElement(card('control-totals'));
    expect(card('to-settle')).toHaveTextContent('You can also add what is ready now');
  });

  it('gives a large file as a list of its sheets, each with its rows behind its name', async () => {
    readAs(STAND_IN_FILES.flows, (reading) => ({
      ...reading,
      sheets: reading.sheets.flatMap((sheet) => [sheet, { ...sheet, name: 'Later payments' }]),
      rows: Array.from({ length: 1301 }, (_, at) => {
        const row = reading.rows[at % reading.rows.length];
        if (row === undefined) throw new Error('the file has rows');
        const isLater = at >= 40;
        const isHeld = isLater && at < 46;
        return {
          ...row,
          sheet: isLater ? 'Later payments' : row.sheet,
          row: at + 2,
          title: `Payment ${at + 1}`,
          effect: isHeld ? 'problem' : 'new',
          findings: isHeld ? [wrong('not_date', 'No date.')] : [],
        };
      }),
    }));
    await open(STAND_IN_FILES.flows);
    const rows = card('rows');
    const [first, later, ...others] = within(rows).getAllByTestId('rows-of-sheet');
    if (first === undefined || later === undefined) throw new Error('the file has two sheets');
    expect(others).toEqual([]);
    expect(first).toHaveTextContent('cash-flows.csv40 rows');
    expect(later).toHaveTextContent('Later payments1,261 rows, 6 to settle');
    // Nothing of it is drawn before somebody asks.
    expect(within(rows).queryByText('Payment 1')).toBeNull();
    await userEvent.click(within(first).getByText('cash-flows.csv'));
    expect(await within(first).findByText('Payment 1')).toBeInTheDocument();
    expect(within(rows).queryByText('Payment 41')).toBeNull();
    // Whoever says which rows they want sees them at once.
    await userEvent.click(within(rows).getByRole('button', { name: 'To settle 6' }));
    expect(within(rows).getByText('Payment 41')).toBeInTheDocument();
    expect(within(rows).queryByTestId('rows-of-sheet')).toBeNull();
    await userEvent.click(within(rows).getByRole('button', { name: 'All 1,301' }));
    expect(within(rows).getAllByTestId('rows-of-sheet')).toHaveLength(2);
    await userEvent.type(within(rows).getByRole('searchbox', { name: 'Find a row' }), 'nt 1300');
    expect(await within(rows).findByText('Payment 1300')).toBeInTheDocument();
  });

  it('tells a record to add from a cell to correct, and from what neither helps', async () => {
    const say = async (...findings: BookFinding[]): Promise<HTMLElement> => {
      readAs(STAND_IN_FILES.flows, (reading) => ({
        ...reading,
        rows: reading.rows.map((row, at) =>
          at < 2
            ? { ...row, effect: 'problem', findings }
            : { ...row, effect: 'new', findings: [] },
        ),
      }));
      await open(STAND_IN_FILES.flows);
      return card('to-settle');
    };
    const missing = wrong('no_investment', 'It is not on record.');
    expect(await say(missing)).toHaveTextContent(
      'This file waits here while you add what is missing under Records, and is read again when you come back.',
    );
    cleanup();
    forgetHeldFiles();
    // Two reasons are two things to settle, each with what helps for it.
    const both = await say(missing, wrong('not_date', 'It has no date.'));
    expect(both).toHaveTextContent('2 left');
    expect(both).toHaveTextContent(
      'This file waits here while you add what is missing under Records, and is read again when you come back.',
    );
    expect(both).toHaveTextContent(
      'Correct them in the file and add the file again, or leave the rows out.',
    );
    cleanup();
    forgetHeldFiles();
    const later = await say(wrong('kind', 'This kind of record is not taken in yet.'));
    expect(later).toHaveTextContent(
      'Nothing in the file is wrong: leave the rows out for now, or let them wait.',
    );
    expect(later).not.toHaveTextContent('Correct');
  });

  it('folds how a sheet was read when it is sure, and opens it when it is not', async () => {
    await open(STAND_IN_FILES.tracker);
    const how = within(card('how-read'));
    const sheet = (name: string): HTMLElement => {
      const found = how.getByText(name, { selector: '.pb-book-sheet-name' }).closest('details');
      if (found === null) throw new Error(`${name} folds`);
      return found;
    };
    expect(sheet('Commitments')).not.toHaveAttribute('open');
    expect(sheet('Commitments')).toHaveTextContent(
      'Read as fund commitments, 6 rows, headings in row 3',
    );
    expect(sheet('Cash flows 2026')).toHaveAttribute('open');
    expect(sheet('Cash flows 2026')).toHaveTextContent('Check this');
    expect(within(sheet('Cash flows 2026')).getByLabelText('Amounts are')).toHaveTextContent(
      'In thousands',
    );
  });

  it('says of the type and the amount of a cash flow what a file has to say', async () => {
    await open(STAND_IN_FILES.flows);
    const how = card('how-read');
    fireEvent.click(within(how).getByText(/^Read as cash flows/));
    await waitFor(() =>
      expect(how).toHaveTextContent(
        'With a type, the sign is not needed. Without one, money out is negative.',
      ),
    );
    expect(how).toHaveTextContent('Needed when one column holds every amount.');
  });

  it('reads the file again with a column that holds something else', async () => {
    await open(STAND_IN_FILES.tracker);
    const column = screen.getByRole('combobox', { name: 'What column F, Comment, holds' });
    await userEvent.click(column);
    await userEvent.click(await screen.findByRole('option', { name: 'Left out' }));
    await settled();
    await waitFor(
      () =>
        expect(lastReading().choices?.sheets).toEqual([
          { sheet: 'Cash flows 2026', use: true, columns: { F: null } },
        ]),
      { timeout: 3000 },
    );
    await waitFor(() => expect(card('left-out')).toHaveTextContent('Cash flows 2026, column F'), {
      timeout: 3000,
    });
  });

  it('says what the file is read with until what was typed over it can be read', async () => {
    await open(STAND_IN_FILES.holdings);
    const how = within(card('how-read'));
    await userEvent.click(how.getByText('Holdings', { selector: '.pb-book-sheet-name' }));
    const headings = how.getByLabelText('Headings are in row');
    await userEvent.clear(headings);
    await userEvent.type(headings, 'four{Enter}');
    expect(headings).toHaveAccessibleDescription(
      'Type a row number, such as 4. Until then row 4 is used.',
    );
    // A day no quarter ends on.
    const asOf = how.getByLabelText('As of');
    fireEvent.change(asOf, { target: { value: '0026-09-30' } });
    fireEvent.blur(asOf);
    expect(asOf).toHaveAccessibleDescription(
      /Check the year of this date\. Until then Sep 30, 2026 is used\./,
    );
    expect(sentPosts().filter(([path]) => path.endsWith('/book/readings'))).toHaveLength(1);
  });

  it('leaves the currency empty where each row has its own, and takes one for every row', async () => {
    const readings = (): number =>
      sentPosts().filter(([path]) => path.endsWith('/book/readings')).length;
    readAs(STAND_IN_FILES.holdings, (reading) => ({
      ...reading,
      sheets: reading.sheets.map((sheet) => ({
        ...sheet,
        fixed: [
          {
            field: 'currency',
            value: '',
            from: 'what each row is about, because the file names none',
          },
        ],
      })),
    }));
    await open(STAND_IN_FILES.holdings);
    const how = within(card('how-read'));
    await userEvent.click(how.getByText('Holdings', { selector: '.pb-book-sheet-name' }));
    const currency = how.getByLabelText('Currency');
    expect(currency).toHaveValue('');
    expect(currency).toHaveAccessibleDescription(
      'From what each row is about, because the file names none',
    );
    // Passing through the field answers nothing, so the file is not read again.
    await userEvent.click(currency);
    await userEvent.tab();
    expect(readings()).toBe(1);
    await userEvent.type(currency, 'EUR');
    await userEvent.tab();
    await waitFor(() => expect(readings()).toBe(2), { timeout: 3000 });
    expect(lastReading().choices?.sheets).toEqual([
      { sheet: 'Holdings', use: true, fixed: { currency: 'EUR' } },
    ]);
  });

  it('offers a column where its cells do not fit what it is read as', async () => {
    await open(STAND_IN_FILES.holdings);
    const how = within(card('how-read'));
    await userEvent.click(how.getByText('Holdings', { selector: '.pb-book-sheet-name' }));
    await userEvent.click(how.getByRole('combobox', { name: 'What column G, Invested on, holds' }));
    await userEvent.click(await screen.findByRole('option', { name: 'Paid in to date' }));
    const asked = card('to-settle');
    await waitFor(
      () =>
        expect(asked).toHaveTextContent(
          'Column G, "Invested on", is read as paid in to date, and 42 of its cells do not fit: "2020-01-15" is not a number.',
        ),
      { timeout: 3000 },
    );
    expect(card('rows')).toHaveTextContent('42 rows wait for Paid in to date, asked above.');
    await userEvent.click(
      within(asked).getByRole('combobox', { name: 'What column G, Invested on, holds' }),
    );
    await userEvent.click(await screen.findByRole('option', { name: 'Investment date' }));
    await waitFor(() => expect(card('rows')).not.toHaveTextContent('wait for Paid in to date'), {
      timeout: 3000,
    });
    // The question stays where it was, settled.
    expect(asked).toHaveTextContent('Column G, "Invested on", is read as paid in to date');
    expect(asked).toHaveTextContent('1 left');
  });

  it('takes a file in, adds what is ready and goes to its page', async () => {
    await open(STAND_IN_FILES.holdings);
    await userEvent.click(within(bar()).getByRole('button', { name: 'Add 41 rows' }));
    await waitFor(() => expect(navigate).toHaveBeenCalled());
    expect(navigate).toHaveBeenCalledWith({
      to: '/data/files/$id',
      params: { id: expect.any(String) },
    });
    expect(api.records('holding')).toHaveLength(41);
  });

  it('says that nothing was added when the file is refused, and stays on the page', async () => {
    await open(STAND_IN_FILES.holdings);
    api.once(/\/book\/files$/, () => ({
      status: 503,
      body: { type: 'about:blank', title: 'Unavailable', status: 503, request_id: 'test' },
    }));
    await userEvent.click(within(bar()).getByRole('button', { name: 'Add 41 rows' }));
    expect(await screen.findByText(/^Nothing was added\./)).toBeInTheDocument();
    expect(navigate).not.toHaveBeenCalled();
  });

  it('leaves a locked value for an approver, and asks an approver for the reason', async () => {
    await open(STAND_IN_FILES.values);
    expect(bar()).toHaveTextContent('1 row changes a locked value and is left for an approver.');
    cleanup();
    forgetHeldFiles();
    api.signIn(['operations', 'approver']);
    await open(STAND_IN_FILES.values);
    await userEvent.click(within(bar()).getByRole('button', { name: 'Add to the book' }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent(
      '1 row changes a value that is locked. Sample Dune Logistics in Example Shore Income Fund, Jun 30, 2026: value $7,400,000, was $7,250,000.',
    );
    await userEvent.type(within(dialog).getByRole('textbox'), 'The audited statement arrived');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add to the book' }));
    await waitFor(() => expect(navigate).toHaveBeenCalled());
    expect(sentPosts().find(([path]) => path.endsWith('/commands'))?.[1]).toEqual({
      command: 'approve',
      reason: 'The audited statement arrived',
    });
  });

  it('holds the file against a total that is typed, and asks why before it adds rows that differ', async () => {
    await open(STAND_IN_FILES.holdings);
    const total = within(card('control-totals')).getByRole('textbox', {
      name: 'Holdings, Cost, USD should be',
    });
    await userEvent.type(total, '855.75m{Enter}');
    expect(card('control-totals')).toHaveTextContent('$27,500,000 less here');
    expect(bar()).toHaveTextContent('1 total differs: you are asked why before anything is added.');
    // What is typed is held against the file here: nothing is read again for it.
    expect(sentPosts().filter(([path]) => path.endsWith('/book/readings'))).toHaveLength(1);
    await userEvent.click(within(bar()).getByRole('button', { name: 'Add 41 rows' }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent(
      'A total differs from what it should be. Holdings, Cost, USD should be 855.75m and is $828,250,000. Your reason is kept with the total and with what you add.',
    );
    await userEvent.type(within(dialog).getByRole('textbox'), 'One fund is settled later');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add 41 rows' }));
    await waitFor(() => expect(navigate).toHaveBeenCalled());
    expect((sentTo('/book/files') as BookUploadBody).expected).toEqual([
      { sheet: 'Holdings', measure: 'cost', currency: 'USD', given: '855.75m' },
    ]);
    expect(sentTo('/commands')).toEqual({
      command: 'approve',
      reason: 'One fund is settled later',
    });
  });

  it('asks for no reason while every total agrees', async () => {
    await open(STAND_IN_FILES.holdings);
    await userEvent.type(
      within(card('control-totals')).getByRole('textbox', { name: 'Holdings, Rows should be' }),
      '41{Enter}',
    );
    expect(bar()).not.toHaveTextContent('differs');
    await userEvent.click(within(bar()).getByRole('button', { name: 'Add 41 rows' }));
    await waitFor(() => expect(navigate).toHaveBeenCalled());
    expect(sentTo('/commands')).toEqual({ command: 'approve' });
  });

  it('adds up no paper: it shows its figures one by one', async () => {
    await open(STAND_IN_FILES.statement);
    expect(screen.queryByTestId('control-totals')).toBeNull();
  });

  it('lets the deal team see what a file holds, and says who can add it', async () => {
    api.signIn(['deal_team']);
    await open(STAND_IN_FILES.holdings);
    const add = within(bar()).getByRole('button', { name: 'Add 41 rows' });
    expect(add).toHaveAttribute('aria-disabled', 'true');
    expect(bar()).toHaveTextContent('Needs operations');
    expect(within(bar()).queryByRole('button', { name: 'Send for review' })).toBeNull();
  });

  describe('asked about the totals of its holdings', () => {
    const question = (words: RegExp): HTMLElement => {
      const item = within(card('to-settle')).getByText(words).closest('li');
      if (item === null) throw new Error('the question stands in the list');
      return item;
    };
    const lines = (of: HTMLElement): string[] =>
      within(within(of).getByRole('list', { name: 'What it is asked about' }))
        .getAllByRole('listitem')
        .map((line) => line.textContent ?? '');
    const answer = async (name: string): Promise<void> => {
      await userEvent.click(within(card('to-settle')).getByRole('button', { name }));
      await settled();
    };
    const NONE = /no distribution for any of them/;
    const ONCE = /no payment with a date/;

    it('asks whether nothing came back, then whether each was paid in once, and shows what a yes makes', async () => {
      const scrolled = vi.fn();
      Element.prototype.scrollIntoView = scrolled;
      await open(STAND_IN_FILES.once);
      expect(lines(question(NONE))).toEqual([
        'Sample Atrium Bakery in Sample Beach Co-Invest I $4,000,000 paid in by Sep 30, 2026',
        'Trial Beacon Optics in Example Shore Income Fund $4,500,000 paid in by Sep 30, 2026',
        'Example Canal Freight in Sample Beach Co-Invest I $5,000,000 paid in by Sep 30, 2026',
        'Sample Delta Clinics in Example Shore Income Fund $5,500,000 paid in by Sep 30, 2026',
        'Trial Ember Kitchens in Sample Beach Co-Invest I $6,000,000 paid in by Sep 30, 2026',
      ]);
      await userEvent.click(within(question(NONE)).getByRole('button', { name: 'Show all 7' }));
      expect(lines(question(NONE))).toHaveLength(7);
      expect(within(card('to-settle')).queryByText(ONCE)).toBeNull();
      await answer('There were none so far');
      expect(question(NONE)).toHaveTextContent('7 are read with nothing received.');
      expect(lines(question(ONCE))[1]).toBe(
        'Trial Beacon Optics in Example Shore Income Fund $4,500,000 on Feb 15, 2022',
      );
      await answer('Yes, each in one payment');
      expect(question(ONCE)).toHaveTextContent(
        '7 payments are made from it, among the rows below.',
      );
      expect(
        screen.getByText('Holdings schedule, 7 rows and 7 payments from an answer: 14 new.'),
      ).toBeInTheDocument();
      expect(card('control-totals')).toHaveTextContent(
        '7 payments made from an answer are not in these sums: the file does not hold them.',
      );
      const rows = card('rows');
      expect(within(rows).getByRole('table', { name: 'Holdings: holdings' })).toBeInTheDocument();
      await userEvent.click(within(question(ONCE)).getByRole('button', { name: 'Show them' }));
      await waitFor(() => expect(scrolled).toHaveBeenCalledWith({ block: 'start' }));
      expect(within(rows).getByRole('button', { name: 'From your answer 7' })).toHaveAttribute(
        'aria-pressed',
        'true',
      );
      const made = within(rows).getByRole('table', { name: 'Payments from your answer: Holdings' });
      expect(within(rows).getAllByRole('table')).toEqual([made]);
      expect(within(made).getAllByRole('row')[1]).toHaveTextContent(
        /^4Sample Atrium Bakery in Sample Beach Co-Invest I, Jan 15, 2021.*\$4,000,000.*New$/,
      );
      await userEvent.click(within(bar()).getByRole('button', { name: 'Add to the book' }));
      await waitFor(() => expect(navigate).toHaveBeenCalled());
      expect((sentTo('/book/files') as BookUploadBody).choices?.sheets).toEqual([
        { sheet: 'Holdings', use: true, fixed: { noneReceived: 'yes', paidOnce: 'yes' } },
      ]);
    });

    it('takes a yes back for one holding, beside the question or from its payment', async () => {
      await open(STAND_IN_FILES.once);
      await answer('There were none so far');
      await answer('Yes, each in one payment');
      const box = (name: RegExp): HTMLElement =>
        within(question(ONCE)).getByRole('checkbox', { name });
      expect(box(/^Trial Beacon Optics/)).toBeChecked();
      await userEvent.click(box(/^Trial Beacon Optics/));
      await settled();
      expect(box(/^Trial Beacon Optics/)).not.toBeChecked();
      expect(question(ONCE)).toHaveTextContent(
        '6 payments are made from it, among the rows below. The other stays without an IRR until its payments are on record.',
      );
      await userEvent.click(
        screen.getByRole('button', {
          name: 'Sample Atrium Bakery in Sample Beach Co-Invest I, Jan 15, 2021',
        }),
      );
      const panel = await screen.findByRole('dialog');
      expect(panel).toHaveTextContent('Cash flow, from row 4 of Holdings');
      expect(panel).toHaveTextContent('From the answer given for this sheet.');
      const value = (name: RegExp): HTMLElement => within(panel).getByRole('row', { name });
      // Each value with the cell of the holding it is from, or the answer that gave it.
      expect(value(/^Date/)).toHaveTextContent('Jan 15, 2021D4');
      expect(value(/^Amount/)).toHaveTextContent('$4,000,000E4');
      expect(value(/^Type/)).toHaveTextContent('ContributionYour answer');
      expect(value(/^Currency/)).toHaveTextContent('USDThe title in A1');
      expect(value(/^Note/)).toHaveTextContent(/for the file\.Your answer$/);
      expect(panel).not.toHaveTextContent('Nothing in the file for');
      await userEvent.click(within(panel).getByRole('button', { name: 'Leave this payment out' }));
      await settled();
      expect(box(/^Sample Atrium Bakery/)).not.toBeChecked();
      expect(lastReading().choices?.sheets?.[0]).toMatchObject({
        except: { paidOnce: [5, 4] },
      });
      // Its holding is added all the same.
      expect(
        screen.getByText('Holdings schedule, 7 rows and 5 payments from an answer: 12 new.'),
      ).toBeInTheDocument();
    });

    it('speaks of one holding as one, and makes its payment again after it was left out', async () => {
      await open(STAND_IN_FILES.once);
      await userEvent.click(within(question(NONE)).getByRole('button', { name: 'Show all 7' }));
      for (const box of within(question(NONE)).getAllByRole('checkbox').slice(1))
        await userEvent.click(box);
      await answer('There were none so far');
      expect(question(NONE)).toHaveTextContent(
        '1 is read with nothing received. The others stay without a multiple until their distributions are on record.',
      );
      await answer('Yes, each in one payment');
      expect(question(ONCE)).toHaveTextContent('1 payment is made from it, among the rows below.');
      // Nothing to choose from: a yes or a no is about the one there is.
      expect(within(question(ONCE)).queryByRole('checkbox')).toBeNull();
      await userEvent.click(
        screen.getByRole('button', {
          name: 'Sample Atrium Bakery in Sample Beach Co-Invest I, Jan 15, 2021',
        }),
      );
      const panel = await screen.findByRole('dialog');
      await userEvent.click(within(panel).getByRole('button', { name: 'Leave this payment out' }));
      await settled();
      expect(question(ONCE)).toHaveTextContent(
        'No payment is made from it. It stays without an IRR until its payments are on record.',
      );
      const box = within(question(ONCE)).getByRole('checkbox', { name: /^Sample Atrium Bakery/ });
      expect(box).not.toBeChecked();
      await userEvent.click(box);
      await settled();
      expect(question(ONCE)).toHaveTextContent('1 payment is made from it, among the rows below.');
    });

    it('leaves them as they are after a no, and says what they lack', async () => {
      await open(STAND_IN_FILES.once);
      await answer('There were none so far');
      expect(bar()).toHaveTextContent('1 question below is still open.');
      await answer('No, leave them as they are');
      expect(question(ONCE)).toHaveTextContent(
        'They stay without an IRR until their payments are on record. Once they are added, this is not asked about them again.',
      );
      expect(within(question(ONCE)).queryByRole('checkbox')).toBeNull();
      expect(card('to-settle')).toHaveTextContent('All settled');
      expect(screen.getByText('Holdings schedule, 7 rows: 7 new.')).toBeInTheDocument();
    });
  });

  it('asks whether a notice replaces the one on record, and shows what a yes changes', async () => {
    const change = (
      reading: BookReading,
      found: Pick<BookFinding, 'code' | 'severity' | 'message'>,
      row: Partial<BookReading['rows'][number]> = {},
    ): BookReading => ({
      ...reading,
      rows: reading.rows.map((one) => ({
        ...one,
        ...row,
        findings: [...one.findings, { field: null, cell: null, ...found }],
      })),
    });
    readAs(STAND_IN_FILES.call, (reading) => ({
      ...change(reading, {
        code: 'same_money',
        severity: 'warning',
        message: 'On record is a capital call of 2,200,000.',
      }),
      sheets: reading.sheets.map((sheet) => ({
        ...sheet,
        needs: [
          {
            field: 'sameNotice',
            label: 'Does it replace the notice on record?',
            reason: 'It says nearly the same.',
            rows: reading.rows.map(({ row }) => row),
          },
        ],
      })),
    }));
    await open(STAND_IN_FILES.call);
    const asked = card('to-settle');
    expect(asked).toHaveTextContent('Does it replace the notice on record?');
    expect(within(asked).getByRole('list', { name: 'What it is asked about' })).toHaveTextContent(
      /\$2,250,000, due Jul 7, 2026$/,
    );
    // It holds nothing back: whoever knows better adds the notice as it is.
    expect(within(bar()).getByRole('button', { name: /^Add/ })).not.toHaveAttribute(
      'aria-disabled',
      'true',
    );
    readAs(STAND_IN_FILES.call, (reading) =>
      change(
        reading,
        {
          code: 'corrects_notice',
          severity: 'note',
          message: 'It takes the place of the notice on record.',
        },
        {
          effect: 'changed',
          changes: [
            {
              field: 'amount',
              label: 'Amount called',
              before: '2200000.00',
              after: '2250000.00',
            },
          ],
        },
      ),
    );
    await userEvent.click(
      within(asked).getByRole('button', { name: 'Yes, correct what is on record' }),
    );
    await settled();
    expect(asked).toHaveTextContent(
      'The notice on record is corrected: the rows below say what changes.',
    );
    expect(asked).toHaveTextContent('All settled');
    expect(lastReading().choices?.sheets?.[0]?.fixed).toEqual({ sameNotice: 'yes' });
    // Its amount is read on the paper, and not taken from the answer.
    expect(document.body).not.toHaveTextContent('Your answer');
  });

  it('offers to start over when the answers cannot be read', async () => {
    await open(STAND_IN_FILES.holdings);
    api.once(/\/book\/readings$/, () => ({
      status: 422,
      body: {
        type: 'about:blank',
        title: 'Not accepted',
        status: 422,
        detail: 'A choice names a sheet the file does not have.',
        request_id: 'test',
      },
    }));
    await userEvent.click(within(card('to-settle')).getByRole('button', { name: 'A new one' }));
    const notice = await screen.findByTestId('not-read', {}, { timeout: 3000 });
    expect(notice).toHaveTextContent('A choice names a sheet the file does not have.');
    expect(within(bar()).getByRole('button', { name: /^Add/ })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
    await userEvent.click(within(notice).getByRole('button', { name: /Start over/ }));
    await waitFor(() => expect(screen.queryByTestId('not-read')).toBeNull(), { timeout: 3000 });
    // The bar takes the focus once the notice is gone, a moment after it.
    await waitFor(() => expect(bar()).toHaveFocus());
    expect(within(bar()).getByRole('button', { name: 'Add 41 rows' })).not.toHaveAttribute(
      'aria-disabled',
      'true',
    );
  });

  it('says what holds the button when the answers could not be sent, and reads again', async () => {
    await open(STAND_IN_FILES.holdings);
    api.connect(false);
    await userEvent.click(within(card('to-settle')).getByRole('button', { name: 'A new one' }));
    const notice = await screen.findByTestId('not-read', {}, { timeout: 3000 });
    expect(notice).toHaveTextContent(
      'The portal did not answer. Check your connection, then try again.',
    );
    expect(bar()).toHaveTextContent('Nothing can be added until it is read again.');
    expect(within(bar()).getByRole('button', { name: 'Send for review' })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
    const again = within(notice).getByRole('button', { name: 'Read again' });
    // It stays for as long as nothing comes of it, so that it can be pressed once more.
    const asked = sentPosts().length;
    await userEvent.click(again);
    await waitFor(() => expect(sentPosts()).toHaveLength(asked + 1));
    await waitFor(() => expect(again).toHaveTextContent('Read again'));
    expect(again).toHaveFocus();
    api.connect(true);
    const answer = api.hold(/\/book\/readings$/);
    await userEvent.click(again);
    expect(again).toHaveTextContent('Reading');
    expect(again).toHaveAttribute('aria-disabled', 'true');
    expect(again).toHaveFocus();
    await act(answer);
    await waitFor(() => expect(screen.queryByTestId('not-read')).toBeNull(), { timeout: 3000 });
    // The bar and not its first button: a second press where the first one was adds nothing.
    expect(bar()).toHaveFocus();
    expect(within(bar()).getByRole('button', { name: 'Add to the book' })).toBeEnabled();
  });

  /** Takes a file in and adds its rows, as a colleague would before it is opened here. */
  const addFirst = (fileName: string, command: 'approve' | 'reject' = 'approve'): void => {
    const body = { fileName, contentBase64: 'AAAA' };
    const file = api.answer('POST', '/api/v1/book/files', body)?.body as BookFile;
    const reason = command === 'reject' ? { reason: 'Sent by mistake' } : {};
    api.answer('POST', `/api/v1/book/files/${file.id}/commands`, { command, ...reason });
  };

  it('warns before the rows of a file are added a second time, because it is read another way', async () => {
    addFirst(STAND_IN_FILES.flows);
    await open(STAND_IN_FILES.flows);
    const before = screen.getByTestId('taken-before');
    expect(before).toHaveTextContent('This file was taken in before. See what became of it');
    // As it was read then, all of it is on record: there is nothing to add twice.
    expect(within(bar()).queryByRole('button', { name: /again/ })).toBeNull();
    const how = card('how-read');
    await userEvent.click(within(how).getByText(/^Read as cash flows/));
    await userEvent.click(within(how).getByRole('combobox', { name: 'Amounts are' }));
    const looked = api.hold(/\/book\/files\/[^/]+$/);
    await userEvent.click(await screen.findByRole('option', { name: 'In thousands' }));
    // Until it is known what was added then, nothing is added on top of it.
    await waitFor(
      () => expect(bar()).toHaveTextContent('Looking up what was added from this file before.'),
      { timeout: 3000 },
    );
    expect(within(bar()).getByRole('button', { name: 'Send for review' })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
    await act(looked);
    const add = await within(bar()).findByRole('button', { name: 'Add 198 rows again' });
    expect(add).toBeEnabled();
    expect(before).toHaveTextContent(
      '198 rows are in the book already, as the file was read then: added again, they would be there twice.',
    );
    expect(add).toHaveAccessibleDescription(/they would be there twice/);
  });

  it('says so when it cannot be looked up what was added from a file before', async () => {
    addFirst(STAND_IN_FILES.flows);
    readAs(STAND_IN_FILES.flows, (reading) => ({
      ...reading,
      counts: { ...reading.counts, new: 1, unchanged: reading.counts.unchanged - 1 },
      rows: reading.rows.map((row, at) => (at === 0 ? { ...row, effect: 'new' } : row)),
    }));
    api.fail(/\/book\/files\/[^/]+$/, 'The service is down');
    await open(STAND_IN_FILES.flows);
    await waitFor(
      () =>
        expect(screen.getByTestId('taken-before')).toHaveTextContent(
          'What was added then could not be looked up: see that its rows are not in the book already.',
        ),
      { timeout: 3000 },
    );
    expect(within(bar()).getByRole('button', { name: /^Add/ })).toBeEnabled();
  });

  it('says how many questions are still open when nothing waits for them', async () => {
    readAs(STAND_IN_FILES.flows, (reading) => ({
      ...reading,
      rows: reading.rows
        .filter((row) => row.effect !== 'problem')
        .map((row, at) =>
          at > 0
            ? row
            : {
                ...row,
                findings: [
                  {
                    code: 'near_in_file',
                    severity: 'warning' as const,
                    message: '"Trial Reef" is close to "Trial Reef Co" in row 9.',
                    field: 'company',
                    cell: null,
                  },
                ],
              },
        ),
    }));
    await open(STAND_IN_FILES.flows);
    expect(within(bar()).getByRole('button', { name: 'Add to the book' })).toBeEnabled();
    expect(bar()).toHaveTextContent(
      '1 question below is still open. What is added now is added without its answer.',
    );
  });

  it('has nothing to add of a file without a row, and offers to keep it as a document', async () => {
    await open(STAND_IN_FILES.charts);
    expect(screen.queryByTestId('add-bar')).toBeNull();
    const offer = card('keep-as-document');
    const button = within(offer).getByRole('button', { name: 'Keep as a document' });
    expect(button).toHaveAttribute('aria-disabled', 'true');
    await userEvent.click(within(offer).getByRole('combobox', { name: 'What it is' }));
    await userEvent.click(await screen.findByRole('option', { name: 'Closing set' }));
    await userEvent.click(button);
    expect(await screen.findByTestId('file-gone')).toHaveTextContent(
      'This file is kept as a document',
    );
    expect(sentPosts().at(-1)).toEqual([
      '/api/v1/documents',
      expect.objectContaining({
        fileName: STAND_IN_FILES.charts,
        filedAs: { docType: 'doc_type.closing_set' },
      }),
    ]);
    expect(screen.getByRole('link', { name: 'Open it' })).toHaveAttribute(
      'href',
      expect.stringMatching(/^\/documents\//),
    );
  });

  it('says so when the file is no longer on the page, and leads back', async () => {
    renderWithQuery(<ReadingPage />);
    expect(await screen.findByTestId('file-gone')).toHaveTextContent(
      'This file is no longer on the page',
    );
    expect(screen.getByRole('link', { name: 'Go to Add files' })).toHaveAttribute(
      'href',
      '/data/add',
    );
  });
});

describe('What was read of a PDF', () => {
  /** A figure of the paper, as the page lists it. */
  const figure = (name: RegExp): HTMLElement => within(card('rows')).getByRole('row', { name });

  it('shows every figure at once, with the words it was read from', async () => {
    await open(STAND_IN_FILES.statement);
    expect(screen.getByText('Capital account statement: 1 new.')).toBeInTheDocument();
    expect(within(bar()).getByRole('button', { name: 'Add to the book' })).toBeEnabled();
    const says = card('rows');
    expect(within(says).getByRole('heading', { name: 'What it says' })).toBeInTheDocument();
    expect(within(says).getByRole('columnheader', { name: 'On the paper' })).toBeInTheDocument();
    expect(figure(/^Closing balance/)).toHaveTextContent(
      '$20,050,000Ending capital account balance $20,050,000',
    );
    expect(figure(/^Vehicle/)).toHaveTextContent('Investor: Trial Primary Program 2021');
    expect(figure(/^Currency/)).toHaveTextContent('The paper');
    // What the paper gives nothing for is named, and no figure is made up for it.
    expect(says).toHaveTextContent(/Nothing on the paper for .*unfunded/);
    expect(within(says).queryByRole('row', { name: /^Unfunded/ })).toBeNull();
    expect(card('left-out')).toHaveTextContent(
      'Other figuresThe paper also gives figures the book has no field for: management fees in the period 75,000',
    );
  });

  it('stands beside what was read from it, at the page of the figure in hand', async () => {
    Object.defineProperty(navigator, 'pdfViewerEnabled', { value: true, configurable: true });
    const kept: Blob[] = [];
    vi.spyOn(URL, 'createObjectURL').mockImplementation((blob) => {
      kept.push(blob as Blob);
      return 'blob:paper';
    });
    vi.spyOn(URL, 'revokeObjectURL').mockReturnValue(undefined);
    await open(STAND_IN_FILES.statement);
    const frame = (): HTMLElement | null => card('paper').querySelector('iframe');
    await waitFor(() =>
      expect(frame()).toHaveAttribute('src', 'blob:paper#page=1&view=FitH&navpanes=0'),
    );
    // The file as it was chosen: nothing is asked of the API for it.
    expect(await kept[0]?.text()).toBe(await fileNamed(STAND_IN_FILES.statement).text());
    const paidIn = figure(/^Contributions to date/);
    await userEvent.click(within(paidIn).getByRole('button', { name: /^Page 2/ }));
    expect(frame()).toHaveAttribute('src', 'blob:paper#page=2&view=FitH&navpanes=0');
    expect(card('paper')).toHaveTextContent('Look for: Contributions since inception 19,500,000');
    // How it was read leads there too.
    const how = card('how-read');
    await userEvent.click(within(how).getByText('statement-q2'));
    const balance = within(how).getByRole('row', { name: /^Ending capital balance/ });
    await userEvent.click(within(balance).getByRole('button', { name: /^Page 1/ }));
    expect(frame()).toHaveAttribute('src', 'blob:paper#page=1&view=FitH&navpanes=0');
  });

  it('keeps the paper in sight while a row of it is looked at', async () => {
    Object.defineProperty(navigator, 'pdfViewerEnabled', { value: true, configurable: true });
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:paper');
    vi.spyOn(URL, 'revokeObjectURL').mockReturnValue(undefined);
    await open(STAND_IN_FILES.report);
    await waitFor(() => expect(card('paper').querySelector('iframe')).not.toBeNull());
    await userEvent.click(within(card('rows')).getByRole('button', { name: /Trial Harbor/ }));
    const panel = await screen.findByRole('dialog');
    // Not modal: the paper is read and turned while the row is open.
    expect(panel).not.toHaveAttribute('aria-modal', 'true');
    expect(document.querySelector('.pb-dialog-backdrop')).toBeNull();
    expect(card('paper').querySelector('iframe')).toHaveAttribute(
      'src',
      'blob:paper#page=2&view=FitH&navpanes=0',
    );
  });

  it('has no paper beside it when it is a workbook', async () => {
    await open(STAND_IN_FILES.holdings);
    expect(screen.queryByTestId('paper')).toBeNull();
  });

  it('says how it was read as a paper is read: by its figures, without letters or headings', async () => {
    await open(STAND_IN_FILES.statement);
    const how = card('how-read');
    expect(how).toHaveTextContent('Read as a capital account statement');
    await userEvent.click(within(how).getByText('statement-q2'));
    expect(within(how).queryByLabelText('Headings are in row')).toBeNull();
    const fees = within(how).getByRole('row', { name: /^Management fees in the period/ });
    expect(fees).toHaveTextContent('Management fees (75,000)');
    // Two lines of a period are added up, so the field keeps the figure it has.
    await userEvent.click(
      within(fees).getByRole('combobox', { name: 'Where Management fees in the period goes' }),
    );
    await userEvent.click(
      await screen.findByRole('option', {
        name: 'Distributions in the period (added to Distributions in the period)',
      }),
    );
    await settled();
    await waitFor(
      () =>
        expect(lastReading().choices?.sheets).toEqual([
          { sheet: 'statement-q2', use: true, columns: { J: 'distributionsInPeriod' } },
        ]),
      { timeout: 3000 },
    );
  });

  it('offers to keep a paper whose figures are all on record, and adds nothing of it', async () => {
    readAs(STAND_IN_FILES.statement, (reading) => ({
      ...reading,
      rows: reading.rows.map((row) => ({ ...row, effect: 'unchanged', changes: [], findings: [] })),
      sheets: reading.sheets.map((sheet) => ({ ...sheet, needs: [], findings: [] })),
      counts: { new: 0, changed: 0, unchanged: reading.rows.length, problem: 0 },
      opens: [],
      keepAs: {
        docType: 'doc_type.capital_account_statement',
        sure: true,
        periodEnd: '2026-06-30',
        about: null,
        document: null,
      },
    }));
    await open(STAND_IN_FILES.statement);
    expect(bar()).toHaveTextContent('Everything in it is on record already.');
    const offer = card('keep-as-document');
    expect(offer).toHaveTextContent(
      'Its figures are on record already. It is then found under Documents, and with what it is about.',
    );
    await userEvent.click(within(offer).getByRole('button', { name: 'Keep as a document' }));
    await waitFor(() =>
      expect(sentTo('/api/v1/documents')).toMatchObject({
        fileName: STAND_IN_FILES.statement,
        filedAs: { docType: 'doc_type.capital_account_statement', periodEnd: '2026-06-30' },
      }),
    );
    expect(sentTo('/book/files')).toBeUndefined();
  });

  it('asks whether figures that contradict each other stand, then for the record it lacks', async () => {
    await open(STAND_IN_FILES.doubtful);
    const asked = card('to-settle');
    expect(asked).toHaveTextContent('The lines between the two balances do not add up.');
    // What it says of itself is one question, what it is about another.
    expect(asked).toHaveTextContent('2 left');
    await userEvent.click(within(asked).getByRole('button', { name: 'Take them as printed' }));
    await waitFor(
      () => expect(card('rows')).toHaveTextContent('Taken as printed at your word: beginning'),
      { timeout: 3000 },
    );
    expect(lastReading().choices?.sheets).toEqual([
      { sheet: 'statement-to-check', use: true, fixed: { asPrinted: 'yes' } },
    ]);
    // Nothing in the paper is wrong: a commitment is missing, and is added from here.
    expect(asked).toHaveTextContent(
      'No commitment to Trial Harbor Equity II by a vehicle is on record.',
    );
    expect(asked).not.toHaveTextContent('cannot be added');
    expect(card('rows')).toHaveTextContent(
      'Waits for the investment or commitment it is about, asked under To settle.',
    );
  });

  it('takes a paper for one about an investment, when the person says which', async () => {
    await open(STAND_IN_FILES.doubtful);
    const asked = card('to-settle');
    await userEvent.click(within(asked).getByRole('button', { name: 'Take them as printed' }));
    const about = await within(asked).findByRole('group', { name: 'It is about the investment' });
    // It names no vehicle, so each investment says whose it is. The one held through the fund of
    // the paper comes first.
    const [first] = within(about).getAllByRole('button');
    if (first === undefined) throw new Error('the book has investments');
    expect(first).toHaveAccessibleName(/^.+ in .+$/);
    await userEvent.click(first);
    await waitFor(
      () =>
        expect(lastReading().choices?.sheets).toEqual([
          {
            sheet: 'statement-to-check',
            use: true,
            fixed: { asPrinted: 'yes', investmentNumber: 'INV-0003' },
          },
        ]),
      { timeout: 3000 },
    );
    await settled();
    expect(asked).toHaveTextContent('All settled');
    expect(first).toHaveAttribute('aria-pressed', 'true');
    // The commitment is no longer missing, so it is not offered to be added.
    expect(within(asked).queryByRole('button', { name: 'Add fund commitment' })).toBeNull();
    expect(within(bar()).getByRole('button', { name: 'Add to the book' })).toBeEnabled();
  });

  it('says so when the investments a paper can be about could not be loaded, and asks again', async () => {
    api.fail(/records\/holding/, 'Something went wrong');
    await open(STAND_IN_FILES.doubtful);
    const asked = card('to-settle');
    // Only the commitment to add would be left: a second one, when an investment is meant.
    expect(
      await within(asked).findByText(/^The investments on record could not load/),
    ).toBeVisible();
    await userEvent.click(within(asked).getByRole('button', { name: 'Try again' }));
    await within(asked).findByRole('group', { name: 'It is about the investment' });
    expect(asked).not.toHaveTextContent('could not load');
  });

  it('adds the commitment a paper lacks from here, and reads the paper again', async () => {
    readAs(STAND_IN_FILES.statement, (reading) => ({
      ...reading,
      rows: reading.rows.map((row) => ({
        ...row,
        effect: 'problem',
        findings: [
          { ...wrong('no_commitment', 'No commitment to this fund is on record.'), field: 'fund' },
        ],
      })),
    }));
    await open(STAND_IN_FILES.statement);
    const asked = card('to-settle');
    await userEvent.click(within(asked).getByRole('button', { name: 'Add fund commitment' }));
    const form = await screen.findByRole('dialog', { name: 'Add fund commitment' });
    // What the paper names stands in the form already, and can be changed there.
    expect(within(form).getByRole('combobox', { name: 'Vehicle' })).toHaveValue(
      'Trial Primary Program 2021',
    );
    expect(within(form).getByRole('combobox', { name: 'Sponsor fund' })).toHaveValue(
      'Sample Ridge Capital IV',
    );
    // Nothing was typed yet, so it closes without a question.
    await userEvent.click(within(form).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await userEvent.click(within(asked).getByRole('button', { name: 'Add fund commitment' }));
    const again = await screen.findByRole('dialog', { name: 'Add fund commitment' });
    fireEvent.change(within(again).getByLabelText(/^Commitment(?! date)/), {
      target: { value: '30,000,000' },
    });
    fireEvent.change(within(again).getByLabelText('Commitment date'), {
      target: { value: '2024-01-15' },
    });
    await userEvent.click(within(again).getByRole('button', { name: 'Add fund commitment' }));
    await waitFor(() => expect(screen.queryByTestId('to-settle')).toBeNull(), { timeout: 3000 });
    expect(screen.getByTestId('record-status')).toHaveTextContent('Sample Ridge Capital IV');
    expect(within(bar()).getByRole('button', { name: 'Add to the book' })).toBeEnabled();
  });

  it('says what else is wrong with a paper beside the record it lacks, without counting rows', async () => {
    readAs(STAND_IN_FILES.statement, (reading) => ({
      ...reading,
      rows: reading.rows.map((row) => ({
        ...row,
        effect: 'problem',
        findings: [
          wrong('no_commitment', 'No commitment to this fund is on record.'),
          wrong('not_date', 'The date it is at cannot be read.'),
        ],
      })),
    }));
    await open(STAND_IN_FILES.statement);
    const asked = card('to-settle');
    expect(asked).toHaveTextContent('2 left');
    expect(asked).toHaveTextContent('No commitment to this fund is on record.');
    expect(asked).toHaveTextContent(
      'It cannot be added as it is: The date it is at cannot be read.Enter its figures under Records, or ask the sender for a corrected paper.',
    );
    expect(asked).not.toHaveTextContent('1 row');
  });

  it('offers what is known of a fact the paper does not state, by its name alone', async () => {
    readAs(STAND_IN_FILES.doubtful, (reading) => ({
      ...reading,
      sheets: reading.sheets.map((sheet) => ({
        ...sheet,
        needs: [
          { field: 'vehicle', label: 'Vehicle', reason: 'It was not found on the paper.' },
          ...sheet.needs,
        ],
      })),
      rows: reading.rows.map((row) => ({
        ...row,
        values: { ...row.values, vehicle: 'Sample Beach Co-Invest I' },
      })),
    }));
    await open(STAND_IN_FILES.doubtful);
    const known = within(card('to-settle')).getByRole('button', {
      name: 'Sample Beach Co-Invest I',
    });
    await userEvent.click(known);
    await waitFor(
      () =>
        expect(lastReading().choices?.sheets).toEqual([
          {
            sheet: 'statement-to-check',
            use: true,
            fixed: { vehicle: 'Sample Beach Co-Invest I' },
          },
        ]),
      { timeout: 3000 },
    );
  });

  it('asks whether the manager a report names is the sponsor the fund is on record with', async () => {
    api.add('sponsor', { sponsor: 'Trial Growth Capital' });
    api.add('fund', { fund: 'Example Growth Partners III', sponsor: 'Trial Growth Capital' });
    readAs(STAND_IN_FILES.report, (reading) => ({
      ...reading,
      rows: reading.rows.map((row) => ({
        ...row,
        effect: 'problem',
        links: row.links.map((link) =>
          link.party === 'sponsor'
            ? {
                ...link,
                name: 'Trial Growth Management LLC',
                state: 'new',
                recordId: null,
                recordName: null,
              }
            : link,
        ),
        values: { ...row.values, sponsor: 'Trial Growth Management LLC' },
        findings: [
          {
            ...wrong('fund_of_another', 'It is on record as a fund of Trial Growth Capital.'),
            field: 'sponsor',
          },
        ],
      })),
    }));
    await open(STAND_IN_FILES.report);
    const asked = card('to-settle');
    expect(asked).toHaveTextContent('1 left');
    expect(asked).toHaveTextContent(
      'Is Trial Growth Management LLC the same as Trial Growth Capital?Sponsor, in 4 rows',
    );
    expect(asked).not.toHaveTextContent('cannot be added');
    await userEvent.click(within(asked).getByRole('button', { name: 'The same' }));
    await waitFor(
      () =>
        expect(lastReading().choices?.names).toEqual([
          { party: 'sponsor', name: 'Trial Growth Management LLC', recordId: expect.any(String) },
        ]),
      { timeout: 3000 },
    );
  });

  it('asks what a paper is among the papers that are read, and takes its figures by hand', async () => {
    await open(STAND_IN_FILES.letter);
    const asked = card('to-settle');
    expect(asked).toHaveTextContent('What is letter? Nothing on this paper says');
    // Until it is said to hold figures it is a paper to keep, and nothing has to be settled first.
    expect(screen.queryByTestId('add-bar')).toBeNull();
    expect(
      within(card('keep-as-document')).getByRole('button', { name: 'Keep as a document' }),
    ).toBeInTheDocument();
    // Said with the question, and not over the page as well.
    expect(screen.getAllByText(/Nothing on this paper says/)).toHaveLength(1);
    expect(
      within(asked).getByRole('link', { name: 'Enter its figures under Records' }),
    ).toHaveAttribute('href', '/data/records');
    await userEvent.click(within(asked).getByRole('combobox', { name: 'This paper is' }));
    const offered = await screen.findAllByRole('option');
    expect(offered.map((one) => one.textContent)).toEqual([
      'Nothing to add: leave it out',
      'Quarterly report of a fund',
      'Capital account statement',
      'Quarterly report of a company',
      'Capital call or distribution notice',
    ]);
    await userEvent.click(screen.getByRole('option', { name: 'Capital account statement' }));
    await waitFor(() => expect(asked).toHaveTextContent('Closing balance'), { timeout: 3000 });
    expect(bar()).toHaveTextContent('Settle what is below first.');
    expect(asked).toHaveTextContent('Closing balance. It was not found on the paper.');
    // Nothing was read of it: no table of headings over nothing.
    expect(card('rows')).toHaveTextContent('Nothing on the paper for');
    expect(within(card('rows')).queryByRole('table')).toBeNull();
    const balance = within(asked).getByRole('textbox', { name: 'Closing balance' });
    await userEvent.type(balance, '12,500,000');
    fireEvent.blur(balance);
    await settled();
    await waitFor(
      () =>
        expect(lastReading().choices?.sheets).toEqual([
          { sheet: 'letter', use: true, kind: 'statement', fixed: { value: '12500000' } },
        ]),
      { timeout: 3000 },
    );
  });

  it('takes an answer back once what stands in its field cannot be read any more', async () => {
    await open(STAND_IN_FILES.letter);
    const asked = card('to-settle');
    await userEvent.click(within(asked).getByRole('combobox', { name: 'This paper is' }));
    await userEvent.click(await screen.findByRole('option', { name: 'Capital account statement' }));
    await waitFor(() => expect(asked).toHaveTextContent('Closing balance'), { timeout: 3000 });
    const balance = within(asked).getByRole('textbox', { name: 'Closing balance' });
    const question = balance.closest('li');
    await userEvent.type(balance, '12500000');
    fireEvent.blur(balance);
    expect(balance).toHaveValue('12,500,000');
    await settled();
    await waitFor(() => expect(question).toHaveTextContent('Settled'));
    await userEvent.clear(balance);
    expect(balance).toHaveFocus();
    await userEvent.type(balance, '12,500,00');
    fireEvent.blur(balance);
    expect(question).toHaveTextContent('Type the whole amount in digits, such as 12,500,000.');
    expect(question).not.toHaveTextContent('Settled');
    // Read again without it, the file still asks.
    await settled();
    expect(question).not.toHaveTextContent('Settled');
    expect(balance).toHaveValue('12,500,00');
  });

  it('shows one answer in both places a fact can be given', async () => {
    await open(STAND_IN_FILES.tracker);
    const asked = within(card('to-settle'));
    const [day] = asked.getAllByLabelText('As of');
    if (day === undefined) throw new Error('a sheet asks for its day');
    fireEvent.change(day, { target: { value: '2026-09-30' } });
    fireEvent.blur(day);
    await settled();
    const how = within(card('how-read'));
    await userEvent.click(how.getByText(/^Read as fund commitments/));
    const taken = await how.findByLabelText('As of');
    expect(taken).toHaveValue('2026-09-30');
    fireEvent.change(taken, { target: { value: '2026-06-30' } });
    fireEvent.blur(taken);
    expect(day).toHaveValue('2026-06-30');
  });

  it('leaves one paper of several out as a whole, and says so', async () => {
    await open(STAND_IN_FILES.bundle);
    expect(screen.getByText('2 capital account statements: 2 new.')).toBeInTheDocument();
    const [first] = within(card('rows')).getAllByRole('button', {
      name: /^Sample Ridge Capital IV/,
    });
    if (first === undefined) throw new Error('the file has two papers');
    await userEvent.click(first);
    const panel = await screen.findByRole('dialog');
    expect(panel).toHaveTextContent('Capital account statement of two-statements, page 1');
    await userEvent.click(within(panel).getByRole('button', { name: 'Leave this paper out' }));
    await screen.findByText('Capital account statement: 1 new.', {}, { timeout: 3000 });
    expect(card('left-out')).toHaveTextContent('two-statements, page 1You left it out.');
  });

  it('takes the companies of a fund together, and says where each stands', async () => {
    await open(STAND_IN_FILES.report);
    expect(screen.getByText('Quarterly report of a fund, 4 rows: 4 new.')).toBeInTheDocument();
    await userEvent.click(
      within(card('rows')).getByRole('button', { name: /^Sample Juniper Foods/ }),
    );
    const panel = await screen.findByRole('dialog');
    // A company of its list names its own line and page, like any other figure.
    expect(within(panel).getByRole('row', { name: /^Company/ })).toHaveTextContent(
      /Sample Juniper Foods 10\.0 Page 2$/,
    );
    expect(within(panel).getByRole('row', { name: /^Sponsor Example/ })).toHaveTextContent(
      'General Partner: Example Growth Partners',
    );
    expect(within(panel).queryByRole('button', { name: /^Leave this/ })).toBeNull();
  });

  it('leaves the payment details of a call for a person to check', async () => {
    await open(STAND_IN_FILES.call);
    expect(screen.getByText('Capital call or distribution notice: 1 new.')).toBeInTheDocument();
    expect(card('left-out')).toHaveTextContent(
      'check them with the manager by phone before any money moves.',
    );
  });
});
