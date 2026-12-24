import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, screen } from '@testing-library/react';
import type { InvestmentDetail, PartSold } from '@pb/contracts';
import { TablesOf } from '../../components/DownloadTable.js';
import { mockApi } from '../../test/api-mock.js';
import { everyFile, exportRoute } from '../../test/downloads.js';
import { dealDetailFixture } from '../../test/fixtures-deal.js';
import { renderWithQuery as render } from '../../test/render.js';
import { PartsSoldCard } from './PartsSoldCard.js';

/*
 * The parts sold of an investment (docs/06 section 2, "Parts sold"; docs/08 rule 27.2): what each
 * had cost and what it made, what is left, and which figures of the page are of the whole.
 */

afterEach(cleanup);

const half: PartSold = {
  id: '10000000-0000-4000-8000-000000000001',
  soldOn: '2026-06-16',
  shareSold: '0.5',
  costSold: '5000000',
  costLeft: '5000000',
  received: '7000000',
  toCome: '1000000',
  proceeds: '8000000',
  gain: '3000000',
  multiple: '1.6',
  noMultiple: null,
};
/** Half of 10,000,000 at cost was sold on Jun 16, 2026, and the rest was valued since. */
const held = (over: Partial<InvestmentDetail> = {}): InvestmentDetail =>
  dealDetailFixture({
    exitDate: null,
    isActive: true,
    partsSold: [half],
    stillAtCost: { amount: '5000000', statedOn: '2026-06-16' },
    reported: {
      amount: '9000000',
      date: '2026-06-16',
      countedFrom: '2026-06-16',
      paidInSince: '0',
      receivedSince: '0',
      usedUp: false,
    },
    ...over,
  });
const lines = (): (string | null)[][] =>
  Array.from(screen.getByRole<HTMLTableElement>('table', { name: 'Parts sold' }).rows, (row) =>
    Array.from(row.cells, (cell) => cell.textContent),
  );
const said = (): string => screen.getByTestId('parts-sold').textContent ?? '';

describe('the card "Parts sold"', () => {
  it('is not there while no part was sold', () => {
    render(<PartsSoldCard detail={held({ partsSold: [] })} />);
    expect(screen.queryByTestId('parts-sold')).toBeNull();
  });

  it('gives for each part what it had cost, what it brought and what is left', () => {
    render(<PartsSoldCard detail={held()} />);
    expect(lines()).toEqual([
      [
        'Sold on',
        'Part sold',
        'Cost of the part',
        'Received',
        'Still to come',
        'Gain',
        'Multiple',
        'Remaining cost',
      ],
      ['Jun 16, 2026', '50.0%', '$5.0M', '$7.0M', '$1.0M', '$3.0M', '1.60x', '$5.0M'],
    ]);
    expect(said()).toContain(
      'What is left is held at a cost of $5.0M. Invested, NAV and the returns of this page are of the whole investment, with what its parts brought.',
    );
    expect(said()).not.toContain('No value of what is left');
  });

  it('is in its file as on the page', async () => {
    mockApi({ '/api/v1/exports': exportRoute });
    const detail = held();
    render(
      <TablesOf id={detail.id} name={detail.companyName}>
        <PartsSoldCard detail={detail} />
      </TablesOf>,
    );
    expect(await everyFile()).toEqual({ titles: ['Parts sold'], wrong: [] });
  });

  it('asks for a value of what is left while the last one is from before the sale', () => {
    const reported = held().reported;
    const before = reported === null ? null : { ...reported, date: '2026-03-31' };
    const words =
      'No value of what is left is on record yet: add one for Jun 16, 2026 or a later day.';
    render(<PartsSoldCard detail={held({ reported: before })} />);
    expect(said()).toContain(words);
    cleanup();
    render(<PartsSoldCard detail={held({ reported: null })} />);
    expect(said()).toContain(words);
  });

  it('says why a figure is not there: no money of the part, or a part that had cost nothing', () => {
    const none = { received: null, toCome: '0', proceeds: null, gain: null, multiple: null };
    render(
      <PartsSoldCard
        detail={held({
          partsSold: [
            { ...half, ...none, noMultiple: 'no_proceeds' },
            {
              ...half,
              id: '10000000-0000-4000-8000-000000000002',
              costSold: '0',
              gain: '8000000',
              multiple: null,
              noMultiple: 'no_cost',
            },
          ],
        })}
      />,
    );
    const [, first, second] = lines();
    expect(first?.slice(3, 7)).toEqual([
      '- No payment for this part is on record',
      '$0.0M',
      '- No payment for this part is on record',
      '- No payment for this part is on record',
    ]);
    expect(second?.slice(5, 7)).toEqual(['$8.0M', '- The part had cost nothing']);
  });

  it('asks for nothing once the rest was sold as well', () => {
    render(
      <PartsSoldCard
        detail={held({
          exitDate: '2026-09-28',
          isActive: false,
          reported: null,
          stillAtCost: { amount: '0', statedOn: null },
        })}
      />,
    );
    expect(said()).toContain('The rest was sold on Sep 28, 2026.');
    expect(said()).not.toContain('No value of what is left');
    expect(said()).not.toContain('is held at a cost');
  });
});
