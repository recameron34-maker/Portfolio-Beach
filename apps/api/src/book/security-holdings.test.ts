import { describe, expect, it } from 'vitest';
import type { MovementOnRecord } from './model.js';
import { chainOf, heldOn } from './security-holdings.js';
import type { HeldFrom } from './security-holdings.js';

/*
 * What is held of a class, read from the totals a sheet states (decision 0041, D21). A total that is
 * added before another, or put right, must never count the shares after it twice.
 */

let next = 0;
const moved = (
  date: string,
  shares: string,
  cost: string | null,
  kind = 'purchase',
): MovementOnRecord => {
  next += 1;
  const id = `movement-${String(next)}`;
  return { id, recordKey: id, version: 1, date, kind: `movement_kind.${kind}`, shares, cost };
};

const from = (
  date: string,
  shares: string | null,
  cost: string | null,
  more: Partial<HeldFrom> = {},
): HeldFrom => ({
  date,
  total: shares === null ? null : { shares, cost },
  was: null,
  restated: false,
  paysInShares: false,
  ...more,
});

/** Each movement a row writes in one line: the day, what it is, and the shares and the cost of it. */
const lines = (record: readonly MovementOnRecord[], rows: readonly HeldFrom[]): string[][] =>
  chainOf(record, rows).map((row) =>
    row.problem !== null
      ? [row.problem.code]
      : row.moved.map(({ date, moved: m, opening, replaces, follows }) =>
          [
            date,
            m === null ? 'taken out' : `${m.kind.split('.')[1]!} ${m.shares} at ${m.cost ?? '?'}`,
            ...(opening ? ['opening'] : []),
            ...(replaces === null ? [] : [`for ${replaces.shares}`]),
            ...(follows ? ['follows'] : []),
          ].join(', '),
        ),
  );

describe('what is held of a class on a day', () => {
  it('is everything that came in and went out until then', () => {
    const record = [
      moved('2021-01-31', '100', '1000.00'),
      moved('2022-01-31', '-40', '-400.00', 'sale'),
    ];
    expect(heldOn(record, '2020-12-31')).toBeNull();
    expect(heldOn(record, '2021-12-31')).toEqual({ shares: '100', cost: '1000.00' });
    expect(heldOn(record, '2022-01-31')).toEqual({ shares: '60', cost: '600.00' });
  });

  it('has no cost once one of them has none', () => {
    const record = [moved('2021-01-31', '100', null), moved('2022-01-31', '50', '500.00')];
    expect(heldOn(record, '2022-12-31')).toEqual({ shares: '150', cost: null });
  });
});

