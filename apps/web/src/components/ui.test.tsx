import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { TableWrap } from './TableWrap.js';
import {
  Breadcrumbs,
  Card,
  CheckList,
  EmptyLine,
  EmptyState,
  KeyValueTable,
  Notice,
  NumCell,
  PageHeader,
  PageSkeleton,
  ReasonCell,
  RowsSkeleton,
  SectionHeader,
  StatTile,
  Subhead,
  TabNav,
} from './ui.js';

vi.mock('@tanstack/react-router', async () =>
  (await import('../test/router-mock.js')).routerMock(),
);

describe('table frame', () => {
  afterEach(cleanup);

  it('is a focusable region named after its table, so keyboard users can scroll it', () => {
    render(
      <TableWrap label="Cash flows" file="above">
        <table aria-label="Cash flows">
          <tbody>
            <tr>
              <td>Jun 30, 2025</td>
            </tr>
          </tbody>
        </table>
      </TableWrap>,
    );
    const region = screen.getByRole('region', { name: 'Cash flows' });
    expect(region).toHaveAttribute('tabindex', '0');
    expect(region).toHaveClass('pb-table-wrap');
    expect(region).not.toHaveClass('is-tall');
    expect(region).not.toHaveAttribute('aria-busy');
    expect(within(region).getByRole('table', { name: 'Cash flows' })).toBeInTheDocument();
  });

  it('says when its rows are being replaced, and holds a long table in a tall region', () => {
    render(
      <TableWrap label="Trade tickets" file="above" tall busy>
        <table aria-label="Trade tickets">
          <tbody>
            <tr>
              <td>Jun 30, 2025</td>
            </tr>
          </tbody>
        </table>
      </TableWrap>,
    );
    const region = screen.getByRole('region', { name: 'Trade tickets' });
    expect(region).toHaveAttribute('aria-busy', 'true');
    expect(region).toHaveClass('pb-table-wrap', 'is-tall');
  });

  it('shows a table whole when it runs only a little past the tall region, and holds a much longer one', () => {
    // 72 percent of a 900px window is a 648px region. A table of 742px would hide its last
    // rows behind a second scroll bar for 95px; a table twice the region's height needs it.
    let resized: (() => void) | undefined;
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(callback: () => void) {
          resized = callback;
        }
        observe = vi.fn();
        disconnect = vi.fn();
      },
    );
    vi.stubGlobal('innerHeight', 900);
    try {
      render(
        <TableWrap label="Positions" file="above" tall>
          <table aria-label="Positions">
            <tbody>
              <tr>
                <td>INV-0001</td>
              </tr>
            </tbody>
          </table>
        </TableWrap>,
      );
      const region = screen.getByRole('region', { name: 'Positions' });
      const table = within(region).getByRole('table');
      const tallAs = (px: number): void => {
        Object.defineProperty(table, 'offsetHeight', { configurable: true, value: px });
        resized?.();
      };
      tallAs(742);
      expect(region).toHaveAttribute('data-whole');
      // Up to a third over the region is shown; beyond it the region holds the table.
      tallAs(864);
      expect(region).toHaveAttribute('data-whole');
      tallAs(865);
      expect(region).not.toHaveAttribute('data-whole');
      tallAs(1400);
      expect(region).not.toHaveAttribute('data-whole');
      // The region's height is never over 760px, however tall the window.
      vi.stubGlobal('innerHeight', 2000);
      tallAs(1013);
      expect(region).toHaveAttribute('data-whole');
      tallAs(1014);
      expect(region).not.toHaveAttribute('data-whole');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('never marks a table that is not in a tall region', () => {
    render(
      <TableWrap label="Cash flows" file="above">
        <table aria-label="Cash flows">
          <tbody>
            <tr>
              <td>Jun 30, 2025</td>
            </tr>
          </tbody>
        </table>
      </TableWrap>,
    );
    expect(screen.getByRole('region', { name: 'Cash flows' })).not.toHaveAttribute('data-whole');
  });

  it('keeps the tall region and the rule that shows a table whole on one cap', () => {
    // TableWrap works from the cap the stylesheet sets (72 percent of the window, at most 760px,
    // the numbers the test above measures against): the stylesheet must still say them.
    const src = [resolve('apps/web/src'), resolve('src')].find((dir) =>
      existsSync(join(dir, 'styles.css')),
    );
    const css = readFileSync(join(src ?? '', 'styles.css'), 'utf8');
    expect(css).toMatch(/\.pb-table-wrap\.is-tall \{\s*max-height: min\(72vh, 760px\);/);
    expect(css).toMatch(/\.pb-table-wrap\.is-tall\[data-whole\] \{\s*max-height: none;/);
  });

  it('frames the key and value table the same way', () => {
    render(
      <KeyValueTable
        label="Credit terms"
        rows={[
          { label: 'Facility', value: 'Unitranche' },
          { label: 'Seniority', value: 'Senior secured' },
        ]}
      />,
    );
    const region = screen.getByRole('region', { name: 'Credit terms' });
    expect(within(region).getByRole('rowheader', { name: 'Facility' })).toBeInTheDocument();
    // Two pairs a row on a wider screen.
    expect(within(region).getAllByRole('row')).toHaveLength(1);
  });
});

describe('key and value table on a phone', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('holds one pair a row, and stays a table', () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query === '(max-width: 760px)',
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }));
    render(
      <KeyValueTable
        label="Credit terms"
        rows={[
          { label: 'Facility', value: 'Unitranche' },
          { label: 'Seniority', value: 'Senior secured' },
          { label: 'Coupon', value: 'SOFR + 5.75%' },
        ]}
      />,
    );
    const table = screen.getByRole('table', { name: 'Credit terms' });
    const rows = within(table).getAllByRole('row');
    expect(rows).toHaveLength(3);
    expect(within(rows[1]!).getByRole('rowheader', { name: 'Seniority' })).toBeInTheDocument();
    expect(within(rows[1]!).getByRole('cell', { name: 'Senior secured' })).toBeInTheDocument();
  });
});

