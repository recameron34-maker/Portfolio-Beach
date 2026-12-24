import { describe, expect, it } from 'vitest';
import type { BookFigures, BookPool } from '@pb/contracts';
import { figuresView } from './figures.js';
import type { FiguresLine } from './figures.js';

/*
 * What a file did to the figures of the vehicles, in words (decision 0041, D23): each figure as
 * the pages of the portal write it, with what it was where that is another, and nothing for one
 * that stands as it did.
 */

const NOTHING: BookPool = {
  count: 0,
  held: 0,
  invested: null,
  distributions: null,
  nav: null,
  grossMoic: null,
  coverage: null,
};
const pool = (more: Partial<BookPool> = {}): BookPool => ({
  count: 3,
  held: 3,
  invested: '412000000',
  distributions: '61500000',
  nav: '560250000',
  grossMoic: '1.509',
  coverage: null,
  ...more,
});
const moment = (asOf: string): BookFigures['before'] => ({ at: `${asOf}T09:15:00.000Z`, asOf });
const figures = (more: Partial<BookFigures> = {}): BookFigures => ({
  before: moment('2026-12-21'),
  after: moment('2026-12-21'),
  between: false,
  vehicles: [],
  unchanged: 0,
  all: { before: pool(), after: pool() },
  held: { before: pool(), after: pool() },
  ...more,
});
const VEHICLE = { id: '4f0c3b52-0000-4000-8000-000000000001', name: 'Sample Beach Co-Invest I' };
const moved = (before: BookPool, after: BookPool): BookFigures =>
  figures({
    vehicles: [{ ...VEHICLE, before, after }],
    all: { before, after },
    held: { before, after },
  });

/** Every cell of a line as it reads, one text each. */
const cells = ({ cells: own }: FiguresLine): string[] =>
  own.map(({ text, under }) => [text, ...under].join(' / '));

