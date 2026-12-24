import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { PageOf, PaperBeside } from './Paper.js';
import { useFollowPage } from './paper-at-hand.js';

const NAME = 'Example Growth III Q2.pdf';
const WORDS = 'Contributions since inception 19,500,000';
const read = vi.fn<() => Promise<Blob>>();
const addressed = vi.fn<(paper: Blob) => string>();
const letGo = vi.fn<(url: string) => void>();

/** The width of the window, as the stylesheet asks for it. */
function screenOf(width: number): void {
  vi.stubGlobal('matchMedia', (query: string) => {
    const [, bound = '', px = '0'] = /\((min|max)-width: (\d+)px\)/.exec(query) ?? [];
    return {
      matches: bound === 'min' ? width >= Number(px) : width <= Number(px),
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    };
  });
}
function browserShowsPdfs(shows: boolean): void {
  Object.defineProperty(navigator, 'pdfViewerEnabled', { value: shows, configurable: true });
}

/** A row whose figures stand on page 3 of the paper. */
function RowInHand(): ReactNode {
  useFollowPage(3);
  return <p>The row in hand</p>;
}
const rows = (
  <>
    <h2>Rows</h2>
    <PageOf page={2} words={WORDS} />
  </>
);
const paper = (): HTMLElement => screen.getByTestId('paper');
const frame = (): HTMLElement | null => paper().querySelector('iframe');
const show = (more: ReactNode = null, own = false): ReturnType<typeof render> =>
  render(
    <PaperBeside name={NAME} read={read} hasOwnButton={own}>
      {rows}
      {more}
    </PaperBeside>,
  );

beforeEach(() => {
  addressed.mockImplementation(() => `blob:paper-${addressed.mock.calls.length}`);
  read.mockResolvedValue(new Blob(['%PDF-1.7 made up'], { type: 'text/html' }));
  Object.defineProperty(URL, 'createObjectURL', { value: addressed, configurable: true });
  Object.defineProperty(URL, 'revokeObjectURL', { value: letGo, configurable: true });
  browserShowsPdfs(true);
  screenOf(1440);
});
afterEach(async () => {
  // The choice to put the paper away is kept for the tab: each test starts with it shown.
  const back = screen.queryByRole('button', { name: 'Show the paper' });
  if (back !== null) await userEvent.click(back);
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  read.mockReset();
  addressed.mockReset();
  letGo.mockReset();
  Reflect.deleteProperty(navigator, 'pdfViewerEnabled');
});

describe('The paper beside its figures', () => {
  it('stands beside them at its first page, as a PDF and nothing else', async () => {
    const { unmount } = show();
    await waitFor(() =>
      expect(frame()).toHaveAttribute('src', 'blob:paper-1#page=1&view=FitH&navpanes=0'),
    );
    expect(frame()).toHaveAccessibleName(`${NAME}, page 1`);
    expect(read).toHaveBeenCalledTimes(1);
    // A file that says it is a page of its own is still opened as a PDF.
    expect(addressed.mock.calls[0]?.[0]).toHaveProperty('type', 'application/pdf');
    unmount();
    expect(letGo).toHaveBeenCalledWith('blob:paper-1');
  });

  it('turns to the page of a figure that is asked for, and says what to look for there', async () => {
    show();
    await waitFor(() => expect(frame()).not.toBeNull());
    await userEvent.click(screen.getByRole('button', { name: `Page 2: ${WORDS}` }));
    expect(frame()).toHaveAttribute('src', 'blob:paper-1#page=2&view=FitH&navpanes=0');
    expect(paper()).toHaveTextContent(`Page 2 Look for: ${WORDS}`);
    expect(read).toHaveBeenCalledTimes(1);
  });

  it('follows the row in hand, without words of another figure', async () => {
    const { rerender } = show();
    await waitFor(() => expect(frame()).not.toBeNull());
    await userEvent.click(screen.getByRole('button', { name: `Page 2: ${WORDS}` }));
    rerender(
      <PaperBeside name={NAME} read={read}>
        {rows}
        <RowInHand />
      </PaperBeside>,
    );
    expect(frame()).toHaveAttribute('src', 'blob:paper-1#page=3&view=FitH&navpanes=0');
    expect(paper()).not.toHaveTextContent('Look for');
  });

  it('is put away for the papers that follow too, and is not read while it is', async () => {
    const { unmount } = show();
    await waitFor(() => expect(frame()).not.toBeNull());
    await userEvent.click(within(paper()).getByRole('button', { name: 'Hide the paper' }));
    expect(frame()).toBeNull();
    expect(letGo).toHaveBeenCalledWith('blob:paper-1');
    const back = screen.getByRole('button', { name: 'Show the paper' });
    await waitFor(() => expect(back).toHaveFocus());
    unmount();
    read.mockClear();
    show(<RowInHand />);
    expect(frame()).toBeNull();
    expect(read).not.toHaveBeenCalled();
    // It comes back at the page of what is looked at.
    await userEvent.click(screen.getByRole('button', { name: 'Show the paper' }));
    await waitFor(() =>
      expect(frame()).toHaveAttribute('src', expect.stringContaining('#page=3') as unknown),
    );
  });

  it('says why it could not be opened, and tries again', async () => {
    read.mockRejectedValueOnce(new Error('The file could not be read.'));
    show();
    expect(await within(paper()).findByText(/^The paper could not be opened\./)).toBeVisible();
    await userEvent.click(within(paper()).getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(frame()).not.toBeNull());
    expect(read).toHaveBeenCalledTimes(2);
  });

  it('waits for a press where there is no room for both', async () => {
    screenOf(900);
    show();
    expect(frame()).toBeNull();
    expect(read).not.toHaveBeenCalled();
    const scroll = vi.fn();
    Object.defineProperty(Element.prototype, 'scrollIntoView', {
      value: scroll,
      configurable: true,
    });
    await userEvent.click(screen.getByRole('button', { name: `Page 2: ${WORDS}` }));
    await waitFor(() =>
      expect(frame()).toHaveAttribute('src', 'blob:paper-1#page=2&view=FitH&navpanes=0'),
    );
    expect(scroll).toHaveBeenCalled();
    Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
  });

  it('opens in a tab, at the page asked for, on a phone and where no PDF is shown in a page', async () => {
    const location = { replace: vi.fn() };
    const open = vi.spyOn(window, 'open');
    open.mockReturnValue({ document: { body: {} }, location } as never);
    screenOf(390);
    show();
    await userEvent.click(screen.getByRole('button', { name: `Page 2: ${WORDS}` }));
    await waitFor(() => expect(location.replace).toHaveBeenCalledWith('blob:paper-1#page=2'));
    expect(frame()).toBeNull();
    cleanup();

    screenOf(1440);
    browserShowsPdfs(false);
    show();
    expect(read).toHaveBeenCalledTimes(1);
    await userEvent.click(screen.getByRole('button', { name: 'Open the paper' }));
    await waitFor(() => expect(location.replace).toHaveBeenLastCalledWith('blob:paper-2#page=1'));
    cleanup();

    // A page with a button of its own for the file needs no second one.
    show(null, true);
    expect(screen.queryByRole('button', { name: 'Open the paper' })).toBeNull();
    open.mockReturnValue(null);
    await userEvent.click(screen.getByRole('button', { name: `Page 2: ${WORDS}` }));
    expect(paper()).toHaveTextContent('Your browser did not open a tab for it.');
  });
});