describe('page header', () => {
  afterEach(cleanup);

  it('shows the trail of a record page as a breadcrumb of links above the title', () => {
    render(
      <PageHeader
        title="Cobalt Energy Group"
        meta="As of Jun 30, 2025"
        crumbs={[
          { label: 'Valuations', to: '/valuations' },
          { label: 'Board', to: '/valuations/board' },
        ]}
      />,
    );
    const trail = screen.getByRole('navigation', { name: 'Breadcrumb' });
    const links = within(trail).getAllByRole('link');
    expect(links.map((l) => l.textContent)).toEqual(['Valuations', 'Board']);
    expect(links[1]).toHaveAttribute('href', '/valuations/board');
    expect(screen.getByRole('heading', { level: 1, name: 'Cobalt Energy Group' })).toBeVisible();
  });

  it('has no trail on an area page', () => {
    render(<PageHeader title="Valuations" meta="As of Jun 30, 2025" />);
    expect(screen.queryByRole('navigation', { name: 'Breadcrumb' })).toBeNull();
  });

  it('puts a mark last, after the actions, and no slot for it when a page has none', () => {
    const { container, rerender } = render(
      <PageHeader title="Monitoring" actions={<button>Export</button>} mark={<i>mark</i>} />,
    );
    expect(container.querySelector('.pb-banner')?.lastElementChild).toHaveClass('pb-banner-mark');
    expect(screen.getByText('mark').parentElement).toHaveClass('pb-banner-mark');
    rerender(<PageHeader title="Monitoring" actions={<button>Export</button>} />);
    expect(container.querySelector('.pb-banner-mark')).toBeNull();
  });

  it("sets a record's identifier and state on the title's line, outside the heading", () => {
    render(
      <PageHeader
        title="Meridian Data Partners"
        titleAside={
          <>
            <span>INV-0001</span>
            <span>Active</span>
          </>
        }
      />,
    );
    const heading = screen.getByRole('heading', { level: 1, name: 'Meridian Data Partners' });
    const aside = screen.getByText('INV-0001').parentElement;
    expect(aside).toHaveClass('pb-banner-title-aside');
    expect(heading.contains(aside)).toBe(false);
    expect(heading.parentElement).toBe(aside?.parentElement);
  });

  it('draws the trail alone, for a page that cannot show its record', () => {
    render(
      <Breadcrumbs items={[{ label: 'Portfolio', to: '/portfolio' }, { label: 'Vehicles' }]} />,
    );
    const trail = screen.getByRole('navigation', { name: 'Breadcrumb' });
    expect(within(trail).getByRole('link', { name: 'Portfolio' })).toHaveAttribute(
      'href',
      '/portfolio',
    );
    expect(within(trail).queryByRole('link', { name: 'Vehicles' })).toBeNull();
  });
});