describe('the figures of the vehicles before a file and after it', () => {
  it('are those of a vehicle in another currency in that currency, and of all together in US dollars', () => {
    const [before, after] = [pool({ invested: '400000000' }), pool({ invested: '400250000' })];
    const view = figuresView(
      figures({
        vehicles: [
          { ...VEHICLE, currency: 'EUR', before, after: { ...after, distributions: '62500000' } },
        ],
        all: { before, after },
        held: { before, after },
      }),
    );
    expect(cells(view.vehicles[0]!)).toEqual([
      '3',
      'EUR 400.3M / was EUR 400.0M',
      'EUR 62.5M / was EUR 61.5M',
      'EUR 560.3M',
      '1.51x',
    ]);
    expect(cells(view.totals[0]!)[1]).toBe('$400.3M / was $400.0M');
    expect(view.lead).toContain(
      'Each vehicle is in its own currency, and all of them together in US dollars. Home and',
    );
    // An amount that moved by less than the page writes says by how much, in its currency too.
    const [least] = figuresView(
      figures({
        vehicles: [{ ...VEHICLE, currency: 'EUR', before, after: pool({ invested: '400000400' }) }],
      }),
    ).vehicles;
    expect(cells(least!)[1]).toBe('EUR 400.0M / up EUR 400');
  });

  it('are the ones of the pages, alone where there was nothing before', () => {
    const first = figuresView(moved(NOTHING, pool()));
    expect(first.title).toBe('The book with this file in it');
    expect(first.lead).toBe(
      "As of Dec 21, 2026. The book held no position before. Home and each vehicle's page show the same until something else is added or taken back.",
    );
    expect(first.vehicles.map(({ id, name }) => [id, name])).toEqual([[VEHICLE.id, VEHICLE.name]]);
    expect(cells(first.vehicles[0]!)).toEqual(['3', '$412.0M', '$61.5M', '$560.3M', '1.51x']);
    // All of it is held, so the one line under the vehicles is what Home shows.
    expect(first.totals.map(({ name, isHome }) => [name, isHome])).toEqual([
      ['All vehicles', true],
    ]);
    expect(first.others).toBeNull();
  });

  it('say what each was where that is another, and nothing where it stands', () => {
    const later = figuresView(
      moved(pool(), pool({ count: 4, held: 4, nav: '600000000', grossMoic: '1.6056' })),
    );
    expect(later.title).toBe('The book before and after this file');
    expect(cells(later.vehicles[0]!)).toEqual([
      '4 / was 3',
      '$412.0M',
      '$61.5M',
      '$600.0M / was $560.3M',
      '1.61x / was 1.51x',
    ]);
  });

  it('say how far one moved where the page would write both the same', () => {
    const line = figuresView(
      moved(pool(), pool({ invested: '412030000', nav: '560249999.75', grossMoic: '1.5091' })),
    ).vehicles[0]!;
    expect(cells(line)).toEqual([
      '3',
      '$412.0M / up $30,000',
      '$61.5M',
      '$560.2M / was $560.3M',
      // A multiple that reads the same is the same to its reader.
      '1.51x',
    ]);
  });

  it('say why one is open, also when it was not before', () => {
    const open = pool({
      count: 4,
      held: 4,
      nav: null,
      grossMoic: null,
      coverage: {
        withoutValue: 1,
        withoutPayments: 0,
        withoutDistributions: 0,
        withoutDates: 0,
        multiplesOver: null,
        irrOver: null,
      },
    });
    const line = figuresView(moved(pool(), open)).vehicles[0]!;
    const nav = line.cells[3]!;
    expect(nav.why).toBe('Not calculable: 1 of 4 positions has no Locked valuation');
    expect(nav.under).toEqual(['was $560.3M']);
    // And the other way about: what one position kept open is there now.
    expect(cells(figuresView(moved(open, pool())).vehicles[0]!)).toEqual([
      '3 / was 4',
      '$412.0M',
      '$61.5M',
      '$560.3M / was not calculable',
      '1.51x / was not calculable',
    ]);
  });

  it('tell the positions that are held from those that have ended, where some have', () => {
    const all = pool({ count: 5, held: 3 });
    const view = figuresView({
      ...moved(NOTHING, all),
      held: { before: NOTHING, after: pool({ invested: '300000000' }) },
    });
    expect(cells(view.vehicles[0]!)[0]).toBe('5 / 3 active');
    expect(view.totals.map(({ name, isHome }) => [name, isHome])).toEqual([
      ['All vehicles', false],
      ['Active positions', true],
    ]);
    expect(cells(view.totals[1]!).slice(0, 2)).toEqual(['3', '$300.0M']);
  });

  it('name a vehicle that held nothing before among others that did', () => {
    const view = figuresView({
      ...figures(),
      vehicles: [{ ...VEHICLE, before: NOTHING, after: pool() }],
      unchanged: 2,
    });
    expect(view.vehicles[0]?.note).toBe('No position before');
    expect(cells(view.vehicles[0]!)[0]).toBe('3');
    expect(view.others).toBe('2 other vehicles stand as they did.');
    expect(figuresView({ ...moved(NOTHING, pool()) }).vehicles[0]?.note).toBeNull();
  });

  it('say so when nothing moved, and what else is in a difference', () => {
    const lead = (more: Partial<BookFigures>, seen = {}): string =>
      figuresView(figures({ vehicles: [{ ...VEHICLE, before: pool(), after: pool() }], ...more }), {
        waits: false,
        partial: false,
        ...seen,
      }).lead;
    const HOME =
      "Home and each vehicle's page show the same until something else is added or taken back.";
    expect(lead({ vehicles: [], unchanged: 4 })).toBe(
      `As of Dec 21, 2026. No figure of a vehicle moved. ${HOME}`,
    );
    expect(lead({ before: moment('2026-12-19') })).toBe(
      `As of Dec 19, 2026 before this file, and of Dec 21, 2026 after it. ${HOME}`,
    );
    expect(lead({ between: true })).toBe(
      `As of Dec 21, 2026. Something else changed the book between its first rows and its last, and is in the difference too. ${HOME}`,
    );
    expect(lead({}, { waits: true })).toBe(
      `As of Dec 21, 2026. The rows that still wait are not in it. ${HOME}`,
    );
    // Someone who does not see all of it is told no more than whose figures these are.
    expect(lead({ vehicles: [], unchanged: 1 }, { partial: true })).toBe(
      `As of Dec 21, 2026, over the positions you see. None of their figures moved. ${HOME}`,
    );
  });

  it('are not there for a book without a position', () => {
    const none = { before: NOTHING, after: NOTHING };
    expect(figuresView(figures({ all: none, held: none })).isEmpty).toBe(true);
    expect(figuresView(figures()).isEmpty).toBe(false);
  });
});
