import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import type { StatementBeside } from '@pb/contracts';
import { TablesOf } from '../../components/DownloadTable.js';
import { mockApi } from '../../test/api-mock.js';
import { downloadOf, exportRoute, shownTable } from '../../test/downloads.js';
import { statedFixture } from '../../test/fixtures-deal.js';
import { ID } from '../../test/fixtures.js';
import { renderWithQuery } from '../../test/render.js';
import { differences } from '../../test/same-table.js';
import { AsStatedCard } from './AsStatedCard.js';

/*
 * What a source states of a position beside what is on record on the same date (docs/06 section 2,
 * "As stated"): two lines a date, each difference named in words, and a stated multiple or IRR
 * shown as theirs with its source, never in the place of ours.
 */

afterEach(cleanup);

/** The rows of the block of a date, each cell's text. */
const linesOf = (name: string): (string | null)[][] =>
  Array.from(screen.getByRole<HTMLTableElement>('table', { name }).rows, (row) =>
    Array.from(row.cells, (cell) => cell.textContent),
  );
const HELD: Partial<StatementBeside> = { payments: 'dated', apart: [] };
const ON_ITS_DATE = { heldOn: '2025-03-31' };

describe('the card "As stated"', () => {
  it('sets what a source states over our record on its date, and says what sets them apart', () => {
    renderWithQuery(<AsStatedCard statements={[statedFixture()]} />);
    expect(screen.getByRole('heading', { level: 2, name: /^As stated/ })).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { level: 3, name: 'Mar 31, 2025, holdings schedule' }),
    ).toBeInTheDocument();
    expect(linesOf('Stated for Mar 31, 2025, holdings schedule')).toEqual([
      ['Whose figures', 'Paid in', 'Received', 'Value', 'Multiple', 'IRR'],
      ['Stated', '$8.0M', '$1.0M', '$9.1M', '1.30x', '11.0%'],
      [
        'Our record',
        '$6.0M',
        '$1.0M',
        '$9.1M',
        '1.26x',
        '- Not calculable: payments are known only as totals, without their dates',
      ],
    ]);
    expect(screen.getByTestId('beside-2025-03-31-schedule')).toHaveTextContent(
      '$2.0M of what it states as paid in is not on record. The multiple of our record counts what is stated, not only the payments on record.',
    );
  });

  it('is in the currency of the position, what sets the two apart included, on the page and in its file', async () => {
    mockApi({ '/api/v1/exports': exportRoute });
    const { stated } = statedFixture();
    renderWithQuery(
      <TablesOf id={ID.inv1} name="INV-0001 Meridian Data Partners">
        <AsStatedCard
          statements={[statedFixture({ currency: 'EUR', stated: { ...stated, cost: '7900000' } })]}
        />
      </TablesOf>,
    );
    const [, theirs, ours] = linesOf('Stated for Mar 31, 2025, holdings schedule');
    expect(theirs?.slice(1, 4)).toEqual(['EUR 8.0M', 'EUR 1.0M', 'EUR 9.1M']);
    expect(ours?.slice(1, 4)).toEqual(['EUR 6.0M', 'EUR 1.0M', 'EUR 9.1M']);
    expect(screen.getByTestId('beside-2025-03-31-schedule')).toHaveTextContent(
      'EUR 2.0M of what it states as paid in is not on record.',
    );
    const { file } = await downloadOf('As stated');
    const under = (heading: string): (string | undefined)[] =>
      file.rows.map((row) => row[file.headings.indexOf(heading)]?.text);
    expect(under('Currency')).toEqual(['EUR', 'EUR']);
    expect(under('What sets them apart')[1]).toMatch(/^EUR 2\.0M of what it states as paid in/);
    expect(under('Also stated')[0]).toContain('a cost of EUR 7.9M');
  });

  it('says nothing under two lines that agree', () => {
    renderWithQuery(
      <AsStatedCard statements={[statedFixture({ ...HELD, ours: { paidIn: '8000000' } })]} />,
    );
    expect(screen.queryByTestId('beside-2025-03-31-schedule')).not.toBeInTheDocument();
  });

  it('names every other way the two can be apart', () => {
    const words = (over: Partial<StatementBeside>): string | null => {
      renderWithQuery(<AsStatedCard statements={[statedFixture({ ...HELD, ...over })]} />);
      const { textContent } = screen.getByTestId('beside-2025-03-31-schedule');
      cleanup();
      return textContent;
    };
    expect(
      words({
        apart: [
          { figure: 'paid_in', by: '1000000', onRecord: 'more', ...ON_ITS_DATE },
          { figure: 'received', by: '1500000', onRecord: 'more', ...ON_ITS_DATE },
        ],
      }),
    ).toBe(
      '$1.0M more is on record as paid in than it states. $1.5M more is on record as received than it states.',
    );
    expect(
      words({ apart: [{ figure: 'paid_in', by: '500000', onRecord: 'as_fees', ...ON_ITS_DATE }] }),
    ).toBe('$0.5M of what it states as paid in is on record as fees and expenses.');
    expect(
      words({
        apart: [
          { figure: 'paid_in', by: '1000000', onRecord: 'later', heldOn: '2025-04-10' },
          { figure: 'received', by: '3000000', onRecord: 'less', heldOn: null },
        ],
      }),
    ).toBe(
      '$1.0M of what it states as paid in moved after its date: the payments on record add up to it from Apr 10, 2025. $3.0M of what it states as received is not on record.',
    );
  });

  it('says why our multiple is open: nothing paid in yet, or what was received not known', () => {
    const why = (over: Parameters<typeof statedFixture>[0]): string | null | undefined => {
      renderWithQuery(<AsStatedCard statements={[statedFixture({ ...HELD, ...over })]} />);
      const record = linesOf('Stated for Mar 31, 2025, holdings schedule').at(-1);
      cleanup();
      return record?.[4];
    };
    const open = { paidIn: null, distributions: null, multiple: null };
    // Valued at its closing, and paid for days later: every payment is on record, and none by then.
    expect(why({ ours: open })).toBe('- No payment on record by then');
    expect(why({ payments: 'stated', ours: open })).toBe('- What was received is not on record');
    expect(why({ payments: 'missing', ours: open })).toBe('- Payments missing from the record');
    expect(why({ ours: { ...open, value: null } })).toBe('- No Locked valuation by then');
  });

  it('says of a deal nobody made a commitment to that it has none, not that payments are missing', () => {
    // Every payment is on record: a direct investment is paid for, and nothing more can be called.
    renderWithQuery(
      <AsStatedCard
        statements={[
          statedFixture({ ...HELD, stated: { unfunded: '0' }, ours: { committed: null } }),
        ]}
      />,
    );
    const [heads, stated, record] = linesOf('Stated for Mar 31, 2025, holdings schedule');
    expect([heads?.[6], stated?.[6], record?.[6]]).toEqual([
      'Unfunded',
      '$0.0M',
      '- No commitment on record',
    ]);
  });

  it('shows what may still be called of a fund, and what else the source states', () => {
    renderWithQuery(
      <AsStatedCard
        statements={[
          statedFixture({
            ...HELD,
            source: 'capital_account',
            stated: {
              committed: '40000000',
              paidIn: '31500000',
              cost: '30000000',
              distributions: null,
              recallable: '1200000',
              unfunded: '9700000',
              ownership: '0.045',
              multiple: null,
              irr: null,
            },
            ours: { committed: '45000000', paidIn: null, distributions: '9250000', unfunded: null },
            note: 'Unaudited',
          }),
        ]}
      />,
    );
    const [heads, stated, record] = linesOf('Stated for Mar 31, 2025, capital account statement');
    // Neither line has an IRR, so there is no column for one.
    expect(heads).toEqual([
      'Whose figures',
      'Paid in',
      'Received',
      'Value',
      'Multiple',
      'Unfunded',
    ]);
    expect(stated).toEqual(['Stated', '$31.5M', '- Not stated', '$9.1M', '- Not stated', '$9.7M']);
    expect(record).toEqual([
      'Our record',
      '- No payment on record by then',
      '$9.3M',
      '$9.1M',
      '1.26x',
      '- Not known: some payments are not on record',
    ]);
    expect(screen.getByTestId('also-2025-03-31-capital_account')).toHaveTextContent(
      'It also states a commitment of $40.0M ($45.0M on record), a cost of $30.0M, $1.2M that may be called again and ownership of 4.5%. Note: Unaudited',
    );
  });

  it('draws no table under a date on which there is nothing to compare', () => {
    // A schedule that gives a commitment alone, from before anything else was on record.
    const nothing = { paidIn: null, distributions: null, value: null, multiple: null, irr: null };
    renderWithQuery(
      <AsStatedCard
        statements={[
          statedFixture({
            ...HELD,
            stated: { ...nothing, committed: '12000000' },
            ours: { ...nothing, committed: null },
          }),
        ]}
      />,
    );
    expect(
      screen.getByRole('heading', { level: 3, name: 'Mar 31, 2025, holdings schedule' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(screen.getByTestId('also-2025-03-31-schedule')).toHaveTextContent(
      /^It states a commitment of \$12\.0M\.$/,
    );
  });

  it('keeps the latest three dates in view and folds the earlier ones', () => {
    const days = ['2025-03-31', '2024-12-31', '2024-09-30', '2024-06-30', '2024-03-31'];
    renderWithQuery(
      <AsStatedCard statements={days.map((asOf) => statedFixture({ ...HELD, asOf }))} />,
    );
    const folded = screen.getByText('2 earlier statements').closest('details');
    expect(folded).not.toHaveAttribute('open');
    expect(within(folded!).getAllByRole('heading', { level: 3, hidden: true })).toHaveLength(2);
    expect(screen.getAllByRole('table', { hidden: true })).toHaveLength(5);
  });

  it('gives every statement in one file, with its date, its source and the two lines it stands on', async () => {
    mockApi({ '/api/v1/exports': exportRoute });
    const { stated } = statedFixture();
    const said = [
      statedFixture(),
      statedFixture({
        asOf: '2024-12-31',
        source: 'capital_account',
        stated: { ...stated, value: '7250000.41', multiple: null, irr: '-0.0325' },
        ours: { value: '7000000.40', multiple: null, irr: null, irrFlag: 'short_period' },
      }),
    ];
    renderWithQuery(
      <TablesOf id={ID.inv1} name="INV-0001 Meridian Data Partners">
        <AsStatedCard statements={said} />
      </TablesOf>,
    );
    const { file } = await downloadOf('As stated');
    expect(file.rows.map((row) => row.slice(0, 3).map(({ text }) => text))).toEqual([
      ['2025-03-31', 'holdings schedule', 'Stated'],
      ['2025-03-31', 'holdings schedule', 'Our record'],
      ['2024-12-31', 'capital account statement', 'Stated'],
      ['2024-12-31', 'capital account statement', 'Our record'],
    ]);
    const blocks = screen.getAllByRole('table').map((table) => table.getAttribute('aria-label'));
    expect(
      blocks.flatMap((name, i) =>
        differences(shownTable(name ?? ''), {
          headings: file.headings,
          rows: file.rows.slice(2 * i, 2 * i + 2),
        }),
      ),
    ).toEqual([]);
  });

  it('is not there for a position nobody stated anything of', () => {
    const { container } = render(<AsStatedCard statements={[]} />);
    expect(container).toBeEmptyDOMElement();
  });
});