describe('sections and cells a page names', () => {
  afterEach(cleanup);

  it('gives a section the id a link jumps to, and a figure cell a class of its own', () => {
    render(
      <Card id="quarterly" testId="quarterly">
        <table>
          <tbody>
            <tr>
              <NumCell className="pb-deal-group-start">-</NumCell>
            </tr>
          </tbody>
        </table>
      </Card>,
    );
    expect(screen.getByTestId('quarterly')).toHaveAttribute('id', 'quarterly');
    expect(screen.getByRole('cell')).toHaveClass('num', 'is-missing', 'pb-deal-group-start');
  });
});

describe('ReasonCell', () => {
  afterEach(cleanup);
  const cells = (...children: ReactNode[]): HTMLElement[] => {
    render(
      <table>
        <tbody>
          <tr>{children}</tr>
        </tbody>
      </table>,
    );
    return screen.getAllByRole('cell');
  };

  it('puts the reason on a figure that is missing, for a pointer and a screen reader', () => {
    const [missing, notMeaningful] = cells(
      <ReasonCell key="a" why="No Locked mark yet." />,
      <ReasonCell key="b" text="NM" why="Not meaningful: a short period" />,
    );
    expect(missing).toHaveClass('num', 'is-missing');
    expect(missing).toHaveAttribute('title', 'No Locked mark yet.');
    expect(missing).toHaveTextContent(/^- No Locked mark yet\.$/);
    expect(within(missing!).getByText('No Locked mark yet.')).toHaveClass('pb-visually-hidden');
    expect(notMeaningful).toHaveTextContent(/^NM Not meaningful: a short period$/);
  });

  it('shows a figure that is there with its second line, and no reason', () => {
    const [figure, plain] = cells(
      <ReasonCell key="a" text="$31.5M" why="never shown" sub="Stated for Mar 31, 2025" />,
      <ReasonCell key="b" text="$31.5M" />,
    );
    expect(figure).toHaveTextContent(/^\$31\.5MStated for Mar 31, 2025$/);
    expect(figure).not.toHaveAttribute('title');
    expect(within(figure!).getByText('Stated for Mar 31, 2025')).toHaveClass('pb-cell-sub');
    expect(plain).toHaveTextContent(/^\$31\.5M$/);
    expect(plain!.querySelector('.pb-cell-sub')).toBeNull();
  });
});

describe('section titles', () => {
  afterEach(cleanup);

  it('keeps commands beside the heading, not inside it', () => {
    render(
      <SectionHeader aside="As of Jun 30, 2025" actions={<button type="button">Export CSV</button>}>
        Positions
      </SectionHeader>,
    );
    const heading = screen.getByRole('heading', { level: 2 });
    expect(heading).toHaveTextContent('PositionsAs of Jun 30, 2025');
    expect(within(heading).queryByRole('button')).toBeNull();
    expect(screen.getByRole('button', { name: 'Export CSV' })).toBeVisible();
  });

  it('renders a sub-title one level down', () => {
    render(<Subhead>Fees</Subhead>);
    expect(screen.getByRole('heading', { level: 3, name: 'Fees' })).toHaveClass('pb-subhead');
  });
});