describe('the movements that stated totals make', () => {
  it('opens with everything held on the first day', () => {
    expect(lines([], [from('2021-05-14', '1250000', '12500000.00')])).toEqual([
      ['2021-05-14, purchase 1250000 at 12500000.00, opening'],
    ]);
  });

  it('opens without a cost nobody gave, and never at nought', () => {
    expect(lines([], [from('2021-05-14', '100', null)])).toEqual([
      ['2021-05-14, purchase 100 at ?, opening'],
    ]);
  });

  it('writes nothing for a class of which none is held', () => {
    expect(lines([], [from('2021-05-14', '0', null)])).toEqual([[]]);
  });

  it('adds what a later total has more', () => {
    expect(
      lines([], [from('2021-01-31', '100', '1000'), from('2022-01-31', '150', '1600')]),
    ).toEqual([
      ['2021-01-31, purchase 100 at 1000, opening'],
      ['2022-01-31, purchase 50 at 600.00'],
    ]);
  });

  it('takes off what a later total has less, down to nothing', () => {
    const rows = [
      from('2021-01-31', '100', '1000'),
      from('2022-01-31', '60', '600'),
      from('2023-01-31', '0', null),
    ];
    expect(lines([], rows)).toEqual([
      ['2021-01-31, purchase 100 at 1000, opening'],
      ['2022-01-31, sale -40 at -400.00'],
      ['2023-01-31, sale -60 at -600.00'],
    ]);
  });

  it('writes nothing when the same total is stated again, with its cost or without', () => {
    const record = [moved('2021-01-31', '100.00000000', '1000.00')];
    expect(lines(record, [from('2021-01-31', '100', '1000')])).toEqual([[]]);
    expect(lines(record, [from('2021-01-31', '100', null)])).toEqual([[]]);
    expect(lines(record, [from('2022-01-31', '100', '1000')])).toEqual([[]]);
    expect(lines(record, [from('2022-01-31', '100', null)])).toEqual([[]]);
  });

  it('takes a cost out when its form does, and keeps it when a sheet only leaves it out', () => {
    const record = [moved('2021-01-31', '100', '1000.00')];
    expect(lines(record, [from('2021-01-31', '100', null)])).toEqual([[]]);
    expect(lines(record, [from('2021-01-31', '100', null, { costTakenOut: true })])).toEqual([
      ['2021-01-31, purchase 100 at ?, opening, for 100'],
    ]);
  });

  it('leaves the later day to the row that changed the total before it, also when that day is stated again', () => {
    const record = [moved('2021-01-31', '100', '1000.00'), moved('2023-01-31', '50', '600.00')];
    const rows = [from('2021-01-31', '120', '1200'), from('2023-01-31', '150', '1600')];
    expect(lines(record, rows)).toEqual([
      [
        '2021-01-31, purchase 120 at 1200, opening, for 100',
        '2023-01-31, purchase 30 at 400.00, for 50, follows',
      ],
      [],
    ]);
  });

  it('says what was held before each, and since when', () => {
    const [first, second] = chainOf(
      [],
      [from('2021-01-31', '100', '1000'), from('2022-01-31', '150', '1600')],
    );
    expect(first?.moved[0]).toMatchObject({ before: { shares: '0', cost: '0' }, since: null });
    expect(second?.moved[0]).toMatchObject({
      before: { shares: '100', cost: '1000' },
      since: '2021-01-31',
    });
  });

  it('keeps the cost of a day that leaves it out, for the days after it', () => {
    const record = [moved('2021-01-31', '100', '1000.00')];
    const rows = [from('2022-01-31', '100', null), from('2023-01-31', '150', '1500')];
    expect(lines(record, rows)).toEqual([[], ['2023-01-31, purchase 50 at 500.00']]);
  });

  it('does not count twice when the older total is loaded after the newer one', () => {
    const record = [moved('2022-01-31', '150', '1600.00')];
    expect(lines(record, [from('2021-01-31', '100', '1000')])).toEqual([
      [
        '2021-01-31, purchase 100 at 1000, opening',
        '2022-01-31, purchase 50 at 600.00, for 150, follows',
      ],
    ]);
  });

  it('puts a total right and leaves the later one as it was stated', () => {
    const record = [moved('2021-01-31', '100', '1000.00'), moved('2022-01-31', '50', '600.00')];
    expect(lines(record, [from('2021-01-31', '120', '1200', { was: '2021-01-31' })])).toEqual([
      [
        '2021-01-31, purchase 120 at 1200, opening, for 100',
        '2022-01-31, purchase 30 at 400.00, for 50, follows',
      ],
    ]);
  });

  it('takes a movement out when nothing is left of it', () => {
    const record = [moved('2021-01-31', '100', '1000.00'), moved('2022-01-31', '50', '500.00')];
    expect(lines(record, [from('2022-01-31', '100', '1000', { was: '2022-01-31' })])).toEqual([
      ['2022-01-31, taken out, for 50'],
    ]);
    expect(lines(record, [from('2021-01-31', '150', '1500', { was: '2021-01-31' })])).toEqual([
      [
        '2021-01-31, purchase 150 at 1500, opening, for 100',
        '2022-01-31, taken out, for 50, follows',
      ],
    ]);
  });

  it('takes the first total out and leaves the next as the opening one', () => {
    const record = [moved('2021-01-31', '100', '1000.00'), moved('2022-01-31', '50', '500.00')];
    expect(lines(record, [from('2021-01-31', null, null, { was: '2021-01-31' })])).toEqual([
      [
        '2021-01-31, taken out, for 100',
        '2022-01-31, purchase 150 at 1500.00, opening, for 50, follows',
      ],
    ]);
  });

  it('moves a total to the day it is corrected to', () => {
    const record = [moved('2021-01-31', '100', '1000.00'), moved('2022-01-31', '50', '500.00')];
    expect(lines(record, [from('2021-03-31', '100', '1000', { was: '2021-01-31' })])).toEqual([
      ['2021-03-31, purchase 100 at 1000, opening, for 100'],
    ]);
  });

  it('keeps a dividend in shares free, whatever the shares before it turn out to have cost', () => {
    const record = [
      moved('2021-01-31', '100', '1000.00'),
      moved('2022-01-31', '10', '0.00', 'pik_shares'),
    ];
    expect(lines(record, [from('2021-01-31', '100', '1100', { was: '2021-01-31' })])).toEqual([
      ['2021-01-31, purchase 100 at 1100, opening, for 100'],
    ]);
  });
});