describe('A paper opened for one of its pages', () => {
  /** What a page of one record shows by itself: its figures stand on page 3. */
  const showAt = (page: number): ReturnType<typeof render> =>
    render(
      <PaperBeside name={NAME} read={read} hasOwnButton start={page}>
        {rows}
      </PaperBeside>,
    );

  it('is shown at that page at once, whatever was chosen for the papers before it', async () => {
    show();
    await waitFor(() => expect(frame()).not.toBeNull());
    await userEvent.click(within(paper()).getByRole('button', { name: 'Hide the paper' }));
    cleanup();
    showAt(4);
    await waitFor(() =>
      expect(frame()).toHaveAttribute('src', expect.stringContaining('#page=4') as unknown),
    );
    // The choice still stands for the papers nobody asks a page of.
    cleanup();
    show();
    expect(frame()).toBeNull();
  });

  it('is shown above its figures where there is no room for both', async () => {
    screenOf(900);
    showAt(4);
    await waitFor(() =>
      expect(frame()).toHaveAttribute('src', expect.stringContaining('#page=4') as unknown),
    );
  });

  it('is offered at that page where it can only be opened in a tab', async () => {
    const location = { replace: vi.fn() };
    vi.spyOn(window, 'open').mockReturnValue({ document: { body: {} }, location } as never);
    screenOf(390);
    showAt(4);
    expect(read).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Open the paper at page 4' }));
    await waitFor(() => expect(location.replace).toHaveBeenCalledWith('blob:paper-1#page=4'));
  });
});

describe('A page named where no paper is at hand', () => {
  it('is words, not a button', () => {
    render(<PageOf page={4} words={WORDS} />);
    expect(screen.getByText('Page 4')).toBeVisible();
    expect(screen.queryByRole('button')).toBeNull();
  });
});

describe('the focus beside a paper that has just opened', () => {
  /** The browser's viewer takes the focus: the page is told only that it lost it. */
  const takes = (viewer: HTMLElement): void => {
    act(() => {
      viewer.tabIndex = -1;
      viewer.focus();
      window.dispatchEvent(new Event('blur'));
    });
  };
  const aMoment = (): Promise<void> => new Promise((done) => setTimeout(done, 50));
  const opened = async (): Promise<HTMLElement> => {
    show(<input aria-label="Closing balance" />);
    await waitFor(() => expect(frame()).not.toBeNull());
    screen.getByRole('textbox').focus();
    const viewer = frame();
    if (viewer === null) throw new Error('No paper is shown');
    return viewer;
  };

  it('goes back to where the person is when the viewer takes it by itself', async () => {
    takes(await opened());
    await waitFor(() => expect(screen.getByRole('textbox')).toHaveFocus());
  });

  it('stays in the paper when the person went there', async () => {
    const viewer = await opened();
    fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Tab' });
    takes(viewer);
    await aMoment();
    expect(viewer).toHaveFocus();
  });

  it('is nobody\u2019s to take back once the paper has been open for a while', async () => {
    const viewer = await opened();
    vi.spyOn(performance, 'now').mockReturnValue(performance.now() + 60_000);
    takes(viewer);
    await aMoment();
    expect(viewer).toHaveFocus();
  });
});