describe('figures strip cell', () => {
  afterEach(cleanup);

  it('keeps its tone and marks a zero, which carries no dot', () => {
    render(
      <>
        <StatTile label="Overdue" value="3" tone="bad" />
        <StatTile label="Flagged" value="0" tone="watch" />
      </>,
    );
    const overdue = screen.getByRole('group', { name: 'Overdue' });
    expect(overdue).toHaveAttribute('data-tone', 'bad');
    expect(overdue).not.toHaveAttribute('data-zero');
    const flagged = screen.getByRole('group', { name: 'Flagged' });
    expect(flagged).toHaveAttribute('data-tone', 'watch');
    expect(flagged).toHaveAttribute('data-zero');
  });
});

describe('figures strip cell, how a figure is worked out', () => {
  afterEach(cleanup);

  it('keeps the formula under the pointer and the basis as the hint', () => {
    render(<StatTile label="DPI" value="0.10x" hint="Pooled" title="Distributions / invested" />);
    const cell = screen.getByRole('group', { name: 'DPI' });
    expect(cell).toHaveAttribute('title', 'Distributions / invested');
    expect(cell).toHaveTextContent('Pooled');
    expect(cell).not.toHaveTextContent('Distributions / invested');
  });
});

describe('check list', () => {
  afterEach(cleanup);

  it('is one compact table named for its checks, with the test id on its frame', () => {
    render(
      <CheckList
        label="Readiness checks"
        testId="checks"
        rows={[
          { check: 'Database', tone: 'good', result: 'OK' },
          { check: 'Mail', tone: 'bad', result: 'Degraded', detail: 'Switched off' },
        ]}
      />,
    );
    const frame = screen.getByTestId('checks');
    expect(frame).toHaveAttribute('role', 'region');
    const table = within(frame).getByRole('table', { name: 'Readiness checks' });
    expect(
      within(table)
        .getAllByRole('columnheader')
        .map((h) => h.textContent),
    ).toEqual(['Check', 'Result', 'Detail']);
    const rows = within(table).getAllByRole('row').slice(1);
    expect(rows.map((r) => r.textContent)).toEqual(['DatabaseOK', 'MailDegradedSwitched off']);
    // An empty detail stays blank: no filler words.
    expect(within(rows[0]!).getAllByRole('cell')[1]).toBeEmptyDOMElement();
  });

  it('goes by the headings of the page where it lists something else than checks', () => {
    render(
      <CheckList
        label="What the book holds"
        heads={['What each needs', 'Have it', 'Without it']}
        rows={[{ check: 'Value', tone: 'watch', result: '11 of 14', detail: 'No multiple' }]}
      />,
    );
    expect(screen.getAllByRole('columnheader').map((h) => h.textContent)).toEqual([
      'What each needs',
      'Have it',
      'Without it',
    ]);
  });

  it('draws the tone as a dot before the result and adds no word of its own', () => {
    const { container } = render(
      <CheckList
        label="Data checks"
        rows={[
          { check: 'Orphan investments', result: '0' },
          { check: 'Open exceptions', tone: 'watch', result: '3' },
        ]}
      />,
    );
    const results = [...container.querySelectorAll('.pb-check-result')];
    expect(results.map((r) => r.getAttribute('data-tone'))).toEqual([null, 'watch']);
    expect(results.map((r) => r.textContent)).toEqual(['0', '3']);
    // Every result keeps the dot's room, hidden from a screen reader, so the results line up.
    for (const r of results)
      expect(r.querySelector('.pb-check-dot')).toHaveAttribute('aria-hidden', 'true');
  });

  it('adds a command column only when a row has a command, and lets a sentence run across', () => {
    render(
      <CheckList
        label="Data checks"
        rows={[
          { check: 'Open exceptions', result: '3', action: <a href="/q">Open the queue</a> },
          { check: 'Client ownership', wide: true, result: 'Every vehicle sums to 100%.' },
        ]}
      />,
    );
    const table = screen.getByRole('table', { name: 'Data checks' });
    expect(within(table).getAllByRole('columnheader')).toHaveLength(4);
    expect(within(table).getByRole('columnheader', { name: 'Command' })).toBeInTheDocument();
    const [, open, ownership] = within(table).getAllByRole('row');
    expect(within(open!).getByRole('link', { name: 'Open the queue' })).toBeVisible();
    const sentence = within(ownership!).getAllByRole('cell')[0];
    expect(sentence).toHaveAttribute('colspan', '2');
    expect(sentence).toHaveTextContent('Every vehicle sums to 100%.');
  });
});