describe('what a difference stands for', () => {
  const record = [moved('2021-01-31', '100', '1000.00')];

  it('is a dividend in shares when the class pays in shares and the cost is the same', () => {
    expect(lines(record, [from('2022-01-31', '108', '1000', { paysInShares: true })])).toEqual([
      ['2022-01-31, pik_shares 8 at 0'],
    ]);
  });

  it('is a split, either way, when every amount a share is given anew', () => {
    expect(lines(record, [from('2022-01-31', '200', '1000', { restated: true })])).toEqual([
      ['2022-01-31, split 100 at 0'],
    ]);
    expect(lines(record, [from('2022-01-31', '50', '1000', { restated: true })])).toEqual([
      ['2022-01-31, split -50 at 0'],
    ]);
  });

  it('is asked for when the totals can mean more than one thing', () => {
    expect(lines(record, [from('2022-01-31', '200', '1000')])).toEqual([['split_or_not']]);
    expect(lines(record, [from('2022-01-31', '150', null)])).toEqual([['cost_missing']]);
    expect(lines(record, [from('2022-01-31', '100', '1200')])).toEqual([['cost_alone']]);
    expect(lines(record, [from('2022-01-31', '150', '900')])).toEqual([['cost_against_shares']]);
    expect(lines(record, [from('2022-01-31', '50', '1100')])).toEqual([['cost_against_shares']]);
  });

  it('is asked for when the cost before it is not on record', () => {
    const unknown = [moved('2021-01-31', '100', null)];
    expect(lines(unknown, [from('2022-01-31', '150', '1500')])).toEqual([['earlier_cost_missing']]);
    expect(lines(unknown, [from('2022-01-31', '150', null)])).toEqual([
      ['2022-01-31, purchase 50 at ?'],
    ]);
    expect(lines(unknown, [from('2022-01-31', '0', null)])).toEqual([
      ['2022-01-31, sale -100 at ?'],
    ]);
  });

  it('says it in words that name both totals and what to do', () => {
    const [row] = chainOf(record, [from('2022-01-31', '200', '1000')]);
    expect(row?.problem?.message).toBe(
      '200 shares are held from Jan 31, 2022 at the same cost as the 100 held from Jan 31, 2021. If the shares were split, give the issue price, the conversion terms and every other amount a share again, as they are since. If shares were bought, give what all of them cost in total.',
    );
  });
});

describe('a total that cannot be read', () => {
  it('leaves the others as if it were not there', () => {
    const rows = [
      from('2021-01-31', '100', '1000'),
      from('2022-01-31', '150', '900'),
      from('2023-01-31', '200', '2000'),
    ];
    expect(lines([], rows)).toEqual([
      ['2021-01-31, purchase 100 at 1000, opening'],
      ['cost_against_shares'],
      ['2023-01-31, purchase 100 at 1000.00'],
    ]);
  });

  it('is the one whose correction makes a later one on record impossible', () => {
    const record = [moved('2021-01-31', '100', '1000.00'), moved('2022-01-31', '50', '600.00')];
    const rows = [from('2021-01-31', '200', '1200', { was: '2021-01-31' })];
    expect(lines(record, rows)).toEqual([['later_holding']]);
    expect(chainOf(record, rows)[0]?.problem?.message).toBe(
      'From Jan 31, 2022 the record has 150 shares at a cost of $1,600 in total, which does not go with this. Correct that record first.',
    );
  });

  it('still lets an earlier row change what follows both', () => {
    const record = [moved('2023-01-31', '200', '2000.00')];
    const rows = [from('2021-01-31', '100', '1000'), from('2022-01-31', '150', '900')];
    expect(lines(record, rows)).toEqual([
      [
        '2021-01-31, purchase 100 at 1000, opening',
        '2023-01-31, purchase 100 at 1000.00, for 200, follows',
      ],
      ['cost_against_shares'],
    ]);
  });

  it('is not guessed where the record has more than a total for the day', () => {
    const several = [moved('2021-01-31', '100', '1000.00'), moved('2021-01-31', '20', '200.00')];
    expect(lines(several, [from('2021-01-31', '130', '1300')])).toEqual([['several_movements']]);
    expect(lines(several, [from('2021-01-31', '120', '1200')])).toEqual([[]]);
    const converted = [
      moved('2021-01-31', '100', '1000.00'),
      moved('2022-01-31', '40', '400.00', 'conversion_in'),
    ];
    expect(lines(converted, [from('2021-01-31', '120', '1200', { was: '2021-01-31' })])).toEqual([
      ['several_movements'],
    ]);
  });

  it('is one moved onto a day that has a total already', () => {
    const record = [moved('2021-01-31', '100', '1000.00'), moved('2022-01-31', '50', '500.00')];
    expect(lines(record, [from('2022-01-31', '100', '1000', { was: '2021-01-31' })])).toEqual([
      ['several_movements'],
    ]);
  });
});