describe('check list on a phone', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("puts the command at the end of its row's detail instead of a column of its own", () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query === '(max-width: 760px)',
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }));
    render(
      <CheckList
        label="Data checks"
        rows={[
          { check: 'Open exceptions', result: '3', action: <a href="/q">Open the queue</a> },
          { check: 'Stale positions', result: '1', detail: 'No approved financials in 75 days' },
        ]}
      />,
    );
    const table = screen.getByRole('table', { name: 'Data checks' });
    expect(within(table).getAllByRole('columnheader')).toHaveLength(3);
    const open = within(table).getAllByRole('row')[1]!;
    expect(within(within(open).getAllByRole('cell')[1]!).getByRole('link')).toHaveTextContent(
      'Open the queue',
    );
  });
});

describe('states', () => {
  afterEach(cleanup);

  it('says an empty list plainly, with no mark', () => {
    render(<EmptyState title="No requests" detail="Nothing is waiting." testId="empty" />);
    const empty = screen.getByTestId('empty');
    expect(empty).toHaveTextContent('No requestsNothing is waiting.');
    expect(empty.querySelector('svg')).toBeNull();
  });

  it('says an empty section in one muted line: what is missing, then why', () => {
    render(
      <>
        <EmptyLine title="No notes" testId="bare" />
        <EmptyLine title="No cash flows yet" detail="They come with funding." testId="line" />
      </>,
    );
    const line = screen.getByTestId('line');
    expect(line.tagName).toBe('P');
    expect(line).toHaveClass('pb-meta');
    expect(line).toHaveTextContent(/^No cash flows yet\. They come with funding\.$/);
    expect(within(line).getByText('No cash flows yet')).toHaveClass('pb-empty-line-title');
    expect(screen.getByTestId('bare')).toHaveTextContent(/^No notes$/);
  });

  it('sets a notice in its tone, info by default', () => {
    render(
      <>
        <Notice testId="info">Values are as of the quarter end.</Notice>
        <Notice tone="good" testId="good">
          Saved.
        </Notice>
        <Notice tone="watch" testId="watch">
          One file is late.
        </Notice>
        <Notice tone="bad" testId="bad">
          The read failed.
        </Notice>
      </>,
    );
    expect(screen.getByTestId('info').className).toBe('pb-notice');
    expect(screen.getByTestId('good')).toHaveClass('pb-notice', 'pb-notice-good');
    expect(screen.getByTestId('watch')).toHaveClass('pb-notice', 'pb-notice-watch');
    expect(screen.getByTestId('bad')).toHaveClass('pb-notice', 'pb-notice-bad');
    expect(screen.getByTestId('watch').tagName).toBe('P');
  });

  it('loads in the shape of the page and of a list, busy and never a status', () => {
    const { container } = render(
      <>
        <PageSkeleton tiles={4} rows={3} />
        <RowsSkeleton rows={5} />
        <RowsSkeleton rows={2} label="Loading sign-in options" />
      </>,
    );
    const [page, list, named] = Array.from(
      container.querySelectorAll(':scope > [aria-busy="true"]'),
    );
    expect(page?.querySelectorAll('.pb-skeleton-tile')).toHaveLength(4);
    expect(page?.querySelectorAll('.pb-skeleton-row')).toHaveLength(3);
    expect(list?.querySelectorAll('.pb-skeleton-row')).toHaveLength(5);
    expect(list).toHaveTextContent('Loading');
    // A list can say what is loading, so a screen reader hears more than "Loading".
    expect(named).toHaveTextContent('Loading sign-in options');
    expect(screen.queryByRole('status')).toBeNull();
  });
});

describe('tab row on a phone', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('marks each end of the row that hides tabs, so that end fades and no tab is cut off unseen', () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query === '(max-width: 760px)',
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }));
    // The row is 600px of tabs in a 358px window.
    vi.spyOn(Element.prototype, 'scrollWidth', 'get').mockReturnValue(600);
    vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(358);
    render(
      <TabNav
        label="Analytics"
        items={[
          { to: '/analytics/exposure', label: 'Exposure' },
          { to: '/analytics/performance', label: 'Performance' },
          { to: '/analytics/map', label: 'Map' },
        ]}
      />,
    );
    const row = screen.getByRole('navigation', { name: 'Analytics' });
    const at = (left: number): void => {
      Object.defineProperty(row, 'scrollLeft', { value: left, configurable: true });
      fireEvent.scroll(row);
    };
    at(0);
    expect(row).not.toHaveAttribute('data-more-before');
    expect(row).toHaveAttribute('data-more-after');
    at(120);
    expect(row).toHaveAttribute('data-more-before');
    expect(row).toHaveAttribute('data-more-after');
    at(242);
    expect(row).toHaveAttribute('data-more-before');
    expect(row).not.toHaveAttribute('data-more-after');
  });

  it('shows a chevron at each end that hides tabs, held at the edge while the row scrolls', () => {
    // A fade alone shows nothing when the next tab starts right at the edge, so each marked end
    // carries a chevron that stays at the frame and takes no room of its own.
    const src = [resolve('apps/web/src'), resolve('src')].find((dir) =>
      existsSync(join(dir, 'styles.css')),
    );
    const css = readFileSync(join(src ?? '', 'styles.css'), 'utf8');
    expect(css).toMatch(
      /\.pb-tabs\[data-more-before\]::before,\s*\.pb-tabs\[data-more-after\]::after \{\s*content: '\\203A';\s*content: '\\203A' \/ '';\s*position: sticky;/,
    );
    expect(css).toMatch(
      /\.pb-tabs\[data-more-before\]::before \{\s*content: '\\2039';\s*content: '\\2039' \/ '';\s*left: 0;/,
    );
    expect(css).toMatch(/\.pb-tabs\[data-more-after\]::after \{\s*right: 0;/);
    // The chevron is sized from the type scale, as every text in the app is: no raw size.
    const chevron =
      /\.pb-tabs\[data-more-before\]::before,\s*\.pb-tabs\[data-more-after\]::after \{([^}]*)\}/.exec(
        css,
      )?.[1] ?? '';
    expect(chevron).toMatch(/font-size: var\(--pb-text-section\);/);
    expect(css).not.toMatch(/font-size:\s*\d/);
  });

  it('marks nothing on a wide screen, where the tabs wrap', () => {
    render(<TabNav label="Admin" items={[{ to: '/admin/flags', label: 'Flags' }]} />);
    const row = screen.getByRole('navigation', { name: 'Admin' });
    expect(row).not.toHaveAttribute('data-more-before');
    expect(row).not.toHaveAttribute('data-more-after');
  });

  it("keeps the tabs' class first when a page adds its own, and marks no row held that is not sticky", () => {
    render(
      <TabNav
        label="Deal workspace"
        className="pb-deal-tabs"
        items={[{ to: '/portfolio/1', label: 'Overview' }]}
      />,
    );
    const row = screen.getByRole('navigation', { name: 'Deal workspace' });
    expect(row.className).toBe('pb-tabs pb-deal-tabs');
    expect(row).not.toHaveAttribute('data-stuck');
  });
});
